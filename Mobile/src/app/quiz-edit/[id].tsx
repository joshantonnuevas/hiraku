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

interface QuestionDraft {
  id?: string | null;
  kind: 'mc' | 'open';
  prompt: string;
  choices: string[];
  answer: string;
  points: number;
}

export default function QuizEditScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = !id || id === 'new';
  const { be, tokens, t, toast, pendingQuizImport, setPendingQuizImport } = useApp();
  const router = useRouter();

  const [loading, setLoading] = useState(!isNew);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [timeLimit, setTimeLimit] = useState('');
  const [closesAt, setClosesAt] = useState('');
  const [scoreMode, setScoreMode] = useState<'instant' | 'hidden'>('instant');
  const [published, setPublished] = useState(false);
  const [classes, setClasses] = useState<any[]>([]);
  const [classIds, setClassIds] = useState<string[] | null>(null);
  const [questions, setQuestions] = useState<QuestionDraft[]>([
    { kind: 'mc', prompt: '', choices: ['', ''], answer: '0', points: 1 },
  ]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const clsRes = await be.quiz('class_list');
        setClasses(clsRes.classes || []);
        if (isNew) {
          if (pendingQuizImport) {
            const { quiz, errors } = pendingQuizImport;
            setPendingQuizImport(null);
            setTitle(quiz.title || '');
            setDescription(quiz.description || '');
            setTimeLimit(quiz.timeLimit || '');
            if (quiz.questions.length) {
              setQuestions(
                quiz.questions.map((q) => ({
                  kind: q.kind,
                  prompt: q.prompt,
                  choices: q.choices.length ? q.choices : ['', ''],
                  answer: q.answer,
                  points: q.points || 1,
                }))
              );
            }
            toast(
              t(quiz.questions.length === 1 ? 'Imported {n} question.' : 'Imported {n} questions.', {
                n: quiz.questions.length,
              }),
              errors.length ? 'info' : 'good'
            );
          }
          setLoading(false);
          return;
        }
        const q = await be.quiz('quiz_get', { p_quiz: id });
        setTitle(q.title || '');
        setDescription(q.description || '');
        setTimeLimit(q.timeLimit ? String(q.timeLimit) : '');
        setClosesAt(q.closesAt ? q.closesAt.slice(0, 16) : '');
        setScoreMode(q.scoreMode === 'hidden' ? 'hidden' : 'instant');
        setPublished(!!q.published);
        setClassIds(q.classIds || null);
        setQuestions(
          q.questions.map((x: any) => ({
            id: x.id,
            kind: x.kind,
            prompt: x.prompt,
            choices: x.choices || ['', ''],
            answer: String(x.answer ?? ''),
            points: x.points || 1,
          }))
        );
      } catch (e: any) {
        toast(t(e.message), 'bad');
        router.back();
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

  const save = async (publish?: boolean) => {
    setBusy(true);
    try {
      const res = await be.quiz('quiz_save', {
        p_quiz: isNew ? null : id,
        p_data: {
          title,
          description,
          timeLimit: timeLimit.trim() || null,
          closesAt: closesAt.trim() ? new Date(closesAt.trim()).toISOString() : null,
          questions,
        },
      });
      const qid = res.id;
      await be.quiz('quiz_set_score_mode', { p_quiz: qid, p_mode: scoreMode });
      if (classes.length > 1) {
        await be.quiz('quiz_set_classes', { p_quiz: qid, p_classes: classIds });
      }
      if (typeof publish === 'boolean') {
        await be.quiz('quiz_publish', { p_quiz: qid, p_on: publish });
        toast(
          t(
            publish
              ? 'Quiz published. Your students can take it now.'
              : 'Quiz closed. Students can no longer start it.'
          ),
          'good'
        );
      } else {
        toast(t('Quiz saved.'), 'good');
      }
      router.replace('/(tabs)/quizzes');
    } catch (e: any) {
      toast(t(e.message), 'bad');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color={tokens.accent} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg }}>
      <View style={[styles.header, { backgroundColor: tokens.surface, borderBottomColor: tokens.line }]}>
        <TouchableOpacity onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={22} color={tokens.ink} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: tokens.ink }]}>{t(isNew ? 'New Quiz' : 'Edit Quiz')}</Text>
        {!isNew && (
          <TouchableOpacity
            onPress={() => {
              Alert.alert(
                t('Delete this quiz?'),
                t('The quiz and every answer to it will be deleted. This cannot be undone.'),
                [
                  { text: t('Cancel'), style: 'cancel' },
                  {
                    text: t('Delete'),
                    style: 'destructive',
                    onPress: async () => {
                      await be.quiz('quiz_delete', { p_quiz: id });
                      toast(t('Quiz deleted.'));
                      router.replace('/(tabs)/quizzes');
                    },
                  },
                ]
              );
            }}
          >
            <Ionicons name="trash-outline" size={20} color={tokens.bad} />
          </TouchableOpacity>
        )}
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line, gap: 10 }]}>
          <Text style={[styles.lbl, { color: tokens.ink2 }]}>{t('Title')}</Text>
          <TextInput
            style={[styles.input, { backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink }]}
            value={title}
            onChangeText={setTitle}
            placeholder={t('Enter your quiz title')}
            placeholderTextColor={tokens.muted}
            maxLength={120}
          />

          <Text style={[styles.lbl, { color: tokens.ink2 }]}>
            {t('Description')} ({t('Optional')})
          </Text>
          <TextInput
            style={[styles.input, { backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink, minHeight: 64 }]}
            value={description}
            onChangeText={setDescription}
            placeholder={t('Enter your instructions for students')}
            placeholderTextColor={tokens.muted}
            multiline
            maxLength={500}
          />

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.lbl, { color: tokens.ink2 }]}>
                {t('Time Limit')} ({t('Minutes')})
              </Text>
              <TextInput
                style={[styles.input, { backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink }]}
                value={timeLimit}
                onChangeText={setTimeLimit}
                placeholder={t('No Limit')}
                placeholderTextColor={tokens.muted}
                keyboardType="number-pad"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.lbl, { color: tokens.ink2 }]}>{t('Deadline')}</Text>
              <TextInput
                style={[styles.input, { backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink }]}
                value={closesAt}
                onChangeText={setClosesAt}
                placeholder="YYYY-MM-DDTHH:MM"
                placeholderTextColor={tokens.muted}
              />
            </View>
          </View>

          <Text style={[styles.lbl, { color: tokens.ink2 }]}>{t('Show Students Their Score')}</Text>
          <View style={[styles.segRow, { backgroundColor: tokens.surface2 }]}>
            {(
              [
                ['instant', 'Right Away'],
                ['hidden', 'When I Release'],
              ] as const
            ).map(([v, l]) => {
              const on = scoreMode === v;
              return (
                <TouchableOpacity
                  key={v}
                  style={[styles.segBtn, on && { backgroundColor: tokens.accent }]}
                  onPress={() => setScoreMode(v)}
                >
                  <Text style={{ fontSize: 12, fontWeight: '800', color: on ? tokens.accentInk : tokens.ink }}>
                    {t(l)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {classes.length > 1 && (
            <>
              <Text style={[styles.lbl, { color: tokens.ink2 }]}>{t('Give This Quiz To')}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                <TouchableOpacity
                  style={[
                    styles.clsChip,
                    {
                      backgroundColor: classIds === null ? tokens.accentSoft : tokens.surface2,
                      borderColor: classIds === null ? tokens.accent : tokens.line2,
                    },
                  ]}
                  onPress={() => setClassIds(null)}
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.ink }}>{t('All My Classes')}</Text>
                </TouchableOpacity>
                {classes.map((c) => {
                  const on = classIds?.includes(c.id);
                  return (
                    <TouchableOpacity
                      key={c.id}
                      style={[
                        styles.clsChip,
                        {
                          backgroundColor: on ? tokens.accentSoft : tokens.surface2,
                          borderColor: on ? tokens.accent : tokens.line2,
                        },
                      ]}
                      onPress={() => {
                        const cur = classIds || [];
                        const next = on ? cur.filter((x) => x !== c.id) : [...cur, c.id];
                        setClassIds(next.length ? next : null);
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.ink }}>{c.name}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </>
          )}
        </View>

        {questions.map((q, qi) => (
          <View key={qi} style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line, gap: 10 }]}>
            <View style={styles.qHead}>
              <Text style={{ fontWeight: '900', color: tokens.accent }}>
                {t('Question {n}', { n: qi + 1 })} · {t(q.kind === 'mc' ? 'Multiple Choice' : 'Open-Ended')}
              </Text>
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                {qi > 0 && (
                  <TouchableOpacity
                    onPress={() => {
                      const arr = [...questions];
                      [arr[qi - 1], arr[qi]] = [arr[qi], arr[qi - 1]];
                      setQuestions(arr);
                    }}
                  >
                    <Ionicons name="arrow-up" size={18} color={tokens.muted} />
                  </TouchableOpacity>
                )}
                {qi < questions.length - 1 && (
                  <TouchableOpacity
                    onPress={() => {
                      const arr = [...questions];
                      [arr[qi + 1], arr[qi]] = [arr[qi], arr[qi + 1]];
                      setQuestions(arr);
                    }}
                  >
                    <Ionicons name="arrow-down" size={18} color={tokens.muted} />
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  onPress={() => {
                    if (questions.length <= 1) return;
                    setQuestions(questions.filter((_, idx) => idx !== qi));
                  }}
                >
                  <Ionicons name="close-circle-outline" size={20} color={tokens.bad} />
                </TouchableOpacity>
              </View>
            </View>

            <TextInput
              style={[styles.input, { backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink }]}
              value={q.prompt}
              onChangeText={(v) => {
                const arr = [...questions];
                arr[qi] = { ...q, prompt: v };
                setQuestions(arr);
              }}
              placeholder={t('Enter your question')}
              placeholderTextColor={tokens.muted}
              multiline
            />

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.muted }}>{t('Points')}:</Text>
              <TextInput
                style={[styles.input, { width: 70, backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink, paddingVertical: 6 }]}
                value={String(q.points)}
                onChangeText={(v) => {
                  const arr = [...questions];
                  arr[qi] = { ...q, points: Math.max(1, parseInt(v, 10) || 1) };
                  setQuestions(arr);
                }}
                keyboardType="number-pad"
              />
            </View>

            {q.kind === 'mc' ? (
              <View style={{ gap: 8 }}>
                <Text style={{ fontSize: 11, color: tokens.muted }}>{t('Tap the letter of the correct answer.')}</Text>
                {q.choices.map((c, ci) => {
                  const isRight = q.answer === String(ci);
                  return (
                    <View key={ci} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <TouchableOpacity
                        style={[
                          styles.letterBtn,
                          {
                            backgroundColor: isRight ? tokens.good : tokens.surface2,
                            borderColor: isRight ? tokens.good : tokens.line2,
                          },
                        ]}
                        onPress={() => {
                          const arr = [...questions];
                          arr[qi] = { ...q, answer: String(ci) };
                          setQuestions(arr);
                        }}
                      >
                        <Text style={{ fontWeight: '900', color: isRight ? '#fff' : tokens.ink }}>
                          {LETTERS[ci]}
                        </Text>
                      </TouchableOpacity>
                      <TextInput
                        style={[styles.input, { flex: 1, backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink }]}
                        value={c}
                        onChangeText={(v) => {
                          const arr = [...questions];
                          const ch = [...q.choices];
                          ch[ci] = v;
                          arr[qi] = { ...q, choices: ch };
                          setQuestions(arr);
                        }}
                        placeholder={t('Enter choice {x}', { x: LETTERS[ci] })}
                        placeholderTextColor={tokens.muted}
                      />
                      {q.choices.length > 2 && (
                        <TouchableOpacity
                          onPress={() => {
                            const arr = [...questions];
                            const ch = q.choices.filter((_, idx) => idx !== ci);
                            arr[qi] = { ...q, choices: ch, answer: '0' };
                            setQuestions(arr);
                          }}
                        >
                          <Ionicons name="remove-circle-outline" size={20} color={tokens.muted} />
                        </TouchableOpacity>
                      )}
                    </View>
                  );
                })}
                {q.choices.length < 6 && (
                  <TouchableOpacity
                    onPress={() => {
                      const arr = [...questions];
                      arr[qi] = { ...q, choices: [...q.choices, ''] };
                      setQuestions(arr);
                    }}
                  >
                    <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: 13 }}>+ {t('Add Choice')}</Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : (
              <TextInput
                style={[styles.input, { backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink }]}
                value={q.answer}
                onChangeText={(v) => {
                  const arr = [...questions];
                  arr[qi] = { ...q, answer: v };
                  setQuestions(arr);
                }}
                placeholder={t('Enter a model answer')}
                placeholderTextColor={tokens.muted}
                multiline
              />
            )}
          </View>
        ))}

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <TouchableOpacity
            style={[styles.ghostBtn, { flex: 1, backgroundColor: tokens.surface, borderColor: tokens.line2 }]}
            onPress={() =>
              setQuestions([...questions, { kind: 'mc', prompt: '', choices: ['', ''], answer: '0', points: 1 }])
            }
          >
            <Text style={{ fontWeight: '700', color: tokens.ink, fontSize: 13 }}>+ {t('Add Multiple Choice')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.ghostBtn, { flex: 1, backgroundColor: tokens.surface, borderColor: tokens.line2 }]}
            onPress={() => setQuestions([...questions, { kind: 'open', prompt: '', choices: [], answer: '', points: 1 }])}
          >
            <Text style={{ fontWeight: '700', color: tokens.ink, fontSize: 13 }}>+ {t('Add Open-Ended')}</Text>
          </TouchableOpacity>
        </View>

        <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
          <TouchableOpacity
            style={[styles.ghostBtn, { flex: 1, backgroundColor: tokens.surface, borderColor: tokens.line2 }]}
            onPress={() => save()}
            disabled={busy}
          >
            <Text style={{ fontWeight: '800', color: tokens.ink }}>{t(published ? 'Save' : 'Save Draft')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.primaryBtn, { flex: 1, backgroundColor: tokens.accent }]}
            onPress={() => save(!published)}
            disabled={busy}
          >
            <Text style={{ fontWeight: '800', color: tokens.accentInk }}>
              {t(published ? 'Close Quiz' : 'Save and Publish')}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1 },
  headerTitle: { fontSize: 18, fontWeight: '900', flex: 1 },
  scroll: { padding: 14, paddingBottom: 50, gap: 12 },
  panel: { borderRadius: 16, borderWidth: 1, padding: 16 },
  lbl: { fontSize: 12, fontWeight: '800' },
  input: { borderRadius: 10, borderWidth: 1.5, paddingHorizontal: 12, paddingVertical: 9, fontSize: 14 },
  segRow: { flexDirection: 'row', borderRadius: 10, padding: 3, gap: 3 },
  segBtn: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  clsChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1.5 },
  qHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  letterBtn: { width: 34, height: 34, borderRadius: 8, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  ghostBtn: { paddingVertical: 13, borderRadius: 12, borderWidth: 1, alignItems: 'center' },
  primaryBtn: { paddingVertical: 13, borderRadius: 12, alignItems: 'center' },
});
