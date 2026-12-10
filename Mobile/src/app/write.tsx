import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Alert,
  PanResponder,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Svg, { Rect, Path, Circle, Text as SvgText } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { ALL_HIRAGANA, toKata } from '../data/kana';
import { STROKES, matchesStroke, polyLength, sampleSvgPath, Point } from '../data/strokes';
import { charInfo, KANJI_CHARS, shortLabel, shuffle } from '../utils/hiraku';
import { SessionSummary, SummaryResultItem } from '../components/hiraku/SessionSummary';

const PAD_SIZE = 276;

export default function WriteScreen() {
  const { tokens, t, wconfig, pending, setPending } = useApp();
  const router = useRouter();

  const [sessConfig] = useState(() => {
    if (pending?.type === 'write') return pending;
    let chars =
      wconfig.script === 'kanji'
        ? [...KANJI_CHARS]
        : ALL_HIRAGANA.filter((k) => !k.yoon && (wconfig.set === 'all' || k.group === 'basic')).map((k) =>
            wconfig.script === 'katakana' ? toKata(k.kana) : k.kana
          );
    if (wconfig.order === 'shuffle') chars = shuffle(chars);
    chars = chars.slice(0, wconfig.count);
    const names = { hiragana: 'Hiragana', katakana: 'Katakana', kanji: 'N5 Kanji' };
    return {
      type: 'write' as const,
      chars: chars.filter((c) => STROKES[c]),
      mode: wconfig.mode,
      label: `${t('Writing')} · ${t(names[wconfig.script])}`,
    };
  });

  const chars = useMemo(() => sessConfig.chars.filter((c) => STROKES[c]), [sessConfig]);
  const memory = sessConfig.mode === 'memory';

  const [idx, setIdx] = useState(0);
  const [doneCount, setDoneCount] = useState(0);
  const [misses, setMisses] = useState(0);
  const [strokeMiss, setStrokeMiss] = useState(0);
  const [userPts, setUserPts] = useState<Point[]>([]);
  const [wrongPath, setWrongPath] = useState<Point[] | null>(null);
  const [hintIdx, setHintIdx] = useState<number | null>(null);
  const [demoStep, setDemoStep] = useState<number | null>(null);
  const [charDone, setCharDone] = useState<string | null>(null);
  const [msg, setMsg] = useState(
    memory ? t('Write it from memory. Tap Hint if you get stuck.') : t('Start at the dot and follow the stroke order.')
  );
  const [msgBad, setMsgBad] = useState(false);
  const [msgGood, setMsgGood] = useState(false);
  const [results, setResults] = useState<(SummaryResultItem & { misses?: number; skipped?: boolean })[]>([]);
  const [summary, setSummary] = useState<{ results: any[]; durationMs: number } | null>(null);

  const t0Ref = useRef(Date.now());
  const autoNextRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const demoTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    setPending(null);
    if (!chars.length) {
      router.replace('/(tabs)');
    }
    return () => {
      if (autoNextRef.current) clearTimeout(autoNextRef.current);
      if (demoTimerRef.current) clearInterval(demoTimerRef.current);
    };
  }, []);

  const curChar = chars[idx];
  const st = curChar ? STROKES[curChar] : null;
  const expected = useMemo(() => {
    if (!st) return [];
    return st.s.map((d) => ({ d, ...sampleSvgPath(d, 24) }));
  }, [st]);

  const stateRef = useRef({
    doneCount,
    misses,
    strokeMiss,
    expected,
    demoStep,
    charDone,
    idx,
    results,
  });
  stateRef.current = { doneCount, misses, strokeMiss, expected, demoStep, charDone, idx, results };

  const resetForChar = (nextIdx: number) => {
    if (autoNextRef.current) clearTimeout(autoNextRef.current);
    if (demoTimerRef.current) clearInterval(demoTimerRef.current);
    setIdx(nextIdx);
    setDoneCount(0);
    setMisses(0);
    setStrokeMiss(0);
    setUserPts([]);
    setWrongPath(null);
    setHintIdx(null);
    setDemoStep(null);
    setCharDone(null);
    setMsg(memory ? t('Write it from memory. Tap Hint if you get stuck.') : t('Start at the dot and follow the stroke order.'));
    setMsgBad(false);
    setMsgGood(false);
  };

  const advance = (curResults = stateRef.current.results) => {
    if (autoNextRef.current) clearTimeout(autoNextRef.current);
    const curI = stateRef.current.idx;
    let nextResults = [...curResults];
    if (!nextResults[curI]) {
      nextResults[curI] = {
        k: chars[curI],
        ok: false,
        romaji: shortLabel(chars[curI]),
        misses: stateRef.current.misses,
        skipped: true,
      };
      setResults(nextResults);
    }
    if (curI + 1 < chars.length) {
      resetForChar(curI + 1);
    } else {
      setSummary({ results: nextResults, durationMs: Date.now() - t0Ref.current });
    }
  };

  const showHint = (strokeIndex = stateRef.current.doneCount) => {
    if (stateRef.current.demoStep !== null || strokeIndex >= stateRef.current.expected.length) return;
    setHintIdx(strokeIndex);
    setTimeout(() => setHintIdx(null), 900);
  };

  const showAll = () => {
    if (demoTimerRef.current) clearInterval(demoTimerRef.current);
    setDoneCount(0);
    setStrokeMiss(0);
    setDemoStep(0);
    let step = 0;
    demoTimerRef.current = setInterval(() => {
      step++;
      setDemoStep(step);
      if (step > expected.length) {
        if (demoTimerRef.current) clearInterval(demoTimerRef.current);
        setTimeout(() => {
          setDemoStep(null);
          setMsg(t('Now you try. Start with stroke 1.'));
          setMsgBad(false);
          setMsgGood(false);
        }, 650);
      }
    }, 450);
  };

  const toBox = (lx: number, ly: number): Point => [
    Math.max(0, Math.min(109, (lx / PAD_SIZE) * 109)),
    Math.max(0, Math.min(109, (ly / PAD_SIZE) * 109)),
  ];

  const ptsRef = useRef<Point[]>([]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () =>
          stateRef.current.demoStep === null &&
          !stateRef.current.charDone &&
          stateRef.current.doneCount < stateRef.current.expected.length,
        onMoveShouldSetPanResponder: () =>
          stateRef.current.demoStep === null &&
          !stateRef.current.charDone &&
          stateRef.current.doneCount < stateRef.current.expected.length,
        onPanResponderGrant: (evt) => {
          const p = toBox(evt.nativeEvent.locationX, evt.nativeEvent.locationY);
          ptsRef.current = [p];
          setUserPts([p]);
        },
        onPanResponderMove: (evt) => {
          const p = toBox(evt.nativeEvent.locationX, evt.nativeEvent.locationY);
          ptsRef.current.push(p);
          setUserPts([...ptsRef.current]);
        },
        onPanResponderRelease: () => {
          const pts = [...ptsRef.current];
          ptsRef.current = [];
          setUserPts([]);

          const { doneCount: dc, expected: exp, misses: ms, strokeMiss: sm, idx: curI, results: res } = stateRef.current;
          const curExp = exp[dc];
          if (!curExp) return;
          if (polyLength(pts) < 2 && curExp.len > 8) return;

          if (matchesStroke(pts, curExp)) {
            const nextDone = dc + 1;
            setDoneCount(nextDone);
            setStrokeMiss(0);
            setMsgBad(false);
            if (nextDone === exp.length) {
              const clean = ms === 0;
              const nextResults = [...res];
              nextResults[curI] = { k: chars[curI], ok: clean, romaji: shortLabel(chars[curI]), misses: ms };
              setResults(nextResults);
              setCharDone(clean ? 'きれい!' : 'できた!');
              setMsgGood(true);
              setMsg(
                clean
                  ? t('Perfect strokes!')
                  : t(ms === 1 ? 'Done, with {n} retry.' : 'Done, with {n} retries.', { n: ms })
              );
              autoNextRef.current = setTimeout(() => advance(nextResults), clean ? 900 : 1500);
            } else {
              setMsgGood(false);
              setMsg(t('Good. Stroke {n} next.', { n: nextDone + 1 }));
            }
          } else {
            const nextSm = sm + 1;
            setMisses(ms + 1);
            setStrokeMiss(nextSm);
            setWrongPath(pts);
            setTimeout(() => setWrongPath(null), 450);
            setMsgBad(true);
            setMsgGood(false);
            setMsg(
              nextSm >= 2
                ? t('Watch stroke {n}, then try again.', { n: dc + 1 })
                : t('Not quite. Check where stroke {n} starts and which way it goes.', { n: dc + 1 })
            );
            if (nextSm >= 2) showHint(dc);
          }
        },
      }),
    [chars]
  );

  const quit = () => {
    if (!results.length) {
      router.replace('/(tabs)');
      return;
    }
    Alert.alert(t('Quit Session'), t('Quit this session?'), [
      { text: t('Cancel'), style: 'cancel' },
      { text: t('Quit Session'), style: 'destructive', onPress: () => router.replace('/(tabs)') },
    ]);
  };

  if (summary) {
    const missed = summary.results.filter((r) => !r.ok);
    const cleanCount = summary.results.filter((r) => r.ok).length;
    const skippedCount = summary.results.filter((r) => r.skipped).length;
    const actions = [];
    if (missed.length) {
      actions.push({
        label: t('Practice {n} Missed', { n: missed.length }),
        primary: true,
        onPress: () => {
          setPending({
            type: 'write',
            chars: missed.map((r) => r.k),
            mode: sessConfig.mode,
            label: sessConfig.label,
          });
          router.replace('/write');
        },
      });
    }
    actions.push({
      label: t('New Round'),
      primary: !missed.length,
      onPress: () => router.replace('/write'),
    });
    actions.push({ label: t('Home'), onPress: () => router.replace('/(tabs)') });

    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg }}>
        <SessionSummary
          title={sessConfig.label}
          results={summary.results}
          durationMs={summary.durationMs}
          study
          extraStats={[
            [summary.results.length, t('Characters')],
            [cleanCount, t('Clean')],
            [skippedCount, t('Skipped')],
          ]}
          actions={actions}
        />
      </SafeAreaView>
    );
  }

  if (!curChar || !st) return null;

  const ci = charInfo(curChar);
  const isKanji = /\p{Script=Han}/u.test(curChar);
  const curExp = expected[doneCount];
  const showDot = curExp && demoStep === null && !charDone && (!memory || strokeMiss >= 2);
  const ptsToD = (pts: Point[]) =>
    pts.length ? 'M' + pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' L') : '';

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg }}>
      <View style={styles.top}>
        <TouchableOpacity
          style={[styles.quitBtn, { backgroundColor: tokens.surface, borderColor: tokens.line2 }]}
          onPress={quit}
        >
          <Ionicons name="close" size={20} color={tokens.ink} />
        </TouchableOpacity>
        <View style={[styles.progTrack, { backgroundColor: tokens.line2 }]}>
          <View style={[styles.progFill, { backgroundColor: tokens.accent, width: `${(idx / chars.length) * 100}%` }]} />
        </View>
        <Text style={[styles.counter, { color: tokens.muted }]}>
          {idx + 1} / {chars.length}
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} scrollEnabled={false}>
        <Text style={[styles.label, { color: tokens.muted }]}>
          {sessConfig.label} · {t(memory ? 'From Memory' : 'Trace')}
        </Text>

        <Text style={[styles.charLine, { color: tokens.ink }]}>
          {isKanji ? (ci.reading ? `${ci.reading} · ${ci.meaning}` : ci.meaning) : ci.romaji} ·{' '}
          <Text style={{ color: tokens.muted }}>
            {t(st.s.length === 1 ? '{n} stroke' : '{n} strokes', { n: st.s.length })}
          </Text>
        </Text>

        <View
          style={[styles.padWrap, { backgroundColor: tokens.surface, borderColor: tokens.line2 }]}
          {...panResponder.panHandlers}
        >
          <Svg width={PAD_SIZE} height={PAD_SIZE} viewBox="0 0 109 109">
            <Rect x={1} y={1} width={107} height={107} rx={6} fill="none" stroke={tokens.line2} strokeWidth={1.5} />
            <Path d="M54.5 4 V105 M4 54.5 H105" stroke={tokens.line} strokeWidth={1} strokeDasharray="3 3" />

            {!memory &&
              st.s.map((d, j) => (
                <Path
                  key={`g-${j}`}
                  d={d}
                  fill="none"
                  stroke={tokens.line2}
                  strokeWidth={4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}

            {!memory &&
              st.n.map(([nx, ny], j) =>
                nx != null ? (
                  <SvgText key={`n-${j}`} x={nx} y={ny} fontSize={7} fontWeight="bold" fill={tokens.muted}>
                    {j + 1}
                  </SvgText>
                ) : null
              )}

            {demoStep !== null &&
              st.s.slice(0, demoStep).map((d, j) => (
                <Path
                  key={`demo-${j}`}
                  d={d}
                  fill="none"
                  stroke={tokens.indigo}
                  strokeWidth={4.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}

            {st.s.slice(0, doneCount).map((d, j) => (
              <Path
                key={`done-${j}`}
                d={d}
                fill="none"
                stroke={tokens.ink}
                strokeWidth={4.8}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}

            {hintIdx !== null && st.s[hintIdx] && (
              <Path
                d={st.s[hintIdx]}
                fill="none"
                stroke={tokens.accent}
                strokeWidth={5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {wrongPath && wrongPath.length > 1 && (
              <Path
                d={ptsToD(wrongPath)}
                fill="none"
                stroke={tokens.bad}
                strokeWidth={4.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {userPts.length > 1 && (
              <Path
                d={ptsToD(userPts)}
                fill="none"
                stroke={tokens.accent}
                strokeWidth={4.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {showDot && curExp && (
              <Circle cx={curExp.pts[0][0]} cy={curExp.pts[0][1]} r={3.6} fill={tokens.accent} />
            )}
          </Svg>

          {charDone && (
            <View style={[styles.doneBadge, { backgroundColor: tokens.good }]}>
              <Text style={{ color: '#fff', fontWeight: '900', fontSize: 16 }}>{charDone}</Text>
            </View>
          )}
        </View>

        <Text
          style={[
            styles.msgTxt,
            { color: msgBad ? tokens.bad : msgGood ? tokens.good : tokens.muted },
          ]}
        >
          {msg}
        </Text>

        <View style={styles.actionsRow}>
          <TouchableOpacity
            style={[styles.actBtn, { backgroundColor: tokens.surface, borderColor: tokens.line2 }]}
            onPress={() => showHint()}
          >
            <Text style={{ color: tokens.ink, fontWeight: '700', fontSize: 13 }}>{t('Hint')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actBtn, { backgroundColor: tokens.surface, borderColor: tokens.line2 }]}
            onPress={showAll}
          >
            <Text style={{ color: tokens.ink, fontWeight: '700', fontSize: 13 }}>{t('Show Strokes')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actBtn, { backgroundColor: tokens.surface, borderColor: tokens.line2 }]}
            onPress={() => {
              setDoneCount(0);
              setStrokeMiss(0);
              setMsgBad(false);
              setMsgGood(false);
              setMsg(t('Start again from stroke 1.'));
            }}
          >
            <Text style={{ color: tokens.ink, fontWeight: '700', fontSize: 13 }}>{t('Restart')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actBtn, { backgroundColor: tokens.accent, borderColor: tokens.accent }]}
            onPress={() => advance()}
          >
            <Text style={{ color: tokens.accentInk, fontWeight: '800', fontSize: 13 }}>
              {charDone ? (idx + 1 < chars.length ? t('Next →') : t('Finish')) : t('Skip →')}
            </Text>
          </TouchableOpacity>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
          {chars.map((c, n) => {
            const cur = n === idx;
            const res = results[n];
            return (
              <View
                key={`${c}-${n}`}
                style={[
                  styles.chip,
                  {
                    backgroundColor: cur
                      ? tokens.accentSoft
                      : res
                      ? res.ok
                        ? tokens.goodSoft
                        : tokens.badSoft
                      : tokens.surface,
                    borderColor: cur ? tokens.accent : tokens.line2,
                  },
                ]}
              >
                <Text style={{ fontWeight: '800', color: tokens.ink }}>{c}</Text>
              </View>
            );
          })}
        </ScrollView>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 10 },
  quitBtn: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  progTrack: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  progFill: { height: '100%', borderRadius: 4 },
  counter: { fontSize: 13, fontWeight: '800', minWidth: 44, textAlign: 'right' },
  scroll: { alignItems: 'center', padding: 16, gap: 12 },
  label: { fontSize: 12, fontWeight: '700' },
  charLine: { fontSize: 18, fontWeight: '900', textAlign: 'center' },
  padWrap: {
    width: PAD_SIZE,
    height: PAD_SIZE,
    borderRadius: 18,
    borderWidth: 1.5,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneBadge: {
    position: 'absolute',
    bottom: 12,
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 99,
  },
  msgTxt: { fontSize: 13, fontWeight: '700', textAlign: 'center', minHeight: 20 },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  actBtn: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10, borderWidth: 1 },
  chipsRow: { gap: 6, paddingVertical: 8 },
  chip: { width: 36, height: 36, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
