export type PaletteId = 'classic' | 'sakura' | 'shu' | 'ai' | 'matcha';
export type ThemeMode = 'auto' | 'light' | 'dark';

export interface PaletteMeta {
  v: PaletteId;
  name: string;
  ja: string;
  a: string;
  b: string;
  meta: string;
}

export const PALETTES: PaletteMeta[] = [
  { v: 'classic', name: 'Classic', ja: '橙', a: '#d9452b', b: '#c9921b', meta: '#bf3a22' },
  { v: 'sakura', name: 'Sakura', ja: '桜', a: '#7d2e46', b: '#e8a0b4', meta: '#7d2e46' },
  { v: 'shu', name: 'Shu', ja: '朱', a: '#c8102e', b: '#e8705f', meta: '#c8102e' },
  { v: 'ai', name: 'Ai', ja: '藍', a: '#1f3a5f', b: '#c9a227', meta: '#1f3a5f' },
  { v: 'matcha', name: 'Matcha', ja: '抹茶', a: '#55721a', b: '#8b5e3c', meta: '#55721a' },
];

export interface ThemeTokens {
  isDark: boolean;
  bg: string;
  bg2: string;
  surface: string;
  surface2: string;
  ink: string;
  ink2: string;
  muted: string;
  line: string;
  line2: string;
  accent: string;
  accentInk: string;
  accentSoft: string;
  sakura: string;
  rose: string;
  indigo: string;
  indigoSoft: string;
  good: string;
  goodSoft: string;
  bad: string;
  badSoft: string;
  gold: string;
  artGrad: [string, string, string];
  badgeGrad: [string, string];
  cardGrad: [string, string];
  h0: string;
  h1: string;
  h2: string;
  h3: string;
  h4: string;
}

const SHARED_LIGHT = {
  indigo: '#2e4a7d',
  indigoSoft: '#e3e9f5',
  good: '#3f8a3a',
  goodSoft: '#e1f0d9',
  bad: '#c2362a',
  badSoft: '#f9dfdb',
  gold: '#c9921b',
  h0: '#e9e3d5',
  h1: '#c9e3a5',
  h2: '#8fc663',
  h3: '#4f9b3a',
  h4: '#2a6b25',
};

const SHARED_DARK = {
  indigo: '#8ea8e0',
  indigoSoft: '#232c40',
  good: '#6cc35e',
  goodSoft: '#1f3320',
  bad: '#f07a6c',
  badSoft: '#3b2220',
  gold: '#c9921b',
  h0: '#262a31',
  h1: '#0e4429',
  h2: '#006d32',
  h3: '#26a641',
  h4: '#39d353',
};

const PALETTE_LIGHT: Record<PaletteId, Omit<ThemeTokens, 'isDark' | keyof typeof SHARED_LIGHT>> = {
  sakura: {
    bg: '#f8f2f0',
    bg2: '#f1e7e5',
    surface: '#fffcfb',
    surface2: '#faf3f2',
    ink: '#2b2b2b',
    ink2: '#4b4446',
    muted: '#6d6366',
    line: '#ecdedd',
    line2: '#dfcbcc',
    accent: '#7d2e46',
    accentInk: '#ffffff',
    accentSoft: '#f8e3ea',
    sakura: '#e8a0b4',
    rose: '#c25a7a',
    artGrad: ['#9a4560', '#7d2e46', '#5e2034'],
    badgeGrad: ['#e8a0b4', '#7d2e46'],
    cardGrad: ['#c9637f', '#7d2e46'],
  },
  classic: {
    bg: '#f6f1e7',
    bg2: '#efe8da',
    surface: '#fffdf8',
    surface2: '#f8f3ea',
    ink: '#1f1c18',
    ink2: '#4a453d',
    muted: '#6a6458',
    line: '#e4dccb',
    line2: '#d6ccb7',
    accent: '#bf3a22',
    accentInk: '#ffffff',
    accentSoft: '#fbe3dc',
    sakura: '#d9452b',
    rose: '#3f8a3a',
    artGrad: ['#e0603f', '#d9452b', '#b8321f'],
    badgeGrad: ['#c9921b', '#d9452b'],
    cardGrad: ['#e0603f', '#b8321f'],
  },
  shu: {
    bg: '#f6f1e7',
    bg2: '#efe8da',
    surface: '#fffdf8',
    surface2: '#f8f3ea',
    ink: '#1f1c18',
    ink2: '#4a453d',
    muted: '#6a6458',
    line: '#e4dccb',
    line2: '#d6ccb7',
    accent: '#c8102e',
    accentInk: '#ffffff',
    accentSoft: '#fbe0e0',
    sakura: '#e8705f',
    rose: '#c8102e',
    artGrad: ['#d8323f', '#c8102e', '#8e0b20'],
    badgeGrad: ['#e8705f', '#a50d26'],
    cardGrad: ['#dc3545', '#9c0c22'],
  },
  ai: {
    bg: '#f3f4f7',
    bg2: '#e9ecf2',
    surface: '#fdfdfe',
    surface2: '#f5f6f9',
    ink: '#1e2430',
    ink2: '#3f4654',
    muted: '#5f6672',
    line: '#dde2ea',
    line2: '#ccd3de',
    accent: '#1f3a5f',
    accentInk: '#ffffff',
    accentSoft: '#e1e8f2',
    sakura: '#c9a227',
    rose: '#c9a227',
    artGrad: ['#2c4f7c', '#1f3a5f', '#13253f'],
    badgeGrad: ['#c9a227', '#1f3a5f'],
    cardGrad: ['#957414', '#634b08'],
  },
  matcha: {
    bg: '#f4f3ea',
    bg2: '#ebe9db',
    surface: '#fefdf8',
    surface2: '#f7f6ec',
    ink: '#22241c',
    ink2: '#45443a',
    muted: '#636156',
    line: '#e2dfcc',
    line2: '#d3cfb6',
    accent: '#55721a',
    accentInk: '#ffffff',
    accentSoft: '#e6eed3',
    sakura: '#6b8e23',
    rose: '#6b8e23',
    artGrad: ['#6b8e23', '#55721a', '#3b5212'],
    badgeGrad: ['#8b5e3c', '#55721a'],
    cardGrad: ['#8b5e3c', '#5e3d24'],
  },
};

const PALETTE_DARK: Record<PaletteId, Omit<ThemeTokens, 'isDark' | keyof typeof SHARED_DARK>> = {
  sakura: {
    bg: '#171518',
    bg2: '#1d1a1e',
    surface: '#221f23',
    surface2: '#2a262b',
    ink: '#f3ecee',
    ink2: '#d3c8cb',
    muted: '#9a8f93',
    line: '#342f35',
    line2: '#413a42',
    accent: '#e8a0b4',
    accentInk: '#2b2b2b',
    accentSoft: '#3d2731',
    sakura: '#e8a0b4',
    rose: '#e8a0b4',
    artGrad: ['#9a4560', '#7d2e46', '#5e2034'],
    badgeGrad: ['#e8a0b4', '#7d2e46'],
    cardGrad: ['#c9637f', '#7d2e46'],
  },
  classic: {
    bg: '#15161a',
    bg2: '#1b1d22',
    surface: '#1f2127',
    surface2: '#262930',
    ink: '#f1ede4',
    ink2: '#cfc9bd',
    muted: '#a0998c',
    line: '#2f323a',
    line2: '#3b3f48',
    accent: '#ef6a4f',
    accentInk: '#1f1c18',
    accentSoft: '#3a2420',
    sakura: '#ef6a4f',
    rose: '#6cc35e',
    artGrad: ['#e0603f', '#d9452b', '#b8321f'],
    badgeGrad: ['#c9921b', '#d9452b'],
    cardGrad: ['#e0603f', '#b8321f'],
  },
  shu: {
    bg: '#15161a',
    bg2: '#1b1d22',
    surface: '#1f2127',
    surface2: '#262930',
    ink: '#f1ede4',
    ink2: '#cfc9bd',
    muted: '#a0998c',
    line: '#2f323a',
    line2: '#3b3f48',
    accent: '#f2666e',
    accentInk: '#1a1a1a',
    accentSoft: '#3a2022',
    sakura: '#f2666e',
    rose: '#f2666e',
    artGrad: ['#d8323f', '#c8102e', '#8e0b20'],
    badgeGrad: ['#e8705f', '#a50d26'],
    cardGrad: ['#dc3545', '#9c0c22'],
  },
  ai: {
    bg: '#12151b',
    bg2: '#171b22',
    surface: '#1b2029',
    surface2: '#222834',
    ink: '#eef1f6',
    ink2: '#c9d0dc',
    muted: '#8d96a6',
    line: '#2b3240',
    line2: '#374051',
    accent: '#9db8e3',
    accentInk: '#12151b',
    accentSoft: '#1f2a3d',
    sakura: '#d9b84a',
    rose: '#d9b84a',
    artGrad: ['#2c4f7c', '#1f3a5f', '#13253f'],
    badgeGrad: ['#c9a227', '#1f3a5f'],
    cardGrad: ['#957414', '#634b08'],
  },
  matcha: {
    bg: '#141611',
    bg2: '#1a1c16',
    surface: '#1f221b',
    surface2: '#262a21',
    ink: '#eff0e6',
    ink2: '#d0d2c2',
    muted: '#959884',
    line: '#30342a',
    line2: '#3c4134',
    accent: '#a5c46a',
    accentInk: '#141611',
    accentSoft: '#26301a',
    sakura: '#a5c46a',
    rose: '#a5c46a',
    artGrad: ['#6b8e23', '#55721a', '#3b5212'],
    badgeGrad: ['#8b5e3c', '#55721a'],
    cardGrad: ['#8b5e3c', '#5e3d24'],
  },
};

export function getThemeTokens(palette: PaletteId, isDark: boolean): ThemeTokens {
  const p = PALETTES.some((x) => x.v === palette) ? palette : 'classic';
  if (isDark) {
    return { isDark: true, ...SHARED_DARK, ...PALETTE_DARK[p] };
  }
  return { isDark: false, ...SHARED_LIGHT, ...PALETTE_LIGHT[p] };
}
