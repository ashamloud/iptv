// ═══════════════════════════════════════════════════════════════
// BOKK TV — Service Firebase Cloud Firestore (REST API Natif)
// Solution 3 : 1 Compte = 1 Numéro Unique = 1 Seul Écran Actif
// ═══════════════════════════════════════════════════════════════

import { Channel } from '../data/channels';
import { StorageService } from './storage';

const PROJECT_ID = 'bokk-tv';
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const API_BASE = 'https://bokktv.vercel.app/api/auth';

export interface Subscriber {
  id: string; // Identifiant clair basé sur le numéro (ex: "BK-771234567")
  phone: string;
  prenom: string;
  status: 'active' | 'suspended' | 'expired';
  createdAt: string;
  expiresAt: string;
  activeSessionId?: string;
  activeDeviceName?: string;
  lastActiveAt?: string;
}

export function validatePhone(rawPhone: string): {
  valid: boolean;
  error?: string;
  national?: string;
  id?: string;
  display?: string;
} {
  if (!rawPhone) return { valid: false, error: 'Numéro de téléphone requis.' };
  let clean = rawPhone.trim().replace(/[\s\.\-\(\)]/g, '');
  if (clean.startsWith('00')) clean = '+' + clean.slice(2);

  let national = '';
  if (clean.startsWith('+221')) {
    national = clean.slice(4);
  } else if (clean.startsWith('221') && clean.length === 12) {
    national = clean.slice(3);
  } else if (/^(70|75|76|77|78)\d{7}$/.test(clean)) {
    national = clean;
  }

  if (national) {
    if (!/^(70|75|76|77|78)\d{7}$/.test(national)) {
      return {
        valid: false,
        error: 'Numéro sénégalais invalide (doit commencer par 70, 75, 76, 77 ou 78 et comporter 9 chiffres).'
      };
    }
    if (/^(\d)\1{8}$/.test(national) || /^7[0-8](\d)\1{6}$/.test(national)) {
      return { valid: false, error: 'Numéro non valide (chiffres répétés suspects).' };
    }
    return {
      valid: true,
      national: national,
      id: `BK-${national}`,
      display: national.replace(/(\d{2})(\d{3})(\d{2})(\d{2})/, '$1 $2 $3 $4')
    };
  }

  if (/^\+[1-9]\d{7,14}$/.test(clean)) {
    const digits = clean.replace(/\D/g, '');
    if (/^(\d)\1{7,}$/.test(digits)) {
      return { valid: false, error: 'Numéro international non valide (chiffres répétés).' };
    }
    return {
      valid: true,
      national: digits,
      id: `BK-${digits}`,
      display: clean
    };
  }

  return {
    valid: false,
    error: 'Numéro invalide. Entrez un numéro sénégalais (ex: 77 123 45 67) ou international avec indicatif (+33...).'
  };
}

export function normalizePhone(rawPhone: string): string {
  const v = validatePhone(rawPhone);
  return v.valid && v.national ? v.national : (rawPhone || '').replace(/\D/g, '');
}

export interface DisabledChannelsData {
  ids: string[];
  names: string[];
}

export interface AdminMessage {
  id: string;
  title: string;
  body: string;
  targetPhone: string; // '' = broadcast à tous
  createdAt: string;
  expiresAt?: string;  // si absent → permanent jusqu'à suppression
}

export const FirebaseService = {
  // ── 0. Messages Admin → Utilisateurs (filtrés côté serveur par utilisateur/global) ──
  async getAdminMessages(subscriberPhone: string = '', authToken: string = '', subId: string = ''): Promise<AdminMessage[]> {
    try {
      const headers: Record<string, string> = { 'Cache-Control': 'no-cache, no-store' };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const url = `${API_BASE}/messages?phone=${encodeURIComponent(subscriberPhone)}&subId=${encodeURIComponent(subId)}&_t=${Date.now()}`;
      const res = await fetch(url, { headers });
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data.messages) ? (data.messages as AdminMessage[]) : [];
    } catch {
      return [];
    }
  },

  // ── 1. Chaînes désactivées ET chaînes signalées (retourne null si erreur réseau pour distinguer d'un catalogue 0) ──
  async getDisabledChannels(): Promise<DisabledChannelsData | null> {
    try {
      const allIds: string[] = [];
      const allNames: string[] = [];

      // A. Chaînes masquées par l'admin (disabled_channels)
      let pageToken = '';
      do {
        const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
        const url = `${FIRESTORE_BASE}/disabled_channels?pageSize=300&_t=${Date.now()}${tokenParam}`;
        const res = await fetch(url, {
          headers: {
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            'Pragma': 'no-cache'
          }
        });
        if (!res.ok) break;
        const data = await res.json();
        if (data.documents) {
          data.documents.forEach((doc: any) => {
            const parts = doc.name.split('/');
            const docId = parts[parts.length - 1];
            if (docId) allIds.push(String(docId));
            const chId =
              doc.fields?.channelId?.stringValue ||
              doc.fields?.channelId?.integerValue ||
              doc.fields?.id?.stringValue ||
              doc.fields?.id?.integerValue;
            if (chId) allIds.push(String(chId));
            const name = doc.fields?.name?.stringValue;
            if (name) allNames.push(name.toLowerCase().trim());
          });
        }
        pageToken = data.nextPageToken || '';
      } while (pageToken);

      // B. Chaînes signalées comme HS (reported_channels) — Masquées pour le public
      pageToken = '';
      do {
        const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
        const url = `${FIRESTORE_BASE}/reported_channels?pageSize=300&_t=${Date.now()}${tokenParam}`;
        const res = await fetch(url, {
          headers: {
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            'Pragma': 'no-cache'
          }
        });
        if (!res.ok) break;
        const data = await res.json();
        if (data.documents) {
          data.documents.forEach((doc: any) => {
            const parts = doc.name.split('/');
            const docId = parts[parts.length - 1];
            if (docId) allIds.push(String(docId));
            const chId =
              doc.fields?.id?.stringValue ||
              doc.fields?.id?.integerValue ||
              doc.fields?.channelId?.stringValue ||
              doc.fields?.channelId?.integerValue;
            if (chId) allIds.push(String(chId));
            const name = doc.fields?.name?.stringValue;
            if (name) allNames.push(name.toLowerCase().trim());
          });
        }
        pageToken = data.nextPageToken || '';
      } while (pageToken);

      return {
        ids: Array.from(new Set(allIds)),
        names: Array.from(new Set(allNames))
      };
    } catch {
      return null;
    }
  },

  // ── 2. Signalement d'une chaîne HS (via backend sécurisé rate-limité) ──
  async reportChannel(channel: Channel): Promise<boolean> {
    try {
      const res = await fetch(`${API_BASE}/channels/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channelId: String(channel.id),
          name: channel.name,
          group: channel.group || channel.category || 'Direct',
          url: channel.url || '',
          errorDetails: 'erreur_lecture'
        })
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  // ── 3. Authentification par Numéro de Téléphone Unique (via API serveur) ──
  async loginOrRegisterWithPhone(rawPhone: string, prenom: string = ''): Promise<{ subscriber: Subscriber | null; isExisting?: boolean; error?: string }> {
    const val = validatePhone(rawPhone);
    if (!val.valid || !val.national || !val.id) {
      return { subscriber: null, error: val.error || 'Numéro invalide' };
    }

    try {
      const res = await fetch(`${API_BASE}/subscriber/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: rawPhone, prenom })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.subscriber) {
        return { subscriber: null, error: data.message || data.error || 'Erreur serveur' };
      }
      await StorageService.setSubscriber(data.subscriber);
      return { subscriber: data.subscriber, isExisting: !!data.isExisting };
    } catch (e: any) {
      return { subscriber: null, error: e?.message || 'Erreur réseau' };
    }
  },

  // Connexion par Numéro direct ou Identifiant (BK-...)
  async loginSubscriber(idOrPhone: string): Promise<Subscriber | null> {
    const raw = (idOrPhone || '').trim();
    if (!raw) return null;
    try {
      const res = await fetch(`${API_BASE}/subscriber/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idOrPhone: raw })
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (!data.subscriber) return null;
      await StorageService.setSubscriber(data.subscriber);
      return data.subscriber;
    } catch {
      return null;
    }
  },

  async checkSubscriberStatus(id: string): Promise<{ status: string; expiresAt?: string } | null> {
    try {
      const res = await fetch(`${API_BASE}/subscriber/status?id=${encodeURIComponent(id)}&_t=${Date.now()}`, {
        headers: { 'Cache-Control': 'no-cache' }
      });
      if (!res.ok) return null;
      const doc = await res.json();
      return { status: doc.status || 'active', expiresAt: doc.expiresAt };
    } catch {
      return null;
    }
  },

  // ── 4. Session Unique (1 Écran Simultané via API serveur) ──
  async claimActiveSession(subId: string, sessionId: string, deviceName: string): Promise<boolean> {
    if (!subId || !sessionId) return false;
    try {
      const res = await fetch(`${API_BASE}/subscriber/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'claim', subId, sessionId, deviceName })
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  async verifyActiveSession(subId: string, mySessionId: string): Promise<{ isValid: boolean; otherDevice?: string; isSuspended?: boolean }> {
    if (!subId || !mySessionId) return { isValid: true };
    try {
      const res = await fetch(`${API_BASE}/subscriber/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'verify', subId, sessionId: mySessionId })
      });
      if (!res.ok) return { isValid: true };
      return await res.json();
    } catch {
      return { isValid: true };
    }
  },

  async releaseActiveSession(subId: string, mySessionId: string): Promise<void> {
    if (!subId || !mySessionId) return;
    try {
      await fetch(`${API_BASE}/subscriber/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'release', subId, sessionId: mySessionId })
      });
    } catch {}
  },

  // ── 5. Chaînes M3U Cloud synchronisées (avec anti-cache + préfixe HTTPS complet) ──
  async getM3uChannels(): Promise<Channel[]> {
    try {
      const playlistDocs: any[] = [];
      let plPageToken = '';
      do {
        const tokenParam = plPageToken ? `&pageToken=${encodeURIComponent(plPageToken)}` : '';
        const url = `${FIRESTORE_BASE}/m3u_playlists?pageSize=100&_t=${Date.now()}${tokenParam}`;
        const res = await fetch(url, {
          headers: {
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            'Pragma': 'no-cache'
          }
        });
        if (!res.ok) break;
        const data = await res.json();
        if (Array.isArray(data.documents)) playlistDocs.push(...data.documents);
        plPageToken = data.nextPageToken || '';
      } while (plPageToken);

      if (!playlistDocs.length) return [];

      const activePlaylists = playlistDocs
        .filter((doc: any) => {
          const fields = doc.fields || {};
          return fields.enabled?.booleanValue !== false;
        })
        // Plus récentes en premier (les derniers ajouts admin apparaissent tout en haut)
        .sort((a: any, b: any) => {
          const ta = Date.parse(a.fields?.createdAt?.timestampValue || '') || 0;
          const tb = Date.parse(b.fields?.createdAt?.timestampValue || '') || 0;
          return tb - ta;
        });

      const allChannels: Channel[] = [];
      const ADULT_RE = /(\bxxx\b|\bporn|\bporno|\bfor adults|\badult\b|\b18\+|\berotic|\bbrazzers|\bdorcel|\bhustler|\bplayboy|\bsex story|\bhow to have sex)/i;

      const chunkResults = await Promise.allSettled(
        activePlaylists.map(async (doc: any) => {
          const playlistList: Channel[] = [];
          const playlistName = doc.fields?.name?.stringValue || 'M3U Cloud';
          const docBaseUrl = String(doc.name || '').startsWith('http')
            ? doc.name
            : `https://firestore.googleapis.com/v1/${doc.name}`;
          // 15 chunks x 200 chaînes = max 3 000 chaînes par playlist en 1 seule requête HTTP (< 1s, zéro OOM)
          const chunksUrl = `${docBaseUrl}/chunks?pageSize=15&_t=${Date.now()}`;
          const chunksRes = await fetch(chunksUrl, {
            headers: {
              'Cache-Control': 'no-cache, no-store, must-revalidate',
              'Pragma': 'no-cache'
            }
          });
          if (!chunksRes.ok) return playlistList;
          const chunksData = await chunksRes.json();
          if (Array.isArray(chunksData.documents)) {
            chunksData.documents.forEach((cd: any) => {
              const rawJson = cd.fields?.channelsJson?.stringValue;
              if (rawJson) {
                try {
                  const parsed = JSON.parse(rawJson);
                  if (Array.isArray(parsed)) {
                    parsed.forEach((c: any) => {
                      if (c && c.name && c.url && !ADULT_RE.test(`${c.name} ${c.group || ''}`)) {
                        playlistList.push({
                          ...c,
                          id: c.id || `m3u_${playlistList.length}_${c.name}`,
                          category: c.category || 'tous',
                          group: c.group || playlistName,
                          isM3u: true,
                          playlistName,
                        });
                      }
                    });
                  }
                } catch {}
              }
            });
          }
          return playlistList;
        })
      );

      for (const r of chunkResults) {
        if (r.status === 'fulfilled' && Array.isArray(r.value)) {
          allChannels.push(...r.value);
        }
      }
      return allChannels;
    } catch {
      return [];
    }
  },

  // ── 6. Déclarations de Paiements Wave (Option C via API serveur sécurisée) ──
  async submitPaymentClaim(claim: {
    subscriberId: string;
    subscriberName?: string;
    payerPhone: string;
    plan: '1m' | '3m' | '12m';
    amount: number;
    days: number;
    txId?: string;
    autoCreated?: boolean;
  }): Promise<{ success: boolean; error?: string }> {
    try {
      const subId = claim.subscriberId.trim();
      const payer = claim.payerPhone.trim();
      if (!subId || !payer) {
        return { success: false, error: 'Numéro de compte et numéro Wave requis' };
      }

      const res = await fetch(`${API_BASE}/payments/legacy-claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscriberId: subId,
          subscriberName: claim.subscriberName || '',
          payerPhone: payer,
          plan: claim.plan,
          txId: claim.txId || ''
        })
      });
      const data = await res.json().catch(() => ({}));
      return res.ok && data.success
        ? { success: true }
        : { success: false, error: data.error || data.message || 'Erreur serveur' };
    } catch (e: any) {
      return { success: false, error: e?.message || 'Erreur réseau' };
    }
  }
};
