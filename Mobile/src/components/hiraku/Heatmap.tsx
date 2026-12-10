import React, { useMemo } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { useApp } from '../../context/AppContext';
import { addDays, dateKey } from '../../utils/hiraku';

export function Heatmap({
  activity,
  goal,
  weeks = 18,
}: {
  activity: Record<string, number>;
  goal: number;
  weeks?: number;
}) {
  const { tokens, t } = useApp();

  const { grid, total } = useMemo(() => {
    const today = new Date();
    const dayOfWeek = today.getDay(); // 0 = Sun
    const end = today;
    const start = addDays(end, -(weeks * 7 - 1 + dayOfWeek));
    const cols: { date: string; count: number; level: number }[][] = [];
    let sum = 0;

    let cur = new Date(start);
    for (let w = 0; w < weeks; w++) {
      const col: { date: string; count: number; level: number }[] = [];
      for (let r = 0; r < 7; r++) {
        const k = dateKey(cur);
        const future = cur > today;
        const count = future ? 0 : activity[k] || 0;
        sum += count;
        let lvl = 0;
        if (count > 0) {
          const ratio = count / Math.max(1, goal);
          if (ratio >= 1) lvl = 4;
          else if (ratio >= 0.66) lvl = 3;
          else if (ratio >= 0.33) lvl = 2;
          else lvl = 1;
        }
        col.push({ date: k, count, level: future ? -1 : lvl });
        cur = addDays(cur, 1);
      }
      cols.push(col);
    }
    return { grid: cols, total: sum };
  }, [activity, goal, weeks]);

  const colors = [tokens.h0, tokens.h1, tokens.h2, tokens.h3, tokens.h4];

  return (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        <View style={styles.grid}>
          {grid.map((col, ci) => (
            <View key={ci} style={styles.col}>
              {col.map((cell, ri) => (
                <View
                  key={ri}
                  style={[
                    styles.cell,
                    {
                      backgroundColor: cell.level < 0 ? 'transparent' : colors[cell.level],
                    },
                  ]}
                />
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
      <View style={styles.legendRow}>
        <Text style={[styles.legendText, { color: tokens.muted }]}>
          {t('Shades follow your daily goal of {n}.', { n: goal })}
        </Text>
        <View style={styles.scale}>
          <Text style={[styles.scaleLbl, { color: tokens.muted }]}>{t('Less')}</Text>
          {colors.map((c, idx) => (
            <View key={idx} style={[styles.scaleBox, { backgroundColor: c }]} />
          ))}
          <Text style={[styles.scaleLbl, { color: tokens.muted }]}>{t('More')}</Text>
        </View>
      </View>
      <Text style={{ display: 'none' }}>{total}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingVertical: 4 },
  grid: { flexDirection: 'row', gap: 3 },
  col: { gap: 3 },
  cell: { width: 12, height: 12, borderRadius: 3 },
  legendRow: { marginTop: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  legendText: { fontSize: 11 },
  scale: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  scaleLbl: { fontSize: 10 },
  scaleBox: { width: 10, height: 10, borderRadius: 2 },
});
