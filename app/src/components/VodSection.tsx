// ═══════════════════════════════════════════════════════════════
// BOKK TV — Section VOD (Films & Séries)
// Style Nuvio : Dark Cinema + Glassmorphism Discret + Card Depth
// ═══════════════════════════════════════════════════════════════

import React, { useState, useMemo, useEffect, memo } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  Pressable,
  useWindowDimensions,
} from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import allVodItems, { VodItem, VOD_CATEGORIES } from '../data/vod';
import { Channel } from '../data/channels';
import { NUVIO_TOKENS, hexToRgba, useNuvioTheme } from '../constants/nuvioTheme';
import { NuvioCardDepth } from './NuvioEffects';
import { BokkPressable, BokkStateCard } from './BokkUi';

interface VodSectionProps {
  channels: Channel[];
  onPlayChannel: (channel: Channel) => void;
  onPlayVod: (vod: VodItem) => void;
  onNavigateToTv: () => void;
  onRegisterBackHandler?: (fn: (() => boolean) | null) => void;
  isTvMode?: boolean;
}

const STREAMING_PLATFORMS = [
  { key: 'netflix', name: 'NETFLIX', sub: 'Films & Séries', color: '#E50914', bg: '#1B1113', wordmarkStyle: 'netflix' },
  { key: 'prime', name: 'prime video', sub: 'Amazon Originals', color: '#00A8E1', bg: '#0F1924', wordmarkStyle: 'prime' },
  { key: 'disney', name: 'Disney+', sub: 'Marvel • Pixar', color: '#3185F5', bg: '#0E1729', wordmarkStyle: 'disney' },
  { key: 'apple', name: 'TV+', sub: 'Apple Originals', color: '#F5F7F8', bg: '#18191B', wordmarkStyle: 'apple' },
  { key: 'hbo', name: 'HBO MAX', sub: 'Séries Cultes', color: '#B75AFF', bg: '#171124', wordmarkStyle: 'hbo' },
  { key: 'm3u_vod', name: 'Ajouts M3U', sub: 'Admin Cloud', color: '#38BDF8', bg: '#0F1C24', wordmarkStyle: 'default' },
  { key: 'series', name: 'Séries TV', sub: 'Catalogue complet', color: '#42A5F5', bg: '#131A24', wordmarkStyle: 'default' },
  { key: 'recents', name: 'Nouveautés', sub: 'Récents & 4K', color: '#FFC857', bg: '#1E1A12', wordmarkStyle: 'default' },
  { key: 'animation', name: 'Animation', sub: 'Anime & Famille', color: '#EC70A9', bg: '#21141C', wordmarkStyle: 'default' },
];

function isVodChannelEntry(ch: Channel): boolean {
  const cat = String(ch.category || '').toLowerCase();
  const grp = String(ch.group || '').toLowerCase();
  const url = String(ch.url || '').toLowerCase().split('?')[0];
  const isM3u = Boolean(ch.isM3u || String(ch.id || '').startsWith('m3u_'));
  if (!isM3u && cat !== 'cinema') return false;
  return (
    cat === 'cinema' ||
    /\.(mp4|mkv|avi|mov|m4v|webm)$/.test(url) ||
    url.includes('/movie/') ||
    url.includes('/series/') ||
    /(film|movie|cinema|cinéma|vod|serie|série|netflix|disney|prime|apple|hbo)/i.test(grp)
  );
}

function mapChannelToVodItem(ch: Channel): VodItem {
  const grp = String(ch.group || '').toLowerCase();
  let catKey = 'm3u_vod';
  let catLabel = ch.playlistName || ch.group || 'Ajouts M3U';
  if (grp.includes('netflix')) { catKey = 'netflix'; catLabel = 'Netflix'; }
  else if (grp.includes('disney')) { catKey = 'disney'; catLabel = 'Disney+'; }
  else if (grp.includes('prime') || grp.includes('amazon')) { catKey = 'prime'; catLabel = 'Prime Video'; }
  else if (grp.includes('apple')) { catKey = 'apple'; catLabel = 'Apple TV+'; }
  else if (grp.includes('hbo') || grp.includes('max')) { catKey = 'hbo'; catLabel = 'HBO Max'; }
  else if (grp.includes('serie') || grp.includes('série')) { catKey = 'series'; catLabel = 'Séries'; }
  else if (grp.includes('anim') || grp.includes('kid')) { catKey = 'animation'; catLabel = 'Animation'; }

  const fallbackBackdrop = ch.logo && ch.logo.startsWith('http')
    ? ch.logo
    : 'https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=800&q=80';
  return {
    id: `m3uvod_${ch.id}`,
    title: ch.name,
    category: catKey,
    categoryLabel: catLabel,
    type: catKey === 'series' ? 'serie' : 'film',
    poster: fallbackBackdrop,
    backdrop: fallbackBackdrop,
    year: '',
    quality: ch.badge === '4K' ? '4K' : 'HD',
    url: ch.url,
    group: ch.group || ch.playlistName || 'M3U Cloud',
  };
}

interface VodPosterCardProps {
  item: VodItem;
  cardWidth: number;
  cardHeight: number;
  isFocused: boolean;
  badgeLabel?: string;
  onFocus: () => void;
  onBlur: () => void;
  onPress: () => void;
  focusRingColor: string;
}

const VodPosterCard = memo(function VodPosterCard({
  item,
  cardWidth,
  cardHeight,
  isFocused,
  badgeLabel,
  onFocus,
  onBlur,
  onPress,
  focusRingColor,
}: VodPosterCardProps) {
  return (
    <Pressable
      focusable={true}
      accessible={true}
      onFocus={onFocus}
      onBlur={onBlur}
      onPress={onPress}
      style={({ pressed }) => [
        styles.posterWrap,
        { width: cardWidth },
        isFocused && { transform: [{ scale: 1.04 }] },
        pressed && { opacity: 0.85 },
      ]}
    >
      <View
        style={[
          styles.posterCard,
          { width: cardWidth, height: cardHeight },
          isFocused && { borderColor: focusRingColor, borderWidth: 2 },
        ]}
      >
        <Image
          source={{ uri: item.poster }}
          style={styles.posterImage}
          contentFit="cover"
          transition={200}
        />
        <NuvioCardDepth radius={NUVIO_TOKENS.radius.poster} />

        <View style={styles.badgeTopRow}>
          <View style={styles.qualityBadge}>
            <Text style={styles.qualityText}>{badgeLabel || item.quality || 'HD'}</Text>
          </View>
          {typeof item.rating === 'number' && item.rating > 0 && (
            <View style={styles.ratingBadge}>
              <Text style={styles.ratingText}>★ {item.rating}</Text>
            </View>
          )}
        </View>
      </View>

      {/* Titre (14sp) + Année réelle si disponible */}
      <View style={styles.posterMetaBelow}>
        <Text style={styles.posterTitleBelow} numberOfLines={1}>
          {item.title}
        </Text>
        {!!item.year && (
          <Text style={styles.posterYearBelow} numberOfLines={1}>
            {item.year}
          </Text>
        )}
      </View>
    </Pressable>
  );
});

export const VodSection = memo(function VodSection({
  channels,
  onPlayVod,
  onNavigateToTv,
  onRegisterBackHandler,
  isTvMode = false,
}: VodSectionProps) {
  const { height } = useWindowDimensions();
  const { theme } = useNuvioTheme();
  const [selectedCategory, setSelectedCategory] = useState<string>('tous');
  const [heroIndex, setHeroIndex] = useState<number>(0);
  const [focusedBtn, setFocusedBtn] = useState<'play' | 'info' | null>(null);
  const [focusedCardId, setFocusedCardId] = useState<string | null>(null);
  const [focusedCatKey, setFocusedCatKey] = useState<string | null>(null);
  const [selectedVodForModal, setSelectedVodForModal] = useState<VodItem | null>(null);

  // Bouton Retour matériel / télécommande : ferme d'abord la fiche film/série ou le filtre catégorie
  useEffect(() => {
    if (!onRegisterBackHandler) return;
    const handleSubBack = () => {
      if (selectedVodForModal) {
        setSelectedVodForModal(null);
        return true;
      }
      if (selectedCategory !== 'tous') {
        setSelectedCategory('tous');
        return true;
      }
      return false;
    };
    onRegisterBackHandler(handleSubBack);
    return () => onRegisterBackHandler(null);
  }, [onRegisterBackHandler, selectedVodForModal, selectedCategory]);

  // Fusionner les films/séries des playlists M3U Cloud de l'admin EN PREMIER avec le catalogue VOD statique
  const m3uVodItems = useMemo(() => {
    const out: VodItem[] = [];
    const seen = new Set<string>();
    for (const ch of channels || []) {
      if (!ch || !ch.name || !ch.url) continue;
      if (!isVodChannelEntry(ch)) continue;
      const isCloudM3u = Boolean(ch.isM3u || String(ch.id || '').startsWith('m3u_'));
      if (!isCloudM3u) continue;
      const k = `${ch.name.toLowerCase()}__${ch.url}`;
      if (!seen.has(k)) {
        seen.add(k);
        out.push(mapChannelToVodItem(ch));
      }
    }
    return out.slice(0, 300);
  }, [channels]);

  const combinedVodItems = useMemo(() => {
    return m3uVodItems.length > 0 ? [...m3uVodItems, ...allVodItems] : allVodItems;
  }, [m3uVodItems]);

  const heroItems = useMemo(() => {
    const picks = combinedVodItems.filter(
      (v) => v.poster && v.poster.startsWith('http') && v.title.length > 3
    );
    return picks.slice(0, 8);
  }, [combinedVodItems]);

  const currentHero = heroItems[heroIndex] || heroItems[0];

  // Défilement automatique du Hero toutes les 8 secondes (Nuvio HomeHeroSection)
  useEffect(() => {
    if (selectedCategory !== 'tous' || selectedVodForModal || heroItems.length <= 1) return;
    const timer = setInterval(() => {
      setHeroIndex((prev) => (prev + 1) % heroItems.length);
    }, 8000);
    return () => clearInterval(timer);
  }, [selectedCategory, selectedVodForModal, heroItems.length]);

  const recentMovies = useMemo(() => combinedVodItems.filter((v) => v.category === 'recents').slice(0, 25), [combinedVodItems]);
  const netflixItems = useMemo(() => combinedVodItems.filter((v) => v.category === 'netflix').slice(0, 25), [combinedVodItems]);
  const disneyItems = useMemo(() => combinedVodItems.filter((v) => v.category === 'disney').slice(0, 25), [combinedVodItems]);
  const primeItems = useMemo(() => combinedVodItems.filter((v) => v.category === 'prime').slice(0, 25), [combinedVodItems]);
  const seriesItems = useMemo(() => combinedVodItems.filter((v) => v.category === 'series').slice(0, 25), [combinedVodItems]);

  const filteredCategoryItems = useMemo(() => {
    if (selectedCategory === 'tous') return null;
    if (selectedCategory === 'm3u_vod') return m3uVodItems.slice(0, 150);
    return combinedVodItems.filter((v) => v.category === selectedCategory).slice(0, 120);
  }, [selectedCategory, combinedVodItems, m3uVodItems]);

  // Formats Nuvio : Portrait 126x189 (ratio 0.675, rayon 12dp)
  const cardWidth = isTvMode ? 144 : 126;
  const cardHeight = isTvMode ? 216 : 189;
  const platformCardWidth = isTvMode ? 176 : 146;
  const platformCardHeight = isTvMode ? 90 : 76;
  const heroHeight = isTvMode ? 320 : Math.min(Math.max(Math.round(height * 0.56), 360), 540);

  const railConfigs = useMemo(() => {
    const rails = [
      ...(m3uVodItems.length > 0
        ? [{ key: 'm3u_vod', title: `Ajouts Admin M3U (${m3uVodItems.length})`, items: m3uVodItems.slice(0, 25), badge: 'M3U' }]
        : []),
      { key: 'recents', title: 'Films Récents & Populaires', items: recentMovies, badge: undefined },
      { key: 'netflix', title: 'Netflix Exclusivités', items: netflixItems, badge: undefined },
      { key: 'disney', title: 'Disney+ & Marvel', items: disneyItems, badge: undefined },
      { key: 'prime', title: 'Prime Video & Action', items: primeItems, badge: undefined },
      { key: 'series', title: 'Séries Incontournables', items: seriesItems, badge: 'SÉRIE' },
    ];
    return rails;
  }, [m3uVodItems, recentMovies, netflixItems, disneyItems, primeItems, seriesItems]);

  if (selectedVodForModal) {
    const detailItem = selectedVodForModal;
    return (
      <ScrollView
        style={[styles.container, { backgroundColor: theme.background }]}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: isTvMode ? 48 : 112 }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.detailBackdropBox, { height: isTvMode ? 300 : 240 }]}>
          <Image
            source={{ uri: detailItem.backdrop || detailItem.poster }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
          />
          <LinearGradient
            colors={['rgba(0,0,0,0.45)', theme.background]}
            style={StyleSheet.absoluteFill}
          />
          <BokkPressable
            onPress={() => setSelectedVodForModal(null)}
            style={[
              styles.detailBackBtn,
              { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderDefault },
            ]}
            accessibilityLabel="Revenir à la liste Films et Séries"
          >
            <Ionicons name="chevron-back" size={20} color={NUVIO_TOKENS.textPrimary} />
            <Text style={styles.detailBackText}>Retour</Text>
          </BokkPressable>
        </View>

        <View style={styles.detailBody}>
          <Text style={styles.modalTitle}>{detailItem.title}</Text>
          <View style={styles.modalMetaRow}>
            {!!detailItem.year && <Text style={styles.modalYear}>{detailItem.year}</Text>}
            <Text style={styles.modalCategory}>
              {detailItem.year ? '• ' : ''}{detailItem.categoryLabel}
            </Text>
            {typeof detailItem.rating === 'number' && detailItem.rating > 0 && (
              <View style={styles.modalRatingPill}>
                <Ionicons name="star" size={11} color={NUVIO_TOKENS.warning} />
                <Text style={styles.modalRatingText}>{detailItem.rating}</Text>
              </View>
            )}
            <View style={[styles.modalQualityPill, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
              <Text style={[styles.modalQualityText, { color: theme.accent }]}>
                {detailItem.quality || 'HD'}
              </Text>
            </View>
          </View>

          {!!detailItem.synopsis ? (
            <Text style={styles.modalSynopsis}>{detailItem.synopsis}</Text>
          ) : (
            <Text style={styles.modalSynopsis}>
              Source playlist : {detailItem.group || detailItem.categoryLabel} • Format {detailItem.quality || 'HD'}
            </Text>
          )}

          <View style={styles.modalActions}>
            <BokkPressable
              hasTVPreferredFocus={isTvMode}
              style={[
                styles.modalPlayBtn,
                { backgroundColor: theme.accent, borderColor: theme.accent },
              ]}
              onPress={() => {
                setSelectedVodForModal(null);
                onPlayVod(detailItem);
              }}
            >
              <Ionicons name="play" size={18} color={theme.onAccent} />
              <Text style={[styles.modalPlayText, { color: theme.onAccent }]}>
                Lancer la lecture
              </Text>
            </BokkPressable>
          </View>
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.background }]}
      contentContainerStyle={[styles.scrollContent, { paddingBottom: isTvMode ? 40 : 112 }]}
      showsVerticalScrollIndicator={false}
    >
      {/* ── BARRE DE CATÉGORIES EN PILULES 999dp ── */}
      <View style={[styles.catBarWrapper, { borderBottomColor: NUVIO_TOKENS.borderSubtle }]}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.catBarScroll}
        >
          {VOD_CATEGORIES.map((cat) => {
            const isSelected = selectedCategory === cat.key;
            const isCatFocused = focusedCatKey === cat.key;
            return (
              <Pressable
                key={cat.key}
                focusable={true}
                accessible={true}
                onFocus={() => setFocusedCatKey(cat.key)}
                onBlur={() => setFocusedCatKey((p) => (p === cat.key ? null : p))}
                onPress={() => setSelectedCategory(cat.key)}
                style={({ pressed }) => [
                  styles.catPill,
                  { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderDefault },
                  isSelected && { backgroundColor: theme.accent, borderColor: theme.accent },
                  isCatFocused && {
                    borderColor: theme.focusRing,
                    borderWidth: 2,
                    backgroundColor: theme.focusBackground,
                    transform: [{ scale: 1.04 }],
                  },
                  pressed && { opacity: 0.8 },
                ]}
              >
                <Text
                  style={[
                    styles.catPillText,
                    isSelected && { color: theme.onAccent, fontWeight: '700' },
                    isCatFocused && { color: NUVIO_TOKENS.textPrimary, fontWeight: '700' },
                  ]}
                >
                  {cat.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* ── VUE 1 : GRILLE CATÉGORIE FILTRÉE ── */}
      {filteredCategoryItems ? (
        <View style={styles.filteredSection}>
          <View style={styles.filteredHeaderRow}>
            <Text style={styles.sectionTitle}>
              {VOD_CATEGORIES.find((c) => c.key === selectedCategory)?.label || 'Sélection'}
            </Text>
            <BokkPressable
              onPress={() => setSelectedCategory('tous')}
              style={[styles.resetFilterBtn, { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderDefault }]}
            >
              <Text style={styles.resetFilterText}>← Tous les films</Text>
            </BokkPressable>
          </View>

          {filteredCategoryItems.length === 0 ? (
            <BokkStateCard
              icon="film-outline"
              title="Aucun titre dans cette catégorie"
              description="Aucun film ou série n'est disponible ici pour le moment."
              actionLabel="Voir tout le catalogue"
              onActionPress={() => setSelectedCategory('tous')}
              secondaryLabel="Aller au Direct TV"
              onSecondaryPress={onNavigateToTv}
              hasTVPreferredFocus={isTvMode}
            />
          ) : (
            <View style={styles.gridContainer}>
              {filteredCategoryItems.map((item) => (
                <VodPosterCard
                  key={item.id}
                  item={item}
                  cardWidth={cardWidth}
                  cardHeight={cardHeight}
                  isFocused={focusedCardId === item.id}
                  focusRingColor={theme.focusRing}
                  onFocus={() => setFocusedCardId(item.id)}
                  onBlur={() => setFocusedCardId(null)}
                  onPress={() => onPlayVod(item)}
                />
              ))}
            </View>
          )}
        </View>
      ) : (
        /* ── VUE 2 : MODE NUVIO HOME (Hero Cinema + Rails Horizontaux) ── */
        <>
          {currentHero && (
            <View style={[styles.heroContainer, { height: heroHeight }]}>
              <Image
                source={{ uri: currentHero.backdrop || currentHero.poster }}
                style={[StyleSheet.absoluteFill, { transform: [{ scale: 1.08 }] }]}
                contentFit="cover"
                transition={350}
              />

              {/* Double fondu Nuvio vers le background du thème */}
              <LinearGradient
                colors={[
                  hexToRgba(theme.background, 0.04),
                  hexToRgba(theme.background, 0.16),
                  hexToRgba(theme.background, 0.45),
                  hexToRgba(theme.background, 0.86),
                ]}
                locations={[0, 0.35, 0.7, 1]}
                style={StyleSheet.absoluteFill}
              />
              <LinearGradient
                colors={['transparent', theme.background]}
                start={{ x: 0.5, y: 0.55 }}
                end={{ x: 0.5, y: 1 }}
                style={StyleSheet.absoluteFill}
              />

              <View style={styles.heroContent}>
                <View style={styles.heroBadgesRow}>
                  <View style={[styles.heroQualityBadge, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
                    <Text style={[styles.heroQualityText, { color: theme.accent }]}>
                      {currentHero.quality || 'HD'}
                    </Text>
                  </View>
                  {typeof currentHero.rating === 'number' && currentHero.rating > 0 && (
                    <View style={styles.heroRatingBadge}>
                      <Ionicons name="star" size={11} color={NUVIO_TOKENS.warning} />
                      <Text style={styles.heroRatingText}>{currentHero.rating}</Text>
                    </View>
                  )}
                  {!!currentHero.year && <Text style={styles.heroYearText}>{currentHero.year}</Text>}
                  <Text style={styles.heroCategoryText}>• {currentHero.categoryLabel}</Text>
                </View>

                <Text style={styles.heroTitle} numberOfLines={2}>
                  {currentHero.title}
                </Text>

                {!!currentHero.synopsis ? (
                  <Text style={styles.heroDesc} numberOfLines={2}>
                    {currentHero.synopsis}
                  </Text>
                ) : (
                  <Text style={styles.heroDesc} numberOfLines={1}>
                    {currentHero.group || currentHero.categoryLabel}
                  </Text>
                )}

                <View style={styles.heroActionsRow}>
                  {/* CTA Pilule inversée Nuvio (#F5F7F8 + #0D0D0D) */}
                  <Pressable
                    focusable={true}
                    accessible={true}
                    hasTVPreferredFocus={isTvMode}
                    onFocus={() => setFocusedBtn('play')}
                    onBlur={() => setFocusedBtn(null)}
                    onPress={() => onPlayVod(currentHero)}
                    style={({ pressed }) => [
                      styles.playBtn,
                      focusedBtn === 'play' && { borderWidth: 2, borderColor: theme.focusRing, transform: [{ scale: 1.04 }] },
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <Ionicons name="play" size={17} color="#0D0D0D" />
                    <Text style={styles.playBtnText}>Regarder</Text>
                  </Pressable>

                  <Pressable
                    focusable={true}
                    accessible={true}
                    onFocus={() => setFocusedBtn('info')}
                    onBlur={() => setFocusedBtn(null)}
                    onPress={() => setSelectedVodForModal(currentHero)}
                    style={({ pressed }) => [
                      styles.infoBtn,
                      focusedBtn === 'info' && { borderColor: theme.focusRing, backgroundColor: theme.focusBackground },
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <Ionicons name="information-circle-outline" size={18} color={NUVIO_TOKENS.textPrimary} />
                    <Text style={styles.infoBtnText}>Détails</Text>
                  </Pressable>

                  {heroItems.length > 1 && (
                    <BokkPressable
                      onPress={() => setHeroIndex((prev) => (prev + 1) % heroItems.length)}
                      style={[styles.heroNextChevron, { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderDefault }]}
                      accessibilityLabel="Film suivant à l'affiche"
                    >
                      <Ionicons name="chevron-forward" size={17} color={NUVIO_TOKENS.textSecondary} />
                    </BokkPressable>
                  )}
                </View>

                {/* Points indicateurs espacés de 8dp */}
                {heroItems.length > 1 && (
                  <View style={styles.heroDotsRow}>
                    {heroItems.map((h, i) => (
                      <BokkPressable
                        key={h.id}
                        onPress={() => setHeroIndex(i)}
                        hitSlop={8}
                        style={[
                          styles.heroDot,
                          i === heroIndex
                            ? { width: 18, backgroundColor: theme.accent, borderColor: theme.accent }
                            : { width: 8, backgroundColor: 'rgba(255,255,255,0.28)', borderColor: 'transparent' },
                        ]}
                        accessibilityLabel={`Afficher le film ${i + 1}`}
                      >
                        <View />
                      </BokkPressable>
                    ))}
                  </View>
                )}
              </View>
            </View>
          )}

          {/* ── RAIL 1 : PLATEFORMES DE STREAMING (Paysage 16:9 Nuvio) ── */}
          <View style={styles.railSection}>
            <View style={styles.railHeaderRow}>
              <Text style={styles.railTitle}>Plateformes</Text>
              <BokkPressable
                onPress={() => setSelectedCategory('tous')}
                style={[styles.railMorePill, { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderDefault }]}
                accessibilityLabel="Toutes les plateformes"
              >
                <Ionicons name="chevron-forward" size={16} color={NUVIO_TOKENS.textSecondary} />
              </BokkPressable>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.railScroll}
            >
              {STREAMING_PLATFORMS.map((item, idx) => {
                const isFocused = focusedCardId === `platform_${idx}`;
                const isSelected = selectedCategory === item.key;
                return (
                  <Pressable
                    key={`platform_${item.key}`}
                    focusable={true}
                    accessible={true}
                    onFocus={() => setFocusedCardId(`platform_${idx}`)}
                    onBlur={() => setFocusedCardId(null)}
                    onPress={() => setSelectedCategory(item.key)}
                    style={({ pressed }) => [
                      styles.liveChannelCard,
                      {
                        width: platformCardWidth,
                        height: platformCardHeight,
                        backgroundColor: item.bg,
                        borderColor: isSelected ? item.color : NUVIO_TOKENS.borderDefault,
                        borderWidth: isSelected ? 1.5 : 0.75,
                      },
                      isFocused && { borderColor: theme.focusRing, borderWidth: 2, transform: [{ scale: 1.03 }] },
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <NuvioCardDepth radius={NUVIO_TOKENS.radius.poster} />
                    <View style={{ alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}>
                      <Text
                        style={{
                          color: item.color,
                          fontSize: item.wordmarkStyle === 'netflix' ? 17 : item.wordmarkStyle === 'hbo' ? 16 : 15,
                          fontWeight: '800',
                          letterSpacing: item.wordmarkStyle === 'netflix' ? 1.4 : item.wordmarkStyle === 'hbo' ? 1.2 : 0.2,
                          textAlign: 'center',
                        }}
                        numberOfLines={1}
                      >
                        {item.wordmarkStyle === 'apple' ? ' TV+' : item.name}
                      </Text>
                      <Text
                        style={{
                          color: NUVIO_TOKENS.textMuted,
                          fontSize: 10.5,
                          fontWeight: '600',
                          marginTop: 3,
                        }}
                        numberOfLines={1}
                      >
                        {item.sub}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          {/* ── RAILS POSTERS PORTRAIT NUVIO ── */}
          {railConfigs.map((rail) => (
            <View key={rail.key} style={styles.railSection}>
              <View style={styles.railHeaderRow}>
                <Text style={styles.railTitle}>{rail.title}</Text>
                <BokkPressable
                  onPress={() => setSelectedCategory(rail.key)}
                  style={[styles.railMorePill, { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderDefault }]}
                  accessibilityLabel={`Tout voir : ${rail.title}`}
                >
                  <Ionicons name="chevron-forward" size={16} color={NUVIO_TOKENS.textSecondary} />
                </BokkPressable>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.railScroll}
              >
                {rail.items.map((item) => (
                  <VodPosterCard
                    key={item.id}
                    item={item}
                    cardWidth={cardWidth}
                    cardHeight={cardHeight}
                    badgeLabel={rail.badge}
                    isFocused={focusedCardId === item.id}
                    focusRingColor={theme.focusRing}
                    onFocus={() => setFocusedCardId(item.id)}
                    onBlur={() => setFocusedCardId(null)}
                    onPress={() => onPlayVod(item)}
                  />
                ))}
              </ScrollView>
            </View>
          ))}
        </>
      )}

    </ScrollView>
  );
});

const styles = StyleSheet.create({
  detailBackdropBox: {
    width: '100%',
    position: 'relative',
    justifyContent: 'flex-start',
  },
  detailBackBtn: {
    marginTop: 14,
    marginLeft: 16,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: NUVIO_TOKENS.radius.pill,
    borderWidth: 1,
  },
  detailBackText: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 13.5,
    fontWeight: '600',
  },
  detailBody: {
    paddingHorizontal: 20,
    paddingTop: 6,
    maxWidth: 740,
    width: '100%',
    alignSelf: 'center',
  },
  container: {
    flex: 1,
    backgroundColor: '#0D0D0D',
  },
  scrollContent: {
    paddingTop: 6,
  },

  catBarWrapper: {
    paddingVertical: 10,
    borderBottomWidth: 0.75,
  },
  catBarScroll: {
    paddingHorizontal: 16,
    gap: 8,
  },
  catPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: NUVIO_TOKENS.radius.pill,
    borderWidth: 0.75,
  },
  catPillText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: NUVIO_TOKENS.textSecondary,
  },

  // ── Hero Banner Nuvio ──
  heroContainer: {
    width: '100%',
    position: 'relative',
    justifyContent: 'flex-end',
    marginBottom: NUVIO_TOKENS.spacing.sectionGap,
    overflow: 'hidden',
  },
  heroContent: {
    paddingHorizontal: 16,
    paddingBottom: 16,
    zIndex: 2,
  },
  heroBadgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  heroQualityBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: NUVIO_TOKENS.radius.pill,
    borderWidth: 0.75,
  },
  heroQualityText: {
    fontSize: 11,
    fontWeight: '600',
  },
  heroRatingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: NUVIO_TOKENS.hover,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: NUVIO_TOKENS.radius.pill,
  },
  heroRatingText: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 11,
    fontWeight: '600',
  },
  heroYearText: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  heroCategoryText: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 12.5,
  },
  heroTitle: {
    fontSize: 32,
    lineHeight: 36,
    fontWeight: '700',
    color: NUVIO_TOKENS.textPrimary,
    letterSpacing: -0.8,
    marginBottom: 6,
  },
  heroDesc: {
    fontSize: 14,
    lineHeight: 20,
    color: NUVIO_TOKENS.textSecondary,
    maxWidth: '92%',
    marginBottom: 16,
  },
  heroActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  playBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: NUVIO_TOKENS.textPrimary,
    paddingHorizontal: 28,
    paddingVertical: 12,
    borderRadius: 40,
  },
  playBtnText: {
    color: '#0D0D0D',
    fontSize: 15,
    fontWeight: '700',
  },
  infoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: NUVIO_TOKENS.hover,
    borderWidth: 0.75,
    borderColor: NUVIO_TOKENS.borderStrong,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 40,
  },
  infoBtnText: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  heroNextChevron: {
    marginLeft: 2,
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 0.75,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroDotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
  },
  heroDot: {
    height: 4,
    borderRadius: 2,
  },

  // ── Rails Horizontaux ──
  railSection: {
    marginBottom: NUVIO_TOKENS.spacing.sectionGap,
  },
  railHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  railTitle: {
    ...NUVIO_TOKENS.type.titleLarge,
    color: NUVIO_TOKENS.textPrimary,
  },
  railMorePill: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 0.75,
    alignItems: 'center',
    justifyContent: 'center',
  },
  railScroll: {
    paddingHorizontal: 16,
    gap: 12,
  },

  liveChannelCard: {
    borderRadius: NUVIO_TOKENS.radius.poster,
    padding: 12,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  liveCardName: {
    fontSize: 13,
    fontWeight: '700',
  },

  // ── Cartes Posters Nuvio ──
  posterWrap: {
    gap: 6,
  },
  posterCard: {
    borderRadius: NUVIO_TOKENS.radius.poster,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: '#1A1A1A',
    borderWidth: 0.75,
    borderColor: NUVIO_TOKENS.borderDefault,
  },
  posterImage: {
    width: '100%',
    height: '100%',
  },
  badgeTopRow: {
    position: 'absolute',
    top: 7,
    left: 7,
    right: 7,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  qualityBadge: {
    backgroundColor: NUVIO_TOKENS.scrimStrong,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  qualityText: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 9.5,
    fontWeight: '600',
  },
  ratingBadge: {
    backgroundColor: NUVIO_TOKENS.scrimStrong,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  ratingText: {
    color: NUVIO_TOKENS.warning,
    fontSize: 9.5,
    fontWeight: '700',
  },
  posterMetaBelow: {
    paddingHorizontal: 2,
  },
  posterTitleBelow: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
  },
  posterYearBelow: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '400',
  },

  // ── Grille filtrée ──
  filteredSection: {
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  filteredHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  sectionTitle: {
    ...NUVIO_TOKENS.type.titleMd,
    color: NUVIO_TOKENS.textPrimary,
  },
  resetFilterBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: NUVIO_TOKENS.radius.pill,
    borderWidth: 0.75,
  },
  resetFilterText: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    justifyContent: 'center',
  },

  // ── Modal Détails Nuvio (Dialog 28dp) ──
  modalBackdrop: {
    flex: 1,
    backgroundColor: NUVIO_TOKENS.scrimStrong,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalCard: {
    width: '100%',
    borderRadius: NUVIO_TOKENS.radius.dialog,
    overflow: 'hidden',
    borderWidth: 0.75,
  },
  modalPosterWrap: {
    height: 195,
    width: '100%',
    position: 'relative',
  },
  modalPoster: {
    width: '100%',
    height: '100%',
  },
  modalCloseBtn: {
    position: 'absolute',
    top: 14,
    right: 14,
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 0.75,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBody: {
    padding: NUVIO_TOKENS.spacing.dialogPadding,
  },
  modalTitle: {
    ...NUVIO_TOKENS.type.titleMd,
    color: NUVIO_TOKENS.textPrimary,
    marginBottom: 8,
  },
  modalMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  modalYear: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  modalCategory: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 13,
  },
  modalRatingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(255, 200, 87, 0.14)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: NUVIO_TOKENS.radius.pill,
  },
  modalRatingText: {
    color: NUVIO_TOKENS.warning,
    fontSize: 11,
    fontWeight: '600',
  },
  modalQualityPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: NUVIO_TOKENS.radius.pill,
    borderWidth: 0.75,
  },
  modalQualityText: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  modalSynopsis: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 20,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
  },
  modalPlayBtn: {
    flex: 1,
    height: 52,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    borderRadius: NUVIO_TOKENS.radius.button,
  },
  modalPlayText: {
    fontSize: 15,
    fontWeight: '700',
  },
});
