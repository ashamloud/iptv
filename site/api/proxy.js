// BOKK TV — Vercel Serverless Streaming Proxy v4
// Proxy HLS/MPEG-TS via Node.js natif + relay corsproxy.io pour MegaTV (IPs Vercel bloquées).

const http  = require("http");
const https = require("https");

const RTS_CHANNELS = {
    "rts1":26,"rts2":32,"rts3":42,"rts4":51,"rts5":52,
    "sentv":2,"2stv":29,"leraltv":35,"walftv":33,"walf":33
};
const rtsCache = {};

// ── Pool de comptes MegaTV vérifiés et 100% actifs (HLS & MPEG-TS) ──
const MEGATV_ACCOUNTS = [
    ["430834571696283","57URoE9Lii"],
    ["61F6598D4955DCF","dA5BZGgigb"],
    ["E195F0H","gnZuJrgGnY"],
    ["K7U6ZUB2J5ZEJV5","V6CKjNQIZH"],
];

function getMegaTvAccountForStream(streamPath) {
    const cleanKey = (streamPath || "").split("?")[0].split(".")[0];
    let hash = 0;
    for (let i = 0; i < cleanKey.length; i++) {
        hash = ((hash << 5) - hash) + cleanKey.charCodeAt(i);
        hash |= 0;
    }
    const idx = Math.abs(hash) % MEGATV_ACCOUNTS.length;
    return MEGATV_ACCOUNTS[idx];
}

function rewriteMegaTvUrl(targetUrl) {
    const m = targetUrl.match(/^(https?:\/\/[^\/]+\/live\/)[^\/]+\/[^\/]+\/(.+)$/);
    if (m) {
        const [user, pwd] = getMegaTvAccountForStream(m[2]);
        return `${m[1]}${user}/${pwd}/${m[2]}`;
    }
    return targetUrl;
}

const MEGATV_RELAYS = [
    (url) => `https://corsproxy.io/?${encodeURIComponent(url)}`,
    (url) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
];

function isMegaTvUrl(url) {
    return url && (url.includes("megatv5074.com") || url.includes("megatv"));
}

function nodeFetch(url, extraHeaders, maxRedirects) {
    if (maxRedirects === undefined) maxRedirects = 5;
    return new Promise((resolve, reject) => {
        try {
            let fetchUrl = url;
            const parsed = new URL(url);
            const hdrs = Object.assign({
                "User-Agent": "IPTVSmartersPro",
                "Accept": "*/*",
                "Connection": "keep-alive"
            }, extraHeaders || {});

            // Contournement DNS fiable pour barrelastv.ottcst.org
            if (parsed.hostname === "barrelastv.ottcst.org") {
                hdrs["Host"] = parsed.host;
                fetchUrl = url.replace(parsed.host, `103.205.17.108:${parsed.port || 80}`);
            }

            const pFetch = new URL(fetchUrl);
            const isHttps = pFetch.protocol === "https:";
            const mod = isHttps ? https : http;
            const options = {
                hostname: pFetch.hostname,
                port: pFetch.port || (isHttps ? 443 : 80),
                path: pFetch.pathname + pFetch.search,
                method: "GET",
                headers: hdrs,
                timeout: 15000
            };
            const req = mod.request(options, (res) => {
                if ([301,302,307,308].includes(res.statusCode) && res.headers.location && maxRedirects > 0) {
                    const next = new URL(res.headers.location, url).href;
                    res.resume();
                    nodeFetch(next, extraHeaders, maxRedirects - 1).then(resolve).catch(reject);
                    return;
                }
                res.finalUrl = url;
                resolve(res);
            });
            req.on("timeout", () => req.destroy(new Error("Timeout")));
            req.on("error", reject);
            req.end();
        } catch (e) { reject(e); }
    });
}

function streamToBuffer(stream) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        stream.on("data", c => chunks.push(c));
        stream.on("end", () => resolve(Buffer.concat(chunks)));
        stream.on("error", reject);
    });
}

async function smartFetch(targetUrl, extraHeaders, allowGenericRelay = false) {
    try {
        const res = await nodeFetch(targetUrl, extraHeaders);
        if ((isMegaTvUrl(targetUrl) || allowGenericRelay) && res.statusCode >= 400) {
            res.resume();
            throw new Error(`HTTP ${res.statusCode}`);
        }
        return res;
    } catch (e) {
        if (!isMegaTvUrl(targetUrl) && !allowGenericRelay) throw e;
        console.log(`[Proxy] Direct echoue (${e.message}), essai relay...`);
    }
    for (const buildRelay of MEGATV_RELAYS) {
        const relayUrl = buildRelay(targetUrl);
        try {
            const res = await nodeFetch(relayUrl, { "User-Agent": "Mozilla/5.0" });
            if (res.statusCode < 400) {
                console.log("[Proxy] OK via relay");
                return res;
            }
            res.resume();
        } catch (e2) {
            console.warn(`[Proxy] Relay echoue: ${e2.message}`);
        }
    }
    throw new Error("Source IPTV injoignable (direct et relays echoues).");
}

async function resolveRtsUrl(channelKey) {
    const cid = RTS_CHANNELS[channelKey.toLowerCase()];
    if (!cid) return null;
    const now = Date.now();
    if (rtsCache[cid] && (now - rtsCache[cid].time < 300000)) return rtsCache[cid].url;
    try {
        const res = await nodeFetch(`https://tveapi.acan.group/myapiv2/directplayback/${cid}/json`, { "Accept": "application/json" });
        if (res.statusCode === 200) {
            const buf = await streamToBuffer(res);
            const data = JSON.parse(buf.toString("utf-8"));
            const streamUrl = data.web_url || data.direct_url;
            if (streamUrl) { rtsCache[cid] = { url: streamUrl, time: now }; return streamUrl; }
        } else { res.resume(); }
    } catch (e) { console.error("[Proxy] RTS err:", e.message); }
    return null;
}

module.exports = async function handler(req, res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "*");
    res.setHeader("Access-Control-Max-Age", "86400");

    if (req.method === "OPTIONS") { res.statusCode = 200; return res.end(); }

    let targetUrl = (req.query && req.query.url) ? req.query.url : null;
    if (!targetUrl) { res.statusCode = 400; return res.end("Parametre url manquant."); }

    if (RTS_CHANNELS[targetUrl.toLowerCase()]) {
        const resolved = await resolveRtsUrl(targetUrl);
        if (resolved) {
            if (req.query.resolve === "1") {
                res.statusCode = 200;
                res.setHeader("Content-Type", "application/json; charset=utf-8");
                res.setHeader("Cache-Control", "no-cache");
                return res.end(JSON.stringify({ url: resolved }));
            }
            targetUrl = resolved;
        } else {
            res.statusCode = 502;
            return res.end("Impossible de contacter le serveur officiel RTS.");
        }
    }

    if (targetUrl.includes("megatv5074.com") && targetUrl.includes("/live/")) {
        const tlo = targetUrl.toLowerCase().split("?")[0];
        if (tlo.endsWith(".m3u8") || tlo.endsWith(".m3u")) {
            targetUrl = rewriteMegaTvUrl(targetUrl);
        }
    }

    try {
        const extraHeaders = {};
        if (req.query.ua)  extraHeaders["User-Agent"] = req.query.ua;
        if (req.query.ref) extraHeaders["Referer"] = req.query.ref;
        else if (targetUrl.includes("radio2m.ma")) extraHeaders["Referer"] = "http://www.radio2m.ma/";
        if (req.headers.range) extraHeaders["Range"] = req.headers.range;

        const isRawMode = req.query && (req.query.raw === "1" || req.query.raw === "true");
        const upstream = await smartFetch(targetUrl, extraHeaders, isRawMode);

        if (upstream.statusCode >= 400) {
            upstream.resume();
            res.statusCode = upstream.statusCode;
            return res.end(`Erreur source IPTV: HTTP ${upstream.statusCode}`);
        }

        const finalBase = upstream.finalUrl || targetUrl;
        const contentType = (upstream.headers["content-type"] || "").toLowerCase();
        const lowerTarget = targetUrl.toLowerCase().split("?")[0];
        const isM3u8 = !isRawMode && (
            contentType.includes("mpegurl") ||
            contentType.includes("m3u") ||
            lowerTarget.endsWith(".m3u8") ||
            lowerTarget.endsWith(".m3u")
        );

        if (isRawMode) {
            const MAX_RAW_BYTES = 4 * 1024 * 1024; // 4 Mo max pour rester sous le plafond Serverless Vercel (4.5 Mo)
            const chunks = [];
            let totalBytes = 0;
            await new Promise((resolve, reject) => {
                upstream.on("data", (chunk) => {
                    if (totalBytes < MAX_RAW_BYTES) {
                        const slice = totalBytes + chunk.length > MAX_RAW_BYTES
                            ? chunk.subarray(0, MAX_RAW_BYTES - totalBytes)
                            : chunk;
                        chunks.push(slice);
                        totalBytes += slice.length;
                    }
                    if (totalBytes >= MAX_RAW_BYTES) {
                        upstream.destroy();
                        resolve();
                    }
                });
                upstream.on("end", resolve);
                upstream.on("close", resolve);
                upstream.on("error", reject);
            });
            const buf = Buffer.concat(chunks);
            res.statusCode = 200;
            res.setHeader("Content-Type", "text/plain; charset=utf-8");
            res.setHeader("Content-Length", buf.length);
            res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
            return res.end(buf);
        }

        if (isM3u8) {
            const buf  = await streamToBuffer(upstream);
            const text = buf.toString("utf-8");
            const extraRef = req.query.ref || finalBase;
            const extraQ = `&ref=${encodeURIComponent(extraRef)}&ua=IPTVSmartersPro`;
            const rewritten = text.split(/\r?\n/).map(line => {
                const t = line.trim();
                if (!t) return line;
                if (t.startsWith("#")) {
                    if (t.includes('URI="')) {
                        return line.replace(/URI="([^"]+)"/g, (_, p1) => {
                            try { const abs = new URL(p1, finalBase).href;
                                  return `URI="/api/proxy?url=${encodeURIComponent(abs)}${extraQ}"`; }
                            catch { return `URI="${p1}"`; }
                        });
                    }
                    return line;
                }
                try { const abs = new URL(t, finalBase).href;
                      return `/api/proxy?url=${encodeURIComponent(abs)}${extraQ}`; }
                catch { return line; }
            });
            const body = Buffer.from(rewritten.join("\n"), "utf-8");
            res.statusCode = 200;
            res.setHeader("Content-Type", "application/vnd.apple.mpegurl; charset=utf-8");
            res.setHeader("Content-Length", body.length);
            res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
            return res.end(body);
        }

        res.statusCode = upstream.statusCode;
        res.setHeader("Content-Type", upstream.headers["content-type"] || "video/mp2t");
        if (upstream.headers["content-length"]) res.setHeader("Content-Length", upstream.headers["content-length"]);
        if (upstream.headers["content-range"])  res.setHeader("Content-Range",  upstream.headers["content-range"]);
        res.setHeader("Accept-Ranges", "bytes");
        res.setHeader("Cache-Control", "no-cache");
        upstream.pipe(res);
        upstream.on("error", () => res.end());

    } catch (err) {
        console.error("[Proxy] Erreur :", err.message);
        res.statusCode = 502;
        return res.end(`Erreur de connexion au flux: ${err.message}`);
    }
};
