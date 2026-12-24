// ═══════════════════════════════════════════════════════════════
// BOKK TV — Barre Latérale Smart TV & Grand Écran (Style YouTube TV)
// Navigation à la télécommande : liste scrollable sans aucun chevauchement
// haut/bas quelle que soit la hauteur TV, boutons rectangles arrondis
// avec état focus blanc très lisible à 3 mètres.
// ═══════════════════════════════════════════════════════════════

import React, { useState, memo } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Pressable,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Subscriber } from '../services/firebase';
import { NUVIO_TOKENS, useNuvioTheme } from '../constants/nuvioTheme';

export type NavTabId = 'home' | 'matches' | 'tv' | 'sport' | 'films' | 'favoris' | 'search' | 'account';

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
  const [isFocused, setIsFocused] = useState(false);

  const iconColor = isFocused
    ? '#0F0F0F'
    : isActive
    ? '#F1F1F1'
    : statusColor || NUVIO_TOKENS.textSecondary;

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
        isActive && styles.navItemActive,
        isFocused && styles.navItemFocused,
        pressed && styles.navItemPressed,
      ]}
    >
      {isActive && !isFocused && <View style={styles.activeRailBar} />}

      <View style={styles.iconWrap}>
        <Ionicons
          name={isActive || isFocused ? iconActive : icon}
          size={19}
          color={iconColor}
        />
      </View>

      <View style={styles.labelCol}>
        <Text
          style={[
            styles.navLabel,
            isActive && styles.navLabelActive,
            isFocused && styles.navLabelFocused,
          ]}
          numberOfLines={1}
        >
          {label}
        </Text>
        {!!subtitle && (
          <Text
            style={[
              styles.navSub,
              isFocused ? { color: '#333333' } : statusColor ? { color: statusColor } : null,
            ]}
            numberOfLines={1}
          >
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
        {
          backgroundColor: theme.amoledMode ? '#000000' : '#141414',
          borderRightColor: NUVIO_TOKENS.borderSubtle,
        },
      ]}
    >
      {/* ── IDENTITÉ BOKK TV ── */}
      <View style={styles.brandSection}>
        <View style={styles.brandRow}>
          <View style={styles.brandRedBox}>
            <Text style={styles.logoTextBold}>BOKK</Text>
          </View>
          <Text style={styles.logoTextSub}>TV</Text>
        </View>
        <View style={styles.liveDotWrap}>
          <View style={styles.liveDot} />
          <Text style={styles.liveText}>DIRECT</Text>
        </View>
      </View>

      {/* ── NAVIGATION PRINCIPALE SCROLLABLE (AUCUNE SUPERPOSITION SUR PETITE TV) ── */}
      <ScrollView
        style={styles.navScroll}
        contentContainerStyle={styles.navGroupContent}
        showsVerticalScrollIndicator={false}
      >
        <SidebarItem
          icon="home-outline"
          iconActive="home"
          label="Accueil"
          isActive={activeTab === 'home'}
          onPress={() => onSelectTab('home')}
        />
        <SidebarItem
          icon="radio-outline"
          iconActive="radio"
          label="Matchs Direct"
          statusColor={NUVIO_TOKENS.brandRed}
          isActive={activeTab === 'matches'}
          onPress={() => onSelectTab('matches')}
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
      </ScrollView>

      {/* ── FOOTER ANCRÉ EN BAS SANS COLLISION ── */}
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
    width: 202,
    borderRightWidth: 1,
    flexDirection: 'column',
    paddingTop: 14,
    paddingBottom: 12,
    paddingHorizontal: 10,
    zIndex: 50,
  },
  brandSection: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
    paddingBottom: 12,
    flexShrink: 0,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  brandRedBox: {
    backgroundColor: NUVIO_TOKENS.brandRed,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  logoTextBold: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  logoTextSub: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  liveDotWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#222222',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  liveDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: NUVIO_TOKENS.brandRed,
  },
  liveText: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  navScroll: {
    flex: 1,
    minHeight: 0,
  },
  navGroupContent: {
    gap: 4,
    paddingVertical: 4,
  },
  navItem: {
    width: '100%',
    minHeight: 42,
    borderRadius: NUVIO_TOKENS.radius.navItem,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 11,
    paddingVertical: 8,
    position: 'relative',
    gap: 10,
  },
  navItemActive: {
    backgroundColor: '#262626',
  },
  navItemFocused: {
    backgroundColor: '#F1F1F1',
    transform: [{ scale: 1.02 }],
    zIndex: 10,
  },
  navItemPressed: {
    opacity: 0.85,
  },
  activeRailBar: {
    position: 'absolute',
    left: 2,
    top: 9,
    bottom: 9,
    width: 3,
    borderRadius: 2,
    backgroundColor: NUVIO_TOKENS.brandRed,
  },
  iconWrap: {
    width: 22,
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
  navLabelActive: {
    color: NUVIO_TOKENS.textPrimary,
    fontWeight: '700',
  },
  navLabelFocused: {
    color: '#0F0F0F',
    fontWeight: '700',
  },
  navSub: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 10.5,
    fontWeight: '500',
    marginTop: 1,
  },
  footerSection: {
    borderTopWidth: 1,
    paddingTop: 10,
    marginTop: 6,
    flexShrink: 0,
  },
});
