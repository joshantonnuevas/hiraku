import React, { useEffect, useState, useRef } from 'react';
import { View, Text, Modal, TouchableOpacity, StyleSheet, Pressable } from 'react-native';
import Svg, { Rect, Path, Text as SvgText } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useApp } from '../../context/AppContext';
import { STROKES } from '../../data/strokes';
import { isKanjiWord, kanjiCard } from '../../data/kanji';
import { romajiOf } from '../../data/kana';
import { mastery } from '../../utils/hiraku';
import { KanaStat } from '../../types/hiraku';

interface StrokeOrderModalProps {
  visible: boolean;
  kana: string | null;
  kanaStats: Record<string, KanaStat>;
  onClose: () => void;
}

export function StrokeOrderModal({ visible, kana, kanaStats, onClose }: StrokeOrderModalProps) {
  const { tokens, t, setPending } = useApp();
  const router = useRouter();
  const [step, setStep] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const chars = kana ? [...kana].filter((ch) => STROKES[ch]) : [];
  const totalStrokes = chars.reduce((a, ch) => a + (STROKES[ch]?.s.length || 0), 0);

  const play = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    setStep(0);
    let cur = 0;
    timerRef.current = setInterval(() => {
      cur++;
      setStep(cur);
      if (cur >= totalStrokes) {
        if (timerRef.current) clearInterval(timerRef.current);
      }
    }, 420);
  };

  useEffect(() => {
    if (visible && kana) {
      play();
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [visible, kana]);

  if (!kana || !chars.length) return null;

  const isKanji = isKanjiWord(kana);
  const card = isKanji ? kanjiCard(kana) : null;
  const h = kana.replace(/[ァ-ヶ]/g, (x) => String.fromCharCode(x.charCodeAt(0) - 0x60));
  const ks = kanaStats[kana];
  const m = mastery(ks);
  const mLabel = { unseen: 'Not Seen', learning: 'Learning', familiar: 'Familiar', mastered: 'Mastered' }[m];

  let offset = 0;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={[styles.card, { backgroundColor: tokens.surface, borderColor: tokens.line }]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={styles.head}>
            <View>
              <Text style={[styles.title, { color: tokens.ink }]}>{kana}</Text>
              <Text style={[styles.sub, { color: tokens.muted }]}>
                {isKanji ? `${card?.reading || ''} · ${card?.meaning || ''}` : romajiOf[h] || ''}
              </Text>
            </View>
            <TouchableOpacity
              style={[styles.closeBtn, { backgroundColor: tokens.surface2 }]}
              onPress={onClose}
              accessibilityLabel={t('Close')}
            >
              <Ionicons name="close" size={20} color={tokens.ink} />
            </TouchableOpacity>
          </View>

          <View style={styles.padsRow}>
            {chars.map((ch, idx) => {
              const st = STROKES[ch];
              const startIdx = offset;
              offset += st.s.length;
              const padSize = chars.length > 1 ? 116 : 168;
              return (
                <View key={`${ch}-${idx}`} style={[styles.padWrap, { borderColor: tokens.line2, backgroundColor: tokens.surface2 }]}>
                  <Svg width={padSize} height={padSize} viewBox="0 0 109 109">
                    <Rect x={1} y={1} width={107} height={107} rx={6} fill="none" stroke={tokens.line2} strokeWidth={1.5} />
                    <Path d="M54.5 4 V105 M4 54.5 H105" stroke={tokens.line} strokeWidth={1} strokeDasharray="3 3" />
                    {st.s.map((d, j) => (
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
                    {st.s.map((d, j) => {
                      const shown = startIdx + j < step;
                      if (!shown) return null;
                      return (
                        <Path
                          key={`i-${j}`}
                          d={d}
                          fill="none"
                          stroke={tokens.ink}
                          strokeWidth={4.5}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      );
                    })}
                    {st.n.map(([nx, ny], j) => {
                      const shown = startIdx + j < step;
                      if (!shown || nx == null) return null;
                      return (
                        <SvgText key={`n-${j}`} x={nx} y={ny} fontSize={8} fontWeight="bold" fill={tokens.accent}>
                          {j + 1}
                        </SvgText>
                      );
                    })}
                  </Svg>
                </View>
              );
            })}
          </View>

          <View style={styles.facts}>
            <View style={[styles.pill, { backgroundColor: tokens.accentSoft }]}>
              <Text style={[styles.pillText, { color: tokens.accent }]}>{t(mLabel)}</Text>
            </View>
            <Text style={[styles.factText, { color: tokens.muted }]}>
              {t(totalStrokes === 1 ? '{n} stroke' : '{n} strokes', { n: totalStrokes })}
            </Text>
            {ks && (
              <Text style={[styles.factText, { color: tokens.muted }]}>
                {t('{c}/{s} correct', { c: ks.c, s: ks.s })}
              </Text>
            )}
          </View>

          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.btn, { backgroundColor: tokens.surface2, borderColor: tokens.line2, borderWidth: 1 }]}
              onPress={play}
            >
              <Ionicons name="refresh" size={16} color={tokens.ink} />
              <Text style={[styles.btnTxt, { color: tokens.ink }]}>{t('Replay')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.btn, { backgroundColor: tokens.accent, flex: 1 }]}
              onPress={() => {
                onClose();
                setPending({ type: 'write', chars, mode: 'trace', label: `${t('Writing')} · ${kana}` });
                router.push('/write');
              }}
            >
              <Ionicons name="pencil" size={16} color={tokens.accentInk} />
              <Text style={[styles.btnTxt, { color: tokens.accentInk }]}>{t('Practice Writing')}</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 18 },
  card: { width: '100%', maxWidth: 400, borderRadius: 20, borderWidth: 1, padding: 18 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 },
  title: { fontSize: 28, fontWeight: '800' },
  sub: { fontSize: 13, marginTop: 2 },
  closeBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  padsRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10, marginVertical: 8 },
  padWrap: { borderRadius: 12, borderWidth: 1, overflow: 'hidden', padding: 4 },
  facts: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12, flexWrap: 'wrap' },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99 },
  pillText: { fontSize: 12, fontWeight: '700' },
  factText: { fontSize: 13, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 12 },
  btnTxt: { fontSize: 14, fontWeight: '700' },
});
