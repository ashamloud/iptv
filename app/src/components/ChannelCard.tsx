import React, { memo, useState } from 'react';
import { StyleSheet, Text, View, Pressable, Platform } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { Channel } from '../data/channels';
import { NUVIO_TOKENS, useNuvioTheme } from '../constants/nuvioTheme';
import { NuvioCardDepth } from './NuvioEffects';

interface ChannelCardProps {
  channel: Channel;
  isPlaying: boolean;
  isFavorite: boolean;
  onPress: () => void;
  onToggleFavorite: () => void;
  viewMode?: 'grid' | 'list';
  hasTVPreferredFocus?: boolean;
  isTvSelected?: boolean; // surbrillance forcée par navigation D-Pad index
}

export const ChannelCard = memo(function ChannelCard({
  channel,
  isPlaying,
  isFavorite,
  onPress,
  onToggleFavorite,
  viewMode = 'grid',
  hasTVPreferredFocus = false,
  isTvSelected = false,
}: ChannelCardProps) {
  const { theme } = useNuvioTheme();
  const [isFocused, setIsFocused] = useState(false);

  // Combiner focus natif D-Pad ET sélection par index
  const isHighlighted = isFocused || isTvSelected;

  const logoUri = channel.logo && channel.logo.startsWith('http')
    ? channel.logo
    : null;

  // ── MODE LISTE COMPACT (Nuvio Luminance + Bordure fine, 0dp ombre) ──
  if (viewMode === 'list') {
    return (
      <Pressable
        focusable={true}
        accessible={true}
        hasTVPreferredFocus={hasTVPreferredFocus}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        style={({ pressed }) => [
          styles.listCard,
          { backgroundColor: theme.surfaceCard, borderColor: NUVIO_TOKENS.borderDefault },
          isPlaying && { borderColor: theme.accent, backgroundColor: theme.surface },
          isHighlighted && [
            styles.listCardFocused,
            { borderColor: theme.focusRing, backgroundColor: theme.focusBackground }
          ],
          pressed && styles.cardActive
        ]}
        onPress={onPress}
      >
        <View
          style={[
            styles.listLogoWrap,
            { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderSubtle },
            isHighlighted && { borderColor: theme.focusRing, backgroundColor: theme.focusBackground }
          ]}
        >
          {logoUri ? (
            <Image
              source={{ uri: logoUri }}
              style={styles.listLogo}
              contentFit="contain"
              transition={200}
            />
          ) : (
            <View style={styles.placeholderLogo}>
              <Ionicons name="tv-outline" size={20} color={isHighlighted ? theme.focusRing : theme.accent} />
            </View>
          )}
          {isPlaying && (
            <View style={[styles.playingBadgeCorner, { backgroundColor: NUVIO_TOKENS.success }]}>
              <View style={styles.pulseDot} />
            </View>
          )}
        </View>

        <View style={styles.listInfo}>
          <View style={styles.titleRow}>
            <Text
              style={[
                styles.name,
                isPlaying && { color: theme.accent, fontWeight: '700' },
                isHighlighted && { color: NUVIO_TOKENS.textPrimary, fontWeight: '700' }
              ]}
              numberOfLines={1}
            >
              {channel.name}
            </Text>
            {channel.badge && (
              <View style={[styles.badgePill, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
                <Text style={[styles.badgePillText, { color: theme.accent }]}>{channel.badge}</Text>
              </View>
            )}
            {channel.backupChannels && channel.backupChannels.length > 0 && (
              <View style={styles.backupBadge}>
                <Ionicons name="shield-checkmark" size={8} color={NUVIO_TOKENS.info} />
                <Text style={styles.backupBadgeText}>{1 + channel.backupChannels.length} flux</Text>
              </View>
            )}
          </View>
          <Text style={[styles.meta, isHighlighted && { color: NUVIO_TOKENS.textSecondary }]} numberOfLines={1}>
            {channel.group || channel.category || 'Direct TV'}
          </Text>
        </View>

        {isPlaying && (
          <View style={styles.liveEqualizer}>
            <View style={[styles.eqBar, styles.eqBar1, { backgroundColor: NUVIO_TOKENS.success }]} />
            <View style={[styles.eqBar, styles.eqBar2, { backgroundColor: NUVIO_TOKENS.success }]} />
            <View style={[styles.eqBar, styles.eqBar3, { backgroundColor: NUVIO_TOKENS.success }]} />
          </View>
        )}

        {isHighlighted && (
          <View style={[styles.listTvOkHint, { backgroundColor: theme.accent }]}>
            <Text style={[styles.listTvOkText, { color: theme.onAccent }]}>OK</Text>
          </View>
        )}

        <Pressable
          focusable={false}
          hitSlop={14}
          style={styles.favBtn}
          onPress={(e) => {
            e.stopPropagation?.();
            onToggleFavorite();
          }}
        >
          <Ionicons
            name={isFavorite ? 'star' : 'star-outline'}
            size={18}
            color={isFavorite ? NUVIO_TOKENS.warning : NUVIO_TOKENS.textMuted}
          />
        </Pressable>
      </Pressable>
    );
  }

  // ── MODE GRILLE (Nuvio Card Depth : luminance, bordure fine 0.75dp, 0dp ombre) ──
  return (
    <Pressable
      focusable={true}
      accessible={true}
      hasTVPreferredFocus={hasTVPreferredFocus}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
      style={({ pressed }) => [
        styles.gridCard,
        { backgroundColor: theme.surfaceCard, borderColor: NUVIO_TOKENS.borderDefault },
        isPlaying && { borderColor: theme.accent, borderWidth: 1.5 },
        isHighlighted && [
          styles.cardFocused,
          { borderColor: theme.focusRing, backgroundColor: theme.focusBackground }
        ],
        pressed && styles.cardActive
      ]}
      onPress={onPress}
    >
      {/* Zone visuelle avec Logo + Reflet spéculaire NuvioCardDepth */}
      <View
        style={[
          styles.gridVisualBox,
          { backgroundColor: theme.surface },
          isHighlighted && { backgroundColor: theme.focusBackground }
        ]}
      >
        <NuvioCardDepth radius={12} />

        {logoUri ? (
          <Image
            source={{ uri: logoUri }}
            style={[styles.gridLogo, isHighlighted && styles.gridLogoFocused]}
            contentFit="contain"
            transition={200}
          />
        ) : (
          <View style={styles.placeholderLogo}>
            <Ionicons name="tv-outline" size={26} color={isHighlighted ? theme.focusRing : theme.accent} />
          </View>
        )}

        {/* Badge supérieur gauche */}
        <View style={styles.topBadgeRow}>
          {isPlaying ? (
            <View style={[styles.liveNowBadge, { backgroundColor: NUVIO_TOKENS.success }]}>
              <View style={[styles.pulseDot, { backgroundColor: '#111111' }]} />
              <Text style={[styles.liveNowText, { color: '#111111' }]}>EN COURS</Text>
            </View>
          ) : channel.badge ? (
            <View style={[styles.qualityBadge, isHighlighted && { backgroundColor: theme.accent, borderColor: theme.accent }]}>
              <Text style={[styles.qualityText, isHighlighted && { color: theme.onAccent }]}>{channel.badge}</Text>
            </View>
          ) : (
            <View style={[styles.qualityBadge, isHighlighted && { backgroundColor: theme.accent, borderColor: theme.accent }]}>
              <Text style={[styles.qualityText, isHighlighted && { color: theme.onAccent }]}>HD</Text>
            </View>
          )}

          {channel.backupChannels && channel.backupChannels.length > 0 && !isPlaying && (
            <View style={styles.backupBadge}>
              <Ionicons name="shield-checkmark" size={8} color={NUVIO_TOKENS.info} />
              <Text style={styles.backupBadgeText}>{1 + channel.backupChannels.length} flux</Text>
            </View>
          )}
        </View>

        {/* Bouton Favori en haut à droite */}
        <Pressable
          focusable={false}
          hitSlop={12}
          style={styles.gridFavBtn}
          onPress={(e) => {
            e.stopPropagation?.();
            onToggleFavorite();
          }}
        >
          <Ionicons
            name={isFavorite ? 'star' : 'star-outline'}
            size={14}
            color={isFavorite ? NUVIO_TOKENS.warning : NUVIO_TOKENS.textSecondary}
          />
        </Pressable>
      </View>

      {/* Zone texte et détails en bas */}
      <View
        style={[
          styles.gridInfoBox,
          { backgroundColor: theme.surfaceCard, borderTopColor: NUVIO_TOKENS.borderSubtle },
          isPlaying && { backgroundColor: theme.surface },
          isHighlighted && { backgroundColor: theme.focusBackground }
        ]}
      >
        <Text
          style={[
            styles.gridName,
            isPlaying && { color: theme.accent, fontWeight: '700' },
            isHighlighted && { color: NUVIO_TOKENS.textPrimary, fontWeight: '700' }
          ]}
          numberOfLines={1}
        >
          {channel.name}
        </Text>
        <Text style={[styles.gridMeta, isHighlighted && { color: NUVIO_TOKENS.textSecondary }]} numberOfLines={1}>
          {channel.group || channel.category || 'Direct TV'}
        </Text>
      </View>

      {isHighlighted ? (
        <View style={[styles.tvFocusFooter, { borderTopColor: theme.accentBorder, backgroundColor: theme.accentSoft }]}>
          <Ionicons name="play-circle" size={13} color={theme.accent} />
          <Text style={[styles.tvFocusFooterText, { color: NUVIO_TOKENS.textPrimary }]}>Regarder</Text>
        </View>
      ) : isPlaying ? (
        <View style={[styles.playingUnderline, { backgroundColor: theme.accent }]} />
      ) : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  // ── Grille ──
  gridCard: {
    flex: 1,
    margin: 7,
    borderRadius: NUVIO_TOKENS.radius.poster,
    backgroundColor: '#222222',
    borderWidth: 0.75,
    borderColor: NUVIO_TOKENS.borderDefault,
    overflow: 'hidden',
    position: 'relative',
  },
  gridCardPlaying: {
    borderWidth: 1.5,
  },
  cardActive: {
    transform: [{ scale: 0.97 }],
    opacity: 0.88,
  },
  cardFocused: {
    borderWidth: 2,
    transform: [{ scale: 1.03 }],
    zIndex: 25,
  },
  gridVisualBox: {
    height: 86,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    padding: 8,
  },
  gridVisualBoxFocused: {
    backgroundColor: '#13283c',
  },
  gridLogo: {
    width: '70%',
    height: '70%',
  },
  gridLogoFocused: {
    width: '78%',
    height: '78%',
  },
  topBadgeRow: {
    position: 'absolute',
    top: 6,
    left: 6,
    zIndex: 2,
  },
  liveNowBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(229, 9, 20, 0.92)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    gap: 4,
  },
  liveNowText: {
    color: '#ffffff',
    fontSize: 8,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  pulseDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#ffffff',
  },
  qualityBadge: {
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  qualityBadgeFocused: {
    backgroundColor: '#38bdf8',
    borderColor: '#38bdf8',
  },
  qualityText: {
    color: '#94a3b8',
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  qualityTextFocused: {
    color: '#030712',
    fontWeight: '900',
  },
  backupBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    borderWidth: 0.75,
    borderColor: 'rgba(66, 165, 245, 0.45)',
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 6,
  },
  backupBadgeText: {
    color: NUVIO_TOKENS.info,
    fontSize: 8,
    fontWeight: '700',
  },
  gridFavBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0.75,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    zIndex: 2,
  },
  gridInfoBox: {
    paddingHorizontal: 10,
    paddingVertical: 9,
    backgroundColor: '#222222',
    borderTopWidth: 0.75,
    borderTopColor: NUVIO_TOKENS.borderSubtle,
  },
  gridInfoBoxPlaying: {
    backgroundColor: '#1A1A1A',
  },
  gridInfoBoxFocused: {
    backgroundColor: '#303030',
  },
  gridName: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: -0.1,
  },
  gridNamePlaying: {
    fontWeight: '700',
  },
  gridNameFocused: {
    color: NUVIO_TOKENS.textPrimary,
    fontWeight: '700',
  },
  gridMeta: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 11,
    marginTop: 2,
    fontWeight: '400',
  },
  gridMetaFocused: {
    color: '#93c5fd',
    fontWeight: '600',
  },
  playingUnderline: {
    height: 3,
    backgroundColor: '#e50914',
    width: '100%',
  },
  tvFocusFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    borderTopWidth: 0.75,
    gap: 5,
    width: '100%',
  },
  tvFocusFooterText: {
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 0.2,
  },

  // ── Mode Liste ──
  listCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#222222',
    borderRadius: NUVIO_TOKENS.radius.compactCard,
    padding: 12,
    marginVertical: 4,
    marginHorizontal: 10,
    borderWidth: 0.75,
    borderColor: NUVIO_TOKENS.borderDefault,
  },
  listCardPlaying: {
    borderWidth: 1.5,
  },
  listCardFocused: {
    borderWidth: 2,
    transform: [{ scale: 1.015 }],
    zIndex: 20,
  },
  listLogoWrap: {
    width: 46,
    height: 46,
    borderRadius: 10,
    backgroundColor: '#1A1A1A',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 0.75,
    borderColor: NUVIO_TOKENS.borderSubtle,
    position: 'relative',
  },
  listLogoWrapFocused: {
    borderColor: '#38bdf8',
    backgroundColor: '#13283c',
  },
  listLogo: {
    width: 36,
    height: 36,
  },
  placeholderLogo: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playingBadgeCorner: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#e50914',
    alignItems: 'center',
    justifyContent: 'center',
  },
  listInfo: {
    flex: 1,
    marginLeft: 12,
    justifyContent: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  name: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 14,
    fontWeight: '600',
    flexShrink: 1,
  },
  namePlaying: {
    fontWeight: '700',
  },
  nameFocused: {
    fontWeight: '700',
  },
  badgePill: {
    backgroundColor: 'rgba(255, 255, 255, 0.10)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 0.75,
    borderColor: NUVIO_TOKENS.borderStrong,
  },
  badgePillText: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 9.5,
    fontWeight: '600',
  },
  meta: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 12,
    marginTop: 2,
    fontWeight: '400',
  },
  metaFocused: {
    color: '#93c5fd',
    fontWeight: '600',
  },
  liveEqualizer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: 14,
    gap: 2,
    marginRight: 10,
  },
  eqBar: {
    width: 2.5,
    backgroundColor: '#e50914',
    borderRadius: 1,
  },
  eqBar1: { height: 8 },
  eqBar2: { height: 14 },
  eqBar3: { height: 10 },
  listTvOkHint: {
    backgroundColor: '#38bdf8',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
    marginRight: 8,
  },
  listTvOkText: {
    color: '#030712',
    fontSize: 10,
    fontWeight: '900',
  },
  favBtn: {
    padding: 6,
    marginLeft: 6,
  },
});
