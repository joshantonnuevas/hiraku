import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useApp } from '../../context/AppContext';

export function GoalRing({ todayCount, dailyGoal }: { todayCount: number; dailyGoal: number }) {
  const { tokens, t } = useApp();
  const R = 42;
  const C = 2 * Math.PI * R;
  const pct = Math.min(1, dailyGoal > 0 ? todayCount / dailyGoal : 0);

  return (
    <View style={styles.wrap}>
      <Svg width={104} height={104} viewBox="0 0 100 100">
        <Circle cx={50} cy={50} r={R} stroke={tokens.line2} strokeWidth={8} fill="none" />
        <Circle
          cx={50}
          cy={50}
          r={R}
          stroke={tokens.accent}
          strokeWidth={8}
          fill="none"
          strokeDasharray={`${C} ${C}`}
          strokeDashoffset={C * (1 - pct)}
          strokeLinecap="round"
          transform="rotate(-90 50 50)"
        />
      </Svg>
      <View style={styles.center}>
        <Text style={[styles.count, { color: tokens.ink }]}>{todayCount}</Text>
        <Text style={[styles.goal, { color: tokens.muted }]}>{t('/ {n} today', { n: dailyGoal })}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: 104, height: 104, alignItems: 'center', justifyContent: 'center' },
  center: { position: 'absolute', alignItems: 'center' },
  count: { fontSize: 22, fontWeight: '800', lineHeight: 24 },
  goal: { fontSize: 10, fontWeight: '600', marginTop: 2 },
});
