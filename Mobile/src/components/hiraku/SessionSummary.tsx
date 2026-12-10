import React from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import { useApp } from '../../context/AppContext';
import { fmtDuration, verdict } from '../../utils/hiraku';

export interface SummaryResultItem {
  k: string;
  ok: boolean;
  romaji?: string;
  meaning?: string;
  reading?: string;
}

export interface SummaryAction {
  label: string;
  primary?: boolean;
  onPress: () => void;
}

interface SessionSummaryProps {
  title: string;
  results: SummaryResultItem[];
  durationMs: number;
  xpGain?: number;
  newBest?: boolean;
  study?: boolean;
  wordMode?: boolean;
  extraStats?: [string | number, string][];
  actions: SummaryAction[];
}

export function SessionSummary({
  title,
  results,
  durationMs,
  xpGain = 0,
  newBest = false,
  study = false,
  wordMode = false,
  extraStats = [],
  actions,
}: SessionSummaryProps) {
  const { tokens, t } = useApp();
  const okCount = results.filter((r) => r.ok).length;
  const pct = results.length ? Math.round((okCount / results.length) * 100) : 0;
  const missed = results.filter((r) => !r.ok);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.bg }}
      contentContainerStyle={styles.container}
    >
      <View style={[styles.card, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
        <Text style={[styles.eyebrow, { color: tokens.accent }]}>{title}</Text>
        <Text style={[styles.verdict, { color: tokens.ink }]}>{t(verdict(pct))}</Text>

        {newBest && (
          <View style={[styles.bestBadge, { backgroundColor: tokens.accentSoft }]}>
            <Text style={[styles.bestText, { color: tokens.accent }]}>🏆 {t('New personal best!')}</Text>
          </View>
        )}

        <View style={styles.statsGrid}>
          <View style={[styles.statBox, { backgroundColor: tokens.surface2 }]}>
            <Text style={[styles.statVal, { color: tokens.ink }]}>
              {okCount}/{results.length}
            </Text>
            <Text style={[styles.statLbl, { color: tokens.muted }]}>{t('Correct')}</Text>
          </View>
          <View style={[styles.statBox, { backgroundColor: tokens.surface2 }]}>
            <Text style={[styles.statVal, { color: tokens.ink }]}>{pct}%</Text>
            <Text style={[styles.statLbl, { color: tokens.muted }]}>{t('Accuracy')}</Text>
          </View>
          <View style={[styles.statBox, { backgroundColor: tokens.surface2 }]}>
            <Text style={[styles.statVal, { color: tokens.ink }]}>{fmtDuration(durationMs, false, t)}</Text>
            <Text style={[styles.statLbl, { color: tokens.muted }]}>{t('Time')}</Text>
          </View>
          {!study && (
            <View style={[styles.statBox, { backgroundColor: tokens.surface2 }]}>
              <Text style={[styles.statVal, { color: tokens.accent }]}>+{xpGain}</Text>
              <Text style={[styles.statLbl, { color: tokens.muted }]}>{t('XP Earned')}</Text>
            </View>
          )}
          {extraStats.map(([val, lbl], idx) => (
            <View key={idx} style={[styles.statBox, { backgroundColor: tokens.surface2 }]}>
              <Text style={[styles.statVal, { color: tokens.ink }]}>{val}</Text>
              <Text style={[styles.statLbl, { color: tokens.muted }]}>{lbl}</Text>
            </View>
          ))}
        </View>

        {study && (
          <Text style={[styles.studyNote, { color: tokens.muted }]}>
            {t('Flashcards are for practice, so they give no XP. Earn XP and climb the leaderboard in the Reading Challenges.')}
          </Text>
        )}

        <View style={styles.section}>
          <Text style={[styles.secTitle, { color: tokens.ink }]}>
            {wordMode ? t('Words You Read') : t('Review These')}
          </Text>
          {!wordMode && missed.length === 0 ? (
            <Text style={[styles.allGood, { color: tokens.good }]}>{t("You didn't miss a single one.")}</Text>
          ) : (
            <View style={styles.chipsWrap}>
              {(wordMode ? results : missed).map((r, idx) => (
                <View
                  key={`${r.k}-${idx}`}
                  style={[
                    styles.resChip,
                    {
                      backgroundColor: r.ok ? tokens.goodSoft : tokens.badSoft,
                      borderColor: r.ok ? tokens.good : tokens.bad,
                    },
                  ]}
                >
                  <Text style={[styles.resKana, { color: tokens.ink }]}>{r.k}</Text>
                  <Text style={[styles.resSub, { color: tokens.ink2 }]}>
                    {r.romaji || r.reading || ''}
                    {r.meaning ? ` · ${r.meaning}` : ''}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>

        <View style={styles.actions}>
          {actions.map((a, idx) => (
            <TouchableOpacity
              key={idx}
              style={[
                styles.btn,
                a.primary || idx === 0
                  ? { backgroundColor: tokens.accent }
                  : { backgroundColor: tokens.surface2, borderColor: tokens.line2, borderWidth: 1 },
              ]}
              onPress={a.onPress}
            >
              <Text
                style={[
                  styles.btnTxt,
                  { color: a.primary || idx === 0 ? tokens.accentInk : tokens.ink },
                ]}
              >
                {a.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, paddingBottom: 40 },
  card: { borderRadius: 20, borderWidth: 1, padding: 20 },
  eyebrow: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 1 },
  verdict: { fontSize: 26, fontWeight: '900', marginTop: 4 },
  bestBadge: { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 5, borderRadius: 99, marginTop: 10 },
  bestText: { fontSize: 13, fontWeight: '800' },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 18 },
  statBox: { minWidth: '30%', flex: 1, padding: 12, borderRadius: 12, alignItems: 'center' },
  statVal: { fontSize: 18, fontWeight: '800' },
  statLbl: { fontSize: 11, fontWeight: '600', marginTop: 2, textAlign: 'center' },
  studyNote: { fontSize: 12, marginTop: 14, lineHeight: 18 },
  section: { marginTop: 20 },
  secTitle: { fontSize: 15, fontWeight: '800', marginBottom: 10 },
  allGood: { fontSize: 14, fontWeight: '700' },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  resChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, borderWidth: 1 },
  resKana: { fontSize: 16, fontWeight: '800' },
  resSub: { fontSize: 11, marginTop: 1 },
  actions: { gap: 10, marginTop: 22 },
  btn: { paddingVertical: 14, borderRadius: 12, alignItems: 'center' },
  btnTxt: { fontSize: 15, fontWeight: '800' },
});
