// ═══════════════════════════════════════════════════════════════
// BOKK TV — Composants UI Réutilisables (Design System Unifié)
// Cohérence Mobile & Smart TV : Hiérarchie claire, états focus lisibles,
// zones tactiles généreuses et états vides/erreur accessibles à tous.
// ═══════════════════════════════════════════════════════════════

import React, { useState, memo } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Pressable,
  ActivityIndicator,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NUVIO_TOKENS, hexToRgba, useNuvioTheme } from '../constants/nuvioTheme';
import { NuvioCardDepth } from './NuvioEffects';

interface BokkPressableProps {
  children: React.ReactNode;
  onPress?: () => void;
  focusable?: boolean;
  hasTVPreferredFocus?: boolean;
  style?: StyleProp<ViewStyle>;
  focusedStyle?: StyleProp<ViewStyle>;
  focusScale?: number;
  disabled?: boolean;
  hitSlop?: number;
  accessibilityLabel?: string;
}

/**
 * Bouton universel BOKK TV : zone tactile confortable + état focus D-Pad
 * multi-signal (contraste surface + bordure focusRing + légère mise à l'échelle).
 */
export function BokkPressable({
  children,
  onPress,
  focusable = true,
  hasTVPreferredFocus = false,
  style,
  focusedStyle,
  focusScale = 1.03,
  disabled = false,
  hitSlop = 6,
  accessibilityLabel,
}: BokkPressableProps) {
  const { theme } = useNuvioTheme();
  const [isFocused, setIsFocused] = useState(false);

  return (
    <Pressable
      focusable={focusable && !disabled}
      accessible={true}
      hasTVPreferredFocus={hasTVPreferredFocus}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityLabel={accessibilityLabel}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
      onPress={onPress}
      style={({ pressed }) => [
        style,
        isFocused && {
          borderColor: theme.focusRing,
          borderWidth: 2,
          backgroundColor: theme.focusBackground,
          transform: [{ scale: focusScale }],
          zIndex: 20,
        },
        isFocused && focusedStyle,
        pressed && !disabled && { opacity: 0.85, transform: [{ scale: 0.98 }] },
      ]}
    >
      {children}
    </Pressable>
  );
}

interface BokkScreenHeaderProps {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  rightElement?: React.ReactNode;
  isTvMode?: boolean;
}

export const BokkScreenHeader = memo(function BokkScreenHeader({
  eyebrow,
  title,
  subtitle,
  rightElement,
  isTvMode = false,
}: BokkScreenHeaderProps) {
  return (
    <View style={[styles.screenHeader, isTvMode && styles.screenHeaderTv]}>
      <View style={styles.screenHeaderTextCol}>
        {!!eyebrow && <Text style={styles.eyebrow}>{eyebrow}</Text>}
        <Text style={[styles.screenTitle, isTvMode && styles.screenTitleTv]} numberOfLines={1}>
          {title}
        </Text>
        {!!subtitle && (
          <Text style={[styles.screenSub, isTvMode && styles.screenSubTv]} numberOfLines={2}>
            {subtitle}
          </Text>
        )}
      </View>
      {rightElement ? <View style={styles.screenHeaderRight}>{rightElement}</View> : null}
    </View>
  );
});

interface BokkSectionHeaderProps {
  title: string;
  actionLabel?: string;
  onActionPress?: () => void;
  rightMeta?: string;
}

export const BokkSectionHeader = memo(function BokkSectionHeader({
  title,
  actionLabel,
  onActionPress,
  rightMeta,
}: BokkSectionHeaderProps) {
  const { theme } = useNuvioTheme();

  return (
    <View style={styles.sectionHeaderRow}>
      <Text style={styles.sectionTitle} numberOfLines={1}>
        {title}
      </Text>
      {onActionPress && actionLabel ? (
        <BokkPressable
          onPress={onActionPress}
          style={[
            styles.seeAllPill,
            { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderDefault },
          ]}
          accessibilityLabel={actionLabel}
        >
          <Text style={styles.seeAllText}>{actionLabel}</Text>
          <Ionicons name="chevron-forward" size={14} color={NUVIO_TOKENS.textSecondary} />
        </BokkPressable>
      ) : rightMeta ? (
        <Text style={styles.rightMetaText}>{rightMeta}</Text>
      ) : null}
    </View>
  );
});

interface BokkStateCardProps {
  icon?: keyof typeof Ionicons.glyphMap;
  tone?: 'neutral' | 'warning' | 'danger' | 'loading';
  title: string;
  description: string;
  actionLabel?: string;
  onActionPress?: () => void;
  secondaryLabel?: string;
  onSecondaryPress?: () => void;
  hasTVPreferredFocus?: boolean;
}

/**
 * État vide, chargement ou erreur lisible : indique clairement ce qui se passe
 * et propose une action simple (revenir en arrière, réinitialiser ou explorer).
 */
export const BokkStateCard = memo(function BokkStateCard({
  icon = 'tv-outline',
  tone = 'neutral',
  title,
  description,
  actionLabel,
  onActionPress,
  secondaryLabel,
  onSecondaryPress,
  hasTVPreferredFocus = false,
}: BokkStateCardProps) {
  const { theme } = useNuvioTheme();
  const iconColor =
    tone === 'danger'
      ? NUVIO_TOKENS.danger
      : tone === 'warning'
      ? NUVIO_TOKENS.warning
      : theme.accent;

  return (
    <View style={styles.stateCenterWrap}>
      <View
        style={[
          styles.stateCard,
          { backgroundColor: theme.surfaceCard, borderColor: NUVIO_TOKENS.borderDefault },
        ]}
      >
        <NuvioCardDepth radius={NUVIO_TOKENS.radius.card} />
        <View style={[styles.stateIconCircle, { backgroundColor: hexToRgba(iconColor, 0.14) }]}>
          {tone === 'loading' ? (
            <ActivityIndicator size="large" color={theme.accent} />
          ) : (
            <Ionicons name={icon} size={30} color={iconColor} />
          )}
        </View>
        <Text style={styles.stateTitle}>{title}</Text>
        <Text style={styles.stateDesc}>{description}</Text>

        {(actionLabel || secondaryLabel) && (
          <View style={styles.stateActionsRow}>
            {actionLabel && onActionPress && (
              <BokkPressable
                hasTVPreferredFocus={hasTVPreferredFocus}
                onPress={onActionPress}
                style={[styles.statePrimaryBtn, { backgroundColor: theme.accent, borderColor: theme.accent }]}
              >
                <Text style={[styles.statePrimaryText, { color: theme.onAccent }]}>
                  {actionLabel}
                </Text>
              </BokkPressable>
            )}
            {secondaryLabel && onSecondaryPress && (
              <BokkPressable
                onPress={onSecondaryPress}
                style={[
                  styles.stateSecondaryBtn,
                  { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderStrong },
                ]}
              >
                <Text style={styles.stateSecondaryText}>{secondaryLabel}</Text>
              </BokkPressable>
            )}
          </View>
        )}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  screenHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: NUVIO_TOKENS.spacing.screenHorizontal,
    paddingTop: 12,
    paddingBottom: 12,
    gap: 12,
  },
  screenHeaderTv: {
    paddingHorizontal: 24,
    paddingTop: 18,
    paddingBottom: 14,
  },
  screenHeaderTextCol: {
    flex: 1,
    minWidth: 0,
  },
  screenHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.9,
    color: NUVIO_TOKENS.textMuted,
    marginBottom: 3,
    textTransform: 'uppercase',
  },
  screenTitle: {
    fontSize: 24,
    lineHeight: 29,
    fontWeight: '700',
    letterSpacing: -0.6,
    color: NUVIO_TOKENS.textPrimary,
  },
  screenTitleTv: {
    fontSize: 28,
    lineHeight: 33,
  },
  screenSub: {
    fontSize: 13,
    lineHeight: 18,
    color: NUVIO_TOKENS.textSecondary,
    marginTop: 3,
  },
  screenSubTv: {
    fontSize: 14,
    lineHeight: 20,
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
    lineHeight: 23,
    fontWeight: '600',
    color: NUVIO_TOKENS.textPrimary,
    flex: 1,
  },
  seeAllPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: NUVIO_TOKENS.radius.pill,
    borderWidth: 0.75,
  },
  seeAllText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: NUVIO_TOKENS.textPrimary,
  },
  rightMetaText: {
    fontSize: 12,
    color: NUVIO_TOKENS.textMuted,
    fontWeight: '600',
  },
  stateCenterWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 32,
  },
  stateCard: {
    width: '100%',
    maxWidth: 440,
    borderRadius: NUVIO_TOKENS.radius.card,
    borderWidth: 0.75,
    padding: 24,
    alignItems: 'center',
    overflow: 'hidden',
  },
  stateIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  stateTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: NUVIO_TOKENS.textPrimary,
    textAlign: 'center',
    marginBottom: 8,
  },
  stateDesc: {
    fontSize: 13.5,
    lineHeight: 20,
    color: NUVIO_TOKENS.textSecondary,
    textAlign: 'center',
    marginBottom: 18,
  },
  stateActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },
  statePrimaryBtn: {
    minHeight: 44,
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: NUVIO_TOKENS.radius.button,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statePrimaryText: {
    fontSize: 14,
    fontWeight: '700',
  },
  stateSecondaryBtn: {
    minHeight: 44,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: NUVIO_TOKENS.radius.button,
    borderWidth: 0.75,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateSecondaryText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: NUVIO_TOKENS.textPrimary,
  },
});
