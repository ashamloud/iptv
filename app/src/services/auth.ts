// ═══════════════════════════════════════════════════════════════
// BOKK TV — Service Authentification & Contrôle d'Accès Serveur
// QR Code + Google Identity + Supabase (via API sécurisée Vercel)
// ═══════════════════════════════════════════════════════════════

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { Channel } from '../data/channels';
import { StorageService } from './storage';

const AUTH_API_BASE = 'https://bokktv.vercel.app/api/auth';
const AUTH_SESSION_STORAGE_KEY = 'bokk_auth_session_v1';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  avatarUrl?: string | null;
  status: 'active' | 'suspended' | 'banned';
  role?: string;
  createdAt?: string;
}

export interface AuthSubscription {
  plan: 'free' | 'premium';
  status: 'active' | 'expired' | 'cancelled';
  maxDevices: number;
  maxConcurrentStreams: number;
  expiresAt: string | null;
  isPremium: boolean;
}

export interface AuthDevice {
  id: string;
  deviceUid: string;
  deviceName: string;
  deviceType: 'tv' | 'mobile' | 'web';
  platform: string;
  lastSeenAt: string;
  createdAt: string;
}

export interface AuthSessionState {
  sessionToken: string;
  user: AuthUser;
  subscription: AuthSubscription;
  currentDevice?: AuthDevice | null;
  devices?: AuthDevice[];
}

export interface AuthConfigResponse {
  configured: boolean;
  firebaseReady?: boolean;
  googleClientId: string;
  freeMaxDevices: number;
  premiumMaxDevices: number;
  codeTtlSeconds: number;
}

export interface PairingCodeResponse {
  code: string;
  pollSecret: string;
  activationUrl: string;
  expiresAt: string;
  expiresInSeconds: number;
}

export type RenewalStatus =
  | 'awaiting_payment'
  | 'pending_verification'
  | 'approved'
  | 'rejected'
  | 'expired';

export interface RenewalRequestResponse {
  token: string;
  requestId: string;
  userId: string;
  userEmail: string;
  fullName: string;
  payerPhone: string;
  planCode: string;
  durationDays: number;
  expectedAmountFcfa: number;
  status: RenewalStatus;
  rejectionReason?: string;
  waveUrl: string;
  renewUrl?: string;
  expiresAt: string;
  newExpiresAt?: string | null;
  createdAt: string;
}

export function getChannelTier(channel: Channel): 'free' | 'premium' {
  const explicit = (channel as any)?.tier;
  if (explicit === 'free' || explicit === 'premium') return explicit;

  const cat = String(channel.category || '').toLowerCase();
  const group = String(channel.group || '').toLowerCase();
  const name = String(channel.name || '').toLowerCase();

  // Chaînes locales sénégalaises & infos gratuites => Free
  if (cat === 'senegal' || group.includes('sénégal') || group.includes('senegal')) return 'free';
  if (cat === 'music' || cat === 'jeunesse' || cat === 'documentaire') return 'free';

  // Contenus Premium (Cinéma/VOD, Sports payants)
  if (cat === 'cinema' || String(channel.id || '').startsWith('vod_')) return 'premium';
  if (
    cat === 'sport' ||
    name.includes('bein') ||
    name.includes('canal+') ||
    name.includes('rmc sport') ||
    name.includes('dazn') ||
    name.includes('sky sports') ||
    name.includes('eurosport')
  ) {
    return 'premium';
  }

  return 'free';
}

export const AuthService = {
  async getStoredSession(): Promise<AuthSessionState | null> {
    try {
      const raw = await AsyncStorage.getItem(AUTH_SESSION_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as AuthSessionState;
      return parsed?.sessionToken ? parsed : null;
    } catch {
      return null;
    }
  },

  async saveSession(state: AuthSessionState): Promise<void> {
    try {
      await AsyncStorage.setItem(AUTH_SESSION_STORAGE_KEY, JSON.stringify(state));
    } catch {}
  },

  async clearSession(): Promise<void> {
    try {
      await AsyncStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
    } catch {}
  },

  async getConfig(): Promise<AuthConfigResponse | null> {
    try {
      const res = await fetch(`${AUTH_API_BASE}/config?_t=${Date.now()}`, {
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!res.ok) return null;
      return (await res.json()) as AuthConfigResponse;
    } catch {
      return null;
    }
  },

  async requestPairingCode(isTvDevice: boolean): Promise<{ data?: PairingCodeResponse; error?: string }> {
    try {
      const deviceUid = await StorageService.getDeviceId();
      const deviceName = StorageService.getDeviceName();
      const res = await fetch(`${AUTH_API_BASE}/tv/code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceUid,
          deviceName,
          deviceType: isTvDevice ? 'tv' : 'mobile',
          platform: Platform.isTV ? 'android-tv' : Platform.OS,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        return { error: json?.message || 'Impossible de générer le code d’activation.' };
      }
      return { data: json as PairingCodeResponse };
    } catch {
      return { error: 'Erreur réseau lors de la création du code QR.' };
    }
  },

  async pollPairingCode(
    code: string,
    pollSecret: string
  ): Promise<{
    status: 'pending' | 'completed' | 'expired' | 'locked' | 'error';
    session?: AuthSessionState;
    message?: string;
  }> {
    try {
      const res = await fetch(
        `${AUTH_API_BASE}/tv/poll?code=${encodeURIComponent(code)}&pollSecret=${encodeURIComponent(pollSecret)}&_t=${Date.now()}`,
        { headers: { 'Cache-Control': 'no-cache' } }
      );
      const json = await res.json();
      if (json.status === 'completed' && json.sessionToken && json.user) {
        const sessionState: AuthSessionState = {
          sessionToken: json.sessionToken,
          user: json.user,
          subscription: json.subscription,
          currentDevice: json.device || null,
          devices: json.device ? [json.device] : [],
        };
        await this.saveSession(sessionState);
        // Rafraîchir pour obtenir la liste complète des appareils
        const full = await this.refreshProfile(json.sessionToken);
        return { status: 'completed', session: full || sessionState };
      }
      if (json.status === 'expired' || json.status === 'locked') {
        return { status: json.status, message: json.message };
      }
      return { status: 'pending' };
    } catch {
      return { status: 'error' };
    }
  },

  async refreshProfile(explicitToken?: string): Promise<AuthSessionState | null> {
    const existing = await this.getStoredSession();
    const token = explicitToken || existing?.sessionToken;
    if (!token) return null;

    try {
      const res = await fetch(`${AUTH_API_BASE}/me?_t=${Date.now()}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          'Cache-Control': 'no-cache',
        },
      });
      if (res.status === 401 || res.status === 403) {
        await this.clearSession();
        return null;
      }
      if (!res.ok) return existing;
      const json = await res.json();
      const updated: AuthSessionState = {
        sessionToken: token,
        user: json.user,
        subscription: json.subscription,
        currentDevice: json.currentDevice || null,
        devices: Array.isArray(json.devices) ? json.devices : [],
      };
      await this.saveSession(updated);
      return updated;
    } catch {
      return existing;
    }
  },

  async revokeDevice(deviceId: string): Promise<{ success: boolean; devices?: AuthDevice[]; error?: string }> {
    const existing = await this.getStoredSession();
    if (!existing?.sessionToken) return { success: false, error: 'Non connecté.' };

    try {
      const res = await fetch(`${AUTH_API_BASE}/devices/revoke`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${existing.sessionToken}`,
        },
        body: JSON.stringify({ deviceId }),
      });
      const json = await res.json();
      if (!res.ok) {
        return { success: false, error: json?.message || 'Échec de la révocation.' };
      }
      // Si on vient de révoquer l'appareil courant, vider la session locale
      if (existing.currentDevice?.id === deviceId) {
        await this.clearSession();
      } else {
        await this.saveSession({
          ...existing,
          devices: json.devices || [],
        });
      }
      return { success: true, devices: json.devices || [] };
    } catch {
      return { success: false, error: 'Erreur réseau.' };
    }
  },

  async authorizeStream(
    channel: Channel,
    takeOver: boolean = false
  ): Promise<{
    allowed: boolean;
    code?: 'UNAUTHORIZED' | 'PREMIUM_REQUIRED' | 'CONCURRENCY_LIMIT' | 'NOT_CONFIGURED';
    otherDeviceName?: string;
    message?: string;
  }> {
    const existing = await this.getStoredSession();
    if (!existing?.sessionToken) {
      return { allowed: true, code: 'NOT_CONFIGURED' };
    }

    const tier = getChannelTier(channel);
    try {
      const res = await fetch(`${AUTH_API_BASE}/stream/authorize`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${existing.sessionToken}`,
        },
        body: JSON.stringify({
          channelId: String(channel.id),
          tier,
          takeOver,
        }),
      });
      const json = await res.json();
      if (res.status === 401 || res.status === 403) {
        if (json.code === 'UNAUTHORIZED') {
          await this.clearSession();
        }
        return {
          allowed: false,
          code: json.code || 'PREMIUM_REQUIRED',
          message: json.message || 'Accès réservé aux abonnés Premium.',
        };
      }
      if (res.status === 409) {
        return {
          allowed: false,
          code: 'CONCURRENCY_LIMIT',
          otherDeviceName: json.otherDeviceName,
          message: json.message,
        };
      }
      if (!res.ok) {
        return { allowed: true };
      }
      return { allowed: Boolean(json.allowed) };
    } catch {
      // Tolérance en cas de coupure réseau momentanée si session déjà valide
      return { allowed: true };
    }
  },

  async releaseStream(): Promise<void> {
    const existing = await this.getStoredSession();
    if (!existing?.sessionToken) return;
    try {
      await fetch(`${AUTH_API_BASE}/stream/release`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${existing.sessionToken}`,
        },
        body: '{}',
      });
    } catch {}
  },

  async submitWaveClaim(plan: '1m' | '3m' | '12m', amount: number, payerPhone: string = '', txId: string = '') {
    const existing = await this.getStoredSession();
    if (!existing?.sessionToken) return false;
    try {
      const res = await fetch(`${AUTH_API_BASE}/payments/claim`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${existing.sessionToken}`,
        },
        body: JSON.stringify({ plan, amount, payerPhone, txId }),
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  async createRenewalRequest(
    durationDays: 30 | 90 | 365 = 30
  ): Promise<{ data?: RenewalRequestResponse; error?: string }> {
    const existing = await this.getStoredSession();
    if (!existing?.sessionToken) {
      return { error: 'Connectez-vous d’abord avec Google pour renouveler.' };
    }
    try {
      const res = await fetch(`${AUTH_API_BASE}/renew/create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${existing.sessionToken}`,
        },
        body: JSON.stringify({ durationDays }),
      });
      const json = await res.json();
      if (!res.ok) {
        return { error: json?.message || 'Impossible de créer la demande de renouvellement.' };
      }
      return { data: json as RenewalRequestResponse };
    } catch {
      return { error: 'Erreur réseau lors de la création de la demande Wave.' };
    }
  },

  async getRenewalStatus(token: string): Promise<RenewalRequestResponse | null> {
    try {
      const res = await fetch(
        `${AUTH_API_BASE}/renew/status?token=${encodeURIComponent(token)}&_t=${Date.now()}`,
        { headers: { 'Cache-Control': 'no-cache' } }
      );
      if (!res.ok) return null;
      return (await res.json()) as RenewalRequestResponse;
    } catch {
      return null;
    }
  },

  async logout(): Promise<void> {
    const existing = await this.getStoredSession();
    if (existing?.sessionToken) {
      try {
        await fetch(`${AUTH_API_BASE}/logout`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${existing.sessionToken}`,
          },
          body: '{}',
        });
      } catch {}
    }
    await this.clearSession();
  },
};

