import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Alert, StyleSheet, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../../context/AppContext';
import { Avatar } from '../../components/hiraku/Avatar';

export default function QuizResultsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { be, tokens, t, toast } = useApp();
  const router = useRouter();
  const [data, setData] = useState<any>(null);

  const load = async () => {
    try {
      const res = await be.quiz('quiz_results', { p_quiz: id });
      setData(res);
    } catch (e: any) {
      toast(t(e.message), 'bad');
      router.back();
    }
  };

  useFocusEffect(
    useCallback(() => {
      load();
    }, [id])
  );

  if (!data) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color={tokens.accent} />
      </SafeAreaView>
    );
  }

  const graded = data.rows.filter((r: any) => r.status === 'graded');
  const handed = data.rows.filter((r: any) => r.status === 'submitted' || r.status === 'graded').length;
  const avg = graded.length
    ? Math.round(graded.reduce((a: number, r: any) => a + r.score, 0) / graded.length)
    : null;

  const toggleRelease = async () => {
    const nextMode = data.scoreMode === 'hidden' ? 'released' : 'hidden';
    try {
      await be.quiz('quiz_set_score_mode', { p_quiz: id, p_mode: nextMode });
      toast(t(nextMode === 'released' ? 'Scores released. Students can see them now.' : 'Scores hidden from students.'), 'good');
      load();
    } catch (e: any) {
      toast(t(e.message), 'bad');
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg }}>
      <View style={[styles.header, { backgroundColor: tokens.surface, borderBottomColor: tokens.line }]}>
        <TouchableOpacity onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={22} color={tokens.ink} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: tokens.ink }]} numberOfLines={1}>
          {data.title}
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line, gap: 10 }]}>
          <View style={styles.statsRow}>
            <View style={[styles.statBox, { backgroundColor: tokens.surface2 }]}>
              <Text style={{ fontSize: 18, fontWeight: '900', color: tokens.ink }}>{handed}</Text>
              <Text style={{ fontSize: 11, color: tokens.muted }}>{t('Handed In')}</Text>
            </View>
            <View style={[styles.statBox, { backgroundColor: tokens.surface2 }]}>
              <Text style={{ fontSize: 18, fontWeight: '900', color: tokens.ink }}>
                {avg != null ? `${avg}/${data.maxScore}` : '—'}
              </Text>
              <Text style={{ fontSize: 11, color: tokens.muted }}>{t('Average')}</Text>
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity
              style={[styles.smBtn, { backgroundColor: tokens.surface2, borderColor: tokens.line2, flex: 1 }]}
              onPress={() => {
                if (data.scoreMode === 'hidden' && data.rows.some((r: any) => r.status === 'submitted')) {
                  Alert.alert(t('Release scores now?'), t('Some answers are not graded yet. Students will see points for what is graded so far.'), [
                    { text: t('Cancel'), style: 'cancel' },
                    { text: t('Release Scores'), onPress: toggleRelease },
                  ]);
                } else {
                  toggleRelease();
                }
              }}
            >
              <Text style={{ fontWeight: '800', color: tokens.ink, textAlign: 'center', fontSize: 12 }}>
                {t(data.scoreMode === 'hidden' ? 'Release Scores' : 'Hide Scores')}
              </Text>
            </TouchableOpacity>
            {!data.published && (
              <TouchableOpacity
                style={[styles.smBtn, { backgroundColor: tokens.accent, borderColor: tokens.accent, flex: 1 }]}
                onPress={async () => {
                  await be.quiz('quiz_publish', { p_quiz: id, p_on: true });
                  toast(t('Quiz published. Your students can take it now.'), 'good');
                  load();
                }}
              >
                <Text style={{ fontWeight: '800', color: tokens.accentInk, textAlign: 'center', fontSize: 12 }}>
                  {t('Publish')}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line, gap: 10 }]}>
          <Text style={{ fontSize: 16, fontWeight: '900', color: tokens.ink }}>{t('Students')}</Text>
          {data.rows.length ? (
            data.rows.map((r: any) => {
              const canGrade = r.status === 'submitted' || r.status === 'graded';
              const statusLabel =
                r.status === 'submitted'
                  ? t('To Grade')
                  : r.status === 'graded'
                  ? t('Graded')
                  : r.status === 'started'
                  ? t('In Progress')
                  : t('Not Started');
              return (
                <View key={r.id} style={[styles.row, { borderBottomColor: tokens.line }]}>
                  <Avatar avatar={r.avatar} displayName={r.name} username={r.username} size={34} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '800', color: tokens.ink }}>{r.name}</Text>
                    <Text style={{ fontSize: 11, color: tokens.muted }}>
                      {statusLabel} {r.score != null ? `· ${r.score}/${data.maxScore}` : ''}
                    </Text>
                  </View>
                  {canGrade && (
                    <TouchableOpacity
                      style={[
                        styles.smBtn,
                        {
                          backgroundColor: r.status === 'submitted' ? tokens.accent : tokens.surface2,
                          borderColor: r.status === 'submitted' ? tokens.accent : tokens.line2,
                        },
                      ]}
                      onPress={() => router.push(`/quiz-grade/${r.attempt}`)}
                    >
                      <Text
                        style={{
                          fontWeight: '800',
                          fontSize: 12,
                          color: r.status === 'submitted' ? tokens.accentInk : tokens.ink,
                        }}
                      >
                        {t(r.status === 'submitted' ? 'Grade' : 'Review')}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              );
            })
          ) : (
            <Text style={{ color: tokens.muted, fontSize: 13 }}>
              {t('No students in your class yet. Share your class code from the Quizzes page.')}
            </Text>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1 },
  title: { fontSize: 18, fontWeight: '900', flex: 1 },
  scroll: { padding: 14, paddingBottom: 40, gap: 12 },
  panel: { borderRadius: 16, borderWidth: 1, padding: 16 },
  statsRow: { flexDirection: 'row', gap: 10 },
  statBox: { flex: 1, padding: 12, borderRadius: 12, alignItems: 'center' },
  smBtn: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10, borderWidth: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 10, borderBottomWidth: 1 },
});
