import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../../context/AppContext';

const LETTERS = 'ABCDEF';

export default function QuizGradeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { be, tokens, t, toast } = useApp();
  const router = useRouter();

  const [detail, setDetail] = useState<any>(null);
  const [marks, setMarks] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    be.quiz('quiz_attempt_detail', { p_attempt: id })
      .then((d) => {
        setDetail(d);
        setFeedback(d.feedback || '');
        const init: Record<string, string> = {};
        d.questions.forEach((q: any) => {
          init[q.id] = q.mark != null ? String(q.mark) : '';
        });
        setMarks(init);
      })
      .catch((e: any) => {
        toast(t(e.message), 'bad');
        router.back();
      });
  }, [id]);

  if (!detail) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color={tokens.accent} />
      </SafeAreaView>
    );
  }

  const saveGrades = async () => {
    const send: Record<string, number> = {};
    for (const q of detail.questions) {
      const raw = marks[q.id]?.trim();
      if (!raw) continue;
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 0 || n > q.points) {
        toast(t('Points for a question must be 0 to {n}.', { n: q.points }), 'bad');
        return;
      }
      send[q.id] = n;
    }
    setBusy(true);
    try {
      const r = await be.quiz('quiz_grade', { p_attempt: detail.attempt, p_marks: send, p_feedback: feedback });
      toast(
        t(r.status === 'graded' ? 'Grades saved. The student can see their score.' : 'Saved. Some answers still need points.'),
        'good'
      );
      router.back();
    } catch (e: any) {
      toast(t(e.message), 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg }}>
      <View style={[styles.header, { backgroundColor: tokens.surface, borderBottomColor: tokens.line }]}>
        <TouchableOpacity onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={22} color={tokens.ink} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: tokens.ink }]} numberOfLines={1}>
            {detail.student?.name}
          </Text>
          <Text style={{ fontSize: 11, color: tokens.muted }}>{detail.title}</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {detail.questions.map((q: any, i: number) => (
          <View key={q.id} style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line, gap: 8 }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '800', color: tokens.accent }}>{t('Question {n}', { n: i + 1 })}</Text>
              <Text style={{ fontSize: 12, color: tokens.muted }}>
                {t(q.points === 1 ? '{n} Point' : '{n} Points', { n: q.points })}
              </Text>
            </View>
            <Text style={{ fontSize: 15, fontWeight: '700', color: tokens.ink }}>{q.prompt}</Text>

            <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.muted }}>{t('Their Answer')}</Text>
            <Text style={{ color: tokens.ink2 }}>
              {q.kind === 'mc'
                ? q.given != null
                  ? `${LETTERS[q.given]}. ${q.choices[q.given]}`
                  : t('Left blank.')
                : q.given || t('Left blank.')}
            </Text>

            {q.kind === 'open' && !!q.answer && (
              <Text style={{ fontSize: 12, color: tokens.muted }}>
                {t('Model Answer')}: {q.answer}
              </Text>
            )}

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
              <TextInput
                style={[styles.input, { width: 70, backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink }]}
                value={marks[q.id] || ''}
                onChangeText={(v) => setMarks({ ...marks, [q.id]: v })}
                keyboardType="number-pad"
                placeholder="0"
                placeholderTextColor={tokens.muted}
              />
              <Text style={{ color: tokens.muted, fontWeight: '700' }}>/ {q.points}</Text>
              <TouchableOpacity
                style={[styles.smBtn, { backgroundColor: tokens.goodSoft, borderColor: tokens.good }]}
                onPress={() => setMarks({ ...marks, [q.id]: String(q.points) })}
              >
                <Text style={{ fontSize: 11, fontWeight: '800', color: tokens.good }}>{t('Full Points')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.smBtn, { backgroundColor: tokens.badSoft, borderColor: tokens.bad }]}
                onPress={() => setMarks({ ...marks, [q.id]: '0' })}
              >
                <Text style={{ fontSize: 11, fontWeight: '800', color: tokens.bad }}>{t('Zero')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}

        <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line, gap: 8 }]}>
          <Text style={{ fontWeight: '800', color: tokens.ink2, fontSize: 13 }}>{t('Feedback')}</Text>
          <TextInput
            style={[styles.input, { backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink, minHeight: 80, textAlignVertical: 'top' }]}
            value={feedback}
            onChangeText={setFeedback}
            placeholder={t('Enter your feedback for the student')}
            placeholderTextColor={tokens.muted}
            multiline
            maxLength={1000}
          />
        </View>

        <TouchableOpacity
          style={[styles.primaryBtn, { backgroundColor: tokens.accent, opacity: busy ? 0.6 : 1 }]}
          onPress={saveGrades}
          disabled={busy}
        >
          <Text style={{ fontWeight: '800', color: tokens.accentInk, fontSize: 15 }}>{t('Save Grades')}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.ghostBtn, { backgroundColor: tokens.surface, borderColor: tokens.bad }]}
          onPress={() => {
            Alert.alert(
              t('Let {name} retake the quiz?', { name: detail.student?.name }),
              t('Their answers and score for this quiz will be deleted so they can start again.'),
              [
                { text: t('Cancel'), style: 'cancel' },
                {
                  text: t('Delete Answers'),
                  style: 'destructive',
                  onPress: async () => {
                    await be.quiz('quiz_reset_attempt', { p_attempt: detail.attempt });
                    toast(t('Answers deleted. They can take the quiz again.'));
                    router.back();
                  },
                },
              ]
            );
          }}
        >
          <Text style={{ fontWeight: '700', color: tokens.bad }}>{t('Let Them Retake the Quiz')}</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1 },
  title: { fontSize: 18, fontWeight: '900' },
  scroll: { padding: 14, paddingBottom: 40, gap: 12 },
  panel: { borderRadius: 16, borderWidth: 1, padding: 16 },
  input: { borderRadius: 10, borderWidth: 1.5, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14 },
  smBtn: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, borderWidth: 1 },
  primaryBtn: { paddingVertical: 14, borderRadius: 12, alignItems: 'center' },
  ghostBtn: { paddingVertical: 13, borderRadius: 12, borderWidth: 1, alignItems: 'center' },
});
