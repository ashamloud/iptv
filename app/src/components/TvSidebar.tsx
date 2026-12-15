// ═══════════════════════════════════════════════════════════════
// BOKK TV — Sidebar de Navigation Latérale pour Smart TV & Grand Écran
// Navigation D-Pad ultra-fluide, indicateurs de focus lumineux & accès direct
// ═══════════════════════════════════════════════════════════════

import React, { useState, memo } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Pressable,
  Platform
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Subscriber } from '../services/firebase';
import { NUVIO_TOKENS, useNuvioTheme } from '../constants/nuvioTheme';

interface TvSidebarProps {
  activeTab: 'home' | 'tv' | 'sport' | 'films' | 'favoris' | 'account';
  onSelectTab: (tab: 'home' | 'tv' | 'sport' | 'films' | 'favoris' | 'account') => void;
  onOpenAccount: () => void;
  isRegistered: boolean;
  subscriber: Subscriber | null;
  accountLabel?: string;
  isSearchOpen: boolean;
  onToggleSearch: () => void;
}

interface SidebarItemProps {
  icon: keyof typeof Ionicons.glyphMap;
  iconActive: keyof typeof Ionicons.glyphMap;
  label: string;
  isActive: boolean;
  onPress: () => void;
  badge?: string;
  badgeColor?: string;
  isVip?: boolean;
}

function SidebarItem({
  icon,
  iconActive,
  label,
  isActive,
  onPress,
  badge,
  badgeColor = '#e50914',
  isVip = false
}: SidebarItemProps) {
  const { theme } = useNuvioTheme();
  const [isFocused, setIsFocused] = useState(false);

  return (
    <Pressable
      focusable={true}
      accessible={true}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
      onPress={onPress}
      style={({ pressed }) => [
        styles.navItem,
        isActive && { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder },
        isFocused && { backgroundColor: theme.focusBackground, borderColor: theme.focusRing, transform: [{ scale: 1.06 }], zIndex: 10 },
        pressed && styles.navItemPressed
      ]}
    >
      <View style={[styles.iconWrap, isFocused && styles.iconWrapFocused, isActive && styles.iconWrapActive]}>
        <Ionicons
          name={isActive ? iconActive : icon}
          size={21}
          color={isFocused ? theme.focusRing : isActive ? theme.accent : isVip ? NUVIO_TOKENS.success : NUVIO_TOKENS.textMuted}
        />
        {badge ? (
          <View style={[styles.badgeDot, { backgroundColor: badgeColor }]} />
        ) : null}
      </View>
      <Text
        style={[
          styles.navLabel,
          isActive && styles.navLabelActive,
          isFocused && styles.navLabelFocused
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
      {isFocused && <View style={[styles.focusIndicatorBar, { backgroundColor: theme.focusRing }]} />}
    </Pressable>
  );
}

export const TvSidebar = memo(function TvSidebar({
  activeTab,
  onSelectTab,
  onOpenAccount,
  isRegistered,
  subscriber,
  accountLabel,
  isSearchOpen,
  onToggleSearch
}: TvSidebarProps) {
  const { theme } = useNuvioTheme();
  return (
    <View style={[styles.container, { backgroundColor: theme.surface, borderRightColor: NUVIO_TOKENS.borderDefault }]}>
      {/* ── LOGO BOKK TV EN HAUT DU RAIL ── */}
      <View style={styles.logoSection}>
        <View style={[styles.logoBadge, { backgroundColor: theme.accent }]}>
          <Text style={[styles.logoTextBold, { color: theme.onAccent }]}>BOKK</Text>
          <Text style={[styles.logoTextSub, { color: theme.onAccent, opacity: 0.78 }]}>TV</Text>
        </View>
        <View style={styles.liveDotWrap}>
          <View style={styles.liveDot} />
          <Text style={styles.liveText}>DIRECT</Text>
        </View>
      </View>

      {/* ── LISTE DES ÉLÉMENTS DE NAVIGATION VERTICALE ── */}
      <View style={styles.navGroup}>
        <SidebarItem
          icon="home-outline"
          iconActive="home"
          label="Accueil"
          isActive={activeTab === 'home' && !isSearchOpen}
          onPress={() => onSelectTab('home')}
        />

        <SidebarItem
          icon="tv-outline"
          iconActive="tv"
          label="Direct TV"
          isActive={activeTab === 'tv' && !isSearchOpen}
          onPress={() => onSelectTab('tv')}
        />

        <SidebarItem
          icon="football-outline"
          iconActive="football"
          label="Sports"
          isActive={activeTab === 'sport' && !isSearchOpen}
          onPress={() => onSelectTab('sport')}
        />

        <SidebarItem
          icon="film-outline"
          iconActive="film"
          label="Films & Séries"
          isActive={activeTab === 'films' && !isSearchOpen}
          onPress={() => onSelectTab('films')}
        />

        <SidebarItem
          icon="star-outline"
          iconActive="star"
          label="Favoris"
          isActive={activeTab === 'favoris' && !isSearchOpen}
          onPress={() => onSelectTab('favoris')}
        />

        <SidebarItem
          icon="search-outline"
          iconActive="search"
          label="Recherche"
          isActive={isSearchOpen}
          onPress={onToggleSearch}
        />
      </View>

      {/* ── FOOTER : MON COMPTE / ID (VRAIE PAGE DÉDIÉE) ── */}
      <View style={styles.footerSection}>
        <SidebarItem
          icon="person-circle-outline"
          iconActive="person-circle"
          label={accountLabel || (subscriber ? subscriber.prenom || 'Mon Compte' : 'Mon Compte')}
          isActive={activeTab === 'account'}
          onPress={onOpenAccount}
          isVip={isRegistered}
          badge={isRegistered ? 'OK' : undefined}
          badgeColor="#66BB6A"
        />
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    width: 96,
    backgroundColor: '#1A1A1A',
    borderRightWidth: 0.75,
    borderRightColor: NUVIO_TOKENS.borderDefault,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 18,
    zIndex: 50,
  },
  logoSection: {
    alignItems: 'center',
    marginBottom: 20,
  },
  logoBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F5F5F5',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: NUVIO_TOKENS.radius.pill,
  },
  logoTextBold: {
    color: '#111111',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  logoTextSub: {
    color: '#111111',
    fontSize: 11,
    fontWeight: '600',
    marginLeft: 2,
  },
  liveDotWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
    gap: 4,
  },
  liveDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: NUVIO_TOKENS.success,
  },
  liveText: {
    color: NUVIO_TOKENS.success,
    fontSize: 8.5,
    fontWeight: '600',
    letterSpacing: 0.8,
  },
  navGroup: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  navItem: {
    width: 82,
    height: 62,
    borderRadius: NUVIO_TOKENS.radius.navItem,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: 'transparent',
    position: 'relative',
    marginVertical: 2,
  },
  navItemActive: {
    backgroundColor: NUVIO_TOKENS.selected,
  },
  navItemFocused: {
    borderWidth: 2,
    zIndex: 10,
  },
  navItemPressed: {
    transform: [{ scale: 0.96 }],
  },
  iconWrap: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  iconWrapActive: {
    // Styling optionnel
  },
  iconWrapFocused: {
    // Styling optionnel
  },
  badgeDot: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  navLabel: {
    color: '#94a3b8',
    fontSize: 10,
    fontWeight: '600',
    marginTop: 3,
    textAlign: 'center',
  },
  navLabelActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
  navLabelFocused: {
    color: '#ffffff',
    fontWeight: '900',
  },
  focusIndicatorBar: {
    position: 'absolute',
    left: 0,
    top: 14,
    bottom: 14,
    width: 4,
    backgroundColor: '#38bdf8',
    borderTopRightRadius: 3,
    borderBottomRightRadius: 3,
  },
  footerSection: {
    width: '100%',
    alignItems: 'center',
    marginTop: 10,
  },
});

