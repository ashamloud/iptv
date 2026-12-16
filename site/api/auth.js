// ═══════════════════════════════════════════════════════════════════
// BOKK TV — API Backend Sécurisée (100% Firebase + Vercel Serverless)
// Firebase Authentication (Google) + Cloud Firestore (Service Account)
// Routes (via vercel.json /api/auth/:route* -> /api/auth?route=:route*)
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
const http = require('http');
const https = require('https');

const FIREBASE_PROJECT_ID = (process.env.FIREBASE_PROJECT_ID || 'bokk-tv').trim();
const FIRESTORE_DOC_ROOT = `projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/${FIRESTORE_DOC_ROOT}`;

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_TTL_SECONDS = 300; // 5 minutes exactement
const SESSION_TTL_DAYS = 30;
const STREAM_HEARTBEAT_STALE_MS = 95 * 1000;
const MAX_CODE_ATTEMPTS = 5;
const RENEW_QR_TTL_SECONDS = 1800; // QR renouvellement valable 30 minutes
const WAVE_BUSINESS_BASE_URL = 'https://pay.wave.com/m/M_sn_cop5B9UJYF8P/c/sn/';

const RENEW_PLANS = {
  '30': { planCode: '1m', durationDays: 30, amountFcfa: 3000, label: '30 jours' },
  '90': { planCode: '3m', durationDays: 90, amountFcfa: 7500, label: '3 mois (90 jours)' },
  '365': { planCode: '12m', durationDays: 365, amountFcfa: 25000, label: '12 mois (365 jours)' },
};

let saTokenCache = { accessToken: '', expiresAt: 0 };
let firebaseCertsCache = { certs: {}, expiresAt: 0 };
let googleJwksCache = { keys: [], expiresAt: 0 };

function getEnv(name, fallback = '') {
  return (process.env[name] || fallback).trim();
}

function parseServiceAccount() {
  const raw = getEnv('FIREBASE_SERVICE_ACCOUNT_JSON');
  if (!raw) return null;
  try {
    // Supporte JSON brut ou encodé en Base64
    const jsonStr = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const parsed = JSON.parse(jsonStr);
    if (parsed.private_key) {
      parsed.private_key = String(parsed.private_key).replace(/\\n/g, '\n');
    }
    return parsed && parsed.client_email && parsed.private_key ? parsed : null;
  } catch {
    return null;
  }
}

function isFirebaseAdminConfigured() {
  return Boolean(parseServiceAccount());
}

function getPepper() {
  const sa = parseServiceAccount();
  return (
    getEnv('AUTH_PEPPER') ||
    (sa && sa.private_key_id ? String(sa.private_key_id) : '') ||
    'bokk-tv-default-pepper'
  );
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
    const chunks = [];
    let total = 0;
    let settled = false;
    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > 2 * 1024 * 1024) {
        settled = true;
        resolve({});
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => {
      if (!settled) {
        settled = true;
        resolve({});
      }
    });
  });
}

function sanitizeDocId(rawId, fallbackPrefix = 'doc') {
  const clean = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 110);
  return clean || `${fallbackPrefix}_${Date.now()}`;
}

function normalizeUrlForMatch(rawUrl) {
  return String(rawUrl || '').trim();
}

function channelSignature(name, url) {
  const cleanUrl = normalizeUrlForMatch(url);
  if (cleanUrl) return `url:${cleanUrl}`;
  return `name:${String(name || '').toLowerCase().trim()}`;
}

const ADULT_M3U_RE = /(\bxxx\b|\bporn|\bporno|\bfor adults|\badult\b|\b18\+|\berotic|\bbrazzers|\bdorcel|\bhustler|\bplayboy|\bsex story|\bhow to have sex|\bsexy\b)/i;

function normalizeM3uFetchUrl(rawUrl) {
  let cleanUrl = String(rawUrl || '').trim().replace(/\s+/g, '');
  if (cleanUrl.includes('get.php') && !cleanUrl.includes('type=')) {
    cleanUrl += (cleanUrl.includes('?') ? '&' : '?') + 'type=m3u_plus&output=ts';
  }
  return cleanUrl;
}

function fetchM3uUrlText(rawUrl, maxBytes = 10 * 1024 * 1024, redirectsLeft = 4) {
  const targetUrl = normalizeM3uFetchUrl(rawUrl);
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch {
      return reject(new Error('URL M3U invalide.'));
    }
    const client = parsed.protocol === 'http:' ? http : https;
    const req = client.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'http:' ? 80 : 443),
        path: parsed.pathname + parsed.search,
        method: 'GET',
        headers: {
          'User-Agent': 'IPTVSmartersPro',
          Accept: '*/*',
        },
        timeout: 12000,
      },
      (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirectsLeft > 0) {
          res.resume();
          const nextUrl = new URL(res.headers.location, targetUrl).href;
          return resolve(fetchM3uUrlText(nextUrl, maxBytes, redirectsLeft - 1));
        }
        if (res.statusCode < 200 || res.statusCode >= 400) {
          res.resume();
          return reject(new Error(`Source HTTP ${res.statusCode}`));
        }
        const chunks = [];
        let total = 0;
        let finished = false;
        res.on('data', (chunk) => {
          if (finished) return;
          if (total + chunk.length > maxBytes) {
            const slice = chunk.subarray(0, maxBytes - total);
            chunks.push(slice);
            total = maxBytes;
            finished = true;
            req.destroy();
            resolve(Buffer.concat(chunks).toString('utf8'));
            return;
          }
          chunks.push(chunk);
          total += chunk.length;
        });
        res.on('end', () => {
          if (!finished) {
            finished = true;
            resolve(Buffer.concat(chunks).toString('utf8'));
          }
        });
        res.on('error', (err) => {
          if (!finished) {
            finished = true;
            reject(err);
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Délai dépassé sur la source M3U.')));
    req.end();
  });
}

function parseM3uServerText(content, prefix = 'm3u', deletedKeys = [], maxItems = 5000) {
  const cleanContent = String(content || '').replace(/^\uFEFF/, '');
  const lines = cleanContent.split(/\r?\n/);
  const deletedSet = new Set((deletedKeys || []).map((k) => String(k || '').trim().toLowerCase()));
  const rawParsed = [];
  let cur = null;
  let skipNextUrl = false;
  let counter = 1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line.toUpperCase().startsWith('#EXTINF:')) {
      skipNextUrl = false;
      const logoMatch = line.match(/tvg-logo=["']([^"']+)["']/i);
      const logo = logoMatch ? logoMatch[1].trim() : '';
      const groupMatch = line.match(/group-title=["']([^"']+)["']/i);
      const rawGroup = groupMatch ? groupMatch[1].trim() : 'Général';
      const commaIdx = line.lastIndexOf(',');
      const name = commaIdx !== -1 ? line.substring(commaIdx + 1).trim() : `Chaîne ${counter}`;

      const lowGroup = rawGroup.toLowerCase();
      const lowName = name.toLowerCase();
      if (ADULT_M3U_RE.test(`${lowGroup} ${lowName}`)) {
        cur = null;
        skipNextUrl = true;
        continue;
      }

      let category = 'tous';
      if (lowGroup.includes('sport') || lowName.includes('sport') || lowName.includes('bein') || lowName.includes('canal+ sport')) {
        category = 'sport';
      } else if (lowGroup.includes('cin') || lowGroup.includes('film') || lowGroup.includes('movie') || lowGroup.includes('series')) {
        category = 'cinema';
      } else if (lowGroup.includes('senegal') || lowName.includes('rts') || lowName.includes('2stv') || lowName.includes('tfm')) {
        category = 'senegal';
      } else if (lowGroup.includes('franc') || lowGroup.includes('tnt') || lowName.includes('tf1') || lowName.includes('m6')) {
        category = 'francophone';
      } else if (lowGroup.includes('doc') || lowName.includes('discovery') || lowName.includes('nat geo')) {
        category = 'documentaire';
      } else if (lowGroup.includes('jeun') || lowGroup.includes('kid') || lowName.includes('disney') || lowName.includes('gulli')) {
        category = 'jeunesse';
      } else if (lowGroup.includes('mus') || lowName.includes('trace') || lowName.includes('mtv')) {
        category = 'music';
      } else if (lowGroup.includes('uk') || lowGroup.includes('usa') || lowGroup.includes('english')) {
        category = 'uk';
      } else if (lowGroup.includes('esp')) {
        category = 'espagne';
      } else if (lowGroup.includes('germ') || lowGroup.includes('allem')) {
        category = 'allemagne';
      } else if (lowGroup.includes('ital')) {
        category = 'italie';
      }

      let badge = 'M3U';
      if (lowName.includes('4k')) badge = '4K';
      else if (lowName.includes('fhd') || lowName.includes('1080')) badge = 'FHD';
      else if (lowName.includes('hd') || lowName.includes('720')) badge = 'HD';

      cur = {
        id: `${prefix}_${counter++}`,
        name,
        category,
        group: rawGroup,
        desc: rawGroup,
        logo,
        badge,
        type: 'hls',
      };
    } else if (/^https?:\/\//i.test(line)) {
      if (skipNextUrl) {
        skipNextUrl = false;
        cur = null;
        continue;
      }
      if (!cur) {
        cur = {
          id: `${prefix}_${counter}`,
          name: `Chaîne ${counter}`,
          category: 'tous',
          group: 'M3U',
          desc: 'M3U',
          logo: '',
          badge: 'M3U',
          type: 'hls',
        };
        counter++;
      }
      cur.url = line;
      if (line.toLowerCase().includes('.ts') || line.toLowerCase().includes('/live/')) {
        cur.type = 'ts';
      }
      const sigUrl = `url:${line.trim().toLowerCase()}`;
      const sigName = `name:${String(cur.name || '').toLowerCase().trim()}`;
      if (!deletedSet.has(sigUrl) && !deletedSet.has(sigName)) {
        rawParsed.push(cur);
      }
      cur = null;
    }
  }

  if (rawParsed.length > maxItems) {
    const liveOnly = rawParsed.filter((c) => !/\.(mp4|mkv|avi|mov)$/i.test(String(c.url || '').split('?')[0]));
    return (liveOnly.length > 0 ? liveOnly : rawParsed).slice(0, maxItems);
  }
  return rawParsed;
}

async function writePlaylistChunksServer(playlistId, channels, deletedKeys = []) {
  const existingChunks = await fsListSubcollection('m3u_playlists', playlistId, 'chunks', 250);
  if (existingChunks.length > 0) {
    for (let i = 0; i < existingChunks.length; i += 40) {
      const batch = existingChunks.slice(i, i + 40);
      await Promise.all(batch.map((c) => fsDeleteSubdoc('m3u_playlists', playlistId, 'chunks', c.id)));
    }
  }

  const deletedSet = new Set((deletedKeys || []).map((k) => String(k || '').trim().toLowerCase()));
  const filtered = (channels || []).filter((c) => {
    if (!c || !c.name || !c.url) return false;
    if (ADULT_M3U_RE.test(`${c.name} ${c.group || ''}`)) return false;
    const sigUrl = `url:${String(c.url || '').trim().toLowerCase()}`;
    const sigName = `name:${String(c.name || '').toLowerCase().trim()}`;
    return !deletedSet.has(sigUrl) && !deletedSet.has(sigName);
  });

  const CHUNK_SIZE = 200;
  const tasks = [];
  for (let i = 0; i < filtered.length; i += CHUNK_SIZE) {
    const slice = filtered.slice(i, i + CHUNK_SIZE);
    const idx = Math.floor(i / CHUNK_SIZE);
    const chunkDocId = String(idx).padStart(5, '0');
    tasks.push(() =>
      fsSetSubdoc('m3u_playlists', playlistId, 'chunks', chunkDocId, {
        chunkIndex: idx,
        channelsJson: JSON.stringify(slice),
      })
    );
  }
  for (let b = 0; b < tasks.length; b += 8) {
    await Promise.all(tasks.slice(b, b + 8).map((fn) => fn()));
  }
  return filtered.length;
}

function httpsRequest(urlStr, method = 'GET', bodyStr = null, headers = {}) {
  const target = new URL(urlStr);
  const reqHeaders = { ...headers };
  if (bodyStr !== null) {
    reqHeaders['Content-Length'] = Buffer.byteLength(bodyStr);
  }
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: target.hostname,
        port: target.port || 443,
        path: target.pathname + target.search,
        method,
        headers: reqHeaders,
        timeout: 10000,
      },
      (res) => {
        let raw = '';
        res.on('data', (d) => (raw += d));
        res.on('end', () => {
          let parsed = null;
          try {
            parsed = raw ? JSON.parse(raw) : null;
          } catch {
            parsed = raw;
          }
          resolve({ status: res.statusCode, headers: res.headers, data: parsed });
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('HTTP timeout')));
    if (bodyStr !== null) req.write(bodyStr);
    req.end();
  });
}

// ── Authentification Service Account Google OAuth2 (JWT RS256, zéro npm) ──
async function getServiceAccessToken() {
  const nowSec = Math.floor(Date.now() / 1000);
  if (saTokenCache.accessToken && nowSec < saTokenCache.expiresAt - 120) {
    return saTokenCache.accessToken;
  }

  const sa = parseServiceAccount();
  if (!sa) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON_MISSING');
  }

  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claim = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  ).toString('base64url');

  const signingInput = `${header}.${claim}`;
  const signature = crypto.sign('RSA-SHA256', Buffer.from(signingInput, 'utf8'), sa.private_key).toString('base64url');
  const assertion = `${signingInput}.${signature}`;

  const formBody = `grant_type=${encodeURIComponent(
    'urn:ietf:params:oauth:grant-type:jwt-bearer'
  )}&assertion=${encodeURIComponent(assertion)}`;

  const resp = await httpsRequest('https://oauth2.googleapis.com/token', 'POST', formBody, {
    'Content-Type': 'application/x-www-form-urlencoded',
  });

  if (resp.status < 200 || resp.status >= 300 || !resp.data?.access_token) {
    throw new Error(resp.data?.error_description || 'Impossible d’obtenir le jeton Firebase Admin.');
  }

  saTokenCache = {
    accessToken: resp.data.access_token,
    expiresAt: nowSec + Number(resp.data.expires_in || 3600),
  };
  return saTokenCache.accessToken;
}

// ── Encodeur / Décodeur Firestore REST ──
function toFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (val instanceof Date) return { timestampValue: val.toISOString() };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => toFirestoreValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function toFirestoreFields(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (v !== undefined) fields[k] = toFirestoreValue(v);
  }
  return fields;
}

function fromFirestoreValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('nullValue' in v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return parseInt(v.integerValue, 10);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) {
    return (v.arrayValue?.values || []).map((item) => fromFirestoreValue(item));
  }
  if ('mapValue' in v) {
    return fromFirestoreFields(v.mapValue?.fields || {});
  }
  return null;
}

function fromFirestoreFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields || {})) {
    out[k] = fromFirestoreValue(v);
  }
  return out;
}

function fromFirestoreDoc(doc) {
  if (!doc || !doc.name) return null;
  const parts = String(doc.name).split('/');
  const id = parts[parts.length - 1];
  return { id, ...fromFirestoreFields(doc.fields || {}) };
}

async function fsGetDoc(collection, docId) {
  const token = await getServiceAccessToken();
  const url = `${FIRESTORE_BASE}/${collection}/${encodeURIComponent(docId)}`;
  const resp = await httpsRequest(url, 'GET', null, { Authorization: `Bearer ${token}` });
  if (resp.status === 404) return null;
  if (resp.status < 200 || resp.status >= 300) {
    throw new Error(resp.data?.error?.message || `Firestore GET ${resp.status}`);
  }
  return fromFirestoreDoc(resp.data);
}

async function fsSetDoc(collection, docId, data) {
  const token = await getServiceAccessToken();
  const url = `${FIRESTORE_BASE}/${collection}/${encodeURIComponent(docId)}`;
  const body = JSON.stringify({ fields: toFirestoreFields(data) });
  const resp = await httpsRequest(url, 'PATCH', body, {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  });
  if (resp.status < 200 || resp.status >= 300) {
    throw new Error(resp.data?.error?.message || `Firestore SET ${resp.status}`);
  }
  return fromFirestoreDoc(resp.data);
}

async function fsPatchDoc(collection, docId, updates) {
  const token = await getServiceAccessToken();
  const keys = Object.keys(updates).filter((k) => updates[k] !== undefined);
  const masks = keys.map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
  const url = `${FIRESTORE_BASE}/${collection}/${encodeURIComponent(docId)}?${masks}`;
  const body = JSON.stringify({ fields: toFirestoreFields(updates) });
  const resp = await httpsRequest(url, 'PATCH', body, {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  });
  if (resp.status < 200 || resp.status >= 300) {
    throw new Error(resp.data?.error?.message || `Firestore PATCH ${resp.status}`);
  }
  return fromFirestoreDoc(resp.data);
}

// Requête Firestore sur 1 champ (zéro index composite requis)
async function fsQueryEquals(collection, fieldPath, value, limit = 100) {
  const token = await getServiceAccessToken();
  const url = `${FIRESTORE_BASE}:runQuery`;
  const payload = {
    structuredQuery: {
      from: [{ collectionId: collection }],
      where: {
        fieldFilter: {
          field: { fieldPath },
          op: 'EQUAL',
          value: toFirestoreValue(value),
        },
      },
      limit,
    },
  };
  const resp = await httpsRequest(url, 'POST', JSON.stringify(payload), {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  });
  if (resp.status < 200 || resp.status >= 300) {
    throw new Error(resp.data?.[0]?.error?.message || `Firestore QUERY ${resp.status}`);
  }
  if (!Array.isArray(resp.data)) return [];
  return resp.data.filter((item) => item.document).map((item) => fromFirestoreDoc(item.document));
}

async function fsListCollection(collection, pageSize = 100) {
  const token = await getServiceAccessToken();
  const url = `${FIRESTORE_BASE}/${collection}?pageSize=${pageSize}`;
  const resp = await httpsRequest(url, 'GET', null, { Authorization: `Bearer ${token}` });
  if (resp.status < 200 || resp.status >= 300) {
    throw new Error(resp.data?.error?.message || `Firestore LIST ${resp.status}`);
  }
  const docs = Array.isArray(resp.data?.documents) ? resp.data.documents : [];
  return docs.map(fromFirestoreDoc).filter(Boolean);
}

async function fsListAll(collection, pageSize = 200, maxPages = 10) {
  const token = await getServiceAccessToken();
  const out = [];
  let pageToken = '';
  for (let p = 0; p < maxPages; p++) {
    const q = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
    const url = `${FIRESTORE_BASE}/${collection}?pageSize=${pageSize}${q}`;
    const resp = await httpsRequest(url, 'GET', null, { Authorization: `Bearer ${token}` });
    if (resp.status < 200 || resp.status >= 300) break;
    const docs = Array.isArray(resp.data?.documents) ? resp.data.documents : [];
    out.push(...docs.map(fromFirestoreDoc).filter(Boolean));
    pageToken = resp.data?.nextPageToken || '';
    if (!pageToken) break;
  }
  return out;
}

async function fsDeleteDoc(collection, docId) {
  const token = await getServiceAccessToken();
  const url = `${FIRESTORE_BASE}/${collection}/${encodeURIComponent(docId)}`;
  const resp = await httpsRequest(url, 'DELETE', null, { Authorization: `Bearer ${token}` });
  if (resp.status === 404) return true;
  if (resp.status < 200 || resp.status >= 300) {
    throw new Error(resp.data?.error?.message || `Firestore DELETE ${resp.status}`);
  }
  return true;
}

async function fsSetSubdoc(parentCollection, parentId, subcollection, docId, data) {
  const token = await getServiceAccessToken();
  const url = `${FIRESTORE_BASE}/${parentCollection}/${encodeURIComponent(parentId)}/${subcollection}/${encodeURIComponent(docId)}`;
  const body = JSON.stringify({ fields: toFirestoreFields(data) });
  const resp = await httpsRequest(url, 'PATCH', body, {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  });
  if (resp.status < 200 || resp.status >= 300) {
    throw new Error(resp.data?.error?.message || `Firestore SET SUBDOC ${resp.status}`);
  }
  return fromFirestoreDoc(resp.data);
}

async function fsListSubcollection(parentCollection, parentId, subcollection, pageSize = 200) {
  const token = await getServiceAccessToken();
  const out = [];
  let pageToken = '';
  for (let p = 0; p < 15; p++) {
    const q = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
    const url = `${FIRESTORE_BASE}/${parentCollection}/${encodeURIComponent(parentId)}/${subcollection}?pageSize=${pageSize}${q}`;
    const resp = await httpsRequest(url, 'GET', null, { Authorization: `Bearer ${token}` });
    if (resp.status < 200 || resp.status >= 300) break;
    const docs = Array.isArray(resp.data?.documents) ? resp.data.documents : [];
    out.push(...docs.map(fromFirestoreDoc).filter(Boolean));
    pageToken = resp.data?.nextPageToken || '';
    if (!pageToken) break;
  }
  return out;
}

async function fsDeleteSubdoc(parentCollection, parentId, subcollection, docId) {
  const token = await getServiceAccessToken();
  const url = `${FIRESTORE_BASE}/${parentCollection}/${encodeURIComponent(parentId)}/${subcollection}/${encodeURIComponent(docId)}`;
  const resp = await httpsRequest(url, 'DELETE', null, { Authorization: `Bearer ${token}` });
  if (resp.status === 404) return true;
  if (resp.status < 200 || resp.status >= 300) {
    throw new Error(resp.data?.error?.message || `Firestore DELETE SUBDOC ${resp.status}`);
  }
  return true;
}

// ── Vérification cryptographique JWT Firebase Auth (RS256) + repli Google OAuth ──
async function getFirebasePublicCerts() {
  const now = Date.now();
  if (Object.keys(firebaseCertsCache.certs).length > 0 && now < firebaseCertsCache.expiresAt) {
    return firebaseCertsCache.certs;
  }
  const resp = await httpsRequest(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  let ttlMs = 3600 * 1000;
  const cc = String(resp.headers['cache-control'] || '');
  const m = cc.match(/max-age=(\d+)/i);
  if (m) ttlMs = Math.max(60, parseInt(m[1], 10)) * 1000;
  firebaseCertsCache = { certs: resp.data || {}, expiresAt: now + ttlMs };
  return firebaseCertsCache.certs;
}

async function getGoogleJwks() {
  const now = Date.now();
  if (googleJwksCache.keys.length > 0 && now < googleJwksCache.expiresAt) {
    return googleJwksCache.keys;
  }
  const resp = await httpsRequest('https://www.googleapis.com/oauth2/v3/certs');
  const keys = Array.isArray(resp.data?.keys) ? resp.data.keys : [];
  let ttlMs = 3600 * 1000;
  const cc = String(resp.headers['cache-control'] || '');
  const m = cc.match(/max-age=(\d+)/i);
  if (m) ttlMs = Math.max(60, parseInt(m[1], 10)) * 1000;
  googleJwksCache = { keys, expiresAt: now + ttlMs };
  return keys;
}

function decodeBase64UrlJson(segment) {
  return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
}

async function verifyAuthIdToken(idToken) {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Jeton d’authentification Google manquant.');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Format de jeton invalide.');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson(headerB64);
  const payload = decodeBase64UrlJson(payloadB64);

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Algorithme ou clé de signature invalide.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || Number(payload.exp) <= nowSec) {
    throw new Error('Session Google expirée. Veuillez vous reconnecter.');
  }

  const expectedFirebaseIssuer = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
  const isFirebaseToken = payload.iss === expectedFirebaseIssuer;

  if (isFirebaseToken) {
    if (payload.aud !== FIREBASE_PROJECT_ID) {
      throw new Error('Projet Firebase non autorisé.');
    }
    const certs = await getFirebasePublicCerts();
    const pemCert = certs[header.kid];
    if (!pemCert) {
      throw new Error('Certificat public Firebase introuvable.');
    }
    const validSig = crypto.verify(
      'RSA-SHA256',
      Buffer.from(`${headerB64}.${payloadB64}`, 'utf8'),
      pemCert,
      Buffer.from(sigB64, 'base64url')
    );
    if (!validSig) {
      throw new Error('Signature Firebase invalide.');
    }
    if (!payload.sub || !payload.email) {
      throw new Error('Compte Google sans adresse e-mail valide.');
    }

    const googleSub =
      (payload.firebase &&
        payload.firebase.identities &&
        Array.isArray(payload.firebase.identities['google.com']) &&
        payload.firebase.identities['google.com'][0]) ||
      payload.sub;

    return {
      sub: String(googleSub),
      firebaseUid: String(payload.sub),
      email: String(payload.email).toLowerCase(),
      name: String(payload.name || payload.email.split('@')[0] || 'Abonné BOKK'),
      picture: payload.picture ? String(payload.picture) : null,
    };
  }

  // Repli : vérification directe d'un ID Token Google Identity Services
  if (payload.iss !== 'https://accounts.google.com' && payload.iss !== 'accounts.google.com') {
    throw new Error('Émetteur de jeton non reconnu.');
  }
  const allowedClientIds = getAllowedGoogleClientIds();
  if (allowedClientIds.length === 0 || !allowedClientIds.includes(payload.aud)) {
    throw new Error('Client ID Google non autorisé.');
  }
  const keys = await getGoogleJwks();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    throw new Error('Clé publique Google introuvable.');
  }
  const pubKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const validSig = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${headerB64}.${payloadB64}`, 'utf8'),
    pubKey,
    Buffer.from(sigB64, 'base64url')
  );
  if (!validSig || !payload.sub || !payload.email || payload.email_verified !== true) {
    throw new Error('Jeton Google invalide ou e-mail non vérifié.');
  }

  return {
    sub: String(payload.sub),
    firebaseUid: String(payload.sub),
    email: String(payload.email).toLowerCase(),
    name: String(payload.name || payload.email.split('@')[0] || 'Abonné BOKK'),
    picture: payload.picture ? String(payload.picture) : null,
  };
}

// ── Rate-Limiting & Audit Sécurité (Firestore) ──
async function checkRateLimit(rawKey, action, maxHits, windowSec, blockSec = 300) {
  try {
    const keyHash = sha256(`rl:${action}:${rawKey}`);
    const now = new Date();
    const existing = await fsGetDoc('auth_rate_limits', keyHash);

    if (!existing) {
      await fsSetDoc('auth_rate_limits', keyHash, {
        keyHash,
        action,
        hitCount: 1,
        windowStart: now,
        blockedUntil: null,
      });
      return { allowed: true };
    }

    if (existing.blockedUntil && new Date(existing.blockedUntil) > now) {
      const retryAfterSec = Math.ceil((new Date(existing.blockedUntil).getTime() - now.getTime()) / 1000);
      return { allowed: false, retryAfterSec };
    }

    const windowExpired = now.getTime() - new Date(existing.windowStart).getTime() > windowSec * 1000;
    const nextCount = windowExpired ? 1 : (existing.hitCount || 0) + 1;
    const nextBlockedUntil = !windowExpired && nextCount > maxHits ? new Date(now.getTime() + blockSec * 1000) : null;

    await fsPatchDoc('auth_rate_limits', keyHash, {
      hitCount: nextCount,
      windowStart: windowExpired ? now : new Date(existing.windowStart),
      blockedUntil: nextBlockedUntil,
    });

    if (nextBlockedUntil) {
      return { allowed: false, retryAfterSec: blockSec };
    }
    return { allowed: true };
  } catch {
    return { allowed: true };
  }
}

async function logSecurityEvent(eventType, ipAddress, userId = null, details = {}) {
  try {
    const eventId = `evt_${Date.now()}_${generateRandomToken(6)}`;
    await fsSetDoc('security_events', eventId, {
      eventType,
      ipAddress: ipAddress || '',
      userId: userId || '',
      detailsJson: JSON.stringify(details || {}),
      createdAt: new Date(),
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
  const isExpired = subRow.expiresAt ? new Date(subRow.expiresAt).getTime() <= now : false;
  const effectivePlan = subRow.plan === 'premium' && subRow.status === 'active' && !isExpired ? 'premium' : 'free';
  return {
    plan: effectivePlan,
    status: effectivePlan === 'premium' ? 'active' : isExpired && subRow.plan === 'premium' ? 'expired' : subRow.status || 'active',
    maxDevices:
      effectivePlan === 'premium'
        ? Math.max(Number(subRow.maxDevices || limits.premiumMaxDevices), limits.premiumMaxDevices)
        : Number(subRow.maxDevices || limits.freeMaxDevices),
    maxConcurrentStreams:
      effectivePlan === 'premium'
        ? Math.max(Number(subRow.maxConcurrentStreams || limits.premiumMaxStreams), limits.premiumMaxStreams)
        : Number(subRow.maxConcurrentStreams || limits.freeMaxStreams),
    expiresAt: subRow.expiresAt || null,
    isPremium: effectivePlan === 'premium',
  };
}

function sanitizeUser(u) {
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    avatarUrl: u.avatarUrl || null,
    status: u.status,
    role: u.role || 'user',
    createdAt: u.createdAt,
  };
}

function sanitizeDevice(d) {
  return {
    id: d.id,
    deviceUid: d.deviceUid,
    deviceName: d.deviceName,
    deviceType: d.deviceType,
    platform: d.platform,
    lastSeenAt: d.lastSeenAt,
    createdAt: d.createdAt,
  };
}

async function upsertGoogleUser(googleUser, ipAddress) {
  const limits = getLimits();
  // 1 seul compte BOKK TV par adresse Google (ID déterministe sur google_sub)
  const docId = `usr_${crypto.createHash('sha256').update(googleUser.sub).digest('hex').slice(0, 24)}`;
  let user = await fsGetDoc('users', docId);
  let isNewUser = false;

  if (!user) {
    // Repli par e-mail pour éviter les doublons
    const byEmail = await fsQueryEquals('users', 'email', googleUser.email, 1);
    if (byEmail.length > 0) {
      user = byEmail[0];
    }
  }

  const now = new Date();
  if (!user) {
    isNewUser = true;
    user = await fsSetDoc('users', docId, {
      googleSub: googleUser.sub,
      firebaseUid: googleUser.firebaseUid,
      email: googleUser.email,
      fullName: googleUser.name,
      avatarUrl: googleUser.picture || '',
      role: 'user',
      status: 'active',
      suspiciousScore: 0,
      lastIp: ipAddress,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: now,
    });

    await fsSetDoc('subscriptions', user.id, {
      userId: user.id,
      plan: 'free',
      status: 'active',
      maxDevices: limits.freeMaxDevices,
      maxConcurrentStreams: limits.freeMaxStreams,
      startedAt: now,
      expiresAt: null,
      updatedAt: now,
    });
  } else {
    user = await fsPatchDoc('users', user.id, {
      googleSub: googleUser.sub,
      firebaseUid: googleUser.firebaseUid,
      fullName: googleUser.name || user.fullName,
      avatarUrl: googleUser.picture || user.avatarUrl || '',
      lastIp: ipAddress,
      lastLoginAt: now,
      updatedAt: now,
    });
  }

  let subRow = await fsGetDoc('subscriptions', user.id);
  if (!subRow) {
    subRow = await fsSetDoc('subscriptions', user.id, {
      userId: user.id,
      plan: 'free',
      status: 'active',
      maxDevices: limits.freeMaxDevices,
      maxConcurrentStreams: limits.freeMaxStreams,
      startedAt: now,
      expiresAt: null,
      updatedAt: now,
    });
  }

  return {
    user,
    isNewUser,
    subscription: resolveEffectiveSubscription(subRow),
  };
}

async function getActiveDevices(userId) {
  const all = await fsQueryEquals('devices', 'userId', userId, 50);
  return all
    .filter((d) => !d.revokedAt)
    .sort((a, b) => new Date(b.lastSeenAt || 0).getTime() - new Date(a.lastSeenAt || 0).getTime());
}

async function ensureDeviceAndCreateSession({ user, subscription, deviceUid, deviceName, deviceType, platform, ipAddress, bypassLimit = false }) {
  const activeDevices = await getActiveDevices(user.id);
  const existing = activeDevices.find((d) => d.deviceUid === deviceUid);
  const now = new Date();
  let device;

  if (!existing) {
    if (!bypassLimit && activeDevices.length >= subscription.maxDevices) {
      return {
        limitReached: true,
        maxDevices: subscription.maxDevices,
        activeDevices,
      };
    }

    const devDocId = `dev_${crypto
      .createHash('sha256')
      .update(`${user.id}:${deviceUid}:${Date.now()}`)
      .digest('hex')
      .slice(0, 24)}`;

    device = await fsSetDoc('devices', devDocId, {
      userId: user.id,
      deviceUid,
      deviceName: deviceName || (deviceType === 'tv' ? 'BOKK Smart TV' : 'Appareil Mobile'),
      deviceType: ['tv', 'mobile', 'web'].includes(deviceType) ? deviceType : 'tv',
      platform: platform || 'android',
      lastIp: ipAddress,
      revokedAt: null,
      lastSeenAt: now,
      createdAt: now,
    });
  } else {
    device = await fsPatchDoc('devices', existing.id, {
      deviceName: deviceName || existing.deviceName,
      lastIp: ipAddress,
      lastSeenAt: now,
    });
  }

  const rawSessionToken = `bk_sess_${generateRandomToken(32)}`;
  const tokenHash = sha256(rawSessionToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86400 * 1000);

  await fsSetDoc('sessions', tokenHash, {
    userId: user.id,
    deviceId: device.id,
    tokenHash,
    ipAddress,
    isStreaming: false,
    streamChannelId: null,
    streamHeartbeatAt: null,
    expiresAt,
    revokedAt: null,
    createdAt: now,
    lastSeenAt: now,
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
  const session = await fsGetDoc('sessions', tokenHash);
  if (!session || session.revokedAt) {
    return { error: 'Session invalide ou révoquée.', status: 401 };
  }
  if (new Date(session.expiresAt) <= new Date()) {
    return { error: 'Session expirée. Veuillez reconnecter cet appareil.', status: 401 };
  }

  const [user, device, subRow] = await Promise.all([
    fsGetDoc('users', session.userId),
    fsGetDoc('devices', session.deviceId),
    fsGetDoc('subscriptions', session.userId),
  ]);

  if (!user || user.status !== 'active') {
    return { error: 'Ce compte BOKK TV est suspendu ou désactivé.', status: 403 };
  }
  if (!device || device.revokedAt) {
    return { error: 'Cet appareil a été déconnecté à distance.', status: 401 };
  }

  fsPatchDoc('sessions', session.id, { lastSeenAt: new Date() }).catch(() => {});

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
  return sendJson(res, 200, {
    configured: isFirebaseAdminConfigured(),
    firebaseReady: isFirebaseAdminConfigured(),
    projectId: FIREBASE_PROJECT_ID,
    googleClientId: getAllowedGoogleClientIds()[0] || '',
    freeMaxDevices: limits.freeMaxDevices,
    premiumMaxDevices: limits.premiumMaxDevices,
    codeTtlSeconds: CODE_TTL_SECONDS,
  });
}

async function handleTvCode(req, res) {
  if (!isFirebaseAdminConfigured()) {
    return sendJson(res, 503, {
      error: 'SERVER_NOT_CONFIGURED',
      message: 'FIREBASE_SERVICE_ACCOUNT_JSON non configuré sur Vercel.',
    });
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
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CODE_TTL_SECONDS * 1000);

  await fsSetDoc('tv_activation_codes', code, {
    code,
    pollSecretHash: sha256(pollSecret),
    deviceUid,
    deviceName,
    deviceType,
    platform,
    ipAddress: ip,
    status: 'pending',
    attempts: 0,
    userId: null,
    deviceId: null,
    issuedSessionToken: null,
    expiresAt,
    usedAt: null,
    createdAt: now,
  });

  const limits = getLimits();
  const activationUrl = `${limits.publicBaseUrl}/activate?code=${encodeURIComponent(code)}`;

  return sendJson(res, 200, {
    code,
    pollSecret,
    activationUrl,
    expiresAt: expiresAt.toISOString(),
    expiresInSeconds: CODE_TTL_SECONDS,
  });
}

async function handleTvPoll(req, res, urlObj) {
  if (!isFirebaseAdminConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED' });
  }
  const code = normalizeCode(urlObj.searchParams.get('code'));
  const pollSecret = urlObj.searchParams.get('pollSecret') || '';
  if (!code || !pollSecret) {
    return sendJson(res, 400, { error: 'BAD_REQUEST', message: 'Code ou secret manquant.' });
  }

  const row = await fsGetDoc('tv_activation_codes', code);
  if (!row) {
    return sendJson(res, 404, { status: 'not_found', message: 'Code introuvable.' });
  }
  if (!timingSafeEqualStr(row.pollSecretHash, sha256(pollSecret))) {
    return sendJson(res, 403, { status: 'forbidden', message: 'Jeton de vérification invalide.' });
  }

  const now = new Date();
  if (row.status === 'locked') {
    return sendJson(res, 200, { status: 'locked', message: 'Code verrouillé après trop de tentatives.' });
  }
  if (row.status === 'pending' && new Date(row.expiresAt) <= now) {
    await fsPatchDoc('tv_activation_codes', code, { status: 'expired' });
    return sendJson(res, 200, { status: 'expired', message: 'Code expiré (5 min écoulées).' });
  }
  if (row.status === 'expired') {
    return sendJson(res, 200, { status: 'expired', message: 'Code expiré.' });
  }
  if (row.status !== 'completed') {
    return sendJson(res, 200, { status: 'pending' });
  }

  if (!row.issuedSessionToken) {
    return sendJson(res, 410, { status: 'consumed', message: 'Session déjà récupérée par la télévision.' });
  }

  const sessionToken = row.issuedSessionToken;
  await fsPatchDoc('tv_activation_codes', code, { issuedSessionToken: null });

  const [user, subRow, device] = await Promise.all([
    fsGetDoc('users', row.userId),
    fsGetDoc('subscriptions', row.userId),
    fsGetDoc('devices', row.deviceId),
  ]);

  return sendJson(res, 200, {
    status: 'completed',
    sessionToken,
    user: user ? sanitizeUser(user) : null,
    subscription: resolveEffectiveSubscription(subRow),
    device: device ? sanitizeDevice(device) : null,
  });
}

async function handleGoogleVerify(req, res) {
  if (!isFirebaseAdminConfigured()) {
    return sendJson(res, 503, {
      error: 'SERVER_NOT_CONFIGURED',
      message: 'FIREBASE_SERVICE_ACCOUNT_JSON non configuré sur Vercel.',
    });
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
    await logSecurityEvent('honeypot_triggered', ip);
    return sendJson(res, 400, { error: 'BOT_DETECTED', message: 'Requête refusée.' });
  }

  let googleUser;
  try {
    googleUser = await verifyAuthIdToken(body.idToken);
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

  // Cas A : Code d'activation TV (QR Code)
  if (body.code) {
    const normalizedCode = normalizeCode(body.code);
    if (!normalizedCode) {
      return sendJson(res, 400, { error: 'INVALID_CODE', message: 'Format de code invalide (ex: ABCD-EFGH).' });
    }

    const codeRow = await fsGetDoc('tv_activation_codes', normalizedCode);
    if (!codeRow) {
      return sendJson(res, 404, { error: 'CODE_NOT_FOUND', message: 'Code d’activation introuvable.' });
    }
    if (codeRow.status === 'locked' || (codeRow.attempts || 0) >= MAX_CODE_ATTEMPTS) {
      return sendJson(res, 423, { error: 'CODE_LOCKED', message: 'Code verrouillé après trop de tentatives.' });
    }
    if (codeRow.status !== 'pending' || codeRow.usedAt) {
      return sendJson(res, 409, { error: 'CODE_ALREADY_USED', message: 'Ce code a déjà été utilisé.' });
    }
    if (new Date(codeRow.expiresAt) <= new Date()) {
      await fsPatchDoc('tv_activation_codes', normalizedCode, { status: 'expired' });
      return sendJson(res, 410, {
        error: 'CODE_EXPIRED',
        message: 'Ce code a expiré (validité 5 minutes). Actualisez le QR Code sur votre TV.',
      });
    }

    const linkResult = await ensureDeviceAndCreateSession({
      user,
      subscription,
      deviceUid: codeRow.deviceUid,
      deviceName: codeRow.deviceName,
      deviceType: codeRow.deviceType,
      platform: codeRow.platform,
      ipAddress: codeRow.ipAddress || ip,
    });

    if (linkResult.limitReached) {
      const webHelperSession = await ensureDeviceAndCreateSession({
        user,
        subscription,
        deviceUid: `web_helper_${user.id}`,
        deviceName: 'Navigateur Activation',
        deviceType: 'web',
        platform: 'web',
        ipAddress: ip,
        bypassLimit: true,
      });

      const visibleDevices = linkResult.activeDevices
        .filter((d) => !String(d.deviceUid || '').startsWith('web_helper_'))
        .map(sanitizeDevice);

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

    await fsPatchDoc('tv_activation_codes', normalizedCode, {
      status: 'completed',
      userId: user.id,
      deviceId: linkResult.device.id,
      issuedSessionToken: linkResult.sessionToken,
      usedAt: new Date(),
      attempts: (codeRow.attempts || 0) + 1,
    });

    const activeDevices = (await getActiveDevices(user.id)).filter(
      (d) => !String(d.deviceUid || '').startsWith('web_helper_')
    );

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

  // Cas B : Connexion directe Web / Mobile
  const deviceUid = String(body.deviceUid || `web_${user.id}`).slice(0, 120);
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

  const activeDevices = (await getActiveDevices(user.id)).filter(
    (d) => !String(d.deviceUid || '').startsWith('web_helper_')
  );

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
  if (!isFirebaseAdminConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED' });
  }
  const auth = await authenticateBearer(req);
  if (auth.error) {
    return sendJson(res, auth.status, { error: 'UNAUTHORIZED', message: auth.error });
  }
  const activeDevices = (await getActiveDevices(auth.user.id)).filter(
    (d) => !String(d.deviceUid || '').startsWith('web_helper_')
  );
  return sendJson(res, 200, {
    user: sanitizeUser(auth.user),
    subscription: auth.subscription,
    currentDevice: sanitizeDevice(auth.device),
    devices: activeDevices.map(sanitizeDevice),
  });
}

async function handleDeviceRevoke(req, res) {
  if (!isFirebaseAdminConfigured()) {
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

  const target = await fsGetDoc('devices', deviceId);
  if (!target || target.userId !== auth.user.id || target.revokedAt) {
    return sendJson(res, 404, { error: 'DEVICE_NOT_FOUND', message: 'Appareil introuvable ou déjà révoqué.' });
  }

  const now = new Date();
  await fsPatchDoc('devices', deviceId, { revokedAt: now });

  const userSessions = await fsQueryEquals('sessions', 'userId', auth.user.id, 100);
  await Promise.all(
    userSessions
      .filter((s) => s.deviceId === deviceId && !s.revokedAt)
      .map((s) => fsPatchDoc('sessions', s.id, { revokedAt: now, isStreaming: false }))
  );

  await logSecurityEvent('device_revoked', getClientIp(req), auth.user.id, { deviceId });
  const activeDevices = (await getActiveDevices(auth.user.id)).filter(
    (d) => !String(d.deviceUid || '').startsWith('web_helper_')
  );

  return sendJson(res, 200, {
    success: true,
    revokedDeviceId: deviceId,
    devices: activeDevices.map(sanitizeDevice),
  });
}

async function handleStreamAuthorize(req, res) {
  if (!isFirebaseAdminConfigured()) {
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

  if (channelTier === 'premium' && !auth.subscription.isPremium) {
    return sendJson(res, 403, {
      allowed: false,
      code: 'PREMIUM_REQUIRED',
      plan: auth.subscription.plan,
      message: 'Cette chaîne ou ce film est réservé aux abonnés BOKK TV Premium.',
    });
  }

  const staleCutoff = Date.now() - STREAM_HEARTBEAT_STALE_MS;
  const userSessions = await fsQueryEquals('sessions', 'userId', auth.user.id, 50);
  const others = userSessions.filter(
    (s) =>
      s.id !== auth.session.id &&
      !s.revokedAt &&
      s.isStreaming === true &&
      s.streamHeartbeatAt &&
      new Date(s.streamHeartbeatAt).getTime() > staleCutoff
  );

  if (others.length >= auth.subscription.maxConcurrentStreams) {
    if (!takeOver) {
      let otherName = 'un autre écran';
      try {
        const d = await fsGetDoc('devices', others[0].deviceId);
        if (d?.deviceName) otherName = d.deviceName;
      } catch {}
      return sendJson(res, 409, {
        allowed: false,
        code: 'CONCURRENCY_LIMIT',
        maxStreams: auth.subscription.maxConcurrentStreams,
        otherDeviceName: otherName,
        message: `Votre compte est déjà utilisé en lecture sur ${otherName}.`,
      });
    }

    await Promise.all(
      others.map((s) => fsPatchDoc('sessions', s.id, { isStreaming: false, streamChannelId: null }))
    );
  }

  const now = new Date();
  await fsPatchDoc('sessions', auth.session.id, {
    isStreaming: true,
    streamChannelId: channelId,
    streamHeartbeatAt: now,
    lastSeenAt: now,
  });

  return sendJson(res, 200, {
    allowed: true,
    plan: auth.subscription.plan,
    maxConcurrentStreams: auth.subscription.maxConcurrentStreams,
  });
}

async function handleStreamRelease(req, res) {
  if (!isFirebaseAdminConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED' });
  }
  const auth = await authenticateBearer(req);
  if (auth.error) {
    return sendJson(res, auth.status, { error: 'UNAUTHORIZED' });
  }
  await fsPatchDoc('sessions', auth.session.id, {
    isStreaming: false,
    streamChannelId: null,
  });
  return sendJson(res, 200, { success: true });
}

async function handlePaymentClaim(req, res) {
  if (!isFirebaseAdminConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED' });
  }
  const auth = await authenticateBearer(req);
  if (auth.error) {
    return sendJson(res, auth.status, { error: 'UNAUTHORIZED', message: auth.error });
  }
  const body = await readJsonBody(req);
  const planCode = ['1m', '3m', '12m'].includes(body.plan) ? body.plan : '1m';
  const amountMap = { '1m': 3000, '3m': 7500, '12m': 25000 };
  const paymentId = `pay_${Date.now()}_${generateRandomToken(6)}`;

  const payment = await fsSetDoc('payments', paymentId, {
    userId: auth.user.id,
    userEmail: auth.user.email,
    provider: 'wave',
    planCode,
    amountFcfa: Number(body.amount) || amountMap[planCode],
    currency: 'XOF',
    payerPhone: String(body.payerPhone || '').slice(0, 32),
    externalTxId: String(body.txId || '').slice(0, 80),
    status: 'pending',
    deviceId: auth.device.id,
    deviceName: auth.device.deviceName,
    createdAt: new Date(),
    paidAt: null,
  });

  return sendJson(res, 200, { success: true, payment });
}

// ── Renouvellement semi-automatique Wave Business (QR Code TV -> Téléphone -> Admin) ──

function buildPublicRenewPayload(reqDoc) {
  const waveUrl = `${WAVE_BUSINESS_BASE_URL}?amount=${reqDoc.expectedAmountFcfa || 3000}`;
  return {
    token: reqDoc.id,
    requestId: reqDoc.requestId,
    userId: reqDoc.userId,
    userEmail: reqDoc.userEmail || '',
    fullName: reqDoc.fullName || '',
    payerPhone: reqDoc.payerPhone || '',
    planCode: reqDoc.planCode || '1m',
    durationDays: reqDoc.durationDays || 30,
    expectedAmountFcfa: reqDoc.expectedAmountFcfa || 3000,
    status: reqDoc.status,
    rejectionReason: reqDoc.rejectionReason || '',
    waveTxId: reqDoc.waveTxId || '',
    waveUrl,
    expiresAt: reqDoc.expiresAt,
    newExpiresAt: reqDoc.newExpiresAt || null,
    createdAt: reqDoc.createdAt,
  };
}

async function handleRenewCreate(req, res) {
  if (!isFirebaseAdminConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED' });
  }
  const auth = await authenticateBearer(req);
  if (auth.error) {
    return sendJson(res, auth.status, { error: 'UNAUTHORIZED', message: auth.error });
  }

  const ip = getClientIp(req);
  const rl = await checkRateLimit(`renew_create:${auth.user.id}`, 'renew_create', 8, 900, 600);
  if (!rl.allowed) {
    return sendJson(res, 429, {
      error: 'RATE_LIMITED',
      message: `Trop de demandes de renouvellement. Réessayez dans ${rl.retryAfterSec}s.`,
    });
  }

  const body = await readJsonBody(req);
  const planCfg = RENEW_PLANS[String(body.durationDays || '30')] || RENEW_PLANS['30'];
  const now = new Date();

  // Empêcher les doubles demandes actives pour le même compte
  const existingUserReqs = await fsQueryEquals('renewal_requests', 'userId', auth.user.id, 30);
  const activeReq = existingUserReqs.find(
    (r) =>
      (r.status === 'awaiting_payment' || r.status === 'pending_verification') &&
      r.expiresAt &&
      new Date(r.expiresAt) > now &&
      Number(r.durationDays) === planCfg.durationDays
  );

  const limits = getLimits();
  if (activeReq) {
    return sendJson(res, 200, {
      ...buildPublicRenewPayload(activeReq),
      renewUrl: `${limits.publicBaseUrl}/renew?token=${encodeURIComponent(activeReq.id)}`,
      reused: true,
    });
  }

  const token = `rnw_${generateRandomToken(20)}`;
  const requestId = `REN-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const expiresAt = new Date(now.getTime() + RENEW_QR_TTL_SECONDS * 1000);

  const created = await fsSetDoc('renewal_requests', token, {
    requestId,
    userId: auth.user.id,
    userEmail: auth.user.email || '',
    fullName: auth.user.fullName || '',
    payerPhone: '',
    deviceId: auth.device.id,
    deviceName: auth.device.deviceName || 'TV',
    planCode: planCfg.planCode,
    durationDays: planCfg.durationDays,
    expectedAmountFcfa: planCfg.amountFcfa,
    status: 'awaiting_payment',
    waveTxId: '',
    receivedAmount: 0,
    rejectionReason: '',
    newExpiresAt: null,
    ipAddress: ip,
    expiresAt,
    submittedAt: null,
    returnedAt: null,
    approvedAt: null,
    rejectedAt: null,
    createdAt: now,
  });

  return sendJson(res, 200, {
    ...buildPublicRenewPayload(created),
    renewUrl: `${limits.publicBaseUrl}/renew?token=${encodeURIComponent(token)}`,
  });
}

async function handleRenewStatus(req, res, urlObj) {
  if (!isFirebaseAdminConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED' });
  }
  const token = String(urlObj.searchParams.get('token') || '').trim();
  if (!token) {
    return sendJson(res, 400, { error: 'TOKEN_REQUIRED', message: 'Jeton de renouvellement manquant.' });
  }

  let doc = await fsGetDoc('renewal_requests', token);
  if (!doc) {
    return sendJson(res, 404, { error: 'NOT_FOUND', message: 'Demande introuvable ou expirée.' });
  }

  if (doc.status === 'awaiting_payment' && doc.expiresAt && new Date(doc.expiresAt) <= new Date()) {
    doc = await fsPatchDoc('renewal_requests', token, { status: 'expired' });
  }

  return sendJson(res, 200, buildPublicRenewPayload(doc));
}

async function handleRenewSubmit(req, res) {
  if (!isFirebaseAdminConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED' });
  }
  const ip = getClientIp(req);
  const rl = await checkRateLimit(`renew_submit:${ip}`, 'renew_submit', 20, 600, 600);
  if (!rl.allowed) {
    return sendJson(res, 429, {
      error: 'RATE_LIMITED',
      message: `Trop de tentatives. Réessayez dans ${rl.retryAfterSec}s.`,
    });
  }

  const body = await readJsonBody(req);
  if (body.website || body.hp_field) {
    return sendJson(res, 400, { error: 'BOT_DETECTED' });
  }

  const token = String(body.token || '').trim();
  const fullName = String(body.fullName || '').trim().slice(0, 80);
  const payerPhone = String(body.payerPhone || '').trim().slice(0, 32);

  if (!token) return sendJson(res, 400, { error: 'TOKEN_REQUIRED', message: 'Lien de renouvellement invalide.' });
  if (fullName.length < 2) {
    return sendJson(res, 400, { error: 'INVALID_NAME', message: 'Veuillez entrer votre nom complet.' });
  }
  const phoneDigits = payerPhone.replace(/\D/g, '');
  if (phoneDigits.length < 7) {
    return sendJson(res, 400, { error: 'INVALID_PHONE', message: 'Veuillez entrer un numéro Wave valide.' });
  }

  const doc = await fsGetDoc('renewal_requests', token);
  if (!doc) {
    return sendJson(res, 404, { error: 'NOT_FOUND', message: 'Demande de renouvellement introuvable.' });
  }
  if (doc.status === 'approved') {
    return sendJson(res, 409, { error: 'ALREADY_APPROVED', message: 'Ce paiement a déjà été approuvé.' });
  }
  if (doc.status === 'rejected') {
    return sendJson(res, 409, { error: 'REJECTED', message: 'Cette demande a été refusée. Générez un nouveau QR code.' });
  }
  if (doc.status === 'expired' || (doc.status === 'awaiting_payment' && doc.expiresAt && new Date(doc.expiresAt) <= new Date())) {
    await fsPatchDoc('renewal_requests', token, { status: 'expired' });
    return sendJson(res, 410, { error: 'EXPIRED', message: 'Ce QR code a expiré. Générez-en un nouveau sur votre TV.' });
  }

  const updated = await fsPatchDoc('renewal_requests', token, {
    fullName,
    payerPhone,
    submittedAt: new Date(),
  });

  return sendJson(res, 200, {
    success: true,
    ...buildPublicRenewPayload(updated),
  });
}

async function handleRenewMarkReturned(req, res) {
  if (!isFirebaseAdminConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED' });
  }
  const body = await readJsonBody(req);
  const token = String(body.token || '').trim();
  if (!token) return sendJson(res, 400, { error: 'TOKEN_REQUIRED' });

  const doc = await fsGetDoc('renewal_requests', token);
  if (!doc) return sendJson(res, 404, { error: 'NOT_FOUND' });

  // Ne jamais modifier une demande déjà approuvée, refusée ou expirée
  if (doc.status === 'approved' || doc.status === 'rejected' || doc.status === 'expired') {
    return sendJson(res, 200, buildPublicRenewPayload(doc));
  }
  if (doc.status === 'awaiting_payment' && doc.expiresAt && new Date(doc.expiresAt) <= new Date()) {
    const exp = await fsPatchDoc('renewal_requests', token, { status: 'expired' });
    return sendJson(res, 200, buildPublicRenewPayload(exp));
  }

  const updated = await fsPatchDoc('renewal_requests', token, {
    status: 'pending_verification',
    returnedAt: new Date(),
  });

  return sendJson(res, 200, buildPublicRenewPayload(updated));
}

async function handleLogout(req, res) {
  if (!isFirebaseAdminConfigured()) {
    return sendJson(res, 200, { success: true });
  }
  const auth = await authenticateBearer(req);
  if (!auth.error && auth.session) {
    await fsPatchDoc('sessions', auth.session.id, {
      revokedAt: new Date(),
      isStreaming: false,
    });
  }
  return sendJson(res, 200, { success: true });
}

// ── Endpoints Publics Sécurisés (Legacy Téléphone, Signalements, Messages filtrés, Wave Claim) ──

function validatePhoneServer(rawPhone) {
  const clean = String(rawPhone || '').trim().replace(/[\s\.\-\(\)]/g, '');
  if (!clean || clean.length < 8) {
    return { valid: false, error: 'Numéro de téléphone invalide ou trop court.' };
  }
  const normalized = clean.startsWith('00') ? '+' + clean.slice(2) : clean;
  if (/^(\d)\1{5,}$/.test(normalized.replace(/\D/g, ''))) {
    return { valid: false, error: 'Numéro non valide (chiffres répétés).' };
  }
  let national = '';
  if (normalized.startsWith('+221')) national = normalized.slice(4);
  else if (normalized.startsWith('221') && normalized.length === 12) national = normalized.slice(3);
  else if (/^(70|75|76|77|78)\d{7}$/.test(normalized)) national = normalized;

  if (national) {
    if (!/^(70|75|76|77|78)\d{7}$/.test(national)) {
      return { valid: false, error: 'Numéro sénégalais invalide (70, 75, 76, 77 ou 78 + 7 chiffres).' };
    }
    if (/^7[0-8](\d)\1{6}$/.test(national)) {
      return { valid: false, error: 'Numéro non valide.' };
    }
    return {
      valid: true,
      national,
      id: `BK-${national}`,
      e164: `+221${national}`,
      display: national.replace(/(\d{2})(\d{3})(\d{2})(\d{2})/, '$1 $2 $3 $4'),
    };
  }
  if (/^\+[1-9]\d{7,14}$/.test(normalized)) {
    const digits = normalized.replace(/\D/g, '');
    return { valid: true, national: digits, id: `BK-${digits}`, e164: normalized, display: normalized };
  }
  return { valid: false, error: 'Format invalide. Utilisez un numéro sénégalais ou international (+...).' };
}

function serializeSubscriberDoc(doc, fallbackDisplay = '') {
  if (!doc) return null;
  const expMs = doc.expiresAt ? new Date(doc.expiresAt).getTime() : 0;
  const isExpired = expMs > 0 && expMs <= Date.now();
  return {
    id: doc.id,
    prenom: doc.prenom || 'Abonné BOKK',
    phone: doc.phone || '',
    phoneDisplay: doc.phoneDisplay || fallbackDisplay || doc.phone || '',
    status: doc.status === 'suspended' ? 'suspended' : isExpired ? 'expired' : doc.status || 'active',
    createdAt: doc.createdAt || new Date().toISOString(),
    expiresAt: doc.expiresAt || new Date(Date.now() + 30 * 86400000).toISOString(),
    activeSessionId: doc.activeSessionId || '',
    activeDeviceName: doc.activeDeviceName || '',
    lastActiveAt: doc.lastActiveAt || '',
  };
}

async function handleChannelReport(req, res) {
  if (!isFirebaseAdminConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED' });
  }
  const ip = getClientIp(req);
  const rl = await checkRateLimit(`report:${ip}`, 'channel_report', 30, 600, 600);
  if (!rl.allowed) {
    return sendJson(res, 429, { error: 'RATE_LIMITED', message: 'Trop de signalements rapprochés.' });
  }
  const body = await readJsonBody(req);
  const channelId = String(body.channelId || body.id || '').trim().slice(0, 120);
  const name = String(body.name || 'Inconnue').trim().slice(0, 160);
  const url = String(body.url || '').trim().slice(0, 600);
  const group = String(body.group || body.category || 'Direct').trim().slice(0, 100);
  const source = String(body.source || group || 'Catalogue').trim().slice(0, 120);
  const platform = String(body.platform || 'Application').trim().slice(0, 60);
  const reportedBy = String(body.reportedBy || 'Visiteur').trim().slice(0, 120);
  const errorDetails = String(body.errorDetails || body.reason || 'erreur_lecture').trim().slice(0, 180);
  if (!channelId) {
    return sendJson(res, 400, { error: 'CHANNEL_ID_REQUIRED' });
  }
  const docId = sanitizeDocId(channelId, 'rep');
  const existing = await fsGetDoc('reported_channels', docId);
  const now = new Date();
  if (existing) {
    await fsPatchDoc('reported_channels', docId, {
      channelId,
      reportCount: (Number(existing.reportCount) || 1) + 1,
      lastReportedAt: now,
      lastError: errorDetails,
      source: source || existing.source || group,
      platform: platform || existing.platform || '',
      reportedBy: reportedBy || existing.reportedBy || 'Visiteur',
      name: existing.name || name,
      url: existing.url || url,
    });
  } else {
    await fsSetDoc('reported_channels', docId, {
      channelId,
      id: channelId,
      name,
      group,
      source,
      platform,
      reportedBy,
      url,
      reportCount: 1,
      status: 'reported',
      lastError: errorDetails,
      firstReportedAt: now,
      lastReportedAt: now,
    });
  }
  return sendJson(res, 200, { success: true, docId });
}

async function handleCatalogSync(req, res) {
  if (!isFirebaseAdminConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED' });
  }

  const [disabledDocs, deletedDocs, playlistDocs] = await Promise.all([
    fsListAll('disabled_channels', 300, 5),
    fsListAll('deleted_channels', 300, 5),
    fsListAll('m3u_playlists', 100, 3),
  ]);

  const toFilterBucket = (docs) => {
    const ids = new Set();
    const names = new Set();
    const urls = new Set();
    for (const d of docs || []) {
      if (d.id) ids.add(String(d.id));
      if (d.channelId !== undefined && d.channelId !== null) ids.add(String(d.channelId));
      if (d.name) names.add(String(d.name).toLowerCase().trim());
      if (d.url) urls.add(String(d.url).trim());
    }
    return {
      ids: Array.from(ids),
      names: Array.from(names),
      urls: Array.from(urls),
    };
  };

  const disabled = toFilterBucket((disabledDocs || []).filter((d) => !d.deleted));
  const deleted = toFilterBucket([
    ...(deletedDocs || []),
    ...(disabledDocs || []).filter((d) => d.deleted),
  ]);

  const activePlaylists = (playlistDocs || [])
    .filter((p) => p && p.enabled !== false)
    .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

  const MAX_TOTAL_M3U = 10000;
  const MAX_PER_PLAYLIST = 3000;
  const playlistResults = await Promise.allSettled(
    activePlaylists.map(async (pl) => {
      const playlistId = pl.id;
      const playlistName = pl.name || 'M3U Cloud';
      const deletedSet = new Set(
        (Array.isArray(pl.deletedKeys) ? pl.deletedKeys : []).map((k) => String(k || '').toLowerCase().trim())
      );

      // Lire les premiers lots tries par chunkIndex pour les grosses playlists (max 25 pages * 200 <= 5000)
      const token = await getServiceAccessToken();
      const url = `${FIRESTORE_BASE}/m3u_playlists/${encodeURIComponent(playlistId)}/chunks?pageSize=30`;
      const resp = await httpsRequest(url, 'GET', null, { Authorization: `Bearer ${token}` });
      const docs = Array.isArray(resp.data?.documents) ? resp.data.documents.map(fromFirestoreDoc).filter(Boolean) : [];
      docs.sort((a, b) => Number(a.chunkIndex ?? 0) - Number(b.chunkIndex ?? 0));

      const channels = [];
      for (const cd of docs) {
        if (channels.length >= MAX_PER_PLAYLIST) break;
        const rawJson = cd.channelsJson;
        if (!rawJson) continue;
        try {
          const parsed = JSON.parse(rawJson);
          if (!Array.isArray(parsed)) continue;
          for (const c of parsed) {
            if (!c || !c.name || !c.url) continue;
            if (ADULT_M3U_RE.test(`${c.name} ${c.group || ''}`)) continue;
            const sigUrl = `url:${String(c.url || '').trim().toLowerCase()}`;
            const sigName = `name:${String(c.name || '').toLowerCase().trim()}`;
            if (deletedSet.has(sigUrl) || deletedSet.has(sigName)) continue;
            channels.push({
              ...c,
              id: c.id || `${playlistId}_${channels.length}`,
              category: c.category || 'tous',
              group: c.group || playlistName,
              isM3u: true,
              playlistId,
              playlistName,
            });
            if (channels.length >= MAX_PER_PLAYLIST) break;
          }
        } catch {}
      }
      return {
        meta: {
          id: playlistId,
          name: playlistName,
          channelCount: pl.channelCount || channels.length,
          loadedCount: channels.length,
        },
        channels,
      };
    })
  );

  const m3uChannels = [];
  const playlistsMeta = [];
  for (const r of playlistResults) {
    if (r.status === 'fulfilled' && r.value) {
      playlistsMeta.push(r.value.meta);
      for (const ch of r.value.channels) {
        if (m3uChannels.length >= MAX_TOTAL_M3U) break;
        m3uChannels.push(ch);
      }
    }
  }

  return sendJson(res, 200, {
    disabled,
    deleted,
    playlists: playlistsMeta,
    m3uChannels,
    syncedAt: new Date().toISOString(),
  });
}

async function handleGetMessages(req, res, urlObj) {
  if (!isFirebaseAdminConfigured()) {
    return sendJson(res, 200, { messages: [] });
  }
  const callerTargets = new Set();
  const qPhone = String(urlObj.searchParams.get('phone') || '').trim();
  const qSubId = String(urlObj.searchParams.get('subId') || '').trim();
  if (qPhone) {
    callerTargets.add(qPhone.toLowerCase());
    callerTargets.add(qPhone.replace(/\D/g, ''));
  }
  if (qSubId) callerTargets.add(qSubId.toLowerCase());

  const authHeader = req.headers.authorization || req.headers.Authorization || '';
  if (String(authHeader).startsWith('Bearer ')) {
    const auth = await authenticateBearer(req);
    if (!auth.error && auth.user) {
      if (auth.user.id) callerTargets.add(String(auth.user.id).toLowerCase());
      if (auth.user.email) callerTargets.add(String(auth.user.email).toLowerCase());
    }
  }

  const allMsgs = await fsListAll('admin_messages', 100, 3);
  const now = Date.now();
  const filtered = allMsgs
    .filter((m) => {
      if (!m || !String(m.body || '').trim()) return false;
      if (m.expiresAt && new Date(m.expiresAt).getTime() <= now) return false;
      const tgt = String(m.targetPhone || '').trim().toLowerCase();
      if (!tgt) return true; // Message broadcast global
      const tgtDigits = tgt.replace(/\D/g, '');
      return callerTargets.has(tgt) || (tgtDigits.length >= 6 && callerTargets.has(tgtDigits));
    })
    .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

  return sendJson(res, 200, { messages: filtered });
}

async function handleSubscriberRegister(req, res) {
  if (!isFirebaseAdminConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED' });
  }
  const ip = getClientIp(req);
  const rl = await checkRateLimit(`sub_reg:${ip}`, 'sub_register', 15, 900, 900);
  if (!rl.allowed) {
    return sendJson(res, 429, { error: 'RATE_LIMITED', message: 'Trop de tentatives. Patientez quelques minutes.' });
  }
  const body = await readJsonBody(req);
  const val = validatePhoneServer(body.phone);
  if (!val.valid) {
    return sendJson(res, 400, { error: 'INVALID_PHONE', message: val.error });
  }
  const cleanPrenom = String(body.prenom || '').trim().slice(0, 60) || 'Abonné BOKK';
  const candidates = Array.from(new Set([val.id, val.national, `221${val.national}`]));
  for (const cid of candidates) {
    const existing = await fsGetDoc('subscribers', cid);
    if (existing) {
      return sendJson(res, 200, {
        success: true,
        isExisting: true,
        alreadyExists: true,
        subscriber: serializeSubscriberDoc(existing, val.display),
      });
    }
  }
  const byField = await fsQueryEquals('subscribers', 'phone', val.national, 1);
  if (byField.length > 0) {
    return sendJson(res, 200, {
      success: true,
      isExisting: true,
      alreadyExists: true,
      subscriber: serializeSubscriberDoc(byField[0], val.display),
    });
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + 30 * 86400 * 1000);
  const created = await fsSetDoc('subscribers', val.id, {
    id: val.id,
    phone: val.national,
    phoneDisplay: val.display,
    phoneE164: val.e164,
    prenom: cleanPrenom,
    status: 'active',
    createdAt: now,
    expiresAt,
  });
  return sendJson(res, 200, {
    success: true,
    isExisting: false,
    isNew: true,
    subscriber: serializeSubscriberDoc(created, val.display),
  });
}

async function handleSubscriberLogin(req, res) {
  if (!isFirebaseAdminConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED' });
  }
  const ip = getClientIp(req);
  const rl = await checkRateLimit(`sub_login:${ip}`, 'sub_login', 25, 600, 600);
  if (!rl.allowed) {
    return sendJson(res, 429, { error: 'RATE_LIMITED', message: 'Trop de tentatives.' });
  }
  const body = await readJsonBody(req);
  const raw = String(body.idOrPhone || '').trim();
  if (!raw) return sendJson(res, 400, { error: 'ID_REQUIRED' });

  const val = validatePhoneServer(raw);
  const candidates = [];
  if (val.valid) {
    candidates.push(val.id, val.national, `221${val.national}`);
  } else {
    candidates.push(raw.toUpperCase());
    const digits = raw.replace(/\D/g, '');
    if (digits.length >= 6) {
      candidates.push(`BK-${digits}`, digits);
    }
  }

  for (const cid of Array.from(new Set(candidates))) {
    const doc = await fsGetDoc('subscribers', cid);
    if (doc) {
      return sendJson(res, 200, {
        success: true,
        subscriber: serializeSubscriberDoc(doc, val.display || ''),
      });
    }
  }
  if (val.valid && val.national) {
    const byField = await fsQueryEquals('subscribers', 'phone', val.national, 1);
    if (byField.length > 0) {
      return sendJson(res, 200, {
        success: true,
        subscriber: serializeSubscriberDoc(byField[0], val.display || ''),
      });
    }
  }
  return sendJson(res, 404, { success: false, error: 'not_found' });
}

async function handleSubscriberStatus(req, res, urlObj) {
  if (!isFirebaseAdminConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED' });
  }
  const id = String(urlObj.searchParams.get('id') || '').trim();
  if (!id) return sendJson(res, 400, { error: 'ID_REQUIRED' });
  const doc = await fsGetDoc('subscribers', id);
  if (!doc) return sendJson(res, 404, { error: 'NOT_FOUND' });
  return sendJson(res, 200, serializeSubscriberDoc(doc));
}

async function handleSubscriberSession(req, res) {
  if (!isFirebaseAdminConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED' });
  }
  const body = await readJsonBody(req);
  const action = String(body.action || '').trim();
  const subId = String(body.subId || '').trim();
  const sessionId = String(body.sessionId || '').trim();
  const deviceName = String(body.deviceName || 'Écran').trim().slice(0, 80);
  if (!subId) return sendJson(res, 400, { error: 'SUB_ID_REQUIRED' });

  const doc = await fsGetDoc('subscribers', subId);
  if (!doc) return sendJson(res, 404, { error: 'NOT_FOUND' });

  if (action === 'claim') {
    if (!sessionId) return sendJson(res, 400, { error: 'SESSION_ID_REQUIRED' });
    await fsPatchDoc('subscribers', subId, {
      activeSessionId: sessionId,
      activeDeviceName: deviceName,
      lastActiveAt: new Date(),
    });
    return sendJson(res, 200, { success: true });
  }
  if (action === 'verify') {
    if (doc.status === 'suspended') {
      return sendJson(res, 200, { isValid: false, isSuspended: true });
    }
    if (doc.activeSessionId && sessionId && doc.activeSessionId !== sessionId) {
      return sendJson(res, 200, { isValid: false, otherDevice: doc.activeDeviceName || 'Un autre écran' });
    }
    return sendJson(res, 200, { isValid: true });
  }
  if (action === 'release') {
    if (!sessionId || doc.activeSessionId === sessionId) {
      await fsPatchDoc('subscribers', subId, { activeSessionId: '', activeDeviceName: '' });
    }
    return sendJson(res, 200, { success: true });
  }
  return sendJson(res, 400, { error: 'INVALID_ACTION' });
}

async function handleLegacyPaymentClaim(req, res) {
  if (!isFirebaseAdminConfigured()) {
    return sendJson(res, 503, { error: 'SERVER_NOT_CONFIGURED' });
  }
  const ip = getClientIp(req);
  const rl = await checkRateLimit(`legacy_claim:${ip}`, 'legacy_claim', 10, 600, 600);
  if (!rl.allowed) {
    return sendJson(res, 429, { error: 'RATE_LIMITED', message: 'Trop de déclarations envoyées. Patientez quelques minutes.' });
  }
  const body = await readJsonBody(req);
  const subscriberId = String(body.subscriberId || '').trim().slice(0, 64);
  const subscriberName = String(body.subscriberName || '').trim().slice(0, 80);
  const payerPhone = String(body.payerPhone || '').trim().slice(0, 32);
  const txId = String(body.txId || body.waveRef || '').trim().slice(0, 80);

  if (!subscriberId || !payerPhone) {
    return sendJson(res, 400, { success: false, error: 'Compte BOKK TV et numéro Wave payeur obligatoires.' });
  }
  const payerDigits = payerPhone.replace(/\D/g, '');
  if (payerDigits.length < 7) {
    return sendJson(res, 400, { success: false, error: 'Numéro Wave payeur invalide.' });
  }

  // Tarifs et durées imposés côté serveur (impossible à falsifier côté client)
  const planMap = {
    '1m': { plan: '1m', amount: 3000, days: 30 },
    '3m': { plan: '3m', amount: 7500, days: 90 },
    '12m': { plan: '12m', amount: 25000, days: 365 },
  };
  const canonicalPlan = planMap[String(body.plan || '1m')] || planMap['1m'];

  // Anti-doublon : empêcher 2 déclarations identiques en attente en moins de 2 minutes
  const existingClaims = await fsQueryEquals('payment_claims', 'subscriberId', subscriberId, 15);
  const twoMinAgo = Date.now() - 120 * 1000;
  const dup = existingClaims.find(
    (c) =>
      c.status === 'pending' &&
      c.plan === canonicalPlan.plan &&
      c.createdAt &&
      new Date(c.createdAt).getTime() > twoMinAgo
  );
  if (dup) {
    return sendJson(res, 200, { success: true, claimId: dup.claimId || dup.id, deduplicated: true });
  }

  const claimId = `${subscriberId.replace(/[^a-zA-Z0-9]/g, '_')}_${Date.now()}`;
  await fsSetDoc('payment_claims', claimId, {
    claimId,
    subscriberId,
    subscriberName,
    payerPhone,
    plan: canonicalPlan.plan,
    amount: canonicalPlan.amount,
    days: canonicalPlan.days,
    txId,
    autoCreated: false,
    status: 'pending',
    ipAddress: ip,
    createdAt: new Date(),
  });

  return sendJson(res, 200, { success: true, claimId });
}

async function handleAdmin(req, res, urlObj) {
  const secret = getEnv('ADMIN_API_SECRET');
  if (!secret) {
    return sendJson(res, 503, {
      error: 'ADMIN_NOT_CONFIGURED',
      message: "La variable d'environnement ADMIN_API_SECRET n'est pas configurée sur Vercel.",
    });
  }

  const ip = getClientIp(req);
  const provided = String(req.headers['x-admin-secret'] || urlObj.searchParams.get('secret') || '');
  if (!timingSafeEqualStr(secret, provided)) {
    const rl = await checkRateLimit(`admin_fail:${ip}`, 'admin_auth', 10, 900, 900);
    if (!rl.allowed) {
      return sendJson(res, 429, { error: 'RATE_LIMITED', message: `Trop de tentatives échouées. Réessayez dans ${rl.retryAfterSec}s.` });
    }
    return sendJson(res, 403, { error: 'FORBIDDEN', message: 'Code administrateur refusé.' });
  }

  if (req.method === 'GET') {
    const [
      users,
      subscriptions,
      devices,
      payments,
      renewalRequests,
      subscribers,
      paymentClaims,
      reportedChannels,
      disabledChannels,
      deletedChannels,
      m3uPlaylists,
      adminMessages,
      adminLogs,
      paywallDoc,
    ] = await Promise.all([
      fsListCollection('users', 100),
      fsListCollection('subscriptions', 100),
      fsListCollection('devices', 150),
      fsListCollection('payments', 100),
      fsListCollection('renewal_requests', 120),
      fsListAll('subscribers', 250, 5),
      fsListAll('payment_claims', 250, 5),
      fsListAll('reported_channels', 250, 5),
      fsListAll('disabled_channels', 300, 5),
      fsListAll('deleted_channels', 300, 5),
      fsListAll('m3u_playlists', 100, 3),
      fsListAll('admin_messages', 100, 2),
      fsListAll('admin_logs', 100, 2),
      fsGetDoc('app_config', 'paywall').catch(() => null),
    ]);

    const now = Date.now();
    const normalizedRenewals = renewalRequests
      .map((r) => {
        if (r.status === 'awaiting_payment' && r.expiresAt && new Date(r.expiresAt).getTime() <= now) {
          return { ...r, status: 'expired' };
        }
        return r;
      })
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

    return sendJson(res, 200, {
      users,
      subscriptions,
      devices: devices.filter((d) => !d.revokedAt),
      payments,
      renewalRequests: normalizedRenewals,
      subscribers: subscribers.map((s) => serializeSubscriberDoc(s)).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
      paymentClaims: paymentClaims.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()),
      reportedChannels: reportedChannels.sort((a, b) => (Number(b.reportCount) || 1) - (Number(a.reportCount) || 1)),
      disabledChannels: disabledChannels.filter((d) => !d.deleted),
      deletedChannels,
      m3uPlaylists: m3uPlaylists.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()),
      adminMessages: adminMessages.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()),
      adminLogs: adminLogs.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()).slice(0, 60),
      paywallConfig: paywallDoc || { paywallEnabled: false },
    });
  }

  const body = await readJsonBody(req);
  const action = String(body.action || '');
  const userId = String(body.userId || '');
  const userActions = ['set_status', 'set_plan', 'adjust_days'];
  if (!userId && userActions.includes(action)) {
    return sendJson(res, 400, { error: 'userId requis' });
  }

  // ── Actions Catalogue / Signalements / Suppression / Paywall ──
  if (action === 'disable_channel') {
    const channelId = String(body.channelId || '').trim();
    if (!channelId) return sendJson(res, 400, { error: 'channelId requis' });
    const docId = sanitizeDocId(channelId, 'dis');
    await fsSetDoc('disabled_channels', docId, {
      channelId,
      name: String(body.name || ''),
      group: String(body.group || ''),
      url: String(body.url || ''),
      disabledAt: new Date(),
    });
    return sendJson(res, 200, { success: true });
  }

  if (action === 'enable_channel') {
    const channelId = String(body.channelId || '').trim();
    if (!channelId) return sendJson(res, 400, { error: 'channelId requis' });
    const docId = sanitizeDocId(channelId, 'dis');
    await fsDeleteDoc('disabled_channels', docId);
    if (docId !== channelId) {
      await fsDeleteDoc('disabled_channels', channelId).catch(() => {});
    }
    return sendJson(res, 200, { success: true });
  }

  if (action === 'delete_report') {
    const channelId = String(body.channelId || '').trim();
    if (!channelId) return sendJson(res, 400, { error: 'channelId requis' });
    const docId = sanitizeDocId(channelId, 'rep');
    await fsDeleteDoc('reported_channels', docId);
    if (docId !== channelId) {
      await fsDeleteDoc('reported_channels', channelId).catch(() => {});
    }
    return sendJson(res, 200, { success: true });
  }

  if (action === 'delete_channel_permanent') {
    const channelId = String(body.channelId || '').trim();
    const playlistId = String(body.playlistId || '').trim();
    const name = String(body.name || '').trim();
    const url = String(body.url || '').trim();
    if (!channelId && !url && !name) {
      return sendJson(res, 400, { error: 'channelId, url ou name requis' });
    }

    // 1. Si appartient à une playlist M3U, retirer de la playlist ET enregistrer dans deletedKeys
    let removedFromPlaylist = false;
    if (playlistId || channelId.startsWith('m3u_')) {
      const targetPlId = playlistId || (await (async () => {
        const allPls = await fsListAll('m3u_playlists', 100, 3);
        const match = allPls.find((p) => channelId.includes(p.id));
        return match ? match.id : '';
      })());
      if (targetPlId) {
        const plDoc = await fsGetDoc('m3u_playlists', targetPlId);
        if (plDoc) {
          const chunks = await fsListSubcollection('m3u_playlists', targetPlId, 'chunks', 200);
          let nextCount = Number(plDoc.channelCount) || 0;
          for (const cd of chunks) {
            if (!cd.channelsJson) continue;
            try {
              const arr = JSON.parse(cd.channelsJson);
              if (!Array.isArray(arr)) continue;
              const filtered = arr.filter((c) => {
                const matchId = channelId && String(c.id) === channelId;
                const matchUrl = url && String(c.url || '').trim() === url;
                if (matchId || matchUrl) {
                  removedFromPlaylist = true;
                  nextCount = Math.max(0, nextCount - 1);
                  return false;
                }
                return true;
              });
              if (filtered.length !== arr.length) {
                await fsPatchDoc(`m3u_playlists/${encodeURIComponent(targetPlId)}/chunks`, cd.id, {
                  channelsJson: JSON.stringify(filtered),
                });
              }
            } catch {}
          }
          const deletedKeys = Array.isArray(plDoc.deletedKeys) ? [...plDoc.deletedKeys] : [];
          if (url) deletedKeys.push(`url:${url.toLowerCase()}`);
          if (name) deletedKeys.push(`name:${name.toLowerCase()}`);
          await fsPatchDoc('m3u_playlists', targetPlId, {
            channelCount: nextCount,
            deletedKeys: Array.from(new Set(deletedKeys)).slice(-1000),
            updatedAt: new Date(),
          });
        }
      }
    }

    // 2. Pour le catalogue statique (ou blocage global persistant), enregistrer dans deleted_channels
    //    et placer un marqueur deleted:true dans disabled_channels (toujours lisible côté client)
    const delDocId = sanitizeDocId(channelId || url || name, 'del');
    await fsSetDoc('deleted_channels', delDocId, {
      channelId: channelId || delDocId,
      name,
      url,
      group: String(body.group || ''),
      deletedAt: new Date(),
    });
    const disTombstoneId = sanitizeDocId(channelId || url || name, 'dis');
    await fsSetDoc('disabled_channels', disTombstoneId, {
      channelId: channelId || delDocId,
      name,
      url,
      group: String(body.group || ''),
      deleted: true,
      deletedAt: new Date(),
    });

    // 3. Nettoyer d'éventuels signalements en double
    if (channelId) {
      const repDocId = sanitizeDocId(channelId, 'rep');
      await fsDeleteDoc('reported_channels', repDocId).catch(() => {});
    }

    return sendJson(res, 200, { success: true, removedFromPlaylist });
  }

  if (action === 'set_paywall') {
    await fsSetDoc('app_config', 'paywall', {
      paywallEnabled: Boolean(body.paywallEnabled),
      updatedAt: new Date(),
    });
    return sendJson(res, 200, { success: true, paywallEnabled: Boolean(body.paywallEnabled) });
  }

  // ── Actions Abonnés Téléphone (Legacy subscribers) ──
  if (action === 'sub_create') {
    const val = validatePhoneServer(body.phone);
    if (!val.valid) return sendJson(res, 400, { error: val.error || 'Numéro invalide' });
    const days = Math.max(1, parseInt(body.days || '30', 10) || 30);
    const cleanPrenom = String(body.prenom || '').trim() || 'Abonné BOKK';
    const existing = await fsGetDoc('subscribers', val.id);
    if (existing) {
      return sendJson(res, 200, { success: true, subscriber: serializeSubscriberDoc(existing, val.display), alreadyExists: true });
    }
    const now = new Date();
    const expiresAt = new Date(now.getTime() + days * 86400 * 1000);
    const created = await fsSetDoc('subscribers', val.id, {
      id: val.id,
      phone: val.national,
      phoneDisplay: val.display,
      phoneE164: val.e164,
      prenom: cleanPrenom,
      status: 'active',
      createdAt: now,
      expiresAt,
    });
    return sendJson(res, 200, { success: true, subscriber: serializeSubscriberDoc(created, val.display) });
  }

  if (action === 'sub_renew') {
    const subId = String(body.subscriberId || '').trim();
    const days = parseInt(body.days || '0', 10);
    if (!subId || isNaN(days) || days === 0) return sendJson(res, 400, { error: 'Paramètres invalides' });
    const doc = await fsGetDoc('subscribers', subId);
    if (!doc) return sendJson(res, 404, { error: 'Abonné introuvable' });
    let baseMs = Date.now();
    if (doc.expiresAt) {
      const curMs = new Date(doc.expiresAt).getTime();
      if (!isNaN(curMs) && (curMs > Date.now() || days < 0)) {
        baseMs = curMs;
      }
    }
    const newExpiry = new Date(baseMs + days * 86400 * 1000);
    const nextStatus = newExpiry.getTime() <= Date.now() ? 'expired' : 'active';
    await fsPatchDoc('subscribers', subId, {
      expiresAt: newExpiry,
      status: nextStatus,
      lastRenewedAt: new Date(),
    });
    return sendJson(res, 200, { success: true, newExpiry: newExpiry.toISOString(), status: nextStatus });
  }

  if (action === 'sub_status') {
    const subId = String(body.subscriberId || '').trim();
    const nextStatus = ['active', 'suspended', 'expired'].includes(body.status) ? body.status : 'suspended';
    if (!subId) return sendJson(res, 400, { error: 'subscriberId requis' });
    await fsPatchDoc('subscribers', subId, { status: nextStatus });
    return sendJson(res, 200, { success: true });
  }

  if (action === 'sub_clear_session') {
    const subId = String(body.subscriberId || '').trim();
    if (!subId) return sendJson(res, 400, { error: 'subscriberId requis' });
    await fsPatchDoc('subscribers', subId, { activeSessionId: '', activeDeviceName: '' });
    return sendJson(res, 200, { success: true });
  }

  if (action === 'sub_delete') {
    const subId = String(body.subscriberId || '').trim();
    if (!subId) return sendJson(res, 400, { error: 'subscriberId requis' });
    await fsDeleteDoc('subscribers', subId);
    return sendJson(res, 200, { success: true });
  }

  // ── Actions Déclarations Wave Legacy (Idempotentes — zéro double validation) ──
  if (action === 'claim_approve') {
    const claimId = String(body.claimId || '').trim();
    if (!claimId) return sendJson(res, 400, { error: 'claimId requis' });
    const claimDoc = await fsGetDoc('payment_claims', claimId);
    if (!claimDoc) return sendJson(res, 404, { error: 'Déclaration introuvable' });
    if (claimDoc.status === 'approved') {
      return sendJson(res, 409, { error: 'ALREADY_APPROVED', message: 'Ce paiement a déjà été validé.' });
    }
    if (claimDoc.status === 'rejected') {
      return sendJson(res, 409, { error: 'ALREADY_REJECTED', message: 'Ce paiement a déjà été rejeté.' });
    }
    const planDaysMap = { '1m': 30, '3m': 90, '12m': 365 };
    const days = planDaysMap[claimDoc.plan] || Number(claimDoc.days) || 30;
    const subId = String(claimDoc.subscriberId || body.subscriberId || '').trim();
    const subDoc = subId ? await fsGetDoc('subscribers', subId) : null;
    if (subDoc) {
      let baseMs = Date.now();
      if (subDoc.expiresAt) {
        const curMs = new Date(subDoc.expiresAt).getTime();
        if (!isNaN(curMs) && curMs > Date.now()) baseMs = curMs;
      }
      const newExpiry = new Date(baseMs + days * 86400 * 1000);
      await fsPatchDoc('subscribers', subId, {
        expiresAt: newExpiry,
        status: 'active',
        lastRenewedAt: new Date(),
      });
    }
    await fsPatchDoc('payment_claims', claimId, {
      status: 'approved',
      approvedAt: new Date(),
      waveTxId: String(body.waveTxId || '').trim().slice(0, 80),
    });
    return sendJson(res, 200, { success: true });
  }

  if (action === 'claim_reject') {
    const claimId = String(body.claimId || '').trim();
    if (!claimId) return sendJson(res, 400, { error: 'claimId requis' });
    const claimDoc = await fsGetDoc('payment_claims', claimId);
    if (!claimDoc) return sendJson(res, 404, { error: 'Déclaration introuvable' });
    if (claimDoc.status === 'approved') {
      return sendJson(res, 409, { error: 'ALREADY_APPROVED', message: 'Impossible de rejeter un paiement déjà approuvé.' });
    }
    await fsPatchDoc('payment_claims', claimId, {
      status: 'rejected',
      rejectedAt: new Date(),
      rejectReason: String(body.reason || 'Non reçu sur Wave').slice(0, 200),
    });
    return sendJson(res, 200, { success: true });
  }

  // ── Actions Playlists M3U Cloud (Ajout URL, Édition, Rafraîchissement, Chaînes individuelles, Suppression) ──
  if (action === 'm3u_init') {
    const playlistId = String(body.playlistId || `m3u_${Date.now()}`).trim();
    const now = new Date();
    await fsSetDoc('m3u_playlists', playlistId, {
      id: playlistId,
      name: String(body.name || 'Playlist M3U').trim().slice(0, 100),
      url: String(body.url || '').trim().slice(0, 600),
      channelCount: Number(body.channelCount) || 0,
      enabled: true,
      deletedKeys: [],
      createdAt: now,
      updatedAt: now,
    });
    return sendJson(res, 200, { success: true, playlistId });
  }

  if (action === 'm3u_chunk') {
    const playlistId = String(body.playlistId || '').trim();
    const chunkIndex = Number(body.chunkIndex || 0);
    const channels = Array.isArray(body.channels) ? body.channels : [];
    if (!playlistId) return sendJson(res, 400, { error: 'playlistId requis' });
    const chunkDocId = String(chunkIndex).padStart(5, '0');
    await fsSetSubdoc('m3u_playlists', playlistId, 'chunks', chunkDocId, {
      chunkIndex,
      channelsJson: JSON.stringify(channels),
    });
    return sendJson(res, 200, { success: true });
  }

  if (action === 'm3u_import_url') {
    const name = String(body.name || 'Playlist M3U').trim().slice(0, 100);
    const url = normalizeM3uFetchUrl(body.url || '');
    if (!url) return sendJson(res, 400, { error: 'URL M3U/Xtream requise' });

    const rawText = await fetchM3uUrlText(url);
    const playlistId = `m3u_${Date.now()}`;
    const parsed = parseM3uServerText(rawText, playlistId, [], 5000);
    if (!parsed.length) {
      return sendJson(res, 400, { error: 'EMPTY_M3U', message: 'Aucune chaîne valide détectée dans cette URL.' });
    }

    const now = new Date();
    await fsSetDoc('m3u_playlists', playlistId, {
      id: playlistId,
      name,
      url,
      channelCount: parsed.length,
      enabled: true,
      deletedKeys: [],
      createdAt: now,
      updatedAt: now,
    });
    await writePlaylistChunksServer(playlistId, parsed, []);
    return sendJson(res, 200, {
      success: true,
      playlistId,
      channelCount: parsed.length,
      samples: parsed.slice(0, 6),
    });
  }

  if (action === 'm3u_update') {
    const playlistId = String(body.playlistId || '').trim();
    if (!playlistId) return sendJson(res, 400, { error: 'playlistId requis' });
    const existing = await fsGetDoc('m3u_playlists', playlistId);
    if (!existing) return sendJson(res, 404, { error: 'Playlist introuvable' });

    const nextName = String(body.name || existing.name || 'Playlist M3U').trim().slice(0, 100);
    const nextUrl = body.url !== undefined ? normalizeM3uFetchUrl(body.url) : existing.url || '';
    const updates = { name: nextName, url: nextUrl, updatedAt: new Date() };
    await fsPatchDoc('m3u_playlists', playlistId, updates);

    if (body.refreshNow && nextUrl) {
      const deletedKeys = Array.isArray(existing.deletedKeys) ? existing.deletedKeys : [];
      const rawText = await fetchM3uUrlText(nextUrl);
      const parsed = parseM3uServerText(rawText, playlistId, deletedKeys, 5000);
      const savedCount = await writePlaylistChunksServer(playlistId, parsed, deletedKeys);
      await fsPatchDoc('m3u_playlists', playlistId, { channelCount: savedCount, updatedAt: new Date() });
      return sendJson(res, 200, { success: true, channelCount: savedCount });
    }
    return sendJson(res, 200, { success: true });
  }

  if (action === 'm3u_refresh') {
    const playlistId = String(body.playlistId || '').trim();
    if (!playlistId) return sendJson(res, 400, { error: 'playlistId requis' });
    const existing = await fsGetDoc('m3u_playlists', playlistId);
    if (!existing) return sendJson(res, 404, { error: 'Playlist introuvable' });
    if (!existing.url) return sendJson(res, 400, { error: 'NO_URL', message: 'Cette playlist a été importée par fichier/texte sans lien URL.' });

    const deletedKeys = Array.isArray(existing.deletedKeys) ? existing.deletedKeys : [];
    const rawText = await fetchM3uUrlText(existing.url);
    const parsed = parseM3uServerText(rawText, playlistId, deletedKeys, 5000);
    if (!parsed.length) {
      return sendJson(res, 400, { error: 'EMPTY_M3U', message: 'La source n’a retourné aucune chaîne valide.' });
    }
    const savedCount = await writePlaylistChunksServer(playlistId, parsed, deletedKeys);
    await fsPatchDoc('m3u_playlists', playlistId, {
      channelCount: savedCount,
      updatedAt: new Date(),
    });
    return sendJson(res, 200, { success: true, channelCount: savedCount });
  }

  if (action === 'm3u_list_channels') {
    const playlistId = String(body.playlistId || '').trim();
    const search = String(body.search || '').trim().toLowerCase();
    const offset = Math.max(0, parseInt(body.offset || '0', 10) || 0);
    const limit = Math.min(200, Math.max(20, parseInt(body.limit || '100', 10) || 100));
    if (!playlistId) return sendJson(res, 400, { error: 'playlistId requis' });

    const plDoc = await fsGetDoc('m3u_playlists', playlistId);
    const deletedSet = new Set(
      (Array.isArray(plDoc?.deletedKeys) ? plDoc.deletedKeys : []).map((k) => String(k || '').toLowerCase().trim())
    );
    const chunks = await fsListSubcollection('m3u_playlists', playlistId, 'chunks', 200);
    chunks.sort((a, b) => Number(a.chunkIndex ?? 0) - Number(b.chunkIndex ?? 0));

    const allItems = [];
    for (const cd of chunks.slice(0, 40)) {
      if (!cd.channelsJson) continue;
      try {
        const arr = JSON.parse(cd.channelsJson);
        if (!Array.isArray(arr)) continue;
        for (const c of arr) {
          if (!c || !c.name) continue;
          const sigUrl = `url:${String(c.url || '').trim().toLowerCase()}`;
          const sigName = `name:${String(c.name || '').toLowerCase().trim()}`;
          if (deletedSet.has(sigUrl) || deletedSet.has(sigName)) continue;
          if (search && !String(c.name).toLowerCase().includes(search) && !String(c.group || '').toLowerCase().includes(search)) {
            continue;
          }
          allItems.push({ ...c, playlistId });
        }
      } catch {}
    }

    return sendJson(res, 200, {
      success: true,
      total: allItems.length,
      channels: allItems.slice(offset, offset + limit),
    });
  }

  if (action === 'm3u_delete_channel') {
    const playlistId = String(body.playlistId || '').trim();
    const channelId = String(body.channelId || '').trim();
    const url = String(body.url || '').trim();
    const name = String(body.name || '').trim();
    if (!playlistId || (!channelId && !url)) {
      return sendJson(res, 400, { error: 'playlistId et channelId/url requis' });
    }

    const plDoc = await fsGetDoc('m3u_playlists', playlistId);
    if (!plDoc) return sendJson(res, 404, { error: 'Playlist introuvable' });

    const chunks = await fsListSubcollection('m3u_playlists', playlistId, 'chunks', 200);
    let nextCount = Number(plDoc.channelCount) || 0;
    let removed = 0;

    for (const cd of chunks) {
      if (!cd.channelsJson) continue;
      try {
        const arr = JSON.parse(cd.channelsJson);
        if (!Array.isArray(arr)) continue;
        const filtered = arr.filter((c) => {
          const matchId = channelId && String(c.id) === channelId;
          const matchUrl = url && String(c.url || '').trim() === url;
          if (matchId || matchUrl) {
            removed++;
            nextCount = Math.max(0, nextCount - 1);
            return false;
          }
          return true;
        });
        if (filtered.length !== arr.length) {
          await fsPatchDoc(`m3u_playlists/${encodeURIComponent(playlistId)}/chunks`, cd.id, {
            channelsJson: JSON.stringify(filtered),
          });
        }
      } catch {}
    }

    const deletedKeys = Array.isArray(plDoc.deletedKeys) ? [...plDoc.deletedKeys] : [];
    if (url) deletedKeys.push(`url:${url.toLowerCase()}`);
    if (name && !url) deletedKeys.push(`name:${name.toLowerCase()}`);
    await fsPatchDoc('m3u_playlists', playlistId, {
      channelCount: nextCount,
      deletedKeys: Array.from(new Set(deletedKeys)).slice(-1000),
      updatedAt: new Date(),
    });

    return sendJson(res, 200, { success: true, removed, channelCount: nextCount });
  }

  if (action === 'm3u_toggle') {
    const playlistId = String(body.playlistId || '').trim();
    if (!playlistId) return sendJson(res, 400, { error: 'playlistId requis' });
    await fsPatchDoc('m3u_playlists', playlistId, {
      enabled: Boolean(body.enabled),
      updatedAt: new Date(),
    });
    return sendJson(res, 200, { success: true });
  }

  if (action === 'm3u_delete') {
    const playlistId = String(body.playlistId || '').trim();
    if (!playlistId) return sendJson(res, 400, { error: 'playlistId requis' });
    // Supprimer d'abord le doc parent pour que la playlist disparaisse immédiatement de l'app et du site
    await fsDeleteDoc('m3u_playlists', playlistId);
    const chunks = await fsListSubcollection('m3u_playlists', playlistId, 'chunks', 200);
    for (let i = 0; i < chunks.length; i += 40) {
      await Promise.all(
        chunks.slice(i, i + 40).map((c) => fsDeleteSubdoc('m3u_playlists', playlistId, 'chunks', c.id).catch(() => {}))
      );
    }
    return sendJson(res, 200, { success: true, deletedChunks: chunks.length });
  }

  // ── Actions Messagerie Admin ──
  if (action === 'msg_send') {
    const title = String(body.title || '').trim().slice(0, 120);
    const msgBody = String(body.body || '').trim().slice(0, 1500);
    const targetPhone = String(body.targetPhone || '').trim().slice(0, 100);
    if (!title || !msgBody) return sendJson(res, 400, { error: 'Titre et contenu obligatoires' });
    const docId = `msg_${Date.now()}`;
    const docData = {
      title,
      body: msgBody,
      targetPhone,
      createdAt: new Date(),
    };
    if (body.expiresAt) {
      docData.expiresAt = new Date(body.expiresAt);
    }
    await fsSetDoc('admin_messages', docId, docData);
    return sendJson(res, 200, { success: true, id: docId });
  }

  if (action === 'msg_delete') {
    const docId = String(body.docId || '').trim();
    if (!docId) return sendJson(res, 400, { error: 'docId requis' });
    await fsDeleteDoc('admin_messages', docId);
    return sendJson(res, 200, { success: true });
  }

  // ── Actions Logs Admin ──
  if (action === 'log_add') {
    const docId = `log_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    await fsSetDoc('admin_logs', docId, {
      action: String(body.logAction || '').slice(0, 80),
      targetId: String(body.targetId || '').slice(0, 80),
      targetName: String(body.targetName || '').slice(0, 120),
      adminNote: String(body.note || '').slice(0, 240),
      createdAt: new Date(),
    });
    return sendJson(res, 200, { success: true });
  }

  if (action === 'logs_clear') {
    const logs = await fsListAll('admin_logs', 200, 3);
    await Promise.all(logs.map((l) => fsDeleteDoc('admin_logs', l.id)));
    return sendJson(res, 200, { success: true });
  }

  if (action === 'approve_payment') {
    const token = String(body.token || '').trim();
    if (!token) return sendJson(res, 400, { error: 'Jeton de demande manquant.' });

    const reqDoc = await fsGetDoc('renewal_requests', token);
    if (!reqDoc) return sendJson(res, 404, { error: 'Demande introuvable.' });

    if (reqDoc.status === 'approved') {
      return sendJson(res, 409, { error: 'ALREADY_APPROVED', message: 'Cette demande a déjà été approuvée.' });
    }
    if (reqDoc.status === 'rejected') {
      return sendJson(res, 409, { error: 'ALREADY_REJECTED', message: 'Cette demande a déjà été refusée.' });
    }
    if (reqDoc.status === 'expired' || (reqDoc.status === 'awaiting_payment' && reqDoc.expiresAt && new Date(reqDoc.expiresAt) <= new Date())) {
      await fsPatchDoc('renewal_requests', token, { status: 'expired' });
      return sendJson(res, 410, { error: 'EXPIRED', message: 'Cette demande est expirée.' });
    }

    const expectedAmount = Number(reqDoc.expectedAmountFcfa || 3000);
    if (body.receivedAmount !== undefined && body.receivedAmount !== null && body.receivedAmount !== '') {
      const received = Number(body.receivedAmount);
      if (received !== expectedAmount) {
        return sendJson(res, 400, {
          error: 'AMOUNT_MISMATCH',
          message: `Le montant reçu (${received} F) ne correspond pas au montant attendu (${expectedAmount} F).`,
        });
      }
    }

    const durationDays = Math.max(1, Number(reqDoc.durationDays || 30));
    const currentSub = await fsGetDoc('subscriptions', reqDoc.userId);
    const now = new Date();
    const hasActiveTime =
      currentSub &&
      currentSub.plan === 'premium' &&
      currentSub.status === 'active' &&
      currentSub.expiresAt &&
      new Date(currentSub.expiresAt).getTime() > now.getTime();

    const baseTime = hasActiveTime ? new Date(currentSub.expiresAt).getTime() : now.getTime();
    const newExpiresAt = new Date(baseTime + durationDays * 86400 * 1000);
    const limits = getLimits();
    const maxDevices = Math.max(
      Number(currentSub?.maxDevices || limits.premiumMaxDevices),
      limits.premiumMaxDevices
    );

    await fsSetDoc('subscriptions', reqDoc.userId, {
      userId: reqDoc.userId,
      plan: 'premium',
      status: 'active',
      maxDevices,
      maxConcurrentStreams: Math.max(
        Number(currentSub?.maxConcurrentStreams || limits.premiumMaxStreams),
        limits.premiumMaxStreams
      ),
      startedAt: currentSub?.startedAt ? new Date(currentSub.startedAt) : now,
      expiresAt: newExpiresAt,
      updatedAt: now,
    });

    const waveTxId = String(body.waveTxId || '').trim().slice(0, 80);
    await fsPatchDoc('renewal_requests', token, {
      status: 'approved',
      waveTxId,
      receivedAmount: expectedAmount,
      approvedAt: now,
      newExpiresAt,
    });

    const paymentId = `pay_${Date.now()}_${generateRandomToken(6)}`;
    await fsSetDoc('payments', paymentId, {
      userId: reqDoc.userId,
      userEmail: reqDoc.userEmail || '',
      requestId: reqDoc.requestId,
      provider: 'wave',
      planCode: reqDoc.planCode || '1m',
      amountFcfa: expectedAmount,
      currency: 'XOF',
      payerPhone: reqDoc.payerPhone || '',
      externalTxId: waveTxId,
      status: 'paid',
      createdAt: reqDoc.createdAt ? new Date(reqDoc.createdAt) : now,
      paidAt: now,
    });

    return sendJson(res, 200, {
      success: true,
      requestId: reqDoc.requestId,
      newExpiresAt: newExpiresAt.toISOString(),
    });
  }

  if (action === 'reject_payment') {
    const token = String(body.token || '').trim();
    if (!token) return sendJson(res, 400, { error: 'Jeton de demande manquant.' });
    const reqDoc = await fsGetDoc('renewal_requests', token);
    if (!reqDoc) return sendJson(res, 404, { error: 'Demande introuvable.' });
    if (reqDoc.status === 'approved') {
      return sendJson(res, 409, { error: 'ALREADY_APPROVED', message: 'Impossible de refuser un paiement déjà approuvé.' });
    }
    const reason = String(body.reason || 'Paiement non retrouvé sur Wave Business. Merci d’envoyer votre reçu.').slice(0, 200);
    await fsPatchDoc('renewal_requests', token, {
      status: 'rejected',
      rejectionReason: reason,
      rejectedAt: new Date(),
    });
    return sendJson(res, 200, { success: true });
  }

  if (action === 'set_status') {
    const status = ['active', 'suspended', 'banned'].includes(body.status) ? body.status : 'suspended';
    await fsPatchDoc('users', userId, { status, updatedAt: new Date() });
    if (status !== 'active') {
      const userSessions = await fsQueryEquals('sessions', 'userId', userId, 100);
      await Promise.all(
        userSessions
          .filter((s) => !s.revokedAt)
          .map((s) => fsPatchDoc('sessions', s.id, { revokedAt: new Date(), isStreaming: false }))
      );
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
    const expiresAt = plan === 'premium' ? new Date(Date.now() + days * 86400 * 1000) : null;

    await fsSetDoc('subscriptions', userId, {
      userId,
      plan,
      status: 'active',
      maxDevices,
      maxConcurrentStreams: plan === 'premium' ? limits.premiumMaxStreams : limits.freeMaxStreams,
      startedAt: new Date(),
      expiresAt,
      updatedAt: new Date(),
    });
    return sendJson(res, 200, {
      success: true,
      plan,
      expiresAt: expiresAt ? expiresAt.toISOString() : null,
      maxDevices,
    });
  }

  if (action === 'adjust_days') {
    const deltaDays = parseInt(body.days || '0', 10);
    if (!deltaDays || isNaN(deltaDays)) {
      return sendJson(res, 400, { error: 'Nombre de jours invalide' });
    }
    const now = new Date();
    const currentSub = await fsGetDoc('subscriptions', userId);
    const limits = getLimits();
    let baseTime = now.getTime();
    if (currentSub?.expiresAt) {
      const curMs = new Date(currentSub.expiresAt).getTime();
      if (!isNaN(curMs) && (curMs > now.getTime() || deltaDays < 0)) {
        baseTime = curMs;
      }
    }
    const newExpiresAt = new Date(baseTime + deltaDays * 86400 * 1000);
    const stillActive = newExpiresAt.getTime() > now.getTime();
    const nextPlan = stillActive ? 'premium' : 'free';

    await fsSetDoc('subscriptions', userId, {
      userId,
      plan: nextPlan,
      status: stillActive ? 'active' : 'expired',
      maxDevices:
        nextPlan === 'premium'
          ? Math.max(Number(currentSub?.maxDevices || limits.premiumMaxDevices), limits.premiumMaxDevices)
          : limits.freeMaxDevices,
      maxConcurrentStreams:
        nextPlan === 'premium'
          ? Math.max(Number(currentSub?.maxConcurrentStreams || limits.premiumMaxStreams), limits.premiumMaxStreams)
          : limits.freeMaxStreams,
      startedAt: currentSub?.startedAt ? new Date(currentSub.startedAt) : now,
      expiresAt: newExpiresAt,
      updatedAt: now,
    });
    return sendJson(res, 200, {
      success: true,
      plan: nextPlan,
      status: stillActive ? 'active' : 'expired',
      expiresAt: newExpiresAt.toISOString(),
    });
  }

  if (action === 'revoke_device') {
    const deviceId = String(body.deviceId || '');
    if (!deviceId) return sendJson(res, 400, { error: 'deviceId requis' });
    const now = new Date();
    const dev = await fsGetDoc('devices', deviceId);
    await fsPatchDoc('devices', deviceId, { revokedAt: now });
    if (dev?.userId) {
      const userSessions = await fsQueryEquals('sessions', 'userId', dev.userId, 100);
      await Promise.all(
        userSessions
          .filter((s) => s.deviceId === deviceId && !s.revokedAt)
          .map((s) => fsPatchDoc('sessions', s.id, { revokedAt: now, isStreaming: false }))
      );
    }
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
    const rawRoute = urlObj.searchParams.get('route') || urlObj.pathname.replace(/^\/api\/auth\/?/, '');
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
    if (route === 'renew/create' && req.method === 'POST') return await handleRenewCreate(req, res);
    if (route === 'renew/status' && req.method === 'GET') return await handleRenewStatus(req, res, urlObj);
    if (route === 'renew/submit' && req.method === 'POST') return await handleRenewSubmit(req, res);
    if (route === 'renew/mark-returned' && req.method === 'POST') return await handleRenewMarkReturned(req, res);
    if (route === 'logout' && req.method === 'POST') return await handleLogout(req, res);
    if (route === 'catalog/sync' && req.method === 'GET') return await handleCatalogSync(req, res);
    if (route === 'channels/report' && req.method === 'POST') return await handleChannelReport(req, res);
    if (route === 'messages' && req.method === 'GET') return await handleGetMessages(req, res, urlObj);
    if (route === 'subscriber/register' && req.method === 'POST') return await handleSubscriberRegister(req, res);
    if (route === 'subscriber/login' && req.method === 'POST') return await handleSubscriberLogin(req, res);
    if (route === 'subscriber/status' && req.method === 'GET') return await handleSubscriberStatus(req, res, urlObj);
    if (route === 'subscriber/session' && req.method === 'POST') return await handleSubscriberSession(req, res);
    if (route === 'payments/legacy-claim' && req.method === 'POST') return await handleLegacyPaymentClaim(req, res);
    if (route === 'admin') return await handleAdmin(req, res, urlObj);

    return sendJson(res, 404, { error: 'NOT_FOUND', route });
  } catch (err) {
    console.error('[BOKK Firebase Auth API Error]', err);
    return sendJson(res, 500, {
      error: 'INTERNAL_ERROR',
      message: err?.message || 'Erreur serveur interne.',
    });
  }
};
