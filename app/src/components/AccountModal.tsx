import React, { useState, useEffect, useCallback } from 'react';
import {
  Modal,
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Linking,
  Alert,
  Clipboard,
  ScrollView,
  Image,
  Platform,
  useWindowDimensions,
  Pressable,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Subscriber, FirebaseService, validatePhone } from '../services/firebase';
import {
  AuthService,
  AuthSessionState,
  AuthConfigResponse,
  PairingCodeResponse,
  RenewalRequestResponse,
} from '../services/auth';
import { StorageService } from '../services/storage';
import {
  NUVIO_TOKENS,
  NUVIO_THEME_LIST,
  hexToRgba,
  useNuvioTheme,
} from '../constants/nuvioTheme';
import { NuvioCardDepth } from './NuvioEffects';

interface AccountModalProps {
  visible: boolean;
  embedded?: boolean;
  subscriber: Subscriber | null;
  authSession?: AuthSessionState | null;
  onClose: () => void;
  onSubscriberUpdated: (sub: Subscriber | null) => void;
  onAuthSessionUpdated?: (session: AuthSessionState | null) => void;
  onRegisterBackHandler?: (fn: (() => boolean) | null) => void;
}

export function AccountModal({
  visible,
  embedded = false,
  subscriber,
  authSession = null,
  onClose,
  onSubscriberUpdated,
  onAuthSessionUpdated,
  onRegisterBackHandler,
}: AccountModalProps) {
  const [phone, setPhone] = useState('');
  const [prenom, setPrenom] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showLegacyPhoneAuth, setShowLegacyPhoneAuth] = useState(false);
  const [tvQrPlan, setTvQrPlan] = useState<null | { url: string; label: string }>(null);
  const [focusedPlan, setFocusedPlan] = useState<string | null>(null);
  const [focusedActionBtn, setFocusedActionBtn] = useState<string | null>(null);
  const { theme, themeKey, amoledMode, setThemeKey, setAmoledMode } = useNuvioTheme();

  // État Connexion QR Code + Google
  const [authConfig, setAuthConfig] = useState<AuthConfigResponse | null>(null);
  const [pairingData, setPairingData] = useState<PairingCodeResponse | null>(null);
  const [pairingError, setPairingError] = useState<string | null>(null);
  const [isPairingLoading, setIsPairingLoading] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(300);

  // État Renouvellement Wave semi-automatique Option C (QR Code / Déclaration in-app)
  const [activeRenewal, setActiveRenewal] = useState<RenewalRequestResponse | null>(null);
  const [isRenewLoading, setIsRenewLoading] = useState(false);
  const [waveClaimDraft, setWaveClaimDraft] = useState<null | {
    planKey: '1m' | '3m' | '12m';
    amount: number;
    days: number;
    url: string;
    label: string;
    submitted: boolean;
  }>(null);
  const [claimPayerPhone, setClaimPayerPhone] = useState('');
  const [claimTxRef, setClaimTxRef] = useState('');
  const [isClaimSubmitting, setIsClaimSubmitting] = useState(false);

  // Détection Smart TV & TV Box (Android TV ou grand écran paysage)
  const { width, height } = useWindowDimensions();
  const isTvDevice = Platform.isTV || (width >= 850 && width > height);

  useEffect(() => {
    if (!onRegisterBackHandler) return;
    const handleSubBack = () => {
      if (waveClaimDraft) {
        setWaveClaimDraft(null);
        return true;
      }
      if (tvQrPlan) {
        setTvQrPlan(null);
        return true;
      }
      if (showLegacyPhoneAuth) {
        setShowLegacyPhoneAuth(false);
        return true;
      }
      return false;
    };
    onRegisterBackHandler(handleSubBack);
    return () => onRegisterBackHandler(null);
  }, [onRegisterBackHandler, waveClaimDraft, tvQrPlan, showLegacyPhoneAuth]);

  const deviceName = StorageService.getDeviceName();

  const loadQrPairing = useCallback(async () => {
    setIsPairingLoading(true);
    setPairingError(null);
    const cfg = await AuthService.getConfig();
    setAuthConfig(cfg);

    if (cfg && !cfg.configured) {
      setIsPairingLoading(false);
      setPairingData(null);
      setPairingError(
        'En attente de configuration Firebase (Service Account + Google Sign-In) sur le serveur Vercel.'
      );
      return;
    }

    const res = await AuthService.requestPairingCode(isTvDevice);
    setIsPairingLoading(false);
    if (res.error || !res.data) {
      setPairingError(res.error || 'Impossible de générer le code QR.');
      return;
    }
    setPairingData(res.data);
    setRemainingSeconds(res.data.expiresInSeconds || 300);
  }, [isTvDevice]);

  // Générer automatiquement le QR Code quand on ouvre la modale sans compte Google actif
  useEffect(() => {
    if (!visible) return;
    if (authSession) {
      AuthService.refreshProfile().then((updated) => {
        if (updated && onAuthSessionUpdated) onAuthSessionUpdated(updated);
      });
      return;
    }
    if (!subscriber) {
      loadQrPairing();
    }
  }, [visible, authSession, subscriber, loadQrPairing, onAuthSessionUpdated]);

  // Compte à rebours 5 minutes + Polling automatique toutes les 3 secondes
  useEffect(() => {
    if (!visible || !pairingData || authSession) return;

    const countdownTimer = setInterval(() => {
      setRemainingSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);

    const pollTimer = setInterval(async () => {
      const res = await AuthService.pollPairingCode(pairingData.code, pairingData.pollSecret);
      if (res.status === 'completed' && res.session) {
        clearInterval(pollTimer);
        clearInterval(countdownTimer);
        setPairingData(null);
        if (onAuthSessionUpdated) onAuthSessionUpdated(res.session);
        Alert.alert(
          'Connexion BOKK TV réussie !',
          `Bienvenue ${res.session.user.fullName} !\nStatut : ${
            res.session.subscription.isPremium ? 'Compte Premium' : 'Compte Gratuit (Free)'
          }`
        );
        onClose();
      } else if (res.status === 'expired' || res.status === 'locked') {
        clearInterval(pollTimer);
        setPairingError(res.message || 'Code expiré. Générez un nouveau code.');
        setRemainingSeconds(0);
      }
    }, 3000);

    return () => {
      clearInterval(countdownTimer);
      clearInterval(pollTimer);
    };
  }, [visible, pairingData, authSession, onAuthSessionUpdated, onClose]);

  const handleRevokeDevice = async (deviceId: string, name: string) => {
    Alert.alert(
      'Déconnecter cet appareil ?',
      `L'écran « ${name} » sera déconnecté immédiatement à distance.`,
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Déconnecter',
          style: 'destructive',
          onPress: async () => {
            const res = await AuthService.revokeDevice(deviceId);
            if (!res.success) {
              Alert.alert('Erreur', res.error || 'Impossible de déconnecter cet appareil.');
              return;
            }
            if (authSession?.currentDevice?.id === deviceId) {
              if (onAuthSessionUpdated) onAuthSessionUpdated(null);
              onClose();
            } else if (authSession && onAuthSessionUpdated) {
              onAuthSessionUpdated({
                ...authSession,
                devices: res.devices || [],
              });
            }
          },
        },
      ]
    );
  };

  const handleAuth = async () => {
    const val = validatePhone(phone);
    if (!val.valid) {
      Alert.alert('Numéro Invalide', val.error || 'Veuillez saisir votre numéro de téléphone (ex: 77 123 45 67).');
      return;
    }

    setIsLoading(true);
    const res = await FirebaseService.loginOrRegisterWithPhone(phone, prenom);
    setIsLoading(false);

    if (res.subscriber) {
      onSubscriberUpdated(res.subscriber);
      if (res.isExisting) {
        Alert.alert(
          'Bon retour sur BOKK TV !',
          `Bienvenue ${res.subscriber.prenom} !\nVotre compte (${res.subscriber.id}) est activé.\n(1 seul écran simultané)`
        );
      } else {
        Alert.alert(
          'Accès BOKK TV Validé !',
          `Bienvenue ${res.subscriber.prenom} !\nVotre ID est : ${res.subscriber.id}\n(30 jours offerts • 1 seul écran simultané)`
        );
      }
      onClose();
    } else {
      Alert.alert('Erreur', res.error || 'Impossible de valider votre numéro. Vérifiez votre connexion internet.');
    }
  };

  // Polling du statut de renouvellement Wave (attente -> à vérifier -> approuvé)
  useEffect(() => {
    if (!visible || !activeRenewal) return;
    if (
      activeRenewal.status === 'approved' ||
      activeRenewal.status === 'rejected' ||
      activeRenewal.status === 'expired'
    ) {
      return;
    }

    const timer = setInterval(async () => {
      const updated = await AuthService.getRenewalStatus(activeRenewal.token);
      if (!updated) return;
      setActiveRenewal(updated);

      if (updated.status === 'approved') {
        clearInterval(timer);
        setTvQrPlan(null);
        const freshSession = await AuthService.refreshProfile();
        if (freshSession && onAuthSessionUpdated) {
          onAuthSessionUpdated(freshSession);
        }
        Alert.alert(
          'Abonnement renouvelé !',
          `Votre paiement Wave a été approuvé ! Votre accès Premium est prolongé (+${updated.durationDays} jours).`
        );
      }
    }, 4000);

    return () => clearInterval(timer);
  }, [visible, activeRenewal, onAuthSessionUpdated]);

  const handleStartRenewalQr = async (days: 30 | 90 | 365 = 30) => {
    if (!authSession) {
      Alert.alert('Connexion requise', 'Connectez-vous d’abord avec Google pour renouveler votre abonnement.');
      return;
    }
    setIsRenewLoading(true);
    const res = await AuthService.createRenewalRequest(days);
    setIsRenewLoading(false);

    if (res.error || !res.data) {
      Alert.alert('Erreur', res.error || 'Impossible de préparer le renouvellement Wave.');
      return;
    }

    const r = res.data;
    setActiveRenewal(r);
    const targetUrl = r.renewUrl || `https://bokktv.vercel.app/renew?token=${encodeURIComponent(r.token)}`;
    const label = `Demande ${r.requestId} • ${r.durationDays} jours – ${Number(r.expectedAmountFcfa).toLocaleString('fr-FR')} F`;

    if (isTvDevice) {
      setTvQrPlan({ url: targetUrl, label });
    } else {
      Linking.openURL(targetUrl).catch(() => {
        setTvQrPlan({ url: targetUrl, label });
      });
    }
  };

  const handleSelectWavePlan = (planKey: '1m' | '3m' | '12m', amount: number, days: number) => {
    // Flux sécurisé QR Code /renew si compte Google Firebase actif
    if (authSession) {
      const d: 30 | 90 | 365 = days === 365 ? 365 : days === 90 ? 90 : 30;
      handleStartRenewalQr(d);
      return;
    }

    const subId =
      subscriber?.id ||
      (subscriber?.phone ? `BK-${subscriber.phone}` : (phone ? `BK-${phone.replace(/\D/g, '')}` : ''));

    if (!subId) {
      Alert.alert('Compte requis', 'Veuillez vous connecter avec votre compte BOKK TV avant de déclarer un paiement.');
      return;
    }

    const waveUrl = `https://pay.wave.com/m/M_sn_cop5B9UJYF8P/c/sn/?amount=${amount}`;
    const planLabel = `${days === 365 ? '12 mois' : days === 90 ? '3 mois' : '1 mois'} – ${amount.toLocaleString('fr-FR')} F`;

    setClaimPayerPhone(subscriber?.phone || phone || '');
    setClaimTxRef('');
    setWaveClaimDraft({
      planKey,
      amount,
      days,
      url: waveUrl,
      label: planLabel,
      submitted: false,
    });
  };

  const handleSubmitWaveOptionC = async () => {
    if (!waveClaimDraft || waveClaimDraft.submitted || isClaimSubmitting) return;
    const subId = subscriber?.id || (subscriber?.phone ? `BK-${subscriber.phone}` : '');
    const payer = claimPayerPhone.trim();
    if (!subId || payer.replace(/\D/g, '').length < 7) {
      Alert.alert('Numéro Wave requis', 'Indiquez le numéro Wave qui a effectué le paiement.');
      return;
    }

    setIsClaimSubmitting(true);
    const res = await FirebaseService.submitPaymentClaim({
      subscriberId: subId,
      subscriberName: subscriber?.prenom || prenom || 'Abonné',
      payerPhone: payer,
      plan: waveClaimDraft.planKey,
      amount: waveClaimDraft.amount,
      days: waveClaimDraft.days,
      txId: claimTxRef.trim(),
      autoCreated: false,
    });
    setIsClaimSubmitting(false);

    if (res.success) {
      setWaveClaimDraft((prev) => (prev ? { ...prev, submitted: true } : null));
      Alert.alert(
        'Paiement déclaré !',
        'Votre demande est enregistrée en attente de vérification par l’administrateur. Votre abonnement sera prolongé dès confirmation sur Wave.'
      );
    } else {
      Alert.alert('Erreur', res.error || 'Impossible d’enregistrer votre déclaration.');
    }
  };

  const handleLogout = async () => {
    await AuthService.logout();
    if (onAuthSessionUpdated) onAuthSessionUpdated(null);
    await StorageService.removeSubscriber();
    onSubscriberUpdated(null);
    onClose();
  };

  const WAVE_PAY_URL = 'https://pay.wave.com/m/M_sn_cop5B9UJYF8P/c/sn/?amount=3000';
  const WHATSAPP_PHONE = '221783055520';

  const handleCopyId = () => {
    if (subscriber?.phone || subscriber?.id) {
      Clipboard.setString(subscriber.phone || subscriber.id);
      Alert.alert('Copié !', 'Votre numéro BOKK TV a été copié dans le presse-papiers.');
    }
  };

  const handleWavePay = () => {
    Linking.openURL(WAVE_PAY_URL).catch(() => {
      Alert.alert('Erreur', 'Impossible d\'ouvrir le lien de paiement Wave.');
    });
  };

  const handleWhatsApp = () => {
    const text = encodeURIComponent(
      `Bonjour BOKK TV, mon compte est lié au numéro ${subscriber?.phone || subscriber?.id || phone || ''} (${subscriber?.prenom || prenom || ''}). Je vous contacte au sujet de mon abonnement.`
    );
    Linking.openURL(`https://wa.me/${WHATSAPP_PHONE}?text=${text}`).catch(() => {
      Alert.alert('Erreur', 'Impossible d\'ouvrir WhatsApp.');
    });
  };

  let daysRemaining = 30;
  let formattedExpDate = '';
  let isExpired = false;
  if (subscriber?.expiresAt) {
    const exp = new Date(subscriber.expiresAt);
    const expTime = exp.getTime();
    daysRemaining = Math.ceil((expTime - Date.now()) / (1000 * 60 * 60 * 24));
    isExpired = daysRemaining <= 0;

    const d = String(exp.getDate()).padStart(2, '0');
    const m = String(exp.getMonth() + 1).padStart(2, '0');
    const y = exp.getFullYear();
    formattedExpDate = `${d}/${m}/${y}`;
  }

  const initial = (subscriber?.prenom || subscriber?.phone || subscriber?.id || 'B').trim().charAt(0).toUpperCase();

  const countdownText = isExpired
    ? `⚠️ Expiré depuis ${Math.abs(daysRemaining)} jour${Math.abs(daysRemaining) > 1 ? 's' : ''}`
    : `Expire le ${formattedExpDate || '30j'} (dans ${daysRemaining} jour${daysRemaining > 1 ? 's' : ''})`;

  const renderNuvioAppearance = () => (
    <View
      style={[
        styles.appearanceBox,
        {
          backgroundColor: theme.surfaceCard,
          borderColor: NUVIO_TOKENS.borderDefault,
        },
      ]}
    >
      <NuvioCardDepth radius={NUVIO_TOKENS.radius.card} />
      <View style={styles.appearanceHeader}>
        <View style={styles.appearanceTitleWrap}>
          <Ionicons name="color-palette-outline" size={16} color={theme.accent} />
          <Text style={styles.appearanceTitle}>THÈME NUVIO (12 STYLES)</Text>
        </View>
        <Pressable
          focusable={true}
          accessible={true}
          onFocus={() => setFocusedActionBtn('amoled')}
          onBlur={() => setFocusedActionBtn((p) => (p === 'amoled' ? null : p))}
          onPress={() => setAmoledMode(!amoledMode)}
          style={({ pressed }) => [
            styles.amoledPill,
            {
              backgroundColor: amoledMode ? theme.accent : theme.surface,
              borderColor:
                focusedActionBtn === 'amoled'
                  ? theme.focusRing
                  : amoledMode
                  ? theme.accent
                  : NUVIO_TOKENS.borderStrong,
            },
            pressed && { opacity: 0.85 },
          ]}
        >
          <Ionicons
            name={amoledMode ? 'moon' : 'moon-outline'}
            size={12}
            color={amoledMode ? theme.onAccent : NUVIO_TOKENS.textSecondary}
          />
          <Text
            style={[
              styles.amoledPillText,
              { color: amoledMode ? theme.onAccent : NUVIO_TOKENS.textSecondary },
            ]}
          >
            AMOLED #000
          </Text>
        </Pressable>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.themeSwatchesRow}
      >
        {NUVIO_THEME_LIST.map((preset) => {
          const isSelected = themeKey === preset.key;
          const isFocused = focusedActionBtn === `theme_${preset.key}`;
          return (
            <Pressable
              key={preset.key}
              focusable={true}
              accessible={true}
              onFocus={() => setFocusedActionBtn(`theme_${preset.key}`)}
              onBlur={() => setFocusedActionBtn((p) => (p === `theme_${preset.key}` ? null : p))}
              onPress={() => setThemeKey(preset.key)}
              style={({ pressed }) => [
                styles.themeChip,
                {
                  backgroundColor: isFocused
                    ? theme.focusBackground
                    : isSelected
                    ? hexToRgba(preset.accent, 0.16)
                    : theme.surface,
                  borderColor: isFocused
                    ? theme.focusRing
                    : isSelected
                    ? preset.accent
                    : NUVIO_TOKENS.borderDefault,
                  borderWidth: isFocused ? 2 : 0.75,
                },
                pressed && { opacity: 0.85 },
              ]}
            >
              <View style={[styles.themeDot, { backgroundColor: preset.accent }]} />
              <Text
                style={[
                  styles.themeChipText,
                  { color: isSelected ? NUVIO_TOKENS.textPrimary : NUVIO_TOKENS.textSecondary },
                ]}
              >
                {preset.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );

  const innerContent = (
    <View
      style={[
        embedded ? styles.pageShell : styles.modalBox,
        !embedded && {
          backgroundColor: theme.surface,
          borderColor: NUVIO_TOKENS.borderDefault,
        },
      ]}
    >
      {embedded ? (
        /* En-tête de Page Nuvio clair sans pop-up */
        <View style={styles.pageHeader}>
          <View>
            <Text style={styles.pageEyebrow}>ESPACE PERSONNEL & RÉGLAGES</Text>
            <Text style={styles.pageTitle}>Mon Compte & ID</Text>
          </View>
          {tvQrPlan && (
            <Pressable
              focusable={true}
              onPress={() => setTvQrPlan(null)}
              style={({ pressed }) => [
                styles.amoledPill,
                { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderDefault },
                pressed && { opacity: 0.8 },
              ]}
            >
              <Ionicons name="arrow-back" size={14} color={NUVIO_TOKENS.textPrimary} />
              <Text style={[styles.amoledPillText, { color: NUVIO_TOKENS.textPrimary }]}>Retour</Text>
            </Pressable>
          )}
        </View>
      ) : (
        /* Header Modale */
        <View style={[styles.header, { borderBottomColor: NUVIO_TOKENS.borderSubtle }]}>
          <View style={styles.headerTitleWrap}>
            <View style={[styles.headerBadgeIcon, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
              <Ionicons name="tv-outline" size={17} color={theme.accent} />
            </View>
            <Text style={styles.headerTitle}>Mon Compte & Abonnement</Text>
          </View>
          <Pressable
            focusable={true}
            accessible={true}
            onFocus={() => setFocusedActionBtn('close')}
            onBlur={() => setFocusedActionBtn((p) => (p === 'close' ? null : p))}
            onPress={onClose}
            style={({ pressed }) => [
              styles.closeBtn,
              { backgroundColor: theme.surfaceCard, borderColor: NUVIO_TOKENS.borderDefault },
              focusedActionBtn === 'close' && {
                borderColor: theme.focusRing,
                backgroundColor: theme.focusBackground,
              },
              pressed && { opacity: 0.7 },
            ]}
            hitSlop={10}
          >
            <Ionicons
              name="close"
              size={18}
              color={focusedActionBtn === 'close' ? NUVIO_TOKENS.textPrimary : NUVIO_TOKENS.textSecondary}
            />
          </Pressable>
        </View>
      )}

      {waveClaimDraft ? (
        /* Vue Option C Wave in-app : QR Code immédiat sur TV + Numéro payeur (modifiable) */
        <ScrollView
          style={embedded ? styles.pageScroll : styles.modalScroll}
          contentContainerStyle={[styles.pageBodyContent, { paddingBottom: isTvDevice ? 40 : 110 }]}
          showsVerticalScrollIndicator={false}
        >
          <View
            style={[
              styles.tvQrModalCard,
              {
                backgroundColor: theme.surfaceCard,
                borderColor: NUVIO_TOKENS.borderDefault,
                alignSelf: 'center',
                maxWidth: 480,
                width: '100%',
              },
            ]}
          >
            <NuvioCardDepth radius={NUVIO_TOKENS.radius.dialog} />
            <View style={styles.tvQrHeaderRow}>
              <Ionicons name="wallet-outline" size={22} color={NUVIO_TOKENS.info} />
              <Text style={styles.tvQrTitle}>Renouvellement Wave</Text>
            </View>
            <Text style={styles.tvQrPlan}>{waveClaimDraft.label}</Text>

            {isTvDevice && (
              <View style={styles.tvQrImageWrap}>
                <Image
                  source={{
                    uri: `https://api.qrserver.com/v1/create-qr-code/?size=210x210&data=${encodeURIComponent(waveClaimDraft.url)}&bgcolor=ffffff&color=000000&margin=8`,
                  }}
                  style={[styles.tvQrImage, { width: 190, height: 190 }]}
                />
              </View>
            )}

            {waveClaimDraft.submitted ? (
              <View style={[styles.ruleNotice, { marginTop: 14, width: '100%', backgroundColor: 'rgba(255,200,87,0.12)', borderColor: NUVIO_TOKENS.warning }]}>
                <Ionicons name="hourglass-outline" size={18} color={NUVIO_TOKENS.warning} />
                <Text style={[styles.ruleNoticeText, { color: NUVIO_TOKENS.textPrimary }]}>
                  Paiement en attente de vérification par l’administrateur ({claimPayerPhone}).
                </Text>
              </View>
            ) : (
              <View style={{ width: '100%', gap: 10, marginTop: 12 }}>
                <Pressable
                  focusable={true}
                  onPress={() => Linking.openURL(waveClaimDraft.url).catch(() => {})}
                  style={[styles.planCard, { backgroundColor: NUVIO_TOKENS.info, borderColor: NUVIO_TOKENS.info, justifyContent: 'center', gap: 8 }]}
                >
                  <Ionicons name="open-outline" size={16} color="#111" />
                  <Text style={{ color: '#111', fontWeight: '700', fontSize: 13.5 }}>
                    {isTvDevice ? 'Scannez le QR ci-dessus sur Wave' : '1. Ouvrir Wave pour payer'}
                  </Text>
                </Pressable>

                <Text style={styles.idLabel}>2. NUMÉRO WAVE AYANT PAYÉ (SI DIFFÉRENT DU COMPTE)</Text>
                <TextInput
                  value={claimPayerPhone}
                  onChangeText={setClaimPayerPhone}
                  placeholder="Ex: 77 123 45 67"
                  placeholderTextColor={NUVIO_TOKENS.textMuted}
                  keyboardType="phone-pad"
                  style={{
                    backgroundColor: theme.surface,
                    borderWidth: 1,
                    borderColor: NUVIO_TOKENS.borderDefault,
                    borderRadius: 12,
                    color: NUVIO_TOKENS.textPrimary,
                    paddingHorizontal: 14,
                    paddingVertical: 11,
                    fontSize: 15,
                  }}
                />
                <TextInput
                  value={claimTxRef}
                  onChangeText={setClaimTxRef}
                  placeholder="Référence transaction Wave (facultatif)"
                  placeholderTextColor={NUVIO_TOKENS.textMuted}
                  style={{
                    backgroundColor: theme.surface,
                    borderWidth: 1,
                    borderColor: NUVIO_TOKENS.borderDefault,
                    borderRadius: 12,
                    color: NUVIO_TOKENS.textPrimary,
                    paddingHorizontal: 14,
                    paddingVertical: 10,
                    fontSize: 14,
                  }}
                />
                <Pressable
                  focusable={true}
                  disabled={isClaimSubmitting}
                  onPress={handleSubmitWaveOptionC}
                  style={[styles.planCard, { backgroundColor: theme.accent, borderColor: theme.accent, justifyContent: 'center' }]}
                >
                  {isClaimSubmitting ? (
                    <ActivityIndicator size="small" color={theme.onAccent} />
                  ) : (
                    <Text style={{ color: theme.onAccent, fontWeight: '700', fontSize: 14.5 }}>
                      3. J’ai payé — Déclarer mon paiement
                    </Text>
                  )}
                </Pressable>
              </View>
            )}

            <Pressable
              focusable={true}
              onPress={() => setWaveClaimDraft(null)}
              style={[styles.tvQrCloseBtn, { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderDefault, marginTop: 14 }]}
            >
              <Text style={styles.tvQrCloseBtnText}>← Retour aux abonnements</Text>
            </Pressable>
          </View>
        </ScrollView>
      ) : tvQrPlan && embedded ? (
        /* Vue dédiée QR Code de paiement sans aucune superposition */
        <ScrollView
          style={styles.pageScroll}
          contentContainerStyle={[styles.pageBodyContent, { paddingBottom: isTvDevice ? 40 : 110 }]}
          showsVerticalScrollIndicator={false}
        >
          <View
            style={[
              styles.tvQrModalCard,
              {
                backgroundColor: theme.surfaceCard,
                borderColor: NUVIO_TOKENS.borderDefault,
                alignSelf: 'center',
                maxWidth: 480,
              },
            ]}
          >
            <NuvioCardDepth radius={NUVIO_TOKENS.radius.dialog} />
            <View style={styles.tvQrHeaderRow}>
              <Ionicons name="qr-code" size={24} color={NUVIO_TOKENS.info} />
              <Text style={styles.tvQrTitle}>Paiement Wave Sécurisé</Text>
            </View>
            <Text style={styles.tvQrPlan}>{tvQrPlan.label}</Text>
            <View style={styles.tvQrImageWrap}>
              <Image
                source={{
                  uri: `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(tvQrPlan.url)}&bgcolor=ffffff&color=000000&margin=8`,
                }}
                style={styles.tvQrImage}
              />
            </View>
            <Text style={styles.tvQrInstruction}>
              {activeRenewal
                ? "Scannez ce QR Code avec votre téléphone, entrez votre nom + numéro Wave et réglez sur Wave. L'écran s'actualisera automatiquement après validation."
                : "Pointez l'appareil photo ou l'application Wave de votre smartphone vers ce QR code pour valider votre Pass."}
            </Text>
            {activeRenewal && (
              <Text
                style={[
                  styles.countdownText,
                  {
                    marginTop: 8,
                    color:
                      activeRenewal.status === 'pending_verification'
                        ? NUVIO_TOKENS.warning
                        : NUVIO_TOKENS.info,
                  },
                ]}
              >
                Statut :{' '}
                {activeRenewal.status === 'pending_verification'
                  ? 'Paiement à vérifier par l’admin...'
                  : 'En attente de scan & paiement Wave'}
              </Text>
            )}
            <Pressable
              focusable={true}
              hasTVPreferredFocus={true}
              onFocus={() => setFocusedActionBtn('qrClose')}
              onBlur={() => setFocusedActionBtn((p) => (p === 'qrClose' ? null : p))}
              style={({ pressed }) => [
                styles.tvQrCloseBtn,
                { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderDefault },
                focusedActionBtn === 'qrClose' && {
                  borderColor: theme.focusRing,
                  backgroundColor: theme.focusBackground,
                },
                pressed && { opacity: 0.8 },
              ]}
              onPress={() => setTvQrPlan(null)}
            >
              <Text style={styles.tvQrCloseBtnText}>← Retour au compte</Text>
            </Pressable>
          </View>
        </ScrollView>
      ) : authSession || subscriber ? (
        /* Profil Connecté */
        <ScrollView
          style={embedded ? styles.pageScroll : styles.modalScroll}
          contentContainerStyle={
            embedded ? [styles.pageBodyContent, { paddingBottom: isTvDevice ? 40 : 110 }] : undefined
          }
          showsVerticalScrollIndicator={false}
        >
          <View style={embedded ? styles.pageInnerCenter : styles.body}>
                {authSession ? (
                  <>
                    <View
                      style={[
                        styles.passCard,
                        {
                          backgroundColor: theme.surfaceCard,
                          borderColor: NUVIO_TOKENS.borderDefault,
                        },
                      ]}
                    >
                      <NuvioCardDepth radius={NUVIO_TOKENS.radius.card} />
                      <View style={styles.passHeader}>
                        <View style={styles.passChip}>
                          <Ionicons name="logo-google" size={14} color={theme.accent} />
                          <Text style={[styles.passLabel, { color: theme.accent }]}>
                            BOKK TV • COMPTE GOOGLE
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.statusBadge,
                            authSession.subscription.isPremium && {
                              backgroundColor: 'rgba(255, 200, 87, 0.16)',
                              borderColor: 'rgba(255, 200, 87, 0.45)',
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusText,
                              authSession.subscription.isPremium && { color: NUVIO_TOKENS.warning },
                            ]}
                          >
                            {authSession.subscription.isPremium ? '★ PREMIUM' : '● GRATUIT (FREE)'}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.profileRow}>
                        <View style={[styles.avatarCircle, { backgroundColor: theme.accent }]}>
                          <Text style={[styles.avatarText, { color: theme.onAccent }]}>
                            {(authSession.user.fullName || authSession.user.email || 'B')
                              .charAt(0)
                              .toUpperCase()}
                          </Text>
                        </View>
                        <View style={styles.profileInfo}>
                          <Text style={styles.passName}>{authSession.user.fullName}</Text>
                          <Text style={styles.deviceText} numberOfLines={1}>
                            {authSession.user.email}
                          </Text>
                          <Text
                            style={[
                              styles.countdownText,
                              {
                                color: authSession.subscription.isPremium
                                  ? NUVIO_TOKENS.warning
                                  : NUVIO_TOKENS.success,
                              },
                            ]}
                          >
                            {authSession.subscription.isPremium
                              ? 'Accès illimité chaînes Free + Premium'
                              : 'Accès chaînes gratuites (passez Premium ci-dessous)'}
                          </Text>
                        </View>
                      </View>

                      <View style={[styles.deviceRow, { borderTopColor: NUVIO_TOKENS.borderSubtle }]}>
                        <Ionicons name="tv-outline" size={13} color={NUVIO_TOKENS.textMuted} />
                        <Text style={styles.deviceText}>
                          Appareil actuel : {authSession.currentDevice?.deviceName || deviceName}
                        </Text>
                      </View>
                    </View>

                    {/* Bouton TV / Mobile "Renouveler mon abonnement (30 jours • 3 000 F)" */}
                    <Pressable
                      focusable={true}
                      accessible={true}
                      onFocus={() => setFocusedActionBtn('renew30')}
                      onBlur={() => setFocusedActionBtn((p) => (p === 'renew30' ? null : p))}
                      style={({ pressed }) => [
                        styles.primaryBtn,
                        { backgroundColor: theme.accent, marginBottom: 12 },
                        focusedActionBtn === 'renew30' && {
                          borderWidth: 2,
                          borderColor: theme.focusRing,
                        },
                        pressed && { opacity: 0.85 },
                      ]}
                      onPress={() => handleStartRenewalQr(30)}
                      disabled={isRenewLoading}
                    >
                      {isRenewLoading ? (
                        <ActivityIndicator color={theme.onAccent} size="small" />
                      ) : (
                        <>
                          <Ionicons name="qr-code-outline" size={18} color={theme.onAccent} />
                          <Text style={[styles.primaryBtnText, { color: theme.onAccent }]}>
                            Renouveler mon abonnement (30j • 3 000 F)
                          </Text>
                        </>
                      )}
                    </Pressable>

                    {activeRenewal && (
                      <View
                        style={[
                          styles.ruleNotice,
                          {
                            backgroundColor:
                              activeRenewal.status === 'approved'
                                ? 'rgba(102, 187, 106, 0.14)'
                                : activeRenewal.status === 'rejected'
                                ? 'rgba(227, 106, 138, 0.14)'
                                : 'rgba(255, 200, 87, 0.12)',
                            borderColor:
                              activeRenewal.status === 'approved'
                                ? NUVIO_TOKENS.success
                                : activeRenewal.status === 'rejected'
                                ? NUVIO_TOKENS.danger
                                : NUVIO_TOKENS.warning,
                          },
                        ]}
                      >
                        <Ionicons
                          name={
                            activeRenewal.status === 'approved'
                              ? 'checkmark-circle'
                              : activeRenewal.status === 'rejected'
                              ? 'close-circle'
                              : 'time-outline'
                          }
                          size={18}
                          color={
                            activeRenewal.status === 'approved'
                              ? NUVIO_TOKENS.success
                              : activeRenewal.status === 'rejected'
                              ? NUVIO_TOKENS.danger
                              : NUVIO_TOKENS.warning
                          }
                        />
                        <Text style={styles.ruleNoticeText}>
                          Demande {activeRenewal.requestId} :{' '}
                          {activeRenewal.status === 'awaiting_payment'
                            ? 'En attente de paiement sur Wave'
                            : activeRenewal.status === 'pending_verification'
                            ? 'Paiement en cours de vérification par l’admin...'
                            : activeRenewal.status === 'approved'
                            ? 'Paiement approuvé ! Abonnement activé (+30 jours).'
                            : activeRenewal.status === 'rejected'
                            ? `Refusé : ${activeRenewal.rejectionReason || 'contactez le support'}`
                            : 'Demande expirée'}
                        </Text>
                      </View>
                    )}

                    {/* Gestion des appareils TV associés & révocation à distance */}
                    <View
                      style={[
                        styles.devicesBox,
                        {
                          backgroundColor: theme.surfaceCard,
                          borderColor: NUVIO_TOKENS.borderDefault,
                        },
                      ]}
                    >
                      <NuvioCardDepth radius={NUVIO_TOKENS.radius.card} />
                      <View style={styles.appearanceHeader}>
                        <View style={styles.appearanceTitleWrap}>
                          <Ionicons name="hardware-chip-outline" size={15} color={NUVIO_TOKENS.info} />
                          <Text style={styles.appearanceTitle}>
                            APPAREILS ASSOCIÉS ({(authSession.devices || []).length}/
                            {authSession.subscription.maxDevices})
                          </Text>
                        </View>
                        <Pressable
                          onPress={() => Linking.openURL('https://bokktv.vercel.app/activate').catch(() => {})}
                          style={({ pressed }) => [
                            styles.amoledPill,
                            { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderStrong },
                            pressed && { opacity: 0.8 },
                          ]}
                        >
                          <Ionicons name="qr-code-outline" size={12} color={theme.accent} />
                          <Text style={[styles.amoledPillText, { color: NUVIO_TOKENS.textPrimary }]}>
                            Associer TV
                          </Text>
                        </Pressable>
                      </View>

                      {(authSession.devices || []).map((dev) => {
                        const isCurrent = authSession.currentDevice?.id === dev.id;
                        return (
                          <View
                            key={dev.id}
                            style={[
                              styles.connectedDeviceRow,
                              { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderDefault },
                            ]}
                          >
                            <View style={{ flex: 1 }}>
                              <Text style={styles.connectedDeviceName}>
                                {dev.deviceName} {isCurrent ? '(Cet écran)' : ''}
                              </Text>
                              <Text style={styles.connectedDeviceMeta}>
                                {dev.deviceType.toUpperCase()} • {dev.platform}
                              </Text>
                            </View>
                            <Pressable
                              onPress={() => handleRevokeDevice(dev.id, dev.deviceName)}
                              style={({ pressed }) => [
                                styles.revokePill,
                                pressed && { opacity: 0.8 },
                              ]}
                            >
                              <Text style={styles.revokePillText}>Déconnecter</Text>
                            </Pressable>
                          </View>
                        );
                      })}
                    </View>
                  </>
                ) : subscriber ? (
                  <View
                    style={[
                      styles.passCard,
                      {
                        backgroundColor: theme.surfaceCard,
                        borderColor: NUVIO_TOKENS.borderDefault,
                      },
                    ]}
                  >
                    <NuvioCardDepth radius={NUVIO_TOKENS.radius.card} />
                    <View style={styles.passHeader}>
                      <View style={styles.passChip}>
                        <Ionicons name="hardware-chip-outline" size={15} color={theme.accent} />
                        <Text style={[styles.passLabel, { color: theme.accent }]}>BOKK TV • 1 ÉCRAN</Text>
                      </View>
                      <View
                        style={[
                          styles.statusBadge,
                          (subscriber.status === 'suspended' || isExpired) && styles.statusSuspended,
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusText,
                            (subscriber.status === 'suspended' || isExpired) && styles.statusTextSuspended,
                          ]}
                        >
                          {subscriber.status === 'suspended'
                            ? '● SUSPENDU'
                            : isExpired
                            ? '● EXPIRÉ'
                            : `● ACTIF (${daysRemaining}J)`}
                        </Text>
                      </View>
                    </View>

                    {/* Avatar circulaire + Nom + Compte à rebours dynamique */}
                    <View style={styles.profileRow}>
                      <View style={[styles.avatarCircle, { backgroundColor: theme.accent }]}>
                        <Text style={[styles.avatarText, { color: theme.onAccent }]}>{initial}</Text>
                      </View>
                      <View style={styles.profileInfo}>
                        <Text style={styles.passName}>{subscriber.prenom || 'Abonné'}</Text>
                        <Text
                          style={[
                            styles.countdownText,
                            { color: isExpired ? NUVIO_TOKENS.danger : theme.accent },
                          ]}
                        >
                          {countdownText}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.passFooter}>
                      <View>
                        <Text style={styles.idLabel}>NUMÉRO LIÉ AU COMPTE</Text>
                        <Text style={styles.idValue}>{subscriber.phone || subscriber.id}</Text>
                      </View>
                      <TouchableOpacity
                        style={[
                          styles.copyPill,
                          { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderStrong },
                        ]}
                        onPress={handleCopyId}
                        activeOpacity={0.8}
                      >
                        <Ionicons name="copy-outline" size={13} color={NUVIO_TOKENS.textPrimary} />
                        <Text style={styles.copyPillText}>Copier</Text>
                      </TouchableOpacity>
                    </View>

                    <View style={[styles.deviceRow, { borderTopColor: NUVIO_TOKENS.borderSubtle }]}>
                      <Ionicons name="phone-portrait-outline" size={12} color={NUVIO_TOKENS.textMuted} />
                      <Text style={styles.deviceText}>Appareil actuel : {deviceName}</Text>
                    </View>
                  </View>
                ) : null}

                <View style={styles.ruleNotice}>
                  <Ionicons name="shield-checkmark-outline" size={16} color={NUVIO_TOKENS.success} />
                  <Text style={styles.ruleNoticeText}>
                    Règle 1 Écran : Si vous lancez une vidéo sur un autre appareil, la lecture se mettra automatiquement en pause ici.
                  </Text>
                </View>

                {/* Section Plans de renouvellement (3 options Wave) */}
                <View
                  style={[
                    styles.renewalPlansBox,
                    {
                      backgroundColor: theme.surfaceCard,
                      borderColor: NUVIO_TOKENS.borderDefault,
                    },
                  ]}
                >
                  <NuvioCardDepth radius={NUVIO_TOKENS.radius.card} />
                  <View style={styles.paymentHeader}>
                    <Ionicons name="sparkles" size={15} color={NUVIO_TOKENS.info} />
                    <Text style={styles.paymentTitle}>Plans de renouvellement</Text>
                  </View>
                  <Text style={styles.paymentDesc}>
                    Renouvelez instantanément votre abonnement via Wave :
                  </Text>

                  <View style={styles.plansContainer}>
                    {/* 1 mois – 3 000 F */}
                    <Pressable
                      focusable={true}
                      accessible={true}
                      onFocus={() => setFocusedPlan('1m')}
                      onBlur={() => setFocusedPlan((p) => (p === '1m' ? null : p))}
                      style={({ pressed }) => [
                        styles.planCard,
                        { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderDefault },
                        focusedPlan === '1m' && {
                          borderColor: theme.focusRing,
                          borderWidth: 2,
                          backgroundColor: theme.focusBackground,
                        },
                        pressed && { opacity: 0.85 },
                      ]}
                      onPress={() => handleSelectWavePlan('1m', 3000, 30)}
                    >
                      <View style={styles.planInfo}>
                        <Ionicons
                          name="time-outline"
                          size={16}
                          color={focusedPlan === '1m' ? theme.accent : NUVIO_TOKENS.textMuted}
                        />
                        <Text style={styles.planDuration}>1 mois</Text>
                        <Text style={[styles.planPrice, { color: theme.accent }]}>3 000 F</Text>
                      </View>
                      <View style={[styles.planWaveBadge, { backgroundColor: NUVIO_TOKENS.info }]}>
                        <Text style={styles.planWaveText}>{isTvDevice ? 'QR Code' : 'Wave →'}</Text>
                      </View>
                    </Pressable>

                    {/* 3 mois – 7 500 F (économie 1500F) */}
                    <Pressable
                      focusable={true}
                      accessible={true}
                      onFocus={() => setFocusedPlan('3m')}
                      onBlur={() => setFocusedPlan((p) => (p === '3m' ? null : p))}
                      style={({ pressed }) => [
                        styles.planCard,
                        {
                          backgroundColor: theme.accentSoft,
                          borderColor: theme.accentBorder,
                        },
                        focusedPlan === '3m' && {
                          borderColor: theme.focusRing,
                          borderWidth: 2,
                          backgroundColor: theme.focusBackground,
                        },
                        pressed && { opacity: 0.85 },
                      ]}
                      onPress={() => handleSelectWavePlan('3m', 7500, 90)}
                    >
                      <View style={styles.planInfo}>
                        <Ionicons
                          name="flame"
                          size={16}
                          color={focusedPlan === '3m' ? theme.accent : NUVIO_TOKENS.warning}
                        />
                        <View style={styles.planRow}>
                          <Text style={styles.planDuration}>3 mois</Text>
                          <View style={styles.savingsPill}>
                            <Text style={styles.savingsText}>Éco 1 500F</Text>
                          </View>
                        </View>
                        <Text style={[styles.planPrice, { color: theme.accent }]}>7 500 F</Text>
                      </View>
                      <View style={[styles.planWaveBadge, { backgroundColor: theme.accent }]}>
                        <Text style={[styles.planWaveText, { color: theme.onAccent }]}>
                          {isTvDevice ? 'QR Code' : 'Wave →'}
                        </Text>
                      </View>
                    </Pressable>

                    {/* 12 mois – 25 000 F (économie 11000F) */}
                    <Pressable
                      focusable={true}
                      accessible={true}
                      onFocus={() => setFocusedPlan('12m')}
                      onBlur={() => setFocusedPlan((p) => (p === '12m' ? null : p))}
                      style={({ pressed }) => [
                        styles.planCard,
                        { backgroundColor: theme.surface, borderColor: NUVIO_TOKENS.borderDefault },
                        focusedPlan === '12m' && {
                          borderColor: theme.focusRing,
                          borderWidth: 2,
                          backgroundColor: theme.focusBackground,
                        },
                        pressed && { opacity: 0.85 },
                      ]}
                      onPress={() => handleSelectWavePlan('12m', 25000, 365)}
                    >
                      <View style={styles.planInfo}>
                        <Ionicons
                          name="trophy"
                          size={16}
                          color={focusedPlan === '12m' ? theme.accent : NUVIO_TOKENS.success}
                        />
                        <View style={styles.planRow}>
                          <Text style={styles.planDuration}>12 mois</Text>
                          <View style={styles.savingsPill}>
                            <Text style={styles.savingsText}>Éco 11 000F</Text>
                          </View>
                        </View>
                        <Text style={[styles.planPrice, { color: theme.accent }]}>25 000 F</Text>
                      </View>
                      <View style={[styles.planWaveBadge, { backgroundColor: NUVIO_TOKENS.info }]}>
                        <Text style={styles.planWaveText}>{isTvDevice ? 'QR Code' : 'Wave →'}</Text>
                      </View>
                    </Pressable>
                  </View>
                </View>

                {renderNuvioAppearance()}

                <Pressable
                  focusable={true}
                  accessible={true}
                  onFocus={() => setFocusedActionBtn('wa')}
                  onBlur={() => setFocusedActionBtn((p) => (p === 'wa' ? null : p))}
                  style={({ pressed }) => [
                    styles.whatsappBtn,
                    focusedActionBtn === 'wa' && {
                      borderColor: theme.focusRing,
                      borderWidth: 2,
                      backgroundColor: theme.focusBackground,
                    },
                    pressed && { opacity: 0.85 },
                  ]}
                  onPress={handleWhatsApp}
                >
                  <Ionicons name="logo-whatsapp" size={18} color={NUVIO_TOKENS.success} />
                  <Text style={styles.whatsappText}>WhatsApp Support (+221 78 305 55 20)</Text>
                </Pressable>

                <Pressable
                  focusable={true}
                  accessible={true}
                  onFocus={() => setFocusedActionBtn('logout')}
                  onBlur={() => setFocusedActionBtn((p) => (p === 'logout' ? null : p))}
                  style={({ pressed }) => [
                    styles.logoutBtn,
                    focusedActionBtn === 'logout' && {
                      borderColor: theme.focusRing,
                      borderWidth: 2,
                      backgroundColor: theme.focusBackground,
                    },
                    pressed && { opacity: 0.8 },
                  ]}
                  onPress={handleLogout}
                >
                  <Ionicons name="log-out-outline" size={16} color={NUVIO_TOKENS.danger} />
                  <Text style={styles.logoutText}>Changer de compte / Déconnexion</Text>
                </Pressable>
              </View>
            </ScrollView>
          ) : (
            /* Inscription / Connexion QR Code + Google Identity (adapté TV & Mobile) */
            <ScrollView
              style={embedded ? styles.pageScroll : styles.modalScroll}
              contentContainerStyle={
                embedded ? [styles.pageBodyContent, { paddingBottom: isTvDevice ? 40 : 110 }] : undefined
              }
              showsVerticalScrollIndicator={false}
            >
              <View style={embedded ? styles.pageInnerCenter : styles.body}>
                <View
                  style={[
                    styles.qrHeroCard,
                    {
                      backgroundColor: theme.surfaceCard,
                      borderColor: NUVIO_TOKENS.borderDefault,
                    },
                  ]}
                >
                  <NuvioCardDepth radius={NUVIO_TOKENS.radius.card} />
                  <View style={styles.passHeader}>
                    <View style={styles.passChip}>
                      <Ionicons name="qr-code-outline" size={16} color={theme.accent} />
                      <Text style={[styles.passLabel, { color: theme.accent }]}>
                        CONNEXION GOOGLE PAR QR CODE
                      </Text>
                    </View>
                    <View style={styles.statusBadge}>
                      <Text style={styles.statusText}>100% GRATUIT</Text>
                    </View>
                  </View>

                  <Text style={styles.qrExplainText}>
                    {isTvDevice
                      ? 'Scannez ce QR Code avec votre téléphone pour vous connecter avec Google sans rien taper à la télécommande.'
                      : 'Connectez-vous en 1 clic avec Google ou scannez depuis un autre téléphone.'}
                  </Text>

                  {isPairingLoading ? (
                    <View style={styles.qrLoadingBox}>
                      <ActivityIndicator size="large" color={theme.accent} />
                      <Text style={styles.deviceText}>Génération du code sécurisé...</Text>
                    </View>
                  ) : pairingData && remainingSeconds > 0 ? (
                    <View style={styles.qrContentWrap}>
                      <View style={styles.tvQrImageWrap}>
                        <Image
                          source={{
                            uri: `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(
                              pairingData.activationUrl
                            )}&bgcolor=ffffff&color=000000&margin=8`,
                          }}
                          style={styles.pairQrImage}
                        />
                      </View>
                      <Text style={styles.pairCodeLabel}>CODE TEMPORAIRE (5 MIN)</Text>
                      <Text style={[styles.pairCodeText, { color: theme.accent }]}>
                        {pairingData.code}
                      </Text>
                      <Text style={styles.pairTimerText}>
                        Expire dans {Math.floor(remainingSeconds / 60)}:
                        {String(remainingSeconds % 60).padStart(2, '0')} • Attente de validation Google...
                      </Text>

                      {!isTvDevice && (
                        <Pressable
                          focusable={true}
                          accessible={true}
                          onFocus={() => setFocusedActionBtn('openGoogleBrowser')}
                          onBlur={() =>
                            setFocusedActionBtn((p) => (p === 'openGoogleBrowser' ? null : p))
                          }
                          style={({ pressed }) => [
                            styles.primaryBtn,
                            { backgroundColor: theme.accent, width: '100%', marginTop: 12 },
                            focusedActionBtn === 'openGoogleBrowser' && {
                              borderWidth: 2,
                              borderColor: theme.focusRing,
                            },
                            pressed && { opacity: 0.85 },
                          ]}
                          onPress={() => {
                            Linking.openURL(pairingData.activationUrl).catch(() => {
                              Alert.alert('Erreur', "Impossible d'ouvrir le navigateur.");
                            });
                          }}
                        >
                          <Ionicons name="logo-google" size={18} color={theme.onAccent} />
                          <Text style={[styles.primaryBtnText, { color: theme.onAccent }]}>
                            Continuer avec Google
                          </Text>
                        </Pressable>
                      )}
                    </View>
                  ) : (
                    <View style={styles.qrLoadingBox}>
                      <Ionicons name="time-outline" size={28} color={NUVIO_TOKENS.warning} />
                      <Text style={[styles.deviceText, { textAlign: 'center' }]}>
                        {pairingError || 'Code expiré. Générez un nouveau QR Code.'}
                      </Text>
                      <Pressable
                        focusable={true}
                        hasTVPreferredFocus={isTvDevice}
                        onPress={loadQrPairing}
                        style={({ pressed }) => [
                          styles.refreshQrBtn,
                          { backgroundColor: theme.accent },
                          pressed && { opacity: 0.85 },
                        ]}
                      >
                        <Ionicons name="refresh" size={15} color={theme.onAccent} />
                        <Text style={[styles.primaryBtnText, { color: theme.onAccent, fontSize: 13 }]}>
                          Nouveau QR Code
                        </Text>
                      </Pressable>
                    </View>
                  )}
                </View>

                {/* Option repli téléphone classique (repliable) */}
                <Pressable
                  focusable={true}
                  onPress={() => setShowLegacyPhoneAuth((v) => !v)}
                  style={styles.legacyToggleBtn}
                >
                  <Text style={styles.legacyToggleText}>
                    {showLegacyPhoneAuth
                      ? '▲ Masquer la connexion par numéro'
                      : '▼ Ou utiliser mon numéro BOKK TV'}
                  </Text>
                </Pressable>

                {showLegacyPhoneAuth && (
                  <View style={styles.formGroup}>
                    <Text style={styles.label}>Numéro de Téléphone (WhatsApp / Mobile)</Text>
                    <View
                      style={[
                        styles.inputWrap,
                        { backgroundColor: theme.surfaceCard, borderColor: NUVIO_TOKENS.borderDefault },
                      ]}
                    >
                      <Ionicons
                        name="call-outline"
                        size={18}
                        color={NUVIO_TOKENS.textMuted}
                        style={styles.inputIcon}
                      />
                      <TextInput
                        style={styles.input}
                        placeholder="Ex: 77 123 45 67 ou +221..."
                        placeholderTextColor={NUVIO_TOKENS.textMuted}
                        keyboardType="phone-pad"
                        value={phone}
                        onChangeText={setPhone}
                      />
                    </View>

                    <Text style={styles.label}>Votre Prénom</Text>
                    <View
                      style={[
                        styles.inputWrap,
                        { backgroundColor: theme.surfaceCard, borderColor: NUVIO_TOKENS.borderDefault },
                      ]}
                    >
                      <Ionicons
                        name="person-outline"
                        size={18}
                        color={NUVIO_TOKENS.textMuted}
                        style={styles.inputIcon}
                      />
                      <TextInput
                        style={styles.input}
                        placeholder="Ex: Moussa, Fatou, Ibrahima..."
                        placeholderTextColor={NUVIO_TOKENS.textMuted}
                        value={prenom}
                        onChangeText={setPrenom}
                      />
                    </View>

                    <Pressable
                      focusable={true}
                      accessible={true}
                      onFocus={() => setFocusedActionBtn('submit')}
                      onBlur={() => setFocusedActionBtn((p) => (p === 'submit' ? null : p))}
                      style={({ pressed }) => [
                        styles.primaryBtn,
                        { backgroundColor: theme.accent },
                        isLoading && styles.btnDisabled,
                        focusedActionBtn === 'submit' && {
                          borderWidth: 2,
                          borderColor: theme.focusRing,
                        },
                        pressed && { opacity: 0.85 },
                      ]}
                      onPress={handleAuth}
                      disabled={isLoading}
                    >
                      {isLoading ? (
                        <ActivityIndicator color={theme.onAccent} size="small" />
                      ) : (
                        <>
                          <Ionicons name="checkmark-circle-outline" size={18} color={theme.onAccent} />
                          <Text style={[styles.primaryBtnText, { color: theme.onAccent }]}>
                            Activer par Numéro
                          </Text>
                        </>
                      )}
                    </Pressable>
                  </View>
                )}

                {renderNuvioAppearance()}

                <Text style={styles.helperFooter}>
                  1 seul compte BOKK TV par adresse Google • Vos appareils restent gérables à distance.
                </Text>
              </View>
            </ScrollView>
          )}

          {/* POPUP PLEIN ÉCRAN QR CODE DIRECT (en mode Modal uniquement) */}
          {!embedded && tvQrPlan && (
            <View style={[styles.tvQrModalOverlay, { backgroundColor: NUVIO_TOKENS.scrimStrong }]}>
              <View
                style={[
                  styles.tvQrModalCard,
                  {
                    backgroundColor: theme.surface,
                    borderColor: NUVIO_TOKENS.borderStrong,
                  },
                ]}
              >
                <NuvioCardDepth radius={NUVIO_TOKENS.radius.dialog} />
                <View style={styles.tvQrHeaderRow}>
                  <Ionicons name="qr-code" size={24} color={NUVIO_TOKENS.info} />
                  <Text style={styles.tvQrTitle}>Paiement Direct Wave</Text>
                </View>
                <Text style={styles.tvQrPlan}>{tvQrPlan.label}</Text>
                <View style={styles.tvQrImageWrap}>
                  <Image
                    source={{
                      uri: `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(tvQrPlan.url)}&bgcolor=ffffff&color=000000&margin=8`,
                    }}
                    style={styles.tvQrImage}
                  />
                </View>
                <Text style={styles.tvQrInstruction}>
                  {activeRenewal
                    ? "Scannez ce QR Code avec votre téléphone, entrez votre nom + numéro Wave et réglez sur Wave. L'écran s'actualisera automatiquement après validation."
                    : "Pointez l'appareil photo ou l'application Wave de votre smartphone vers ce QR code pour valider votre Pass."}
                </Text>
                {activeRenewal && (
                  <Text
                    style={[
                      styles.countdownText,
                      {
                        marginTop: 8,
                        color:
                          activeRenewal.status === 'pending_verification'
                            ? NUVIO_TOKENS.warning
                            : NUVIO_TOKENS.info,
                      },
                    ]}
                  >
                    Statut :{' '}
                    {activeRenewal.status === 'pending_verification'
                      ? 'Paiement à vérifier par l’admin...'
                      : 'En attente de scan & paiement Wave'}
                  </Text>
                )}
                <Pressable
                  focusable={true}
                  hasTVPreferredFocus={true}
                  onFocus={() => setFocusedActionBtn('qrClose')}
                  onBlur={() => setFocusedActionBtn((p) => (p === 'qrClose' ? null : p))}
                  style={({ pressed }) => [
                    styles.tvQrCloseBtn,
                    { backgroundColor: theme.surfaceCard, borderColor: NUVIO_TOKENS.borderDefault },
                    focusedActionBtn === 'qrClose' && {
                      borderColor: theme.focusRing,
                      backgroundColor: theme.focusBackground,
                    },
                    pressed && { opacity: 0.8 },
                  ]}
                  onPress={() => setTvQrPlan(null)}
                >
                  <Text style={styles.tvQrCloseBtnText}>✕ Fermer le QR Code</Text>
                </Pressable>
              </View>
            </View>
          )}
    </View>
  );

  if (embedded) {
    return visible ? innerContent : null;
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: NUVIO_TOKENS.scrimStrong }]}>
        {innerContent}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  pageShell: {
    flex: 1,
    width: '100%',
  },
  pageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: NUVIO_TOKENS.spacing.screenHorizontal,
    paddingTop: 12,
    paddingBottom: 10,
  },
  pageEyebrow: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 1.0,
    marginBottom: 2,
  },
  pageTitle: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 28,
    lineHeight: 32,
    fontWeight: '700',
    letterSpacing: -0.8,
  },
  pageScroll: {
    flex: 1,
  },
  pageBodyContent: {
    paddingHorizontal: NUVIO_TOKENS.spacing.screenHorizontal,
    paddingTop: 6,
    alignItems: 'center',
  },
  pageInnerCenter: {
    width: '100%',
    maxWidth: 740,
  },
  backdrop: {
    flex: 1,
    backgroundColor: NUVIO_TOKENS.scrimStrong,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  modalBox: {
    width: '100%',
    maxWidth: 460,
    backgroundColor: '#1A1A1A',
    borderRadius: NUVIO_TOKENS.radius.dialog,
    borderWidth: 1,
    borderColor: NUVIO_TOKENS.borderDefault,
    overflow: 'hidden',
    elevation: 0,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderBottomColor: NUVIO_TOKENS.borderSubtle,
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerBadgeIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 16,
    fontWeight: '600',
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: 20,
  },
  modalScroll: {
    maxHeight: 560,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginVertical: 10,
  },
  avatarCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 24,
    fontWeight: '700',
  },
  profileInfo: {
    flex: 1,
    justifyContent: 'center',
  },
  countdownText: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  renewalPlansBox: {
    borderWidth: 1,
    borderRadius: NUVIO_TOKENS.radius.card,
    padding: 16,
    marginBottom: 12,
    overflow: 'hidden',
  },
  plansContainer: {
    gap: 8,
    marginTop: 10,
  },
  planCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: NUVIO_TOKENS.radius.button,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  planInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  planRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  planDuration: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  planPrice: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  savingsPill: {
    backgroundColor: 'rgba(102, 187, 106, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(102, 187, 106, 0.35)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: NUVIO_TOKENS.radius.pill,
  },
  savingsText: {
    color: NUVIO_TOKENS.success,
    fontSize: 10,
    fontWeight: '700',
  },
  planWaveBadge: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: NUVIO_TOKENS.radius.pill,
  },
  planWaveText: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 11,
    fontWeight: '700',
  },
  passCard: {
    borderRadius: NUVIO_TOKENS.radius.card,
    padding: 18,
    borderWidth: 1,
    marginBottom: 12,
    overflow: 'hidden',
  },
  passHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  passChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  passLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  statusBadge: {
    backgroundColor: 'rgba(102, 187, 106, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(102, 187, 106, 0.35)',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: NUVIO_TOKENS.radius.pill,
  },
  statusSuspended: {
    backgroundColor: 'rgba(227, 106, 138, 0.16)',
    borderColor: 'rgba(227, 106, 138, 0.4)',
  },
  statusText: {
    color: NUVIO_TOKENS.success,
    fontSize: 10.5,
    fontWeight: '700',
  },
  statusTextSuspended: {
    color: NUVIO_TOKENS.danger,
  },
  passName: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 2,
    letterSpacing: -0.4,
  },
  passFooter: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  idLabel: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 0.6,
  },
  idValue: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.4,
    marginTop: 2,
  },
  copyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: NUVIO_TOKENS.radius.pill,
  },
  copyPillText: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 11,
    fontWeight: '600',
  },
  deviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  deviceText: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 11.5,
  },
  ruleNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(102, 187, 106, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(102, 187, 106, 0.25)',
    borderRadius: NUVIO_TOKENS.radius.button,
    padding: 12,
    marginBottom: 12,
  },
  ruleNoticeText: {
    flex: 1,
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  paymentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  paymentTitle: {
    color: NUVIO_TOKENS.info,
    fontSize: 13.5,
    fontWeight: '600',
  },
  paymentDesc: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 6,
  },
  // ─── Sélecteur Thème Nuvio ───
  appearanceBox: {
    borderWidth: 1,
    borderRadius: NUVIO_TOKENS.radius.card,
    padding: 14,
    marginBottom: 12,
    overflow: 'hidden',
  },
  appearanceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    gap: 8,
  },
  appearanceTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  appearanceTitle: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 11.5,
    fontWeight: '600',
    letterSpacing: 0.7,
  },
  amoledPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: NUVIO_TOKENS.radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  amoledPillText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  themeSwatchesRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  themeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: NUVIO_TOKENS.radius.pill,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  themeDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  themeChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  whatsappBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    borderRadius: NUVIO_TOKENS.radius.button,
    borderWidth: 1,
    borderColor: 'rgba(102, 187, 106, 0.35)',
    backgroundColor: 'rgba(102, 187, 106, 0.10)',
    marginBottom: 10,
  },
  whatsappText: {
    color: NUVIO_TOKENS.success,
    fontWeight: '600',
    fontSize: 13.5,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 46,
    borderRadius: NUVIO_TOKENS.radius.button,
    borderWidth: 1,
    borderColor: 'rgba(227, 106, 138, 0.32)',
    backgroundColor: 'rgba(227, 106, 138, 0.08)',
  },
  logoutText: {
    color: NUVIO_TOKENS.danger,
    fontSize: 13,
    fontWeight: '600',
  },
  noticeBox: {
    borderWidth: 1,
    borderRadius: NUVIO_TOKENS.radius.card,
    padding: 14,
    marginBottom: 16,
  },
  noticeTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 3,
  },
  noticeText: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  formGroup: {
    marginBottom: 14,
  },
  label: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: NUVIO_TOKENS.radius.button,
    height: 48,
    paddingHorizontal: 14,
    marginBottom: 12,
  },
  inputIcon: {
    marginRight: 10,
  },
  input: {
    flex: 1,
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 14.5,
    paddingVertical: 0,
  },
  primaryBtn: {
    flexDirection: 'row',
    height: 52,
    borderRadius: NUVIO_TOKENS.radius.button,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  btnDisabled: {
    opacity: 0.6,
  },
  primaryBtnText: {
    fontWeight: '600',
    fontSize: 15,
  },
  helperFooter: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 11.5,
    textAlign: 'center',
    lineHeight: 16,
    marginTop: 4,
  },
  // ─── TV QR Code ───
  tvQrModalOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    zIndex: 100,
  },
  tvQrModalCard: {
    borderRadius: NUVIO_TOKENS.radius.dialog,
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
    maxWidth: 380,
    width: '100%',
    overflow: 'hidden',
  },
  tvQrHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  tvQrTitle: {
    color: NUVIO_TOKENS.info,
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  tvQrPlan: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 13.5,
    fontWeight: '600',
    marginBottom: 14,
    textAlign: 'center',
    opacity: 0.9,
  },
  tvQrImageWrap: {
    padding: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: NUVIO_TOKENS.radius.button,
    marginBottom: 12,
  },
  tvQrImage: {
    width: 210,
    height: 210,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
  },
  tvQrInstruction: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17,
    maxWidth: 280,
  },
  tvQrCloseBtn: {
    marginTop: 16,
    paddingHorizontal: 28,
    paddingVertical: 11,
    borderRadius: NUVIO_TOKENS.radius.pill,
    borderWidth: 1.5,
  },
  tvQrCloseBtnText: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  // ─── QR Pairing + Appareils ───
  qrHeroCard: {
    borderWidth: 1,
    borderRadius: NUVIO_TOKENS.radius.card,
    padding: 16,
    marginBottom: 12,
    overflow: 'hidden',
  },
  qrExplainText: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
    marginBottom: 12,
  },
  qrLoadingBox: {
    paddingVertical: 22,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  qrContentWrap: {
    alignItems: 'center',
  },
  pairQrImage: {
    width: 175,
    height: 175,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
  },
  pairCodeLabel: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 0.8,
    marginTop: 2,
  },
  pairCodeText: {
    fontSize: 26,
    fontWeight: '700',
    letterSpacing: 3,
    marginTop: 2,
  },
  pairTimerText: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 11.5,
    marginTop: 4,
    textAlign: 'center',
  },
  refreshQrBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: NUVIO_TOKENS.radius.pill,
    marginTop: 4,
  },
  legacyToggleBtn: {
    alignItems: 'center',
    paddingVertical: 8,
    marginBottom: 8,
  },
  legacyToggleText: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  devicesBox: {
    borderWidth: 1,
    borderRadius: NUVIO_TOKENS.radius.card,
    padding: 14,
    marginBottom: 12,
    overflow: 'hidden',
  },
  connectedDeviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderWidth: 1,
    borderRadius: NUVIO_TOKENS.radius.button,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 8,
  },
  connectedDeviceName: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  connectedDeviceMeta: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  revokePill: {
    backgroundColor: 'rgba(227, 106, 138, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(227, 106, 138, 0.35)',
    borderRadius: NUVIO_TOKENS.radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  revokePillText: {
    color: NUVIO_TOKENS.danger,
    fontSize: 11,
    fontWeight: '600',
  },
});
