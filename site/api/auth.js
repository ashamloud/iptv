// ═══════════════════════════════════════════════════════════════════
// BOKK TV — API Backend Sécurisée (Vercel Serverless + Supabase + Google)
// Routes (via vercel.json rewrite /api/auth/:route* -> /api/auth?route=:route*)
//   GET  /api/auth/config
//   POST /api/auth/tv/code
//   GET  /api/auth/tv/poll
//   POST /api/auth/google/verify
//   GET  /api/auth/me
//   POST /api/auth/devices/revoke
//   POST /api/auth/stream/authorize
//   POST /api/auth/stream/release
//   POST /api/auth/payments/claim
//   POST /api/auth/logout
//   GET|POST /api/auth/admin
// ═══════════════════════════════════════════════════════════════════

const crypto = require('crypto');
const https = require('https');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_TTL_SECONDS = 300; // 5 minutes exactement
const SESSION_TTL_DAYS = 30;
const STREAM_HEARTBEAT_STALE_MS = 95 * 1000;
const MAX_CODE_ATTEMPTS = 5;

let jwksCache = { keys: [], expiresAt: 0 };

function getEnv(name, fallback = '') {
  return (process.env[name] || fallback).trim();
}

function getPepper() {
  return getEnv('AUTH_PEPPER') || getEnv('SUPABASE_SERVICE_ROLE_KEY').slice(0, 32) || 'bokk-tv-default-dev-pepper';
}

function isSupabaseConfigured() {
  return Boolean(getEnv('SUPABASE_URL') && getEnv('SUPABASE_SERVICE_ROLE_KEY'));
}

function getAllowedGoogleClientIds() {
  const list = [
    getEnv('GOOGLE_CLIENT_ID'),
    ...getEnv('GOOGLE_ALLOWED_CLIENT_IDS')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  ].filter(Boolean);
  return Array.from(new Set(list));
}

function getLimits() {
  return {
    freeMaxDevices: Math.max(1, parseInt(getEnv('FREE_MAX_DEVICES', '1'), 10) || 1),
    premiumMaxDevices: Math.max(1, parseInt(getEnv('PREMIUM_MAX_DEVICES', '2'), 10) || 2),
    freeMaxStreams: Math.max(1, parseInt(getEnv('FREE_MAX_STREAMS', '1'), 10) || 1),
    premiumMaxStreams: Math.max(1, parseInt(getEnv('PREMIUM_MAX_STREAMS', '1'), 10) || 1),
    publicBaseUrl: getEnv('PUBLIC_BASE_URL', 'https://bokktv.vercel.app').replace(/\/$/, ''),
  };
}

function sha256(value) {
  return crypto.createHash('sha256').update(`${getPepper()}:${String(value)}`).digest('hex');
}

function timingSafeEqualStr(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function generateActivationCode() {
  const bytes = crypto.randomBytes(8);
  let raw = '';
  for (let i = 0; i < 8; i++) {
    raw += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

function normalizeCode(raw) {
  const clean = String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (clean.length !== 8) return null;
  return `${clean.slice(0, 4)}-${clean.slice(4, 8)}`;
}

function generateRandomToken(byteLen = 32) {
  return crypto.randomBytes(byteLen).toString('base64url');
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || '';
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim().slice(0, 64);
  }
  return (req.socket && req.socket.remoteAddress) || '0.0.0.0';
}

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Admin-Secret');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
}

function sendJson(res, status, data) {
  setCorsHeaders(res);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 65536) {
        resolve({});
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function httpsGetJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: 8000 }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => {
        try {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            data: JSON.parse(body),
          });
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy(new Error('HTTP timeout'));
    });
  });
}

// ── Client REST Supabase (service_role uniquement côté serveur) ──
async function supabaseRequest(method, path, body = null, extraHeaders = {}) {
  const baseUrl = getEnv('SUPABASE_URL').replace(/\/$/, '');
  const serviceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!baseUrl || !serviceKey) {
    throw new Error('SUPABASE_NOT_CONFIGURED');
  }

  const target = new URL(`${baseUrl}/rest/v1/${path.replace(/^\//, '')}`);
  const payload = body !== null ? JSON.stringify(body) : null;

  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...extraHeaders,
  };
  if (payload !== null) {
    headers['Content-Length'] = Buffer.byteLength(payload);
  }

  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: target.hostname,
        port: target.port || 443,
        path: target.pathname + target.search,
        method,
        headers,
        timeout: 10000,
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => (raw += chunk));
        res.on('end', () => {
          let parsed = null;
          try {
            parsed = raw ? JSON.parse(raw) : null;
          } catch {
            parsed = raw;
          }
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(parsed);
          } else {
            const err = new Error(
              (parsed && (parsed.message || parsed.error_description || parsed.hint)) ||
                `Supabase HTTP ${res.statusCode}`
            );
            err.status = res.statusCode;
            err.details = parsed;
            reject(err);
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Supabase timeout')));
    if (payload !== null) req.write(payload);
    req.end();
  });
}

// ── Vérification cryptographique JWT Google Identity (RS256 + JWKS officiel) ──
async function getGoogleJwks() {
  const now = Date.now();
  if (jwksCache.keys.length > 0 && now < jwksCache.expiresAt) {
    return jwksCache.keys;
  }
  const resp = await httpsGetJson('https://www.googleapis.com/oauth2/v3/certs');
  const keys = Array.isArray(resp.data?.keys) ? resp.data.keys : [];
  let ttlMs = 3600 * 1000;
  const cc = String(resp.headers['cache-control'] || '');
  const m = cc.match(/max-age=(\d+)/i);
  if (m) ttlMs = Math.max(60, parseInt(m[1], 10)) * 1000;
  jwksCache = { keys, expiresAt: now + ttlMs };
  return keys;
}

function decodeBase64UrlJson(segment) {
  const json = Buffer.from(segment, 'base64url').toString('utf8');
  return JSON.parse(json);
}

async function verifyGoogleIdToken(idToken) {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Jeton Google manquant.');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Format de jeton Google invalide.');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson(headerB64);
  const payload = decodeBase64UrlJson(payloadB64);

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Algorithme ou identifiant de clé Google invalide.');
  }

  const keys = await getGoogleJwks();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    throw new Error('Clé publique Google introuvable.');
  }

  const pubKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const isSignatureValid = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${headerB64}.${payloadB64}`, 'utf8'),
    pubKey,
    Buffer.from(sigB64, 'base64url')
  );
  if (!isSignatureValid) {
    throw new Error('Signature Google invalide.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.iss !== 'https://accounts.google.com' && payload.iss !== 'accounts.google.com') {
    throw new Error('Émetteur Google invalide.');
  }
  if (!payload.exp || Number(payload.exp) <= nowSec) {
    throw new Error('Session Google expirée. Veuillez vous reconnecter.');
  }

  const allowedClientIds = getAllowedGoogleClientIds();
  if (allowedClientIds.length === 0) {
    throw new Error('GOOGLE_CLIENT_ID non configuré sur le serveur.');
  }
  if (!allowedClientIds.includes(payload.aud)) {
    throw new Error('Application Google non autorisée (aud invalide).');
  }
  if (!payload.sub || !payload.email || payload.email_verified !== true) {
    throw new Error('Adresse e-mail Google non vérifiée.');
  }

  return {
    sub: String(payload.sub),
    email: String(payload.email).toLowerCase(),
    name: String(payload.name || payload.given_name || payload.email.split('@')[0] || 'Abonné BOKK'),
    picture: payload.picture ? String(payload.picture) : null,
  };
}

// ── Protection Rate-Limiting & Audit Sécurité ──
async function checkRateLimit(rawKey, action, maxHits, windowSec, blockSec = 300) {
  try {
    const keyHash = sha256(`rl:${action}:${rawKey}`);
    const now = new Date();
    const rows = await supabaseRequest('GET', `auth_rate_limits?key_hash=eq.${keyHash}&select=*`);
    const existing = Array.isArray(rows) ? rows[0] : null;

    if (!existing) {
      await supabaseRequest('POST', 'auth_rate_limits', {
        key_hash: keyHash,
        action,
        hit_count: 1,
        window_start: now.toISOString(),
        blocked_until: null,
      });
      return { allowed: true };
    }

    if (existing.blocked_until && new Date(existing.blocked_until) > now) {
      const retryAfterSec = Math.ceil((new Date(existing.blocked_until).getTime() - now.getTime()) / 1000);
      return { allowed: false, retryAfterSec };
    }

    const windowExpired = now.getTime() - new Date(existing.window_start).getTime() > windowSec * 1000;
    const nextCount = windowExpired ? 1 : existing.hit_count + 1;
    const nextBlockedUntil =
      !windowExpired && nextCount > maxHits ? new Date(now.getTime() + blockSec * 1000).toISOString() : null;

    await supabaseRequest('PATCH', `auth_rate_limits?key_hash=eq.${keyHash}`, {
      hit_count: nextCount,
      window_start: windowExpired ? now.toISOString() : existing.window_start,
      blocked_until: nextBlockedUntil,
    });

    if (nextBlockedUntil) {
      return { allowed: false, retryAfterSec: blockSec };
    }
    return { allowed: true };
  } catch {
    // Ne pas casser le login si la table rate_limit est indisponible
    return { allowed: true };
  }
}

async function logSecurityEvent(eventType, ipAddress, userId = null, details = {}) {
  try {
    await supabaseRequest('POST', 'security_events', {
      event_type: eventType,
      ip_address: ipAddress || null,
      user_id: userId || null,
      details,
    });
  } catch {}
}

// ── Helpers Métier (Utilisateurs, Abonnements, Appareils, Sessions) ──
function resolveEffectiveSubscription(subRow) {
  const limits = getLimits();
  if (!subRow) {
    return {
      plan: 'free',
      status: 'active',
      maxDevices: limits.freeMaxDevices,
      maxConcurrentStreams: limits.freeMaxStreams,
      expiresAt: null,
      isPremium: false,
    };
  }
  const now = Date.now();
  const isExpired = subRow.expires_at ? new Date(subRow.expires_at).getTime() <= now : false;
  const effectivePlan = subRow.plan === 'premium' && subRow.status === 'active' && !isExpired ? 'premium' : 'free';
  return {
    plan: effectivePlan,
    status: effectivePlan === 'premium' ? 'active' : isExpired && subRow.plan === 'premium' ? 'expired' : subRow.status || 'active',
    maxDevices:
      effectivePlan === 'premium'
        ? Math.max(subRow.max_devices || limits.premiumMaxDevices, limits.premiumMaxDevices)
        : subRow.max_devices || limits.freeMaxDevices,
    maxConcurrentStreams:
      effectivePlan === 'premium'
        ? Math.max(subRow.max_concurrent_streams || limits.premiumMaxStreams, limits.premiumMaxStreams)
        : subRow.max_concurrent_streams || limits.freeMaxStreams,
    expiresAt: subRow.expires_at || null,
    isPremium: effectivePlan === 'premium',
  };
}

function sanitizeUser(u) {
  return {
    id: u.id,
    email: u.email,
    fullName: u.full_name,
    avatarUrl: u.avatar_url || null,
    status: u.status,
    role: u.role,
    createdAt: u.created_at,
  };
}

function sanitizeDevice(d) {
  return {
    id: d.id,
    deviceUid: d.device_uid,
    deviceName: d.device_name,
    deviceType: d.device_type,
    platform: d.platform,
    lastSeenAt: d.last_seen_at,
    createdAt: d.created_at,
  };
}

async function upsertGoogleUser(googleUser, ipAddress) {
  const limits = getLimits();
  const existingRows = await supabaseRequest(
    'GET',
    `users?google_sub=eq.${encodeURIComponent(googleUser.sub)}&select=*`
  );
  let user = Array.isArray(existingRows) ? existingRows[0] : null;
  let isNewUser = false;

  if (!user) {
    // Vérifier aussi par email au cas où google_sub aurait changé
    const byEmail = await supabaseRequest(
      'GET',
      `users?email=eq.${encodeURIComponent(googleUser.email)}&select=*`
    );
    user = Array.isArray(byEmail) ? byEmail[0] : null;
  }

  if (!user) {
    isNewUser = true;
    const created = await supabaseRequest(
      'POST',
      'users',
      {
        google_sub: googleUser.sub,
        email: googleUser.email,
        full_name: googleUser.name,
        avatar_url: googleUser.picture,
        status: 'active',
        last_ip: ipAddress,
        last_login_at: new Date().toISOString(),
      },
      { Prefer: 'return=representation' }
    );
    user = created[0];

    await supabaseRequest('POST', 'subscriptions', {
      user_id: user.id,
      plan: 'free',
      status: 'active',
      max_devices: limits.freeMaxDevices,
      max_concurrent_streams: limits.freeMaxStreams,
    });
  } else {
    const updated = await supabaseRequest(
      'PATCH',
      `users?id=eq.${user.id}`,
      {
        google_sub: googleUser.sub,
        full_name: googleUser.name || user.full_name,
        avatar_url: googleUser.picture || user.avatar_url,
        last_ip: ipAddress,
        last_login_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      { Prefer: 'return=representation' }
    );
    user = updated[0] || user;
  }

  const subRows = await supabaseRequest('GET', `subscriptions?user_id=eq.${user.id}&select=*`);
  const subRow = Array.isArray(subRows) ? subRows[0] : null;
  if (!subRow) {
    await supabaseRequest('POST', 'subscriptions', {
      user_id: user.id,
      plan: 'free',
      status: 'active',
      max_devices: limits.freeMaxDevices,
      max_concurrent_streams: limits.freeMaxStreams,
    });
  }

  return {
    user,
    isNewUser,
    subscription: resolveEffectiveSubscription(subRow),
  };
}

async function getActiveDevices(userId) {
  const rows = await supabaseRequest(
    'GET',
    `devices?user_id=eq.${userId}&revoked_at=is.null&order=last_seen_at.desc&select=*`
  );
  return Array.isArray(rows) ? rows : [];
}

async function ensureDeviceAndCreateSession({ user, subscription, deviceUid, deviceName, deviceType, platform, ipAddress }) {
  const activeDevices = await getActiveDevices(user.id);
  let device = activeDevices.find((d) => d.device_uid === deviceUid);

  if (!device) {
    if (activeDevices.length >= subscription.maxDevices) {
      return {
        limitReached: true,
        maxDevices: subscription.maxDevices,
        activeDevices,
      };
    }

    const inserted = await supabaseRequest(
      'POST',
      'devices',
      {
        user_id: user.id,
        device_uid: deviceUid,
        device_name: deviceName || (deviceType === 'tv' ? 'BOKK Smart TV' : 'Appareil Mobile'),
        device_type: ['tv', 'mobile', 'web'].includes(deviceType) ? deviceType : 'tv',
        platform: platform || 'android',
        last_ip: ipAddress,
        last_seen_at: new Date().toISOString(),
      },
      { Prefer: 'return=representation' }
    );
    device = inserted[0];
  } else {
    const patched = await supabaseRequest(
      'PATCH',
      `devices?id=eq.${device.id}`,
      {
        device_name: deviceName || device.device_name,
        last_ip: ipAddress,
        last_seen_at: new Date().toISOString(),
      },
      { Prefer: 'return=representation' }
    );
    device = patched[0] || device;
  }

  const rawSessionToken = `bk_sess_${generateRandomToken(32)}`;
  const tokenHash = sha256(rawSessionToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86400 * 1000).toISOString();

  await supabaseRequest('POST', 'sessions', {
    user_id: user.id,
    device_id: device.id,
    token_hash: tokenHash,
    ip_address: ipAddress,
    expires_at: expiresAt,
    last_seen_at: new Date().toISOString(),
  });

  return {
    limitReached: false,
    device,
    sessionToken: rawSessionToken,
  };
}

async function authenticateBearer(req) {
  const authHeader = req.headers.authorization || req.headers.Authorization || '';
  const token = String(authHeader).startsWith('Bearer ') ? String(authHeader).slice(7).trim() : '';
  if (!token) return { error: 'Jeton d’authentification manquant.', status: 401 };

  const tokenHash = sha256(token);
  const sessRows = await supabaseRequest(
    'GET',
    `sessions?token_hash=eq.${tokenHash}&revoked_at=is.null&select=*`
  );
  const session = Array.isArray(sessRows) ? sessRows[0] : null;
  if (!session) {
    return { error: 'Session invalide ou révoquée.', status: 401 };
  }
  if (new Date(session.expires_at) <= new Date()) {
    return { error: 'Session expirée. Veuillez reconnecter cet appareil.', status: 401 };
  }

  const [userRows, devRows, subRows] = await Promise.all([
    supabaseRequest('GET', `users?id=eq.${session.user_id}&select=*`),
    supabaseRequest('GET', `devices?id=eq.${session.device_id}&select=*`),
    supabaseRequest('GET', `subscriptions?user_id=eq.${session.user_id}&select=*`),
  ]);

  const user = Array.isArray(userRows) ? userRows[0] : null;
  const device = Array.isArray(devRows) ? devRows[0] : null;
  const subRow = Array.isArray(subRows) ? subRows[0] : null;

  if (!user || user.status !== 'active') {
    return { error: 'Ce compte BOKK TV est suspendu ou désactivé.', status: 403 };
  }
  if (!device || device.revoked_at) {
    return { error: 'Cet appareil a été déconnecté à distance.', status: 401 };
  }

  // Rafraîchissement discret de présence
  supabaseRequest('PATCH', `sessions?id=eq.${session.id}`, {
    last_seen_at: new Date().toISOString(),
  }).catch(() => {});

  return {
    session,
    user,
    device,
    subscription: resolveEffectiveSubscription(subRow),
  };
}

// ── Route Handlers ──

async function handleConfig(req, res) {
  const limits = getLimits();
  const googleClientIds = getAllowedGoogleClientIds();
  return sendJson(res, 200, {
    configured: isSupabaseConfigured() && googleClientIds.length > 0,
    supabaseReady: isSupabaseConfigured(),
    googleClientId: googleClientIds[0] || '',
    freeMaxDevices: limits.freeMaxDevices,
    premiumMaxDevices: limits.premiumMaxDevices,
    codeTtlSeconds: CODE_TTL_SECONDS,
  });
}

async function handleTvCode(req, res) {
  if (!isSupabaseConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED', message: 'Supabase non configuré sur le serveur.' });
  }
  const ip = getClientIp(req);
  const rl = await checkRateLimit(`tv_code:${ip}`, 'tv_code', 15, 900, 600);
  if (!rl.allowed) {
    await logSecurityEvent('rate_limit_tv_code', ip);
    return sendJson(res, 429, {
      error: 'RATE_LIMITED',
      message: `Trop de demandes. Réessayez dans ${rl.retryAfterSec}s.`,
    });
  }

  const body = await readJsonBody(req);
  const deviceUid = String(body.deviceUid || '').trim().slice(0, 120);
  if (!deviceUid || deviceUid.length < 4) {
    return sendJson(res, 400, { error: 'INVALID_DEVICE', message: 'Identifiant appareil requis.' });
  }

  const rlDev = await checkRateLimit(`tv_code_dev:${deviceUid}`, 'tv_code_device', 10, 600, 600);
  if (!rlDev.allowed) {
    return sendJson(res, 429, {
      error: 'RATE_LIMITED',
      message: `Limite atteinte pour cet appareil. Réessayez dans ${rlDev.retryAfterSec}s.`,
    });
  }

  const deviceName = String(body.deviceName || 'BOKK Smart TV').trim().slice(0, 80);
  const deviceType = ['tv', 'mobile', 'web'].includes(body.deviceType) ? body.deviceType : 'tv';
  const platform = String(body.platform || 'android-tv').trim().slice(0, 40);

  const code = generateActivationCode();
  const pollSecret = generateRandomToken(24);
  const expiresAt = new Date(Date.now() + CODE_TTL_SECONDS * 1000).toISOString();

  await supabaseRequest('POST', 'tv_activation_codes', {
    code,
    poll_secret_hash: sha256(pollSecret),
    device_uid: deviceUid,
    device_name: deviceName,
    device_type: deviceType,
    platform,
    ip_address: ip,
    status: 'pending',
    expires_at: expiresAt,
  });

  const limits = getLimits();
  const activationUrl = `${limits.publicBaseUrl}/activate?code=${encodeURIComponent(code)}`;

  return sendJson(res, 200, {
    code,
    pollSecret,
    activationUrl,
    expiresAt,
    expiresInSeconds: CODE_TTL_SECONDS,
  });
}

async function handleTvPoll(req, res, urlObj) {
  if (!isSupabaseConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED' });
  }
  const code = normalizeCode(urlObj.searchParams.get('code'));
  const pollSecret = urlObj.searchParams.get('pollSecret') || '';
  if (!code || !pollSecret) {
    return sendJson(res, 400, { error: 'BAD_REQUEST', message: 'Code ou secret manquant.' });
  }

  const rows = await supabaseRequest('GET', `tv_activation_codes?code=eq.${encodeURIComponent(code)}&select=*`);
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row) {
    return sendJson(res, 404, { status: 'not_found', message: 'Code introuvable.' });
  }
  if (!timingSafeEqualStr(row.poll_secret_hash, sha256(pollSecret))) {
    return sendJson(res, 403, { status: 'forbidden', message: 'Jeton de vérification invalide.' });
  }

  const now = new Date();
  if (row.status === 'locked') {
    return sendJson(res, 200, { status: 'locked', message: 'Code verrouillé après trop de tentatives.' });
  }
  if (row.status === 'pending' && new Date(row.expires_at) <= now) {
    await supabaseRequest('PATCH', `tv_activation_codes?id=eq.${row.id}`, { status: 'expired' });
    return sendJson(res, 200, { status: 'expired', message: 'Code expiré (5 min écoulées).' });
  }
  if (row.status === 'expired') {
    return sendJson(res, 200, { status: 'expired', message: 'Code expiré.' });
  }
  if (row.status !== 'completed') {
    return sendJson(res, 200, { status: 'pending' });
  }

  if (!row.issued_session_token) {
    return sendJson(res, 410, { status: 'consumed', message: 'Session déjà récupérée par la télévision.' });
  }

  const sessionToken = row.issued_session_token;
  // Suppression immédiate du jeton temporaire (collecte à usage unique)
  await supabaseRequest('PATCH', `tv_activation_codes?id=eq.${row.id}`, {
    issued_session_token: null,
  });

  const [userRows, subRows, devRows] = await Promise.all([
    supabaseRequest('GET', `users?id=eq.${row.user_id}&select=*`),
    supabaseRequest('GET', `subscriptions?user_id=eq.${row.user_id}&select=*`),
    supabaseRequest('GET', `devices?id=eq.${row.device_id}&select=*`),
  ]);

  const user = Array.isArray(userRows) ? userRows[0] : null;
  const subRow = Array.isArray(subRows) ? subRows[0] : null;
  const device = Array.isArray(devRows) ? devRows[0] : null;

  return sendJson(res, 200, {
    status: 'completed',
    sessionToken,
    user: user ? sanitizeUser(user) : null,
    subscription: resolveEffectiveSubscription(subRow),
    device: device ? sanitizeDevice(device) : null,
  });
}

async function handleGoogleVerify(req, res) {
  if (!isSupabaseConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED', message: 'Base Supabase non configurée.' });
  }

  const ip = getClientIp(req);
  const rl = await checkRateLimit(`gverify:${ip}`, 'google_verify', 20, 600, 600);
  if (!rl.allowed) {
    await logSecurityEvent('rate_limit_google_verify', ip);
    return sendJson(res, 429, {
      error: 'RATE_LIMITED',
      message: `Trop de tentatives. Réessayez dans ${rl.retryAfterSec}s.`,
    });
  }

  const body = await readJsonBody(req);
  if (body.website || body.hp_field) {
    // Champ honeypot anti-bot
    await logSecurityEvent('honeypot_triggered', ip);
    return sendJson(res, 400, { error: 'BOT_DETECTED', message: 'Requête refusée.' });
  }

  let googleUser;
  try {
    googleUser = await verifyGoogleIdToken(body.idToken);
  } catch (err) {
    await logSecurityEvent('google_token_invalid', ip, null, { reason: err.message });
    return sendJson(res, 401, { error: 'GOOGLE_INVALID', message: err.message });
  }

  const { user, isNewUser, subscription } = await upsertGoogleUser(googleUser, ip);
  if (user.status !== 'active') {
    await logSecurityEvent('suspended_login_attempt', ip, user.id);
    return sendJson(res, 403, {
      error: 'ACCOUNT_SUSPENDED',
      message: 'Ce compte BOKK TV est suspendu ou bloqué par l’administrateur.',
    });
  }

  const normalizedCode = body.code ? normalizeCode(body.code) : null;

  // Cas A : Connexion depuis le téléphone avec un code TV (QR Code)
  if (body.code) {
    if (!normalizedCode) {
      return sendJson(res, 400, { error: 'INVALID_CODE', message: 'Format de code invalide (ex: ABCD-EFGH).' });
    }

    const codeRows = await supabaseRequest(
      'GET',
      `tv_activation_codes?code=eq.${encodeURIComponent(normalizedCode)}&select=*`
    );
    const codeRow = Array.isArray(codeRows) ? codeRows[0] : null;
    if (!codeRow) {
      return sendJson(res, 404, { error: 'CODE_NOT_FOUND', message: 'Code d’activation introuvable.' });
    }

    if (codeRow.status === 'locked' || codeRow.attempts >= MAX_CODE_ATTEMPTS) {
      return sendJson(res, 423, { error: 'CODE_LOCKED', message: 'Code verrouillé après trop de tentatives.' });
    }

    if (codeRow.status !== 'pending' || codeRow.used_at) {
      return sendJson(res, 409, { error: 'CODE_ALREADY_USED', message: 'Ce code a déjà été utilisé.' });
    }

    if (new Date(codeRow.expires_at) <= new Date()) {
      await supabaseRequest('PATCH', `tv_activation_codes?id=eq.${codeRow.id}`, { status: 'expired' });
      return sendJson(res, 410, {
        error: 'CODE_EXPIRED',
        message: 'Ce code a expiré (validité 5 minutes). Actualisez le QR Code sur votre TV.',
      });
    }

    // Associer l'appareil TV (en respectant la limite configurable d'appareils)
    const linkResult = await ensureDeviceAndCreateSession({
      user,
      subscription,
      deviceUid: codeRow.device_uid,
      deviceName: codeRow.device_name,
      deviceType: codeRow.device_type,
      platform: codeRow.platform,
      ipAddress: codeRow.ip_address || ip,
    });

    if (linkResult.limitReached) {
      // Créer temporairement une session web sur /activate pour permettre à l'utilisateur de révoquer une vieille TV
      const webHelperSession = await ensureDeviceAndCreateSession({
        user,
        subscription: { ...subscription, maxDevices: subscription.maxDevices + 10 },
        deviceUid: `web_helper_${user.id.slice(0, 8)}`,
        deviceName: 'Navigateur Activation',
        deviceType: 'web',
        platform: 'web',
        ipAddress: ip,
      });
      // Supprimer l'entrée helper de la liste active visible (en la gardant uniquement en session si besoin)
      const visibleDevices = linkResult.activeDevices.map(sanitizeDevice);
      return sendJson(res, 409, {
        error: 'DEVICE_LIMIT_REACHED',
        message: `Limite atteinte : votre compte ${subscription.plan.toUpperCase()} autorise ${linkResult.maxDevices} appareil(s) connecté(s). Déconnectez un appareil ci-dessous pour associer cette télévision.`,
        maxDevices: linkResult.maxDevices,
        devices: visibleDevices,
        helperToken: webHelperSession.sessionToken,
        user: sanitizeUser(user),
        subscription,
      });
    }

    // Marquer le code utilisé de manière atomique (usage unique strict)
    const claimed = await supabaseRequest(
      'PATCH',
      `tv_activation_codes?id=eq.${codeRow.id}&status=eq.pending&used_at=is.null`,
      {
        status: 'completed',
        user_id: user.id,
        device_id: linkResult.device.id,
        issued_session_token: linkResult.sessionToken,
        used_at: new Date().toISOString(),
        attempts: (codeRow.attempts || 0) + 1,
      },
      { Prefer: 'return=representation' }
    );

    if (!Array.isArray(claimed) || claimed.length === 0) {
      return sendJson(res, 409, { error: 'CODE_RACE_CONFLICT', message: 'Ce code vient déjà d’être utilisé.' });
    }

    const activeDevices = await getActiveDevices(user.id);
    return sendJson(res, 200, {
      success: true,
      mode: 'tv_activated',
      isNewUser,
      user: sanitizeUser(user),
      subscription,
      activatedDevice: sanitizeDevice(linkResult.device),
      devices: activeDevices.map(sanitizeDevice),
    });
  }

  // Cas B : Connexion directe Web / Mobile (sans code TV, ou consultation compte)
  const deviceUid = String(body.deviceUid || `web_${user.id.slice(0, 12)}`).slice(0, 120);
  const deviceName = String(body.deviceName || 'Navigateur Mobile').slice(0, 80);
  const deviceType = ['tv', 'mobile', 'web'].includes(body.deviceType) ? body.deviceType : 'web';
  const platform = String(body.platform || 'web').slice(0, 40);

  const directLink = await ensureDeviceAndCreateSession({
    user,
    subscription,
    deviceUid,
    deviceName,
    deviceType,
    platform,
    ipAddress: ip,
  });

  if (directLink.limitReached) {
    return sendJson(res, 409, {
      error: 'DEVICE_LIMIT_REACHED',
      message: `Limite de ${directLink.maxDevices} appareil(s) atteinte.`,
      maxDevices: directLink.maxDevices,
      devices: directLink.activeDevices.map(sanitizeDevice),
      user: sanitizeUser(user),
      subscription,
    });
  }

  const activeDevices = await getActiveDevices(user.id);
  return sendJson(res, 200, {
    success: true,
    mode: 'direct',
    isNewUser,
    sessionToken: directLink.sessionToken,
    user: sanitizeUser(user),
    subscription,
    device: sanitizeDevice(directLink.device),
    devices: activeDevices.map(sanitizeDevice),
  });
}

async function handleMe(req, res) {
  if (!isSupabaseConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED' });
  }
  const auth = await authenticateBearer(req);
  if (auth.error) {
    return sendJson(res, auth.status, { error: 'UNAUTHORIZED', message: auth.error });
  }
  const activeDevices = await getActiveDevices(auth.user.id);
  return sendJson(res, 200, {
    user: sanitizeUser(auth.user),
    subscription: auth.subscription,
    currentDevice: sanitizeDevice(auth.device),
    devices: activeDevices.filter((d) => !String(d.device_uid || '').startsWith('web_helper_')).map(sanitizeDevice),
  });
}

async function handleDeviceRevoke(req, res) {
  if (!isSupabaseConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED' });
  }
  const auth = await authenticateBearer(req);
  if (auth.error) {
    return sendJson(res, auth.status, { error: 'UNAUTHORIZED', message: auth.error });
  }
  const body = await readJsonBody(req);
  const deviceId = String(body.deviceId || '').trim();
  if (!deviceId) {
    return sendJson(res, 400, { error: 'BAD_REQUEST', message: 'Identifiant appareil requis.' });
  }

  const now = new Date().toISOString();
  const patched = await supabaseRequest(
    'PATCH',
    `devices?id=eq.${encodeURIComponent(deviceId)}&user_id=eq.${auth.user.id}&revoked_at=is.null`,
    { revoked_at: now },
    { Prefer: 'return=representation' }
  );

  if (!Array.isArray(patched) || patched.length === 0) {
    return sendJson(res, 404, { error: 'DEVICE_NOT_FOUND', message: 'Appareil introuvable ou déjà révoqué.' });
  }

  // Révoquer immédiatement toutes les sessions associées à cet appareil
  await supabaseRequest('PATCH', `sessions?device_id=eq.${encodeURIComponent(deviceId)}&revoked_at=is.null`, {
    revoked_at: now,
    is_streaming: false,
  });

  await logSecurityEvent('device_revoked', getClientIp(req), auth.user.id, { deviceId });
  const activeDevices = await getActiveDevices(auth.user.id);

  return sendJson(res, 200, {
    success: true,
    revokedDeviceId: deviceId,
    devices: activeDevices.filter((d) => !String(d.device_uid || '').startsWith('web_helper_')).map(sanitizeDevice),
  });
}

async function handleStreamAuthorize(req, res) {
  if (!isSupabaseConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED' });
  }
  const auth = await authenticateBearer(req);
  if (auth.error) {
    return sendJson(res, auth.status, { allowed: false, code: 'UNAUTHORIZED', message: auth.error });
  }

  const body = await readJsonBody(req);
  const channelId = String(body.channelId || '').slice(0, 120);
  const channelTier = body.tier === 'premium' || body.isPremium === true ? 'premium' : 'free';
  const takeOver = body.takeOver === true;

  // Contrôle strict côté serveur : compte Free vs chaîne Premium
  if (channelTier === 'premium' && !auth.subscription.isPremium) {
    return sendJson(res, 403, {
      allowed: false,
      code: 'PREMIUM_REQUIRED',
      plan: auth.subscription.plan,
      message: 'Cette chaîne ou ce film est réservé aux abonnés BOKK TV Premium.',
    });
  }

  // Contrôle des lectures simultanées
  const staleCutoff = new Date(Date.now() - STREAM_HEARTBEAT_STALE_MS).toISOString();
  const activeStreams = await supabaseRequest(
    'GET',
    `sessions?user_id=eq.${auth.user.id}&revoked_at=is.null&is_streaming=eq.true&stream_heartbeat_at=gt.${encodeURIComponent(staleCutoff)}&select=id,device_id,stream_heartbeat_at`
  );
  const others = (Array.isArray(activeStreams) ? activeStreams : []).filter((s) => s.id !== auth.session.id);

  if (others.length >= auth.subscription.maxConcurrentStreams) {
    if (!takeOver) {
      let otherName = 'un autre écran';
      try {
        const dRows = await supabaseRequest('GET', `devices?id=eq.${others[0].device_id}&select=device_name`);
        if (Array.isArray(dRows) && dRows[0]?.device_name) otherName = dRows[0].device_name;
      } catch {}
      return sendJson(res, 409, {
        allowed: false,
        code: 'CONCURRENCY_LIMIT',
        maxStreams: auth.subscription.maxConcurrentStreams,
        otherDeviceName: otherName,
        message: `Votre compte est déjà utilisé en lecture sur ${otherName}.`,
      });
    }

    // Reprendre la main sur cet écran (arrêter les lectures concurrentes)
    await Promise.all(
      others.map((s) =>
        supabaseRequest('PATCH', `sessions?id=eq.${s.id}`, {
          is_streaming: false,
          stream_channel_id: null,
        })
      )
    );
  }

  await supabaseRequest('PATCH', `sessions?id=eq.${auth.session.id}`, {
    is_streaming: true,
    stream_channel_id: channelId,
    stream_heartbeat_at: new Date().toISOString(),
    last_seen_at: new Date().toISOString(),
  });

  return sendJson(res, 200, {
    allowed: true,
    plan: auth.subscription.plan,
    maxConcurrentStreams: auth.subscription.maxConcurrentStreams,
  });
}

async function handleStreamRelease(req, res) {
  if (!isSupabaseConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED' });
  }
  const auth = await authenticateBearer(req);
  if (auth.error) {
    return sendJson(res, auth.status, { error: 'UNAUTHORIZED' });
  }
  await supabaseRequest('PATCH', `sessions?id=eq.${auth.session.id}`, {
    is_streaming: false,
    stream_channel_id: null,
  });
  return sendJson(res, 200, { success: true });
}

async function handlePaymentClaim(req, res) {
  if (!isSupabaseConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED' });
  }
  const auth = await authenticateBearer(req);
  if (auth.error) {
    return sendJson(res, auth.status, { error: 'UNAUTHORIZED', message: auth.error });
  }
  const body = await readJsonBody(req);
  const planCode = ['1m', '3m', '12m'].includes(body.plan) ? body.plan : '1m';
  const amountMap = { '1m': 3000, '3m': 7500, '12m': 25000 };

  const inserted = await supabaseRequest(
    'POST',
    'payments',
    {
      user_id: auth.user.id,
      provider: 'wave',
      plan_code: planCode,
      amount_fcfa: Number(body.amount) || amountMap[planCode],
      payer_phone: String(body.payerPhone || '').slice(0, 32),
      external_tx_id: String(body.txId || '').slice(0, 80),
      status: 'pending',
      metadata: {
        device_id: auth.device.id,
        device_name: auth.device.device_name,
      },
    },
    { Prefer: 'return=representation' }
  );

  return sendJson(res, 200, { success: true, payment: inserted[0] || null });
}

async function handleLogout(req, res) {
  if (!isSupabaseConfigured()) {
    return sendJson(res, 200, { success: true });
  }
  const auth = await authenticateBearer(req);
  if (!auth.error && auth.session) {
    await supabaseRequest('PATCH', `sessions?id=eq.${auth.session.id}`, {
      revoked_at: new Date().toISOString(),
      is_streaming: false,
    });
  }
  return sendJson(res, 200, { success: true });
}

async function handleAdmin(req, res, urlObj) {
  const secret = getEnv('ADMIN_API_SECRET');
  const provided = String(req.headers['x-admin-secret'] || urlObj.searchParams.get('secret') || '');
  if (!secret || !timingSafeEqualStr(secret, provided)) {
    return sendJson(res, 403, { error: 'FORBIDDEN', message: 'Accès administrateur refusé.' });
  }

  if (req.method === 'GET') {
    const [users, subs, devices, payments] = await Promise.all([
      supabaseRequest('GET', 'users?order=created_at.desc&limit=100&select=*'),
      supabaseRequest('GET', 'subscriptions?select=*'),
      supabaseRequest('GET', 'devices?revoked_at=is.null&select=*'),
      supabaseRequest('GET', 'payments?order=created_at.desc&limit=50&select=*'),
    ]);
    return sendJson(res, 200, { users, subscriptions: subs, devices, payments });
  }

  const body = await readJsonBody(req);
  const action = String(body.action || '');
  const userId = String(body.userId || '');
  if (!userId && action !== 'revoke_device') {
    return sendJson(res, 400, { error: 'userId requis' });
  }

  if (action === 'set_status') {
    const status = ['active', 'suspended', 'banned'].includes(body.status) ? body.status : 'suspended';
    await supabaseRequest('PATCH', `users?id=eq.${userId}`, { status, updated_at: new Date().toISOString() });
    if (status !== 'active') {
      await supabaseRequest('PATCH', `sessions?user_id=eq.${userId}&revoked_at=is.null`, {
        revoked_at: new Date().toISOString(),
        is_streaming: false,
      });
    }
    return sendJson(res, 200, { success: true, status });
  }

  if (action === 'set_plan') {
    const plan = body.plan === 'premium' ? 'premium' : 'free';
    const days = Math.max(1, parseInt(body.days || '30', 10) || 30);
    const limits = getLimits();
    const maxDevices = Math.max(
      1,
      parseInt(body.maxDevices || String(plan === 'premium' ? limits.premiumMaxDevices : limits.freeMaxDevices), 10)
    );
    const expiresAt = plan === 'premium' ? new Date(Date.now() + days * 86400 * 1000).toISOString() : null;

    await supabaseRequest('PATCH', `subscriptions?user_id=eq.${userId}`, {
      plan,
      status: 'active',
      max_devices: maxDevices,
      expires_at: expiresAt,
      updated_at: new Date().toISOString(),
    });
    return sendJson(res, 200, { success: true, plan, expiresAt, maxDevices });
  }

  if (action === 'revoke_device') {
    const deviceId = String(body.deviceId || '');
    if (!deviceId) return sendJson(res, 400, { error: 'deviceId requis' });
    const now = new Date().toISOString();
    await supabaseRequest('PATCH', `devices?id=eq.${deviceId}`, { revoked_at: now });
    await supabaseRequest('PATCH', `sessions?device_id=eq.${deviceId}&revoked_at=is.null`, {
      revoked_at: now,
      is_streaming: false,
    });
    return sendJson(res, 200, { success: true });
  }

  return sendJson(res, 400, { error: 'Action admin inconnue' });
}

// ── Point d'entrée Serverless Vercel ──
module.exports = async (req, res) => {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }

  try {
    const urlObj = new URL(req.url || '/api/auth', 'https://bokktv.vercel.app');
    const rawRoute =
      urlObj.searchParams.get('route') ||
      urlObj.pathname.replace(/^\/api\/auth\/?/, '');
    const route = String(rawRoute || '').replace(/^\/+|\/+$/g, '').toLowerCase();

    if (route === 'config' && req.method === 'GET') return await handleConfig(req, res);
    if (route === 'tv/code' && req.method === 'POST') return await handleTvCode(req, res);
    if (route === 'tv/poll' && req.method === 'GET') return await handleTvPoll(req, res, urlObj);
    if (route === 'google/verify' && req.method === 'POST') return await handleGoogleVerify(req, res);
    if (route === 'me' && req.method === 'GET') return await handleMe(req, res);
    if (route === 'devices/revoke' && req.method === 'POST') return await handleDeviceRevoke(req, res);
    if (route === 'stream/authorize' && req.method === 'POST') return await handleStreamAuthorize(req, res);
    if (route === 'stream/release' && req.method === 'POST') return await handleStreamRelease(req, res);
    if (route === 'payments/claim' && req.method === 'POST') return await handlePaymentClaim(req, res);
    if (route === 'logout' && req.method === 'POST') return await handleLogout(req, res);
    if (route === 'admin') return await handleAdmin(req, res, urlObj);

    return sendJson(res, 404, { error: 'NOT_FOUND', route });
  } catch (err) {
    console.error('[BOKK Auth API Error]', err);
    return sendJson(res, 500, {
      error: 'INTERNAL_ERROR',
      message: err?.message || 'Erreur serveur interne.',
    });
  }
};

