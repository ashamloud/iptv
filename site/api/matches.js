// ═══════════════════════════════════════════════════════════════
// BOKK TV — API Backend Matchs & Diffuseurs (/api/matches)
// Multi-sources (ESPN, Footao, FootMercato, LiveOnSat) + Cache Firestore
// + Synchronisation M3U / Chaînes masquées + Corrections Manuelles Admin.
// ═══════════════════════════════════════════════════════════════

const crypto = require('crypto');
const https = require('https');
const http = require('http');
const {
  buildIntelligentMatchesSnapshot,
  buildActiveChannelGroups,
  loadBaseCatalog,
} = require('../lib/match-engine');

const FIREBASE_PROJECT_ID = (process.env.FIREBASE_PROJECT_ID || 'bokk-tv').trim();
const FIRESTORE_DOC_ROOT = `projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/${FIRESTORE_DOC_ROOT}`;

const MEMORY_CACHE = {
  payload: null,
  expiresAt: 0,
};

function getEnv(name, fallback = '') {
  return (process.env[name] || fallback).trim();
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Admin-Secret, Cache-Control, Pragma');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
}

function sendJson(res, status, data) {
  setCors(res);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

function timingSafeEqualStr(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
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
      if (total > 1024 * 1024) {
        settled = true;
        resolve({});
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!settled) {
        settled = true;
        try {
          resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
        } catch {
          resolve({});
        }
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

// ── Service Account Firestore REST ────────────────────────────────────────

let saTokenCache = { accessToken: '', expiresAt: 0 };

function parseServiceAccount() {
  const raw = getEnv('FIREBASE_SERVICE_ACCOUNT_JSON');
  if (!raw) return null;
  try {
    const jsonStr = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const parsed = JSON.parse(jsonStr);
    if (parsed.private_key) parsed.private_key = String(parsed.private_key).replace(/\\n/g, '\n');
    return parsed && parsed.client_email && parsed.private_key ? parsed : null;
  } catch {
    return null;
  }
}

function httpsRequest(urlStr, method = 'GET', bodyStr = null, headers = {}) {
  const target = new URL(urlStr);
  const reqHeaders = { ...headers };
  if (bodyStr !== null) reqHeaders['Content-Length'] = Buffer.byteLength(bodyStr);
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: target.hostname,
        port: target.port || 443,
        path: target.pathname + target.search,
        method,
        headers: reqHeaders,
        timeout: 9000,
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
          resolve({ status: res.statusCode, data: parsed });
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('HTTP timeout')));
    if (bodyStr !== null) req.write(bodyStr);
    req.end();
  });
}

async function getServiceAccessToken() {
  const nowSec = Math.floor(Date.now() / 1000);
  if (saTokenCache.accessToken && nowSec < saTokenCache.expiresAt - 60) {
    return saTokenCache.accessToken;
  }
  const sa = parseServiceAccount();
  if (!sa) return null;

  const headerB64 = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claimB64 = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token',
      exp: nowSec + 3600,
      iat: nowSec,
    })
  ).toString('base64url');
  const sign = crypto.createSign('RSA-SHA256');
  sign.update(`${headerB64}.${claimB64}`);
  const sigB64 = sign.sign(sa.private_key, 'base64url');
  const form = `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${encodeURIComponent(`${headerB64}.${claimB64}.${sigB64}`)}`;

  const resp = await httpsRequest('https://oauth2.googleapis.com/token', 'POST', form, {
    'Content-Type': 'application/x-www-form-urlencoded',
  });
  if (!resp.data?.access_token) return null;
  saTokenCache = {
    accessToken: resp.data.access_token,
    expiresAt: nowSec + Number(resp.data.expires_in || 3600),
  };
  return saTokenCache.accessToken;
}

function toFsValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (val instanceof Date) return { timestampValue: val.toISOString() };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) return { arrayValue: { values: val.map(toFsValue) } };
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = toFsValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function toFsFields(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (v !== undefined) fields[k] = toFsValue(v);
  }
  return fields;
}

function fromFsValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('nullValue' in v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return parseInt(v.integerValue, 10);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue?.values || []).map(fromFsValue);
  if ('mapValue' in v) return fromFsFields(v.mapValue?.fields || {});
  return null;
}

function fromFsFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields || {})) {
    out[k] = fromFsValue(v);
  }
  return out;
}

function fromFsDoc(doc) {
  if (!doc || !doc.name) return null;
  const parts = String(doc.name).split('/');
  return { id: parts[parts.length - 1], ...fromFsFields(doc.fields || {}) };
}

async function fsGetDoc(collection, docId) {
  const token = await getServiceAccessToken();
  if (!token) return null;
  const resp = await httpsRequest(`${FIRESTORE_BASE}/${collection}/${encodeURIComponent(docId)}`, 'GET', null, {
    Authorization: `Bearer ${token}`,
  });
  if (resp.status !== 200) return null;
  return fromFsDoc(resp.data);
}

async function fsSetDoc(collection, docId, data) {
  const token = await getServiceAccessToken();
  if (!token) return null;
  const resp = await httpsRequest(
    `${FIRESTORE_BASE}/${collection}/${encodeURIComponent(docId)}`,
    'PATCH',
    JSON.stringify({ fields: toFsFields(data) }),
    { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  );
  if (resp.status < 200 || resp.status >= 300) {
    throw new Error(resp.data?.error?.message || `Firestore SET ${resp.status}`);
  }
  return fromFsDoc(resp.data);
}

async function fsDeleteDoc(collection, docId) {
  const token = await getServiceAccessToken();
  if (!token) return false;
  const resp = await httpsRequest(
    `${FIRESTORE_BASE}/${collection}/${encodeURIComponent(docId)}`,
    'DELETE',
    null,
    { Authorization: `Bearer ${token}` }
  );
  return resp.status >= 200 && resp.status < 300;
}

async function fsListCollection(collection, pageSize = 200) {
  const token = await getServiceAccessToken();
  if (!token) return [];
  const resp = await httpsRequest(`${FIRESTORE_BASE}/${collection}?pageSize=${pageSize}`, 'GET', null, {
    Authorization: `Bearer ${token}`,
  });
  if (resp.status !== 200 || !Array.isArray(resp.data?.documents)) return [];
  return resp.data.documents.map(fromFsDoc).filter(Boolean);
}

async function fsListSubcollection(collection, docId, subcollection, pageSize = 100) {
  const token = await getServiceAccessToken();
  if (!token) return [];
  const resp = await httpsRequest(
    `${FIRESTORE_BASE}/${collection}/${encodeURIComponent(docId)}/${subcollection}?pageSize=${pageSize}`,
    'GET',
    null,
    { Authorization: `Bearer ${token}` }
  );
  if (resp.status !== 200 || !Array.isArray(resp.data?.documents)) return [];
  return resp.data.documents.map(fromFsDoc).filter(Boolean);
}

async function loadLiveCatalogInputsFromFirestore() {
  try {
    const [disabledDocs, deletedDocs, playlistDocs, overrideDocs] = await Promise.all([
      fsListCollection('disabled_channels', 300).catch(() => []),
      fsListCollection('deleted_channels', 300).catch(() => []),
      fsListCollection('m3u_playlists', 80).catch(() => []),
      fsListCollection('match_overrides', 150).catch(() => []),
    ]);

    const m3uChannels = [];
    await Promise.all(
      playlistDocs.slice(0, 20).map(async (pl) => {
        if (!pl) return;
        const pName = pl.name || 'M3U Cloud';
        if (pl.channelsJson) {
          try {
            const arr = JSON.parse(pl.channelsJson);
            if (Array.isArray(arr)) {
              for (const ch of arr) m3uChannels.push({ ...ch, isM3u: true, playlistName: pName });
              return;
            }
          } catch {}
        }
        if (Array.isArray(pl.channels) && pl.channels.length > 0) {
          for (const ch of pl.channels) m3uChannels.push({ ...ch, isM3u: true, playlistName: pName });
          return;
        }
        const chunks = await fsListSubcollection('m3u_playlists', pl.id, 'chunks', 60).catch(() => []);
        for (const chunk of chunks) {
          if (!chunk?.channelsJson) continue;
          try {
            const arr = JSON.parse(chunk.channelsJson);
            if (Array.isArray(arr)) {
              for (const ch of arr) m3uChannels.push({ ...ch, isM3u: true, playlistName: pName });
            }
          } catch {}
        }
      })
    );

    const overridesMap = new Map();
    for (const ov of overrideDocs) {
      if (ov && ov.id && Array.isArray(ov.channelIds)) {
        overridesMap.set(String(ov.id), ov);
      }
    }

    return {
      m3uChannels,
      disabledDocs: disabledDocs.filter((d) => d && !d.deleted),
      deletedDocs,
      overridesMap,
      overridesList: overrideDocs,
    };
  } catch {
    return {
      m3uChannels: [],
      disabledDocs: [],
      deletedDocs: [],
      overridesMap: new Map(),
      overridesList: [],
    };
  }
}

function getSmartTtlMs(matches) {
  const now = Date.now();
  const hasLiveOrImminent = (matches || []).some(
    (m) => m.isLive || (m.rawDate && m.rawDate >= now && m.rawDate - now <= 60 * 60 * 1000)
  );
  return hasLiveOrImminent ? 3 * 60 * 1000 : 15 * 60 * 1000;
}

function probeStreamReachability(rawUrl, timeoutMs = 5500) {
  return new Promise((resolve) => {
    const start = Date.now();
    let parsed;
    try {
      parsed = new URL(String(rawUrl || '').trim());
    } catch {
      return resolve({ reachable: false, statusCode: 0, error: 'URL invalide', latencyMs: 0 });
    }
    const client = parsed.protocol === 'http:' ? http : https;
    const req = client.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'http:' ? 80 : 443),
        path: parsed.pathname + parsed.search,
        method: 'GET',
        headers: { 'User-Agent': 'IPTVSmartersPro', Accept: '*/*' },
        timeout: timeoutMs,
      },
      (res) => {
        const latencyMs = Date.now() - start;
        res.destroy();
        resolve({
          reachable: res.statusCode >= 200 && res.statusCode < 400,
          statusCode: res.statusCode,
          contentType: res.headers['content-type'] || '',
          latencyMs,
        });
      }
    );
    req.on('error', (err) =>
      resolve({ reachable: false, statusCode: 0, error: err.message, latencyMs: Date.now() - start })
    );
    req.on('timeout', () => {
      req.destroy();
      resolve({ reachable: false, statusCode: 0, error: 'Timeout', latencyMs: timeoutMs });
    });
    req.end();
  });
}

async function computeOrLoadMatches({ forceRefresh = false } = {}) {
  const now = Date.now();

  if (!forceRefresh && MEMORY_CACHE.payload && now < MEMORY_CACHE.expiresAt) {
    return { ...MEMORY_CACHE.payload, cacheState: 'memory_hit' };
  }

  // Vérifier le cache Firestore avant de lancer un scraping externe
  if (!forceRefresh) {
    const fsCached = await fsGetDoc('match_cache', 'latest').catch(() => null);
    if (fsCached && fsCached.payloadJson && fsCached.expiresAtMs && now < Number(fsCached.expiresAtMs)) {
      try {
        const parsed = JSON.parse(fsCached.payloadJson);
        if (parsed && Array.isArray(parsed.matches) && parsed.matches.length > 0) {
          MEMORY_CACHE.payload = parsed;
          MEMORY_CACHE.expiresAt = Number(fsCached.expiresAtMs);
          return { ...parsed, cacheState: 'firestore_hit' };
        }
      } catch {}
    }
  }

  const fsInputs = await loadLiveCatalogInputsFromFirestore();
  const snapshot = await buildIntelligentMatchesSnapshot(fsInputs);
  const ttlMs = getSmartTtlMs(snapshot.matches);
  const expiresAtMs = now + ttlMs;

  const fullPayload = {
    matches: snapshot.matches,
    meta: {
      ...snapshot.meta,
      ttlMinutes: Math.round(ttlMs / 60000),
      expiresAt: new Date(expiresAtMs).toISOString(),
    },
  };

  MEMORY_CACHE.payload = fullPayload;
  MEMORY_CACHE.expiresAt = expiresAtMs;

  // Enregistrer asynchrone dans Firestore si configuré
  fsSetDoc('match_cache', 'latest', {
    checkedAt: snapshot.meta.checkedAt,
    expiresAtMs,
    payloadJson: JSON.stringify(fullPayload),
  }).catch(() => {});

  return { ...fullPayload, cacheState: 'live_fresh' };
}

module.exports = async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }

  const urlObj = new URL(req.url || '/', 'http://localhost');
  const isAdminQuery = urlObj.searchParams.get('admin') === '1';
  const format = urlObj.searchParams.get('format') || 'array';

  try {
    if (req.method === 'GET' && !isAdminQuery) {
      const result = await computeOrLoadMatches({ forceRefresh: false });
      if (format === 'full') {
        return sendJson(res, 200, result);
      }
      // Rétrocompatible : retourne directement un tableau enrichi (consumed by app & site)
      res.setHeader('X-Bokk-Matches-CheckedAt', result.meta?.checkedAt || '');
      res.setHeader('X-Bokk-Matches-Cache', result.cacheState || 'fresh');
      return sendJson(res, 200, result.matches || []);
    }

    // ── Routes Administration sécurisées ──
    const secret = getEnv('ADMIN_API_SECRET');
    if (!secret) {
      return sendJson(res, 503, { error: 'ADMIN_NOT_CONFIGURED', message: 'ADMIN_API_SECRET absent.' });
    }
    const provided = String(req.headers['x-admin-secret'] || urlObj.searchParams.get('secret') || '');
    if (!timingSafeEqualStr(secret, provided)) {
      return sendJson(res, 403, { error: 'FORBIDDEN', message: 'Code administrateur refusé.' });
    }

    if (req.method === 'GET' && isAdminQuery) {
      const force = urlObj.searchParams.get('refresh') === '1';
      const [result, fsInputs] = await Promise.all([
        computeOrLoadMatches({ forceRefresh: force }),
        loadLiveCatalogInputsFromFirestore(),
      ]);
      const baseCatalog = loadBaseCatalog();
      const activeChannels = buildActiveChannelGroups(
        baseCatalog,
        fsInputs.m3uChannels,
        fsInputs.disabledDocs,
        fsInputs.deletedDocs
      );
      return sendJson(res, 200, {
        ...result,
        overrides: fsInputs.overridesList || [],
        activeChannelsSummary: activeChannels.map((c) => ({
          id: c.id,
          name: c.name,
          group: c.group || '',
          category: c.category || '',
          badge: c.badge || 'HD',
          streamCount: 1 + (c.backupUrls ? c.backupUrls.length : 0),
        })),
      });
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const action = String(body.action || '');

      if (action === 'refresh') {
        const result = await computeOrLoadMatches({ forceRefresh: true });
        return sendJson(res, 200, { success: true, ...result });
      }

      if (action === 'set_override') {
        const matchId = String(body.matchId || '').trim();
        const channelIds = Array.isArray(body.channelIds)
          ? body.channelIds.map((x) => String(x)).filter(Boolean).slice(0, 10)
          : [];
        const note = String(body.note || '').trim().slice(0, 200);
        if (!matchId || !channelIds.length) {
          return sendJson(res, 400, { error: 'matchId et channelIds requis.' });
        }
        await fsSetDoc('match_overrides', matchId, {
          matchId,
          channelIds,
          note,
          updatedAt: new Date().toISOString(),
        });
        fsSetDoc('admin_logs', `match_ov_${Date.now()}`, {
          action: 'match_override',
          detail: `Match ${matchId} -> chaînes [${channelIds.join(', ')}] ${note ? `(${note})` : ''}`,
          createdAt: new Date().toISOString(),
        }).catch(() => {});

        const updated = await computeOrLoadMatches({ forceRefresh: true });
        return sendJson(res, 200, { success: true, ...updated });
      }

      if (action === 'clear_override') {
        const matchId = String(body.matchId || '').trim();
        if (!matchId) return sendJson(res, 400, { error: 'matchId requis.' });
        await fsDeleteDoc('match_overrides', matchId);
        fsSetDoc('admin_logs', `match_clr_${Date.now()}`, {
          action: 'match_override_cleared',
          detail: `Réinitialisation auto pour le match ${matchId}`,
          createdAt: new Date().toISOString(),
        }).catch(() => {});
        const updated = await computeOrLoadMatches({ forceRefresh: true });
        return sendJson(res, 200, { success: true, ...updated });
      }

      if (action === 'test_stream') {
        const streamUrl = String(body.url || '').trim();
        if (!streamUrl) return sendJson(res, 400, { error: 'url requise.' });
        const check = await probeStreamReachability(streamUrl);
        return sendJson(res, 200, { success: true, ...check });
      }

      return sendJson(res, 400, { error: 'Action inconnue.' });
    }

    return sendJson(res, 405, { error: 'Méthode non autorisée.' });
  } catch (err) {
    return sendJson(res, 500, { error: 'MATCH_ENGINE_ERROR', message: err.message });
  }
};

