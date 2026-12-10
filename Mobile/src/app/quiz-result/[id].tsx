import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../../context/AppContext';

const LETTERS = 'ABCDEF';

export default function QuizResultScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { be, tokens, t, locale, toast } = useApp();
  const router = useRouter();
  const [res, setRes] = useState<any>(null);

  useEffect(() => {
    be.quiz('quiz_my_result', { p_quiz: id })
      .then(setRes)
      .catch((e: any) => {
        toast(t(e.message), 'bad');
        router.back();
      });
  }, [id]);

  if (!res) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color={tokens.accent} />
      </SafeAreaView>
    );
  }

  const when = (iso: string) =>
    new Date(iso).toLocaleString(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg }}>
      <View style={[styles.header, { backgroundColor: tokens.surface, borderBottomColor: tokens.line }]}>
        <TouchableOpacity onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={22} color={tokens.ink} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: tokens.ink }]} numberOfLines={1}>
          {res.title}
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
          <Text style={{ fontSize: 13, color: tokens.muted }}>
            {t('Handed in {when}', { when: when(res.submittedAt) })} {res.late ? `· ${t('Late')}` : ''}
          </Text>
          {res.hidden ? (
            <View style={{ marginTop: 10 }}>
              <Text style={{ fontSize: 18, fontWeight: '900', color: tokens.ink }}>{t('Score Not Released Yet')}</Text>
              <Text style={{ color: tokens.muted, marginTop: 2 }}>{t('Your teacher will release your score later.')}</Text>
            </View>
          ) : (
            <Text style={{ fontSize: 28, fontWeight: '900', color: tokens.accent, marginTop: 8 }}>
              {res.status === 'graded' ? `${res.score} / ${res.maxScore}` : t('Waiting for Grade')}
            </Text>
          )}
          {!!res.feedback && (
            <View style={[styles.fbBox, { backgroundColor: tokens.surface2, borderColor: tokens.line }]}>
              <Text style={{ fontSize: 12, fontWeight: '800', color: tokens.accent }}>
                {t('Feedback From Your Teacher')}
              </Text>
              <Text style={{ color: tokens.ink, marginTop: 4 }}>{res.feedback}</Text>
            </View>
          )}
        </View>

        {res.questions.map((q: any, i: number) => (
          <View key={q.id} style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line, gap: 6 }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '800', color: tokens.accent }}>{t('Question {n}', { n: i + 1 })}</Text>
              <Text style={{ fontWeight: '800', color: q.mark != null ? tokens.ink : tokens.muted }}>
                {q.mark != null ? `${q.mark} / ${q.points}` : t(q.points === 1 ? '{n} Point' : '{n} Points', { n: q.points })}
              </Text>
            </View>
            <Text style={{ fontSize: 15, fontWeight: '700', color: tokens.ink }}>{q.prompt}</Text>
            <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.muted, marginTop: 4 }}>{t('Your Answer')}</Text>
            <Text style={{ color: tokens.ink2 }}>
              {q.kind === 'mc'
                ? q.given != null
                  ? `${LETTERS[q.given]}. ${q.choices[q.given]}`
                  : t('No answer')
                : q.given || t('No answer')}
            </Text>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1 },
  title: { fontSize: 18, fontWeight: '900', flex: 1 },
  scroll: { padding: 14, paddingBottom: 40, gap: 12 },
  panel: { borderRadius: 16, borderWidth: 1, padding: 16 },
  fbBox: { marginTop: 12, padding: 12, borderRadius: 12, borderWidth: 1 },
});
