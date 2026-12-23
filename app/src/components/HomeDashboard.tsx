// ═══════════════════════════════════════════════════════════════
// BOKK TV — Page Accueil Dédiée (Style Nuvio Dark Cinema)
// Hub général séparé de Direct TV et Films & Séries
// ═══════════════════════════════════════════════════════════════

import React, { useMemo, useState, memo } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  Pressable,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { Channel } from '../data/channels';
import allVodItems, { VodItem } from '../data/vod';
import { MatchItem } from '../services/matches';
import { MatchHeaderTicker } from './MatchHeaderTicker';
import { NUVIO_TOKENS, hexToRgba, useNuvioTheme } from '../constants/nuvioTheme';
import { NuvioCardDepth } from './NuvioEffects';
import { BokkPressable, BokkScreenHeader, BokkSectionHeader } from './BokkUi';

interface HomeDashboardProps {
  channels: Channel[];
  recentChannels: Channel[];
  matches: MatchItem[];
  showMatchTicker: boolean;
  onToggleMatchTicker: () => void;
  onSelectMatch: (m: MatchItem) => void;
  onPlayChannel: (ch: Channel) => void;
  onPlayVod: (vod: VodItem) => void;
  onNavigateTab: (tab: 'home' | 'tv' | 'sport' | 'films' | 'favoris' | 'search' | 'account') => void;
  onOpenSenegal: () => void;
  isTvMode: boolean;
  isRegisteredUser: boolean;
  accountLabel: string;
}

export const HomeDashboard = memo(function HomeDashboard({
  channels,
  recentChannels,
  matches,
  showMatchTicker,
  onToggleMatchTicker,
  onSelectMatch,
  onPlayChannel,
  onPlayVod,
  onNavigateTab,
  onOpenSenegal,
  isTvMode,
  isRegisteredUser,
  accountLabel,
}: HomeDashboardProps) {
  const { theme } = useNuvioTheme();
  const [focusedKey, setFocusedKey] = useState<string | null>(null);

  const featuredLive = useMemo(() => {
    const picks: Channel[] = [];
    const seen = new Set<string>();
    const priorities = ['rts', '2stv', 'tfm', 'canal+ foot', 'canal+ sport', 'bein sports 1', 'tf1', 'france 24'];
    for (const kw of priorities) {
      const hit = channels.find((c) => c.name.toLowerCase().includes(kw) && !seen.has(String(c.id)));
      if (hit) {
        seen.add(String(hit.id));
        picks.push(hit);
      }
    }
    for (const ch of channels) {
      if (picks.length >= 14) break;
      if (!seen.has(String(ch.id))) {
        seen.add(String(ch.id));
        picks.push(ch);
      }
    }
    return picks;
  }, [channels]);

  const featuredVod = useMemo(() => {
    return allVodItems
      .filter((v) => v.poster && v.poster.includes('image.tmdb.org'))
      .slice(0, 12);
  }, []);

  const quickShortcuts = [
    { key: 'q_tv', title: 'Direct TV', sub: `${channels.length} chaînes`, icon: 'tv' as const, color: theme.accent, onPress: () => onNavigateTab('tv') },
    { key: 'q_films', title: 'Films & Séries', sub: `${allVodItems.length} titres`, icon: 'film' as const, color: NUVIO_TOKENS.info, onPress: () => onNavigateTab('films') },
    { key: 'q_sport', title: 'Sports', sub: 'Matchs & direct', icon: 'football' as const, color: NUVIO_TOKENS.warning, onPress: () => onNavigateTab('sport') },
    { key: 'q_sn', title: 'Sénégal TV', sub: 'RTS, TFM, 2sTV', icon: 'flag' as const, color: NUVIO_TOKENS.success, onPress: onOpenSenegal },
    { key: 'q_fav', title: 'Favoris', sub: 'Mes chaînes', icon: 'star' as const, color: '#EC70A9', onPress: () => onNavigateTab('favoris') },
    { key: 'q_search', title: 'Rechercher', sub: 'Chaîne ou film', icon: 'search' as const, color: '#42A5F5', onPress: () => onNavigateTab('search') },
    { key: 'q_acc', title: isRegisteredUser ? accountLabel : 'Mon Compte', sub: isRegisteredUser ? 'Actif' : 'Accès gratuit', icon: 'person-circle' as const, color: NUVIO_TOKENS.textPrimary, onPress: () => onNavigateTab('account') },
  ];

  const primaryChannel = featuredLive[0];

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.background }]}
      contentContainerStyle={[styles.scrollContent, { paddingBottom: isTvMode ? 44 : 112 }]}
      showsVerticalScrollIndicator={false}
    >
      {/* En-tête Accueil Nuvio : Repère clair + action directe 1 clic */}
      <BokkScreenHeader
        eyebrow="ACCUEIL BOKK TV"
        title={`Bienvenue${isRegisteredUser && accountLabel ? `, ${accountLabel}` : ''}`}
        subtitle="Choisissez un programme ou appuyez sur Regarder le Direct."
        isTvMode={isTvMode}
        rightElement={
          <View style={styles.heroHeaderActions}>
            {primaryChannel && (
              <BokkPressable
                hasTVPreferredFocus={isTvMode}
                onPress={() => onPlayChannel(primaryChannel)}
                style={[styles.quickWatchBtn, { backgroundColor: theme.accent, borderColor: theme.accent }]}
                accessibilityLabel="Regarder le direct maintenant"
              >
                <Ionicons name="play" size={16} color={theme.onAccent} />
                <Text style={[styles.quickWatchText, { color: theme.onAccent }]}>
                  Regarder le Direct
                </Text>
              </BokkPressable>
            )}
            {matches.length > 0 && (
              <BokkPressable
                onPress={onToggleMatchTicker}
                style={[
                  styles.matchTogglePill,
                  { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderDefault },
                ]}
              >
                <Ionicons name={showMatchTicker ? 'eye-off-outline' : 'football-outline'} size={14} color={NUVIO_TOKENS.warning} />
                <Text style={styles.matchToggleText}>
                  {showMatchTicker ? 'Masquer matchs' : `Matchs (${matches.length})`}
                </Text>
              </BokkPressable>
            )}
          </View>
        }
      />

      {/* Matchs du jour (masquable) */}
      {matches.length > 0 && showMatchTicker && (
        <View style={styles.sectionBlock}>
          <MatchHeaderTicker matches={matches} onSelectMatch={onSelectMatch} />
        </View>
      )}

      {/* Accès Rapides (Tuiles Nuvio sans ombres lourdes) */}
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionLabel}>ACCÈS RAPIDES</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickScroll}>
          {quickShortcuts.map((item) => {
            const isFoc = focusedKey === item.key;
            return (
              <Pressable
                key={item.key}
                focusable={true}
                onFocus={() => setFocusedKey(item.key)}
                onBlur={() => setFocusedKey((p) => (p === item.key ? null : p))}
                onPress={item.onPress}
                style={({ pressed }) => [
                  styles.quickCard,
                  { backgroundColor: theme.surfaceCard, borderColor: NUVIO_TOKENS.borderDefault },
                  isFoc && { borderColor: theme.focusRing, borderWidth: 2, backgroundColor: theme.focusBackground, transform: [{ scale: 1.03 }] },
                  pressed && { opacity: 0.85 },
                ]}
              >
                <NuvioCardDepth radius={NUVIO_TOKENS.radius.button} />
                <View style={[styles.quickIconBox, { backgroundColor: hexToRgba(item.color, 0.16) }]}>
                  <Ionicons name={item.icon} size={20} color={item.color} />
                </View>
                <Text style={styles.quickTitle} numberOfLines={1}>{item.title}</Text>
                <Text style={styles.quickSub} numberOfLines={1}>{item.sub}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* Récemment regardées */}
      {recentChannels.length > 0 && (
        <View style={styles.sectionBlock}>
          <BokkSectionHeader title="Reprendre la lecture" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.railScroll}>
            {recentChannels.map((ch) => {
              const key = `rec_${ch.id}`;
              const isFoc = focusedKey === key;
              return (
                <Pressable
                  key={key}
                  focusable={true}
                  onFocus={() => setFocusedKey(key)}
                  onBlur={() => setFocusedKey((p) => (p === key ? null : p))}
                  onPress={() => onPlayChannel(ch)}
                  style={({ pressed }) => [
                    styles.channelRailCard,
                    { backgroundColor: theme.surfaceCard, borderColor: NUVIO_TOKENS.borderDefault },
                    isFoc && { borderColor: theme.focusRing, borderWidth: 2, backgroundColor: theme.focusBackground, transform: [{ scale: 1.03 }] },
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <NuvioCardDepth radius={NUVIO_TOKENS.radius.poster} />
                  {ch.logo ? (
                    <Image source={{ uri: ch.logo }} style={styles.channelRailLogo} contentFit="contain" />
                  ) : (
                    <Ionicons name="tv-outline" size={26} color={NUVIO_TOKENS.textMuted} />
                  )}
                  <Text style={styles.channelRailName} numberOfLines={1}>{ch.name}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      )}

      {/* Chaînes en Direct Populaires */}
      <View style={styles.sectionBlock}>
        <BokkSectionHeader
          title="Chaînes en Direct"
          actionLabel="Tout voir"
          onActionPress={() => onNavigateTab('tv')}
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.railScroll}>
          {featuredLive.map((ch) => {
            const key = `live_${ch.id}`;
            const isFoc = focusedKey === key;
            return (
              <Pressable
                key={key}
                focusable={true}
                onFocus={() => setFocusedKey(key)}
                onBlur={() => setFocusedKey((p) => (p === key ? null : p))}
                onPress={() => onPlayChannel(ch)}
                style={({ pressed }) => [
                  styles.channelRailCard,
                  { backgroundColor: theme.surfaceCard, borderColor: NUVIO_TOKENS.borderDefault },
                  isFoc && { borderColor: theme.focusRing, borderWidth: 2, backgroundColor: theme.focusBackground },
                  pressed && { opacity: 0.85 },
                ]}
              >
                <NuvioCardDepth radius={NUVIO_TOKENS.radius.poster} />
                {ch.logo ? (
                  <Image source={{ uri: ch.logo }} style={styles.channelRailLogo} contentFit="contain" />
                ) : (
                  <Ionicons name="tv-outline" size={26} color={NUVIO_TOKENS.textMuted} />
                )}
                <Text style={styles.channelRailName} numberOfLines={1}>{ch.name}</Text>
                <Text style={styles.channelRailCat} numberOfLines={1}>{ch.group || ch.category}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* Aperçu Films & Séries */}
      {featuredVod.length > 0 && (
        <View style={styles.sectionBlock}>
          <BokkSectionHeader
            title="Films & Séries"
            actionLabel="Catalogue VOD"
            onActionPress={() => onNavigateTab('films')}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.railScroll}>
            {featuredVod.map((vod) => {
              const key = `vod_${vod.id}`;
              const isFoc = focusedKey === key;
              return (
                <Pressable
                  key={key}
                  focusable={true}
                  onFocus={() => setFocusedKey(key)}
                  onBlur={() => setFocusedKey((p) => (p === key ? null : p))}
                  onPress={() => onPlayVod(vod)}
                  style={({ pressed }) => [
                    styles.vodPosterWrap,
                    isFoc && { transform: [{ scale: 1.04 }] },
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <View
                    style={[
                      styles.vodPosterCard,
                      { borderColor: isFoc ? theme.focusRing : NUVIO_TOKENS.borderDefault, borderWidth: isFoc ? 2 : 0.75 },
                    ]}
                  >
                    <Image source={{ uri: vod.poster }} style={styles.vodPosterImg} contentFit="cover" />
                    <NuvioCardDepth radius={NUVIO_TOKENS.radius.poster} />
                  </View>
                  <Text style={styles.vodPosterTitle} numberOfLines={1}>{vod.title}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      )}
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { paddingTop: 12 },
  heroHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: NUVIO_TOKENS.spacing.screenHorizontal,
    marginBottom: 16,
    gap: 12,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    color: NUVIO_TOKENS.textMuted,
    marginBottom: 4,
  },
  pageTitle: {
    fontSize: 26,
    fontWeight: '700',
    letterSpacing: -0.6,
    color: NUVIO_TOKENS.textPrimary,
  },
  pageSub: {
    fontSize: 13,
    color: NUVIO_TOKENS.textSecondary,
    marginTop: 4,
  },
  heroHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  quickWatchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: NUVIO_TOKENS.radius.pill,
    borderWidth: 1,
  },
  quickWatchText: {
    fontSize: 13,
    fontWeight: '700',
  },
  matchTogglePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: NUVIO_TOKENS.radius.pill,
    borderWidth: 0.75,
  },
  matchToggleText: {
    fontSize: 12,
    fontWeight: '600',
    color: NUVIO_TOKENS.textPrimary,
  },
  sectionBlock: {
    marginBottom: 24,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.8,
    color: NUVIO_TOKENS.textMuted,
    paddingHorizontal: NUVIO_TOKENS.spacing.screenHorizontal,
    marginBottom: 10,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: NUVIO_TOKENS.spacing.screenHorizontal,
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: NUVIO_TOKENS.textPrimary,
  },
  seeAllPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: NUVIO_TOKENS.radius.pill,
    borderWidth: 0.75,
  },
  seeAllText: {
    fontSize: 12,
    fontWeight: '600',
    color: NUVIO_TOKENS.textSecondary,
  },
  quickScroll: {
    paddingHorizontal: NUVIO_TOKENS.spacing.screenHorizontal,
    gap: 10,
  },
  quickCard: {
    width: 132,
    padding: 14,
    borderRadius: NUVIO_TOKENS.radius.button,
    borderWidth: 0.75,
    overflow: 'hidden',
  },
  quickIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  quickTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: NUVIO_TOKENS.textPrimary,
  },
  quickSub: {
    fontSize: 11.5,
    color: NUVIO_TOKENS.textMuted,
    marginTop: 2,
  },
  railScroll: {
    paddingHorizontal: NUVIO_TOKENS.spacing.screenHorizontal,
    gap: 12,
  },
  channelRailCard: {
    width: 138,
    height: 118,
    padding: 12,
    borderRadius: NUVIO_TOKENS.radius.poster,
    borderWidth: 0.75,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  channelRailLogo: {
    width: 64,
    height: 44,
    marginBottom: 8,
  },
  channelRailName: {
    fontSize: 13,
    fontWeight: '600',
    color: NUVIO_TOKENS.textPrimary,
    textAlign: 'center',
  },
  channelRailCat: {
    fontSize: 11,
    color: NUVIO_TOKENS.textMuted,
    marginTop: 2,
  },
  vodPosterWrap: {
    width: 122,
  },
  vodPosterCard: {
    width: 122,
    height: 182,
    borderRadius: NUVIO_TOKENS.radius.poster,
    overflow: 'hidden',
    backgroundColor: '#161616',
  },
  vodPosterImg: {
    width: '100%',
    height: '100%',
  },
  vodPosterTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: NUVIO_TOKENS.textSecondary,
    marginTop: 6,
  },
});

