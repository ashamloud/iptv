// ═══════════════════════════════════════════════════════════════
// BOKK TV — Lecteur Vidéo Natif
// Contrôles Intégrés au Dock Inférieur, Plein Écran, Compatible TV
// ═══════════════════════════════════════════════════════════════

import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  Pressable,
  ActivityIndicator,
  Alert,
  Dimensions,
  useWindowDimensions,
  TouchableWithoutFeedback,
  BackHandler,
  Platform,
  DeviceEventEmitter,
  ScrollView,
} from 'react-native';
import { useVideoPlayer, VideoView, AudioTrack, SubtitleTrack } from 'expo-video';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { Channel } from '../data/channels';
import { resolveStreamUrl, resolveStreamUrlAsync, buildStreamHeaders, RTS_IDS } from '../services/stream';
import { FirebaseService, Subscriber } from '../services/firebase';
import { StorageService } from '../services/storage';
import { NUVIO_TOKENS, useNuvioTheme } from '../constants/nuvioTheme';
import { NuvioCardDepth } from './NuvioEffects';

export interface NativePlayerProps {
  channel: Channel;
  onClose: () => void;
  onPreviewLockTriggered?: () => void;
  isRegistered?: boolean;
  subscriber?: Subscriber | null;
  onNextChannel?: () => void;
  onPrevChannel?: () => void;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: (fullscreen: boolean) => void;
  userAccount?: string;
}

function isStreamHls(uri: string, channel?: Channel, forceHls: boolean = false): boolean {
  if (forceHls) return true;
  const lower = (uri || '').toLowerCase();
  if (lower.includes('.m3u8') || lower.includes('m3u')) return true;
  if (lower.includes('.ts') || lower.endsWith('.mpegts')) return false;
  if (channel?.type === 'ts') return false;
  if (channel?.type === 'hls') return true;
  return false;
}

async function buildVideoSourceAsync(
  channel: Channel,
  options: { useProxy?: boolean; bypassDns?: boolean; forceHls?: boolean } = {}
) {
  const { useProxy = false, bypassDns = false, forceHls = false } = options;
  const uri = await resolveStreamUrlAsync(channel.url, channel, useProxy, bypassDns);
  const isHls = isStreamHls(uri, channel, forceHls);
  const headers = buildStreamHeaders(channel, uri);
  return {
    uri,
    headers,
    useCaching: false,
    contentType: (isHls ? 'hls' : 'auto') as 'hls' | 'auto',
  };
}

// ── Configuration Pro IPTV Anti-Calage (Spécial Connexion 1.5 Mbps & Direct MPEG-TS/HLS) ──
// 1. preferredForwardBufferDuration: 30s :
//    Constitue un coussin profond pour absorber les micro-coupures et variations réseau.
// 2. minBufferForPlayback: 3.5s :
//    Attend 3.5s de tampon sain au démarrage ET après toute micro-coupure (bufferForPlaybackAfterRebufferMs)
//    afin d'éviter le cycle infini "démarre avec 1s -> se vide -> recale".
// 3. waitsToMinimizeStalling: true (iOS) :
//    AVPlayer stabilise la lecture avant d'afficher l'image sans figer inutilement.
// 4. prioritizeTimeOverSizeThreshold: true :
//    Garantit les 30s de buffer indépendamment du débit vidéo.
function getBufferConfig(isVod: boolean) {
  return {
    preferredForwardBufferDuration: isVod ? 45 : 30,
    minBufferForPlayback: isVod ? 3.0 : 3.5,
    maxBufferBytes: 0,
    waitsToMinimizeStalling: true,
    prioritizeTimeOverSizeThreshold: true,
  };
}

type QualityPreset = 'eco' | 'hd' | 'max';

function formatPlaybackClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function isFrenchTrack(track: { language?: string; label?: string; name?: string }): boolean {
  const lang = String(track.language || '').toLowerCase();
  const label = String(track.label || track.name || '').toLowerCase();
  return lang === 'fr' || lang.startsWith('fr-') || lang === 'fra' || lang === 'fre' || label.includes('franç') || label.includes('french');
}

function getResolutionCap(preset: QualityPreset): { width: number; height: number } | null {
  if (preset === 'eco') return { width: 854, height: 480 };   // ≤ ~1.2 Mbps (Fluide garanti à 1.5 Mbps)
  if (preset === 'hd') return { width: 1280, height: 720 };   // ≤ ~2.2 Mbps
  return null;                                                // Auto illimité
}

interface PlayerButtonProps {
  style?: any;
  focusedStyle?: any;
  onPress: () => void;
  children: React.ReactNode;
  hasTVPreferredFocus?: boolean;
  accessibilityLabel?: string;
  hitSlop?: any;
}

function PlayerButton({
  style,
  focusedStyle,
  onPress,
  children,
  hasTVPreferredFocus,
  accessibilityLabel,
  hitSlop
}: PlayerButtonProps) {
  const [isFocused, setIsFocused] = useState(false);
  const { theme } = useNuvioTheme();
  return (
    <Pressable
      focusable={true}
      accessible={true}
      hasTVPreferredFocus={hasTVPreferredFocus}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
      onPress={onPress}
      hitSlop={hitSlop}
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        style,
        isFocused && [
          styles.ctrlFocused,
          { borderColor: theme.focusRing, backgroundColor: theme.focusBackground },
        ],
        isFocused && focusedStyle,
        pressed && styles.ctrlPressed
      ]}
    >
      {children}
    </Pressable>
  );
}

interface ModalActionBtnProps {
  onPress: () => void;
  style?: any;
  focusedStyle?: any;
  hasTVPreferredFocus?: boolean;
  children: React.ReactNode;
}

function ModalActionBtn({
  onPress,
  style,
  focusedStyle,
  hasTVPreferredFocus,
  children
}: ModalActionBtnProps) {
  const [isFocused, setIsFocused] = useState(false);
  const { theme } = useNuvioTheme();
  return (
    <Pressable
      focusable={true}
      accessible={true}
      hasTVPreferredFocus={hasTVPreferredFocus}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
      onPress={onPress}
      style={({ pressed }) => [
        style,
        isFocused && [
          styles.modalBtnFocused,
          { borderColor: theme.focusRing, backgroundColor: theme.focusBackground },
        ],
        isFocused && focusedStyle,
        pressed && styles.ctrlPressed
      ]}
    >
      {children}
    </Pressable>
  );
}

export function NativePlayer({
  channel,
  onClose,
  onPreviewLockTriggered,
  isRegistered = false,
  subscriber,
  onNextChannel,
  onPrevChannel,
  isFavorite = false,
  onToggleFavorite,
  isFullscreen,
  onToggleFullscreen,
  userAccount
}: NativePlayerProps) {
  const [internalFullscreen, setInternalFullscreen] = useState<boolean>(false);
  const isPlayerFullscreen = isFullscreen !== undefined ? isFullscreen : internalFullscreen;
  const { width: winWidth } = useWindowDimensions();
  const isReducedTvBar = !isPlayerFullscreen && (Platform.isTV || winWidth >= 850);
  const dynamicDockHeight = isReducedTvBar ? 104 : Math.min(Math.round(winWidth * (9 / 16)), 200);
  const isWideControls = isPlayerFullscreen || winWidth >= 560;
  const { theme } = useNuvioTheme();

  // ── Chaînes de secours & multi-flux (regroupement des chaînes de même nom) ──
  const candidateChannels = useMemo(() => {
    return [channel, ...(channel.backupChannels || [])];
  }, [channel]);

  const [candidateIndex, setCandidateIndex] = useState<number>(0);
  const activeCandidate = candidateChannels[candidateIndex] || channel;

  const isVodItem =
    String(channel.id || '').startsWith('vod_') ||
    String(channel.id || '').startsWith('m3uvod_') ||
    channel.category === 'cinema';
  const [useProxy, setUseProxy] = useState<boolean>(false);
  const [qualityPreset, setQualityPreset] = useState<QualityPreset>(isVodItem ? 'max' : 'eco');
  const [isReported, setIsReported] = useState<boolean>(false);
  const [hasError, setHasError] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [concurrencyError, setConcurrencyError] = useState<string | null>(null);

  // Contrôles : affichage temporisé, pistes audio/sous-titres & progression VOD
  const [showControls, setShowControls] = useState<boolean>(true);
  const [showSettingsPanel, setShowSettingsPanel] = useState<boolean>(false);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [isBuffering, setIsBuffering] = useState<boolean>(true);
  const [audioTracks, setAudioTracks] = useState<AudioTrack[]>([]);
  const [activeAudioTrack, setActiveAudioTrack] = useState<AudioTrack | null>(null);
  const [subtitleTracks, setSubtitleTracks] = useState<SubtitleTrack[]>([]);
  const [activeSubtitleTrack, setActiveSubtitleTrack] = useState<SubtitleTrack | null>(null);
  const [vodPositionSec, setVodPositionSec] = useState<number>(0);
  const [vodDurationSec, setVodDurationSec] = useState<number>(0);
  const userPickedAudioRef = useRef<boolean>(false);
  const showSettingsPanelRef = useRef<boolean>(false);
  showSettingsPanelRef.current = showSettingsPanel;

  const previewTimerRef = useRef<any>(null);
  const hideControlsTimerRef = useRef<any>(null);
  const bufferingTimerRef = useRef<any>(null);
  const stallWatchdogRef = useRef<any>(null);
  const autoRetryCountRef = useRef<number>(0);
  const liveReconnectCountRef = useRef<number>(0);
  const shortEofLoopCountRef = useRef<number>(0);
  const playStartedAtRef = useRef<number>(0);
  const hasAutoSwitchedBackupRef = useRef<boolean>(false);
  const hasTriedBypassDnsRef = useRef<boolean>(false);
  const hasTriedForceHlsRef = useRef<boolean>(false);
  const hasStartedPlayingRef = useRef<boolean>(false);
  const lastErrorTimeRef = useRef<number>(0);
  const qualityPresetRef = useRef<QualityPreset>(qualityPreset);
  qualityPresetRef.current = qualityPreset;
  const isPlayingRef = useRef<boolean>(true);
  isPlayingRef.current = isPlaying;
  const sessionIdRef = useRef<string>('');
  const videoViewRef = useRef<any>(null);
  const isRegisteredRef = useRef<boolean>(isRegistered);
  isRegisteredRef.current = isRegistered;

  const isFirstMountRef = useRef<boolean>(true);
  const initialSourceRef = useRef<any>(undefined);
  if (initialSourceRef.current === undefined) {
    const raw = (channel?.url || '').trim();
    const isAcanKey = Boolean(raw && RTS_IDS[raw.toLowerCase()]);
    if (!raw || isAcanKey) {
      initialSourceRef.current = null;
    } else {
      const resolved = resolveStreamUrl(raw, channel, false, false);
      initialSourceRef.current = {
        uri: resolved,
        headers: buildStreamHeaders(channel, resolved),
        useCaching: false,
        contentType: (isStreamHls(resolved, channel, false) ? 'hls' : 'auto') as 'hls' | 'auto',
      };
    }
  }

  // Source initiale stabilisée (évite double connexion, race condition et accès mauvais thread)
  const player = useVideoPlayer(
    initialSourceRef.current as any,
    (p) => {
      try {
        p.loop = false;
        p.staysActiveInBackground = false;
        p.bufferOptions = getBufferConfig(isVodItem);
        p.maxResolution = getResolutionCap(isVodItem ? 'max' : 'eco');
        if (initialSourceRef.current) {
          p.play();
        }
      } catch { }
    }
  );

  const applySourceToPlayer = useCallback(async (
    targetChan: Channel,
    options: { useProxy?: boolean; bypassDns?: boolean; forceHls?: boolean; useFallbackUrl?: boolean } = {}
  ) => {
    const effectiveChan = options.useFallbackUrl && targetChan.fallbackUrl
      ? { ...targetChan, url: targetChan.fallbackUrl }
      : targetChan;
    const nextSource = await buildVideoSourceAsync(effectiveChan, options);
    try {
      player.bufferOptions = getBufferConfig(isVodItem);
      player.maxResolution = getResolutionCap(qualityPresetRef.current);
    } catch { }
    try {
      if (typeof player.replaceAsync === 'function') {
        await player.replaceAsync(nextSource);
      } else {
        player.replace(nextSource);
      }
    } catch {
      try { player.replace(nextSource); } catch { }
    }
    try { player.play(); } catch { }
  }, [player, isVodItem]);

  // Réinitialiser le timer d'auto-masquage des contrôles
  const resetControlsTimeout = useCallback(() => {
    if (hideControlsTimerRef.current) {
      clearTimeout(hideControlsTimerRef.current);
    }
    setShowControls(true);
    if (!showSettingsPanelRef.current) {
      hideControlsTimerRef.current = setTimeout(() => {
        if (!showSettingsPanelRef.current) {
          setShowControls(false);
        }
      }, 4800);
    }
  }, []);

  const toggleControls = () => {
    if (showSettingsPanel) {
      setShowSettingsPanel(false);
      resetControlsTimeout();
      return;
    }
    if (showControls) {
      setShowControls(false);
      if (hideControlsTimerRef.current) clearTimeout(hideControlsTimerRef.current);
    } else {
      resetControlsTimeout();
    }
  };

  const handleTogglePlayPause = () => {
    resetControlsTimeout();
    if (isPlaying) {
      player.pause();
      setIsPlaying(false);
    } else {
      player.play();
      setIsPlaying(true);
    }
  };

  const handleToggleMute = () => {
    resetControlsTimeout();
    const nextMute = !isMuted;
    setIsMuted(nextMute);
    player.muted = nextMute;
  };

  const handleToggleFullscreen = () => {
    resetControlsTimeout();
    const nextVal = !isPlayerFullscreen;
    if (onToggleFullscreen) {
      onToggleFullscreen(nextVal);
    } else {
      setInternalFullscreen(nextVal);
    }
  };

  // Gestion cohérente de la touche Retour sur Android / Smart TV :
  // 1. Paramètres ouverts -> fermer d'abord les paramètres et revenir au lecteur
  // 2. Mobile plein écran -> repasser en lecteur intégré
  // 3. TV / lecteur standard -> fermer le lecteur et revenir à la page précédente
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const onBack = () => {
      if (showSettingsPanel) {
        setShowSettingsPanel(false);
        resetControlsTimeout();
        return true;
      }
      if (Platform.isTV) {
        onClose();
        return true;
      }
      if (isPlayerFullscreen) {
        if (onToggleFullscreen) {
          onToggleFullscreen(false);
        } else {
          setInternalFullscreen(false);
        }
        return true;
      }
      onClose();
      return true;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBack);
    return () => sub.remove();
  }, [showSettingsPanel, isPlayerFullscreen, onToggleFullscreen, onClose, resetControlsTimeout]);

  // ── Interception des touches TV (CH+, CH-, Médias, D-Pad) via KeyEvent ──
  // Sur Android TV, lorsque les contrôles ou les modales sont visibles, le focus natif
  // D-Pad doit naviguer librement entre les boutons sans être intercepté.
  useEffect(() => {
    if (!Platform.isTV && Platform.OS !== 'android') return;

    const KEYCODE_CHANNEL_UP = 166; // CH+ (télécommande)
    const KEYCODE_CHANNEL_DOWN = 167; // CH-
    const KEYCODE_MEDIA_NEXT = 87;  // >>|
    const KEYCODE_MEDIA_PREV = 88;  // |<<
    const KEYCODE_DPAD_RIGHT = 22;  // → (zapping rapide en lecture)
    const KEYCODE_DPAD_LEFT = 21;  // ←
    const KEYCODE_DPAD_UP = 19;  // ↑ (afficher contrôles)
    const KEYCODE_DPAD_DOWN = 20;  // ↓ (afficher contrôles)

    const handleKeyDown = (evt: any) => {
      const keyCode = evt?.keyCode ?? evt?.nativeEvent?.keyCode;
      if (!keyCode) return;

      // RÈGLE ESSENTIELLE TV : Si les contrôles, paramètres ou modales sont visibles,
      // laisser le système de focus natif Android TV déplacer le curseur entre les boutons !
      if (showControls || showSettingsPanel || hasError || concurrencyError) {
        return;
      }

      // En lecture vidéo pure (contrôles masqués) :
      switch (keyCode) {
        case KEYCODE_CHANNEL_UP:
        case KEYCODE_MEDIA_NEXT:
        case KEYCODE_DPAD_RIGHT:
          // Chaîne suivante (zapping direct)
          if (onNextChannel) {
            onNextChannel();
            resetControlsTimeout();
          }
          break;
        case KEYCODE_CHANNEL_DOWN:
        case KEYCODE_MEDIA_PREV:
        case KEYCODE_DPAD_LEFT:
          // Chaîne précédente
          if (onPrevChannel) {
            onPrevChannel();
            resetControlsTimeout();
          }
          break;
        case KEYCODE_DPAD_UP:
        case KEYCODE_DPAD_DOWN:
          // Réveiller l'interface et afficher les contrôles avec focus
          resetControlsTimeout();
          break;
        default:
          break;
      }
    };

    // Écouter via DeviceEventEmitter (disponible sur Expo TV natif)
    const sub = DeviceEventEmitter.addListener('onKeyDown', handleKeyDown);
    return () => sub.remove();
  }, [showControls, showSettingsPanel, hasError, concurrencyError, onNextChannel, onPrevChannel, resetControlsTimeout]);

  const handleTogglePiP = async () => {
    resetControlsTimeout();
    try {
      if (videoViewRef.current?.startPictureInPicture) {
        await videoViewRef.current.startPictureInPicture();
      }
    } catch { }
  };

  // ── Solution 3 : Verrouillage Session Unique (1 Écran Simultané) ──
  useEffect(() => {
    let intervalId: any = null;
    let isCancelled = false;

    async function initSession() {
      if (subscriber && subscriber.id) {
        const deviceId = await StorageService.getDeviceId();
        const deviceName = StorageService.getDeviceName();
        const sessionId = `sess_${deviceId}_${Date.now()}`;
        sessionIdRef.current = sessionId;

        await FirebaseService.claimActiveSession(subscriber.id, sessionId, deviceName);

        // Espacement à 35s pour laisser 100% de la bande passante au streaming vidéo
        intervalId = setInterval(async () => {
          if (isCancelled) return;
          const res = await FirebaseService.verifyActiveSession(subscriber.id, sessionIdRef.current);
          if (!res.isValid) {
            player.pause();
            if (res.isSuspended) {
              setConcurrencyError("Votre compte a été suspendu par l'administrateur.");
            } else if (res.otherDevice) {
              setConcurrencyError(
                `Lecture interrompue : ce compte diffuse actuellement sur « ${res.otherDevice} ». Votre formule BOKK TV est limitée à 1 écran à la fois.`
              );
            }
          } else {
            setConcurrencyError(null);
          }
        }, 35000);
      }
    }

    initSession();

    return () => {
      isCancelled = true;
      if (intervalId) clearInterval(intervalId);
      if (subscriber && subscriber.id && sessionIdRef.current) {
        FirebaseService.releaseActiveSession(subscriber.id, sessionIdRef.current);
      }
    };
  }, [subscriber?.id, channel.id]);

  const handleReclaimSession = async () => {
    if (!subscriber || !subscriber.id) return;
    const deviceId = await StorageService.getDeviceId();
    const deviceName = StorageService.getDeviceName();
    const sessionId = `sess_${deviceId}_${Date.now()}`;
    sessionIdRef.current = sessionId;

    await FirebaseService.claimActiveSession(subscriber.id, sessionId, deviceName);
    setConcurrencyError(null);
    player.play();
    setIsPlaying(true);
  };

  const handleCycleQuality = useCallback(() => {
    resetControlsTimeout();
    setQualityPreset((prev) => {
      const next: QualityPreset = prev === 'eco' ? 'hd' : prev === 'hd' ? 'max' : 'eco';
      try {
        player.maxResolution = getResolutionCap(next);
      } catch { }
      return next;
    });
  }, [player, resetControlsTimeout]);

  const clearBufferingTimers = useCallback(() => {
    if (bufferingTimerRef.current) {
      clearTimeout(bufferingTimerRef.current);
      bufferingTimerRef.current = null;
    }
    if (stallWatchdogRef.current) {
      clearTimeout(stallWatchdogRef.current);
      stallWatchdogRef.current = null;
    }
  }, []);

  const handleRetryDirect = useCallback(async () => {
    setHasError(false);
    setUseProxy(false);
    setIsBuffering(true);
    setStatusMessage('Reconnexion directe...');
    await applySourceToPlayer(activeCandidate, {
      useProxy: false,
      bypassDns: hasTriedBypassDnsRef.current,
      forceHls: hasTriedForceHlsRef.current,
      useFallbackUrl: true,
    });
  }, [activeCandidate, applySourceToPlayer]);

  const handleRetryWithProxy = useCallback(async () => {
    setHasError(false);
    setUseProxy(true);
    setIsBuffering(true);
    setStatusMessage('Connexion de secours...');
    await applySourceToPlayer(activeCandidate, {
      useProxy: true,
      bypassDns: false,
      forceHls: hasTriedForceHlsRef.current,
    });
  }, [activeCandidate, applySourceToPlayer]);

  // Basculer manuellement ou automatiquement sur la chaîne de secours (même nom)
  const handleSwitchBackupStream = useCallback(async () => {
    resetControlsTimeout();
    if (candidateChannels.length > 1) {
      const nextIdx = (candidateIndex + 1) % candidateChannels.length;
      setCandidateIndex(nextIdx);
      const targetChan = candidateChannels[nextIdx];
      hasTriedBypassDnsRef.current = false;
      hasTriedForceHlsRef.current = false;
      setUseProxy(false);
      setStatusMessage(`Flux alternatif (${nextIdx + 1}/${candidateChannels.length}) : ${targetChan.name}...`);
      setIsBuffering(true);
      setHasError(false);
      try {
        await applySourceToPlayer(targetChan, { useProxy: false });
        setIsPlaying(true);
      } catch {
        setHasError(true);
      }
    } else {
      handleRetryWithProxy();
    }
  }, [candidateChannels, candidateIndex, applySourceToPlayer, resetControlsTimeout, handleRetryWithProxy]);

  // Procédure graduée de récupération anti-calage / coupure
  // ⚠️ RÈGLE NATIF : NE JAMAIS utiliser le proxy Vercel pour les live streams sur app mobile.
  // Le proxy ajoute 200-400ms de latence ET a un timeout 30s qui cause des coupures périodiques.
  // L'app native (Android/iOS) n'a PAS de restriction CORS → connexion directe toujours possible.
  const recoverFromFailureOrStall = useCallback(async (reason: 'error' | 'stall' | 'eof') => {
    clearBufferingTimers();
    const now = Date.now();
    if (now - lastErrorTimeRef.current < 2500) return;
    lastErrorTimeRef.current = now;

    // EOF sur direct MPEG-TS / HLS :
    // Si la lecture a duré < 8s deux fois de suite, c'est une boucle de segment mort :
    // ne pas boucler à l'infini sur la même image -> passer au flux de secours !
    if (reason === 'eof' && !isVodItem) {
      const playedMs = playStartedAtRef.current ? (now - playStartedAtRef.current) : 0;
      if (playedMs < 8000) {
        shortEofLoopCountRef.current += 1;
      } else {
        shortEofLoopCountRef.current = 0;
      }

      if (shortEofLoopCountRef.current < 2) {
        liveReconnectCountRef.current += 1;
        setIsBuffering(true);
        setStatusMessage('Reconnexion directe...');
        await applySourceToPlayer(activeCandidate, {
          useProxy: false,
          bypassDns: hasTriedBypassDnsRef.current,
          forceHls: hasTriedForceHlsRef.current,
        });
        return;
      }
      // Chute volontaire vers Étape 1 (secours/miroir) si boucle courte répétée
    }

    // Étape 1 : Bascule sur flux de secours si plusieurs sources pour la chaîne
    if (candidateChannels.length > 1 && !hasAutoSwitchedBackupRef.current) {
      hasAutoSwitchedBackupRef.current = true;
      setStatusMessage(`Basculement vers flux alternatif (${candidateChannels.length} sources)...`);
      setIsBuffering(true);
      setTimeout(() => { handleSwitchBackupStream(); }, 600);
      return;
    }

    // Étape 2 : Contournement IP directe (bypass DNS FAI) — uniquement barrelastv
    if (!hasTriedBypassDnsRef.current && (activeCandidate.url || '').includes('barrelastv.ottcst.org')) {
      hasTriedBypassDnsRef.current = true;
      setStatusMessage('Optimisation route directe...');
      setIsBuffering(true);
      await applySourceToPlayer(activeCandidate, { useProxy: false, bypassDns: true, forceHls: hasTriedForceHlsRef.current });
      return;
    }

    // Étape 3 : Forcer HLS si flux TS redirige vers .m3u8
    if (!hasTriedForceHlsRef.current && activeCandidate.type === 'ts' && !(activeCandidate.url || '').includes('.ts')) {
      hasTriedForceHlsRef.current = true;
      setStatusMessage('Adaptation du format de flux...');
      setIsBuffering(true);
      await applySourceToPlayer(activeCandidate, { useProxy: false, bypassDns: hasTriedBypassDnsRef.current, forceHls: true });
      return;
    }

    // Étape 4 : URL miroir (fallbackUrl)
    if (autoRetryCountRef.current < 1 && activeCandidate.fallbackUrl && activeCandidate.fallbackUrl !== activeCandidate.url) {
      autoRetryCountRef.current += 1;
      setStatusMessage('Reconnexion sur serveur miroir...');
      setIsBuffering(true);
      setTimeout(() => { handleRetryDirect(); }, 800);
      return;
    }

    // Étape 5 : Dernière tentative — connexion directe fraîche (reset complet, toujours sans proxy)
    // Sur mobile natif, le proxy Vercel est pire que la connexion directe (timeout 30s garanti).
    if (autoRetryCountRef.current < 2) {
      autoRetryCountRef.current += 1;
      hasTriedBypassDnsRef.current = false;
      hasTriedForceHlsRef.current = false;
      setStatusMessage('Reconnexion au serveur...');
      setIsBuffering(true);
      await applySourceToPlayer(activeCandidate, { useProxy: false });
      return;
    }

    setHasError(true);
    setIsBuffering(false);
    setStatusMessage('Signal indisponible. Vérifiez votre connexion ou changez de chaîne.');
  }, [clearBufferingTimers, isVodItem, activeCandidate, candidateChannels.length, applySourceToPlayer, handleSwitchBackupStream, handleRetryDirect]);

  // Écouter les changements d'état du lecteur expo-video + Watchdog anti-calage 10s + Auto-reconnexion Direct
  useEffect(() => {
    const startStallWatchdog = () => {
      if (stallWatchdogRef.current) clearTimeout(stallWatchdogRef.current);
      stallWatchdogRef.current = setTimeout(() => {
        if (!concurrencyError && !hasError && isPlayingRef.current) {
          console.warn('[BOKK TV] Watchdog 15s déclenché (tampon bloqué), récupération automatique...');
          recoverFromFailureOrStall('stall');
        }
      }, 15000);
    };

    const subStatus = player.addListener('statusChange', ({ status, error }) => {
      if (status === 'error' || error) {
        recoverFromFailureOrStall('error');
      } else if (status === 'idle') {
        if (!isVodItem && hasStartedPlayingRef.current && !hasError) {
          recoverFromFailureOrStall('eof');
        }
      } else if (status === 'readyToPlay') {
        clearBufferingTimers();
        autoRetryCountRef.current = 0;
        hasStartedPlayingRef.current = true;
        if (!playStartedAtRef.current) playStartedAtRef.current = Date.now();
        setHasError(false);
        setIsBuffering(false);
        setStatusMessage('');
      } else if (status === 'loading') {
        if (!bufferingTimerRef.current) {
          bufferingTimerRef.current = setTimeout(() => {
            setIsBuffering(true);
          }, 900);
        }
        startStallWatchdog();
      }
    });

    const subPlaying = player.addListener('playingChange', ({ isPlaying: playing }) => {
      setIsPlaying(playing);
      if (playing) {
        clearBufferingTimers();
        autoRetryCountRef.current = 0;
        liveReconnectCountRef.current = 0;
        hasStartedPlayingRef.current = true;
        playStartedAtRef.current = Date.now();
        setIsBuffering(false);
      }
    });

    const subEnded = player.addListener('playToEnd', () => {
      if (!isVodItem && !hasError) {
        recoverFromFailureOrStall('eof');
      }
    });

    // Pistes Audio & Sous-titres (préférence automatique pour le Français)
    const subAvailAudio = player.addListener('availableAudioTracksChange', ({ availableAudioTracks }) => {
      const list = Array.isArray(availableAudioTracks) ? availableAudioTracks : [];
      setAudioTracks(list);
      if (!userPickedAudioRef.current && list.length > 0) {
        const french = list.find((t) => isFrenchTrack(t));
        if (french && player.audioTrack?.id !== french.id) {
          try {
            player.audioTrack = french;
            setActiveAudioTrack(french);
          } catch {}
        }
      }
    });

    const subAudioChange = player.addListener('audioTrackChange', ({ audioTrack }) => {
      setActiveAudioTrack(audioTrack || null);
    });

    const subAvailSub = player.addListener('availableSubtitleTracksChange', ({ availableSubtitleTracks }) => {
      setSubtitleTracks(Array.isArray(availableSubtitleTracks) ? availableSubtitleTracks : []);
    });

    const subSubtitleChange = player.addListener('subtitleTrackChange', ({ subtitleTrack }) => {
      setActiveSubtitleTrack(subtitleTrack || null);
    });

    const subTime = isVodItem
      ? player.addListener('timeUpdate', ({ currentTime }) => {
          setVodPositionSec(currentTime || 0);
          try {
            if (player.duration && player.duration > 0) {
              setVodDurationSec(player.duration);
            }
          } catch {}
        })
      : null;

    return () => {
      subStatus.remove();
      subPlaying.remove();
      subEnded.remove();
      subAvailAudio.remove();
      subAudioChange.remove();
      subAvailSub.remove();
      subSubtitleChange.remove();
      subTime?.remove();
      clearBufferingTimers();
    };
  }, [player, isVodItem, hasError, concurrencyError, clearBufferingTimers, recoverFromFailureOrStall]);

  // Recharger le flux UNIQUEMENT si la chaîne change (une seule requête HTTP propre)
  useEffect(() => {
    let isCancelled = false;
    autoRetryCountRef.current = 0;
    liveReconnectCountRef.current = 0;
    shortEofLoopCountRef.current = 0;
    playStartedAtRef.current = 0;
    hasAutoSwitchedBackupRef.current = false;
    hasTriedBypassDnsRef.current = false;
    hasTriedForceHlsRef.current = false;
    hasStartedPlayingRef.current = false;
    lastErrorTimeRef.current = 0;
    userPickedAudioRef.current = false;
    clearBufferingTimers();
    setUseProxy(false);
    setConcurrencyError(null);
    setShowSettingsPanel(false);
    setAudioTracks([]);
    setActiveAudioTrack(null);
    setSubtitleTracks([]);
    setActiveSubtitleTrack(null);
    setVodPositionSec(0);
    setVodDurationSec(0);
    setHasError(false);
    setIsBuffering(true);
    setIsReported(false);
    setStatusMessage('');
    setCandidateIndex(0);

    async function initChannelPlayback() {
      if (isCancelled) return;
      const shouldSkipReplace = isFirstMountRef.current && initialSourceRef.current !== null;
      isFirstMountRef.current = false;
      if (shouldSkipReplace) {
        try { player.play(); } catch { }
      } else {
        await applySourceToPlayer(channel, { useProxy: false });
      }
      if (isCancelled) return;
      setIsPlaying(true);
      resetControlsTimeout();
    }

    initChannelPlayback();

    // Règle d'aperçu UNIQUEMENT pour les visiteurs non connectés (30 secondes continues)
    if (!isRegisteredRef.current && onPreviewLockTriggered) {
      if (previewTimerRef.current) clearTimeout(previewTimerRef.current);
      previewTimerRef.current = setTimeout(() => {
        player.pause();
        onPreviewLockTriggered();
      }, 30000);
    }

    return () => {
      isCancelled = true;
      if (previewTimerRef.current) clearTimeout(previewTimerRef.current);
      if (hideControlsTimerRef.current) clearTimeout(hideControlsTimerRef.current);
      clearBufferingTimers();
    };
  }, [channel.id]);

  const handleReport = async (reasonOverride?: string) => {
    if (isReported) return;
    const reason =
      typeof reasonOverride === 'string' && reasonOverride.trim()
        ? reasonOverride.trim()
        : (statusMessage || 'Chaîne signalée par un utilisateur');
    const reporter =
      userAccount ||
      (subscriber ? `${subscriber.prenom || 'Abonné'} (${subscriber.phone || subscriber.id})` : 'Visiteur');
    const res = await FirebaseService.reportChannel(channel, {
      reason,
      source: channel.playlistName || (channel.isM3u ? 'M3U Cloud' : channel.group || 'Catalogue BOKK'),
      reportedBy: reporter,
    });
    if (res.success) {
      setIsReported(true);
      Alert.alert(
        'Signalement transmis',
        `Le problème sur "${channel.name}" a été envoyé à l'administrateur.`
      );
    } else {
      Alert.alert(
        'Envoi impossible',
        `Impossible de transmettre le signalement pour le moment (${res.error || 'Erreur réseau'}).`
      );
    }
  };

  const logoUri = (activeCandidate.logo && activeCandidate.logo.startsWith('http'))
    ? activeCandidate.logo
    : (channel.logo && channel.logo.startsWith('http'))
      ? channel.logo
      : null;

  return (
    <View
      style={[
        styles.container,
        !isPlayerFullscreen && { height: dynamicDockHeight },
        isReducedTvBar && styles.reducedTvContainer,
        isPlayerFullscreen && styles.containerFullscreen,
      ]}
    >
      {/* ── Surface Vidéo (Mini-aperçu en mode TV réduit pour libérer la liste des chaînes) ── */}
      {isReducedTvBar ? (
        <View style={styles.reducedTvRow}>
          <Pressable
            onPress={handleToggleFullscreen}
            focusable={true}
            hasTVPreferredFocus={false}
            style={({ pressed }) => [styles.reducedTvPreviewWrap, pressed && { opacity: 0.88 }]}
            accessibilityLabel="Agrandir le lecteur en plein écran"
          >
            <VideoView
              ref={videoViewRef}
              player={player}
              style={styles.video}
              nativeControls={false}
              allowsPictureInPicture
              contentFit="contain"
              surfaceType={Platform.isTV ? 'textureView' : 'surfaceView'}
            />
          </Pressable>
          <View style={styles.reducedTvInfoCol}>
            <View style={styles.reducedTvBadgeRow}>
              <View style={[styles.badgeLive, { backgroundColor: NUVIO_TOKENS.brandRed, borderWidth: 0 }]}>
                <View style={[styles.liveGreenDot, { backgroundColor: '#FFFFFF' }]} />
                <Text style={[styles.badgeLiveText, { color: '#FFFFFF' }]}>
                  {isVodItem ? 'VOD' : 'EN DIRECT'}
                </Text>
              </View>
              <Text style={styles.reducedTvMetaText} numberOfLines={1}>
                {(activeCandidate.group || activeCandidate.category || 'TV').toUpperCase()}
              </Text>
            </View>
            <Text style={styles.reducedTvTitle} numberOfLines={1}>
              {activeCandidate.name}
            </Text>
            {!!statusMessage && !hasError && (
              <Text style={styles.reducedTvStatus} numberOfLines={1}>
                {statusMessage}
              </Text>
            )}
          </View>
          <View style={styles.reducedTvActions}>
            {onPrevChannel && (
              <PlayerButton style={styles.reducedActionBtn} onPress={onPrevChannel} accessibilityLabel="Chaîne précédente">
                <Ionicons name="play-skip-back" size={17} color={NUVIO_TOKENS.textPrimary} />
              </PlayerButton>
            )}
            <PlayerButton style={styles.reducedActionBtn} onPress={handleTogglePlayPause} accessibilityLabel={isPlaying ? 'Pause' : 'Lecture'}>
              <Ionicons name={isPlaying ? 'pause' : 'play'} size={17} color={NUVIO_TOKENS.textPrimary} />
            </PlayerButton>
            {onNextChannel && (
              <PlayerButton style={styles.reducedActionBtn} onPress={onNextChannel} accessibilityLabel="Chaîne suivante">
                <Ionicons name="play-skip-forward" size={17} color={NUVIO_TOKENS.textPrimary} />
              </PlayerButton>
            )}
            <PlayerButton
              style={[styles.reducedPrimaryBtn, { backgroundColor: '#F1F1F1' }]}
              onPress={handleToggleFullscreen}
              accessibilityLabel="Plein écran"
            >
              <Ionicons name="expand-outline" size={17} color="#0F0F0F" />
              <Text style={styles.reducedPrimaryBtnText}>Plein écran</Text>
            </PlayerButton>
            <PlayerButton
              style={[styles.reducedActionBtn, { backgroundColor: '#2A1E1E' }]}
              onPress={onClose}
              accessibilityLabel="Fermer le lecteur"
            >
              <Ionicons name="close" size={18} color="#F1F1F1" />
            </PlayerButton>
          </View>
        </View>
      ) : (
        <Pressable
          onPress={toggleControls}
          focusable={isPlayerFullscreen && !showControls}
          hasTVPreferredFocus={Platform.isTV && isPlayerFullscreen && !showControls}
          style={StyleSheet.absoluteFill}
        >
          <VideoView
            ref={videoViewRef}
            player={player}
            style={styles.video}
            nativeControls={false}
            allowsPictureInPicture
            contentFit="contain"
            surfaceType={Platform.isTV ? 'textureView' : 'surfaceView'}
          />
        </Pressable>
      )}

      {/* ── Spinner BOKK TV de chargement ── */}
      {isBuffering && !hasError && !concurrencyError && !isReducedTvBar && (
        <View style={[styles.bufferingOverlay, { backgroundColor: NUVIO_TOKENS.scrimLight }]} pointerEvents="none">
          <View style={styles.spinnerWrap}>
            <ActivityIndicator size="large" color={theme.accent} />
            <Text style={[styles.spinnerText, { color: NUVIO_TOKENS.textPrimary }]}>
              {statusMessage || 'BOKK TV'}
            </Text>
          </View>
        </View>
      )}

      {/* ═══════════════════════════════════════════════════════════════ */}
      {/* ── OVERLAY DES CONTRÔLES PLEIN ÉCRAN / MOBILE ── */}
      {/* ═══════════════════════════════════════════════════════════════ */}
      {!isReducedTvBar && showControls && !hasError && !concurrencyError && (
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
          {/* ── 1. BARRE SUPÉRIEURE NUVIO (Retour + Titre + 2-3 Actions) ── */}
          <LinearGradient
            colors={[NUVIO_TOKENS.playerControlsBackground, 'rgba(0,0,0,0.3)', 'transparent']}
            style={styles.topGradient}
            pointerEvents="box-none"
          >
            <View style={styles.topBar}>
              <View style={styles.topLeftGroup}>
                <PlayerButton
                  style={styles.backCircleBtn}
                  onPress={onClose}
                  hitSlop={10}
                  accessibilityLabel="Fermer ou quitter le lecteur"
                >
                  <Ionicons name="chevron-back" size={20} color={NUVIO_TOKENS.textPrimary} />
                </PlayerButton>

                {logoUri ? (
                  <Image
                    source={{ uri: logoUri }}
                    style={styles.topMiniLogo}
                    contentFit="contain"
                  />
                ) : null}

                <View style={styles.topTitleCol}>
                  <Text style={styles.topChannelTitle} numberOfLines={1}>
                    {activeCandidate.name}
                  </Text>
                  <View style={styles.topMetaRow}>
                    <View style={[styles.liveGreenDot, isVodItem && { backgroundColor: NUVIO_TOKENS.info }]} />
                    <Text style={styles.topMetaSub} numberOfLines={1}>
                      {isVodItem ? 'FILM / SÉRIE' : 'EN DIRECT'} • {(activeCandidate.group || activeCandidate.category || 'TV').toUpperCase()} • {activeCandidate.badge || 'HD'}
                    </Text>
                  </View>
                </View>
              </View>

              <View style={styles.topRightActions}>
                <PlayerButton
                  style={styles.streamModePill}
                  onPress={() => {
                    if (hideControlsTimerRef.current) clearTimeout(hideControlsTimerRef.current);
                    try {
                      setAudioTracks(player.availableAudioTracks || []);
                      setActiveAudioTrack(player.audioTrack || null);
                      setSubtitleTracks(player.availableSubtitleTracks || []);
                      setActiveSubtitleTrack(player.subtitleTrack || null);
                    } catch {}
                    setShowSettingsPanel(true);
                  }}
                  accessibilityLabel="Paramètres de lecture, langue et qualité"
                >
                  <Ionicons name="options-outline" size={14} color={NUVIO_TOKENS.textPrimary} />
                  <Text style={styles.streamModeText}>
                    {isWideControls ? 'Réglages' : 'Audio/Qualité'}
                  </Text>
                </PlayerButton>

                {isWideControls && (
                  <PlayerButton
                    style={styles.streamModePill}
                    onPress={handleCycleQuality}
                    accessibilityLabel="Changer la qualité vidéo"
                  >
                    <Ionicons
                      name="speedometer-outline"
                      size={12}
                      color={
                        qualityPreset === 'eco'
                          ? NUVIO_TOKENS.warning
                          : qualityPreset === 'hd'
                          ? NUVIO_TOKENS.info
                          : NUVIO_TOKENS.success
                      }
                    />
                    <Text style={styles.streamModeText}>
                      {qualityPreset === 'eco' ? 'Fluide' : qualityPreset === 'hd' ? 'HD 720p' : 'Auto'}
                    </Text>
                  </PlayerButton>
                )}

                <PlayerButton
                  style={[styles.reportBtn, isReported && styles.reportBtnDone]}
                  onPress={() => handleReport('Signalement lecteur')}
                  accessibilityLabel="Signaler un flux HS"
                >
                  <Ionicons
                    name={isReported ? 'checkmark-circle' : 'warning-outline'}
                    size={14}
                    color={isReported ? NUVIO_TOKENS.success : NUVIO_TOKENS.textSecondary}
                  />
                  {isWideControls && (
                    <Text style={[styles.reportText, isReported && styles.reportTextDone]}>
                      {isReported ? 'Signalé' : 'Signaler'}
                    </Text>
                  )}
                </PlayerButton>
              </View>
            </View>
          </LinearGradient>

          {/* ── 2. DOCK INFÉRIEUR ÉPURÉ (VOD avec barre temps / Live Direct sans barre inutile) ── */}
          <LinearGradient
            colors={['transparent', NUVIO_TOKENS.playerControlsBackground, 'rgba(0,0,0,0.92)']}
            style={styles.bottomDock}
            pointerEvents="box-none"
          >
            {isVodItem && vodDurationSec > 0 && (
              <View style={styles.vodTimelineRow}>
                <Text style={styles.vodTimeText}>{formatPlaybackClock(vodPositionSec)}</Text>
                <View style={styles.vodTrackBg}>
                  <View
                    style={[
                      styles.vodTrackFill,
                      {
                        backgroundColor: theme.accent,
                        width: `${Math.min(100, Math.max(0, (vodPositionSec / vodDurationSec) * 100))}%`,
                      },
                    ]}
                  />
                </View>
                <Text style={styles.vodTimeText}>{formatPlaybackClock(vodDurationSec)}</Text>
              </View>
            )}

            <View style={styles.dockControlsRow}>
              {/* Groupe Gauche : Précédent/Reculer, Play/Pause, Suivant/Avancer, Son */}
              <View style={styles.dockControlsLeft}>
                {isVodItem ? (
                  <PlayerButton
                    style={styles.circleCtrlBtn}
                    onPress={() => {
                      resetControlsTimeout();
                      try { player.seekBy(-10); } catch {}
                    }}
                    hitSlop={8}
                    accessibilityLabel="Reculer de 10 secondes"
                  >
                    <Ionicons name="play-back" size={16} color={NUVIO_TOKENS.textPrimary} />
                  </PlayerButton>
                ) : onPrevChannel ? (
                  <PlayerButton
                    style={styles.circleCtrlBtn}
                    onPress={() => {
                      resetControlsTimeout();
                      onPrevChannel();
                    }}
                    hitSlop={8}
                    accessibilityLabel="Chaîne précédente"
                  >
                    <Ionicons name="play-skip-back" size={17} color={NUVIO_TOKENS.textPrimary} />
                  </PlayerButton>
                ) : null}

                <PlayerButton
                  style={[styles.mainPlayPauseBtn, { backgroundColor: theme.accent }]}
                  onPress={handleTogglePlayPause}
                  accessibilityLabel={isPlaying ? 'Pause' : 'Lecture'}
                >
                  <Ionicons
                    name={isPlaying ? 'pause' : 'play'}
                    size={21}
                    color={theme.onAccent}
                    style={!isPlaying && { marginLeft: 2 }}
                  />
                </PlayerButton>

                {isVodItem ? (
                  <PlayerButton
                    style={styles.circleCtrlBtn}
                    onPress={() => {
                      resetControlsTimeout();
                      try { player.seekBy(10); } catch {}
                    }}
                    hitSlop={8}
                    accessibilityLabel="Avancer de 10 secondes"
                  >
                    <Ionicons name="play-forward" size={16} color={NUVIO_TOKENS.textPrimary} />
                  </PlayerButton>
                ) : onNextChannel ? (
                  <PlayerButton
                    style={styles.circleCtrlBtn}
                    onPress={() => {
                      resetControlsTimeout();
                      onNextChannel();
                    }}
                    hitSlop={8}
                    accessibilityLabel="Chaîne suivante"
                  >
                    <Ionicons name="play-skip-forward" size={17} color={NUVIO_TOKENS.textPrimary} />
                  </PlayerButton>
                ) : null}

                <PlayerButton
                  style={styles.circleCtrlBtn}
                  onPress={handleToggleMute}
                  hitSlop={8}
                  accessibilityLabel={isMuted ? 'Activer le son' : 'Couper le son'}
                >
                  <Ionicons
                    name={isMuted ? 'volume-mute' : 'volume-high'}
                    size={18}
                    color={NUVIO_TOKENS.textPrimary}
                  />
                </PlayerButton>
              </View>

              {/* Groupe Droite : Source 2 (si dispo), Favori, PiP, Plein Écran */}
              <View style={styles.dockControlsRight}>
                {candidateChannels.length > 1 && (
                  <PlayerButton
                    style={styles.backupStreamBtn}
                    onPress={handleSwitchBackupStream}
                    hitSlop={8}
                    accessibilityLabel="Changer de source vidéo"
                  >
                    <Ionicons name="swap-horizontal" size={13} color={NUVIO_TOKENS.info} />
                    {isWideControls && (
                      <Text style={styles.backupStreamBtnText}>
                        Source {candidateIndex + 1}/{candidateChannels.length}
                      </Text>
                    )}
                  </PlayerButton>
                )}

                {onToggleFavorite && (
                  <PlayerButton
                    style={[styles.circleCtrlBtn, isFavorite && styles.dockFavBtnActive]}
                    onPress={() => {
                      resetControlsTimeout();
                      onToggleFavorite();
                    }}
                    hitSlop={8}
                    accessibilityLabel="Ajouter aux favoris"
                  >
                    <Ionicons
                      name={isFavorite ? 'star' : 'star-outline'}
                      size={18}
                      color={isFavorite ? NUVIO_TOKENS.warning : NUVIO_TOKENS.textPrimary}
                    />
                  </PlayerButton>
                )}

                {isWideControls && (
                  <PlayerButton
                    style={styles.circleCtrlBtn}
                    onPress={handleTogglePiP}
                    hitSlop={8}
                    accessibilityLabel="Picture in Picture"
                  >
                    <Ionicons name="albums-outline" size={18} color={NUVIO_TOKENS.textPrimary} />
                  </PlayerButton>
                )}

                <PlayerButton
                  hasTVPreferredFocus={isPlayerFullscreen}
                  style={[
                    styles.fullscreenBtn,
                    isPlayerFullscreen && {
                      backgroundColor: '#303030',
                    },
                  ]}
                  focusedStyle={{
                    borderColor: theme.focusRing,
                    backgroundColor: theme.focusBackground,
                  }}
                  onPress={handleToggleFullscreen}
                  hitSlop={10}
                  accessibilityLabel={isPlayerFullscreen ? 'Quitter le plein écran' : 'Plein écran'}
                >
                  <Ionicons
                    name={isPlayerFullscreen ? 'contract-outline' : 'expand-outline'}
                    size={20}
                    color={NUVIO_TOKENS.textPrimary}
                  />
                </PlayerButton>
              </View>
            </View>
          </LinearGradient>
        </View>
      )}

      {/* ── PANNEAU PARAMÈTRES DU LECTEUR (Audio, Sous-titres, Qualité, Connexion) ── */}
      {showSettingsPanel && !hasError && !concurrencyError && (
        <View style={styles.netflixModalOverlay}>
          <View
            style={[
              styles.settingsCard,
              { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderDefault },
            ]}
          >
            <NuvioCardDepth radius={NUVIO_TOKENS.radius.dialog} />
            <View style={styles.settingsHeader}>
              <Text style={styles.settingsTitle}>Réglages de lecture</Text>
              <ModalActionBtn
                hasTVPreferredFocus={true}
                style={[styles.secondaryModalBtn, { backgroundColor: theme.surfaceCard }]}
                onPress={() => {
                  setShowSettingsPanel(false);
                  resetControlsTimeout();
                }}
              >
                <Ionicons name="close" size={16} color={NUVIO_TOKENS.textPrimary} />
                <Text style={styles.secondaryModalBtnText}>Fermer</Text>
              </ModalActionBtn>
            </View>

            <ScrollView style={styles.settingsScroll} showsVerticalScrollIndicator={false}>
              {/* 1. Qualité Vidéo */}
              <Text style={styles.settingsSectionLabel}>QUALITÉ VIDÉO</Text>
              <View style={styles.settingsChipRow}>
                {(
                  [
                    { key: 'max', label: 'Automatique' },
                    { key: 'hd', label: 'HD 720p' },
                    { key: 'eco', label: 'Fluide (Connexion faible)' },
                  ] as const
                ).map((q) => {
                  const active = qualityPreset === q.key;
                  return (
                    <ModalActionBtn
                      key={q.key}
                      style={[
                        styles.settingsOptionChip,
                        { backgroundColor: theme.surfaceCard, borderColor: active ? theme.accent : NUVIO_TOKENS.borderDefault },
                        active && { backgroundColor: theme.accentSoft },
                      ]}
                      onPress={() => {
                        setQualityPreset(q.key);
                        try { player.maxResolution = getResolutionCap(q.key); } catch {}
                      }}
                    >
                      <Text style={[styles.settingsOptionText, active && { color: theme.accent, fontWeight: '700' }]}>
                        {q.label}
                      </Text>
                    </ModalActionBtn>
                  );
                })}
              </View>

              {/* 2. Pistes Audio (si la source propose plusieurs langues) */}
              {audioTracks.length > 0 && (
                <>
                  <Text style={styles.settingsSectionLabel}>LANGUE AUDIO</Text>
                  <View style={styles.settingsChipRow}>
                    {audioTracks.map((tr, i) => {
                      const active = activeAudioTrack?.id
                        ? activeAudioTrack.id === tr.id
                        : i === 0;
                      const label = tr.label || tr.name || tr.language || `Audio ${i + 1}`;
                      return (
                        <ModalActionBtn
                          key={tr.id || `${tr.language}_${i}`}
                          style={[
                            styles.settingsOptionChip,
                            { backgroundColor: theme.surfaceCard, borderColor: active ? theme.accent : NUVIO_TOKENS.borderDefault },
                            active && { backgroundColor: theme.accentSoft },
                          ]}
                          onPress={() => {
                            userPickedAudioRef.current = true;
                            try {
                              player.audioTrack = tr;
                              setActiveAudioTrack(tr);
                            } catch {}
                          }}
                        >
                          <Text style={[styles.settingsOptionText, active && { color: theme.accent, fontWeight: '700' }]}>
                            {label}
                          </Text>
                        </ModalActionBtn>
                      );
                    })}
                  </View>
                </>
              )}

              {/* 3. Sous-titres (si disponibles) */}
              {subtitleTracks.length > 0 && (
                <>
                  <Text style={styles.settingsSectionLabel}>SOUS-TITRES</Text>
                  <View style={styles.settingsChipRow}>
                    <ModalActionBtn
                      style={[
                        styles.settingsOptionChip,
                        { backgroundColor: theme.surfaceCard, borderColor: !activeSubtitleTrack ? theme.accent : NUVIO_TOKENS.borderDefault },
                        !activeSubtitleTrack && { backgroundColor: theme.accentSoft },
                      ]}
                      onPress={() => {
                        try {
                          player.subtitleTrack = null;
                          setActiveSubtitleTrack(null);
                        } catch {}
                      }}
                    >
                      <Text style={[styles.settingsOptionText, !activeSubtitleTrack && { color: theme.accent, fontWeight: '700' }]}>
                        Désactivé
                      </Text>
                    </ModalActionBtn>
                    {subtitleTracks.map((st, i) => {
                      const active = activeSubtitleTrack?.id === st.id;
                      const label = st.label || st.name || st.language || `Sous-titre ${i + 1}`;
                      return (
                        <ModalActionBtn
                          key={st.id || `${st.language}_${i}`}
                          style={[
                            styles.settingsOptionChip,
                            { backgroundColor: theme.surfaceCard, borderColor: active ? theme.accent : NUVIO_TOKENS.borderDefault },
                            active && { backgroundColor: theme.accentSoft },
                          ]}
                          onPress={() => {
                            try {
                              player.subtitleTrack = st;
                              setActiveSubtitleTrack(st);
                            } catch {}
                          }}
                        >
                          <Text style={[styles.settingsOptionText, active && { color: theme.accent, fontWeight: '700' }]}>
                            {label}
                          </Text>
                        </ModalActionBtn>
                      );
                    })}
                  </View>
                </>
              )}

              {/* 4. Source de diffusion */}
              <Text style={styles.settingsSectionLabel}>CONNEXION AU SERVEUR</Text>
              <View style={styles.settingsChipRow}>
                <ModalActionBtn
                  style={[
                    styles.settingsOptionChip,
                    { backgroundColor: theme.surfaceCard, borderColor: !useProxy ? theme.accent : NUVIO_TOKENS.borderDefault },
                    !useProxy && { backgroundColor: theme.accentSoft },
                  ]}
                  onPress={() => {
                    setShowSettingsPanel(false);
                    handleRetryDirect();
                  }}
                >
                  <Text style={styles.settingsOptionText}>Source Directe</Text>
                </ModalActionBtn>
                <ModalActionBtn
                  style={[
                    styles.settingsOptionChip,
                    { backgroundColor: theme.surfaceCard, borderColor: useProxy ? theme.accent : NUVIO_TOKENS.borderDefault },
                    useProxy && { backgroundColor: theme.accentSoft },
                  ]}
                  onPress={() => {
                    setShowSettingsPanel(false);
                    handleRetryWithProxy();
                  }}
                >
                  <Text style={styles.settingsOptionText}>Mode Relais</Text>
                </ModalActionBtn>
                <ModalActionBtn
                  style={[styles.settingsOptionChip, { backgroundColor: theme.surfaceCard, borderColor: NUVIO_TOKENS.borderDefault }]}
                  onPress={() => handleReport('Signalement depuis réglages lecteur')}
                >
                  <Text style={styles.settingsOptionText}>
                    {isReported ? 'Signalé ✓' : 'Signaler un problème'}
                  </Text>
                </ModalActionBtn>
              </View>
            </ScrollView>
          </View>
        </View>
      )}

      {/* ── OVERLAY ERREUR SIGNAL ── */}
      {hasError && !concurrencyError && (
        <View style={styles.netflixModalOverlay}>
          <View
            style={[
              styles.netflixModalCard,
              { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderDefault },
            ]}
          >
            <NuvioCardDepth radius={NUVIO_TOKENS.radius.dialog} />
            <View style={styles.errorIconCircle}>
              <Ionicons name="alert" size={26} color={NUVIO_TOKENS.danger} />
            </View>
            <Text style={styles.netflixModalTitle}>Signal Temporairement Indisponible</Text>
            <Text style={styles.netflixModalDesc}>
              {statusMessage || 'Le serveur émetteur de cette chaîne ne répond pas actuellement.'}
            </Text>

            <View style={styles.netflixModalBtnRow}>
              <ModalActionBtn
                hasTVPreferredFocus={true}
                style={[styles.primaryModalBtn, { backgroundColor: theme.accent }]}
                onPress={handleSwitchBackupStream}
              >
                <Ionicons name="swap-horizontal" size={15} color={theme.onAccent} />
                <Text style={[styles.primaryModalBtnText, { color: theme.onAccent }]}>
                  {candidateChannels.length > 1
                    ? `Tester Secours (${candidateIndex + 1}/${candidateChannels.length})`
                    : 'Tester le Secours'}
                </Text>
              </ModalActionBtn>

              <ModalActionBtn
                style={[styles.secondaryModalBtn, { backgroundColor: theme.surfaceCard }]}
                onPress={handleRetryDirect}
              >
                <Ionicons name="refresh" size={15} color={NUVIO_TOKENS.textSecondary} />
                <Text style={styles.secondaryModalBtnText}>Réessayer</Text>
              </ModalActionBtn>

              <ModalActionBtn
                style={styles.ghostModalBtn}
                onPress={() => handleReport(statusMessage || 'Flux HS depuis écran erreur')}
              >
                <Text style={styles.ghostModalBtnText}>Signaler</Text>
              </ModalActionBtn>
            </View>
          </View>
        </View>
      )}

      {/* ── OVERLAY CONCURRENCE : 1 SEUL ÉCRAN SIMULTANÉ (SOLUTION 3) ── */}
      {concurrencyError && (
        <View style={styles.netflixModalOverlay}>
          <View
            style={[
              styles.netflixModalCard,
              { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderDefault },
            ]}
          >
            <NuvioCardDepth radius={NUVIO_TOKENS.radius.dialog} />
            <View style={styles.concurrencyIconCircle}>
              <Ionicons name="tv" size={26} color={NUVIO_TOKENS.warning} />
            </View>
            <Text style={styles.netflixModalTitle}>Quelqu'un d'autre regarde BOKK TV</Text>
            <Text style={styles.netflixModalDesc}>{concurrencyError}</Text>

            <View style={styles.netflixModalBtnRow}>
              <ModalActionBtn
                hasTVPreferredFocus={true}
                style={[styles.primaryModalBtn, { backgroundColor: theme.accent }]}
                onPress={handleReclaimSession}
              >
                <Ionicons name="play" size={15} color={theme.onAccent} />
                <Text style={[styles.primaryModalBtnText, { color: theme.onAccent }]}>
                  Regarder ici (Prendre la main)
                </Text>
              </ModalActionBtn>

              <ModalActionBtn
                style={[styles.secondaryModalBtn, { backgroundColor: theme.surfaceCard }]}
                onPress={onClose}
              >
                <Text style={styles.secondaryModalBtnText}>Fermer</Text>
              </ModalActionBtn>
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

const { width: windowWidth } = Dimensions.get('window');
const playerHeight = Math.min(windowWidth * (9 / 16), 300);

const styles = StyleSheet.create({
  container: {
    width: '100%',
    height: playerHeight,
    backgroundColor: '#000000',
    position: 'relative',
    overflow: 'hidden',
    borderBottomWidth: 1,
    borderBottomColor: NUVIO_TOKENS.borderSubtle,
  },
  containerFullscreen: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
    zIndex: 99999,
    backgroundColor: '#000000',
    borderBottomWidth: 0,
  },
  video: {
    width: '100%',
    height: '100%',
    backgroundColor: '#000000',
  },
  bufferingOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: NUVIO_TOKENS.scrimLight,
  },
  spinnerWrap: {
    alignItems: 'center',
    gap: 8,
  },
  spinnerText: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
  },

  // ── Barre Supérieure ──
  topGradient: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingTop: 10,
    paddingBottom: 22,
    paddingHorizontal: 14,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  topLeftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  topMiniLogo: {
    width: 30,
    height: 30,
    borderRadius: 7,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  topTitleCol: {
    flex: 1,
    minWidth: 0,
  },
  topChannelTitle: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  topMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 1,
  },
  topMetaSub: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 10,
    fontWeight: '600',
  },
  backCircleBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: NUVIO_TOKENS.playerControlsBackground,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  streamModePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: NUVIO_TOKENS.playerControlsBackground,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
  },
  streamModeText: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 11,
    fontWeight: '600',
  },
  reportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: NUVIO_TOKENS.playerControlsBackground,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
  },
  reportBtnDone: {
    backgroundColor: 'rgba(52, 168, 83, 0.22)',
  },
  reportText: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  reportTextDone: {
    color: NUVIO_TOKENS.success,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: NUVIO_TOKENS.playerControlsBackground,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // ── Dock Inférieur Intégré Nuvio ──
  bottomDock: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingTop: 20,
    paddingBottom: 12,
    paddingHorizontal: 14,
    gap: 10,
  },
  dockTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  dockMetaLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  dockLogo: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  dockLogoFallback: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dockMetaTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  dockChannelName: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  dockBadgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  badgeCategory: {
    borderWidth: 0.75,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: NUVIO_TOKENS.radius.pill,
  },
  badgeCategoryText: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 9,
    fontWeight: '600',
    letterSpacing: 0.4,
  },
  badgeQuality: {
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: NUVIO_TOKENS.radius.pill,
  },
  badgeQualityText: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 9,
    fontWeight: '600',
  },
  badgeLive: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(102, 187, 106, 0.18)',
    borderWidth: 0.75,
    borderColor: 'rgba(102, 187, 106, 0.4)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: NUVIO_TOKENS.radius.pill,
  },
  liveGreenDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: NUVIO_TOKENS.success,
  },
  badgeLiveText: {
    color: NUVIO_TOKENS.success,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  backupStreamBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(66, 165, 245, 0.16)',
    borderWidth: 0.75,
    borderColor: NUVIO_TOKENS.info,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: NUVIO_TOKENS.radius.pill,
  },
  backupStreamBtnText: {
    color: NUVIO_TOKENS.info,
    fontSize: 9.5,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  dockFavBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: NUVIO_TOKENS.playerControlsBackground,
    borderWidth: 0.75,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dockFavBtnActive: {
    backgroundColor: 'rgba(255, 200, 87, 0.18)',
    borderColor: NUVIO_TOKENS.warning,
  },

  // ── Ligne 2 : Contrôles de Lecture & Plein Écran ──
  dockControlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  dockControlsLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  mainPlayPauseBtn: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 0,
  },
  circleCtrlBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: NUVIO_TOKENS.playerControlsBackground,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctrlPressed: {
    transform: [{ scale: 0.94 }],
    backgroundColor: NUVIO_TOKENS.pressed,
  },
  ctrlFocused: {
    backgroundColor: '#383838',
    transform: [{ scale: 1.06 }],
  },
  dockLiveCenterWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 8,
  },
  dockLiveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(227, 106, 138, 0.18)',
    borderWidth: 0.75,
    borderColor: NUVIO_TOKENS.danger,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: NUVIO_TOKENS.radius.pill,
  },
  dockLiveDot: {
    width: 5.5,
    height: 5.5,
    borderRadius: 2.75,
    backgroundColor: NUVIO_TOKENS.danger,
  },
  dockLiveText: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  dockChannelNameText: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 12.5,
    fontWeight: '600',
    maxWidth: 220,
  },
  dockControlsRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  fullscreenBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: NUVIO_TOKENS.playerControlsBackground,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reducedTvContainer: {
    backgroundColor: '#161616',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 16,
    paddingVertical: 6,
    justifyContent: 'center',
  },
  reducedTvRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  reducedTvPreviewWrap: {
    width: 164,
    height: 92,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#000000',
  },
  reducedTvInfoCol: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  reducedTvBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  reducedTvMetaText: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  reducedTvTitle: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  reducedTvStatus: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 11.5,
  },
  reducedTvActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  reducedActionBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#2A2A2A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reducedPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 10,
  },
  reducedPrimaryBtnText: {
    color: '#0F0F0F',
    fontSize: 13,
    fontWeight: '700',
  },

  // ── Modales d'erreur & Concurrence Nuvio (dialog 28dp) ──
  netflixModalOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: NUVIO_TOKENS.scrimStrong,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    zIndex: 99,
  },
  netflixModalCard: {
    width: '100%',
    maxWidth: 400,
    borderRadius: NUVIO_TOKENS.radius.dialog,
    borderWidth: 1,
    padding: 20,
    alignItems: 'center',
    overflow: 'hidden',
    elevation: 0,
  },
  errorIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(227, 106, 138, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  concurrencyIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255, 200, 87, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  netflixModalTitle: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 15.5,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 6,
  },
  netflixModalDesc: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 12.5,
    textAlign: 'center',
    lineHeight: 17,
    marginBottom: 16,
  },
  netflixModalBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  primaryModalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: NUVIO_TOKENS.radius.button,
  },
  primaryModalBtnText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  secondaryModalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: NUVIO_TOKENS.borderDefault,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: NUVIO_TOKENS.radius.button,
  },
  secondaryModalBtnText: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  ghostModalBtn: {
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  ghostModalBtnText: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 12,
  },
  modalBtnFocused: {
    borderWidth: 2,
    transform: [{ scale: 1.04 }],
  },
  vodTimelineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 4,
  },
  vodTimeText: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 11,
    fontWeight: '600',
    minWidth: 44,
    textAlign: 'center',
  },
  vodTrackBg: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: NUVIO_TOKENS.playerTimelineTrack,
    overflow: 'hidden',
  },
  vodTrackFill: {
    height: '100%',
    borderRadius: 2,
  },
  settingsCard: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '86%',
    borderRadius: NUVIO_TOKENS.radius.dialog,
    borderWidth: 1,
    padding: 20,
    overflow: 'hidden',
  },
  settingsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  settingsTitle: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 18,
    fontWeight: '700',
  },
  settingsScroll: {
    maxHeight: 380,
  },
  settingsSectionLabel: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.9,
    marginTop: 12,
    marginBottom: 8,
  },
  settingsChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  settingsOptionChip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: NUVIO_TOKENS.radius.button,
    borderWidth: 1,
  },
  settingsOptionText: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
});
