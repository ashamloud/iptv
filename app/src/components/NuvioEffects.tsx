// ═══════════════════════════════════════════════════════════════
// BOKK TV — Effets Visuels Signatures Nuvio
// 1. NuvioCardDepth : Reflet spéculaire supérieur + bordure dégradée
// 2. NuvioFloatingNavBar : Pilule Liquid Glass + Jelly Indicator animé
// ═══════════════════════════════════════════════════════════════

import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  StyleSheet,
  TouchableOpacity,
  View,
  Text,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { NUVIO_TOKENS, useNuvioTheme } from '../constants/nuvioTheme';

export function NuvioCardDepth({ radius = 12 }: { radius?: number }) {
  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        { borderRadius: radius, overflow: 'hidden' },
      ]}
    >
      {/* Reflet spéculaire sur les 22% supérieurs de la carte */}
      <LinearGradient
        colors={[NUVIO_TOKENS.depthSheenTop, 'transparent']}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: '24%',
        }}
      />
      {/* Bordure lumineuse supérieure 1px (verre éclairé par le haut) */}
      <LinearGradient
        colors={[NUVIO_TOKENS.depthBorderTop, 'rgba(255,255,255,0.06)', 'transparent']}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: 1.2,
        }}
      />
    </View>
  );
}

export interface FloatingNavTabItem {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  iconActive: keyof typeof Ionicons.glyphMap;
  isActive: boolean;
  onPress: () => void;
  tintColor?: string;
}

interface NuvioFloatingNavBarProps {
  items: FloatingNavTabItem[];
  activeIndex: number;
}

export function NuvioFloatingNavBar({ items, activeIndex }: NuvioFloatingNavBarProps) {
  const { theme } = useNuvioTheme();
  const [barWidth, setBarWidth] = useState<number>(0);

  const safeIndex = Math.max(0, Math.min(items.length - 1, activeIndex));
  const translateX = useRef(new Animated.Value(0)).current;
  const jellyScaleX = useRef(new Animated.Value(1)).current;

  const innerPadding = 6;
  const pillWidth = barWidth > 0 ? (barWidth - innerPadding * 2) / items.length : 0;

  useEffect(() => {
    if (pillWidth <= 0) return;
    const targetX = safeIndex * pillWidth;
    Animated.parallel([
      Animated.spring(translateX, {
        toValue: targetX,
        tension: 170,
        friction: 18,
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.timing(jellyScaleX, {
          toValue: 1.12,
          duration: 110,
          easing: Easing.bezier(0.2, 0.0, 0.0, 1.0),
          useNativeDriver: true,
        }),
        Animated.spring(jellyScaleX, {
          toValue: 1,
          tension: 180,
          friction: 14,
          useNativeDriver: true,
        }),
      ]),
    ]).start();
  }, [safeIndex, pillWidth, translateX, jellyScaleX]);

  return (
    <View style={styles.floatingWrap} pointerEvents="box-none">
      {/* Contour dégradé vertical 0.75dp : 27% haut -> 4% bas */}
      <LinearGradient
        colors={[NUVIO_TOKENS.glassBorderTop, NUVIO_TOKENS.glassBorderBottom]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={styles.glassBorderOuter}
      >
        <View
          style={[styles.glassBarInner, { backgroundColor: NUVIO_TOKENS.glassSurface }]}
          onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
        >
          {/* Reflet verre dépoli supérieur */}
          <LinearGradient
            colors={['rgba(255,255,255,0.09)', 'transparent']}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={styles.glassTopHighlight}
            pointerEvents="none"
          />

          {/* Jelly Pill animé derrière l'onglet actif */}
          {pillWidth > 0 && (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.jellyPill,
                {
                  width: pillWidth,
                  backgroundColor: theme.accentSoft,
                  borderColor: theme.accentBorder,
                  transform: [{ translateX }, { scaleX: jellyScaleX }],
                },
              ]}
            />
          )}

          {items.map((item) => {
            const color = item.isActive
              ? theme.accent
              : item.tintColor || NUVIO_TOKENS.textMuted;
            return (
              <TouchableOpacity
                key={item.key}
                accessible={true}
                accessibilityLabel={item.label}
                style={styles.navItem}
                onPress={item.onPress}
                activeOpacity={0.75}
              >
                <Ionicons
                  name={item.isActive ? item.iconActive : item.icon}
                  size={18}
                  color={color}
                />
                <Text
                  style={[
                    styles.navLabel,
                    { color: item.isActive ? NUVIO_TOKENS.textPrimary : NUVIO_TOKENS.textMuted },
                    item.isActive && styles.navLabelActive,
                  ]}
                  numberOfLines={1}
                >
                  {item.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </LinearGradient>
    </View>
  );
}

const styles = StyleSheet.create({
  floatingWrap: {
    position: 'absolute',
    bottom: 14,
    left: 22,
    right: 22,
    alignItems: 'center',
    zIndex: 100,
  },
  glassBorderOuter: {
    width: '100%',
    maxWidth: 400,
    borderRadius: NUVIO_TOKENS.radius.pill,
    padding: 0.85,
  },
  glassBarInner: {
    height: 58,
    borderRadius: NUVIO_TOKENS.radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    overflow: 'hidden',
    position: 'relative',
  },
  glassTopHighlight: {
    position: 'absolute',
    top: 0,
    left: 16,
    right: 16,
    height: 18,
    borderRadius: NUVIO_TOKENS.radius.pill,
  },
  jellyPill: {
    position: 'absolute',
    left: 6,
    top: 6,
    bottom: 6,
    borderRadius: NUVIO_TOKENS.radius.pill,
    borderWidth: 0.75,
  },
  navItem: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 2,
  },
  navLabel: {
    fontSize: 9.5,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  navLabelActive: {
    fontWeight: '700',
  },
});

