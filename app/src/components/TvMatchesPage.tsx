// ═══════════════════════════════════════════════════════════════
// BOKK TV — Page Dédiée Matchs en Direct & À Venir (Version Smart TV)
// Navigation D-Pad fluide, filtres clairs (Tous / En Direct / Aujourd'hui),
// cartes lisibles à 3m et association vérifiée avec la playlist BOKK TV.
// ═══════════════════════════════════════════════════════════════

import React, { memo, useMemo, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  FlatList,
  Pressable,
  useWindowDimensions,
  ActivityIndicator,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { Channel } from '../data/channels';
import { MatchItem } from '../services/matches';
import { NUVIO_TOKENS } from '../constants/nuvioTheme';
import { BokkPressable, BokkScreenHeader, BokkStateCard } from './BokkUi';
import { resolveMatchChannelsAgainstPlaylist } from '../utils/matchChannelMatcher';

type MatchFilterKey = 'all' | 'live' | 'today' | 'upcoming';

interface TvMatchesPageProps {
  matches: MatchItem[];
  visibleChannels: Channel[];
  onSelectMatch: (match: MatchItem) => void;
  onRefreshMatches: () => Promise<void> | void;
  onNavigateTab: (tab: 'home' | 'tv' | 'matches' | 'sport' | 'films' | 'favoris' | 'search' | 'account') => void;
}

export const TvMatchesPage = memo(function TvMatchesPage({
  matches,
  visibleChannels,
  onSelectMatch,
  onRefreshMatches,
  onNavigateTab,
}: TvMatchesPageProps) {
  const { width } = useWindowDimensions();
  const [filter, setFilter] = useState<MatchFilterKey>('all');
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  const numColumns = width >= 1150 ? 3 : width >= 680 ? 2 : 1;

  const liveCount = useMemo(() => matches.filter((m) => m.isLive).length, [matches]);
  const todayCount = useMemo(
    () => matches.filter((m) => m.isLive || m.date === "Aujourd'hui").length,
    [matches]
  );

  const filteredMatches = useMemo(() => {
    if (filter === 'live') return matches.filter((m) => m.isLive);
    if (filter === 'today') return matches.filter((m) => m.isLive || m.date === "Aujourd'hui");
    if (filter === 'upcoming') return matches.filter((m) => !m.isLive);
    return matches;
  }, [matches, filter]);

  const handleRefreshPress = async () => {
    setIsRefreshing(true);
    try {
      await onRefreshMatches();
    } finally {
      setIsRefreshing(false);
    }
  };

  const filters: Array<{ key: MatchFilterKey; label: string; count: number }> = [
    { key: 'all', label: 'Tous les matchs', count: matches.length },
    { key: 'live', label: 'En Direct', count: liveCount },
    { key: 'today', label: "Aujourd'hui", count: todayCount },
    { key: 'upcoming', label: 'À venir', count: Math.max(0, matches.length - liveCount) },
  ];

  const listHeader = (
    <View>
      <BokkScreenHeader
        eyebrow="CENTRE DES MATCHS"
        title="Matchs en Direct & Programme"
        subtitle={`${liveCount} en direct • ${matches.length} rencontre${matches.length > 1 ? 's' : ''} suivie${matches.length > 1 ? 's' : ''}`}
        isTvMode={true}
        rightElement={
          <View style={styles.headerRightRow}>
            <BokkPressable
              onPress={handleRefreshPress}
              disabled={isRefreshing}
              style={[styles.actionBtn, { backgroundColor: NUVIO_TOKENS.surfaceControl }]}
            >
              {isRefreshing ? (
                <ActivityIndicator size="small" color={NUVIO_TOKENS.textPrimary} />
              ) : (
                <Ionicons name="refresh" size={16} color={NUVIO_TOKENS.textPrimary} />
              )}
              <Text style={styles.actionBtnText}>Actualiser</Text>
            </BokkPressable>

            <BokkPressable
              onPress={() => onNavigateTab('sport')}
              style={[styles.actionBtn, { backgroundColor: '#262626' }]}
            >
              <Ionicons name="tv-outline" size={16} color={NUVIO_TOKENS.textPrimary} />
              <Text style={styles.actionBtnText}>Chaînes Sport</Text>
            </BokkPressable>
          </View>
        }
      />

      {/* Filtres rectangulaires YouTube TV */}
      <View style={styles.filtersRow}>
        {filters.map((f) => {
          const isSelected = filter === f.key;
          const isFoc = focusedKey === `filter_${f.key}`;
          return (
            <Pressable
              key={f.key}
              focusable={true}
              onFocus={() => setFocusedKey(`filter_${f.key}`)}
              onBlur={() => setFocusedKey((p) => (p === `filter_${f.key}` ? null : p))}
              onPress={() => setFilter(f.key)}
              style={[
                styles.filterTab,
                isSelected && { backgroundColor: '#F1F1F1' },
                isFoc && { backgroundColor: '#F1F1F1', transform: [{ scale: 1.03 }] },
              ]}
            >
              {f.key === 'live' && f.count > 0 && (
                <View style={styles.filterLiveDot} />
              )}
              <Text
                style={[
                  styles.filterTabText,
                  (isSelected || isFoc) && { color: '#0F0F0F', fontWeight: '700' },
                ]}
              >
                {f.label} ({f.count})
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );

  if (filteredMatches.length === 0) {
    return (
      <View style={styles.container}>
        {listHeader}
        <BokkStateCard
          icon={filter === 'live' ? 'radio-outline' : 'football-outline'}
          title={
            filter === 'live'
              ? 'Aucun match en direct à cette minute'
              : 'Aucun match disponible dans ce filtre'
          }
          description={
            filter === 'live'
              ? 'Aucun match majeur n’est actuellement en cours sur les ligues suivies. Consultez tous les prochains matchs ou actualisez.'
              : 'Actualisez la recherche multi-sources ou parcourez les chaînes sportives.'
          }
          actionLabel={filter !== 'all' ? `Voir tous les matchs (${matches.length})` : 'Actualiser'}
          onActionPress={() => {
            if (filter !== 'all') setFilter('all');
            else handleRefreshPress();
          }}
          secondaryLabel="Ouvrir Chaînes Sport"
          onSecondaryPress={() => onNavigateTab('sport')}
          hasTVPreferredFocus={true}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <FlatList
        key={`tv-matches-${numColumns}`}
        data={filteredMatches}
        numColumns={numColumns}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={listHeader}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        removeClippedSubviews={false}
        renderItem={({ item, index }) => {
          const isFoc = focusedKey === `match_${item.id}`;
          const matched = resolveMatchChannelsAgainstPlaylist(item, visibleChannels);
          const confColor =
            matched.some((m) => m.confidence === 'confirmed')
              ? NUVIO_TOKENS.success
              : matched.length > 0
              ? NUVIO_TOKENS.warning
              : NUVIO_TOKENS.textMuted;

          return (
            <Pressable
              focusable={true}
              hasTVPreferredFocus={index === 0}
              onFocus={() => setFocusedKey(`match_${item.id}`)}
              onBlur={() => setFocusedKey((p) => (p === `match_${item.id}` ? null : p))}
              onPress={() => onSelectMatch(item)}
              style={[
                styles.matchCard,
                item.isLive && styles.matchCardLive,
                isFoc && styles.matchCardFocused,
              ]}
            >
              {/* Haut : Compétition + Live / Heure */}
              <View style={styles.cardTopRow}>
                <View style={[styles.compBadge, isFoc && { backgroundColor: '#E0E0E0' }]}>
                  <Text style={[styles.compText, isFoc && { color: '#0F0F0F' }]} numberOfLines={1}>
                    {item.competitionBadge || item.competition}
                  </Text>
                </View>

                {item.isLive ? (
                  <View style={styles.liveBadge}>
                    <View style={styles.liveDot} />
                    <Text style={styles.liveBadgeText}>{item.liveMinute || 'DIRECT'}</Text>
                  </View>
                ) : (
                  <Text style={[styles.timeText, isFoc && { color: '#333333' }]}>
                    {item.date} • {item.time}
                  </Text>
                )}
              </View>

              {/* Équipes + Score */}
              <View style={styles.teamsRow}>
                <View style={styles.teamCol}>
                  <Image source={{ uri: item.teamA.logo }} style={styles.teamLogo} contentFit="contain" />
                  <Text style={[styles.teamName, isFoc && { color: '#0F0F0F' }]} numberOfLines={2}>
                    {item.teamA.name}
                  </Text>
                </View>

                <View style={styles.scoreCol}>
                  <Text
                    style={[
                      styles.scoreText,
                      item.isLive && { color: isFoc ? '#B80710' : NUVIO_TOKENS.brandRed },
                      isFoc && !item.isLive && { color: '#0F0F0F' },
                    ]}
                  >
                    {item.score || 'VS'}
                  </Text>
                </View>

                <View style={styles.teamCol}>
                  <Image source={{ uri: item.teamB.logo }} style={styles.teamLogo} contentFit="contain" />
                  <Text style={[styles.teamName, isFoc && { color: '#0F0F0F' }]} numberOfLines={2}>
                    {item.teamB.name}
                  </Text>
                </View>
              </View>

              {/* Bas : Diffuseurs trouvés dans la playlist */}
              <View style={[styles.cardFooter, isFoc && { borderTopColor: '#D4D4D4' }]}>
                <Ionicons
                  name={matched.length > 0 ? 'tv' : 'information-circle-outline'}
                  size={13}
                  color={isFoc ? '#0F0F0F' : confColor}
                />
                <Text
                  style={[styles.footerText, isFoc && { color: '#111111' }]}
                  numberOfLines={1}
                >
                  {matched.length > 0
                    ? `${matched.slice(0, 2).map((c) => c.channel.name).join(' • ')}`
                    : item.broadcasters && item.broadcasters.length > 0
                    ? `Annoncé : ${item.broadcasters[0].channelName} (hors playlist)`
                    : 'Diffuseur non encore confirmé'}
                </Text>
                <View style={[styles.watchChip, isFoc && { backgroundColor: '#0F0F0F' }]}>
                  <Text style={[styles.watchChipText, isFoc && { color: '#F1F1F1' }]}>
                    {matched.length > 0 ? `${matched.length} ch.` : 'Détails'}
                  </Text>
                </View>
              </View>
            </Pressable>
          );
        }}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0F0F0F',
  },
  listContent: {
    paddingHorizontal: 14,
    paddingBottom: 60,
  },
  headerRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
  },
  actionBtnText: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  filtersRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 10,
    marginBottom: 14,
  },
  filterTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#222222',
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: 10,
  },
  filterLiveDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: NUVIO_TOKENS.brandRed,
  },
  filterTabText: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  matchCard: {
    flex: 1,
    margin: 7,
    backgroundColor: '#1E1E1E',
    borderRadius: 12,
    padding: 14,
    justifyContent: 'space-between',
    minHeight: 168,
  },
  matchCardLive: {
    backgroundColor: '#241B1B',
  },
  matchCardFocused: {
    backgroundColor: '#F1F1F1',
    transform: [{ scale: 1.02 }],
    zIndex: 15,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 10,
  },
  compBadge: {
    backgroundColor: '#2A2A2A',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    maxWidth: '58%',
  },
  compText: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 10.5,
    fontWeight: '700',
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: NUVIO_TOKENS.brandRed,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  liveDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#FFFFFF',
  },
  liveBadgeText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '800',
  },
  timeText: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 11.5,
    fontWeight: '600',
  },
  teamsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginVertical: 6,
    gap: 8,
  },
  teamCol: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },
  teamLogo: {
    width: 38,
    height: 38,
  },
  teamName: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 12.5,
    fontWeight: '700',
    textAlign: 'center',
  },
  scoreCol: {
    paddingHorizontal: 6,
    alignItems: 'center',
  },
  scoreText: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 17,
    fontWeight: '800',
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
  },
  footerText: {
    flex: 1,
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 11.5,
    fontWeight: '600',
  },
  watchChip: {
    backgroundColor: '#2E2E2E',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  watchChipText: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 10.5,
    fontWeight: '700',
  },
});

