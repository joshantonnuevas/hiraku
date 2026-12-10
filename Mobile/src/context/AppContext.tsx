import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { useColorScheme, View, Text, StyleSheet, Animated } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getBackend, Backend } from '../services/backend';
import { getLocale, Lang, translate } from '../i18n';
import { getThemeTokens, PaletteId, ThemeMode, ThemeTokens } from '../constants/palettes';
import { FlashcardConfig, KanjiConfig, User, WriteConfig } from '../types/hiraku';
import { KANJI_CATEGORIES } from '../data/kanji';
import { ParsedQuiz } from '../services/quizParser';

export interface PendingCardSession {
  type: 'cards';
  kind?: 'kanji';
  source: 'kana' | 'kanji' | 'weak' | 'missed';
  options: Record<string, any>;
  timer: number;
  mode: string;
  label: string;
}

export interface PendingWriteSession {
  type: 'write';
  chars: string[];
  mode: 'trace' | 'memory';
  label: string;
}

export type PendingSession = PendingCardSession | PendingWriteSession | null;

const DEFAULT_CONFIG: FlashcardConfig = {
  script: 'hiragana',
  dakuten: false,
  handakuten: false,
  yoon: false,
  timer: 0,
  count: 20,
  mode: 'type',
};

const DEFAULT_KANJI: KanjiConfig = {
  cats: KANJI_CATEGORIES.map((c) => c.id),
  mode: 'type',
  timer: 0,
  count: 20,
};

const DEFAULT_WRITE: WriteConfig = {
  script: 'hiragana',
  set: 'basic',
  mode: 'trace',
  order: 'order',
  count: 10,
};

interface AppContextValue {
  be: Backend;
  me: User | null;
  booting: boolean;
  setMe: (u: User | null) => void;
  refreshMe: () => Promise<User | null>;
  logout: () => Promise<void>;

  lang: Lang;
  setLang: (l: Lang) => void;
  t: (s: string, vars?: Record<string, string | number>) => string;
  locale: string;

  themeMode: ThemeMode;
  setThemeMode: (m: ThemeMode) => void;
  palette: PaletteId;
  setPalette: (p: PaletteId, syncAccount?: boolean) => void;
  tokens: ThemeTokens;

  toast: (msg: string, kind?: 'info' | 'good' | 'bad') => void;

  config: FlashcardConfig;
  setConfig: (c: FlashcardConfig) => void;
  kconfig: KanjiConfig;
  setKconfig: (c: KanjiConfig) => void;
  wconfig: WriteConfig;
  setWconfig: (c: WriteConfig) => void;

  pending: PendingSession;
  setPending: (p: PendingSession) => void;
  pendingQuizImport: { quiz: ParsedQuiz; errors: any[] } | null;
  setPendingQuizImport: (q: { quiz: ParsedQuiz; errors: any[] } | null) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const sysScheme = useColorScheme();
  const be = useMemo(() => getBackend(), []);

  const [me, setMe] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [lang, setLangState] = useState<Lang>('en');
  const [themeMode, setThemeModeState] = useState<ThemeMode>('auto');
  const [palette, setPaletteState] = useState<PaletteId>('classic');

  const [config, setConfigState] = useState<FlashcardConfig>(DEFAULT_CONFIG);
  const [kconfig, setKconfigState] = useState<KanjiConfig>(DEFAULT_KANJI);
  const [wconfig, setWconfigState] = useState<WriteConfig>(DEFAULT_WRITE);

  const [pending, setPending] = useState<PendingSession>(null);
  const [pendingQuizImport, setPendingQuizImport] = useState<{ quiz: ParsedQuiz; errors: any[] } | null>(null);

  const [toastState, setToastState] = useState<{ msg: string; kind: 'info' | 'good' | 'bad' } | null>(null);
  const toastAnim = useMemo(() => new Animated.Value(0), []);

  const toast = useCallback(
    (msg: string, kind: 'info' | 'good' | 'bad' = 'info') => {
      setToastState({ msg, kind });
      toastAnim.setValue(0);
      Animated.sequence([
        Animated.timing(toastAnim, { toValue: 1, duration: 180, useNativeDriver: true }),
        Animated.delay(2400),
        Animated.timing(toastAnim, { toValue: 0, duration: 200, useNativeDriver: true }),
      ]).start(() => {
        setToastState((cur) => (cur?.msg === msg ? null : cur));
      });
    },
    [toastAnim]
  );

  useEffect(() => {
    (async () => {
      try {
        const [savedLang, savedTheme, savedPal, savedCfg, savedKcfg, savedWcfg, user] = await Promise.all([
          AsyncStorage.getItem('hiraku-lang'),
          AsyncStorage.getItem('hiraku-theme'),
          AsyncStorage.getItem('hiraku-palette'),
          AsyncStorage.getItem('hiraku-config'),
          AsyncStorage.getItem('hiraku-kanji'),
          AsyncStorage.getItem('hiraku-write'),
          be.me().catch(() => null),
        ]);
        if (savedLang === 'en' || savedLang === 'ja') setLangState(savedLang);
        if (savedTheme === 'auto' || savedTheme === 'light' || savedTheme === 'dark') setThemeModeState(savedTheme);
        if (savedPal && ['classic', 'sakura', 'shu', 'ai', 'matcha'].includes(savedPal)) {
          setPaletteState(savedPal as PaletteId);
        }
        if (savedCfg) setConfigState({ ...DEFAULT_CONFIG, ...JSON.parse(savedCfg) });
        if (savedKcfg) {
          const parsed = { ...DEFAULT_KANJI, ...JSON.parse(savedKcfg) };
          parsed.cats = (parsed.cats || []).filter((id: string) => KANJI_CATEGORIES.some((c) => c.id === id));
          if (!parsed.cats.length) parsed.cats = DEFAULT_KANJI.cats;
          setKconfigState(parsed);
        }
        if (savedWcfg) setWconfigState({ ...DEFAULT_WRITE, ...JSON.parse(savedWcfg) });
        setMe(user);
        if (user?.palette && ['classic', 'sakura', 'shu', 'ai', 'matcha'].includes(user.palette)) {
          setPaletteState(user.palette as PaletteId);
        }
      } finally {
        setBooting(false);
      }
    })();

    return be.onSignedOut(() => {
      setMe(null);
    });
  }, [be]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    AsyncStorage.setItem('hiraku-lang', l).catch(() => {});
  }, []);

  const setThemeMode = useCallback((m: ThemeMode) => {
    setThemeModeState(m);
    AsyncStorage.setItem('hiraku-theme', m).catch(() => {});
  }, []);

  const setPalette = useCallback(
    (p: PaletteId, syncAccount = true) => {
      setPaletteState(p);
      AsyncStorage.setItem('hiraku-palette', p).catch(() => {});
      if (syncAccount && me) {
        be.updateProfile({ palette: p })
          .then((u) => setMe(u))
          .catch(() => {});
      }
    },
    [be, me]
  );

  const setConfig = useCallback((c: FlashcardConfig) => {
    setConfigState(c);
    AsyncStorage.setItem('hiraku-config', JSON.stringify(c)).catch(() => {});
  }, []);

  const setKconfig = useCallback((c: KanjiConfig) => {
    setKconfigState(c);
    AsyncStorage.setItem('hiraku-kanji', JSON.stringify(c)).catch(() => {});
  }, []);

  const setWconfig = useCallback((c: WriteConfig) => {
    setWconfigState(c);
    AsyncStorage.setItem('hiraku-write', JSON.stringify(c)).catch(() => {});
  }, []);

  const refreshMe = useCallback(async () => {
    const u = await be.me();
    setMe(u);
    return u;
  }, [be]);

  const t = useCallback((s: string, vars?: Record<string, string | number>) => translate(lang, s, vars), [lang]);
  const locale = getLocale(lang);

  const logout = useCallback(async () => {
    await be.signOut().catch(() => {});
    setMe(null);
    toast(translate(lang, 'Logged out. またね!'));
  }, [be, lang, toast]);

  const isDark = themeMode === 'dark' || (themeMode === 'auto' && sysScheme === 'dark');
  const tokens = useMemo(() => getThemeTokens(palette, isDark), [palette, isDark]);

  const value: AppContextValue = {
    be,
    me,
    booting,
    setMe,
    refreshMe,
    logout,
    lang,
    setLang,
    t,
    locale,
    themeMode,
    setThemeMode,
    palette,
    setPalette,
    tokens,
    toast,
    config,
    setConfig,
    kconfig,
    setKconfig,
    wconfig,
    setWconfig,
    pending,
    setPending,
    pendingQuizImport,
    setPendingQuizImport,
  };

  return (
    <AppContext.Provider value={value}>
      {children}
      {toastState && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.toast,
            {
              backgroundColor:
                toastState.kind === 'good'
                  ? tokens.good
                  : toastState.kind === 'bad'
                  ? tokens.bad
                  : tokens.ink,
              opacity: toastAnim,
              transform: [
                {
                  translateY: toastAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [16, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <Text style={[styles.toastText, { color: toastState.kind === 'info' ? tokens.bg : '#fff' }]}>
            {toastState.msg}
          </Text>
        </Animated.View>
      )}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    bottom: 88,
    left: 20,
    right: 20,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 14,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
    zIndex: 999,
  },
  toastText: {
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
});
