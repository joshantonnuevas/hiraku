import React, { useEffect, useRef, useState } from 'react';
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
import { fmtDuration } from '../../utils/hiraku';

const LETTERS = 'ABCDEF';

export default function TakeQuizScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { be, tokens, t, toast } = useApp();
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [quiz, setQuiz] = useState<any>(null);
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [leftMs, setLeftMs] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const answersRef = useRef(answers);
  answersRef.current = answers;

  const submitQuiz = async (auto = false) => {
    if (!quiz || submitting) return;
    setSubmitting(true);
    try {
      await be.quiz('quiz_submit', { p_attempt: quiz.attempt, p_answers: answersRef.current });
      toast(t(auto ? 'Time is up. Your answers were handed in.' : 'Handed in. Good work!'), auto ? 'info' : 'good');
      router.replace(`/quiz-result/${id}`);
    } catch (e: any) {
      toast(t(e.message), 'bad');
      setSubmitting(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    let iv: ReturnType<typeof setInterval> | null = null;
    (async () => {
      try {
        const q = await be.quiz('quiz_start', { p_quiz: id });
        if (!mounted) return;
        if (q.status !== 'started') {
          router.replace(`/quiz-result/${id}`);
          return;
        }
        setQuiz(q);
        setLoading(false);

        const skew = Date.now() - Date.parse(q.now);
        const ends = [
          q.timeLimit ? Date.parse(q.startedAt) + q.timeLimit * 60000 : Infinity,
          q.closesAt ? Date.parse(q.closesAt) : Infinity,
        ];
        const endAt = Math.min(...ends) + skew;
        if (Number.isFinite(endAt)) {
          const tick = () => {
            const left = Math.max(0, endAt - Date.now());
            setLeftMs(left);
            if (left <= 0) {
              if (iv) clearInterval(iv);
              submitQuiz(true);
            }
          };
          tick();
          iv = setInterval(tick, 1000);
        }
      } catch (e: any) {
        if (!mounted) return;
        toast(t(e.message), 'bad');
        router.back();
      }
    })();

    return () => {
      mounted = false;
      if (iv) clearInterval(iv);
    };
  }, [id]);

  if (loading || !quiz) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color={tokens.accent} />
      </SafeAreaView>
    );
  }

  const answeredCount = quiz.questions.filter((q: any) =>
    q.kind === 'mc' ? q.id in answers : String(answers[q.id] || '').trim().length > 0
  ).length;
  const missing = quiz.questions.length - answeredCount;

  const confirmHandIn = () => {
    Alert.alert(
      t('Hand In Your Answers?'),
      missing
        ? t(
            missing === 1
              ? '{n} question is still unanswered. You cannot change your answers after handing in.'
              : '{n} questions are still unanswered. You cannot change your answers after handing in.',
            { n: missing }
          )
        : t('You cannot change your answers after handing in.'),
      [
        { text: t('Cancel'), style: 'cancel' },
        { text: t('Hand In'), onPress: () => submitQuiz(false) },
      ]
    );
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg }}>
      <View style={[styles.header, { backgroundColor: tokens.surface, borderBottomColor: tokens.line }]}>
        <TouchableOpacity onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={22} color={tokens.ink} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: tokens.ink }]} numberOfLines={1}>
            {quiz.title}
          </Text>
          <Text style={{ fontSize: 11, color: tokens.muted }}>
            {t('Answered')} {answeredCount} / {quiz.questions.length}
          </Text>
        </View>
        {leftMs !== null && (
          <View style={[styles.timerPill, { backgroundColor: leftMs < 60000 ? tokens.badSoft : tokens.surface2 }]}>
            <Text style={{ fontWeight: '800', fontSize: 12, color: leftMs < 60000 ? tokens.bad : tokens.ink }}>
              {t('{t} left', { t: fmtDuration(leftMs, false, t) })}
            </Text>
          </View>
        )}
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {!!quiz.description && (
          <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
            <Text style={{ color: tokens.ink2, lineHeight: 20 }}>{quiz.description}</Text>
          </View>
        )}

        {quiz.questions.map((q: any, i: number) => (
          <View key={q.id} style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line, gap: 10 }]}>
            <View style={styles.qHead}>
              <Text style={{ fontWeight: '800', color: tokens.accent, fontSize: 13 }}>
                {t('Question {n}', { n: i + 1 })}
              </Text>
              <Text style={{ fontSize: 12, color: tokens.muted }}>
                {t(q.points === 1 ? '{n} Point' : '{n} Points', { n: q.points })}
              </Text>
            </View>
            <Text style={{ fontSize: 16, fontWeight: '700', color: tokens.ink, lineHeight: 22 }}>{q.prompt}</Text>

            {q.kind === 'mc' ? (
              <View style={{ gap: 8 }}>
                {q.choices.map((c: string, ci: number) => {
                  const sel = answers[q.id] === ci;
                  return (
                    <TouchableOpacity
                      key={ci}
                      style={[
                        styles.choiceBtn,
                        {
                          backgroundColor: sel ? tokens.accentSoft : tokens.surface2,
                          borderColor: sel ? tokens.accent : tokens.line2,
                        },
                      ]}
                      onPress={() => setAnswers({ ...answers, [q.id]: ci })}
                    >
                      <Text style={{ fontWeight: '900', color: sel ? tokens.accent : tokens.muted, width: 22 }}>
                        {LETTERS[ci]}.
                      </Text>
                      <Text style={{ flex: 1, color: tokens.ink, fontWeight: sel ? '700' : '500' }}>{c}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : (
              <TextInput
                style={[
                  styles.openInput,
                  { backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink },
                ]}
                value={answers[q.id] || ''}
                onChangeText={(val) => setAnswers({ ...answers, [q.id]: val })}
                placeholder={t('Enter your answer')}
                placeholderTextColor={tokens.muted}
                multiline
                maxLength={2000}
              />
            )}
          </View>
        ))}

        <TouchableOpacity
          style={[styles.primaryBtn, { backgroundColor: tokens.accent, opacity: submitting ? 0.6 : 1 }]}
          onPress={confirmHandIn}
          disabled={submitting}
        >
          <Text style={[styles.primaryBtnTxt, { color: tokens.accentInk }]}>{t('Hand In')}</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1 },
  title: { fontSize: 17, fontWeight: '900' },
  timerPill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 99 },
  scroll: { padding: 14, paddingBottom: 40, gap: 12 },
  panel: { borderRadius: 16, borderWidth: 1, padding: 16 },
  qHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  choiceBtn: { flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 12, borderWidth: 1.5 },
  openInput: { borderRadius: 12, borderWidth: 1.5, padding: 12, fontSize: 15, minHeight: 90, textAlignVertical: 'top' },
  primaryBtn: { paddingVertical: 15, borderRadius: 14, alignItems: 'center', marginTop: 6 },
  primaryBtnTxt: { fontSize: 16, fontWeight: '800' },
});
