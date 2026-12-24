// ═══════════════════════════════════════════════════════════════
// BOKK TV — Résolveur Dynamique Match ↔ Playlist Réelle (Client)
// Vérifie les diffuseurs annoncés contre le catalogue actif réel
// (M3U Cloud + Base - Chaînes masquées/supprimées), sans aucun aléa.
// ═══════════════════════════════════════════════════════════════

import { Channel } from '../data/channels';
import { BroadcasterAnnouncement, MatchConfidence, MatchItem } from '../services/matches';

export interface ResolvedMatchChannel {
  channel: Channel;
  announcedBroadcaster: string;
  territory: string;
  confidence: MatchConfidence;
  confidenceLabel: string;
  confidenceReason: string;
  sources: string[];
  streamCount: number;
}

interface BroadcasterSig {
  family: string;
  num: number | null;
  isGeneric: boolean;
  region: string;
  raw: string;
}

function stripAccents(str: string): string {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function parseBroadcasterSignatureClient(rawName: string): BroadcasterSig {
  const rawLow = stripAccents(rawName).toLowerCase();
  const region =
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
    if (/\bmax\b/.test(clean) && num !== null) return { family: 'bein_max', num, isGeneric: false, region, raw: clean };
    if (num !== null) return { family: 'bein', num, isGeneric: false, region, raw: clean };
    return { family: 'bein', num: null, isGeneric: true, region, raw: clean };
  }
  if (/\bcanal\s*\+\s*extra\b|\bcanal\s*plus\s*extra\b/.test(clean) || (region === 'pl' && /\bcanal\s*\+?/.test(clean))) {
    return { family: 'canal_pl', num, isGeneric: num === null, region: region || 'pl', raw: clean };
  }
  if (region === 'cz' && /\bcanal\s*\+?/.test(clean)) {
    return { family: 'canal_cz', num, isGeneric: num === null, region: 'cz', raw: clean };
  }
  if (/\bcanal\s*\+\s*(cinema|ciné|kids|docs|moto\s*gp|f1|cocina|casa|series|famille|comédie|action|pop|club)\b/i.test(clean)) {
    return { family: 'canal_thematic_non_football', num, isGeneric: false, region: region || 'fr', raw: clean };
  }
  if (/\bcanal\s*\+\s*foot\b|\bcanal\s*plus\s*foot\b/.test(clean)) {
    return { family: 'canal_foot', num: null, isGeneric: false, region: region || 'fr', raw: clean };
  }
  if (/\bcanal\s*\+\s*premier\s*league\b|\bcanal\s*plus\s*premier\s*league\b/.test(clean)) {
    return { family: 'canal_premier_league', num: null, isGeneric: false, region: region || 'fr', raw: clean };
  }
  if (/\bcanal\s*\+\s*(sport\s*)?360\b|\bcanal\s*plus\s*(sport\s*)?360\b/.test(clean)) {
    return { family: 'canal_360', num: null, isGeneric: false, region: region || 'fr', raw: clean };
  }
  if (/\bcanal\s*\+\s*live\b|\bcanal\s*plus\s*live\b/.test(clean) || (/\bcanal\s*\+/.test(clean) && /\blive\b/.test(rawLow) && num !== null)) {
    return { family: 'canal_live', num, isGeneric: num === null, region: region || 'fr', raw: clean };
  }
  if (/\bcanal\s*\+\s*sport\b|\bcanal\s*plus\s*sport\b/.test(clean)) {
    return { family: 'canal_sport', num, isGeneric: false, region: region || 'fr', raw: clean };
  }
  if (/\bcanal\s*\+|\bcanal\s*plus\b/.test(clean)) {
    return { family: 'canal_group', num, isGeneric: true, region: region || 'fr', raw: clean };
  }
  if (/\bligue\s*1\s*\+?|\bligue1\s*\+?/.test(clean)) {
    return { family: 'ligue1_plus', num, isGeneric: false, region, raw: clean };
  }
  if (/\bsupersport\b/.test(clean)) {
    if (/\balbania\b|\balb\b/.test(clean)) return { family: 'supersport_alb', num, isGeneric: false, region, raw: clean };
    if (/\bpremier\s*league\b|\bpl\b/.test(clean)) return { family: 'supersport_pl', num: null, isGeneric: false, region, raw: clean };
    return { family: 'supersport_africa', num, isGeneric: num === null, region, raw: clean };
  }
  if (/\bnew\s*world\s*sport\b/.test(clean)) return { family: 'new_world_sport', num, isGeneric: num === null, region, raw: clean };
  if (/\brts\b/.test(clean) && !/\btrt\b/.test(clean)) return { family: 'rts', num, isGeneric: num === null, region, raw: clean };
  if (/\bm\+\s*liga\s*(de\s*)?campeones\b|\bmovistar\s*liga\s*(de\s*)?campeones\b|\bl\.?campeones\b/.test(clean)) {
    return { family: 'movistar_ucl', num: num || 1, isGeneric: false, region, raw: clean };
  }
  if (/\bm\+\s*laliga\b|\bmovistar\s*la\s*liga\b/.test(clean)) {
    return { family: 'movistar_laliga', num: num || 1, isGeneric: false, region, raw: clean };
  }
  if (/\bdazn\s*laliga\b/.test(clean)) return { family: 'dazn_laliga', num: num || 1, isGeneric: false, region, raw: clean };
  if (/\bdazn\b/.test(clean)) return { family: 'dazn', num, isGeneric: num === null, region, raw: clean };
  if (/\bsky\s*sports?\s*(premier|football|main|uno|action|bundesliga|arena|top|mix|f1)\b/.test(clean)) {
    return { family: `sky_${RegExp.$1}`, num, isGeneric: false, region, raw: clean };
  }
  if (/\bsky\s*sports?\b/.test(clean)) return { family: 'sky_sport', num, isGeneric: num === null, region, raw: clean };
  if (/\btnt\s*sports?\b/.test(clean)) return { family: 'tnt_sports', num, isGeneric: num === null, region, raw: clean };
  if (/\brmc\s*sport\b/.test(clean)) return { family: 'rmc_sport', num, isGeneric: num === null, region, raw: clean };
  if (/\beurosport\b/.test(clean)) return { family: 'eurosport', num: num || 1, isGeneric: false, region, raw: clean };
  if (/\blequipe\b|\bl equipe\b/.test(clean)) return { family: 'lequipe', num: null, isGeneric: false, region, raw: clean };
  if (/\btf1\b/.test(clean)) return { family: 'tf1', num: null, isGeneric: false, region, raw: clean };
  if (/\bm6\b/.test(clean)) return { family: 'm6', num: null, isGeneric: false, region, raw: clean };
  if (/\bfrance\s*2\b/.test(clean)) return { family: 'france2', num: null, isGeneric: false, region, raw: clean };
  if (/\bparamount\b/.test(clean)) return { family: 'paramount', num: null, isGeneric: true, region, raw: clean };
  if (/\bespn\b/.test(clean)) return { family: 'espn', num, isGeneric: true, region, raw: clean };
  if (/\bblue\s*sport\b/.test(clean)) return { family: 'blue_sport', num, isGeneric: num === null, region, raw: clean };
  if (/\bsport\s*tv\b/.test(clean)) return { family: 'sport_tv', num, isGeneric: num === null, region, raw: clean };

  return { family: 'other', num, isGeneric: true, region, raw: clean };
}

function scoreBroadcasterAgainstChannel(broadcasterName: string, channelName: string): number {
  const b = parseBroadcasterSignatureClient(broadcasterName);
  const c = parseBroadcasterSignatureClient(channelName);

  if (b.family === 'other' || c.family === 'other') {
    if (b.raw.length >= 6 && c.raw.length >= 6) {
      const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const reB = new RegExp(`(?:^|\\s)${esc(b.raw)}(?:$|\\s)`);
      const reC = new RegExp(`(?:^|\\s)${esc(c.raw)}(?:$|\\s)`);
      if (reB.test(c.raw) || reC.test(b.raw)) return 0.78;
    }
    return 0;
  }

  if (b.family === c.family) {
    if (b.family === 'canal_group' && c.family === 'canal_group') {
      return /\bcanal\s*\+\s*(fr|uhd|4k|8k|hd|fhd)?\s*$/.test(c.raw) ? 0.78 : 0;
    }
    if (b.num !== null && c.num !== null) return b.num === c.num ? 1.0 : 0;
    if (b.num !== null && c.num === null) return 0.45;
    if (b.num === null && c.num !== null) return b.isGeneric ? 0.68 : 0.78;
    return 0.96;
  }

  if (b.family === 'canal_group') {
    if (c.family === 'canal_foot' || c.family === 'canal_360' || c.family === 'canal_sport' || c.family === 'canal_premier_league') {
      return 0.7;
    }
    return 0;
  }
  if (b.family === 'canal_sport' && b.num === null && c.family === 'canal_360') return 0.75;
  if (b.family === 'supersport_africa' && b.isGeneric && c.family === 'supersport_pl') return 0.68;

  return 0;
}

/**
 * Résout en temps réel les chaînes réellement disponibles dans `visibleChannels`
 * pour un match donné (respecte masquage/suppression, ajouts M3U et corrections Admin).
 */
export function resolveMatchChannelsAgainstPlaylist(
  match: MatchItem,
  visibleChannels: Channel[]
): ResolvedMatchChannel[] {
  if (!match || !visibleChannels || visibleChannels.length === 0) return [];

  const byId = new Map(visibleChannels.map((c) => [String(c.id), c]));
  const results = new Map<string, ResolvedMatchChannel & { _rank: number }>();

  // 1. Si l'admin a validé manuellement ou si le backend fournit des IDs déjà résolus, vérifier leur présence réelle dans visibleChannels
  if (match.isManualOverride && Array.isArray(match.matchedChannels)) {
    for (const srvCh of match.matchedChannels) {
      const localCh = byId.get(String(srvCh.id));
      if (!localCh) continue; // Masquée ou supprimée -> exclue !
      results.set(String(localCh.id), {
        channel: localCh,
        announcedBroadcaster: srvCh.announcedBroadcaster || 'Validation Administrateur',
        territory: srvCh.territory || 'ADMIN',
        confidence: 'confirmed',
        confidenceLabel: srvCh.confidenceLabel || 'Confirmé (Admin)',
        confidenceReason: srvCh.confidenceReason || 'Chaîne validée par l’administrateur.',
        sources: srvCh.sources || ['admin_override'],
        streamCount: 1 + (localCh.backupChannels?.length || 0),
        _rank: 99,
      });
    }
    if (results.size > 0) {
      return Array.from(results.values()).map(({ _rank, ...rest }) => rest);
    }
  }

  // 2. Comparaison dynamique entre tous les diffuseurs annoncés du match et les chaînes visibles actuelles (inclut nouveaux M3U !)
  const broadcasters: BroadcasterAnnouncement[] = Array.isArray(match.broadcasters)
    ? match.broadcasters
    : [];

  for (const bEntry of broadcasters) {
    if (!bEntry?.channelName) continue;
    const sources = Array.isArray(bEntry.sources) ? bEntry.sources : [];
    const srcCount = sources.length;

    for (const ch of visibleChannels) {
      if (!ch?.name || /#{3,}/.test(ch.name) || /^[#=\-*•_|]{2,}/.test(ch.name.trim())) continue;
      const score = scoreBroadcasterAgainstChannel(bEntry.channelName, ch.name);
      if (score < 0.65) continue;

      let confidence: MatchConfidence = 'probable';
      let confidenceLabel = 'Probable';
      let confidenceReason = `Correspond à « ${bEntry.channelName} » (${sources.join(', ') || 'guide TV'})`;

      if (score >= 0.9 && (srcCount >= 2 || bEntry.isExplicitFeed)) {
        confidence = 'confirmed';
        confidenceLabel = 'Confirmé';
        confidenceReason =
          srcCount >= 2
            ? `Confirmé par ${srcCount} sources (${sources.join(' + ')})`
            : `Programmé sur « ${bEntry.channelName} » (${sources[0] || 'programme TV'})`;
      } else if (score < 0.72) {
        confidence = 'probable';
        confidenceLabel = 'Probable';
        confidenceReason = `Groupe « ${bEntry.channelName} » annoncé — sous-chaîne exacte à vérifier`;
      }

      const rank = score * 10 + (confidence === 'confirmed' ? 5 : 2) + srcCount;
      const key = String(ch.id);
      const prev = results.get(key);
      if (!prev || rank > prev._rank) {
        results.set(key, {
          channel: ch,
          announcedBroadcaster: bEntry.channelName,
          territory: bEntry.territory || 'INTL',
          confidence,
          confidenceLabel,
          confidenceReason,
          sources,
          streamCount: 1 + (ch.backupChannels?.length || 0),
          _rank: rank,
        });
      }
    }
  }

  return Array.from(results.values())
    .sort((a, b) => b._rank - a._rank)
    .slice(0, 8)
    .map(({ _rank, ...rest }) => rest);
}

