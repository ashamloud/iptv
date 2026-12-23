// ═══════════════════════════════════════════════════════════════
// BOKK TV — Composants Surface & Navigation Mobile (Style YouTube TV)
// - NuvioCardDepth désactivé (surfaces mates propres sans reflets artificiels)
// - Barre inférieure mobile ancrée, sobre et solide (sans chevauchement)
// ═══════════════════════════════════════════════════════════════

import React from 'react';
import {
  StyleSheet,
  View,
  Text,
  Pressable,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { NUVIO_TOKENS, useNuvioTheme } from '../constants/nuvioTheme';

interface CardDepthProps {
  radius?: number;
  style?: ViewStyle;
}

/**
 * Conservé pour compatibilité d'import : les surfaces BOKK TV sont désormais
 * mates et unies, sans reflets ni bordures lumineuses artificielles.
 */
export function NuvioCardDepth(_props: CardDepthProps) {
  return null;
}

export interface FloatingNavItem {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  iconActive?: keyof typeof Ionicons.glyphMap;
  isActive: boolean;
  onPress: () => void;
  tintColor?: string;
}

interface FloatingNavBarProps {
  items: FloatingNavItem[];
  compact?: boolean;
  activeIndex?: number;
}

/**
 * Barre de navigation inférieure mobile ancrée en bas, fond uni #141414,
 * onglets rectangulaires arrondis avec véritable contraste de sélection.
 */
export function NuvioFloatingNavBar({ items, compact = false }: FloatingNavBarProps) {
  const { theme } = useNuvioTheme();
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, 6);

  return (
    <View
      style={[
        styles.dockedBar,
        {
          backgroundColor: theme.amoledMode ? '#000000' : '#141414',
          borderTopColor: NUVIO_TOKENS.borderSubtle,
          paddingBottom: bottomInset,
        },
      ]}
    >
      <View style={[styles.navRow, compact && styles.navRowCompact]}>
        {items.map((item) => {
          const activeColor = item.tintColor || '#F1F1F1';
          const iconName = item.isActive && item.iconActive ? item.iconActive : item.icon;
          return (
            <Pressable
              key={item.key}
              onPress={item.onPress}
              focusable={true}
              accessible={true}
              accessibilityLabel={item.label}
              accessibilityRole="tab"
              accessibilityState={{ selected: item.isActive }}
              style={({ pressed }) => [
                styles.navItem,
                compact && styles.navItemCompact,
                item.isActive && {
                  backgroundColor: NUVIO_TOKENS.surfaceControl,
                },
                pressed && { opacity: 0.8 },
              ]}
            >
              <Ionicons
                name={iconName}
                size={compact ? 19 : 20}
                color={item.isActive ? activeColor : NUVIO_TOKENS.textSecondary}
              />
              <Text
                style={[
                  styles.navLabel,
                  { color: item.isActive ? activeColor : NUVIO_TOKENS.textSecondary },
                  item.isActive && styles.navLabelActive,
                ]}
                numberOfLines={1}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dockedBar: {
    width: '100%',
    borderTopWidth: 1,
    paddingTop: 6,
    paddingHorizontal: 8,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    gap: 4,
  },
  navRowCompact: {
    paddingVertical: 2,
  },
  navItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    paddingHorizontal: 4,
    borderRadius: NUVIO_TOKENS.radius.navItem,
    gap: 3,
  },
  navItemCompact: {
    paddingVertical: 5,
  },
  navLabel: {
    fontSize: 10.5,
    fontWeight: '500',
    letterSpacing: 0.1,
  },
  navLabelActive: {
    fontWeight: '700',
  },
});
