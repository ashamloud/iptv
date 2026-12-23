// ═══════════════════════════════════════════════════════════════
// BOKK TV — Application Mobile & Smart TV 100% Native
// Moteur natif : expo-video (ExoPlayer Android / AVPlayer iOS)
// Design Premium : Glassmorphism, Carrousel Hero, Zapping Rapide
// ═══════════════════════════════════════════════════════════════

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  BackHandler,
  Platform,
  useWindowDimensions,
  ActivityIndicator,
  ScrollView,
  Alert,
  Pressable,
  Linking,
  AppState,
  RefreshControl,
  DeviceEventEmitter,
  Animated,
  Easing,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';

import channelsAll, { Channel, CATEGORIES } from '../data/channels';
import { ChannelCard } from '../components/ChannelCard';
import { NativePlayer } from '../components/NativePlayer';
import { AccountModal } from '../components/AccountModal';
import { TvSidebar, NavTabId } from '../components/TvSidebar';
import { MatchHeaderTicker } from '../components/MatchHeaderTicker';
import { VodSection } from '../components/VodSection';
import { HomeDashboard } from '../components/HomeDashboard';
import { BokkPressable, BokkScreenHeader, BokkStateCard } from '../components/BokkUi';
import allVodItems, { VodItem } from '../data/vod';
import { MatchesService, MatchItem } from '../services/matches';
import { StorageService } from '../services/storage';
import { FirebaseService, Subscriber, AdminMessage } from '../services/firebase';
import { AuthService, AuthSessionState, getChannelTier } from '../services/auth';
import { NUVIO_TOKENS, useNuvioTheme } from '../constants/nuvioTheme';
import { NuvioCardDepth, NuvioFloatingNavBar } from '../components/NuvioEffects';

interface CategoryPillProps {
  cat: { key: string; label: string; icon: string };
  isSelected: boolean;
  onSelect: () => void;
}

function CategoryPillItem({ cat, isSelected, onSelect }: CategoryPillProps) {
  const [isFocused, setIsFocused] = useState(false);
  const { theme } = useNuvioTheme();
  return (
    <Pressable
      focusable={true}
      accessible={true}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
      style={({ pressed }) => [
        styles.categoryPill,
        {
          backgroundColor: theme.surface,
          borderColor: NUVIO_TOKENS.borderDefault,
        },
        isSelected && {
          backgroundColor: theme.accent,
          borderColor: theme.accent,
        },
        isFocused && {
          borderColor: theme.focusRing,
          borderWidth: 2,
          backgroundColor: theme.focusBackground,
        },
        pressed && styles.categoryPillPressed
      ]}
      onPress={onSelect}
    >
      <Ionicons
        name={cat.icon as any}
        size={13}
        color={
          isFocused
            ? NUVIO_TOKENS.textPrimary
            : isSelected
            ? theme.onAccent
            : NUVIO_TOKENS.textMuted
        }
        style={styles.catIcon}
      />
      <Text
        style={[
          styles.catText,
          { color: isSelected ? theme.onAccent : NUVIO_TOKENS.textSecondary },
          isSelected && styles.catTextActive,
          isFocused && { color: NUVIO_TOKENS.textPrimary },
        ]}
      >
        {cat.label}
      </Text>
    </Pressable>
  );
}

interface RecentWatchedItemProps {
  channel: Channel;
  hasTVPreferredFocus?: boolean;
  onPress: () => void;
}

function RecentWatchedItem({ channel, hasTVPreferredFocus, onPress }: RecentWatchedItemProps) {
  const [isFocused, setIsFocused] = useState(false);
  const { theme } = useNuvioTheme();
  return (
    <Pressable
      focusable={true}
      accessible={true}
      hasTVPreferredFocus={hasTVPreferredFocus}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
      style={({ pressed }) => [
        styles.recentCard,
        {
          backgroundColor: theme.surfaceCard,
          borderColor: NUVIO_TOKENS.borderDefault,
        },
        isFocused && {
          borderColor: theme.focusRing,
          borderWidth: 2,
          backgroundColor: theme.focusBackground,
        },
        pressed && styles.recentCardPressed
      ]}
      onPress={onPress}
    >
      <NuvioCardDepth radius={NUVIO_TOKENS.radius.compactCard} />
      <View
        style={[
          styles.recentLogoWrap,
          { backgroundColor: theme.surface },
          isFocused && { backgroundColor: theme.focusBackground },
        ]}
      >
        {channel.logo && channel.logo.startsWith('http') ? (
          <Image
            source={{ uri: channel.logo }}
            style={styles.recentLogo}
            contentFit="contain"
            transition={200}
          />
        ) : (
          <Ionicons
            name="tv-outline"
            size={18}
            color={isFocused ? NUVIO_TOKENS.textPrimary : theme.accent}
          />
        )}
      </View>
      <Text
        style={[
          styles.recentName,
          isFocused && { color: NUVIO_TOKENS.textPrimary, fontWeight: '700' },
        ]}
        numberOfLines={1}
      >
        {channel.name}
      </Text>
    </Pressable>
  );
}

function ZappingPillItem({
  channel,
  onSelect
}: {
  channel: Channel;
  onSelect: () => void;
}) {
  const [isFocused, setIsFocused] = useState(false);
  const { theme } = useNuvioTheme();
  return (
    <Pressable
      focusable={true}
      accessible={true}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
      onPress={onSelect}
      style={({ pressed }) => [
        styles.zappingPill,
        {
          backgroundColor: theme.surfaceCard,
          borderColor: NUVIO_TOKENS.borderDefault,
        },
        isFocused && {
          borderColor: theme.focusRing,
          borderWidth: 2,
          backgroundColor: theme.focusBackground,
        },
        pressed && { opacity: 0.8 }
      ]}
    >
      <Ionicons
        name="play"
        size={10}
        color={isFocused ? NUVIO_TOKENS.textPrimary : theme.accent}
      />
      <Text
        style={[
          styles.zappingPillText,
          isFocused && { color: NUVIO_TOKENS.textPrimary, fontWeight: '700' },
        ]}
        numberOfLines={1}
      >
        {channel.name}
      </Text>
    </Pressable>
  );
}

class PlayerErrorBoundary extends React.Component<
  { channelId: string; onClose: () => void; children: React.ReactNode },
  { hasError: boolean; errorMsg: string }
> {
  constructor(props: { channelId: string; onClose: () => void; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }
  static getDerivedStateFromError(error: any) {
    return { hasError: true, errorMsg: error?.message || 'Erreur du lecteur vidéo' };
  }
  componentDidUpdate(prevProps: { channelId: string }) {
    if (this.state.hasError && prevProps.channelId !== this.props.channelId) {
      this.setState({ hasError: false, errorMsg: '' });
    }
  }
  componentDidCatch(error: any) {
    console.warn('[BOKK TV] PlayerErrorBoundary caught:', error);
  }
  render() {
    if (this.state.hasError) {
      return (
        <View style={{ width: '100%', height: 220, backgroundColor: '#0D0D0D', alignItems: 'center', justifyContent: 'center', padding: 20, borderBottomWidth: 1, borderBottomColor: NUVIO_TOKENS.borderDefault }}>
          <Ionicons name="alert-circle" size={32} color={NUVIO_TOKENS.danger} />
          <Text style={{ color: NUVIO_TOKENS.textPrimary, fontWeight: '600', fontSize: 15, marginTop: 8, textAlign: 'center' }}>
            Impossible d'ouvrir ce lecteur sur cet appareil
          </Text>
          <Text style={{ color: NUVIO_TOKENS.textMuted, fontSize: 12, marginTop: 4, textAlign: 'center' }}>
            {this.state.errorMsg}
          </Text>
          <TouchableOpacity
            onPress={() => {
              this.setState({ hasError: false, errorMsg: '' });
              this.props.onClose();
            }}
            style={{ marginTop: 14, backgroundColor: '#F5F5F5', paddingHorizontal: 20, paddingVertical: 10, borderRadius: NUVIO_TOKENS.radius.button }}
          >
            <Text style={{ color: NUVIO_TOKENS.textInverse, fontWeight: '600', fontSize: 13 }}>Fermer</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return this.props.children;
  }
}

export default function NativeBokkApp() {
  const { width, height } = useWindowDimensions();
  const isTvMode = Platform.isTV || (width >= 850 && width > height);
  const { theme } = useNuvioTheme();

  // État lecteur & chaîne active
  const [activeChannel, setActiveChannel] = useState<Channel | null>(null);
  const [isPlayerFullscreen, setIsPlayerFullscreen] = useState<boolean>(false);

  // Vue active de navigation (home=Accueil, tv=Direct TV, sport=Sports, films=Films & Séries, favoris, search=Recherche, account=Mon ID)
  const [activeNavTab, setActiveNavTab] = useState<NavTabId>('home');
  const navHistoryRef = useRef<Array<{ tab: NavTabId; category: string }>>([]);
  const subBackHandlerRef = useRef<(() => boolean) | null>(null);
  const lastRootBackAtRef = useRef<number>(0);
  const [showExitHint, setShowExitHint] = useState<boolean>(false);
  const pageFadeAnim = useRef(new Animated.Value(1)).current;

  // Affichage : Grille moderne ou Liste compacte
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  // Filtres & recherche
  const [selectedCategory, setSelectedCategory] = useState<string>('tous');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
  const [searchInputText, setSearchInputText] = useState<string>('');
  const [isSearchInputFocused, setIsSearchInputFocused] = useState<boolean>(false);
  const [focusedHeaderBtn, setFocusedHeaderBtn] = useState<'view' | 'search' | 'account' | 'ticker' | null>(null);
  const searchDebounceRef = useRef<any>(null);

  const handleSearchTextChange = useCallback((text: string) => {
    setSearchInputText(text);
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = setTimeout(() => {
      setSearchQuery(text);
    }, 200);
  }, []);

  // Données utilisateur, favoris, synchronisation admin & matchs
  const [favorites, setFavorites] = useState<string[]>([]);
  const [subscriber, setSubscriber] = useState<Subscriber | null>(null);
  const [authSession, setAuthSession] = useState<AuthSessionState | null>(null);
  const [disabledIds, setDisabledIds] = useState<string[]>([]);
  const [disabledNames, setDisabledNames] = useState<string[]>([]);
  const [disabledUrls, setDisabledUrls] = useState<string[]>([]);
  const [deletedIds, setDeletedIds] = useState<string[]>([]);
  const [deletedNames, setDeletedNames] = useState<string[]>([]);
  const [deletedUrls, setDeletedUrls] = useState<string[]>([]);
  const [m3uChannels, setM3uChannels] = useState<Channel[]>([]);
  const [matches, setMatches] = useState<MatchItem[]>([]);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isInitLoaded, setIsInitLoaded] = useState<boolean>(false);
  // Ticker matchs : masquable par l'utilisateur (préférence persistée)
  const [showMatchTicker, setShowMatchTicker] = useState<boolean>(true);
  const [focusedMsgOk, setFocusedMsgOk] = useState<boolean>(false);

  const toggleMatchTicker = useCallback(() => {
    setShowMatchTicker((prev) => {
      const next = !prev;
      AsyncStorage.setItem('bokk_show_match_ticker_v1', next ? '1' : '0').catch(() => {});
      return next;
    });
  }, []);

  // Historique des dernières chaînes regardées
  const [lastWatched, setLastWatched] = useState<string[]>([]);

  // État messagerie admin (IDs persistés dans AsyncStorage pour ne plus réapparaître après OK)
  const [adminMessage, setAdminMessage] = useState<AdminMessage | null>(null);
  const seenMsgIds = useRef<Set<string>>(new Set());
  const seenMsgLoadedRef = useRef<boolean>(false);

  const loadSeenMsgIds = useCallback(async () => {
    if (seenMsgLoadedRef.current) return;
    seenMsgLoadedRef.current = true;
    try {
      const raw = await AsyncStorage.getItem('bokk_seen_admin_msgs_v1');
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          arr.forEach((id) => seenMsgIds.current.add(String(id)));
        }
      }
    } catch {}
  }, []);

  const dismissAdminMessage = useCallback(async () => {
    if (adminMessage?.id) {
      seenMsgIds.current.add(adminMessage.id);
      try {
        await AsyncStorage.setItem(
          'bokk_seen_admin_msgs_v1',
          JSON.stringify(Array.from(seenMsgIds.current).slice(-100))
        );
      } catch {}
    }
    setAdminMessage(null);
  }, [adminMessage]);

  const flatListRef = useRef<FlatList>(null);

  // ── Index de focus TV D-Pad pour la grille des chaînes ──
  const tvFocusIndexRef = useRef<number>(0);
  // State pour forcer le re-render de la carte sélectionnée (surbrillance visible)
  const [tvFocusedIndex, setTvFocusedIndex] = useState<number>(-1);

  // ── Prédicat unifié de masquage / suppression (ID + Nom normalisé + URL) ──
  const hiddenSets = useMemo(() => {
    const idSet = new Set<string>([
      ...disabledIds.map((id) => String(id).trim()),
      ...deletedIds.map((id) => String(id).trim()),
    ].filter(Boolean));
    const nameSet = new Set<string>([
      ...disabledNames.map((n) => n.toLowerCase().trim()),
      ...deletedNames.map((n) => n.toLowerCase().trim()),
    ].filter(Boolean));
    const urlSet = new Set<string>([
      ...disabledUrls.map((u) => u.trim()),
      ...deletedUrls.map((u) => u.trim()),
    ].filter(Boolean));
    return { idSet, nameSet, urlSet };
  }, [disabledIds, disabledNames, disabledUrls, deletedIds, deletedNames, deletedUrls]);

  const isChannelBlocked = useCallback(
    (ch: Channel | null | undefined) => {
      if (!ch) return false;
      if (hiddenSets.idSet.has(String(ch.id).trim())) return true;
      if (ch.name && hiddenSets.nameSet.has(ch.name.toLowerCase().trim())) return true;
      if (ch.url && hiddenSets.urlSet.has(ch.url.trim())) return true;
      return false;
    },
    [hiddenSets]
  );

  // ── Fonction de déduplication & liaison des chaînes de secours ──
  // Les chaînes M3U ajoutées via l'admin passent EN PREMIER pour être visibles tout en haut
  // et servir de flux principal si un nom existe déjà dans le catalogue statique.
  // Le filtrage des chaînes masquées / supprimées s'applique AVANT le regroupement pour
  // qu'aucune chaîne masquée ne réapparaisse ni dans la liste ni dans backupChannels.
  const allChannels = useMemo(() => {
    const rawList = !m3uChannels.length ? channelsAll : [...m3uChannels, ...channelsAll];
    const map = new Map<string, Channel>();

    for (let i = 0; i < rawList.length; i++) {
      const ch = rawList[i];
      if (!ch || !ch.name) continue;
      if (isChannelBlocked(ch)) continue;

      const cleanName = ch.name
        .toLowerCase()
        .replace(/\b(fhd|hd|hevc|4k|uhd|sd|raw|50fps|h265|h264|1080p|720p)\b/gi, '')
        .replace(/[\(\)\[\]\-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      const cat = (ch.category || ch.group || 'general').toLowerCase();
      const key = `${cleanName}__${cat}`;

      const existing = map.get(key);
      if (!existing) {
        map.set(key, { ...ch, backupChannels: [] });
      } else {
        if (ch.isM3u) existing.isM3u = true;
        if (existing.url !== ch.url) {
          if (!existing.backupChannels) {
            existing.backupChannels = [];
          }
          if (!existing.backupChannels.some((b) => b.url === ch.url)) {
            existing.backupChannels.push(ch);
          }
        }
      }
    }

    return Array.from(map.values());
  }, [channelsAll, m3uChannels, isChannelBlocked]);

  // Détermination du nombre de colonnes (Smartphone: 2, Tablettes: 3, Smart TV / TV Box: 4 pour lisibilité 3m sans entassement)
  const numColumns = useMemo(() => {
    if (viewMode === 'list') return 1;
    if (width >= 1200) return 4;
    if (isTvMode || width >= 900) return 4;
    if (width >= 640) return 3;
    return 2;
  }, [width, viewMode, isTvMode]);

  // ── Synchronisation Temps Réel avec le Panneau Admin (API Serveur + Fallback Firestore) ──
  const syncAdminData = useCallback(async () => {
    try {
      const sync = await FirebaseService.getCatalogSync();
      if (!sync) return;

      setDisabledIds(sync.disabled.ids);
      setDisabledNames(sync.disabled.names);
      setDisabledUrls(sync.disabled.urls);
      setDeletedIds(sync.deleted.ids);
      setDeletedNames(sync.deleted.names);
      setDeletedUrls(sync.deleted.urls);

      await StorageService.setCachedDisabledIds(
        sync.disabled.ids,
        sync.disabled.names,
        sync.disabled.urls,
        sync.deleted.ids,
        sync.deleted.names,
        sync.deleted.urls
      );

      if (Array.isArray(sync.m3uChannels)) {
        setM3uChannels(sync.m3uChannels);
        await StorageService.setCachedM3uChannels(sync.m3uChannels);
      }
    } catch {}
  }, []);

  // ── Vérification des Messages Admin (popup) ──
  const syncAdminMessages = useCallback(async (phone: string = '', authToken: string = '', subId: string = '') => {
    try {
      await loadSeenMsgIds();
      const msgs = await FirebaseService.getAdminMessages(phone, authToken, subId);
      if (!msgs.length) return;
      const unseen = msgs.find(m => !seenMsgIds.current.has(m.id));
      if (unseen) {
        setAdminMessage(unseen);
      }
    } catch {}
  }, [loadSeenMsgIds]);

  // ── Chargement des Chocs & Matchs Sportifs ──
  const syncMatches = useCallback(async () => {
    try {
      const liveMatches = await MatchesService.getLiveAndUpcomingMatches();
      if (liveMatches && liveMatches.length > 0) {
        setMatches(liveMatches);
      }
    } catch {}
  }, []);

  // Action Pull-to-refresh de l'utilisateur
  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await Promise.all([syncAdminData(), syncMatches()]);
    setIsRefreshing(false);
  }, [syncAdminData, syncMatches]);

  // Initialisation : Favoris, Session Abonné, Chaînes désactivées, Chaînes M3U Cloud, Matchs
  useEffect(() => {
    let isMounted = true;

    async function initApp() {
      try {
        // Charger immédiatement les caches locaux (hors-ligne / démarrage instantané)
        const [cachedDisabled, cachedM3u] = await Promise.all([
          StorageService.getCachedDisabledIds(true),
          StorageService.getCachedM3uChannels<Channel>(true),
        ]);

        if (isMounted && cachedDisabled) {
          setDisabledIds(cachedDisabled.ids);
          setDisabledNames(cachedDisabled.names);
          setDisabledUrls(cachedDisabled.urls);
          setDeletedIds(cachedDisabled.deletedIds);
          setDeletedNames(cachedDisabled.deletedNames);
          setDeletedUrls(cachedDisabled.deletedUrls);
        }
        if (isMounted && cachedM3u && cachedM3u.length > 0) {
          setM3uChannels(cachedM3u);
        }

        const [favs, sub, storedAuth, lastWatchedIds, catalogSync, liveMatches, tickerPref] = await Promise.all([
          StorageService.getFavorites(),
          StorageService.getSubscriber(),
          AuthService.getStoredSession(),
          StorageService.getLastWatched(),
          FirebaseService.getCatalogSync(),
          MatchesService.getLiveAndUpcomingMatches(),
          AsyncStorage.getItem('bokk_show_match_ticker_v1').catch(() => null),
        ]);
        if (isMounted && tickerPref !== null) {
          setShowMatchTicker(tickerPref !== '0');
        }

        const disabledPayload = catalogSync
          ? {
              ids: catalogSync.disabled.ids,
              names: catalogSync.disabled.names,
              urls: catalogSync.disabled.urls,
              deletedIds: catalogSync.deleted.ids,
              deletedNames: catalogSync.deleted.names,
              deletedUrls: catalogSync.deleted.urls,
            }
          : cachedDisabled || {
              ids: [],
              names: [],
              urls: [],
              deletedIds: [],
              deletedNames: [],
              deletedUrls: [],
            };

        if (catalogSync) {
          await StorageService.setCachedDisabledIds(
            disabledPayload.ids,
            disabledPayload.names,
            disabledPayload.urls,
            disabledPayload.deletedIds,
            disabledPayload.deletedNames,
            disabledPayload.deletedUrls
          );
          await StorageService.setCachedM3uChannels(catalogSync.m3uChannels);
        }

        if (isMounted) {
          setFavorites(favs);
          setSubscriber(sub);
          setAuthSession(storedAuth);
          setLastWatched(lastWatchedIds);
          setDisabledIds(disabledPayload.ids);
          setDisabledNames(disabledPayload.names);
          setDisabledUrls(disabledPayload.urls);
          setDeletedIds(disabledPayload.deletedIds);
          setDeletedNames(disabledPayload.deletedNames);
          setDeletedUrls(disabledPayload.deletedUrls);
          if (catalogSync) {
            setM3uChannels(catalogSync.m3uChannels);
          }
          if (liveMatches && liveMatches.length > 0) setMatches(liveMatches);
          setIsInitLoaded(true);
        }

        if (storedAuth) {
          AuthService.refreshProfile(storedAuth.sessionToken).then((fresh) => {
            if (isMounted) setAuthSession(fresh);
          });
        }

        // Alerte d'expiration proactive (une fois par jour)
        if (sub && sub.expiresAt && isMounted) {
          const waveUrl = 'https://pay.wave.com/m/M_sn_cop5B9UJYF8P/c/sn/?amount=3000';
          const expMs = new Date(sub.expiresAt).getTime();
          const msRemaining = expMs - Date.now();
          const daysRemaining = Math.ceil(msRemaining / (1000 * 60 * 60 * 24));
          const todayStr = new Date().toISOString().split('T')[0];
          const alertedDate = await AsyncStorage.getItem('bokk_expiry_alerted_date');

          if (alertedDate !== todayStr) {
            if (daysRemaining <= 0) {
              await AsyncStorage.setItem('bokk_expiry_alerted_date', todayStr);
              Alert.alert(
                '⏰ Abonnement expiré',
                'Votre abonnement a expiré. Renouvelez pour continuer à profiter de BOKK TV.',
                [
                  { text: 'Renouveler via Wave', onPress: () => Linking.openURL(waveUrl).catch(() => {}) },
                  { text: 'Fermer', style: 'cancel' }
                ]
              );
            } else if (daysRemaining <= 3) {
              await AsyncStorage.setItem('bokk_expiry_alerted_date', todayStr);
              Alert.alert(
                '⚠️ Abonnement bientôt expiré',
                `Votre abonnement expire dans ${daysRemaining} jour(s). Renouvelez maintenant pour ne pas perdre l'accès.`,
                [
                  { text: 'Renouveler via Wave', onPress: () => Linking.openURL(waveUrl).catch(() => {}) },
                  { text: 'Plus tard', style: 'cancel' }
                ]
              );
            }
          }
        }

        // Vérification de validité de l'abonné auprès de Firebase
        if (sub && sub.id) {
          const remoteStatus = await FirebaseService.checkSubscriberStatus(sub.id);
          if (remoteStatus && isMounted) {
            if (remoteStatus.status === 'suspended') {
              setSubscriber((prev) => (prev ? { ...prev, status: 'suspended' } : null));
              Alert.alert('Compte suspendu', 'Votre abonnement a été suspendu par l\'administrateur.');
            }
          }
          // Vérifier les messages admin pour cet abonné
          if (isMounted) syncAdminMessages(sub.id);
        } else {
          // Vérifier les messages broadcast (sans compte)
          if (isMounted) syncAdminMessages('');
        }
      } catch {
        if (isMounted) setIsInitLoaded(true);
      }
    }

    initApp();

    return () => {
      isMounted = false;
    };
  }, []);

  // ── Polling discret en arrière-plan (suspendu pendant la lecture vidéo pour 100% de fluidité) ──
  useEffect(() => {
    if (activeChannel) return;

    const adminInterval = setInterval(() => {
      syncAdminData();
    }, 180000); // 3 minutes hors lecture

    const matchesInterval = setInterval(() => {
      syncMatches();
    }, 120000); // 2 minutes

    const msgInterval = setInterval(() => {
      syncAdminMessages(subscriber?.id || '');
    }, 90000);

    return () => {
      clearInterval(adminInterval);
      clearInterval(matchesInterval);
      clearInterval(msgInterval);
    };
  }, [syncAdminData, syncMatches, syncAdminMessages, subscriber?.id, activeChannel]);

  // ── Re-sync dès que l'application repasse au premier plan (Foreground) ──
  useEffect(() => {
    const subApp = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        syncAdminData();
        syncMatches();
        syncAdminMessages(subscriber?.id || '');
      }
    });
    return () => subApp.remove();
  }, [syncAdminData, syncMatches, syncAdminMessages, subscriber]);

  // Gestion déterministe du bouton Retour (Android Mobile & Télécommande Smart TV)
  // Ordre : Popup Admin -> Sous-vue (Détail VOD / Paiement QR) -> Lecteur (géré dans NativePlayer)
  // -> Recherche -> Filtre catégorie -> Historique de pages -> Double appui à l'accueil
  useEffect(() => {
    if (Platform.OS !== 'android') return;

    const onBackPress = () => {
      if (adminMessage) {
        dismissAdminMessage();
        return true;
      }
      if (activeChannel) {
        // NativePlayer enregistre son propre BackHandler quand il est monté ;
        // filet de sécurité au cas où :
        setActiveChannel(null);
        setIsPlayerFullscreen(false);
        return true;
      }
      if (subBackHandlerRef.current && subBackHandlerRef.current()) {
        return true;
      }
      if (isSearchOpen && activeNavTab !== 'search') {
        setIsSearchOpen(false);
        setSearchInputText('');
        setSearchQuery('');
        return true;
      }
      if (activeNavTab === 'tv' && selectedCategory !== 'tous') {
        setSelectedCategory('tous');
        return true;
      }
      if (navHistoryRef.current.length > 0) {
        const prev = navHistoryRef.current.pop()!;
        setActiveNavTab(prev.tab);
        setSelectedCategory(prev.category || 'tous');
        if (prev.tab !== 'search') {
          setIsSearchOpen(false);
        }
        return true;
      }
      if (activeNavTab !== 'home') {
        setActiveNavTab('home');
        setSelectedCategory('tous');
        setIsSearchOpen(false);
        return true;
      }
      // Au niveau racine (Accueil) : exiger 2 appuis en 2.2s pour éviter toute sortie accidentelle
      const now = Date.now();
      if (now - lastRootBackAtRef.current < 2200) {
        return false;
      }
      lastRootBackAtRef.current = now;
      setShowExitHint(true);
      setTimeout(() => setShowExitHint(false), 2200);
      return true;
    };

    const backHandler = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => backHandler.remove();
  }, [
    adminMessage,
    dismissAdminMessage,
    activeChannel,
    isSearchOpen,
    activeNavTab,
    selectedCategory,
  ]);

  // Bascule favori
  const handleToggleFavorite = useCallback(async (channelId: string | number) => {
    const nextFavs = await StorageService.toggleFavorite(channelId);
    setFavorites(nextFavs);
  }, []);

  // Contrôle d'accès serveur (Free vs Premium + lectures simultanées) avant ouverture du lecteur
  const startAuthorizedPlayback = useCallback(
    async (channel: Channel, forceFullscreen: boolean) => {
      if (authSession) {
        const check = await AuthService.authorizeStream(channel, false);
        if (!check.allowed) {
          if (check.code === 'PREMIUM_REQUIRED') {
            Alert.alert(
              'Contenu Réservé Premium',
              check.message ||
                'Votre compte Gratuit donne accès aux chaînes gratuites. Passez en Premium pour débloquer cette chaîne.',
              [
                { text: 'Passer en Premium', onPress: () => handleNavTabPress('account') },
                { text: 'Fermer', style: 'cancel' },
              ]
            );
            return;
          }
          if (check.code === 'CONCURRENCY_LIMIT') {
            Alert.alert(
              'Lecture déjà en cours',
              check.message || `Votre compte est actif sur ${check.otherDeviceName || 'un autre écran'}.`,
              [
                {
                  text: 'Regarder ici (Prendre la main)',
                  onPress: async () => {
                    const forced = await AuthService.authorizeStream(channel, true);
                    if (forced.allowed) {
                      setActiveChannel(channel);
                      if (forceFullscreen) setIsPlayerFullscreen(true);
                    }
                  },
                },
                { text: 'Annuler', style: 'cancel' },
              ]
            );
            return;
          }
          if (check.code === 'UNAUTHORIZED') {
            setAuthSession(null);
            handleNavTabPress('account');
            return;
          }
        }
      } else if (getChannelTier(channel) === 'premium') {
        // Vérifier discrètement si le système Google/Firebase est activé côté serveur
        const cfg = await AuthService.getConfig();
        if (cfg?.configured && !subscriber) {
          Alert.alert(
            'Compte requis pour cette chaîne',
            'Scannez le QR Code avec votre téléphone pour vous connecter gratuitement avec Google et profiter de BOKK TV.',
            [
              { text: 'Se connecter (QR / Google)', onPress: () => handleNavTabPress('account') },
              { text: 'Annuler', style: 'cancel' },
            ]
          );
          return;
        }
      }

      setActiveChannel(channel);
      if (forceFullscreen) {
        setIsPlayerFullscreen(true);
      }
      StorageService.addLastWatched(String(channel.id)).then(() => {
        StorageService.getLastWatched().then((ids) => setLastWatched(ids));
      });
    },
    [authSession, subscriber]
  );

  // Sélection d'une chaîne
  const handleSelectChannel = useCallback(
    (channel: Channel) => {
      startAuthorizedPlayback(channel, isTvMode);
    },
    [startAuthorizedPlayback, isTvMode]
  );

  // Lecture d'un film ou série VOD
  const handlePlayVod = useCallback(
    (vod: VodItem) => {
      const vodChannel: Channel = {
        id: vod.id,
        name: vod.title,
        url: vod.url,
        fallbackUrl: vod.url,
        type: 'auto',
        category: 'cinema',
        group: vod.categoryLabel,
        badge: vod.quality || '4K',
        desc: `${vod.categoryLabel} • ${vod.year} • ★ ${vod.rating}`,
        logo: vod.poster,
      };
      startAuthorizedPlayback(vodChannel, true);
    },
    [startAuthorizedPlayback]
  );

  // Fermeture du lecteur
  const handleClosePlayer = useCallback(() => {
    setActiveChannel(null);
    setIsPlayerFullscreen(false);
    AuthService.releaseStream();
    setTimeout(() => {
      syncAdminData();
    }, 500);
  }, [syncAdminData]);

  // Déclenchement de la restriction / expiration de visionnage
  const handlePreviewLock = useCallback(() => {
    setIsPlayerFullscreen(false);
    setActiveChannel(null);
    handleNavTabPress('account');
    if (!subscriber && !authSession) {
      Alert.alert(
        'Créez votre compte gratuit',
        'Connectez-vous gratuitement via QR Code & Google pour profiter de BOKK TV.',
        [
          { text: 'Se connecter', onPress: () => handleNavTabPress('account') },
          { text: 'Fermer', style: 'cancel' }
        ]
      );
    } else if (subscriber) {
      Alert.alert(
        'Abonnement expiré',
        `Votre période d'abonnement pour le compte ${subscriber.phone || subscriber.id} est terminée. Renouvelez votre accès (3 000 F / mois) via Wave pour continuer à regarder vos chaînes.`,
        [
          {
            text: 'Renouveler avec Wave (3 000 F)',
            onPress: () => {
              Linking.openURL('https://pay.wave.com/m/M_sn_cop5B9UJYF8P/c/sn/?amount=3000').catch(() => {});
            }
          },
          {
            text: 'Support WhatsApp',
            onPress: () => {
              Linking.openURL('https://wa.me/221783055520?text=' + encodeURIComponent(`Bonjour BOKK TV, je souhaite renouveler mon compte ${subscriber.phone || subscriber.id} après paiement.`)).catch(() => {});
            }
          },
          { text: 'Fermer', style: 'cancel' }
        ]
      );
    }
  }, [subscriber, authSession]);

  // Navigation fluide avec historique réel entre pages BOKK TV
  const handleNavTabPress = useCallback(
    (tab: NavTabId, presetCategory?: string) => {
      setIsPlayerFullscreen(false);
      if (tab === 'account' && activeChannel) {
        setActiveChannel(null);
      }

      if (tab !== activeNavTab) {
        const curEntry = { tab: activeNavTab, category: selectedCategory };
        const stack = navHistoryRef.current;
        if (stack.length === 0 || stack[stack.length - 1].tab !== curEntry.tab) {
          stack.push(curEntry);
          if (stack.length > 12) stack.shift();
        }
      }

      setActiveNavTab(tab);

      if (tab === 'search') {
        setIsSearchOpen(true);
        setSelectedCategory('tous');
      } else {
        setIsSearchOpen(false);
        if (tab === 'home' || tab === 'films' || tab === 'account') {
          setSelectedCategory('tous');
        } else if (tab === 'tv') {
          setSelectedCategory(presetCategory || 'tous');
        } else if (tab === 'sport') {
          setSelectedCategory('sport');
        } else if (tab === 'favoris') {
          setSelectedCategory('favoris');
        }
      }

      pageFadeAnim.setValue(0.35);
      Animated.timing(pageFadeAnim, {
        toValue: 1,
        duration: 220,
        easing: Easing.bezier(0.2, 0.0, 0.0, 1.0),
        useNativeDriver: true,
      }).start();
    },
    [activeChannel, activeNavTab, selectedCategory, pageFadeAnim]
  );

  // Liste de base toujours débarrassée des chaînes masquées / supprimées
  const visibleBaseChannels = useMemo(() => {
    return allChannels.filter((ch) => !isChannelBlocked(ch));
  }, [allChannels, isChannelBlocked]);

  // Fermer le lecteur si la chaîne en cours vient d'être masquée/supprimée par l'admin
  useEffect(() => {
    if (activeChannel && isChannelBlocked(activeChannel)) {
      setActiveChannel(null);
      setIsPlayerFullscreen(false);
    }
  }, [activeChannel, isChannelBlocked]);

  // Filtrage ultra-rapide des chaînes
  const filteredChannels = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return visibleBaseChannels.filter((ch) => {
      // Filtre catégorie
      if (selectedCategory === 'favoris') {
        if (!favorites.includes(String(ch.id))) return false;
      } else if (selectedCategory === 'm3u_cloud') {
        if (!ch.isM3u && !String(ch.id).startsWith('m3u_')) return false;
      } else if (selectedCategory !== 'tous') {
        const catKey = (ch.category || '').toLowerCase();
        const grpKey = (ch.group || '').toLowerCase();
        const plKey = (ch.playlistName || '').toLowerCase();
        if (!catKey.includes(selectedCategory) && !grpKey.includes(selectedCategory) && !plKey.includes(selectedCategory)) {
          return false;
        }
      }

      // Filtre recherche textuelle
      if (query) {
        const nameMatch = ch.name.toLowerCase().includes(query);
        const groupMatch = ch.group ? ch.group.toLowerCase().includes(query) : false;
        const countryMatch = ch.country ? ch.country.toLowerCase().includes(query) : false;
        return nameMatch || groupMatch || countryMatch;
      }

      return true;
    });
  }, [visibleBaseChannels, selectedCategory, favorites, searchQuery]);

  // Chaînes + Films correspondants lors d'une recherche globale
  const matchingVodItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return allVodItems
      .filter((v) => v.title.toLowerCase().includes(q) || (v.categoryLabel || '').toLowerCase().includes(q))
      .slice(0, 18);
  }, [searchQuery]);

  // Chaînes similaires pour le zapping rapide quand le lecteur est ouvert
  const relatedZappingChannels = useMemo(() => {
    if (!activeChannel) return [];
    const cat = (activeChannel.category || '').toLowerCase();
    return visibleBaseChannels
      .filter((c) => String(c.id) !== String(activeChannel.id) && (c.category || '').toLowerCase() === cat)
      .slice(0, 16);
  }, [activeChannel, visibleBaseChannels]);

  // Zapping suivant / précédent
  const handleNextChannel = useCallback(() => {
    if (!activeChannel || filteredChannels.length === 0) return;
    const curIdx = filteredChannels.findIndex((c) => String(c.id) === String(activeChannel.id));
    const nextIdx = (curIdx + 1) % filteredChannels.length;
    setActiveChannel(filteredChannels[nextIdx]);
  }, [activeChannel, filteredChannels]);

  const handlePrevChannel = useCallback(() => {
    if (!activeChannel || filteredChannels.length === 0) return;
    const curIdx = filteredChannels.findIndex((c) => String(c.id) === String(activeChannel.id));
    const prevIdx = (curIdx - 1 + filteredChannels.length) % filteredChannels.length;
    setActiveChannel(filteredChannels[prevIdx]);
  }, [activeChannel, filteredChannels]);

  // ── Navigation D-Pad & Touches Télécommande TV (CH+/CH-, médias) ──
  // Gère la navigation dans la grille QUAND le lecteur est fermé.
  // Quand le lecteur est ouvert, NativePlayer gère ses propres keycodes.
  useEffect(() => {
    if (!isTvMode) return;

    const KEYCODE_CHANNEL_UP   = 166;
    const KEYCODE_CHANNEL_DOWN = 167;
    const KEYCODE_MEDIA_NEXT   = 87;
    const KEYCODE_MEDIA_PREV   = 88;
    const KEYCODE_DPAD_CENTER  = 23;
    const KEYCODE_ENTER        = 66;

    const handleKeyDown = (evt: any) => {
      const keyCode = evt?.keyCode ?? evt?.nativeEvent?.keyCode;
      if (!keyCode) return;

      // Si le lecteur est ouvert : NativePlayer gère déjà le zapping
      if (activeChannel) return;

      const total = filteredChannels.length;
      if (total === 0) return;

      let idx = tvFocusIndexRef.current;

      switch (keyCode) {
        case KEYCODE_CHANNEL_UP:
        case KEYCODE_MEDIA_PREV:
          idx = (idx - 1 + total) % total;
          tvFocusIndexRef.current = idx;
          setTvFocusedIndex(idx);
          flatListRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.3 });
          break;

        case KEYCODE_CHANNEL_DOWN:
        case KEYCODE_MEDIA_NEXT:
          idx = (idx + 1) % total;
          tvFocusIndexRef.current = idx;
          setTvFocusedIndex(idx);
          flatListRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.3 });
          break;

        case KEYCODE_DPAD_CENTER:
        case KEYCODE_ENTER:
          if (filteredChannels[idx]) {
            setTvFocusedIndex(-1);
            handleSelectChannel(filteredChannels[idx]);
          }
          break;

        default:
          break;
      }
    };

    const sub = DeviceEventEmitter.addListener('onKeyDown', handleKeyDown);
    return () => sub.remove();
  }, [isTvMode, activeChannel, filteredChannels, handleSelectChannel]);

  // Utilisateur enregistré et actif ?
  const isRegisteredUser = Boolean(
    (authSession && authSession.user?.status === 'active') ||
      (subscriber && subscriber.status === 'active')
  );

  // Clic sur un choc sportif du Header Ticker -> Lancement direct et précis de la chaîne sportive ciblée
  const handleSelectMatch = useCallback(
    (match: MatchItem) => {
      const matchQuery = (match.channels || '').toLowerCase();
      let found: Channel | undefined;

      // 1. Recherche ultra-ciblée selon les diffuseurs réels (sur les chaînes visibles uniquement)
      if (matchQuery.includes('foot')) {
        found = visibleBaseChannels.find((c) => {
          const n = c.name.toLowerCase();
          return (n.includes('canal') && n.includes('foot')) || (c.id === 98);
        });
      } else if (matchQuery.includes('360')) {
        found = visibleBaseChannels.find((c) => {
          const n = c.name.toLowerCase();
          return (n.includes('canal') && (n.includes('360') || n.includes('sport 360'))) || (c.id === 97);
        });
      } else if (matchQuery.includes('bein') && (matchQuery.includes('1') || matchQuery.includes('one'))) {
        found = visibleBaseChannels.find((c) => {
          const n = c.name.toLowerCase();
          return (n.includes('bein') && n.includes('1') && !n.includes('10')) || (c.id === 109) || (c.id === 2195);
        });
      } else if (matchQuery.includes('bein') && matchQuery.includes('2')) {
        found = visibleBaseChannels.find((c) => {
          const n = c.name.toLowerCase();
          return (n.includes('bein') && n.includes('2')) || (c.id === 110) || (c.id === 2198);
        });
      } else if (matchQuery.includes('campeones') || matchQuery.includes('liga de campeones')) {
        found = visibleBaseChannels.find((c) => {
          const n = c.name.toLowerCase();
          return n.includes('campeones') || (c.id === 89);
        });
      } else if (matchQuery.includes('canal')) {
        found = visibleBaseChannels.find((c) => {
          const n = c.name.toLowerCase();
          return n.includes('canal+ sport') || n.includes('canal+ foot') || n.includes('canal+ 360') || (c.id === 2342);
        });
      } else if (matchQuery.includes('bein')) {
        found = visibleBaseChannels.find((c) => {
          const n = c.name.toLowerCase();
          return n.includes('bein sports') || n.includes('bein');
        });
      }

      // 2. Si non trouvé par règle précise, recherche par inclusion de nom
      if (!found && matchQuery) {
        found = visibleBaseChannels.find((c) => {
          const n = c.name.toLowerCase();
          return matchQuery.split(/[\/,]/).some(part => {
            const p = part.trim().toLowerCase();
            return p.length > 3 && n.includes(p);
          });
        });
      }

      // 3. Repli de secours sur le premier canal de sport
      if (!found) {
        found = visibleBaseChannels.find((c) => (c.category || '').toLowerCase() === 'sport');
      }

      if (found) {
        setActiveChannel(found);
      } else {
        setSelectedCategory('sport');
        setActiveNavTab('sport');
      }
    },
    [visibleBaseChannels]
  );

  // Chaînes récemment regardées (max 8, uniquement parmi les chaînes visibles)
  const recentWatchedChannels = useMemo(() => {
    if (!lastWatched.length) return [];
    const map = new Map(visibleBaseChannels.map((c) => [String(c.id), c]));
    return lastWatched
      .map((id) => map.get(String(id)))
      .filter((c): c is Channel => Boolean(c))
      .slice(0, 8);
  }, [visibleBaseChannels, lastWatched]);

  const showRecentWatched =
    lastWatched.length > 0 &&
    activeNavTab === 'tv' &&
    selectedCategory === 'tous' &&
    !searchQuery &&
    recentWatchedChannels.length > 0;

  // Rendu de chaque carte de chaîne
  const renderChannelItem = useCallback(
    ({ item, index }: { item: Channel; index: number }) => {
      const isPlaying = activeChannel ? String(activeChannel.id) === String(item.id) : false;
      const isFav = favorites.includes(String(item.id));

      return (
        <ChannelCard
          channel={item}
          isPlaying={isPlaying}
          isFavorite={isFav}
          onPress={() => handleSelectChannel(item)}
          onToggleFavorite={() => handleToggleFavorite(item.id)}
          viewMode={viewMode}
          hasTVPreferredFocus={Platform.isTV && index === 0 && !showRecentWatched}
          isTvSelected={isTvMode && index === tvFocusedIndex}
        />
      );
    },
    [activeChannel, favorites, handleSelectChannel, handleToggleFavorite, viewMode, showRecentWatched, tvFocusedIndex, isTvMode]
  );

  const keyExtractor = useCallback((item: Channel) => String(item.id), []);

  return (
    <SafeAreaView
      style={[styles.safeArea, { backgroundColor: theme.background }]}
      edges={isPlayerFullscreen ? [] : ['top', 'left', 'right']}
    >
      <StatusBar style="light" hidden={isPlayerFullscreen} />

      <View style={[isTvMode ? styles.tvRootRow : styles.mobileRootCol, { backgroundColor: theme.background }]}>
        {/* ── SIDEBAR VERTICALE SMART TV (Uniquement sur Smart TV & Écran large, hors plein écran) ── */}
        {isTvMode && !isPlayerFullscreen && (
          <TvSidebar
            activeTab={isSearchOpen ? 'search' : activeNavTab}
            onSelectTab={(tab) => handleNavTabPress(tab)}
            isRegistered={isRegisteredUser}
            subscriber={subscriber}
            accountLabel={authSession?.user?.fullName || (subscriber ? subscriber.prenom : 'Mon Compte')}
          />
        )}

        {/* ── CONTENU PRINCIPAL DE L'APPLICATION ── */}
        <View style={isTvMode ? styles.tvContentArea : styles.mobileContentArea}>
          {/* ── HEADER MOBILE NUVIO (Sur Smart TV, la barre latérale gère déjà logo/recherche/compte pour éviter la redondance) ── */}
          {!isTvMode && (
            <View
              style={[
                styles.header,
                {
                  backgroundColor: 'transparent',
                  borderBottomColor: NUVIO_TOKENS.borderSubtle,
                },
              ]}
            >
              <View style={styles.logoRow}>
                <View style={styles.logoBadge}>
                  <Text style={[styles.logoBold, { color: theme.accent }]}>BOKK</Text>
                  <Text style={styles.logoSub}>TV</Text>
                </View>
                <View style={styles.liveIndicator}>
                  <View style={styles.liveDot} />
                  <Text style={styles.liveText}>DIRECT</Text>
                </View>
              </View>

              <View style={styles.headerActions}>
                {(activeNavTab === 'tv' || activeNavTab === 'sport' || activeNavTab === 'favoris') && (
                  <BokkPressable
                    style={[styles.headerIconBtn, { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderDefault }]}
                    onPress={() => setViewMode((m) => (m === 'grid' ? 'list' : 'grid'))}
                    accessibilityLabel="Changer de vue Grille ou Liste"
                  >
                    <Ionicons
                      name={viewMode === 'grid' ? 'list' : 'grid'}
                      size={17}
                      color={NUVIO_TOKENS.textSecondary}
                    />
                  </BokkPressable>
                )}

                <BokkPressable
                  style={[
                    styles.headerIconBtn,
                    { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderDefault },
                    (isSearchOpen || activeNavTab === 'search') && { backgroundColor: theme.accentSoft, borderColor: theme.accent },
                  ]}
                  onPress={() => {
                    if (activeNavTab === 'search' || isSearchOpen) {
                      setIsSearchOpen(false);
                      setSearchQuery('');
                      setSearchInputText('');
                      if (activeNavTab === 'search') handleNavTabPress('home');
                    } else {
                      handleNavTabPress('search');
                    }
                  }}
                  accessibilityLabel="Recherche"
                >
                  <Ionicons
                    name={isSearchOpen || activeNavTab === 'search' ? 'close' : 'search'}
                    size={17}
                    color={isSearchOpen || activeNavTab === 'search' ? theme.accent : NUVIO_TOKENS.textSecondary}
                  />
                </BokkPressable>

                <BokkPressable
                  style={[styles.accountBtn, isRegisteredUser ? styles.accountBtnVip : styles.accountBtnFree]}
                  onPress={() => handleNavTabPress('account')}
                  accessibilityLabel="Mon Compte"
                >
                  <Ionicons
                    name={isRegisteredUser ? 'ribbon' : 'person-circle-outline'}
                    size={15}
                    color={isRegisteredUser ? NUVIO_TOKENS.success : NUVIO_TOKENS.warning}
                  />
                  <Text style={[styles.accountBtnText, isRegisteredUser && styles.accountBtnTextVip]}>
                    {authSession
                      ? authSession.user.fullName
                      : subscriber
                      ? subscriber.prenom || subscriber.id
                      : 'Connexion'}
                  </Text>
                </BokkPressable>
              </View>
            </View>
          )}

          {/* ── BARRE DE RECHERCHE UNIVERSELLE (PAGE RECHERCHE OU RECHERCHE ACTIVE) ── */}
          {(isSearchOpen || activeNavTab === 'search') && (
            <View style={styles.searchSectionWrap}>
              <View
                style={[
                  styles.searchBarContainer,
                  { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderDefault },
                  isSearchInputFocused && {
                    borderColor: theme.focusRing,
                    borderWidth: 2,
                    backgroundColor: theme.surfaceCard,
                  },
                ]}
              >
                <Ionicons
                  name="search"
                  size={17}
                  color={isSearchInputFocused ? theme.accent : NUVIO_TOKENS.textMuted}
                  style={styles.searchIcon}
                />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Rechercher une chaîne, un match, un film (RTS, beIN, Canal+, TF1...)"
                  placeholderTextColor={NUVIO_TOKENS.textMuted}
                  value={searchInputText}
                  onChangeText={handleSearchTextChange}
                  returnKeyType="search"
                  onFocus={() => setIsSearchInputFocused(true)}
                  onBlur={() => setIsSearchInputFocused(false)}
                />
                {searchInputText.length > 0 && (
                  <BokkPressable
                    onPress={() => {
                      setSearchInputText('');
                      setSearchQuery('');
                    }}
                    hitSlop={10}
                    style={{ padding: 4, borderRadius: 12 }}
                    accessibilityLabel="Effacer la recherche"
                  >
                    <Ionicons name="close-circle" size={18} color={NUVIO_TOKENS.textMuted} />
                  </BokkPressable>
                )}
              </View>

              {/* Suggestions rapides en 1 clic (idéal télécommande & accès facile) */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.quickSearchChipsRow}
              >
                {['RTS', 'beIN Sports', 'Canal+', 'TF1', 'Sénégal', 'Cinéma', 'Documentaire'].map((term) => {
                  const isActiveChip = searchQuery.toLowerCase() === term.toLowerCase();
                  return (
                    <BokkPressable
                      key={term}
                      onPress={() => {
                        setSearchInputText(term);
                        setSearchQuery(term);
                      }}
                      style={[
                        styles.quickSearchChip,
                        { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderDefault },
                        isActiveChip && { backgroundColor: theme.accent, borderColor: theme.accent },
                      ]}
                    >
                      <Text
                        style={[
                          styles.quickSearchChipText,
                          isActiveChip && { color: theme.onAccent, fontWeight: '700' },
                        ]}
                      >
                        {term}
                      </Text>
                    </BokkPressable>
                  );
                })}
              </ScrollView>
            </View>
          )}

          {/* ── LECTEUR VIDÉO DOCKÉ MOBILE (uniquement hors plein écran ; plein écran rendu au niveau racine) ── */}
          {activeChannel && !isPlayerFullscreen ? (
            <View style={styles.playerWrapper}>
              <PlayerErrorBoundary channelId={String(activeChannel.id)} onClose={handleClosePlayer}>
                <NativePlayer
                  channel={activeChannel}
                  onClose={handleClosePlayer}
                  onPreviewLockTriggered={handlePreviewLock}
                  isRegistered={isRegisteredUser}
                  subscriber={subscriber}
                  onNextChannel={handleNextChannel}
                  onPrevChannel={handlePrevChannel}
                  isFavorite={favorites.includes(String(activeChannel.id))}
                  onToggleFavorite={() => handleToggleFavorite(activeChannel.id)}
                  isFullscreen={false}
                  onToggleFullscreen={(fs) => setIsPlayerFullscreen(fs)}
                  userAccount={authSession?.user?.email || authSession?.user?.fullName || (subscriber ? `${subscriber.prenom || 'Abonné'} (${subscriber.phone || subscriber.id})` : '')}
                />
              </PlayerErrorBoundary>

              {/* ── BANDEAU DE ZAPPING RAPIDE (Mobile uniquement — sur TV la grille reste 100% libre en dessous) ── */}
              {!isTvMode && relatedZappingChannels.length > 0 && (
                <View
                  style={[
                    styles.zappingStrip,
                    { backgroundColor: theme.surface, borderBottomColor: NUVIO_TOKENS.borderSubtle },
                  ]}
                >
                  <Text style={styles.zappingLabel}>ZAPPING :</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.zappingScroll}>
                    {relatedZappingChannels.map((c) => (
                      <ZappingPillItem
                        key={c.id}
                        channel={c}
                        onSelect={() => handleSelectChannel(c)}
                      />
                    ))}
                  </ScrollView>
                </View>
              )}
            </View>
          ) : null}

          {/* ── CONTENU PRINCIPAL PAR PAGES FLUIDES (ZÉRO POP-UP SUPERPOSÉ) ── */}
          <Animated.View style={{ flex: 1, opacity: pageFadeAnim }}>
          {activeNavTab === 'account' ? (
            <AccountModal
              visible={true}
              embedded={true}
              subscriber={subscriber}
              authSession={authSession}
              onClose={() => handleNavTabPress('home')}
              onSubscriberUpdated={(sub) => setSubscriber(sub)}
              onAuthSessionUpdated={(sess) => setAuthSession(sess)}
              onRegisterBackHandler={(fn) => {
                subBackHandlerRef.current = fn;
              }}
            />
          ) : activeNavTab === 'home' && !searchQuery ? (
            <HomeDashboard
              channels={visibleBaseChannels}
              recentChannels={recentWatchedChannels}
              matches={matches}
              showMatchTicker={showMatchTicker}
              onToggleMatchTicker={toggleMatchTicker}
              onSelectMatch={handleSelectMatch}
              onPlayChannel={handleSelectChannel}
              onPlayVod={handlePlayVod}
              onNavigateTab={(tab) => handleNavTabPress(tab)}
              onOpenSenegal={() => handleNavTabPress('tv', 'senegal')}
              isTvMode={isTvMode}
              isRegisteredUser={isRegisteredUser}
              accountLabel={authSession?.user?.fullName || (subscriber ? subscriber.prenom || subscriber.id : 'Mon ID')}
            />
          ) : activeNavTab === 'films' && !searchQuery ? (
            <VodSection
              channels={visibleBaseChannels}
              onPlayChannel={handleSelectChannel}
              onPlayVod={handlePlayVod}
              onNavigateToTv={() => handleNavTabPress('tv')}
              onRegisterBackHandler={(fn) => {
                subBackHandlerRef.current = fn;
              }}
              isTvMode={isTvMode}
            />
          ) : (
            (() => {
              const listHeader = (
                <View>
                  {/* ── EN-TÊTE CONTEXTUEL QUI DÉFILE NATURELLEMENT AVEC LA PAGE ── */}
                  {activeNavTab === 'sport' && !searchQuery ? (
                    <View>
                      <BokkScreenHeader
                        eyebrow="SPORTS EN DIRECT"
                        title="Matchs & Chaînes Sport"
                        subtitle={`${filteredChannels.length} chaînes sportives disponibles`}
                        isTvMode={isTvMode}
                        rightElement={
                          matches.length > 0 ? (
                            <BokkPressable
                              onPress={toggleMatchTicker}
                              style={[styles.tickerToggleBtn, { backgroundColor: NUVIO_TOKENS.surfaceControl }]}
                            >
                              <Ionicons name={showMatchTicker ? 'eye-off-outline' : 'football-outline'} size={13} color={NUVIO_TOKENS.warning} />
                              <Text style={styles.tickerToggleText}>
                                {showMatchTicker ? 'Masquer matchs' : `Afficher (${matches.length})`}
                              </Text>
                            </BokkPressable>
                          ) : undefined
                        }
                      />
                      {matches.length > 0 && showMatchTicker && (
                        <MatchHeaderTicker matches={matches} onSelectMatch={handleSelectMatch} />
                      )}
                    </View>
                  ) : activeNavTab === 'favoris' && !searchQuery ? (
                    <BokkScreenHeader
                      eyebrow="MA SÉLECTION"
                      title="Chaînes Favorites"
                      subtitle={
                        filteredChannels.length > 0
                          ? `${filteredChannels.length} chaîne${filteredChannels.length > 1 ? 's' : ''} enregistrée${filteredChannels.length > 1 ? 's' : ''}`
                          : 'Ajoutez vos chaînes préférées avec l’étoile ★'
                      }
                      isTvMode={isTvMode}
                    />
                  ) : activeNavTab === 'search' || searchQuery ? (
                    <View>
                      <BokkScreenHeader
                        eyebrow="RECHERCHE GLOBALE"
                        title={searchQuery ? `Résultats pour « ${searchQuery} »` : 'Rechercher sur BOKK TV'}
                        subtitle={`${filteredChannels.length} chaîne(s) • ${matchingVodItems.length} film(s) / série(s)`}
                        isTvMode={isTvMode}
                      />
                      {matchingVodItems.length > 0 && (
                        <View style={styles.searchVodStripWrap}>
                          <Text style={styles.searchVodStripLabel}>FILMS & SÉRIES TROUVÉS</Text>
                          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.searchVodStripScroll}>
                            {matchingVodItems.map((vod) => (
                              <BokkPressable
                                key={vod.id}
                                onPress={() => handlePlayVod(vod)}
                                style={[styles.searchVodChipCard, { backgroundColor: '#1E1E1E' }]}
                              >
                                <Image source={{ uri: vod.poster }} style={styles.searchVodPoster} contentFit="cover" />
                                <View style={styles.searchVodMeta}>
                                  <Text style={styles.searchVodTitle} numberOfLines={1}>{vod.title}</Text>
                                  <Text style={styles.searchVodCat} numberOfLines={1}>{vod.categoryLabel}</Text>
                                </View>
                              </BokkPressable>
                            ))}
                          </ScrollView>
                        </View>
                      )}
                    </View>
                  ) : (
                    <>
                      {isTvMode && (
                        <BokkScreenHeader
                          eyebrow="DIRECT TV"
                          title="Chaînes de Télévision"
                          subtitle={`${filteredChannels.length} chaînes prêtes à regarder`}
                          isTvMode={true}
                          rightElement={
                            <BokkPressable
                              onPress={() => setViewMode((m) => (m === 'grid' ? 'list' : 'grid'))}
                              style={[styles.tickerToggleBtn, { backgroundColor: NUVIO_TOKENS.surfaceControl }]}
                            >
                              <Ionicons name={viewMode === 'grid' ? 'list' : 'grid'} size={15} color={NUVIO_TOKENS.textPrimary} />
                              <Text style={[styles.tickerToggleText, { color: NUVIO_TOKENS.textPrimary }]}>
                                {viewMode === 'grid' ? 'Vue Liste' : 'Vue Grille'}
                              </Text>
                            </BokkPressable>
                          }
                        />
                      )}
                      {/* ── BARRE DE CATÉGORIES DIRECT TV ── */}
                      <View style={[styles.categoryBarWrap, { borderBottomColor: NUVIO_TOKENS.borderSubtle }]}>
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={styles.categoryScroll}
                        >
                          {CATEGORIES.map((cat) => {
                            const isSelected = selectedCategory === cat.key;
                            return (
                              <CategoryPillItem
                                key={cat.key}
                                cat={cat}
                                isSelected={isSelected}
                                onSelect={() => {
                                  setSelectedCategory(cat.key);
                                  if (activeNavTab !== 'tv' && activeNavTab !== 'home') {
                                    setActiveNavTab('tv');
                                  }
                                }}
                              />
                            );
                          })}
                        </ScrollView>
                      </View>
                    </>
                  )}

                  {/* ── SOUS-TITRE / COMPTEUR DE CHAÎNES ── */}
                  <View style={styles.metaRow}>
                    <Text style={styles.metaText}>
                      {filteredChannels.length} {filteredChannels.length > 1 ? 'chaînes disponibles' : 'chaîne disponible'}
                      {selectedCategory !== 'tous' && activeNavTab === 'tv' ? ` • ${selectedCategory.toUpperCase()}` : ''}
                    </Text>
                    <Text style={styles.metaModeHint}>
                      Mode : {viewMode === 'grid' ? 'Grille' : 'Liste'}
                    </Text>
                  </View>

                  {isInitLoaded && showRecentWatched && (
                    <View style={styles.recentSection}>
                      <Text style={styles.recentTitle}>VUES RÉCEMMENT</Text>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.recentScroll}
                      >
                        {recentWatchedChannels.map((ch) => (
                          <RecentWatchedItem
                            key={`recent-${ch.id}`}
                            channel={ch}
                            onPress={() => handleSelectChannel(ch)}
                          />
                        ))}
                      </ScrollView>
                    </View>
                  )}
                </View>
              );

              if (!isInitLoaded) {
                return (
                  <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
                    {listHeader}
                    <BokkStateCard
                      tone="loading"
                      title="Préparation du catalogue"
                      description="Synchronisation des chaînes en direct et de vos favoris..."
                    />
                  </ScrollView>
                );
              }

              if (filteredChannels.length === 0) {
                return (
                  <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
                    {listHeader}
                    <BokkStateCard
                      icon={selectedCategory === 'favoris' ? 'star-outline' : 'tv-outline'}
                      title={
                        selectedCategory === 'favoris'
                          ? 'Aucun favori pour le moment'
                          : 'Aucune chaîne trouvée'
                      }
                      description={
                        searchQuery
                          ? `Aucun résultat trouvé pour « ${searchQuery} ». Essayez un autre mot ou réinitialisez la recherche.`
                          : selectedCategory === 'favoris'
                          ? 'Ajoutez vos chaînes préférées en touchant l’étoile sur n’importe quelle chaîne TV.'
                          : 'Aucune chaîne disponible dans cette catégorie actuellement.'
                      }
                      actionLabel={
                        searchQuery
                          ? 'Effacer la recherche'
                          : selectedCategory === 'favoris'
                          ? 'Découvrir le Direct TV'
                          : 'Toutes les chaînes'
                      }
                      onActionPress={() => {
                        if (searchQuery) {
                          setSearchInputText('');
                          setSearchQuery('');
                        } else if (selectedCategory === 'favoris') {
                          handleNavTabPress('tv');
                        } else {
                          setSelectedCategory('tous');
                        }
                      }}
                      secondaryLabel="Retour à l'Accueil"
                      onSecondaryPress={() => handleNavTabPress('home')}
                      hasTVPreferredFocus={isTvMode}
                    />
                  </ScrollView>
                );
              }

              return (
                <FlatList
                  ref={flatListRef}
                  key={`${viewMode}-${numColumns}`}
                  data={filteredChannels}
                  renderItem={renderChannelItem}
                  keyExtractor={keyExtractor}
                  numColumns={numColumns}
                  ListHeaderComponent={listHeader}
                  contentContainerStyle={[styles.gridContent, { paddingBottom: isTvMode ? 76 : 112 }]}
                  initialNumToRender={isTvMode ? 25 : 18}
                  maxToRenderPerBatch={isTvMode ? 30 : 24}
                  windowSize={isTvMode ? 10 : 7}
                  // Sur Android TV : NE PAS clip les sous-vues (sinon le focus D-Pad saute)
                  removeClippedSubviews={!isTvMode && Platform.OS === 'android'}
                  showsVerticalScrollIndicator={false}
                  // Fallback sécurisé si scrollToIndex échoue (item pas encore rendu)
                  onScrollToIndexFailed={({ index }) => {
                    flatListRef.current?.scrollToOffset({
                      offset: index * 160,
                      animated: true,
                    });
                  }}
                  refreshControl={
                    isTvMode ? undefined : (
                      <RefreshControl
                        refreshing={isRefreshing}
                        onRefresh={handleRefresh}
                        tintColor={theme.accent}
                        colors={[theme.accent, NUVIO_TOKENS.info]}
                      />
                    )
                  }
                />
              );
            })()
          )}
          </Animated.View>
        </View>
      </View>

      {/* ── LECTEUR PLEIN ÉCRAN NUVIO AU NIVEAU RACINE (AU-DESSUS DE LA SIDEBAR & NAV BAR) ── */}
      {activeChannel && isPlayerFullscreen && (
        <View style={styles.playerWrapperFullscreen}>
          <PlayerErrorBoundary channelId={String(activeChannel.id)} onClose={handleClosePlayer}>
            <NativePlayer
              channel={activeChannel}
              onClose={handleClosePlayer}
              onPreviewLockTriggered={handlePreviewLock}
              isRegistered={isRegisteredUser}
              subscriber={subscriber}
              onNextChannel={handleNextChannel}
              onPrevChannel={handlePrevChannel}
              isFavorite={favorites.includes(String(activeChannel.id))}
              onToggleFavorite={() => handleToggleFavorite(activeChannel.id)}
              isFullscreen={true}
              onToggleFullscreen={(fs) => setIsPlayerFullscreen(fs)}
              userAccount={authSession?.user?.email || authSession?.user?.fullName || (subscriber ? `${subscriber.prenom || 'Abonné'} (${subscriber.phone || subscriber.id})` : '')}
            />
          </PlayerErrorBoundary>
        </View>
      )}

      {/* ── BARRE DE NAVIGATION FLOTTANTE « LIQUID GLASS / JELLY » NUVIO ── */}
      {/* Ordre Mobile demandé : 1. Accueil, 2. Direct TV, 3. Films & Séries, 4. Favoris, 5. Mon ID */}
      {!isTvMode && !isPlayerFullscreen && (
        <NuvioFloatingNavBar
          activeIndex={
            activeNavTab === 'home'
              ? 0
              : activeNavTab === 'tv' || activeNavTab === 'sport'
              ? 1
              : activeNavTab === 'films'
              ? 2
              : activeNavTab === 'favoris'
              ? 3
              : 4
          }
          items={[
            {
              key: 'home',
              label: 'Accueil',
              icon: 'home-outline',
              iconActive: 'home',
              isActive: activeNavTab === 'home',
              onPress: () => handleNavTabPress('home'),
            },
            {
              key: 'tv',
              label: 'Direct TV',
              icon: 'tv-outline',
              iconActive: 'tv',
              isActive: activeNavTab === 'tv' || activeNavTab === 'sport',
              onPress: () => handleNavTabPress('tv'),
            },
            {
              key: 'films',
              label: 'Films & Séries',
              icon: 'film-outline',
              iconActive: 'film',
              isActive: activeNavTab === 'films',
              onPress: () => handleNavTabPress('films'),
            },
            {
              key: 'favoris',
              label: 'Favoris',
              icon: 'star-outline',
              iconActive: 'star',
              isActive: activeNavTab === 'favoris',
              onPress: () => handleNavTabPress('favoris'),
            },
            {
              key: 'account',
              label: 'Mon ID',
              icon: isRegisteredUser ? 'ribbon-outline' : 'person-circle-outline',
              iconActive: isRegisteredUser ? 'ribbon' : 'person-circle',
              isActive: activeNavTab === 'account',
              tintColor: isRegisteredUser ? NUVIO_TOKENS.success : NUVIO_TOKENS.warning,
              onPress: () => handleNavTabPress('account'),
            },
          ]}
        />
      )}

      {/* ── TOAST DISCRET ANTI-SORTIE ACCIDENTELLE ── */}
      {showExitHint && (
        <View style={styles.exitHintOverlay} pointerEvents="none">
          <View style={[styles.exitHintPill, { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderStrong }]}>
            <Text style={styles.exitHintText}>Appuyez encore une fois sur Retour pour quitter BOKK TV</Text>
          </View>
        </View>
      )}

      {/* ── POPUP MESSAGE ADMIN (DIALOG NUVIO 28DP) ── */}
      {adminMessage && (
        <View style={styles.msgOverlay}>
          <View
            style={[
              styles.msgBox,
              { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderDefault },
            ]}
          >
            <NuvioCardDepth radius={NUVIO_TOKENS.radius.dialog} />
            <View style={styles.msgHeader}>
              <Text style={styles.msgIcon}>📢</Text>
              <Text style={styles.msgTitle}>{adminMessage.title}</Text>
            </View>
            <Text style={styles.msgBody}>{adminMessage.body}</Text>
            <Pressable
              focusable={true}
              hasTVPreferredFocus={Platform.isTV}
              onFocus={() => setFocusedMsgOk(true)}
              onBlur={() => setFocusedMsgOk(false)}
              style={({ pressed }) => [
                styles.msgOkBtn,
                { backgroundColor: theme.accent },
                focusedMsgOk && { borderWidth: 2, borderColor: theme.focusRing },
                pressed && { opacity: 0.85 },
              ]}
              onPress={dismissAdminMessage}
            >
              <Text style={[styles.msgOkText, { color: theme.onAccent }]}>OK</Text>
            </Pressable>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#0D0D0D',
  },
  tvRootRow: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: '#0D0D0D',
    position: 'relative',
  },
  mobileRootCol: {
    flex: 1,
    flexDirection: 'column',
    backgroundColor: '#0D0D0D',
    position: 'relative',
  },
  globalNuvioWash: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 240,
    opacity: 0.24,
  },
  tvContentArea: {
    flex: 1,
  },
  mobileContentArea: {
    flex: 1,
  },
  header: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: NUVIO_TOKENS.spacing.screenHorizontal,
    borderBottomWidth: 0.75,
  },
  logoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  logoBadge: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  logoBold: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.6,
  },
  logoSub: {
    fontSize: 20,
    fontWeight: '700',
    color: NUVIO_TOKENS.textPrimary,
    marginLeft: 2,
    letterSpacing: -0.6,
  },
  liveIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(102, 187, 106, 0.14)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: NUVIO_TOKENS.radius.pill,
    gap: 5,
    borderWidth: 0.75,
    borderColor: 'rgba(102, 187, 106, 0.35)',
  },
  liveDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: NUVIO_TOKENS.success,
  },
  liveText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: NUVIO_TOKENS.success,
    letterSpacing: 0.6,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 10,
    gap: 5,
  },
  accountBtnFree: {
    backgroundColor: '#2A251B',
  },
  accountBtnVip: {
    backgroundColor: '#1B2A1E',
  },
  accountBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: NUVIO_TOKENS.textPrimary,
  },
  accountBtnTextVip: {
    color: NUVIO_TOKENS.success,
  },
  searchBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: NUVIO_TOKENS.spacing.screenHorizontal,
    marginTop: 8,
    paddingHorizontal: 14,
    height: 44,
    borderRadius: NUVIO_TOKENS.radius.button,
    borderWidth: 1,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 14,
    paddingVertical: 0,
  },
  playerWrapper: {
    width: '100%',
    backgroundColor: '#000',
  },
  playerWrapperFullscreen: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
    zIndex: 99999,
    backgroundColor: '#000000',
  },
  zappingStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: NUVIO_TOKENS.spacing.screenHorizontal,
    paddingVertical: 9,
    borderBottomWidth: 0.75,
    gap: 8,
  },
  zappingLabel: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 0.6,
  },
  zappingScroll: {
    gap: 7,
  },
  zappingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 0.75,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: NUVIO_TOKENS.radius.pill,
    gap: 5,
  },
  zappingPillText: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 11.5,
    fontWeight: '600',
    maxWidth: 120,
  },

  // ── Catégories ──
  categoryBarWrap: {
    height: 48,
    marginTop: 4,
    borderBottomWidth: 0.75,
  },
  categoryScroll: {
    paddingHorizontal: NUVIO_TOKENS.spacing.screenHorizontal,
    alignItems: 'center',
    gap: 8,
  },
  categoryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  categoryPillPressed: {
    transform: [{ scale: 0.96 }],
  },
  catIcon: {
    marginRight: 5,
  },
  catText: {
    fontSize: 12,
    fontWeight: '600',
  },
  catTextActive: {
    fontWeight: '700',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: NUVIO_TOKENS.spacing.screenHorizontal,
    paddingVertical: 8,
  },
  metaText: {
    fontSize: 12,
    color: NUVIO_TOKENS.textMuted,
    fontWeight: '600',
  },
  metaModeHint: {
    fontSize: 11.5,
    color: NUVIO_TOKENS.textMuted,
  },
  // ── Historique Vues Récemment ──
  recentSection: {
    paddingHorizontal: NUVIO_TOKENS.spacing.screenHorizontal,
    paddingTop: 6,
    paddingBottom: 10,
  },
  recentTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: NUVIO_TOKENS.textSecondary,
    marginBottom: 10,
    letterSpacing: 0.8,
  },
  recentScroll: {
    gap: 10,
    paddingRight: 16,
  },
  recentCard: {
    width: 82,
    borderRadius: NUVIO_TOKENS.radius.compactCard,
    padding: 8,
    alignItems: 'center',
    borderWidth: 0.75,
    overflow: 'hidden',
    elevation: 0,
  },
  recentCardPressed: {
    transform: [{ scale: 0.96 }],
  },
  recentLogoWrap: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
    overflow: 'hidden',
  },
  recentLogo: {
    width: '80%',
    height: '80%',
  },
  recentName: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
    width: '100%',
  },
  gridContent: {
    paddingHorizontal: 10,
    paddingTop: 4,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 13.5,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 10,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: NUVIO_TOKENS.textPrimary,
  },
  emptyDesc: {
    fontSize: 13,
    color: NUVIO_TOKENS.textMuted,
    textAlign: 'center',
    lineHeight: 19,
  },
  // ── Popup Message Admin (Dialog Nuvio 28dp) ──
  msgOverlay: {
    position: 'absolute' as const,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: NUVIO_TOKENS.scrimStrong,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    zIndex: 99999,
    padding: 20,
  },
  msgBox: {
    borderRadius: NUVIO_TOKENS.radius.dialog,
    padding: 22,
    width: '100%' as const,
    maxWidth: 440,
    borderWidth: 1,
    overflow: 'hidden',
    elevation: 0,
  },
  msgHeader: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    marginBottom: 14,
    gap: 10,
  },
  msgIcon: {
    fontSize: 24,
  },
  msgTitle: {
    fontSize: 18,
    fontWeight: '600' as const,
    color: NUVIO_TOKENS.textPrimary,
    flex: 1,
  },
  msgBody: {
    fontSize: 14.5,
    lineHeight: 22,
    color: NUVIO_TOKENS.textSecondary,
    marginBottom: 22,
  },
  msgOkBtn: {
    borderRadius: NUVIO_TOKENS.radius.button,
    height: 50,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  msgOkText: {
    fontSize: 15,
    fontWeight: '600' as const,
  },
  // ── Ticker Matchs toggle ──
  tickerWrapper: {
    position: 'relative' as const,
  },
  tickerToggleBtn: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    alignSelf: 'flex-end' as const,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginTop: 2,
    marginRight: NUVIO_TOKENS.spacing.screenHorizontal,
    marginBottom: 4,
    borderRadius: 10,
    gap: 6,
  },
  tickerToggleText: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 11,
    fontWeight: '600' as const,
  },
  tickerToggleTextOn: {
    color: NUVIO_TOKENS.warning,
  },
  // ── Recherche Universelle & Suggestions ──
  searchSectionWrap: {
    paddingTop: 4,
    paddingBottom: 6,
  },
  quickSearchChipsRow: {
    paddingHorizontal: NUVIO_TOKENS.spacing.screenHorizontal,
    paddingTop: 8,
    gap: 8,
  },
  quickSearchChip: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: NUVIO_TOKENS.radius.pill,
    borderWidth: 0.75,
  },
  quickSearchChipText: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  searchVodStripWrap: {
    marginBottom: 8,
  },
  searchVodStripLabel: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    paddingHorizontal: NUVIO_TOKENS.spacing.screenHorizontal,
    marginBottom: 8,
  },
  searchVodStripScroll: {
    paddingHorizontal: NUVIO_TOKENS.spacing.screenHorizontal,
    gap: 10,
  },
  searchVodChipCard: {
    width: 176,
    borderRadius: NUVIO_TOKENS.radius.poster,
    borderWidth: 0.75,
    padding: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  searchVodPoster: {
    width: 40,
    height: 54,
    borderRadius: 6,
    backgroundColor: '#1A1A1A',
  },
  searchVodMeta: {
    flex: 1,
    minWidth: 0,
  },
  searchVodTitle: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  searchVodCat: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  // ── Toast Anti-Sortie ──
  exitHintOverlay: {
    position: 'absolute',
    bottom: 92,
    left: 20,
    right: 20,
    alignItems: 'center',
    zIndex: 9999,
  },
  exitHintPill: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: NUVIO_TOKENS.radius.pill,
    borderWidth: 1,
  },
  exitHintText: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
});
