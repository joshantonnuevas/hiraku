import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useApp } from '../../context/AppContext';
import { addDays, dateKey } from '../../utils/hiraku';

export function WeekBars({ activity, goal }: { activity: Record<string, number>; goal: number }) {
  const { tokens, t, locale } = useApp();
  const today = new Date();
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(today, i - 6);
    const k = dateKey(d);
    const count = activity[k] || 0;
    const label = d.toLocaleDateString(locale, { weekday: 'narrow' });
    return { k, count, label, isToday: i === 6 };
  });

  const max = Math.max(goal, ...days.map((d) => d.count), 1);
  const total = days.reduce((a, d) => a + d.count, 0);
  const practicedDays = days.filter((d) => d.count > 0).length;
  const goalMet = days.filter((d) => d.count >= goal).length;
  const avg = Math.round(total / 7);

  return (
    <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
      <View style={styles.head}>
        <Text style={[styles.title, { color: tokens.ink }]}>{t('This Week')}</Text>
        <Text style={[styles.sub, { color: tokens.muted }]}>{t('{n} reviews', { n: total })}</Text>
      </View>

      <View style={styles.chart}>
        {days.map((d) => {
          const h = Math.max(4, Math.round((d.count / max) * 76));
          const met = d.count >= goal;
          return (
            <View key={d.k} style={styles.col}>
              <Text style={[styles.barNum, { color: tokens.muted }]}>{d.count > 0 ? d.count : ''}</Text>
              <View style={[styles.track, { backgroundColor: tokens.surface2 }]}>
                <View
                  style={[
                    styles.fill,
                    {
                      height: h,
                      backgroundColor: met ? tokens.good : d.isToday ? tokens.accent : tokens.sakura,
                    },
                  ]}
                />
              </View>
              <Text
                style={[
                  styles.dayLabel,
                  { color: d.isToday ? tokens.accent : tokens.muted, fontWeight: d.isToday ? '800' : '600' },
                ]}
              >
                {d.label}
              </Text>
            </View>
          );
        })}
      </View>

      <View style={[styles.footer, { borderTopColor: tokens.line }]}>
        <View style={styles.fact}>
          <Text style={[styles.factVal, { color: tokens.ink }]}>{practicedDays}/7</Text>
          <Text style={[styles.factLbl, { color: tokens.muted }]}>{t('Days Practiced')}</Text>
        </View>
        <View style={styles.fact}>
          <Text style={[styles.factVal, { color: tokens.ink }]}>{goalMet}</Text>
          <Text style={[styles.factLbl, { color: tokens.muted }]}>{t('Goal met')}</Text>
        </View>
        <View style={styles.fact}>
          <Text style={[styles.factVal, { color: tokens.ink }]}>{avg}</Text>
          <Text style={[styles.factLbl, { color: tokens.muted }]}>{t('Daily Average')}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderRadius: 16, borderWidth: 1, padding: 16 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  title: { fontSize: 16, fontWeight: '800' },
  sub: { fontSize: 12, fontWeight: '600' },
  chart: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', height: 112, paddingTop: 12 },
  col: { alignItems: 'center', flex: 1, gap: 4 },
  barNum: { fontSize: 10, fontWeight: '700', height: 14 },
  track: { width: 20, height: 76, borderRadius: 8, justifyContent: 'flex-end', overflow: 'hidden' },
  fill: { width: '100%', borderRadius: 8 },
  dayLabel: { fontSize: 11 },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  fact: { alignItems: 'center', flex: 1 },
  factVal: { fontSize: 15, fontWeight: '800' },
  factLbl: { fontSize: 11, marginTop: 2 },
});
