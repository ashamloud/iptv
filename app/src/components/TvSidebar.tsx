// ═══════════════════════════════════════════════════════════════
// BOKK TV — Barre Latérale Smart TV & Grand Écran (Expérience 10ft)
// Navigation à la télécommande : libellés parfaitement lisibles à 3m,
// contraste clair, indicateur d'état actif + focus sans surcharge.
// ═══════════════════════════════════════════════════════════════

import React, { useState, memo } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Pressable,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Subscriber } from '../services/firebase';
import { NUVIO_TOKENS, useNuvioTheme } from '../constants/nuvioTheme';

export type NavTabId = 'home' | 'tv' | 'sport' | 'films' | 'favoris' | 'search' | 'account';

interface TvSidebarProps {
  activeTab: NavTabId;
  onSelectTab: (tab: NavTabId) => void;
  isRegistered: boolean;
  subscriber: Subscriber | null;
  accountLabel?: string;
}

interface SidebarItemProps {
  icon: keyof typeof Ionicons.glyphMap;
  iconActive: keyof typeof Ionicons.glyphMap;
  label: string;
  isActive: boolean;
  onPress: () => void;
  statusColor?: string;
  subtitle?: string;
}

function SidebarItem({
  icon,
  iconActive,
  label,
  isActive,
  onPress,
  statusColor,
  subtitle,
}: SidebarItemProps) {
  const { theme } = useNuvioTheme();
  const [isFocused, setIsFocused] = useState(false);

  return (
    <Pressable
      focusable={true}
      accessible={true}
      accessibilityLabel={label}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
      onPress={onPress}
      style={({ pressed }) => [
        styles.navItem,
        isActive && {
          backgroundColor: theme.accentSoft,
          borderColor: theme.accentBorder,
        },
        isFocused && {
          backgroundColor: theme.focusBackground,
          borderColor: theme.focusRing,
          borderWidth: 2,
          transform: [{ scale: 1.03 }],
          zIndex: 10,
        },
        pressed && styles.navItemPressed,
      ]}
    >
      {/* Barre de position active discrète */}
      {(isActive || isFocused) && (
        <View
          style={[
            styles.activeRailPill,
            { backgroundColor: isFocused ? theme.focusRing : theme.accent },
          ]}
        />
      )}

      <View style={styles.iconWrap}>
        <Ionicons
          name={isActive || isFocused ? iconActive : icon}
          size={20}
          color={
            isFocused
              ? NUVIO_TOKENS.textPrimary
              : isActive
              ? theme.accent
              : statusColor || NUVIO_TOKENS.textMuted
          }
        />
      </View>

      <View style={styles.labelCol}>
        <Text
          style={[
            styles.navLabel,
            isActive && { color: NUVIO_TOKENS.textPrimary, fontWeight: '700' },
            isFocused && { color: NUVIO_TOKENS.textPrimary, fontWeight: '700' },
          ]}
          numberOfLines={1}
        >
          {label}
        </Text>
        {!!subtitle && (
          <Text style={[styles.navSub, statusColor ? { color: statusColor } : null]} numberOfLines={1}>
            {subtitle}
          </Text>
        )}
      </View>
    </Pressable>
  );
}

export const TvSidebar = memo(function TvSidebar({
  activeTab,
  onSelectTab,
  isRegistered,
  subscriber,
  accountLabel,
}: TvSidebarProps) {
  const { theme } = useNuvioTheme();
  const displayAccount =
    accountLabel && accountLabel !== 'Mon ID'
      ? accountLabel
      : subscriber?.prenom || 'Mon Compte';

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.surface, borderRightColor: NUVIO_TOKENS.borderDefault },
      ]}
    >
      {/* ── IDENTITÉ BOKK TV ── */}
      <View style={styles.brandSection}>
        <View style={[styles.logoBadge, { backgroundColor: theme.accent }]}>
          <Text style={[styles.logoTextBold, { color: theme.onAccent }]}>BOKK</Text>
          <Text style={[styles.logoTextSub, { color: theme.onAccent }]}>TV</Text>
        </View>
        <View style={styles.liveDotWrap}>
          <View style={styles.liveDot} />
          <Text style={styles.liveText}>TV DIRECT</Text>
        </View>
      </View>

      {/* ── NAVIGATION PRINCIPALE TV (ORDRE COHÉRENT) ── */}
      <View style={styles.navGroup}>
        <SidebarItem
          icon="home-outline"
          iconActive="home"
          label="Accueil"
          isActive={activeTab === 'home'}
          onPress={() => onSelectTab('home')}
        />
        <SidebarItem
          icon="tv-outline"
          iconActive="tv"
          label="Direct TV"
          isActive={activeTab === 'tv'}
          onPress={() => onSelectTab('tv')}
        />
        <SidebarItem
          icon="football-outline"
          iconActive="football"
          label="Sports"
          isActive={activeTab === 'sport'}
          onPress={() => onSelectTab('sport')}
        />
        <SidebarItem
          icon="film-outline"
          iconActive="film"
          label="Films & Séries"
          isActive={activeTab === 'films'}
          onPress={() => onSelectTab('films')}
        />
        <SidebarItem
          icon="star-outline"
          iconActive="star"
          label="Favoris"
          isActive={activeTab === 'favoris'}
          onPress={() => onSelectTab('favoris')}
        />
        <SidebarItem
          icon="search-outline"
          iconActive="search"
          label="Recherche"
          isActive={activeTab === 'search'}
          onPress={() => onSelectTab('search')}
        />
      </View>

      {/* ── FOOTER : MON COMPTE / STATUT ── */}
      <View style={[styles.footerSection, { borderTopColor: NUVIO_TOKENS.borderSubtle }]}>
        <SidebarItem
          icon={isRegistered ? 'ribbon-outline' : 'person-circle-outline'}
          iconActive={isRegistered ? 'ribbon' : 'person-circle'}
          label={displayAccount}
          subtitle={isRegistered ? 'Abonnement actif' : 'Connexion gratuite'}
          statusColor={isRegistered ? NUVIO_TOKENS.success : NUVIO_TOKENS.warning}
          isActive={activeTab === 'account'}
          onPress={() => onSelectTab('account')}
        />
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    width: 194,
    borderRightWidth: 0.75,
    flexDirection: 'column',
    justifyContent: 'space-between',
    paddingVertical: 18,
    paddingHorizontal: 12,
    zIndex: 50,
  },
  brandSection: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
    marginBottom: 18,
  },
  logoBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: NUVIO_TOKENS.radius.pill,
  },
  logoTextBold: {
    fontSize: 13.5,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  logoTextSub: {
    fontSize: 12,
    fontWeight: '600',
    marginLeft: 2,
    opacity: 0.85,
  },
  liveDotWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: NUVIO_TOKENS.success,
  },
  liveText: {
    color: NUVIO_TOKENS.success,
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  navGroup: {
    flex: 1,
    justifyContent: 'center',
    gap: 6,
  },
  navItem: {
    width: '100%',
    minHeight: 46,
    borderRadius: NUVIO_TOKENS.radius.button,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: 'transparent',
    position: 'relative',
    gap: 11,
  },
  navItemPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
  activeRailPill: {
    position: 'absolute',
    left: 2,
    top: 10,
    bottom: 10,
    width: 3.5,
    borderRadius: 2,
  },
  iconWrap: {
    width: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  labelCol: {
    flex: 1,
    minWidth: 0,
  },
  navLabel: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 13.5,
    fontWeight: '600',
  },
  navSub: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 10.5,
    fontWeight: '500',
    marginTop: 1,
  },
  footerSection: {
    borderTopWidth: 0.75,
    paddingTop: 12,
    marginTop: 8,
  },
});
