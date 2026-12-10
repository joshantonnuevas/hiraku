import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Rect, Path } from 'react-native-svg';
import { useApp } from '../../context/AppContext';
import { TopBar } from '../../components/hiraku/TopBar';
import { GoalRing } from '../../components/hiraku/GoalRing';
import { WeekBars } from '../../components/hiraku/WeekBars';
import { Avatar } from '../../components/hiraku/Avatar';
import { ALL_HIRAGANA, buildDeck, kanaToRomaji, toKata } from '../../data/kana';
import { buildKanjiDeck, KANJI_CATEGORIES } from '../../data/kanji';
import { STROKES } from '../../data/strokes';
import {
  allWords,
  CHALLENGES,
  ChallengeId,
  charInfo,
  dateKey,
  greeting,
  KANJI_CHARS,
  level,
  levelTitleKey,
  seeded,
  shuffle,
  streaks,
  tipOfDay,
  weakKana,
} from '../../utils/hiraku';
import { LeaderboardData } from '../../types/hiraku';

export default function LearnScreen() {
  const {
    be,
    me,
    tokens,
    t,
    toast,
    config,
    setConfig,
    kconfig,
    setKconfig,
    wconfig,
    setWconfig,
    setPending,
  } = useApp();
  const router = useRouter();

  const [practiceTab, setPracticeTab] = useState<'cards' | 'kanji' | 'write'>('cards');
  const [wotdOpen, setWotdOpen] = useState(false);
  const [boardPeriod, setBoardPeriod] = useState<'week' | 'all'>('week');
  const [board, setBoard] = useState<LeaderboardData | null>(null);
  const [boardErr, setBoardErr] = useState(false);

  // Writing demo animation state
  const [demoIdx, setDemoIdx] = useState(0);
  const [demoStroke, setDemoStroke] = useState(0);

  useEffect(() => {
    AsyncStorage.getItem('hiraku-practice-tab').then((v) => {
      if (v === 'cards' || v === 'kanji' || v === 'write') setPracticeTab(v);
    });
    AsyncStorage.getItem('hiraku-board').then((v) => {
      if (v === 'week' || v === 'all') setBoardPeriod(v);
    });
  }, []);

  const loadBoard = (period: 'week' | 'all') => {
    setBoardErr(false);
    be.leaderboard(period)
      .then((d) => setBoard(d))
      .catch(() => setBoardErr(true));
  };

  useEffect(() => {
    if (me) loadBoard(boardPeriod);
  }, [me, boardPeriod]);

  const writeChars = useMemo(() => {
    if (wconfig.script === 'kanji') return KANJI_CHARS;
    const kana = ALL_HIRAGANA.filter((k) => !k.yoon && (wconfig.set === 'all' || k.group === 'basic')).map(
      (k) => k.kana
    );
    return wconfig.script === 'katakana' ? kana.map(toKata) : kana;
  }, [wconfig]);

  const demoSamples = useMemo(() => {
    const step = Math.max(1, Math.floor(writeChars.length / 8));
    return writeChars.filter((_, i) => i % step === 0).slice(0, 8);
  }, [writeChars]);

  useEffect(() => {
    if (practiceTab !== 'write' || !demoSamples.length) return;
    const ch = demoSamples[demoIdx % demoSamples.length];
    const st = STROKES[ch];
    if (!st) return;
    setDemoStroke(0);
    let s = 0;
    const iv = setInterval(() => {
      s++;
      if (s <= st.s.length) {
        setDemoStroke(s);
      } else if (s > st.s.length + 2) {
        setDemoIdx((x) => (x + 1) % demoSamples.length);
      }
    }, 450);
    return () => clearInterval(iv);
  }, [practiceTab, demoIdx, demoSamples]);

  if (!me) return null;

  const s = streaks(me.activity);
  const todayCount = me.activity[dateKey()] || 0;
  const goalPct = me.dailyGoal > 0 ? Math.min(1, todayCount / me.dailyGoal) : 0;
  const lv = level(me.xp);
  const [gJp, gRo, gEn] = greeting();
  const words = allWords();
  const wotd = words[Math.floor(seeded('wotd' + dateKey())() * words.length)];
  const weak = weakKana(me.kanaStats);
  const dailyDone = me.history.some((h) => h.challengeId === 'daily' && h.date === dateKey());
  const tip = tipOfDay();

  let sub: string;
  if (!me.stats.sessions) {
    sub = t('Pick a script below and flip your first flashcards. Every card counts toward your streak.');
  } else if (goalPct >= 1) {
    sub = t('Daily goal reached. すごい! Anything more today is a bonus.');
  } else if (!s.practicedToday && s.current > 0) {
    sub = t('Your {n}-day streak is waiting. A few cards today keeps it alive.', { n: s.current });
  } else {
    const rem = Math.max(0, me.dailyGoal - todayCount);
    sub = t(rem === 1 ? "{n} more review to hit today's goal." : "{n} more reviews to hit today's goal.", { n: rem });
  }

  const deck = buildDeck(config);
  const deckPreview = shuffle(deck, seeded(JSON.stringify(config))).slice(0, 12);
  const kanjiDeck = buildKanjiDeck(kconfig.cats);

  const startKana = () => {
    const names = {
      hiragana: t('Hiragana'),
      katakana: t('Katakana'),
      both: t('Hiragana + Katakana'),
    };
    const extras = [config.dakuten && 'Dakuten', config.handakuten && 'Handakuten', config.yoon && 'Combinations']
      .filter(Boolean)
      .map((x) => t(x as string));
    setPending({
      type: 'cards',
      source: 'kana',
      options: {
        script: config.script,
        dakuten: !!config.dakuten,
        handakuten: !!config.handakuten,
        yoon: !!config.yoon,
        count: String(config.count),
      },
      timer: config.timer,
      mode: config.mode,
      label: names[config.script] + (extras.length ? ` + ${extras.join(t(', '))}` : ''),
    });
    router.push('/flashcards');
  };

  const startKanji = () => {
    const allCats = kconfig.cats.length === KANJI_CATEGORIES.length;
    const names = KANJI_CATEGORIES.filter((c) => kconfig.cats.includes(c.id)).map((c) => t(c.name));
    setPending({
      type: 'cards',
      kind: 'kanji',
      source: 'kanji',
      options: { cats: kconfig.cats, count: String(kconfig.count) },
      timer: kconfig.timer,
      mode: kconfig.mode,
      label: t('N5 Kanji') + (allCats ? '' : ` · ${names.join(t(', '))}`),
    });
    router.push('/flashcards');
  };

  const startWrite = () => {
    let chars = [...writeChars];
    if (wconfig.order === 'shuffle') chars = shuffle(chars);
    chars = chars.slice(0, wconfig.count);
    const names = { hiragana: 'Hiragana', katakana: 'Katakana', kanji: 'N5 Kanji' };
    setPending({
      type: 'write',
      chars,
      mode: wconfig.mode,
      label: `${t('Writing')} · ${t(names[wconfig.script])}`,
    });
    router.push('/write');
  };

  const demoChar = demoSamples[demoIdx % Math.max(1, demoSamples.length)];
  const demoSt = demoChar ? STROKES[demoChar] : null;
  const demoInfo = demoChar ? charInfo(demoChar) : null;

  const HELP_MAP: Record<string, string> = {
    type: 'Type how the word is read, in romaji or kana. 四 accepts yon, shi, よん or し.',
    meaning: 'Type the English meaning. Any listed meaning counts.',
    flip: 'Flip the card and mark whether you knew it.',
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg }} edges={['top']}>
      <TopBar />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Hero */}
        <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
          <Text style={[styles.eyebrow, { color: tokens.accent }]}>
            {gJp} · {gRo}
          </Text>
          <Text style={[styles.heroTitle, { color: tokens.ink }]}>
            {t('{greet}, {name}', { greet: t(gEn), name: me.displayName })}
          </Text>
          <Text style={[styles.lead, { color: tokens.ink2 }]}>{sub}</Text>

          <View style={styles.heroStatsRow}>
            <GoalRing todayCount={todayCount} dailyGoal={me.dailyGoal} />
            <View style={styles.miniStats}>
              <View style={[styles.miniStatBox, { backgroundColor: tokens.surface2 }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Ionicons name="flame" size={18} color={tokens.accent} />
                  <Text style={[styles.miniBig, { color: tokens.ink }]}>{s.current}</Text>
                </View>
                <Text style={[styles.miniLbl, { color: tokens.muted }]}>{t('Day Streak')}</Text>
              </View>
              <View style={[styles.miniStatBox, { backgroundColor: tokens.surface2 }]}>
                <Text style={[styles.miniBig, { color: tokens.ink }]}>Lv {lv.n}</Text>
                <Text style={[styles.miniLbl, { color: tokens.muted }]}>{t(levelTitleKey(lv.n))}</Text>
                <View style={[styles.lvBar, { backgroundColor: tokens.line2 }]}>
                  <View
                    style={[
                      styles.lvFill,
                      { backgroundColor: tokens.accent, width: `${Math.round((lv.into / lv.need) * 100)}%` },
                    ]}
                  />
                </View>
              </View>
            </View>
          </View>

          <View style={[styles.tipBox, { backgroundColor: tokens.surface2, borderColor: tokens.line }]}>
            <Ionicons name="bulb-outline" size={18} color={tokens.accent} style={{ marginTop: 2 }} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.tipTitle, { color: tokens.ink }]}>
                {t('Tip of the Day')} · {t(tip[0])}
              </Text>
              <Text style={[styles.tipDesc, { color: tokens.muted }]}>{t(tip[1])}</Text>
            </View>
          </View>
        </View>

        {/* Practice Panel */}
        <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
          <View style={[styles.ptabs, { backgroundColor: tokens.surface2 }]}>
            {(
              [
                ['cards', 'あ', 'Kana'],
                ['kanji', '漢', 'Kanji'],
                ['write', '書', 'Writing'],
              ] as const
            ).map(([tabKey, glyph, lbl]) => {
              const on = practiceTab === tabKey;
              return (
                <TouchableOpacity
                  key={tabKey}
                  style={[styles.ptabBtn, on && { backgroundColor: tokens.surface, borderColor: tokens.line2, borderWidth: 1 }]}
                  onPress={() => {
                    setPracticeTab(tabKey);
                    AsyncStorage.setItem('hiraku-practice-tab', tabKey).catch(() => {});
                  }}
                >
                  <Text style={{ fontSize: 15, fontWeight: '800', color: on ? tokens.accent : tokens.muted }}>
                    {glyph}
                  </Text>
                  <Text style={{ fontSize: 13, fontWeight: '800', color: on ? tokens.ink : tokens.muted }}>
                    {t(lbl)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {practiceTab === 'cards' && (
            <View style={styles.tabBody}>
              <View style={styles.panelHead}>
                <Text style={[styles.h2, { color: tokens.ink }]}>{t('Flashcards')}</Text>
                <Text style={[styles.mutedSm, { color: tokens.muted }]}>
                  {t('{n} characters in deck', { n: deck.length })}
                </Text>
              </View>

              <Text style={[styles.optLabel, { color: tokens.ink2 }]}>{t('Characters')}</Text>
              <View style={[styles.segRow, { backgroundColor: tokens.surface2 }]}>
                {(
                  [
                    ['hiragana', 'あ', 'Hiragana'],
                    ['katakana', 'ア', 'Katakana'],
                    ['both', 'あア', 'Both'],
                  ] as const
                ).map(([v, g, l]) => {
                  const on = config.script === v;
                  return (
                    <TouchableOpacity
                      key={v}
                      style={[styles.segBtn, on && { backgroundColor: tokens.accent }]}
                      onPress={() => setConfig({ ...config, script: v })}
                    >
                      <Text style={[styles.segBtnTxt, { color: on ? tokens.accentInk : tokens.ink }]}>
                        {g} {t(l)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={[styles.optLabel, { color: tokens.ink2 }]}>{t('Include')}</Text>
              <View style={styles.toggleRow}>
                {(
                  [
                    ['dakuten', 'が', 'Dakuten', '゛ g z d b'],
                    ['handakuten', 'ぱ', 'Handakuten', '゜ p'],
                    ['yoon', 'きゃ', 'Combinations', 'kya, sho…'],
                  ] as const
                ).map(([k, g, l, subTxt]) => {
                  const on = config[k];
                  return (
                    <TouchableOpacity
                      key={k}
                      style={[
                        styles.toggleCard,
                        {
                          backgroundColor: on ? tokens.accentSoft : tokens.surface2,
                          borderColor: on ? tokens.accent : tokens.line2,
                        },
                      ]}
                      onPress={() => setConfig({ ...config, [k]: !on })}
                    >
                      <Text style={{ fontSize: 18, fontWeight: '800', color: on ? tokens.accent : tokens.ink }}>{g}</Text>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.ink }}>{t(l)}</Text>
                      <Text style={{ fontSize: 10, color: tokens.muted }}>{subTxt}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={styles.splitRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.optLabel, { color: tokens.ink2 }]}>{t('Timer per Card')}</Text>
                  <View style={[styles.segRow, { backgroundColor: tokens.surface2 }]}>
                    {[0, 3, 5, 10].map((v) => {
                      const on = config.timer === v;
                      return (
                        <TouchableOpacity
                          key={v}
                          style={[styles.segBtn, on && { backgroundColor: tokens.accent }]}
                          onPress={() => setConfig({ ...config, timer: v })}
                        >
                          <Text style={[styles.segBtnTxt, { color: on ? tokens.accentInk : tokens.ink }]}>
                            {v === 0 ? t('Off') : t('{s}s', { s: v })}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              </View>

              <Text style={[styles.optLabel, { color: tokens.ink2 }]}>{t('Cards')}</Text>
              <View style={[styles.segRow, { backgroundColor: tokens.surface2 }]}>
                {[10, 20, 50, 999].map((v) => {
                  const on = config.count === v;
                  return (
                    <TouchableOpacity
                      key={v}
                      style={[styles.segBtn, on && { backgroundColor: tokens.accent }]}
                      onPress={() => setConfig({ ...config, count: v })}
                    >
                      <Text style={[styles.segBtnTxt, { color: on ? tokens.accentInk : tokens.ink }]}>
                        {v === 999 ? t('All') : v}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={[styles.optLabel, { color: tokens.ink2 }]}>{t('Answer Style')}</Text>
              <View style={[styles.segRow, { backgroundColor: tokens.surface2 }]}>
                {(
                  [
                    ['type', 'Type the Reading'],
                    ['flip', 'Flip & Self-Check'],
                  ] as const
                ).map(([v, l]) => {
                  const on = config.mode === v;
                  return (
                    <TouchableOpacity
                      key={v}
                      style={[styles.segBtn, on && { backgroundColor: tokens.accent }]}
                      onPress={() => setConfig({ ...config, mode: v })}
                    >
                      <Text style={[styles.segBtnTxt, { color: on ? tokens.accentInk : tokens.ink }]}>{t(l)}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={styles.previewRow}>
                {deckPreview.map((k, idx) => (
                  <View key={`${k.kana}-${idx}`} style={[styles.previewChip, { backgroundColor: tokens.surface2 }]}>
                    <Text style={{ fontSize: 15, fontWeight: '700', color: tokens.ink }}>{k.kana}</Text>
                  </View>
                ))}
              </View>

              <TouchableOpacity style={[styles.primaryBtn, { backgroundColor: tokens.accent }]} onPress={startKana}>
                <Text style={[styles.primaryBtnTxt, { color: tokens.accentInk }]}>{t('Start Flashcards →')}</Text>
              </TouchableOpacity>
            </View>
          )}

          {practiceTab === 'kanji' && (
            <View style={styles.tabBody}>
              <View style={styles.panelHead}>
                <Text style={[styles.h2, { color: tokens.ink }]}>{t('N5 Kanji Vocabulary')} 漢字</Text>
                <Text style={[styles.mutedSm, { color: tokens.muted }]}>
                  {t('{n} words selected', { n: kanjiDeck.length })}
                </Text>
              </View>
              <Text style={[styles.mutedSm, { color: tokens.muted, marginBottom: 8 }]}>
                {t('Real JLPT N5 words. Read the kanji, then type its reading or its meaning.')}
              </Text>

              <Text style={[styles.optLabel, { color: tokens.ink2 }]}>{t('Topics')}</Text>
              <View style={styles.kanjiCats}>
                {KANJI_CATEGORIES.map((c) => {
                  const on = kconfig.cats.includes(c.id);
                  return (
                    <TouchableOpacity
                      key={c.id}
                      style={[
                        styles.kanjiCatBtn,
                        {
                          backgroundColor: on ? tokens.accentSoft : tokens.surface2,
                          borderColor: on ? tokens.accent : tokens.line2,
                        },
                      ]}
                      onPress={() => {
                        if (on && kconfig.cats.length === 1) {
                          toast(t('Pick at least one topic.'));
                          return;
                        }
                        const nextCats = on
                          ? kconfig.cats.filter((x) => x !== c.id)
                          : KANJI_CATEGORIES.map((x) => x.id).filter((x) => x === c.id || kconfig.cats.includes(x));
                        setKconfig({ ...kconfig, cats: nextCats });
                      }}
                    >
                      <Text style={{ fontSize: 20, fontWeight: '800', color: on ? tokens.accent : tokens.ink }}>
                        {c.icon}
                      </Text>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: tokens.ink }}>{t(c.name)}</Text>
                        <Text style={{ fontSize: 11, color: tokens.muted }} numberOfLines={1}>
                          {c.words.slice(0, 3).map((w) => w[0]).join(' ')} · {c.words.length}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={[styles.optLabel, { color: tokens.ink2 }]}>{t('Answer with')}</Text>
              <View style={[styles.segRow, { backgroundColor: tokens.surface2 }]}>
                {(
                  [
                    ['type', 'Reading'],
                    ['meaning', 'Meaning'],
                    ['flip', 'Flip'],
                  ] as const
                ).map(([v, l]) => {
                  const on = kconfig.mode === v;
                  return (
                    <TouchableOpacity
                      key={v}
                      style={[styles.segBtn, on && { backgroundColor: tokens.accent }]}
                      onPress={() => setKconfig({ ...kconfig, mode: v })}
                    >
                      <Text style={[styles.segBtnTxt, { color: on ? tokens.accentInk : tokens.ink }]}>{t(l)}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text style={[styles.mutedSm, { color: tokens.muted, marginTop: 4 }]}>{t(HELP_MAP[kconfig.mode])}</Text>

              <View style={styles.splitRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.optLabel, { color: tokens.ink2 }]}>{t('Timer per Card')}</Text>
                  <View style={[styles.segRow, { backgroundColor: tokens.surface2 }]}>
                    {[0, 5, 10].map((v) => {
                      const on = kconfig.timer === v;
                      return (
                        <TouchableOpacity
                          key={v}
                          style={[styles.segBtn, on && { backgroundColor: tokens.accent }]}
                          onPress={() => setKconfig({ ...kconfig, timer: v })}
                        >
                          <Text style={[styles.segBtnTxt, { color: on ? tokens.accentInk : tokens.ink }]}>
                            {v === 0 ? t('Off') : t('{s}s', { s: v })}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.optLabel, { color: tokens.ink2 }]}>{t('Cards')}</Text>
                  <View style={[styles.segRow, { backgroundColor: tokens.surface2 }]}>
                    {[10, 20, 999].map((v) => {
                      const on = kconfig.count === v;
                      return (
                        <TouchableOpacity
                          key={v}
                          style={[styles.segBtn, on && { backgroundColor: tokens.accent }]}
                          onPress={() => setKconfig({ ...kconfig, count: v })}
                        >
                          <Text style={[styles.segBtnTxt, { color: on ? tokens.accentInk : tokens.ink }]}>
                            {v === 999 ? t('All') : v}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              </View>

              <TouchableOpacity style={[styles.primaryBtn, { backgroundColor: tokens.accent }]} onPress={startKanji}>
                <Text style={[styles.primaryBtnTxt, { color: tokens.accentInk }]}>
                  {t('Start Kanji Flashcards →')}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {practiceTab === 'write' && (
            <View style={styles.tabBody}>
              <View style={styles.panelHead}>
                <Text style={[styles.h2, { color: tokens.ink }]}>{t('Writing Practice')}</Text>
                <Text style={[styles.mutedSm, { color: tokens.muted }]}>
                  {t('{n} characters', { n: writeChars.length })}
                </Text>
              </View>
              <Text style={[styles.mutedSm, { color: tokens.muted, marginBottom: 8 }]}>
                {t('Draw each character stroke by stroke, in the right order. Study only, no XP.')}
              </Text>

              <Text style={[styles.optLabel, { color: tokens.ink2 }]}>{t('Characters')}</Text>
              <View style={[styles.segRow, { backgroundColor: tokens.surface2 }]}>
                {(
                  [
                    ['hiragana', 'あ', 'Hiragana'],
                    ['katakana', 'ア', 'Katakana'],
                    ['kanji', '漢', 'Kanji'],
                  ] as const
                ).map(([v, g, l]) => {
                  const on = wconfig.script === v;
                  return (
                    <TouchableOpacity
                      key={v}
                      style={[styles.segBtn, on && { backgroundColor: tokens.accent }]}
                      onPress={() => setWconfig({ ...wconfig, script: v })}
                    >
                      <Text style={[styles.segBtnTxt, { color: on ? tokens.accentInk : tokens.ink }]}>
                        {g} {t(l)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={styles.splitRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.optLabel, { color: tokens.ink2 }]}>{t('Mode')}</Text>
                  <View style={[styles.segRow, { backgroundColor: tokens.surface2 }]}>
                    {(
                      [
                        ['trace', 'Trace'],
                        ['memory', 'From Memory'],
                      ] as const
                    ).map(([v, l]) => {
                      const on = wconfig.mode === v;
                      return (
                        <TouchableOpacity
                          key={v}
                          style={[styles.segBtn, on && { backgroundColor: tokens.accent }]}
                          onPress={() => setWconfig({ ...wconfig, mode: v })}
                        >
                          <Text style={[styles.segBtnTxt, { color: on ? tokens.accentInk : tokens.ink }]}>{t(l)}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.optLabel, { color: tokens.ink2 }]}>{t('Order')}</Text>
                  <View style={[styles.segRow, { backgroundColor: tokens.surface2 }]}>
                    {(
                      [
                        ['order', 'In Order'],
                        ['shuffle', 'Shuffled'],
                      ] as const
                    ).map(([v, l]) => {
                      const on = wconfig.order === v;
                      return (
                        <TouchableOpacity
                          key={v}
                          style={[styles.segBtn, on && { backgroundColor: tokens.accent }]}
                          onPress={() => setWconfig({ ...wconfig, order: v })}
                        >
                          <Text style={[styles.segBtnTxt, { color: on ? tokens.accentInk : tokens.ink }]}>{t(l)}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              </View>

              <View style={styles.splitRow}>
                {wconfig.script !== 'kanji' && (
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.optLabel, { color: tokens.ink2 }]}>{t('Include')}</Text>
                    <View style={[styles.segRow, { backgroundColor: tokens.surface2 }]}>
                      {(
                        [
                          ['basic', 'Basic'],
                          ['all', '+ Dakuten'],
                        ] as const
                      ).map(([v, l]) => {
                        const on = wconfig.set === v;
                        return (
                          <TouchableOpacity
                            key={v}
                            style={[styles.segBtn, on && { backgroundColor: tokens.accent }]}
                            onPress={() => setWconfig({ ...wconfig, set: v })}
                          >
                            <Text style={[styles.segBtnTxt, { color: on ? tokens.accentInk : tokens.ink }]}>
                              {t(l)}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={[styles.optLabel, { color: tokens.ink2 }]}>{t('Cards')}</Text>
                  <View style={[styles.segRow, { backgroundColor: tokens.surface2 }]}>
                    {[10, 20, 999].map((v) => {
                      const on = wconfig.count === v;
                      return (
                        <TouchableOpacity
                          key={v}
                          style={[styles.segBtn, on && { backgroundColor: tokens.accent }]}
                          onPress={() => setWconfig({ ...wconfig, count: v })}
                        >
                          <Text style={[styles.segBtnTxt, { color: on ? tokens.accentInk : tokens.ink }]}>
                            {v === 999 ? t('All') : v}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              </View>

              {demoSt && demoInfo && (
                <View style={[styles.demoBox, { backgroundColor: tokens.surface2, borderColor: tokens.line }]}>
                  <Svg width={96} height={96} viewBox="0 0 109 109">
                    <Rect x={1} y={1} width={107} height={107} rx={6} fill="none" stroke={tokens.line2} strokeWidth={1.5} />
                    <Path d="M54.5 4 V105 M4 54.5 H105" stroke={tokens.line} strokeWidth={1} strokeDasharray="3 3" />
                    {demoSt.s.slice(0, demoStroke).map((d, idx) => (
                      <Path
                        key={idx}
                        d={d}
                        fill="none"
                        stroke={tokens.ink}
                        strokeWidth={4.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ))}
                  </Svg>
                  <Text style={[styles.mutedSm, { color: tokens.muted, marginTop: 4 }]}>
                    <Text style={{ fontWeight: '800', color: tokens.ink }}>{demoChar}</Text> ·{' '}
                    {demoInfo.romaji || demoInfo.meaning} ·{' '}
                    {t(demoSt.s.length === 1 ? '{n} stroke' : '{n} strokes', { n: demoSt.s.length })}
                  </Text>
                </View>
              )}

              <TouchableOpacity style={[styles.primaryBtn, { backgroundColor: tokens.accent }]} onPress={startWrite}>
                <Text style={[styles.primaryBtnTxt, { color: tokens.accentInk }]}>{t('Start Writing →')}</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* Word of the Day */}
        <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
          <Text style={[styles.eyebrow, { color: tokens.accent }]}>{t('Word of the Day')}</Text>
          <Text style={[styles.wotdWord, { color: tokens.ink }]}>{wotd[0]}</Text>
          <TouchableOpacity onPress={() => setWotdOpen(!wotdOpen)}>
            <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: 13 }}>
              {wotdOpen ? `${kanaToRomaji(wotd[0])} · ${wotd[1]} ${wotd[2]}` : t('Reveal Reading')}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Trouble Spots */}
        <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
          <Text style={[styles.eyebrow, { color: tokens.accent }]}>{t('Trouble Spots')}</Text>
          {weak.length ? (
            <View style={{ marginTop: 8, gap: 10 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {weak.map((k) => {
                  const ks = me.kanaStats[k];
                  const pct = ks ? Math.round((ks.c / ks.s) * 100) : 0;
                  return (
                    <View key={k} style={[styles.weakChip, { backgroundColor: tokens.badSoft }]}>
                      <Text style={{ fontSize: 18, fontWeight: '800', color: tokens.ink }}>{k}</Text>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.bad }}>{pct}%</Text>
                    </View>
                  );
                })}
              </View>
              <TouchableOpacity
                style={[styles.ghostBtn, { backgroundColor: tokens.surface2, borderColor: tokens.line2 }]}
                onPress={() => {
                  setPending({
                    type: 'cards',
                    source: 'weak',
                    options: {},
                    timer: 0,
                    mode: 'type',
                    label: t('Trouble Spots Drill'),
                  });
                  router.push('/flashcards');
                }}
              >
                <Text style={{ fontWeight: '800', color: tokens.ink }}>{t('Drill These {n}', { n: weak.length })}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <Text style={[styles.mutedSm, { color: tokens.muted, marginTop: 6 }]}>
              {t('Kana you keep missing will show up here so you can drill them. Nothing yet — nice!')}
            </Text>
          )}
        </View>

        {/* This Week */}
        <WeekBars activity={me.activity} goal={me.dailyGoal} />

        {/* Reading Challenges */}
        <View style={{ gap: 10 }}>
          <View>
            <Text style={[styles.h2, { color: tokens.ink }]}>{t('Reading Challenges')}</Text>
            <Text style={[styles.mutedSm, { color: tokens.muted }]}>
              {t('Read the word, type it in romaji or kana. Challenges earn XP.')}
            </Text>
          </View>
          {(Object.entries(CHALLENGES) as [ChallengeId, (typeof CHALLENGES)[ChallengeId]][]).map(([id, c]) => {
            const best = me.best[id];
            const badgeText =
              id === 'daily'
                ? dailyDone
                  ? t('✓ Done Today')
                  : t('New')
                : best
                ? t(id === 'sprint' ? 'Best {n} words' : 'Best {n} pts', { n: best })
                : null;
            return (
              <TouchableOpacity
                key={id}
                style={[styles.challengeCard, { backgroundColor: tokens.surface, borderColor: tokens.line }]}
                onPress={() => router.push(`/challenge/${id}`)}
              >
                <View style={styles.chTop}>
                  <Text style={[styles.chJp, { color: tokens.accent }]}>{c.jp}</Text>
                  {badgeText && (
                    <View
                      style={[
                        styles.chBadge,
                        { backgroundColor: id === 'daily' && dailyDone ? tokens.goodSoft : tokens.accentSoft },
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '800',
                          color: id === 'daily' && dailyDone ? tokens.good : tokens.accent,
                        }}
                      >
                        {badgeText}
                      </Text>
                    </View>
                  )}
                </View>
                <Text style={[styles.chTitle, { color: tokens.ink }]}>{t(c.name)}</Text>
                <Text style={[styles.mutedSm, { color: tokens.muted, marginTop: 2 }]}>{t(c.desc)}</Text>
                <Text style={{ color: tokens.accent, fontWeight: '800', fontSize: 13, marginTop: 8 }}>
                  {t('Play →')}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Leaderboard */}
        <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
          <View style={styles.panelHead}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.h2, { color: tokens.ink }]}>{t('Leaderboard')}</Text>
              <Text style={[styles.mutedSm, { color: tokens.muted }]}>
                {t('Ranked by XP from Reading Challenges. Updates after every challenge.')}
              </Text>
            </View>
          </View>
          <View style={[styles.segRow, { backgroundColor: tokens.surface2, marginTop: 10 }]}>
            {(
              [
                ['week', 'This Week'],
                ['all', 'All Time'],
              ] as const
            ).map(([v, l]) => {
              const on = boardPeriod === v;
              return (
                <TouchableOpacity
                  key={v}
                  style={[styles.segBtn, on && { backgroundColor: tokens.accent }]}
                  onPress={() => {
                    setBoardPeriod(v);
                    AsyncStorage.setItem('hiraku-board', v).catch(() => {});
                  }}
                >
                  <Text style={[styles.segBtnTxt, { color: on ? tokens.accentInk : tokens.ink }]}>{t(l)}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {boardErr ? (
            <View style={{ alignItems: 'center', paddingVertical: 16, gap: 8 }}>
              <Text style={{ color: tokens.muted }}>{t('The leaderboard could not be loaded.')}</Text>
              <TouchableOpacity onPress={() => loadBoard(boardPeriod)}>
                <Text style={{ color: tokens.accent, fontWeight: '800' }}>{t('Try Again')}</Text>
              </TouchableOpacity>
            </View>
          ) : !board ? (
            <Text style={{ color: tokens.muted, paddingVertical: 16, textAlign: 'center' }}>{t('Loading…')}</Text>
          ) : board.top.length === 0 ? (
            <Text style={{ color: tokens.muted, paddingVertical: 16, textAlign: 'center' }}>
              {t(
                board.period === 'week'
                  ? 'No one has earned XP this week yet. Finish a session to take first place!'
                  : 'No one has earned XP yet. Finish a session to take first place!'
              )}
            </Text>
          ) : (
            <View style={{ marginTop: 12, gap: 8 }}>
              {board.top.map((r) => (
                <View
                  key={r.username}
                  style={[
                    styles.boardRow,
                    {
                      backgroundColor: r.me ? tokens.accentSoft : tokens.surface2,
                      borderColor: r.me ? tokens.accent : 'transparent',
                      borderWidth: r.me ? 1 : 0,
                    },
                  ]}
                >
                  <Text style={[styles.rankTxt, { color: r.rank <= 3 ? tokens.accent : tokens.muted }]}>
                    #{r.rank}
                  </Text>
                  <Avatar avatar={r.avatar} displayName={r.name} username={r.username} size={32} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '800', color: tokens.ink, fontSize: 14 }}>
                      {r.name} {r.me ? `(${t('You')})` : ''}
                    </Text>
                    <Text style={{ color: tokens.muted, fontSize: 11 }}>@{r.username}</Text>
                  </View>
                  <Text style={{ fontWeight: '800', color: tokens.ink, fontSize: 14 }}>{r.pts} XP</Text>
                </View>
              ))}
              <Text style={[styles.mutedSm, { color: tokens.muted, marginTop: 6, textAlign: 'center' }]}>
                {board.hidden
                  ? t('You are hidden from the leaderboard. You can change this in Profile → Settings.')
                  : board.me
                  ? t('You are #{rank} of {n} with {pts} XP.', {
                      rank: board.me.rank,
                      n: board.players,
                      pts: board.me.pts,
                    })
                  : t(
                      board.period === 'week'
                        ? 'Earn XP this week to join the leaderboard.'
                        : 'Earn XP to join the leaderboard.'
                    )}
              </Text>
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 14, paddingBottom: 100, gap: 14 },
  panel: { borderRadius: 18, borderWidth: 1, padding: 16 },
  eyebrow: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 1 },
  heroTitle: { fontSize: 24, fontWeight: '900', marginTop: 4 },
  lead: { fontSize: 14, marginTop: 4, lineHeight: 20 },
  heroStatsRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 16 },
  miniStats: { flex: 1, gap: 8 },
  miniStatBox: { borderRadius: 12, padding: 10 },
  miniBig: { fontSize: 18, fontWeight: '900' },
  miniLbl: { fontSize: 11, fontWeight: '600', marginTop: 2 },
  lvBar: { height: 5, borderRadius: 3, marginTop: 6, overflow: 'hidden' },
  lvFill: { height: '100%', borderRadius: 3 },
  tipBox: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, marginTop: 14 },
  tipTitle: { fontSize: 13, fontWeight: '800' },
  tipDesc: { fontSize: 12, marginTop: 2, lineHeight: 17 },
  ptabs: { flexDirection: 'row', borderRadius: 12, padding: 4, gap: 4 },
  ptabBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 9, borderRadius: 9 },
  tabBody: { marginTop: 14 },
  panelHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  h2: { fontSize: 18, fontWeight: '900' },
  mutedSm: { fontSize: 12 },
  optLabel: { fontSize: 12, fontWeight: '800', marginTop: 12, marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.5 },
  segRow: { flexDirection: 'row', borderRadius: 10, padding: 3, gap: 3 },
  segBtn: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  segBtnTxt: { fontSize: 12, fontWeight: '800', textAlign: 'center' },
  toggleRow: { flexDirection: 'row', gap: 8 },
  toggleCard: { flex: 1, borderRadius: 12, borderWidth: 1.5, padding: 10, alignItems: 'center', gap: 2 },
  splitRow: { flexDirection: 'row', gap: 10 },
  previewRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 14 },
  previewChip: { width: 34, height: 34, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  primaryBtn: { paddingVertical: 14, borderRadius: 12, alignItems: 'center', marginTop: 16 },
  primaryBtnTxt: { fontSize: 15, fontWeight: '800' },
  ghostBtn: { paddingVertical: 12, borderRadius: 12, alignItems: 'center', borderWidth: 1 },
  kanjiCats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kanjiCatBtn: { width: '48.5%', flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 12, borderWidth: 1.5 },
  demoBox: { marginTop: 14, padding: 12, borderRadius: 12, borderWidth: 1, alignItems: 'center' },
  wotdWord: { fontSize: 32, fontWeight: '900', marginVertical: 6 },
  weakChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10 },
  challengeCard: { borderRadius: 16, borderWidth: 1, padding: 16 },
  chTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  chJp: { fontSize: 22, fontWeight: '900' },
  chBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99 },
  chTitle: { fontSize: 17, fontWeight: '900', marginTop: 6 },
  boardRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 12 },
  rankTxt: { width: 28, fontSize: 14, fontWeight: '900' },
});
