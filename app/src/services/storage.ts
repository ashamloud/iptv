import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Device from 'expo-device';

const FAVORITES_KEY = 'bokk_native_favorites';
const SUBSCRIBER_KEY = 'bokk_native_subscriber';
const DEVICE_ID_KEY = 'bokk_native_device_id';
const LAST_WATCHED_KEY = 'bokk_last_watched';
const DISABLED_CACHE_KEY = 'bokk_disabled_cache_v2';
const M3U_CACHE_KEY = 'bokk_m3u_cache_v1';
const DISABLED_CACHE_TTL = 5 * 60 * 1000; // 5 minutes
const M3U_CACHE_TTL = 30 * 60 * 1000; // 30 minutes (fallback hors-ligne permanent)

export interface DisabledCachePayload {
  ids: string[];
  names: string[];
  urls: string[];
  deletedIds: string[];
  deletedNames: string[];
  deletedUrls: string[];
  ts: number;
}

export const StorageService = {
  async getFavorites(): Promise<string[]> {
    try {
      const raw = await AsyncStorage.getItem(FAVORITES_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  },

  async toggleFavorite(channelId: string | number): Promise<string[]> {
    try {
      const idStr = String(channelId);
      const favs = await this.getFavorites();
      const next = favs.includes(idStr) ? favs.filter(id => id !== idStr) : [...favs, idStr];
      await AsyncStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
      return next;
    } catch {
      return [];
    }
  },

  async getSubscriber(): Promise<any | null> {
    try {
      const raw = await AsyncStorage.getItem(SUBSCRIBER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  async setSubscriber(data: any): Promise<void> {
    try {
      await AsyncStorage.setItem(SUBSCRIBER_KEY, JSON.stringify(data));
    } catch {}
  },

  async removeSubscriber(): Promise<void> {
    try {
      await AsyncStorage.removeItem(SUBSCRIBER_KEY);
    } catch {}
  },

  async getDeviceId(): Promise<string> {
    try {
      let id = await AsyncStorage.getItem(DEVICE_ID_KEY);
      if (!id) {
        id = `dev_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
        await AsyncStorage.setItem(DEVICE_ID_KEY, id);
      }
      return id;
    } catch {
      return `dev_${Date.now()}`;
    }
  },

  getDeviceName(): string {
    const brand = Device.brand ? Device.brand.charAt(0).toUpperCase() + Device.brand.slice(1) : '';
    const model = Device.modelName || 'Smartphone';
    return brand ? `${brand} ${model}` : model;
  },

  // ── Historique des dernières chaînes regardées ──
  async addLastWatched(channelId: string): Promise<void> {
    try {
      const existing = await this.getLastWatched();
      const filtered = existing.filter(id => id !== channelId);
      const next = [channelId, ...filtered].slice(0, 10);
      await AsyncStorage.setItem(LAST_WATCHED_KEY, JSON.stringify(next));
    } catch {}
  },

  async getLastWatched(): Promise<string[]> {
    try {
      const raw = await AsyncStorage.getItem(LAST_WATCHED_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  },

  // ── Cache intelligent des chaînes masquées / supprimées ──
  async getCachedDisabledIds(ignoreTtl: boolean = false): Promise<DisabledCachePayload | null> {
    try {
      const raw = await AsyncStorage.getItem(DISABLED_CACHE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw) as Partial<DisabledCachePayload>;
      if (!ignoreTtl && data.ts && Date.now() - data.ts > DISABLED_CACHE_TTL) return null;
      return {
        ids: Array.isArray(data.ids) ? data.ids : [],
        names: Array.isArray(data.names) ? data.names : [],
        urls: Array.isArray(data.urls) ? data.urls : [],
        deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds : [],
        deletedNames: Array.isArray(data.deletedNames) ? data.deletedNames : [],
        deletedUrls: Array.isArray(data.deletedUrls) ? data.deletedUrls : [],
        ts: Number(data.ts || 0),
      };
    } catch {
      return null;
    }
  },

  async setCachedDisabledIds(
    ids: string[],
    names: string[],
    urls: string[] = [],
    deletedIds: string[] = [],
    deletedNames: string[] = [],
    deletedUrls: string[] = []
  ): Promise<void> {
    try {
      const payload: DisabledCachePayload = {
        ids,
        names,
        urls,
        deletedIds,
        deletedNames,
        deletedUrls,
        ts: Date.now(),
      };
      await AsyncStorage.setItem(DISABLED_CACHE_KEY, JSON.stringify(payload));
    } catch {}
  },

  // ── Cache local des chaînes M3U Cloud (fallback immédiat au démarrage / réseau lent) ──
  async getCachedM3uChannels<T = any>(ignoreTtl: boolean = true): Promise<T[] | null> {
    try {
      const raw = await AsyncStorage.getItem(M3U_CACHE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw) as { channels?: T[]; ts?: number };
      if (!ignoreTtl && data.ts && Date.now() - data.ts > M3U_CACHE_TTL) return null;
      return Array.isArray(data.channels) ? data.channels : null;
    } catch {
      return null;
    }
  },

  async setCachedM3uChannels<T = any>(channels: T[]): Promise<void> {
    try {
      // Sauvegarder au max 3500 chaînes en cache AsyncStorage pour rester rapide sous la limite Android SQLite
      const subset = Array.isArray(channels) ? channels.slice(0, 3500) : [];
      await AsyncStorage.setItem(M3U_CACHE_KEY, JSON.stringify({ channels: subset, ts: Date.now() }));
    } catch {}
  },
};
