// ═══════════════════════════════════════════════════════════════
// BOKK TV — Système de Design Nuvio (Dark Cinema + Glassmorphism)
// Tokens, 12 Thèmes prédéfinis, Mode AMOLED, Typographie & Rayons
// ═══════════════════════════════════════════════════════════════

import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type NuvioThemeKey =
  | 'white'
  | 'gold'
  | 'jade'
  | 'roseGold'
  | 'arcticBlue'
  | 'graphite'
  | 'crimson'
  | 'ocean'
  | 'violet'
  | 'emerald'
  | 'amber'
  | 'rose';

export interface NuvioThemePreset {
  key: NuvioThemeKey;
  label: string;
  background: string;
  surface: string;
  surfaceCard: string;
  accent: string;
  onAccent: string;
  accentStrong: string;
  focusRing: string;
  focusBackground: string;
}

export const NUVIO_THEMES: Record<NuvioThemeKey, NuvioThemePreset> = {
  white: {
    key: 'white',
    label: 'BOKK Dark',
    background: '#0F0F0F',
    surface: '#181818',
    surfaceCard: '#212121',
    accent: '#F1F1F1',
    onAccent: '#0F0F0F',
    accentStrong: '#FFFFFF',
    focusRing: '#F1F1F1',
    focusBackground: '#383838',
  },
  gold: {
    key: 'gold',
    label: 'Gold',
    background: '#0F0E0B',
    surface: '#191712',
    surfaceCard: '#232018',
    accent: '#E8A91C',
    onAccent: '#0F0F0F',
    accentStrong: '#9A6200',
    focusRing: '#FFD45C',
    focusBackground: '#3D2D1A',
  },
  jade: {
    key: 'jade',
    label: 'Jade',
    background: '#0B0F0D',
    surface: '#141B17',
    surfaceCard: '#1C2620',
    accent: '#22D37C',
    onAccent: '#0F0F0F',
    accentStrong: '#0BBF9A',
    focusRing: '#7BF08D',
    focusBackground: '#1B3A2C',
  },
  roseGold: {
    key: 'roseGold',
    label: 'RoseGold',
    background: '#100C0F',
    surface: '#1B1519',
    surfaceCard: '#251D22',
    accent: '#EC70A9',
    onAccent: '#0F0F0F',
    accentStrong: '#B75AFF',
    focusRing: '#FFB37A',
    focusBackground: '#3C2233',
  },
  arcticBlue: {
    key: 'arcticBlue',
    label: 'ArcticBlue',
    background: '#0B0E14',
    surface: '#141923',
    surfaceCard: '#1D2432',
    accent: '#3EA6FF',
    onAccent: '#0F0F0F',
    accentStrong: '#247BDB',
    focusRing: '#82C6FF',
    focusBackground: '#1B2D47',
  },
  graphite: {
    key: 'graphite',
    label: 'Graphite',
    background: '#0C0D0F',
    surface: '#17191D',
    surfaceCard: '#22252B',
    accent: '#D0D6DE',
    onAccent: '#0F0F0F',
    accentStrong: '#8E97A4',
    focusRing: '#F3F5F7',
    focusBackground: '#32363E',
  },
  crimson: {
    key: 'crimson',
    label: 'Crimson',
    background: '#0F0F0F',
    surface: '#191919',
    surfaceCard: '#231C1C',
    accent: '#E50914',
    onAccent: '#FFFFFF',
    accentStrong: '#B80710',
    focusRing: '#FFFFFF',
    focusBackground: '#3A1F20',
  },
  ocean: {
    key: 'ocean',
    label: 'Ocean',
    background: '#0D0D0F',
    surface: '#1A1A1E',
    surfaceCard: '#1A1F24',
    accent: '#1E88E5',
    onAccent: '#FFFFFF',
    accentStrong: '#1565C0',
    focusRing: '#42A5F5',
    focusBackground: '#1A2D3D',
  },
  violet: {
    key: 'violet',
    label: 'Violet',
    background: '#0D0D0F',
    surface: '#1A1A1E',
    surfaceCard: '#1F1A24',
    accent: '#8E24AA',
    onAccent: '#FFFFFF',
    accentStrong: '#6A1B9A',
    focusRing: '#AB47BC',
    focusBackground: '#2D1A3D',
  },
  emerald: {
    key: 'emerald',
    label: 'Emerald',
    background: '#0D0D0F',
    surface: '#1A1A1A',
    surfaceCard: '#1A241A',
    accent: '#43A047',
    onAccent: '#FFFFFF',
    accentStrong: '#2E7D32',
    focusRing: '#66BB6A',
    focusBackground: '#1A3D1E',
  },
  amber: {
    key: 'amber',
    label: 'Amber',
    background: '#0F0D0D',
    surface: '#1E1A1A',
    surfaceCard: '#24201A',
    accent: '#FB8C00',
    onAccent: '#111111',
    accentStrong: '#EF6C00',
    focusRing: '#FFA726',
    focusBackground: '#3D2D1A',
  },
  rose: {
    key: 'rose',
    label: 'Rose',
    background: '#0D0D0F',
    surface: '#1A1A1A',
    surfaceCard: '#241A1F',
    accent: '#D81B60',
    onAccent: '#FFFFFF',
    accentStrong: '#C2185B',
    focusRing: '#EC407A',
    focusBackground: '#3D1A2D',
  },
};

export const NUVIO_THEME_LIST: NuvioThemePreset[] = Object.values(NUVIO_THEMES);

export const NUVIO_TOKENS = {
  // Neutres & Textes (Matte YouTube TV Cinema)
  textPrimary: '#F1F1F1',
  textSecondary: '#AAAAAA',
  textMuted: '#888888',
  textDisabled: 'rgba(170, 170, 170, 0.42)',
  textInverse: '#0F0F0F',
  borderDefault: '#2B2B2B',
  borderSubtle: 'rgba(255, 255, 255, 0.07)',
  borderStrong: '#404040',
  backgroundAmoled: '#000000',
  brandRed: '#E50914',
  surfaceControl: '#2A2A2A',
  surfaceControlHover: '#383838',

  // Couleurs sémantiques & Lecteur
  success: '#34A853',
  warning: '#FABB05',
  danger: '#EA4335',
  onError: '#FFFFFF',
  info: '#3EA6FF',
  parentalGuide: '#5D1F1F',
  playerControlsBackground: 'rgba(15, 15, 15, 0.88)',
  playerTimelineTrack: 'rgba(255, 255, 255, 0.28)',
  playerSubtitlePreview: 'rgba(0, 0, 0, 0.65)',
  shimmer: 'rgba(255, 255, 255, 0.10)',
  skeleton: 'rgba(255, 255, 255, 0.06)',

  // États d'interaction
  hover: 'rgba(255, 255, 255, 0.08)',
  pressed: 'rgba(255, 255, 255, 0.14)',
  selected: 'rgba(255, 255, 255, 0.16)',
  scrimLight: 'rgba(0, 0, 0, 0.40)',
  scrimMedium: 'rgba(0, 0, 0, 0.65)',
  scrimStrong: 'rgba(0, 0, 0, 0.86)',

  // Surfaces unies
  glassSurface: '#141414',
  glassSurfaceSolid: '#141414',
  glassBorderTop: 'rgba(255, 255, 255, 0.08)',
  glassBorderBottom: 'rgba(255, 255, 255, 0.04)',
  depthBorderTop: 'transparent',
  depthSheenTop: 'transparent',

  // Fond uni neutre (plus de dégradé)
  diagonalGradient: ['#0F0F0F', '#0F0F0F'] as const,

  // Rayons rectangles arrondis (style YouTube TV)
  radius: {
    poster: 10,
    compactCard: 10,
    button: 10,
    navItem: 10,
    card: 12,
    sheet: 14,
    playerPanel: 14,
    dialog: 14,
    pill: 10,
  },

  // Espacements
  spacing: {
    screenHorizontal: 16,
    screenTop: 10,
    screenBottom: 18,
    sectionGap: 24,
    listGap: 12,
    railGap: 12,
    cardPadding: 18,
    compactPadding: 14,
    dialogPadding: 20,
    controlGap: 8,
  },

  // Typographie (JetBrains Sans / géométrique sans-serif)
  type: {
    displayMd: { fontSize: 48, lineHeight: 52, fontWeight: '700' as const, letterSpacing: 0 },
    displayLarge: { fontSize: 38, lineHeight: 42, fontWeight: '700' as const, letterSpacing: -1.2 },
    displaySm: { fontSize: 32, lineHeight: 36, fontWeight: '700' as const, letterSpacing: 0 },
    titleLg: { fontSize: 28, lineHeight: 32, fontWeight: '600' as const, letterSpacing: 0 },
    headlineLarge: { fontSize: 26, lineHeight: 30, fontWeight: '600' as const, letterSpacing: -0.8 },
    titleMd: { fontSize: 22, lineHeight: 26, fontWeight: '600' as const, letterSpacing: 0 },
    titleLarge: { fontSize: 18, lineHeight: 23, fontWeight: '600' as const, letterSpacing: 0 },
    titleMedium: { fontSize: 16, lineHeight: 21, fontWeight: '600' as const, letterSpacing: 0 },
    bodyLarge: { fontSize: 15, lineHeight: 22, fontWeight: '400' as const, letterSpacing: 0 },
    bodyMedium: { fontSize: 14, lineHeight: 20, fontWeight: '400' as const, letterSpacing: 0 },
    bodySm: { fontSize: 13, lineHeight: 18, fontWeight: '400' as const, letterSpacing: 0 },
    labelMedium: { fontSize: 12, lineHeight: 15, fontWeight: '600' as const, letterSpacing: 0.8 },
    labelXs: { fontSize: 11, lineHeight: 14, fontWeight: '600' as const, letterSpacing: 0 },
  },
};

export function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '#F5F5F5').replace('#', '');
  if (clean.length !== 6) return `rgba(245, 245, 245, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const STORAGE_THEME_KEY = 'bokk_nuvio_theme_key';
const STORAGE_AMOLED_KEY = 'bokk_nuvio_amoled_mode';

export interface ActiveNuvioTheme extends NuvioThemePreset {
  amoledMode: boolean;
  accentSoft: string;      // accent à 15% (Opacity.selected)
  accentBorder: string;    // accent à 38%
}

interface NuvioThemeContextValue {
  theme: ActiveNuvioTheme;
  themeKey: NuvioThemeKey;
  amoledMode: boolean;
  setThemeKey: (key: NuvioThemeKey) => void;
  setAmoledMode: (enabled: boolean) => void;
}

const defaultTheme: ActiveNuvioTheme = {
  ...NUVIO_THEMES.white,
  amoledMode: false,
  accentSoft: hexToRgba(NUVIO_THEMES.white.accent, 0.15),
  accentBorder: hexToRgba(NUVIO_THEMES.white.accent, 0.38),
};

const NuvioThemeContext = createContext<NuvioThemeContextValue>({
  theme: defaultTheme,
  themeKey: 'white',
  amoledMode: false,
  setThemeKey: () => {},
  setAmoledMode: () => {},
});

export function NuvioThemeProvider({ children }: { children: React.ReactNode }) {
  const [themeKey, setThemeKeyState] = useState<NuvioThemeKey>('white');
  const [amoledMode, setAmoledModeState] = useState<boolean>(false);

  useEffect(() => {
    Promise.all([
      AsyncStorage.getItem(STORAGE_THEME_KEY),
      AsyncStorage.getItem(STORAGE_AMOLED_KEY),
    ])
      .then(([savedKey, savedAmoled]) => {
        if (savedKey && savedKey in NUVIO_THEMES) {
          setThemeKeyState(savedKey as NuvioThemeKey);
        }
        if (savedAmoled === 'true') {
          setAmoledModeState(true);
        }
      })
      .catch(() => {});
  }, []);

  const setThemeKey = useCallback((key: NuvioThemeKey) => {
    setThemeKeyState(key);
    AsyncStorage.setItem(STORAGE_THEME_KEY, key).catch(() => {});
  }, []);

  const setAmoledMode = useCallback((enabled: boolean) => {
    setAmoledModeState(enabled);
    AsyncStorage.setItem(STORAGE_AMOLED_KEY, enabled ? 'true' : 'false').catch(() => {});
  }, []);

  const theme = useMemo<ActiveNuvioTheme>(() => {
    const base = NUVIO_THEMES[themeKey] || NUVIO_THEMES.white;
    return {
      ...base,
      background: amoledMode ? NUVIO_TOKENS.backgroundAmoled : base.background,
      amoledMode,
      accentSoft: hexToRgba(base.accent, 0.15),
      accentBorder: hexToRgba(base.accent, 0.38),
    };
  }, [themeKey, amoledMode]);

  const value = useMemo(
    () => ({ theme, themeKey, amoledMode, setThemeKey, setAmoledMode }),
    [theme, themeKey, amoledMode, setThemeKey, setAmoledMode]
  );

  return <NuvioThemeContext.Provider value={value}>{children}</NuvioThemeContext.Provider>;
}

export function useNuvioTheme() {
  return useContext(NuvioThemeContext);
}

