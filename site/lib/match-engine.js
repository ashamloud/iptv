// ═══════════════════════════════════════════════════════════════
// BOKK TV — Moteur Intelligent de Détection des Matchs & Diffuseurs
// Compare des sources indépendantes (ESPN, Footao, FootMercato, LiveOnSat,
// optional TheSportsDB) avec la playlist réelle (catalogue + M3U - masquées/supprimées).
// ═══════════════════════════════════════════════════════════════

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');

const UA_BROWSER =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

const ESPN_LEAGUES = [
  { slug: 'uefa.champions', name: 'UEFA Champions League', badge: 'UCL' },
  { slug: 'uefa.europa', name: 'UEFA Europa League', badge: 'EUROPA LEAGUE' },
  { slug: 'uefa.europa.conf', name: 'UEFA Conference League', badge: 'CONFERENCE' },
  { slug: 'fra.1', name: 'Ligue 1', badge: 'LIGUE 1' },
  { slug: 'eng.1', name: 'Premier League', badge: 'PREMIER LEAGUE' },
  { slug: 'esp.1', name: 'LaLiga', badge: 'LALIGA' },
  { slug: 'ita.1', name: 'Serie A', badge: 'SERIE A' },
  { slug: 'ger.1', name: 'Bundesliga', badge: 'BUNDESLIGA' },
  { slug: 'caf.nations', name: 'CAN / CAF', badge: 'CAN' },
  { slug: 'caf.champions', name: 'CAF Champions League', badge: 'CAF CL' },
  { slug: 'fifa.world', name: 'Coupe du Monde', badge: 'WORLD CUP' },
  { slug: 'fifa.friendly', name: 'Matchs Internationaux', badge: 'INTL' },
];

const LEAGUE_POSTERS = {
  'UEFA Champions League': 'https://images.unsplash.com/photo-1522778119026-d647f0596c20?auto=format&fit=crop&w=1200&q=80',
  'UEFA Europa League': 'https://images.unsplash.com/photo-1522778119026-d647f0596c20?auto=format&fit=crop&w=1200&q=80',
  LaLiga: 'https://images.unsplash.com/photo-1543326727-cf6c39e8f84c?auto=format&fit=crop&w=1200&q=80',
  'Ligue 1': 'https://images.unsplash.com/photo-1508098682722-e99c43a406b2?auto=format&fit=crop&w=1200&q=80',
  'Premier League': 'https://images.unsplash.com/photo-1529900748604-07564a03e7a6?auto=format&fit=crop&w=1200&q=80',
  'Serie A': 'https://images.unsplash.com/photo-1517466787929-bc90951d0974?auto=format&fit=crop&w=1200&q=80',
  Bundesliga: 'https://images.unsplash.com/photo-1540747913346-19e32dc3e97e?auto=format&fit=crop&w=1200&q=80',
};
const DEFAULT_POSTER = 'https://images.unsplash.com/photo-1568430462989-44163eb1752f?auto=format&fit=crop&w=1200&q=80';
const DEFAULT_TV_LOGO = 'https://cdn-icons-png.flaticon.com/512/53/53283.png';

const TEAM_ALIASES = {
  psg: 'paris saint germain',
  'paris sg': 'paris saint germain',
  'paris st germain': 'paris saint germain',
  om: 'marseille',
  'olympique marseille': 'marseille',
  'olympique de marseille': 'marseille',
  ol: 'lyon',
  'olympique lyonnais': 'lyon',
  asse: 'saint etienne',
  'st etienne': 'saint etienne',
  'man utd': 'manchester united',
  'man united': 'manchester united',
  'man city': 'manchester city',
  spurs: 'tottenham hotspur',
  tottenham: 'tottenham hotspur',
  wolves: 'wolverhampton wanderers',
  wolverhampton: 'wolverhampton wanderers',
  'sheff utd': 'sheffield united',
  'sheffield u': 'sheffield united',
  'nottm forest': 'nottingham forest',
  'west ham': 'west ham united',
  newcastle: 'newcastle united',
  brighton: 'brighton hove albion',
  leeds: 'leeds united',
  barca: 'barcelona',
  'fc barcelone': 'barcelona',
  'atletico': 'atletico madrid',
  atleti: 'atletico madrid',
  'atl madrid': 'atletico madrid',
  'ath bilbao': 'athletic club',
  'athletic bilbao': 'athletic club',
  'real sociedad': 'real sociedad',
  betis: 'real betis',
  inter: 'inter milan',
  internazionale: 'inter milan',
  milan: 'ac milan',
  juve: 'juventus',
  napoli: 'napoli',
  roma: 'as roma',
  bayern: 'bayern munich',
  'bayern munchen': 'bayern munich',
  dortmund: 'borussia dortmund',
  bvb: 'borussia dortmund',
  leverkusen: 'bayer leverkusen',
  gladbach: 'borussia monchengladbach',
  leipzig: 'rb leipzig',
  hoffenheim: 'tsg hoffenheim',
  frankfurt: 'eintracht frankfurt',
  senegal: 'senegal',
  'cote d ivoire': 'cote d ivoire',
  'ivory coast': 'cote d ivoire',
  maroc: 'morocco',
  morocco: 'morocco',
  algerie: 'algeria',
  algeria: 'algeria',
  egypte: 'egypt',
  egypt: 'egypt',
  cameroun: 'cameroon',
  cameroon: 'cameroon',
  nigeria: 'nigeria',
  mali: 'mali',
  guinee: 'guinea',
  'afrique du sud': 'south africa',
  'south africa': 'south africa',
  'al ahli dj': 'al ahli',
  'al ahli jeddah': 'al ahli',
  'al nassr': 'al nassr',
  'al hilal': 'al hilal',
};

const TEAM_STOP_WORDS = new Set([
  'fc', 'cf', 'sc', 'ac', 'as', 'ss', 'us', 'rc', 'sd', 'cd', 'ud', 'afc', 'cfc',
  'rb', 'tsg', 'vfb', 'vfl', 'sv', 'fsv', 'kv', 'nk', 'fk', 'sk', 'ogc', 'losc',
  'stade', 'club', 'de', 'la', 'le', 'les', 'du', 'des', 'united', 'city', 'town',
  'albion', 'hotspur', 'wanderers', 'rovers', 'athletic',
]);

let baseCatalogCache = null;

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/gi, '&')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&eacute;/gi, 'é')
    .replace(/&egrave;/gi, 'è')
    .replace(/&agrave;/gi, 'à')
    .replace(/&ccedil;/gi, 'ç')
    .replace(/&ndash;|&mdash;/gi, '-');
}

function stripDiacritics(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function normalizeTeamName(raw) {
  const cleaned = stripDiacritics(decodeHtmlEntities(raw))
    .toLowerCase()
    .replace(/['’`]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (TEAM_ALIASES[cleaned]) return TEAM_ALIASES[cleaned];
  const noClubPrefix = cleaned
    .split(' ')
    .filter((w) => !TEAM_STOP_WORDS.has(w))
    .join(' ')
    .trim();
  const base = noClubPrefix || cleaned;
  return TEAM_ALIASES[base] || base;
}

function teamMatchSimilarity(rawA, rawB) {
  const a = normalizeTeamName(rawA);
  const b = normalizeTeamName(rawB);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a))) return 0.9;
  const tokA = a.split(' ').filter((w) => w.length >= 2);
  const tokB = b.split(' ').filter((w) => w.length >= 2);
  if (!tokA.length || !tokB.length) return 0;
  let shared = 0;
  for (const t of tokA) {
    if (tokB.some((u) => u === t || (u.length >= 4 && t.length >= 4 && (u.startsWith(t) || t.startsWith(u))))) {
      shared++;
    }
  }
  return shared / Math.max(tokA.length, tokB.length);
}

function matchFixturesPair(aHome, aAway, aTs, bHome, bAway, bTs) {
  if (aTs && bTs && Math.abs(aTs - bTs) > 8 * 3600 * 1000) {
    return false;
  }
  const direct =
    teamMatchSimilarity(aHome, bHome) >= 0.72 && teamMatchSimilarity(aAway, bAway) >= 0.72;
  if (direct) return true;
  const swapped =
    teamMatchSimilarity(aHome, bAway) >= 0.72 && teamMatchSimilarity(aAway, bHome) >= 0.72;
  return swapped;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 6500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent': UA_BROWSER,
        'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8',
        ...(options.headers || {}),
      },
    });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Canonicalise un nom de diffuseur TV ou de chaîne IPTV pour comparer sans ambiguïté.
 * Ex: "beIN SPORTS MAX 4" -> { family: 'bein_max', num: 4, isGeneric: false }
 */
function parseBroadcasterSignature(rawName) {
  const rawLow = stripDiacritics(decodeHtmlEntities(rawName)).toLowerCase();
  const regionTag =
    rawLow.includes('|pl|') ? 'pl'
    : rawLow.includes('|cz|') ? 'cz'
    : rawLow.includes('|es|') ? 'es'
    : rawLow.includes('|fr|') ? 'fr'
    : rawLow.includes('|ar|') ? 'ar'
    : rawLow.includes('|uk|') ? 'uk'
    : '';

  const clean = rawLow
    .replace(/\|[a-z]{2,4}\|/gi, ' ')
    .replace(/[\(\)\[\]]/g, ' ')
    .replace(/\b(4k|uhd|8k|fhd|hd|sd|raw|hevc|officiel|live|tv|hd\+|h265)\b/gi, ' ')
    .replace(/[^\w\s+]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const numMatch = clean.match(/\b(\d{1,2})\b/);
  const num = numMatch ? parseInt(numMatch[1], 10) : null;

  if (/\bbein\b/.test(clean)) {
    if (/\bmax\b/.test(clean) && num !== null) return { family: 'bein_max', num, isGeneric: false, region: regionTag, raw: clean };
    if (num !== null) return { family: 'bein', num, isGeneric: false, region: regionTag, raw: clean };
    return { family: 'bein', num: null, isGeneric: true, region: regionTag, raw: clean };
  }
  if (/\bcanal\s*\+\s*extra\b|\bcanal\s*plus\s*extra\b/.test(clean) || (regionTag === 'pl' && /\bcanal\s*\+?/.test(clean))) {
    return { family: 'canal_pl', num, isGeneric: num === null, region: regionTag || 'pl', raw: clean };
  }
  if (regionTag === 'cz' && /\bcanal\s*\+?/.test(clean)) {
    return { family: 'canal_cz', num, isGeneric: num === null, region: 'cz', raw: clean };
  }
  if (/\bcanal\s*\+\s*(cinema|ciné|kids|docs|moto\s*gp|f1|cocina|casa|series|famille|comédie|action|pop|club)\b/i.test(clean)) {
    return { family: 'canal_thematic_non_football', num, isGeneric: false, region: regionTag || 'fr', raw: clean };
  }
  if (/\bcanal\s*\+\s*foot\b|\bcanal\s*plus\s*foot\b/.test(clean)) {
    return { family: 'canal_foot', num: null, isGeneric: false, region: regionTag || 'fr', raw: clean };
  }
  if (/\bcanal\s*\+\s*premier\s*league\b|\bcanal\s*plus\s*premier\s*league\b/.test(clean)) {
    return { family: 'canal_premier_league', num: null, isGeneric: false, region: regionTag || 'fr', raw: clean };
  }
  if (/\bcanal\s*\+\s*(sport\s*)?360\b|\bcanal\s*plus\s*(sport\s*)?360\b/.test(clean)) {
    return { family: 'canal_360', num: null, isGeneric: false, region: regionTag || 'fr', raw: clean };
  }
  if (/\bcanal\s*\+\s*live\b|\bcanal\s*plus\s*live\b/.test(clean) || (/\bcanal\s*\+/.test(clean) && /\blive\b/.test(rawLow) && num !== null)) {
    return { family: 'canal_live', num, isGeneric: num === null, region: regionTag || 'fr', raw: clean };
  }
  if (/\bcanal\s*\+\s*sport\b|\bcanal\s*plus\s*sport\b/.test(clean)) {
    return { family: 'canal_sport', num, isGeneric: false, region: regionTag || 'fr', raw: clean };
  }
  if (/\bcanal\s*\+|\bcanal\s*plus\b/.test(clean)) {
    return { family: 'canal_group', num, isGeneric: true, region: regionTag || 'fr', raw: clean };
  }
  if (/\bligue\s*1\s*\+?|\bligue1\s*\+?/.test(clean)) {
    return { family: 'ligue1_plus', num, isGeneric: false, raw: clean };
  }
  if (/\bsupersport\b/.test(clean)) {
    if (/\balbania\b|\balb\b/.test(clean)) return { family: 'supersport_alb', num, isGeneric: false, raw: clean };
    if (/\bpremier\s*league\b|\bpl\b/.test(clean)) return { family: 'supersport_pl', num: null, isGeneric: false, raw: clean };
    if (/\blaliga\b|\bfootball\b|\bvariety\b|\bgrandstand\b|\bmaximo\b/.test(clean)) {
      return { family: 'supersport_africa', num, isGeneric: false, raw: clean };
    }
    return { family: 'supersport_africa', num, isGeneric: num === null, raw: clean };
  }
  if (/\bnew\s*world\s*sport\b/.test(clean)) {
    return { family: 'new_world_sport', num, isGeneric: num === null, raw: clean };
  }
  if (/\brts\b/.test(clean) && !/\btrt\b/.test(clean)) {
    return { family: 'rts', num, isGeneric: num === null, raw: clean };
  }
  if (/\bm\+\s*liga\s*(de\s*)?campeones\b|\bmovistar\s*liga\s*(de\s*)?campeones\b|\bl\.?campeones\b/.test(clean)) {
    return { family: 'movistar_ucl', num: num || 1, isGeneric: false, raw: clean };
  }
  if (/\bm\+\s*laliga\b|\bmovistar\s*la\s*liga\b/.test(clean)) {
    return { family: 'movistar_laliga', num: num || 1, isGeneric: false, raw: clean };
  }
  if (/\bdazn\s*laliga\b/.test(clean)) {
    return { family: 'dazn_laliga', num: num || 1, isGeneric: false, raw: clean };
  }
  if (/\bdazn\b/.test(clean)) {
    return { family: 'dazn', num, isGeneric: num === null, raw: clean };
  }
  if (/\bsky\s*sports?\s*(premier|football|main|uno|action|bundesliga|arena|top|mix|f1)\b/.test(clean)) {
    const sub = RegExp.$1;
    return { family: `sky_${sub}`, num, isGeneric: false, raw: clean };
  }
  if (/\bsky\s*sports?\b/.test(clean)) {
    return { family: 'sky_sport', num, isGeneric: num === null, raw: clean };
  }
  if (/\btnt\s*sports?\b/.test(clean)) {
    return { family: 'tnt_sports', num, isGeneric: num === null, raw: clean };
  }
  if (/\brmc\s*sport\b/.test(clean)) {
    return { family: 'rmc_sport', num, isGeneric: num === null, raw: clean };
  }
  if (/\beurosport\b/.test(clean)) {
    return { family: 'eurosport', num: num || 1, isGeneric: false, raw: clean };
  }
  if (/\blequipe\b|\bl equipe\b/.test(clean)) {
    return { family: 'lequipe', num: null, isGeneric: false, raw: clean };
  }
  if (/\btf1\b/.test(clean)) return { family: 'tf1', num: null, isGeneric: false, raw: clean };
  if (/\bm6\b/.test(clean)) return { family: 'm6', num: null, isGeneric: false, raw: clean };
  if (/\bfrance\s*2\b/.test(clean)) return { family: 'france2', num: null, isGeneric: false, raw: clean };
  if (/\bfrance\s*3\b/.test(clean)) return { family: 'france3', num: null, isGeneric: false, raw: clean };
  if (/\bfrance\s*4\b/.test(clean)) return { family: 'france4', num: null, isGeneric: false, raw: clean };
  if (/\bparamount\b/.test(clean)) return { family: 'paramount', num: null, isGeneric: true, raw: clean };
  if (/\bespn\b/.test(clean)) return { family: 'espn', num, isGeneric: true, raw: clean };
  if (/\bblue\s*sport\b/.test(clean)) return { family: 'blue_sport', num, isGeneric: num === null, raw: clean };
  if (/\barena\s*sport\b/.test(clean)) return { family: 'arena_sport', num, isGeneric: num === null, raw: clean };
  if (/\btabii\b/.test(clean)) return { family: 'tabii', num, isGeneric: num === null, raw: clean };
  if (/\bsport\s*tv\b/.test(clean)) return { family: 'sport_tv', num, isGeneric: num === null, raw: clean };

  return { family: 'other', num, isGeneric: true, raw: clean };
}

function scoreBroadcasterAgainstChannel(broadcasterName, channelName) {
  const b = parseBroadcasterSignature(broadcasterName);
  const c = parseBroadcasterSignature(channelName);

  if (b.family === 'other' || c.family === 'other') {
    if (b.raw.length >= 6 && c.raw.length >= 6) {
      const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const reB = new RegExp(`(?:^|\\s)${esc(b.raw)}(?:$|\\s)`);
      const reC = new RegExp(`(?:^|\\s)${esc(c.raw)}(?:$|\\s)`);
      if (reC.test(c.raw) && (reB.test(c.raw) || reC.test(b.raw))) {
        return { score: 0.78, matchType: 'exact_word_name' };
      }
    }
    return { score: 0, matchType: 'none' };
  }

  // Exact same broadcaster family
  if (b.family === c.family) {
    if (b.family === 'canal_group' && c.family === 'canal_group') {
      // Ne matcher Canal+ générique qu'avec la chaîne Canal+ principale (FR/Live), jamais des déclinaisons thématiques
      return /\bcanal\s*\+\s*(fr|uhd|4k|8k|hd|fhd)?\s*$/.test(c.raw)
        ? { score: 0.78, matchType: 'canal_main_channel' }
        : { score: 0, matchType: 'canal_group_ambiguous' };
    }
    if (b.num !== null && c.num !== null) {
      return b.num === c.num
        ? { score: 1.0, matchType: 'exact_subchannel' }
        : { score: 0, matchType: 'number_mismatch' };
    }
    if (b.num !== null && c.num === null) {
      return { score: 0.45, matchType: 'family_missing_number' };
    }
    if (b.num === null && c.num !== null) {
      return b.isGeneric
        ? { score: 0.68, matchType: 'generic_group_to_numbered' }
        : { score: 0.78, matchType: 'family_match' };
    }
    return { score: 0.96, matchType: 'exact_family' };
  }

  // Generic "Canal+" annoncé -> regroupe Canal+ Foot, Canal+ Sport, Canal+ 360, Canal+ Premier League (probable car groupe non précisé)
  if (b.family === 'canal_group') {
    if (c.family === 'canal_foot' || c.family === 'canal_360' || c.family === 'canal_sport' || c.family === 'canal_premier_league') {
      return { score: 0.7, matchType: 'canal_group_sport_hint' };
    }
    return { score: 0, matchType: 'none' };
  }

  // Canal+ Sport (generic) -> Canal+ Sport 360 / Canal+ Foot
  if (b.family === 'canal_sport' && b.num === null && c.family === 'canal_360') {
    return { score: 0.75, matchType: 'canal_sport_360_alias' };
  }

  // SuperSport generic -> SuperSport variants Africa
  if (b.family === 'supersport_africa' && b.isGeneric && c.family === 'supersport_pl') {
    return { score: 0.68, matchType: 'supersport_family' };
  }

  return { score: 0, matchType: 'none' };
}

function loadBaseCatalog() {
  if (baseCatalogCache) return baseCatalogCache;
  try {
    const channelsJsPath = path.join(__dirname, '..', 'channels.js');
    if (fs.existsSync(channelsJsPath)) {
      const txt = fs.readFileSync(channelsJsPath, 'utf8');
      const start = txt.indexOf('[');
      const end = txt.lastIndexOf('];');
      if (start !== -1 && end !== -1) {
        const parsed = JSON.parse(txt.slice(start, end + 1));
        if (Array.isArray(parsed)) {
          baseCatalogCache = parsed;
          return baseCatalogCache;
        }
      }
    }
  } catch {}
  baseCatalogCache = [];
  return baseCatalogCache;
}

/**
 * Construit le catalogue actif réel : (M3U Cloud + Base) minus (disabled_channels + deleted_channels),
 * en regroupant proprement les flux alternatifs d'une même chaîne sans mélanger des chaînes distinctes.
 */
function buildActiveChannelGroups(baseChannels, m3uChannels = [], disabledDocs = [], deletedDocs = []) {
  const blockedIds = new Set();
  const blockedNames = new Set();
  const blockedUrls = new Set();

  for (const d of [...disabledDocs, ...deletedDocs]) {
    if (!d) continue;
    if (d.channelId !== undefined && d.channelId !== null) blockedIds.add(String(d.channelId));
    if (d.id !== undefined && d.id !== null) blockedIds.add(String(d.id));
    if (d.name) blockedNames.add(String(d.name).toLowerCase().trim());
    if (d.url) blockedUrls.add(String(d.url).trim());
  }

  const allRaw = [...(m3uChannels || []), ...(baseChannels || [])];
  const groupsMap = new Map();

  for (const ch of allRaw) {
    if (!ch || !ch.name || !ch.url) continue;
    const rawTrimmed = String(ch.name).trim();
    if (/^[#=\-*•_|]{2,}/.test(rawTrimmed) || /#{3,}/.test(rawTrimmed)) continue;
    const idStr = String(ch.id || '');
    const nameLow = String(ch.name).toLowerCase().trim();
    const urlStr = String(ch.url).trim();
    if (blockedIds.has(idStr) || blockedNames.has(nameLow) || blockedUrls.has(urlStr)) {
      continue;
    }

    // Clé canonique stricte (inclut le numéro + région canonique pour grouper les vrais doublons FHD/HD et séparer PL/CZ/AR/FR)
    const sig = parseBroadcasterSignature(ch.name);
    const groupKey =
      sig.family === 'other'
        ? `raw:${sig.raw}`
        : `${sig.family}:${sig.num !== null ? sig.num : 'n'}:${sig.region || 'g'}`;

    if (!groupsMap.has(groupKey)) {
      groupsMap.set(groupKey, {
        id: ch.id,
        name: ch.name,
        logo: ch.logo || '',
        badge: ch.badge || 'HD',
        category: ch.category || 'tous',
        group: ch.group || '',
        url: urlStr,
        backupUrls: [],
        playlistName: ch.playlistName || (ch.isM3u ? 'M3U Cloud' : 'Catalogue BOKK'),
      });
    } else {
      const existing = groupsMap.get(groupKey);
      if (urlStr !== existing.url && !existing.backupUrls.includes(urlStr)) {
        existing.backupUrls.push(urlStr);
      }
      if (!existing.logo && ch.logo) existing.logo = ch.logo;
    }
  }

  return Array.from(groupsMap.values());
}

/**
 * Associe les diffuseurs annoncés d'un match à de VRAIES chaînes présentes dans le catalogue actif.
 * Aucun fallback aléatoire sur des chaînes sport génériques.
 */
function resolveMatchedChannelsForMatch(broadcasterEntries, activeChannelGroups, manualOverride = null) {
  // 1. Priorité absolue à la correction manuelle de l'administrateur (si les chaînes existent toujours & ne sont pas masquées)
  if (manualOverride && Array.isArray(manualOverride.channelIds) && manualOverride.channelIds.length > 0) {
    const byId = new Map(activeChannelGroups.map((c) => [String(c.id), c]));
    const manualMatched = [];
    for (const cid of manualOverride.channelIds) {
      const ch = byId.get(String(cid));
      if (!ch) continue;
      manualMatched.push({
        id: ch.id,
        name: ch.name,
        logo: ch.logo || '',
        badge: ch.badge || 'HD',
        group: ch.group || '',
        url: ch.url,
        backupUrls: ch.backupUrls || [],
        streamCount: 1 + (ch.backupUrls ? ch.backupUrls.length : 0),
        announcedBroadcaster: 'Validation Administrateur',
        inPlaylist: true,
        streamStatus: 'available',
        confidence: 'confirmed',
        confidenceLabel: 'Confirmé (Admin)',
        confidenceReason: manualOverride.note || 'Association vérifiée et figée par l’administrateur.',
        sources: ['admin_override'],
      });
    }
    if (manualMatched.length > 0) {
      return {
        matchedChannels: manualMatched,
        overallConfidence: 'confirmed',
        isManualOverride: true,
      };
    }
  }

  if (!Array.isArray(broadcasterEntries) || broadcasterEntries.length === 0) {
    return {
      matchedChannels: [],
      overallConfidence: 'unverified',
      isManualOverride: false,
    };
  }

  const matchedMap = new Map();

  for (const bEntry of broadcasterEntries) {
    const bName = bEntry.channelName;
    const sourceCount = Array.isArray(bEntry.sources) ? bEntry.sources.length : 1;

    for (const ch of activeChannelGroups) {
      const evalRes = scoreBroadcasterAgainstChannel(bName, ch.name);
      if (evalRes.score < 0.65) continue;

      let confidence = 'probable';
      let confidenceLabel = 'Probable';
      let confidenceReason = `Correspondance avec « ${bName} » (${bEntry.sources.join(', ')})`;

      if (evalRes.score >= 0.9 && (sourceCount >= 2 || bEntry.isExplicitFeed)) {
        confidence = 'confirmed';
        confidenceLabel = 'Confirmé';
        confidenceReason =
          sourceCount >= 2
            ? `Confirmé par ${sourceCount} sources (${bEntry.sources.join(' + ')})`
            : `Programmé sur « ${bName} » (${bEntry.sources[0]})`;
      } else if (evalRes.score < 0.72) {
        confidence = 'probable';
        confidenceLabel = 'Probable';
        confidenceReason = `Groupe « ${bName} » annoncé — sous-chaîne exacte à confirmer`;
      }

      const rankScore = evalRes.score * 10 + (confidence === 'confirmed' ? 5 : 2) + sourceCount;
      const key = String(ch.id);
      const prev = matchedMap.get(key);
      if (!prev || rankScore > prev._rank) {
        matchedMap.set(key, {
          id: ch.id,
          name: ch.name,
          logo: ch.logo || '',
          badge: ch.badge || 'HD',
          group: ch.group || '',
          url: ch.url,
          backupUrls: ch.backupUrls || [],
          streamCount: 1 + (ch.backupUrls ? ch.backupUrls.length : 0),
          announcedBroadcaster: bName,
          territory: bEntry.territory || 'INTL',
          inPlaylist: true,
          streamStatus: 'available',
          confidence,
          confidenceLabel,
          confidenceReason,
          sources: [...(bEntry.sources || [])],
          _rank: rankScore,
        });
      }
    }
  }

  const matchedChannels = Array.from(matchedMap.values())
    .sort((a, b) => b._rank - a._rank)
    .slice(0, 8)
    .map(({ _rank, ...rest }) => rest);

  let overallConfidence = 'unverified';
  if (matchedChannels.some((c) => c.confidence === 'confirmed')) overallConfidence = 'confirmed';
  else if (matchedChannels.length > 0) overallConfidence = 'probable';
  else if (broadcasterEntries.length > 0) overallConfidence = 'probable';

  return {
    matchedChannels,
    overallConfidence,
    isManualOverride: false,
  };
}

// ── SCRAPERS & COLLECTEURS MULTI-SOURCES ──────────────────────────────────

async function fetchEspnEvents() {
  const providerLog = { source: 'ESPN Scoreboard API', status: 'ok', count: 0, errors: [] };
  const eventsOut = [];
  const nowTs = Date.now();

  await Promise.allSettled(
    ESPN_LEAGUES.map(async (league) => {
      try {
        const res = await fetchWithTimeout(
          `https://site.api.espn.com/apis/site/v2/sports/soccer/${league.slug}/scoreboard`,
          {},
          5500
        );
        if (!res.ok) return;
        const data = await res.json();
        const events = data.events || [];
        for (const ev of events) {
          const comp = ev.competitions?.[0];
          if (!comp || !comp.competitors || comp.competitors.length < 2) continue;
          const home = comp.competitors.find((c) => c.homeAway === 'home') || comp.competitors[0];
          const away = comp.competitors.find((c) => c.homeAway === 'away') || comp.competitors[1];
          const evDate = new Date(ev.date);
          const evTs = evDate.getTime();
          const state = comp.status?.type?.state || 'pre';
          const isLive = state === 'in';
          const isFinished = state === 'post';

          if (isFinished || (evTs < nowTs - 7200000 && !isLive)) continue;

          const espnBroadcasters = [];
          const gbList = [...(comp.geoBroadcasts || []), ...(comp.broadcasts || [])];
          for (const gb of gbList) {
            const mediaName = gb?.media?.shortName || (Array.isArray(gb?.names) ? gb.names[0] : gb?.name);
            if (mediaName) {
              espnBroadcasters.push({
                channelName: String(mediaName).trim(),
                territory: (gb?.region || 'US').toUpperCase(),
                source: 'ESPN',
                isExplicitFeed: true,
              });
            }
          }

          let scoreText = 'VS';
          if (home.score !== undefined && away.score !== undefined && (isLive || isFinished)) {
            scoreText = `${home.score} - ${away.score}`;
          }

          eventsOut.push({
            id: `espn-${ev.id}`,
            title: `${home.team?.displayName || 'Équipe A'} vs ${away.team?.displayName || 'Équipe B'}`,
            competition: league.name,
            competitionBadge: league.badge,
            category: 'football',
            teamA: {
              name: home.team?.shortDisplayName || home.team?.displayName || 'Dom.',
              fullName: home.team?.displayName || '',
              logo: home.team?.logo || DEFAULT_TV_LOGO,
            },
            teamB: {
              name: away.team?.shortDisplayName || away.team?.displayName || 'Ext.',
              fullName: away.team?.displayName || '',
              logo: away.team?.logo || DEFAULT_TV_LOGO,
            },
            poster: LEAGUE_POSTERS[league.name] || DEFAULT_POSTER,
            score: scoreText,
            isLive,
            liveMinute: isLive ? comp.status?.type?.detail || 'LIVE' : null,
            stage: comp.notes?.[0]?.headline || league.name,
            rawDate: evTs,
            broadcastersRaw: espnBroadcasters,
          });
        }
      } catch (e) {
        providerLog.errors.push(`${league.slug}: ${e.message}`);
      }
    })
  );

  providerLog.count = eventsOut.length;
  if (eventsOut.length === 0 && providerLog.errors.length > 0) providerLog.status = 'degraded';
  return { events: eventsOut, log: providerLog };
}

async function fetchLiveScoreSchedule() {
  const log = { source: 'LiveScore API (Temps Réel)', status: 'ok', count: 0, liveCount: 0, territory: 'INTL' };
  const eventsOut = [];
  const rowsOut = [];
  try {
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const res = await fetchWithTimeout(
      `https://prod-cdn-public-api.livescore.com/v1/api/app/date/soccer/${today}/1`,
      {},
      6500
    );
    if (!res.ok) {
      log.status = `http_${res.status}`;
      return { events: eventsOut, rows: rowsOut, log };
    }
    const data = await res.json();
    const nowTs = Date.now();

    for (const st of data.Stages || []) {
      const compName = st.Snm || st.Cnm || 'Football';
      const compCountry = st.Cnm || '';
      const compLabel = compCountry && !compName.toLowerCase().includes(compCountry.toLowerCase())
        ? `${compName} (${compCountry})`
        : compName;

      for (const ev of st.Events || []) {
        const eps = String(ev.Eps || '').trim();
        if (eps === 'FT' || eps === 'AET' || eps === 'AP' || eps === 'Canc.' || eps === 'Postp.' || eps === 'Awrd' || eps === 'WO') {
          continue;
        }
        const t1Obj = ev.T1?.[0];
        const t2Obj = ev.T2?.[0];
        if (!t1Obj?.Nm || !t2Obj?.Nm) continue;

        const isLive = Boolean(eps && eps !== 'NS' && eps !== 'TBA');
        const esdStr = String(ev.Esd || '');
        let evTs = nowTs;
        if (/^\d{14}$/.test(esdStr)) {
          const iso = `${esdStr.slice(0, 4)}-${esdStr.slice(4, 6)}-${esdStr.slice(6, 8)}T${esdStr.slice(8, 10)}:${esdStr.slice(10, 12)}:${esdStr.slice(12, 14)}Z`;
          const parsed = Date.parse(iso);
          if (!isNaN(parsed)) evTs = parsed;
        }
        if (!isLive && evTs < nowTs - 1800000) {
          continue;
        }

        // Extraire les chaînes TV réelles publiées dans ev.Media (ex: FOX, DAZN, beIN, etc.)
        const lsBroadcasters = [];
        if (ev.Media && typeof ev.Media === 'object') {
          for (const entries of Object.values(ev.Media)) {
            if (!Array.isArray(entries)) continue;
            for (const m of entries) {
              if (m?.eventId && m.type !== 'BETTING') {
                const region = Array.isArray(m.allowedCountries) && m.allowedCountries.length > 0
                  ? m.allowedCountries[0]
                  : 'INTL';
                lsBroadcasters.push({
                  channelName: String(m.eventId).trim(),
                  territory: String(region).toUpperCase(),
                  source: 'LiveScore',
                  isExplicitFeed: true,
                });
              }
            }
          }
        }

        if (lsBroadcasters.length > 0) {
          rowsOut.push({
            teamA: t1Obj.Nm,
            teamB: t2Obj.Nm,
            rawDate: evTs,
            channels: lsBroadcasters,
          });
        }

        // Prioriser les matchs EN DIRECT + grands championnats / matchs avec diffuseurs TV annoncés
        const compCheck = `${compName} ${compCountry}`.toLowerCase();
        const isMajorComp =
          (/\b(champions league|europa league|conference league|caf|afcon)\b/i.test(compCheck) ||
            (/\bpremier league\b/i.test(compName) && /england/i.test(compCountry)) ||
            (/\blaliga\b/i.test(compName) && /spain/i.test(compCountry)) ||
            (/\bligue 1\b/i.test(compName) && /france/i.test(compCountry)) ||
            (/\bserie a\b/i.test(compName) && /italy/i.test(compCountry)) ||
            (/\bbundesliga\b/i.test(compName) && /germany/i.test(compCountry)) ||
            /\b(botola pro|saudi pro)\b/i.test(compCheck));
        if (!isLive && !isMajorComp && lsBroadcasters.length === 0) continue;

        const logo1 = t1Obj.Img
          ? `https://lsm-static-prod.livescore.com/medium/${t1Obj.Img}`
          : DEFAULT_TV_LOGO;
        const logo2 = t2Obj.Img
          ? `https://lsm-static-prod.livescore.com/medium/${t2Obj.Img}`
          : DEFAULT_TV_LOGO;

        const scoreText = isLive && ev.Tr1 !== undefined && ev.Tr2 !== undefined
          ? `${ev.Tr1} - ${ev.Tr2}`
          : 'VS';

        if (isLive) log.liveCount++;

        eventsOut.push({
          id: `ls-${ev.Eid}`,
          title: `${t1Obj.Nm} vs ${t2Obj.Nm}`,
          competition: compLabel,
          competitionBadge: String(compName).toUpperCase().slice(0, 18),
          category: 'football',
          teamA: { name: t1Obj.Nm, fullName: t1Obj.Nm, logo: logo1 },
          teamB: { name: t2Obj.Nm, fullName: t2Obj.Nm, logo: logo2 },
          poster: LEAGUE_POSTERS[compName] || DEFAULT_POSTER,
          score: scoreText,
          isLive,
          liveMinute: isLive ? eps : null,
          stage: compLabel,
          rawDate: evTs,
          broadcastersRaw: lsBroadcasters,
          sourceTag: 'LiveScore',
        });
      }
    }
    log.count = eventsOut.length;
  } catch (e) {
    log.status = `error:${e.message}`;
  }
  return { events: eventsOut, rows: rowsOut, log };
}

async function fetchFootaoSchedule() {
  const log = { source: 'Footao.tv', status: 'ok', count: 0, territory: 'FR' };
  const rows = [];
  try {
    const res = await fetchWithTimeout('https://www.footao.tv/', {}, 6000);
    if (!res.ok) {
      log.status = `http_${res.status}`;
      return { rows, log };
    }
    const html = await res.text();
    const parts = html.split('itemtype="https://schema.org/SportsEvent"').slice(1);
    for (const chunk of parts) {
      const end = chunk.indexOf('</div>');
      if (end === -1) continue;
      const block = chunk.slice(0, end);
      const dtStr = (block.match(/content="([^"]+)"/) || [])[1];
      const nameStr = decodeHtmlEntities((block.match(/<span itemprop="name">([^<]+)<\/span>/) || [])[1] || '');
      const compStr = decodeHtmlEntities((block.match(/class="ap"><a[^>]*>([^<]+)<\/a>/) || [])[1] || '');
      const chs = [...block.matchAll(/alt="match ([^"]+?) foot programme soir"/gi)].map((m) =>
        decodeHtmlEntities(m[1]).trim()
      );
      if (!nameStr || !chs.length) continue;

      const splitTeams = nameStr.split(/\s*[·•-]\s*/);
      if (splitTeams.length < 2) continue;

      // Heure locale Paris sur Footao (convertie proprement en timestamp UTC approximatif +/-1h)
      let ts = null;
      if (dtStr) {
        const parsed = Date.parse(`${dtStr}:00+01:00`);
        if (!isNaN(parsed)) ts = parsed;
      }

      rows.push({
        teamA: splitTeams[0].trim(),
        teamB: splitTeams.slice(1).join(' ').trim(),
        competition: compStr,
        rawDate: ts,
        channels: chs.map((c) => ({
          channelName: c,
          territory: 'FR',
          source: 'Footao.tv',
          isExplicitFeed: !/^(canal\+|dazn)$/i.test(c),
        })),
      });
    }
    log.count = rows.length;
  } catch (e) {
    log.status = `error:${e.message}`;
  }
  return { rows, log };
}

async function fetchFootMercatoSchedule() {
  const log = { source: 'FootMercato Programme TV', status: 'ok', count: 0, territory: 'FR' };
  const rows = [];
  try {
    const res = await fetchWithTimeout('https://www.footmercato.net/programme-tv', {}, 6000);
    if (!res.ok) {
      log.status = `http_${res.status}`;
      return { rows, log };
    }
    const html = await res.text();
    const parts = html.split('<div class="matchFull"').slice(1);
    for (const chunk of parts) {
      const end = chunk.indexOf('</div> </div>');
      const block = chunk.slice(0, end !== -1 ? end : 2600);
      const teamMatches = [...block.matchAll(/<span class="matchTeam__name">([^<]+)<\/span>/gi)].map((m) =>
        decodeHtmlEntities(m[1]).trim()
      );
      if (teamMatches.length < 2) continue;
      const dtStr = (block.match(/<time datetime="([^"]+)"/) || [])[1];
      const ts = dtStr ? Date.parse(dtStr) : null;
      const bMatches = [...block.matchAll(/alt="Logo ([^"]+)"/gi)]
        .map((m) => decodeHtmlEntities(m[1]).trim())
        .filter((alt) => !/^(?:Logo )?$/i.test(alt));
      // Sur FootMercato, les deux premiers alt="Logo ..." dans matchTeam sont les clubs, ceux dans matchFull__broadcasts sont les diffuseurs
      const broadcastPart = block.split('matchFull__broadcasts')[1] || '';
      const chs = [...broadcastPart.matchAll(/alt="(?:Logo )?([^"]+)"/gi)].map((m) =>
        decodeHtmlEntities(m[1]).trim()
      );
      const list = chs.length > 0 ? chs : bMatches.slice(2);
      if (!list.length) continue;

      rows.push({
        teamA: teamMatches[0],
        teamB: teamMatches[1],
        rawDate: ts && !isNaN(ts) ? ts : null,
        channels: list.map((c) => ({
          channelName: c,
          territory: 'FR',
          source: 'FootMercato',
          isExplicitFeed: !/^(canal\s*\+|dazn)$/i.test(c),
        })),
      });
    }
    log.count = rows.length;
  } catch (e) {
    log.status = `error:${e.message}`;
  }
  return { rows, log };
}

async function fetchLiveOnSatSchedule() {
  const log = { source: 'LiveOnSat (Intl/Africa)', status: 'ok', count: 0, territory: 'INTL' };
  const rows = [];
  try {
    const res = await fetchWithTimeout('https://liveonsat.com/2day.php', {}, 6500);
    if (!res.ok) {
      log.status = `http_${res.status}`;
      return { rows, log };
    }
    const html = await res.text();
    const parts = html.split('around fixture text 3-->').slice(1);
    for (const chunk of parts) {
      const nextStop = chunk.indexOf('<!-- around fixture text 3-->');
      const block = nextStop !== -1 ? chunk.slice(0, nextStop) : chunk.slice(0, 18000);
      const teamsRaw = (block.match(/Tahoma[^>]*>([^<]+)<\/div>/i) || [])[1];
      if (!teamsRaw) continue;
      const decodedTeams = decodeHtmlEntities(teamsRaw).trim();
      const teamParts = decodedTeams.split(/\s+vs?\s+/i);
      if (teamParts.length < 2) continue;

      const tsSecMatch = block.match(/data-timestamp="(\d{9,12})"/);
      const ts = tsSecMatch ? parseInt(tsSecMatch[1], 10) * 1000 : null;

      const chs = [...block.matchAll(/<td\s+class=chan_col[^>]*>[\s\S]*?<a[^>]*>([^<]+)<\/a>/gi)]
        .map((m) => decodeHtmlEntities(m[1]).trim())
        .filter((n) => n && n.length >= 2);
      if (!chs.length) continue;

      rows.push({
        teamA: teamParts[0].trim(),
        teamB: teamParts.slice(1).join(' ').trim(),
        rawDate: ts,
        channels: chs.slice(0, 20).map((c) => ({
          channelName: c,
          territory: /supersport|canal\+|new world|rts|afri/i.test(c) ? 'AFRICA / INTL' : 'INTL',
          source: 'LiveOnSat',
          isExplicitFeed: true,
        })),
      });
    }
    log.count = rows.length;
  } catch (e) {
    log.status = `error:${e.message}`;
  }
  return { rows, log };
}

function mergeBroadcasterEntries(existingList, incomingList) {
  const map = new Map();
  for (const item of [...existingList, ...incomingList]) {
    if (!item || !item.channelName) continue;
    const key = stripDiacritics(item.channelName).toLowerCase().trim();
    const itemSources = Array.isArray(item.sources)
      ? item.sources
      : item.source
      ? [item.source]
      : [];
    if (!map.has(key)) {
      map.set(key, {
        channelName: item.channelName,
        territory: item.territory || 'INTL',
        sources: Array.from(new Set(itemSources)),
        isExplicitFeed: Boolean(item.isExplicitFeed),
      });
    } else {
      const cur = map.get(key);
      for (const s of itemSources) {
        if (s && !cur.sources.includes(s)) cur.sources.push(s);
      }
      if (item.isExplicitFeed) cur.isExplicitFeed = true;
    }
  }
  return Array.from(map.values());
}

/**
 * Fusionne matchs ESPN + programmes Footao / FootMercato / LiveOnSat + Overrides Admin
 * puis compare aux chaînes réellement actives du catalogue BOKK TV.
 */
async function buildIntelligentMatchesSnapshot({
  m3uChannels = [],
  disabledDocs = [],
  deletedDocs = [],
  overridesMap = new Map(),
  baseChannelsOverride = null,
} = {}) {
  const checkedAt = new Date().toISOString();
  const baseCatalog = Array.isArray(baseChannelsOverride) ? baseChannelsOverride : loadBaseCatalog();
  const activeChannelGroups = buildActiveChannelGroups(baseCatalog, m3uChannels, disabledDocs, deletedDocs);

  const [espnRes, lsRes, footaoRes, fmRes, losRes] = await Promise.all([
    fetchEspnEvents(),
    fetchLiveScoreSchedule(),
    fetchFootaoSchedule(),
    fetchFootMercatoSchedule(),
    fetchLiveOnSatSchedule(),
  ]);

  const scheduleRows = [...lsRes.rows, ...footaoRes.rows, ...fmRes.rows, ...losRes.rows];
  // Fusionner ESPN + LiveScore sans doublonner une même rencontre (ex: LiveScore en direct complète ESPN)
  const mergedBaseEvents = [...espnRes.events];
  for (const lsEv of lsRes.events) {
    const dup = mergedBaseEvents.find((e) =>
      matchFixturesPair(
        e.teamA.fullName || e.teamA.name,
        e.teamB.fullName || e.teamB.name,
        e.rawDate,
        lsEv.teamA.name,
        lsEv.teamB.name,
        lsEv.rawDate
      )
    );
    if (dup) {
      if (lsEv.isLive && !dup.isLive) {
        dup.isLive = true;
        dup.score = lsEv.score;
        dup.liveMinute = lsEv.liveMinute;
      }
      dup.broadcastersRaw = mergeBroadcasterEntries(dup.broadcastersRaw || [], lsEv.broadcastersRaw || []);
    } else {
      mergedBaseEvents.push(lsEv);
    }
  }
  const now = new Date();
  const tomorrow = new Date(Date.now() + 24 * 3600 * 1000);

  const enriched = mergedBaseEvents.map((ev) => {
    const teamAFull = ev.teamA.fullName || ev.teamA.name;
    const teamBFull = ev.teamB.fullName || ev.teamB.name;
    let combinedBroadcasters = mergeBroadcasterEntries([], ev.broadcastersRaw || []);

    for (const row of scheduleRows) {
      if (matchFixturesPair(teamAFull, teamBFull, ev.rawDate, row.teamA, row.teamB, row.rawDate)) {
        combinedBroadcasters = mergeBroadcasterEntries(combinedBroadcasters, row.channels);
      }
    }

    const override = overridesMap.get(ev.id) || null;
    const resolved = resolveMatchedChannelsForMatch(combinedBroadcasters, activeChannelGroups, override);

    const evDate = new Date(ev.rawDate);
    const isToday =
      evDate.getDate() === now.getDate() &&
      evDate.getMonth() === now.getMonth() &&
      evDate.getFullYear() === now.getFullYear();
    const isTomorrow =
      evDate.getDate() === tomorrow.getDate() &&
      evDate.getMonth() === tomorrow.getMonth() &&
      evDate.getFullYear() === tomorrow.getFullYear();

    let dateStr = evDate.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
    if (isToday) dateStr = "Aujourd'hui";
    else if (isTomorrow) dateStr = 'Demain';

    const timeStr = evDate.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    const allSources = Array.from(
      new Set([ev.sourceTag || 'ESPN', ...combinedBroadcasters.flatMap((b) => b.sources || [])])
    );

    return {
      id: ev.id,
      title: ev.title,
      competition: ev.competition,
      competitionBadge: ev.competitionBadge,
      category: ev.category,
      teamA: { name: ev.teamA.name, logo: ev.teamA.logo },
      teamB: { name: ev.teamB.name, logo: ev.teamB.logo },
      poster: ev.poster,
      score: ev.score,
      date: dateStr,
      time: timeStr,
      isLive: ev.isLive,
      isFinished: false,
      liveMinute: ev.liveMinute,
      stage: ev.stage,
      description: `${ev.teamA.name} contre ${ev.teamB.name} (${ev.competition})`,
      rawDate: ev.rawDate,
      broadcasters: combinedBroadcasters,
      channels: resolved.matchedChannels,
      matchedChannels: resolved.matchedChannels,
      confidence: resolved.overallConfidence,
      isManualOverride: resolved.isManualOverride,
      hasPlaylistMatch: resolved.matchedChannels.length > 0,
      matchStatusReason:
        resolved.matchedChannels.length > 0
          ? 'matched'
          : combinedBroadcasters.length > 0
          ? 'broadcaster_not_in_playlist'
          : 'no_broadcaster_data',
      sources: allSources,
      checkedAt,
    };
  });

  enriched.sort((a, b) => {
    if (a.isLive && !b.isLive) return -1;
    if (!a.isLive && b.isLive) return 1;
    const aHas = a.hasPlaylistMatch ? 1 : 0;
    const bHas = b.hasPlaylistMatch ? 1 : 0;
    if (aHas !== bHas) return bHas - aHas;
    return (a.rawDate || 0) - (b.rawDate || 0);
  });

  return {
    matches: enriched.slice(0, 24),
    meta: {
      checkedAt,
      activeChannelCount: activeChannelGroups.length,
      providerLogs: [
        espnRes.log,
        lsRes.log,
        footaoRes.log,
        fmRes.log,
        losRes.log,
        {
          source: 'TheSportsDB eventstv.php',
          status: process.env.THESPORTSDB_API_KEY ? 'configured' : 'skipped_requires_api_key',
        },
      ],
    },
  };
}

module.exports = {
  normalizeTeamName,
  teamMatchSimilarity,
  matchFixturesPair,
  parseBroadcasterSignature,
  scoreBroadcasterAgainstChannel,
  buildActiveChannelGroups,
  resolveMatchedChannelsForMatch,
  buildIntelligentMatchesSnapshot,
  loadBaseCatalog,
};
