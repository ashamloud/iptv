// BOKK TV Desktop — Serveur Local & Proxy IPTV Illimité intégré
'use strict';

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const API_UPSTREAM = 'https://bokktv.vercel.app';
const DEFAULT_UA = 'IPTVSmartersPro';

const RTS_CHANNELS = {
  rts1: 26,
  rts2: 32,
  rts3: 42,
  rts4: 51,
  rts5: 52,
  sentv: 2,
  '2stv': 29,
  leraltv: 35,
  walftv: 33,
  walf: 33,
};

const MEGATV_ACCOUNTS = [
  ['430834571696283', '57URoE9Lii'],
  ['61F6598D4955DCF', 'dA5BZGgigb'],
  ['E195F0H', 'gnZuJrgGnY'],
  ['K7U6ZUB2J5ZEJV5', 'V6CKjNQIZH'],
];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
};

const rtsCache = new Map();
const SPEEDTEST_BUFFER = Buffer.alloc(256 * 1024, 0x42);

// ── Agents HTTP Keep-Alive (zapping et segments vidéo instantanés sans nouveau handshake TCP/TLS) ──
const HTTP_AGENT = new http.Agent({ keepAlive: true, maxSockets: 48, keepAliveMsecs: 30000 });
const HTTPS_AGENT = new https.Agent({ keepAlive: true, maxSockets: 48, keepAliveMsecs: 30000, rejectUnauthorized: false });

// ── Cache GZIP en RAM des gros fichiers statiques (channels.js, vodData.json, app.js) ──
const STATIC_GZIP_CACHE = new Map(); // filepath -> { mtimeMs, size, gzipBuf }
const GZIPPABLE_EXTS = new Set(['.js', '.css', '.html', '.json', '.svg', '.txt']);

// ── Cache LRU en RAM pour les segments vidéo (.ts, .m4s, .aac) — 64 Mo max, TTL 12s ──
const SEGMENT_CACHE = new Map();
const SEGMENT_CACHE_MAX_BYTES = 64 * 1024 * 1024;
const SEGMENT_CACHE_TTL_MS = 12000;
let segmentCacheBytes = 0;

function isSegmentUrl(u) {
  const lo = String(u || '').toLowerCase().split('?')[0];
  return lo.endsWith('.ts') || lo.endsWith('.m4s') || lo.endsWith('.aac') || lo.endsWith('.fmp4');
}

function getCachedSegment(urlKey) {
  const entry = SEGMENT_CACHE.get(urlKey);
  if (!entry) return null;
  if (Date.now() - entry.t > SEGMENT_CACHE_TTL_MS) {
    SEGMENT_CACHE.delete(urlKey);
    segmentCacheBytes = Math.max(0, segmentCacheBytes - entry.buf.length);
    return null;
  }
  // LRU refresh
  SEGMENT_CACHE.delete(urlKey);
  SEGMENT_CACHE.set(urlKey, entry);
  return entry;
}

function putCachedSegment(urlKey, buf, contentType) {
  if (!buf || !buf.length || buf.length > 16 * 1024 * 1024) return;
  if (SEGMENT_CACHE.has(urlKey)) {
    const prev = SEGMENT_CACHE.get(urlKey);
    segmentCacheBytes = Math.max(0, segmentCacheBytes - prev.buf.length);
    SEGMENT_CACHE.delete(urlKey);
  }
  while (segmentCacheBytes + buf.length > SEGMENT_CACHE_MAX_BYTES && SEGMENT_CACHE.size > 0) {
    const oldestKey = SEGMENT_CACHE.keys().next().value;
    const oldest = SEGMENT_CACHE.get(oldestKey);
    SEGMENT_CACHE.delete(oldestKey);
    segmentCacheBytes = Math.max(0, segmentCacheBytes - (oldest ? oldest.buf.length : 0));
  }
  SEGMENT_CACHE.set(urlKey, { buf, ct: contentType || 'video/mp2t', t: Date.now() });
  segmentCacheBytes += buf.length;
}

// ── Cache SWR en RAM pour /api/auth/catalog/sync (réponse < 2ms au démarrage Desktop) ──
const CATALOG_SYNC_TTL_MS = 45000;
let catalogSyncCache = { buf: null, contentType: 'application/json; charset=utf-8', status: 200, fetchedAt: 0, inFlight: null };

function getMegaTvAccountForStream(streamPath) {
  const cleanKey = String(streamPath || '').split('?')[0].split('.')[0];
  let hash = 0;
  for (let i = 0; i < cleanKey.length; i++) {
    hash = ((hash << 5) - hash + cleanKey.charCodeAt(i)) | 0;
  }
  return MEGATV_ACCOUNTS[Math.abs(hash) % MEGATV_ACCOUNTS.length];
}

function rewriteMegaTvUrl(targetUrl) {
  const m = String(targetUrl || '').match(/^(https?:\/\/[^\/]+\/live\/)[^\/]+\/[^\/]+\/(.+)$/);
  if (m) {
    const [user, pwd] = getMegaTvAccountForStream(m[2]);
    return `${m[1]}${user}/${pwd}/${m[2]}`;
  }
  return targetUrl;
}

function nodeFetch(targetUrl, options = {}, maxRedirects = 6) {
  const { method = 'GET', headers = {}, body = null, timeout = 25000 } = options;
  return new Promise((resolve, reject) => {
    try {
      const parsed = new URL(targetUrl);
      const isHttps = parsed.protocol === 'https:';
      const mod = isHttps ? https : http;
      const req = mod.request(
        {
          hostname: parsed.hostname,
          port: parsed.port || (isHttps ? 443 : 80),
          path: parsed.pathname + parsed.search,
          method,
          agent: isHttps ? HTTPS_AGENT : HTTP_AGENT,
          headers: Object.assign(
            {
              'User-Agent': DEFAULT_UA,
              Accept: '*/*',
              Connection: 'keep-alive',
            },
            headers
          ),
          timeout,
          autoSelectFamily: true,
          autoSelectFamilyAttemptTimeout: 500,
          ...(isHttps ? { rejectUnauthorized: false } : {}),
        },
        (res) => {
          if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && maxRedirects > 0) {
            const next = new URL(res.headers.location, targetUrl).href;
            res.resume();
            nodeFetch(next, options, maxRedirects - 1).then(resolve).catch(reject);
            return;
          }
          res.finalUrl = targetUrl;
          resolve(res);
        }
      );
      req.on('timeout', () => req.destroy(new Error('HTTP upstream timeout')));
      req.on('error', reject);
      if (body && body.length > 0) req.write(body);
      req.end();
    } catch (e) {
      reject(e);
    }
  });
}

function streamToBuffer(stream, maxBytes = 15 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    stream.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        stream.destroy(new Error('Payload too large'));
        return;
      }
      chunks.push(chunk);
    });
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
  });
}

function decodeMaybeGzip(buf, contentEncoding) {
  const enc = String(contentEncoding || '').toLowerCase();
  try {
    if (enc.includes('gzip')) return zlib.gunzipSync(buf);
    if (enc.includes('deflate')) return zlib.inflateSync(buf);
  } catch {}
  return buf;
}

async function resolveRtsStream(key) {
  const cid = RTS_CHANNELS[String(key || '').toLowerCase()];
  if (!cid) return null;
  const cached = rtsCache.get(cid);
  const now = Date.now();
  if (cached && now - cached.t < 300000) return cached.url;
  try {
    const res = await nodeFetch(`https://tveapi.acan.group/myapiv2/directplayback/${cid}/json`, {
      headers: { Accept: 'application/json' },
      timeout: 10000,
    });
    if (res.statusCode === 200) {
      const raw = decodeMaybeGzip(await streamToBuffer(res), res.headers['content-encoding']);
      const data = JSON.parse(raw.toString('utf8'));
      const resolved = data.web_url || data.direct_url || data.android_url;
      if (resolved) {
        rtsCache.set(cid, { url: resolved, t: now });
        return resolved;
      }
    } else {
      res.resume();
    }
  } catch {}
  return null;
}

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, HEAD');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Max-Age', '86400');
}

function resolveSiteRoot(customDir) {
  if (customDir && fs.existsSync(customDir)) return customDir;
  const bundled = path.join(__dirname, 'app-site');
  if (fs.existsSync(bundled)) return bundled;
  return path.join(__dirname, '..', 'site');
}

function serveStaticFile(siteRoot, reqPath, req, res) {
  let decodedPath = '/';
  try {
    decodedPath = decodeURIComponent(reqPath);
  } catch {
    res.writeHead(400);
    return res.end('Bad Request');
  }

  const normalized = path.posix.normalize(decodedPath).replace(/^(\.\.[/\\])+/, '');
  let targetPath = path.join(siteRoot, normalized === '/' ? 'index.html' : normalized.replace(/^\/+/, ''));

  // Security check: keep inside siteRoot
  const resolvedRoot = path.resolve(siteRoot);
  const resolvedTarget = path.resolve(targetPath);
  if (!resolvedTarget.startsWith(resolvedRoot)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  if (fs.existsSync(resolvedTarget) && fs.statSync(resolvedTarget).isDirectory()) {
    targetPath = path.join(resolvedTarget, 'index.html');
  } else if (!fs.existsSync(resolvedTarget)) {
    // Support routes sans trailing slash (/tv -> /tv/index.html)
    const htmlCandidate = resolvedTarget + '.html';
    if (fs.existsSync(htmlCandidate) && fs.statSync(htmlCandidate).isFile()) {
      targetPath = htmlCandidate;
    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }
  }

  if (!fs.existsSync(targetPath) || !fs.statSync(targetPath).isFile()) {
    res.writeHead(404);
    return res.end('Not Found');
  }

  const ext = path.extname(targetPath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const stat = fs.statSync(targetPath);
  const acceptEnc = String(req.headers['accept-encoding'] || '').toLowerCase();
  const cacheControl = ext === '.html' ? 'no-cache' : 'public, max-age=120';

  if (req.method === 'HEAD') {
    res.writeHead(200, { 'Content-Type': mime, 'Content-Length': stat.size, 'Cache-Control': cacheControl });
    return res.end();
  }

  if (GZIPPABLE_EXTS.has(ext) && stat.size >= 4096 && acceptEnc.includes('gzip')) {
    let cached = STATIC_GZIP_CACHE.get(targetPath);
    if (!cached || cached.mtimeMs !== stat.mtimeMs || cached.size !== stat.size) {
      const rawBuf = fs.readFileSync(targetPath);
      const gzipBuf = zlib.gzipSync(rawBuf, { level: 6 });
      cached = { mtimeMs: stat.mtimeMs, size: stat.size, gzipBuf };
      STATIC_GZIP_CACHE.set(targetPath, cached);
    }
    res.writeHead(200, {
      'Content-Type': mime,
      'Content-Encoding': 'gzip',
      'Content-Length': cached.gzipBuf.length,
      'Cache-Control': cacheControl,
      Vary: 'Accept-Encoding',
    });
    return res.end(cached.gzipBuf);
  }

  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': stat.size,
    'Cache-Control': cacheControl,
  });
  fs.createReadStream(targetPath).pipe(res);
}

async function fetchCatalogSyncFresh() {
  if (catalogSyncCache.inFlight) return catalogSyncCache.inFlight;
  catalogSyncCache.inFlight = (async () => {
    try {
      const upstream = await nodeFetch(`${API_UPSTREAM}/api/auth/catalog/sync`, {
        method: 'GET',
        headers: { 'User-Agent': 'BOKK-TV-Desktop/2.1' },
        timeout: 20000,
      });
      const outBuf = decodeMaybeGzip(
        await streamToBuffer(upstream, 15 * 1024 * 1024),
        upstream.headers['content-encoding']
      );
      if ((upstream.statusCode || 500) === 200 && outBuf.length > 10) {
        catalogSyncCache.buf = outBuf;
        catalogSyncCache.contentType = upstream.headers['content-type'] || 'application/json; charset=utf-8';
        catalogSyncCache.status = 200;
        catalogSyncCache.fetchedAt = Date.now();
      }
      return catalogSyncCache;
    } finally {
      catalogSyncCache.inFlight = null;
    }
  })();
  return catalogSyncCache.inFlight;
}

async function handleApiAuthBridge(req, res, urlObj) {
  try {
    // Fast SWR cache sur GET /api/auth/catalog/sync
    if (req.method === 'GET' && urlObj.pathname === '/api/auth/catalog/sync') {
      const age = Date.now() - catalogSyncCache.fetchedAt;
      if (catalogSyncCache.buf && age < CATALOG_SYNC_TTL_MS) {
        res.writeHead(200, {
          'Content-Type': catalogSyncCache.contentType,
          'Content-Length': catalogSyncCache.buf.length,
          'Cache-Control': 'no-store',
          'X-Bokk-Cache': 'HIT',
        });
        return res.end(catalogSyncCache.buf);
      }
      if (catalogSyncCache.buf) {
        // Stale-While-Revalidate: servir instantanément et rafraîchir en tâche de fond
        fetchCatalogSyncFresh().catch(() => {});
        res.writeHead(200, {
          'Content-Type': catalogSyncCache.contentType,
          'Content-Length': catalogSyncCache.buf.length,
          'Cache-Control': 'no-store',
          'X-Bokk-Cache': 'STALE',
        });
        return res.end(catalogSyncCache.buf);
      }
      const fresh = await fetchCatalogSyncFresh();
      if (fresh.buf) {
        res.writeHead(200, {
          'Content-Type': fresh.contentType,
          'Content-Length': fresh.buf.length,
          'Cache-Control': 'no-store',
          'X-Bokk-Cache': 'MISS',
        });
        return res.end(fresh.buf);
      }
    }

    const body =
      req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS'
        ? null
        : await streamToBuffer(req, 5 * 1024 * 1024);

    const headers = {};
    if (req.headers['content-type']) headers['Content-Type'] = req.headers['content-type'];
    if (req.headers.authorization) headers.Authorization = req.headers.authorization;
    if (req.headers['x-admin-secret']) headers['x-admin-secret'] = req.headers['x-admin-secret'];
    headers['User-Agent'] = 'BOKK-TV-Desktop/2.1';

    const upstream = await nodeFetch(`${API_UPSTREAM}${urlObj.pathname}${urlObj.search}`, {
      method: req.method,
      headers,
      body,
      timeout: 25000,
    });

    const outBuf = decodeMaybeGzip(await streamToBuffer(upstream, 10 * 1024 * 1024), upstream.headers['content-encoding']);
    res.writeHead(upstream.statusCode || 200, {
      'Content-Type': upstream.headers['content-type'] || 'application/json; charset=utf-8',
      'Content-Length': outBuf.length,
      'Cache-Control': 'no-store',
    });
    return res.end(outBuf);
  } catch (err) {
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ error: 'UPSTREAM_UNREACHABLE', message: err.message }));
  }
}

async function handleIptvProxy(req, res, urlObj, baseOrigin) {
  let targetUrl = urlObj.searchParams.get('url') || '';
  if (!targetUrl) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('url parameter missing');
  }

  // Résolution ACAN / RTS
  const rtsKey = targetUrl.toLowerCase();
  if (RTS_CHANNELS[rtsKey]) {
    const resolved = await resolveRtsStream(rtsKey);
    if (urlObj.searchParams.get('resolve') === '1') {
      const payload = JSON.stringify({ url: resolved || '' });
      res.writeHead(resolved ? 200 : 502, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(payload);
    }
    if (!resolved) {
      res.writeHead(502);
      return res.end('RTS stream unavailable');
    }
    targetUrl = resolved;
  } else if (urlObj.searchParams.get('resolve') === '1') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ url: targetUrl }));
  }

  if (targetUrl.includes('megatv') && targetUrl.includes('/live/')) {
    const tlo = targetUrl.toLowerCase().split('?')[0];
    if (tlo.endsWith('.m3u8') || tlo.endsWith('.m3u')) {
      targetUrl = rewriteMegaTvUrl(targetUrl);
    }
  }

  const ua = urlObj.searchParams.get('ua') || DEFAULT_UA;
  const ref = urlObj.searchParams.get('ref') || '';
  const isRaw = urlObj.searchParams.get('raw') === '1';

  const extraHeaders = { 'User-Agent': ua };
  if (ref) extraHeaders.Referer = ref;
  if (req.headers.range) extraHeaders.Range = req.headers.range;

  // Lecture directe depuis cache LRU pour les segments vidéo (.ts/.m4s/.aac) sans Range
  const cacheableSegment = !isRaw && !req.headers.range && isSegmentUrl(targetUrl);
  if (cacheableSegment) {
    const hit = getCachedSegment(targetUrl);
    if (hit) {
      res.writeHead(200, {
        'Content-Type': hit.ct,
        'Content-Length': hit.buf.length,
        'Cache-Control': 'no-cache',
        'Accept-Ranges': 'bytes',
        'X-Bokk-Seg-Cache': 'HIT',
      });
      return res.end(hit.buf);
    }
  }

  try {
    const upstream = await nodeFetch(targetUrl, {
      headers: extraHeaders,
      timeout: isRaw ? 25000 : 30000,
    });

    if (upstream.statusCode >= 400) {
      upstream.resume();
      res.writeHead(upstream.statusCode, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end(`Upstream HTTP ${upstream.statusCode}`);
    }

    if (isRaw) {
      const rawBuf = decodeMaybeGzip(await streamToBuffer(upstream, 20 * 1024 * 1024), upstream.headers['content-encoding']);
      res.writeHead(200, {
        'Content-Type': upstream.headers['content-type'] || 'text/plain; charset=utf-8',
        'Content-Length': rawBuf.length,
        'Cache-Control': 'no-cache',
      });
      return res.end(rawBuf);
    }

    const ct = String(upstream.headers['content-type'] || '').toLowerCase();
    const lo = targetUrl.toLowerCase().split('?')[0];
    const isM3u8 = ct.includes('mpegurl') || ct.includes('m3u') || lo.endsWith('.m3u8') || lo.endsWith('.m3u');

    if (isM3u8) {
      const finalBaseUrl = upstream.finalUrl || targetUrl;
      const rawBuf = decodeMaybeGzip(await streamToBuffer(upstream, 8 * 1024 * 1024), upstream.headers['content-encoding']);
      const text = rawBuf.toString('utf8');
      const extraQuery = `&ref=${encodeURIComponent(ref || finalBaseUrl)}&ua=${encodeURIComponent(ua)}`;
      const rewritten = text
        .split(/\r?\n/)
        .map((line) => {
          const t = line.trim();
          if (!t) return line;
          if (t.startsWith('#')) {
            if (t.includes('URI="')) {
              return line.replace(/URI="([^"]+)"/g, (_, p1) => {
                try {
                  return `URI="${baseOrigin}/proxy?url=${encodeURIComponent(new URL(p1, finalBaseUrl).href)}${extraQuery}"`;
                } catch {
                  return `URI="${p1}"`;
                }
              });
            }
            return line;
          }
          try {
            return `${baseOrigin}/proxy?url=${encodeURIComponent(new URL(t, finalBaseUrl).href)}${extraQuery}`;
          } catch {
            return line;
          }
        })
        .join('\n');

      const body = Buffer.from(rewritten, 'utf8');
      res.writeHead(200, {
        'Content-Type': 'application/vnd.apple.mpegurl',
        'Content-Length': body.length,
        'Cache-Control': 'no-cache',
      });
      return res.end(body);
    }

    const respHeaders = {
      'Content-Type': upstream.headers['content-type'] || 'video/mp2t',
      'Cache-Control': 'no-cache',
      'Accept-Ranges': 'bytes',
    };
    if (upstream.headers['content-length']) respHeaders['Content-Length'] = upstream.headers['content-length'];
    if (upstream.headers['content-range']) respHeaders['Content-Range'] = upstream.headers['content-range'];

    // Si c'est un segment discret (.ts/.m4s avec content-length <= 16MB), mettre en cache LRU pendant le streaming
    const upLen = Number(upstream.headers['content-length'] || 0);
    if (cacheableSegment && upLen > 0 && upLen <= 16 * 1024 * 1024) {
      const segChunks = [];
      let segSize = 0;
      upstream.on('data', (chunk) => {
        segSize += chunk.length;
        if (segSize <= 16 * 1024 * 1024) segChunks.push(chunk);
      });
      upstream.on('end', () => {
        if (segChunks.length > 0 && segSize <= 16 * 1024 * 1024) {
          putCachedSegment(targetUrl, Buffer.concat(segChunks), respHeaders['Content-Type']);
        }
      });
    }

    res.writeHead(upstream.statusCode || 200, respHeaders);
    upstream.pipe(res);
    req.on('close', () => {
      try { upstream.destroy(); } catch {}
    });
    upstream.on('error', () => {
      try { res.end(); } catch {}
    });
  } catch (err) {
    res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`Proxy error: ${err.message}`);
  }
}

function createDesktopServer(options = {}) {
  const siteRoot = resolveSiteRoot(options.siteDir);
  const preferredPort = Number(options.port ?? 18080);
  let activePort = 0;

  const server = http.createServer(async (req, res) => {
    setCorsHeaders(res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }

    const baseOrigin = `http://127.0.0.1:${activePort || preferredPort}`;
    const urlObj = new URL(req.url || '/', baseOrigin);
    const pathname = urlObj.pathname;

    if (pathname === '/health') {
      const payload = JSON.stringify({ status: 'ok', service: 'bokk-tv-desktop', port: activePort });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(payload);
    }

    if (pathname === '/speedtest') {
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': SPEEDTEST_BUFFER.length,
        'Cache-Control': 'no-store',
      });
      return res.end(SPEEDTEST_BUFFER);
    }

    if (pathname === '/proxy' || pathname === '/api/proxy') {
      return handleIptvProxy(req, res, urlObj, baseOrigin);
    }

    if (pathname.startsWith('/api/auth')) {
      return handleApiAuthBridge(req, res, urlObj);
    }

    return serveStaticFile(siteRoot, pathname, req, res);
  });

  function start() {
    return new Promise((resolve, reject) => {
      server.once('error', (err) => {
        if (err.code === 'EADDRINUSE' && preferredPort !== 0) {
          server.listen(0, '127.0.0.1', () => {
            activePort = server.address().port;
            resolve({ port: activePort, url: `http://127.0.0.1:${activePort}`, server });
          });
          return;
        }
        reject(err);
      });
      server.listen(preferredPort, '127.0.0.1', () => {
        activePort = server.address().port;
        resolve({ port: activePort, url: `http://127.0.0.1:${activePort}`, server });
      });
    });
  }

  function stop() {
    return new Promise((resolve) => {
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
      server.close(() => resolve());
    });
  }

  function prewarmCatalogSync() {
    return fetchCatalogSyncFresh().catch(() => null);
  }

  return { server, start, stop, prewarmCatalogSync, getSiteRoot: () => siteRoot };
}

module.exports = { createDesktopServer };
