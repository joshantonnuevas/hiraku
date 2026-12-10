import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Alert,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { answerKey, answerText, cardItem, gradeItem } from '../data/items';
import { buildDeck } from '../data/kana';
import { anyCard, fmtDuration, itemCard } from '../utils/hiraku';
import { SessionSummary, SummaryResultItem } from '../components/hiraku/SessionSummary';

export default function FlashcardsScreen() {
  const { be, me, setMe, tokens, t, toast, config, pending, setPending } = useApp();
  const router = useRouter();

  const KEY = useMemo(() => answerKey(), []);

  const [sessConfig] = useState(() => {
    if (pending?.type === 'cards') return pending;
    const deck = buildDeck(config);
    return {
      type: 'cards' as const,
      source: 'kana' as const,
      options: {
        script: config.script,
        dakuten: !!config.dakuten,
        handakuten: !!config.handakuten,
        yoon: !!config.yoon,
        count: String(config.count),
      },
      size: Math.min(deck.length, config.count),
      timer: config.timer,
      mode: config.mode,
      label: t('Flashcards'),
    };
  });

  const [loading, setLoading] = useState(true);
  const [sid, setSid] = useState<string | null>(null);
  const [mode, setMode] = useState<string>(sessConfig.mode);
  const [cards, setCards] = useState<any[]>([]);
  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [status, setStatus] = useState<'idle' | 'right' | 'wrong'>('idle');
  const [givenText, setGivenText] = useState('');
  const [inputVal, setInputVal] = useState('');
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [results, setResults] = useState<SummaryResultItem[]>([]);
  const [timeLeft, setTimeLeft] = useState<number>(0);
  const [summary, setSummary] = useState<{
    results: SummaryResultItem[];
    durationMs: number;
    xpGain: number;
    bestCombo: number;
  } | null>(null);

  const t0Ref = useRef(Date.now());
  const autoNextRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    setPending(null);
    let mounted = true;
    (async () => {
      try {
        const run = await be.startSession({
          kind: 'cards',
          mode: sessConfig.mode,
          options: { source: sessConfig.source, ...sessConfig.options },
        });
        if (!mounted) return;
        const dealt = run.items.map(itemCard).filter(Boolean);
        if (!dealt.length) {
          router.replace('/(tabs)');
          return;
        }
        setSid(run.id);
        setMode(run.mode);
        setCards(dealt);
        t0Ref.current = Date.now();
        setLoading(false);
      } catch (e: any) {
        if (!mounted) return;
        toast(t(e.message || 'Could not start'), 'bad');
        router.replace('/(tabs)');
      }
    })();

    return () => {
      mounted = false;
      if (autoNextRef.current) clearTimeout(autoNextRef.current);
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const typing = mode !== 'flip';
  const curCard = cards[idx];

  // Per-card timer
  useEffect(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (loading || summary || !curCard || !sessConfig.timer || waiting) {
      setTimeLeft(0);
      return;
    }
    const total = sessConfig.timer;
    const start = Date.now();
    setTimeLeft(total);
    timerRef.current = setInterval(() => {
      const rem = Math.max(0, total - (Date.now() - start) / 1000);
      setTimeLeft(rem);
      if (rem <= 0) {
        if (timerRef.current) clearInterval(timerRef.current);
        if (typing) {
          handleAnswer(false, t("Time's up"), '');
        } else {
          setFlipped(true);
          handleGrade(false, t("Time's up"));
        }
      }
    }, 100);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [idx, loading, summary, waiting]);

  const finishSession = async (finalResults = results) => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (autoNextRef.current) clearTimeout(autoNextRef.current);
    const durationMs = Date.now() - t0Ref.current;
    if (!finalResults.length || !sid) {
      router.replace('/(tabs)');
      return;
    }
    setLoading(true);
    try {
      const r = await be.finishSession(sid);
      setMe(r.user);
      setSummary({
        results: finalResults,
        durationMs,
        xpGain: r.xpGain,
        bestCombo: r.bestCombo ?? bestCombo,
      });
    } catch (e: any) {
      toast(t('Could not save progress: {msg}', { msg: e.message }), 'bad');
      setSummary({ results: finalResults, durationMs, xpGain: 0, bestCombo });
    } finally {
      setLoading(false);
    }
  };

  const advance = (nextResults: SummaryResultItem[]) => {
    if (idx + 1 >= cards.length) {
      finishSession(nextResults);
    } else {
      setIdx((i) => i + 1);
      setFlipped(false);
      setWaiting(false);
      setStatus('idle');
      setGivenText('');
      setInputVal('');
    }
  };

  const handleAnswer = (ok: boolean, given: string, sent: string) => {
    if (waiting || !curCard || !sid) return;
    if (timerRef.current) clearInterval(timerRef.current);
    setWaiting(true);
    setFlipped(true);
    setStatus(ok ? 'right' : 'wrong');
    setGivenText(ok ? t('Correct!') : given ? t('You typed “{v}”', { v: given }) : t('Not quite'));

    be.answer(sid, idx, sent).catch(() => {});

    const nextCombo = ok ? combo + 1 : 0;
    setCombo(nextCombo);
    setBestCombo((b) => Math.max(b, nextCombo));

    const nextResults = [
      ...results,
      { k: curCard.kana, ok, romaji: curCard.romaji, meaning: curCard.meaning },
    ];
    setResults(nextResults);

    if (ok) {
      autoNextRef.current = setTimeout(() => advance(nextResults), 650);
    }
  };

  const handleGrade = (ok: boolean, given?: string) => {
    if (waiting || !curCard || !sid) return;
    if (timerRef.current) clearInterval(timerRef.current);
    setWaiting(true);
    setStatus(ok ? 'right' : 'wrong');
    if (given) setGivenText(given);

    be.answer(sid, idx, ok ? 'known' : 'missed').catch(() => {});

    const nextCombo = ok ? combo + 1 : 0;
    setCombo(nextCombo);
    setBestCombo((b) => Math.max(b, nextCombo));

    const nextResults = [
      ...results,
      { k: curCard.kana, ok, romaji: curCard.romaji, meaning: curCard.meaning },
    ];
    setResults(nextResults);

    autoNextRef.current = setTimeout(() => advance(nextResults), ok ? 350 : 900);
  };

  const submitTyping = () => {
    if (waiting) {
      if (status === 'wrong') advance(results);
      return;
    }
    const v = inputVal.trim();
    if (!v || !curCard) return;
    const sent = answerText(mode, v, curCard.kana);
    const ok = gradeItem(KEY.get(cardItem(curCard)), mode, sent);
    handleAnswer(ok, v, sent);
  };

  const confirmQuit = () => {
    if (!results.length) {
      router.replace('/(tabs)');
      return;
    }
    Alert.alert(
      t('Quit this session?'),
      t('Your answers so far will still be saved to your progress.'),
      [
        { text: t('Cancel'), style: 'cancel' },
        { text: t('Quit and Save'), style: 'destructive', onPress: () => finishSession() },
      ]
    );
  };

  if (summary) {
    const missed = summary.results.filter((x) => !x.ok).map((x) => anyCard(x.k)).filter(Boolean);
    const actions = [];
    if (missed.length && sid) {
      actions.push({
        label: t('Practice {n} Missed', { n: missed.length }),
        primary: true,
        onPress: () => {
          setPending({
            type: 'cards',
            kind: (sessConfig as any).kind,
            source: 'missed',
            options: { from: sid },
            timer: sessConfig.timer,
            mode,
            label: t('Missed Cards'),
          });
          router.replace('/flashcards');
        },
      });
    }
    actions.push({
      label: t('New Round'),
      primary: !missed.length,
      onPress: () => {
        setPending(sessConfig as any);
        router.replace('/flashcards');
      },
    });
    actions.push({
      label: t('Home'),
      onPress: () => router.replace('/(tabs)'),
    });

    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg }}>
        <SessionSummary
          title={sessConfig.label}
          results={summary.results}
          durationMs={summary.durationMs}
          xpGain={summary.xpGain}
          study
          extraStats={[
            [summary.bestCombo, t('Best Combo')],
            [fmtDuration(summary.durationMs / Math.max(1, summary.results.length), false, t), t('Per Card')],
          ]}
          actions={actions}
        />
      </SafeAreaView>
    );
  }

  if (loading || !curCard || !me) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color={tokens.accent} />
      </SafeAreaView>
    );
  }

  const placeholder = t(mode === 'meaning' ? 'Type the meaning in English' : 'Type in romaji or kana');
  const scriptTag = curCard.script === 'kanji' ? '漢字' : curCard.script === 'katakana' ? 'カタカナ' : 'ひらがな';

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.top}>
          <TouchableOpacity
            style={[styles.quitBtn, { backgroundColor: tokens.surface, borderColor: tokens.line2 }]}
            onPress={confirmQuit}
          >
            <Ionicons name="close" size={20} color={tokens.ink} />
          </TouchableOpacity>
          <View style={[styles.progTrack, { backgroundColor: tokens.line2 }]}>
            <View style={[styles.progFill, { backgroundColor: tokens.accent, width: `${(idx / cards.length) * 100}%` }]} />
          </View>
          <Text style={[styles.counter, { color: tokens.muted }]}>
            {idx + 1} / {cards.length}
          </Text>
        </View>

        <Text style={[styles.label, { color: tokens.muted }]}>{sessConfig.label}</Text>

        <View style={styles.stage}>
          <Text style={[styles.comboTxt, { color: tokens.accent }]}>
            {combo >= 3 ? t('{n} in a row', { n: combo }) : ''}
          </Text>

          <TouchableOpacity
            activeOpacity={0.9}
            onPress={() => {
              if (!typing && !flipped) setFlipped(true);
            }}
            style={[
              styles.card,
              {
                backgroundColor: tokens.surface,
                borderColor:
                  status === 'right' ? tokens.good : status === 'wrong' ? tokens.bad : tokens.line2,
                borderWidth: status === 'idle' ? 1.5 : 2.5,
              },
            ]}
          >
            <Text style={[styles.scriptTag, { color: tokens.accent }]}>{scriptTag}</Text>
            {!flipped ? (
              <>
                <Text
                  style={[
                    styles.kanaBig,
                    {
                      color: tokens.ink,
                      fontSize: curCard.kana.length > 2 ? 48 : curCard.kana.length === 2 ? 64 : 84,
                    },
                  ]}
                >
                  {curCard.kana}
                </Text>
                {!typing && <Text style={[styles.flipHint, { color: tokens.muted }]}>{t('Tap or press Space to flip')}</Text>}
              </>
            ) : (
              <View style={styles.backContent}>
                <Text style={[styles.kanaSmall, { color: tokens.ink }]}>{curCard.kana}</Text>
                {curCard.script === 'kanji' && (
                  <Text style={[styles.readingBack, { color: tokens.accent }]}>
                    {curCard.readings.join(' / ')}
                  </Text>
                )}
                <Text style={[styles.romajiBack, { color: tokens.ink }]}>{curCard.romaji}</Text>
                {!!curCard.meaning && <Text style={[styles.meaningBack, { color: tokens.ink2 }]}>{curCard.meaning}</Text>}
                {!!givenText && (
                  <Text
                    style={[
                      styles.givenTxt,
                      { color: status === 'right' ? tokens.good : tokens.bad },
                    ]}
                  >
                    {givenText}
                  </Text>
                )}
              </View>
            )}
          </TouchableOpacity>

          {sessConfig.timer > 0 && (
            <View style={[styles.timerTrack, { backgroundColor: tokens.line2 }]}>
              <View
                style={[
                  styles.timerFill,
                  {
                    backgroundColor: timeLeft < 1.5 ? tokens.bad : tokens.accent,
                    width: `${Math.max(0, (timeLeft / sessConfig.timer) * 100)}%`,
                  },
                ]}
              />
            </View>
          )}

          {typing ? (
            <View style={styles.answerArea}>
              <View style={styles.inputRow}>
                <TextInput
                  style={[
                    styles.ansInput,
                    { backgroundColor: tokens.surface, borderColor: tokens.line2, color: tokens.ink },
                  ]}
                  value={inputVal}
                  onChangeText={setInputVal}
                  placeholder={status === 'wrong' ? t('Press Enter to continue') : placeholder}
                  placeholderTextColor={tokens.muted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  onSubmitEditing={submitTyping}
                  returnKeyType="done"
                />
                <TouchableOpacity
                  style={[styles.checkBtn, { backgroundColor: tokens.accent }]}
                  onPress={submitTyping}
                >
                  <Text style={[styles.checkTxt, { color: tokens.accentInk }]}>
                    {status === 'wrong' ? t('Next →') : t('Check')}
                  </Text>
                </TouchableOpacity>
              </View>
              <TouchableOpacity
                onPress={() => {
                  if (!waiting) handleAnswer(false, '', '');
                  else if (status === 'wrong') advance(results);
                }}
              >
                <Text style={[styles.idkTxt, { color: tokens.muted }]}>{t("I don't know")}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.answerArea}>
              {!flipped ? (
                <TouchableOpacity
                  style={[styles.primaryBtn, { backgroundColor: tokens.accent }]}
                  onPress={() => setFlipped(true)}
                >
                  <Text style={[styles.primaryBtnTxt, { color: tokens.accentInk }]}>{t('Flip Card')}</Text>
                </TouchableOpacity>
              ) : (
                <View style={styles.gradeRow}>
                  <TouchableOpacity
                    style={[styles.gradeBtn, { backgroundColor: tokens.bad }]}
                    onPress={() => handleGrade(false)}
                    disabled={waiting}
                  >
                    <Text style={styles.gradeTxt}>{t('✗ Missed')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.gradeBtn, { backgroundColor: tokens.good }]}
                    onPress={() => handleGrade(true)}
                    disabled={waiting}
                  >
                    <Text style={styles.gradeTxt}>{t('✓ Got It')}</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 10 },
  quitBtn: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  progTrack: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  progFill: { height: '100%', borderRadius: 4 },
  counter: { fontSize: 13, fontWeight: '800', minWidth: 44, textAlign: 'right' },
  label: { textAlign: 'center', fontSize: 12, fontWeight: '700', marginTop: 8 },
  stage: { flex: 1, padding: 18, justifyContent: 'center', alignItems: 'center', gap: 14 },
  comboTxt: { fontSize: 14, fontWeight: '900', height: 20 },
  card: {
    width: '100%',
    maxWidth: 360,
    minHeight: 240,
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scriptTag: { position: 'absolute', top: 16, left: 18, fontSize: 12, fontWeight: '800' },
  kanaBig: { fontWeight: '800', textAlign: 'center' },
  flipHint: { position: 'absolute', bottom: 16, fontSize: 12, fontWeight: '600' },
  backContent: { alignItems: 'center', gap: 6 },
  kanaSmall: { fontSize: 34, fontWeight: '800' },
  readingBack: { fontSize: 18, fontWeight: '800' },
  romajiBack: { fontSize: 26, fontWeight: '900' },
  meaningBack: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
  givenTxt: { fontSize: 13, fontWeight: '800', marginTop: 8 },
  timerTrack: { width: '100%', maxWidth: 360, height: 6, borderRadius: 3, overflow: 'hidden' },
  timerFill: { height: '100%', borderRadius: 3 },
  answerArea: { width: '100%', maxWidth: 360, gap: 10 },
  inputRow: { flexDirection: 'row', gap: 8 },
  ansInput: { flex: 1, borderRadius: 12, borderWidth: 1.5, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
  checkBtn: { paddingHorizontal: 18, borderRadius: 12, justifyContent: 'center' },
  checkTxt: { fontSize: 15, fontWeight: '800' },
  idkTxt: { textAlign: 'center', fontSize: 13, fontWeight: '700', paddingVertical: 6 },
  primaryBtn: { paddingVertical: 15, borderRadius: 14, alignItems: 'center' },
  primaryBtnTxt: { fontSize: 16, fontWeight: '800' },
  gradeRow: { flexDirection: 'row', gap: 12 },
  gradeBtn: { flex: 1, paddingVertical: 15, borderRadius: 14, alignItems: 'center' },
  gradeTxt: { color: '#fff', fontSize: 16, fontWeight: '800' },
});
