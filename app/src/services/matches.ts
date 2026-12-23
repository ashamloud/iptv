// ═══════════════════════════════════════════════════════════════
// BOKK TV — Service des Matchs & Diffuseurs Vérifiés Multi-Sources
// Consomme /api/matches (ESPN + Footao + FootMercato + LiveOnSat + Overrides Admin)
// avec cache mémoire intelligent pour éviter des requêtes répétitives.
// ═══════════════════════════════════════════════════════════════

export type MatchConfidence = 'confirmed' | 'probable' | 'unverified';

export interface BroadcasterAnnouncement {
  channelName: string;
  territory?: string;
  sources: string[];
  isExplicitFeed?: boolean;
}

export interface ServerMatchedChannel {
  id: number | string;
  name: string;
  logo?: string;
  badge?: string;
  group?: string;
  url?: string;
  backupUrls?: string[];
  streamCount?: number;
  announcedBroadcaster?: string;
  territory?: string;
  inPlaylist?: boolean;
  streamStatus?: string;
  confidence?: MatchConfidence;
  confidenceLabel?: string;
  confidenceReason?: string;
  sources?: string[];
}

export interface TeamInfo {
  name: string;
  logo: string;
}

export interface MatchItem {
  id: string;
  title: string;
  competition: string;
  competitionBadge: string;
  teamA: TeamInfo;
  teamB: TeamInfo;
  score: string;
  time: string;
  date: string;
  isLive: boolean;
  liveMinute?: string | null;
  channels?: string | ServerMatchedChannel[];
  matchedChannels?: ServerMatchedChannel[];
  broadcasters?: BroadcasterAnnouncement[];
  confidence?: MatchConfidence;
  isManualOverride?: boolean;
  hasPlaylistMatch?: boolean;
  matchStatusReason?: 'matched' | 'broadcaster_not_in_playlist' | 'no_broadcaster_data';
  sources?: string[];
  checkedAt?: string;
  rawDate?: number;
}

const DEFAULT_TV_LOGO = 'https://cdn-icons-png.flaticon.com/512/53/53283.png';

let clientMatchCache: { items: MatchItem[]; expiresAt: number } = {
  items: [],
  expiresAt: 0,
};

export const MatchesService = {
  async getLiveAndUpcomingMatches(forceRefresh = false): Promise<MatchItem[]> {
    const nowTs = Date.now();
    if (!forceRefresh && clientMatchCache.items.length > 0 && nowTs < clientMatchCache.expiresAt) {
      return clientMatchCache.items;
    }

    // 1. Source principale : Backend BOKK TV (/api/matches) avec vérification multi-sources + cache Firestore
    try {
      const url = `https://bokktv.vercel.app/api/matches${forceRefresh ? '?refresh=1' : ''}`;
      const localRes = await fetch(url, {
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (localRes.ok) {
        const data = await localRes.json();
        const list: MatchItem[] = Array.isArray(data)
          ? data
          : Array.isArray(data?.matches)
          ? data.matches
          : [];
        if (list.length > 0) {
          const hasLive = list.some((m) => m.isLive);
          clientMatchCache = {
            items: list.slice(0, 20),
            expiresAt: nowTs + (hasLive ? 90 * 1000 : 5 * 60 * 1000),
          };
          return clientMatchCache.items;
        }
      }
    } catch {}

    // 2. Repli direct ESPN temps réel (uniquement avec diffuseurs réels présents dans geoBroadcasts — JAMAIS de chaînes par défaut aléatoires)
    try {
      const leagues = [
        { slug: 'uefa.champions', name: 'UEFA Champions League', badge: 'UCL' },
        { slug: 'uefa.europa', name: 'UEFA Europa League', badge: 'EUROPA' },
        { slug: 'fra.1', name: 'Ligue 1', badge: 'L1' },
        { slug: 'eng.1', name: 'Premier League', badge: 'PL' },
        { slug: 'esp.1', name: 'LaLiga', badge: 'LALIGA' },
        { slug: 'ita.1', name: 'Serie A', badge: 'SERIE A' },
        { slug: 'ger.1', name: 'Bundesliga', badge: 'BUNDESLIGA' },
        { slug: 'caf.nations', name: 'CAN / CAF', badge: 'CAN' },
        { slug: 'caf.champions', name: 'CAF Champions League', badge: 'CAF CL' },
      ];

      const matches: MatchItem[] = [];
      const now = new Date();
      const tomorrow = new Date(nowTs + 24 * 3600 * 1000);

      await Promise.allSettled(
        leagues.map(async (league) => {
          try {
            const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${league.slug}/scoreboard`;
            const res = await fetch(url);
            if (!res.ok) return;
            const data = await res.json();
            const events = data.events || [];

            events.forEach((ev: any) => {
              const comp = ev.competitions?.[0];
              if (!comp || !comp.competitors || comp.competitors.length < 2) return;

              const home = comp.competitors.find((c: any) => c.homeAway === 'home') || comp.competitors[0];
              const away = comp.competitors.find((c: any) => c.homeAway === 'away') || comp.competitors[1];

              const evDate = new Date(ev.date);
              const evTs = evDate.getTime();
              const state = comp.status?.type?.state || 'pre';
              const isLive = state === 'in';
              const isFinished = state === 'post';
              if (isFinished || (evTs < nowTs - 7200000 && !isLive)) return;

              const broadcasters: BroadcasterAnnouncement[] = [];
              const gbList = [...(comp.geoBroadcasts || []), ...(comp.broadcasts || [])];
              for (const gb of gbList) {
                const mediaName = gb?.media?.shortName || (Array.isArray(gb?.names) ? gb.names[0] : gb?.name);
                if (mediaName) {
                  broadcasters.push({
                    channelName: String(mediaName).trim(),
                    territory: (gb?.region || 'INTL').toUpperCase(),
                    sources: ['ESPN'],
                    isExplicitFeed: true,
                  });
                }
              }

              let scoreText = 'VS';
              if (home.score !== undefined && away.score !== undefined && (isLive || isFinished)) {
                scoreText = `${home.score} - ${away.score}`;
              }

              const isEvToday =
                evDate.getDate() === now.getDate() &&
                evDate.getMonth() === now.getMonth() &&
                evDate.getFullYear() === now.getFullYear();
              const isEvTomorrow =
                evDate.getDate() === tomorrow.getDate() &&
                evDate.getMonth() === tomorrow.getMonth() &&
                evDate.getFullYear() === tomorrow.getFullYear();

              let dateStr = evDate.toLocaleDateString('fr-FR', {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
              });
              if (isEvToday) dateStr = "Aujourd'hui";
              else if (isEvTomorrow) dateStr = 'Demain';

              const timeStr = evDate.toLocaleTimeString('fr-FR', {
                hour: '2-digit',
                minute: '2-digit',
              });

              matches.push({
                id: `espn-${ev.id}`,
                title: `${home.team?.displayName || 'Équipe 1'} vs ${away.team?.displayName || 'Équipe 2'}`,
                competition: league.name,
                competitionBadge: league.badge,
                teamA: {
                  name: home.team?.shortDisplayName || home.team?.displayName || 'Dom.',
                  logo: home.team?.logo || DEFAULT_TV_LOGO,
                },
                teamB: {
                  name: away.team?.shortDisplayName || away.team?.displayName || 'Ext.',
                  logo: away.team?.logo || DEFAULT_TV_LOGO,
                },
                score: scoreText,
                time: timeStr,
                date: dateStr,
                isLive,
                liveMinute: isLive ? comp.status?.type?.detail || 'LIVE' : null,
                broadcasters,
                confidence: broadcasters.length > 0 ? 'probable' : 'unverified',
                sources: ['ESPN'],
                checkedAt: new Date().toISOString(),
                matchStatusReason: broadcasters.length > 0 ? 'broadcaster_not_in_playlist' : 'no_broadcaster_data',
                rawDate: evTs,
              });
            });
          } catch {}
        })
      );

      matches.sort((a, b) => {
        if (a.isLive && !b.isLive) return -1;
        if (!a.isLive && b.isLive) return 1;
        return (a.rawDate || nowTs) - (b.rawDate || nowTs);
      });

      const finalMatches = matches.slice(0, 18);
      clientMatchCache = {
        items: finalMatches,
        expiresAt: nowTs + 2 * 60 * 1000,
      };
      return finalMatches;
    } catch {
      return [];
    }
  },
};
