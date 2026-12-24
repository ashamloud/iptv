// ═══════════════════════════════════════════════════════════════
// BOKK TV — Widget Header : Chocs Sportifs & Matchs en Direct
// Design Natif Mobile & Android TV (Focusable avec télécommande)
// ═══════════════════════════════════════════════════════════════

import React, { memo, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  Pressable,
  Platform
} from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { MatchItem } from '../services/matches';
import { NUVIO_TOKENS, useNuvioTheme } from '../constants/nuvioTheme';
import { NuvioCardDepth } from './NuvioEffects';

interface MatchHeaderTickerProps {
  matches: MatchItem[];
  onSelectMatch: (match: MatchItem) => void;
}

export const MatchHeaderTicker = memo(function MatchHeaderTicker({
  matches,
  onSelectMatch
}: MatchHeaderTickerProps) {
  const { theme } = useNuvioTheme();
  const [focusedId, setFocusedId] = useState<string | null>(null);

  if (!matches || matches.length === 0) return null;

  const hasLive = matches.some((m) => m.isLive);

  return (
    <View style={[styles.container, { backgroundColor: theme.background, borderBottomColor: NUVIO_TOKENS.borderSubtle }]}>
      <View style={styles.sectionHeader}>
        <View style={styles.headerTitleWrap}>
          <Ionicons name="football" size={14} color={theme.accent} />
          <Text style={styles.sectionTitle}>CHOCS DU JOUR & EN DIRECT</Text>
          {hasLive && (
            <View style={styles.liveIndicator}>
              <View style={styles.liveDot} />
              <Text style={styles.liveText}>MATCH EN COURS</Text>
            </View>
          )}
        </View>
        <Text style={styles.scrollHint}>Glisser →</Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {matches.map((item) => {
          const isCardFocused = focusedId === item.id;
          return (
            <Pressable
              key={item.id}
              focusable={true}
              accessible={true}
              onFocus={() => setFocusedId(item.id)}
              onBlur={() => setFocusedId((prev) => (prev === item.id ? null : prev))}
              style={({ pressed }) => [
                styles.matchCard,
                { backgroundColor: theme.surfaceCard, borderColor: NUVIO_TOKENS.borderDefault },
                item.isLive && { borderColor: 'rgba(227, 106, 138, 0.55)' },
                isCardFocused && [styles.cardFocused, { borderColor: theme.focusRing, backgroundColor: theme.focusBackground }],
                pressed && styles.cardPressed
              ]}
              onPress={() => onSelectMatch(item)}
            >
              <NuvioCardDepth radius={16} />

            {/* Top Bar : Compétition & Statut (Live / Heure) */}
            <View style={styles.cardTopRow}>
              <View style={styles.compBadge}>
                <Text style={styles.compText} numberOfLines={1}>
                  {item.competitionBadge || item.competition}
                </Text>
              </View>

              {item.isLive ? (
                <View style={styles.liveTimeBadge}>
                  <View style={styles.livePulseDot} />
                  <Text style={styles.liveTimeText}>
                    {item.liveMinute || 'DIRECT'}
                  </Text>
                </View>
              ) : (
                <View style={styles.timeBadge}>
                  <Ionicons name="time-outline" size={10} color="#94a3b8" />
                  <Text style={styles.timeText}>
                    {item.date === "Aujourd'hui" ? item.time : `${item.date} ${item.time}`}
                  </Text>
                </View>
              )}
            </View>

            {/* Centre : Logos des équipes + Score ou VS */}
            <View style={styles.teamsRow}>
              <View style={styles.teamCol}>
                <Image
                  source={{ uri: item.teamA.logo }}
                  style={styles.teamLogo}
                  contentFit="contain"
                  transition={150}
                />
                <Text style={styles.teamName} numberOfLines={1}>
                  {item.teamA.name}
                </Text>
              </View>

              <View style={styles.scoreWrap}>
                <Text style={[styles.scoreText, item.isLive && styles.scoreTextLive]}>
                  {item.score || 'VS'}
                </Text>
              </View>

              <View style={styles.teamCol}>
                <Image
                  source={{ uri: item.teamB.logo }}
                  style={styles.teamLogo}
                  contentFit="contain"
                  transition={150}
                />
                <Text style={styles.teamName} numberOfLines={1}>
                  {item.teamB.name}
                </Text>
              </View>
            </View>

            {/* Bottom : Chaîne de diffusion vérifiée + Fiabilité */}
            <View style={styles.cardFooter}>
              <Ionicons
                name={
                  item.confidence === 'confirmed'
                    ? 'checkmark-circle'
                    : item.confidence === 'probable'
                    ? 'tv-outline'
                    : 'help-circle-outline'
                }
                size={11}
                color={
                  item.confidence === 'confirmed'
                    ? NUVIO_TOKENS.success
                    : item.confidence === 'probable'
                    ? NUVIO_TOKENS.info
                    : NUVIO_TOKENS.textMuted
                }
              />
              <Text style={styles.channelText} numberOfLines={1}>
                {(() => {
                  if (Array.isArray(item.channels) && item.channels.length > 0) {
                    const cleanNames = item.channels
                      .map((c) => c?.name || '')
                      .filter((n) => n && !/#{3,}/.test(n) && !/^[#=\-*•_|]{2,}/.test(n.trim()))
                      .slice(0, 2);
                    if (cleanNames.length > 0) return cleanNames.join(' • ');
                  }
                  if (typeof item.channels === 'string' && item.channels.trim()) {
                    return item.channels;
                  }
                  if (Array.isArray(item.broadcasters) && item.broadcasters.length > 0) {
                    return `${item.broadcasters.slice(0, 2).map((b) => b.channelName).join(' • ')}`;
                  }
                  return 'Diffuseur à confirmer';
                })()}
              </Text>
            </View>
          </Pressable>
        );
      })}
      </ScrollView>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    paddingVertical: 10,
    backgroundColor: '#0F0F0F',
    borderBottomWidth: 1,
    borderBottomColor: NUVIO_TOKENS.borderSubtle,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionTitle: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.8,
  },
  liveIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: NUVIO_TOKENS.brandRed,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  liveDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#FFFFFF',
  },
  liveText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '700',
  },
  scrollHint: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 11,
  },
  scrollContent: {
    paddingHorizontal: 16,
    gap: 12,
  },
  matchCard: {
    width: 210,
    borderRadius: NUVIO_TOKENS.radius.card,
    padding: 13,
    overflow: 'hidden',
    backgroundColor: '#1E1E1E',
    position: 'relative',
  },
  matchCardLive: {
    backgroundColor: '#251D1D',
  },
  cardFocused: {
    backgroundColor: '#303030',
    transform: [{ scale: 1.03 }],
  },
  cardPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.98 }],
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  compBadge: {
    backgroundColor: NUVIO_TOKENS.hover,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: NUVIO_TOKENS.radius.pill,
  },
  compText: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 9.5,
    fontWeight: '600',
  },
  timeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  timeText: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 10.5,
    fontWeight: '600',
  },
  liveTimeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: NUVIO_TOKENS.danger,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: NUVIO_TOKENS.radius.pill,
  },
  livePulseDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: NUVIO_TOKENS.onError,
  },
  liveTimeText: {
    color: NUVIO_TOKENS.onError,
    fontSize: 9.5,
    fontWeight: '700',
  },
  teamsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginVertical: 4,
  },
  teamCol: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
  },
  teamLogo: {
    width: 28,
    height: 28,
  },
  teamName: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },
  scoreWrap: {
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  scoreText: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 12,
    fontWeight: '700',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  scoreTextLive: {
    color: NUVIO_TOKENS.success,
    fontSize: 13,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 0.75,
    borderTopColor: NUVIO_TOKENS.borderSubtle,
  },
  channelText: {
    color: NUVIO_TOKENS.info,
    fontSize: 10,
    fontWeight: '600',
    flex: 1,
  },
});
