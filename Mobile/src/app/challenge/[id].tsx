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
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../../context/AppContext';
import { answerKey, answerText, challengePoints, gradeItem } from '../../data/items';
import { syllables } from '../../data/kana';
import { CHALLENGES, ChallengeId, dateKey, itemWord } from '../../utils/hiraku';
import { SessionSummary, SummaryResultItem } from '../../components/hiraku/SessionSummary';

const SPRINT_SECONDS = 60;

export default function ChallengeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const cid = (id as ChallengeId) || 'hiragana';
  const def = CHALLENGES[cid];
  const sprint = cid === 'sprint';

  const { be, me, setMe, tokens, t, toast } = useApp();
  const router = useRouter();
  const KEY = useMemo(() => answerKey(), []);

  const [loading, setLoading] = useState(true);
  const [sid, setSid] = useState<string | null>(null);
  const [words, setWords] = useState<any[]>([]);
  const [idx, setIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [hints, setHints] = useState(0);
  const [revealedCount, setRevealedCount] = useState(0);
  const [waiting, setWaiting] = useState(false);
  const [status, setStatus] = useState<'idle' | 'right' | 'wrong'>('idle');
  const [note, setNote] = useState('');
  const [inputVal, setInputVal] = useState('');
  const [results, setResults] = useState<(SummaryResultItem & { k: string; meaning?: string })[]>([]);
  const [sprintLeft, setSprintLeft] = useState(SPRINT_SECONDS);
  const [summary, setSummary] = useState<{
    results: SummaryResultItem[];
    durationMs: number;
    xpGain: number;
    newBest: boolean;
    finalScore: number;
  } | null>(null);

  const t0Ref = useRef(Date.now());
  const wordStartRef = useRef(Date.now());
  const autoNextRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sprintTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const resultsRef = useRef(results);
  resultsRef.current = results;
  const scoreRef = useRef(score);
  scoreRef.current = score;

  useEffect(() => {
    if (!def) {
      router.replace('/(tabs)');
      return;
    }
    let mounted = true;
    (async () => {
      try {
        const run = await be.startSession({
          kind: 'challenge',
          mode: 'type',
          challengeId: cid,
          options: cid === 'daily' ? { day: dateKey() } : {},
        });
        if (!mounted) return;
        const list = run.items.map(itemWord).filter(Boolean);
        setSid(run.id);
        setWords(list);
        t0Ref.current = Date.now();
        wordStartRef.current = Date.now();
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
      if (sprintTimerRef.current) clearInterval(sprintTimerRef.current);
    };
  }, [cid]);

  // Sprint 60s timer
  useEffect(() => {
    if (!sprint || loading || summary || !sid) return;
    const end = Date.now() + SPRINT_SECONDS * 1000;
    sprintTimerRef.current = setInterval(() => {
      const rem = Math.max(0, (end - Date.now()) / 1000);
      setSprintLeft(Math.ceil(rem));
      if (rem <= 0) {
        if (sprintTimerRef.current) clearInterval(sprintTimerRef.current);
        setWaiting(true);
        finishChallenge(resultsRef.current, scoreRef.current);
      }
    }, 150);
    return () => {
      if (sprintTimerRef.current) clearInterval(sprintTimerRef.current);
    };
  }, [sprint, loading, summary, sid]);

  const finishChallenge = async (finalResults = results, localScore = score) => {
    if (sprintTimerRef.current) clearInterval(sprintTimerRef.current);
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
      const correct = finalResults.filter((x) => x.ok).length;
      setSummary({
        results: finalResults,
        durationMs,
        xpGain: r.xpGain,
        newBest: r.newBest,
        finalScore: r.score ?? (sprint ? correct : localScore),
      });
    } catch (e: any) {
      toast(t('Could not save progress: {msg}', { msg: e.message }), 'bad');
      const correct = finalResults.filter((x) => x.ok).length;
      setSummary({
        results: finalResults,
        durationMs,
        xpGain: 0,
        newBest: false,
        finalScore: sprint ? correct : localScore,
      });
    } finally {
      setLoading(false);
    }
  };

  const advance = (nextResults: typeof results, nextScore: number) => {
    if (idx + 1 >= words.length) {
      finishChallenge(nextResults, nextScore);
    } else {
      setIdx((i) => i + 1);
      setWaiting(false);
      setStatus('idle');
      setHints(0);
      setRevealedCount(0);
      setNote('');
      setInputVal('');
      wordStartRef.current = Date.now();
    }
  };

  const handleAnswer = (ok: boolean, given: string, sent: string) => {
    const w = words[idx];
    if (waiting || !w || !sid) return;
    setWaiting(true);
    const secs = (Date.now() - wordStartRef.current) / 1000;
    const pts = ok ? (sprint ? 1 : challengePoints(secs, hints)) : 0;
    const nextScore = score + pts;
    setScore(nextScore);
    setStatus(ok ? 'right' : 'wrong');

    be.answer(sid, idx, sent, secs * 1000)
      .then((r) => {
        if (r && typeof r.score === 'number') setScore(r.score);
      })
      .catch(() => {});

    const parts = syllables(w.reading || w.k);
    setRevealedCount(parts.length);
    setNote(
      ok
        ? sprint
          ? ''
          : t('+{n} pts', { n: pts })
        : given
        ? t('You typed “{v}” · Press Enter', { v: given })
        : t('Press Enter to continue')
    );

    const nextResults = [...results, { ...w, ok }];
    setResults(nextResults);

    if (sprint) {
      autoNextRef.current = setTimeout(() => advance(nextResults, nextScore), ok ? 450 : 1100);
    } else if (ok) {
      autoNextRef.current = setTimeout(() => advance(nextResults, nextScore), 1100);
    }
  };

  const submit = () => {
    if (waiting) {
      if (!sprint && status === 'wrong') advance(results, score);
      return;
    }
    const w = words[idx];
    const v = inputVal.trim();
    if (!v || !w) return;
    const sent = answerText('type', v, w.k);
    const ok = gradeItem(KEY.get(w.id), 'type', sent);
    handleAnswer(ok, v, sent);
  };

  const triggerHint = () => {
    if (waiting || !words[idx] || !sid) return;
    const parts = syllables(words[idx].reading || words[idx].k);
    if (revealedCount >= parts.length) return;
    setRevealedCount((c) => c + 1);
    setHints((h) => h + 1);
    be.hint(sid).catch(() => {});
  };

  const quit = () => {
    if (sprint && results.length) {
      finishChallenge();
      return;
    }
    if (!results.length) {
      router.replace('/(tabs)');
      return;
    }
    Alert.alert(
      t('Quit this session?'),
      t('Your answers so far will still be saved to your progress.'),
      [
        { text: t('Cancel'), style: 'cancel' },
        { text: t('Quit and Save'), style: 'destructive', onPress: () => finishChallenge() },
      ]
    );
  };

  if (summary) {
    const actions = [];
    if (cid !== 'daily') {
      actions.push({
        label: t('Play Again'),
        primary: true,
        onPress: () => router.replace(`/challenge/${cid}`),
      });
    }
    actions.push({ label: t('Home'), primary: cid === 'daily', onPress: () => router.replace('/(tabs)') });

    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg }}>
        <SessionSummary
          title={t(def.name)}
          results={summary.results}
          durationMs={summary.durationMs}
          xpGain={summary.xpGain}
          newBest={summary.newBest}
          wordMode
          extraStats={[
            [summary.finalScore, t(sprint ? 'Words Read' : 'Points')],
            [me?.best[cid] || summary.finalScore, t('Personal Best')],
          ]}
          actions={actions}
        />
      </SafeAreaView>
    );
  }

  if (loading || !words[idx] || !me) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color={tokens.accent} />
      </SafeAreaView>
    );
  }

  const w = words[idx];
  const parts = syllables(w.reading || w.k);
  const readCount = results.filter((r) => r.ok).length;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.top}>
          <TouchableOpacity
            style={[styles.quitBtn, { backgroundColor: tokens.surface, borderColor: tokens.line2 }]}
            onPress={quit}
          >
            <Ionicons name="close" size={20} color={tokens.ink} />
          </TouchableOpacity>
          <View style={[styles.progTrack, { backgroundColor: tokens.line2 }]}>
            <View
              style={[
                styles.progFill,
                { backgroundColor: tokens.accent, width: sprint ? `${(sprintLeft / SPRINT_SECONDS) * 100}%` : `${(idx / words.length) * 100}%` },
              ]}
            />
          </View>
          <Text style={[styles.counter, { color: tokens.muted }]}>
            {sprint ? t('{n} read', { n: readCount }) : `${idx + 1} / ${words.length}`}
          </Text>
        </View>

        <Text style={[styles.label, { color: tokens.muted }]}>{t(def.name)}</Text>

        <View style={styles.stage}>
          <View style={styles.scoreLine}>
            <Text style={{ color: tokens.muted, fontWeight: '700' }}>
              {t('Score')} <Text style={{ color: tokens.ink, fontWeight: '900', fontSize: 18 }}>{score}</Text>
            </Text>
            {sprint && (
              <View style={[styles.clockBox, { backgroundColor: sprintLeft < 10 ? tokens.badSoft : tokens.surface2 }]}>
                <Text style={{ color: sprintLeft < 10 ? tokens.bad : tokens.ink, fontWeight: '900', fontSize: 16 }}>
                  {sprintLeft}s
                </Text>
              </View>
            )}
          </View>

          <View
            style={[
              styles.wordCard,
              {
                backgroundColor: tokens.surface,
                borderColor:
                  status === 'right' ? tokens.good : status === 'wrong' ? tokens.bad : tokens.line2,
                borderWidth: status === 'idle' ? 1.5 : 2.5,
              },
            ]}
          >
            <Text style={[styles.wordTxt, { color: tokens.ink, fontSize: w.k.length > 6 ? 34 : 46 }]}>{w.k}</Text>

            <View style={styles.syllablesRow}>
              {parts.map((p, k) => {
                const shown = k < revealedCount;
                return (
                  <View
                    key={k}
                    style={[
                      styles.sylBox,
                      {
                        backgroundColor: shown ? tokens.accentSoft : tokens.surface2,
                        borderColor: shown ? tokens.accent : tokens.line,
                      },
                    ]}
                  >
                    {!w.reading && (
                      <Text style={{ fontSize: 13, fontWeight: '700', color: shown ? tokens.ink : 'transparent' }}>
                        {p.kana}
                      </Text>
                    )}
                    <Text style={{ fontSize: 12, fontWeight: '800', color: shown ? tokens.accent : 'transparent' }}>
                      {p.romaji}
                    </Text>
                  </View>
                );
              })}
            </View>

            {waiting && <Text style={[styles.meaningTxt, { color: tokens.ink2 }]}>{w.meaning}</Text>}
          </View>

          <View style={styles.answerArea}>
            <View style={styles.inputRow}>
              <TextInput
                style={[styles.ansInput, { backgroundColor: tokens.surface, borderColor: tokens.line2, color: tokens.ink }]}
                value={inputVal}
                onChangeText={setInputVal}
                placeholder={status === 'wrong' ? t('Press Enter to continue') : t('Type in romaji or kana')}
                placeholderTextColor={tokens.muted}
                autoCapitalize="none"
                autoCorrect={false}
                onSubmitEditing={submit}
                returnKeyType="done"
              />
              <TouchableOpacity style={[styles.checkBtn, { backgroundColor: tokens.accent }]} onPress={submit}>
                <Text style={[styles.checkTxt, { color: tokens.accentInk }]}>
                  {status === 'wrong' && !sprint ? t('Next →') : t('Check')}
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.rowActions}>
              {!sprint && (
                <TouchableOpacity onPress={triggerHint}>
                  <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: 13 }}>{t('Hint (−3)')}</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                onPress={() => {
                  if (!waiting) handleAnswer(false, '', '');
                  else if (status === 'wrong' && !sprint) advance(results, score);
                }}
              >
                <Text style={{ color: tokens.muted, fontWeight: '700', fontSize: 13 }}>
                  {sprint ? t('Skip →') : t('Give Up')}
                </Text>
              </TouchableOpacity>
            </View>

            {!!note && (
              <Text
                style={{
                  textAlign: 'center',
                  fontSize: 13,
                  fontWeight: '700',
                  color: status === 'right' ? tokens.good : tokens.bad,
                }}
              >
                {note}
              </Text>
            )}
          </View>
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
  counter: { fontSize: 13, fontWeight: '800', minWidth: 52, textAlign: 'right' },
  label: { textAlign: 'center', fontSize: 12, fontWeight: '700', marginTop: 8 },
  stage: { flex: 1, padding: 18, justifyContent: 'center', alignItems: 'center', gap: 16 },
  scoreLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%', maxWidth: 360 },
  clockBox: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: 99 },
  wordCard: {
    width: '100%',
    maxWidth: 360,
    minHeight: 200,
    borderRadius: 24,
    padding: 22,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  wordTxt: { fontWeight: '900', textAlign: 'center' },
  syllablesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' },
  sylBox: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: 1, alignItems: 'center' },
  meaningTxt: { fontSize: 16, fontWeight: '700', textAlign: 'center' },
  answerArea: { width: '100%', maxWidth: 360, gap: 10 },
  inputRow: { flexDirection: 'row', gap: 8 },
  ansInput: { flex: 1, borderRadius: 12, borderWidth: 1.5, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
  checkBtn: { paddingHorizontal: 18, borderRadius: 12, justifyContent: 'center' },
  checkTxt: { fontSize: 15, fontWeight: '800' },
  rowActions: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4 },
});
