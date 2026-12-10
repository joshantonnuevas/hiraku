import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Switch,
  Modal,
  Alert,
  StyleSheet,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../../context/AppContext';
import { TopBar } from '../../components/hiraku/TopBar';
import { Avatar } from '../../components/hiraku/Avatar';
import { parseQuizText } from '../../services/quizParser';

export default function QuizzesScreen() {
  const { be, me, tokens, t, locale, toast, setPendingQuizImport } = useApp();
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [data, setData] = useState<any>(null);
  const [classes, setClasses] = useState<any[] | null>(null);
  const [selClassId, setSelClassId] = useState<string | null>(null);

  // Inputs
  const [joinCode, setJoinCode] = useState('');
  const [addUsername, setAddUsername] = useState('');
  const [classModal, setClassModal] = useState<'new' | 'rename' | null>(null);
  const [classNameInput, setClassNameInput] = useState('');
  const [importModal, setImportModal] = useState(false);
  const [importText, setImportText] = useState('');

  const when = (iso?: string | null) =>
    iso ? new Date(iso).toLocaleString(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';

  const load = async () => {
    setErr('');
    try {
      const res = await be.quiz('quiz_list');
      setData(res);
      if (res.role === 'teacher') {
        const clsRes = await be.quiz('class_list');
        setClasses(clsRes.classes);
        const saved = await AsyncStorage.getItem('hiraku-class-sel');
        setSelClassId((cur) => {
          const target = cur || saved;
          if (target && clsRes.classes.some((c: any) => c.id === target)) return target;
          return clsRes.classes[0]?.id || null;
        });
      }
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      if (me) load();
    }, [me])
  );

  useEffect(() => {
    if (selClassId) AsyncStorage.setItem('hiraku-class-sel', selClassId).catch(() => {});
  }, [selClassId]);

  if (!me) return null;

  const isTeacher = data?.role === 'teacher';
  const curCls = classes?.find((c) => c.id === selClassId) || classes?.[0];

  const handleImportFile = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: ['text/plain', '*/*'] });
      if (res.canceled || !res.assets[0]) return;
      const file = new File(res.assets[0].uri);
      const txt = await file.text();
      const parsed = parseQuizText(txt);
      setPendingQuizImport(parsed);
      router.push('/quiz-edit/new');
    } catch (e: any) {
      toast(t(e.message || 'Could not read that file.'), 'bad');
    }
  };

  const handleImportPaste = () => {
    if (!importText.trim()) return;
    const parsed = parseQuizText(importText);
    setImportModal(false);
    setImportText('');
    setPendingQuizImport(parsed);
    router.push('/quiz-edit/new');
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg }} edges={['top']}>
      <TopBar />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
          <Text style={[styles.h1, { color: tokens.ink }]}>{t('Quizzes')}</Text>
          <Text style={[styles.muted, { color: tokens.muted, marginTop: 4 }]}>
            {t(isTeacher ? 'Build quizzes, run your classes and grade answers.' : 'Quizzes and exams from your teachers.')}
          </Text>
          {isTeacher && (
            <View style={styles.headActions}>
              <TouchableOpacity
                style={[styles.ghostBtn, { backgroundColor: tokens.surface2, borderColor: tokens.line2, flex: 1 }]}
                onPress={() => setImportModal(true)}
              >
                <Ionicons name="document-text-outline" size={16} color={tokens.ink} />
                <Text style={{ fontWeight: '700', color: tokens.ink, fontSize: 13 }}>{t('Import Text')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: tokens.accent, flex: 1 }]}
                onPress={() => {
                  setPendingQuizImport(null);
                  router.push('/quiz-edit/new');
                }}
              >
                <Ionicons name="add" size={18} color={tokens.accentInk} />
                <Text style={{ fontWeight: '800', color: tokens.accentInk, fontSize: 13 }}>{t('New Quiz')}</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        {loading ? (
          <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line, alignItems: 'center' }]}>
            <Text style={{ color: tokens.muted }}>{t('Loading…')}</Text>
          </View>
        ) : err ? (
          <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line, gap: 8 }]}>
            <Text style={[styles.h2, { color: tokens.ink }]}>{t('Something Went Wrong')}</Text>
            <Text style={{ color: tokens.muted }}>{t(err)}</Text>
          </View>
        ) : isTeacher ? (
          <>
            {/* Teacher Quizzes */}
            <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
              <View style={styles.panelHead}>
                <Text style={[styles.h2, { color: tokens.ink }]}>{t('Your Quizzes')}</Text>
                <Text style={{ color: tokens.muted, fontSize: 12 }}>{data.quizzes.length}</Text>
              </View>
              {data.quizzes.length ? (
                <View style={{ gap: 10, marginTop: 12 }}>
                  {data.quizzes.map((q: any) => (
                    <View
                      key={q.id}
                      style={[styles.quizCard, { backgroundColor: tokens.surface2, borderColor: tokens.line }]}
                    >
                      <Text style={{ fontSize: 16, fontWeight: '800', color: tokens.ink }}>{q.title}</Text>
                      <Text style={{ fontSize: 12, color: tokens.muted, marginTop: 2 }}>
                        {t(q.questions === 1 ? '{n} Question' : '{n} Questions', { n: q.questions })} ·{' '}
                        {t(q.points === 1 ? '{n} Point' : '{n} Points', { n: q.points })} ·{' '}
                        {q.timeLimit ? t('{n} Min', { n: q.timeLimit }) : t('No Time Limit')}
                      </Text>
                      <View style={styles.pillsRow}>
                        <View
                          style={[
                            styles.pill,
                            { backgroundColor: q.published && !q.closed ? tokens.goodSoft : tokens.surface },
                          ]}
                        >
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: '700',
                              color: q.published && !q.closed ? tokens.good : tokens.muted,
                            }}
                          >
                            {q.published ? (q.closed ? t('Closed') : t('Published')) : t('Draft')}
                          </Text>
                        </View>
                        {q.closesAt && !q.closed && (
                          <View style={[styles.pill, { backgroundColor: tokens.surface }]}>
                            <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.muted }}>
                              {t('Due {when}', { when: when(q.closesAt) })}
                            </Text>
                          </View>
                        )}
                        {q.toGrade > 0 && (
                          <View style={[styles.pill, { backgroundColor: tokens.badSoft }]}>
                            <Text style={{ fontSize: 11, fontWeight: '800', color: tokens.bad }}>
                              {t('{n} To Grade', { n: q.toGrade })}
                            </Text>
                          </View>
                        )}
                      </View>
                      <View style={styles.quizBtns}>
                        <TouchableOpacity
                          style={[styles.smBtn, { backgroundColor: tokens.surface, borderColor: tokens.line2 }]}
                          onPress={() => router.push(`/quiz-edit/${q.id}`)}
                        >
                          <Text style={{ fontWeight: '700', color: tokens.ink, fontSize: 12 }}>{t('Edit')}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[
                            styles.smBtn,
                            {
                              backgroundColor: q.toGrade ? tokens.accent : tokens.surface,
                              borderColor: q.toGrade ? tokens.accent : tokens.line2,
                            },
                          ]}
                          onPress={() => router.push(`/quiz-results/${q.id}`)}
                        >
                          <Text
                            style={{
                              fontWeight: '800',
                              color: q.toGrade ? tokens.accentInk : tokens.ink,
                              fontSize: 12,
                            }}
                          >
                            {t('Results')}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={{ color: tokens.muted, marginTop: 10, fontSize: 13 }}>
                  {t('No quizzes yet. Start one from scratch or import a PDF.')}
                </Text>
              )}
            </View>

            {/* Teacher Classes */}
            {curCls && (
              <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line, gap: 12 }]}>
                <View style={styles.panelHead}>
                  <Text style={[styles.h2, { color: tokens.ink }]}>{t('Your Classes')}</Text>
                  <TouchableOpacity
                    style={[styles.smBtn, { backgroundColor: tokens.surface2, borderColor: tokens.line2 }]}
                    onPress={() => {
                      setClassNameInput('');
                      setClassModal('new');
                    }}
                  >
                    <Text style={{ fontWeight: '700', color: tokens.ink, fontSize: 12 }}>+ {t('New Class')}</Text>
                  </TouchableOpacity>
                </View>

                {classes && classes.length > 1 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    {classes.map((c) => {
                      const on = c.id === curCls.id;
                      return (
                        <TouchableOpacity
                          key={c.id}
                          style={[
                            styles.tabChip,
                            {
                              backgroundColor: on ? tokens.accent : tokens.surface2,
                              borderColor: on ? tokens.accent : tokens.line2,
                            },
                          ]}
                          onPress={() => setSelClassId(c.id)}
                        >
                          <Text style={{ fontWeight: '800', color: on ? tokens.accentInk : tokens.ink, fontSize: 12 }}>
                            {c.name} {c.pending.length ? `(${c.pending.length})` : ''}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                )}

                <View style={styles.panelHead}>
                  <View>
                    <Text style={{ fontSize: 16, fontWeight: '800', color: tokens.ink }}>{curCls.name}</Text>
                    <Text style={{ fontSize: 12, color: tokens.muted }}>
                      {t(curCls.students.length === 1 ? '{n} Student' : '{n} Students', {
                        n: curCls.students.length,
                      })}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <TouchableOpacity
                      onPress={() => {
                        setClassNameInput(curCls.name);
                        setClassModal('rename');
                      }}
                    >
                      <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: 12 }}>{t('Rename')}</Text>
                    </TouchableOpacity>
                    {classes && classes.length > 1 && (
                      <TouchableOpacity
                        onPress={() => {
                          Alert.alert(t('Delete {name}?', { name: curCls.name }), t('Its students leave this class and its code stops working. Answers they handed in are kept.'), [
                            { text: t('Cancel'), style: 'cancel' },
                            {
                              text: t('Delete'),
                              style: 'destructive',
                              onPress: async () => {
                                await be.quiz('class_delete', { p_class: curCls.id });
                                toast(t('Class deleted.'));
                                load();
                              },
                            },
                          ]);
                        }}
                      >
                        <Text style={{ color: tokens.bad, fontWeight: '700', fontSize: 12 }}>{t('Delete')}</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>

                <View style={[styles.codeBox, { backgroundColor: tokens.surface2, borderColor: tokens.line }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 11, color: tokens.muted, fontWeight: '700' }}>{t('Class Code')}</Text>
                    <Text style={{ fontSize: 22, fontWeight: '900', color: tokens.ink, letterSpacing: 2 }}>
                      {curCls.code}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={[styles.smBtn, { backgroundColor: tokens.surface, borderColor: tokens.line2 }]}
                    onPress={async () => {
                      await Clipboard.setStringAsync(curCls.code);
                      toast(t('Class code copied.'), 'good');
                    }}
                  >
                    <Text style={{ fontWeight: '700', color: tokens.ink, fontSize: 12 }}>{t('Copy')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.smBtn, { backgroundColor: tokens.surface, borderColor: tokens.line2 }]}
                    onPress={() => {
                      Alert.alert(t('Make a New Code?'), t('Students who already joined stay in your class. The old code stops working.'), [
                        { text: t('Cancel'), style: 'cancel' },
                        {
                          text: t('New Code'),
                          onPress: async () => {
                            await be.quiz('class_new_code', { p_class: curCls.id });
                            load();
                          },
                        },
                      ]);
                    }}
                  >
                    <Text style={{ fontWeight: '700', color: tokens.ink, fontSize: 12 }}>{t('New Code')}</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.switchRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '700', color: tokens.ink }}>
                      {t('Approve Students Before They Join')}
                    </Text>
                    <Text style={{ fontSize: 11, color: tokens.muted }}>
                      {t(
                        curCls.needsApproval
                          ? 'Students who enter the code wait until you approve them.'
                          : 'Anyone with the code joins right away.'
                      )}
                    </Text>
                  </View>
                  <Switch
                    value={!!curCls.needsApproval}
                    onValueChange={async (v) => {
                      await be.quiz('class_update', { p_class: curCls.id, p_name: null, p_needs_approval: v });
                      load();
                    }}
                    trackColor={{ true: tokens.accent }}
                  />
                </View>

                {curCls.pending.length > 0 && (
                  <View style={{ gap: 8 }}>
                    <Text style={{ fontWeight: '800', color: tokens.accent, fontSize: 13 }}>
                      {t('Waiting for Approval')} ({curCls.pending.length})
                    </Text>
                    {curCls.pending.map((st: any) => (
                      <View key={st.id} style={[styles.personRow, { borderBottomColor: tokens.line }]}>
                        <Avatar avatar={st.avatar} displayName={st.name} username={st.username} size={32} />
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontWeight: '700', color: tokens.ink }}>{st.name}</Text>
                          <Text style={{ fontSize: 11, color: tokens.muted }}>@{st.username}</Text>
                        </View>
                        <TouchableOpacity
                          style={[styles.smBtn, { borderColor: tokens.line2 }]}
                          onPress={async () => {
                            await be.quiz('class_approve', { p_class: curCls.id, p_student: st.id, p_ok: false });
                            load();
                          }}
                        >
                          <Text style={{ fontSize: 12, color: tokens.muted, fontWeight: '700' }}>{t('Decline')}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.smBtn, { backgroundColor: tokens.accent, borderColor: tokens.accent }]}
                          onPress={async () => {
                            await be.quiz('class_approve', { p_class: curCls.id, p_student: st.id, p_ok: true });
                            load();
                          }}
                        >
                          <Text style={{ fontSize: 12, color: tokens.accentInk, fontWeight: '800' }}>{t('Approve')}</Text>
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                )}

                <View style={styles.inlineForm}>
                  <TextInput
                    style={[styles.input, { flex: 1, backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink }]}
                    value={addUsername}
                    onChangeText={setAddUsername}
                    placeholder={t("Enter a student's username")}
                    placeholderTextColor={tokens.muted}
                    autoCapitalize="none"
                  />
                  <TouchableOpacity
                    style={[styles.smBtn, { backgroundColor: tokens.accent, borderColor: tokens.accent, justifyContent: 'center' }]}
                    onPress={async () => {
                      if (!addUsername.trim()) return;
                      try {
                        const r = await be.quiz('class_add_student', {
                          p_class: curCls.id,
                          p_username: addUsername.trim(),
                        });
                        setAddUsername('');
                        toast(t('{name} was added to {class}.', { name: r.name, class: curCls.name }), 'good');
                        load();
                      } catch (e: any) {
                        toast(t(e.message), 'bad');
                      }
                    }}
                  >
                    <Text style={{ color: tokens.accentInk, fontWeight: '800' }}>{t('Add')}</Text>
                  </TouchableOpacity>
                </View>

                {curCls.students.length > 0 ? (
                  <View style={{ gap: 8 }}>
                    {curCls.students.map((st: any) => (
                      <View key={st.id} style={[styles.personRow, { borderBottomColor: tokens.line }]}>
                        <Avatar avatar={st.avatar} displayName={st.name} username={st.username} size={32} />
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontWeight: '700', color: tokens.ink }}>{st.name}</Text>
                          <Text style={{ fontSize: 11, color: tokens.muted }}>@{st.username}</Text>
                        </View>
                        <TouchableOpacity
                          onPress={() => {
                            Alert.alert(t('Remove {name}?', { name: st.name }), t('They will no longer see your quizzes. Answers they already handed in are kept.'), [
                              { text: t('Cancel'), style: 'cancel' },
                              {
                                text: t('Remove'),
                                style: 'destructive',
                                onPress: async () => {
                                  await be.quiz('class_remove_student', { p_class: curCls.id, p_student: st.id });
                                  load();
                                },
                              },
                            ]);
                          }}
                        >
                          <Text style={{ color: tokens.bad, fontWeight: '700', fontSize: 12 }}>{t('Remove')}</Text>
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                ) : (
                  <Text style={{ color: tokens.muted, fontSize: 12 }}>
                    {t('No students yet. Share the class code or add them by username.')}
                  </Text>
                )}
              </View>
            )}
          </>
        ) : (
          <>
            {/* Student Join Class */}
            <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line, gap: 10 }]}>
              <Text style={[styles.h2, { color: tokens.ink }]}>{t('Join a Class')}</Text>
              <View style={styles.inlineForm}>
                <TextInput
                  style={[styles.input, { flex: 1, backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink }]}
                  value={joinCode}
                  onChangeText={setJoinCode}
                  placeholder={t('Enter your class code')}
                  placeholderTextColor={tokens.muted}
                  autoCapitalize="characters"
                />
                <TouchableOpacity
                  style={[styles.smBtn, { backgroundColor: tokens.accent, borderColor: tokens.accent, justifyContent: 'center' }]}
                  onPress={async () => {
                    if (!joinCode.trim()) return;
                    try {
                      const r = await be.quiz('class_join', { p_code: joinCode.trim() });
                      setJoinCode('');
                      toast(
                        r.pending
                          ? t('Request sent. You will see quizzes from {class} once {name} approves you.', {
                              class: r.className,
                              name: r.name,
                            })
                          : t('You joined {class} with {name}.', { class: r.className, name: r.name }),
                        'good'
                      );
                      load();
                    } catch (e: any) {
                      toast(t(e.message), 'bad');
                    }
                  }}
                >
                  <Text style={{ color: tokens.accentInk, fontWeight: '800' }}>{t('Join')}</Text>
                </TouchableOpacity>
              </View>

              {data.classes.length > 0 ? (
                <View style={{ gap: 8, marginTop: 4 }}>
                  <Text style={{ fontWeight: '800', color: tokens.ink2, fontSize: 12 }}>{t('Your Teachers')}</Text>
                  {data.classes.map((c: any) => (
                    <View key={c.id} style={[styles.personRow, { borderBottomColor: tokens.line }]}>
                      <Avatar
                        avatar={c.teacher?.avatar}
                        displayName={c.teacher?.name}
                        username={c.teacher?.username}
                        size={32}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontWeight: '700', color: tokens.ink }}>{c.name}</Text>
                        <Text style={{ fontSize: 11, color: tokens.muted }}>
                          {c.teacher?.name} {c.pending ? `· ${t('Waiting for Approval')}` : ''}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => {
                          Alert.alert(
                            t(c.pending ? 'Cancel your request?' : 'Leave {name}?', { name: c.name }),
                            t(c.pending ? 'You can ask again with the class code.' : 'You will no longer see quizzes for this class.'),
                            [
                              { text: t('Cancel'), style: 'cancel' },
                              {
                                text: t(c.pending ? 'Cancel Request' : 'Leave'),
                                style: 'destructive',
                                onPress: async () => {
                                  await be.quiz('class_leave', { p_class: c.id });
                                  load();
                                },
                              },
                            ]
                          );
                        }}
                      >
                        <Text style={{ color: tokens.bad, fontWeight: '700', fontSize: 12 }}>
                          {t(c.pending ? 'Cancel Request' : 'Leave')}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={{ color: tokens.muted, fontSize: 12 }}>{t('You have not joined a class yet.')}</Text>
              )}
            </View>

            {/* Student Quizzes List */}
            <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line, gap: 10 }]}>
              <Text style={[styles.h2, { color: tokens.ink }]}>{t('Quizzes')}</Text>
              {data.quizzes.length ? (
                data.quizzes.map((q: any) => {
                  const done = q.status === 'graded' || q.status === 'submitted';
                  const closed = q.closed && !done && q.status !== 'started';
                  return (
                    <View
                      key={q.id}
                      style={[styles.quizCard, { backgroundColor: tokens.surface2, borderColor: tokens.line }]}
                    >
                      <Text style={{ fontSize: 16, fontWeight: '800', color: tokens.ink }}>{q.title}</Text>
                      <Text style={{ fontSize: 12, color: tokens.muted, marginTop: 2 }}>
                        {t('From {name}', { name: q.teacher })} ·{' '}
                        {t(q.questions === 1 ? '{n} Question' : '{n} Questions', { n: q.questions })} ·{' '}
                        {q.timeLimit ? t('{n} Min', { n: q.timeLimit }) : t('No Time Limit')}
                      </Text>
                      {q.status === 'graded' && q.score != null && (
                        <Text style={{ fontWeight: '800', color: tokens.good, marginTop: 4 }}>
                          {q.score} / {q.points}
                        </Text>
                      )}
                      {q.status === 'submitted' && (
                        <Text style={{ fontWeight: '700', color: tokens.muted, marginTop: 4 }}>
                          {q.hidden ? t('Score Not Released Yet') : t('Waiting for Grade')}
                        </Text>
                      )}
                      <View style={{ marginTop: 10 }}>
                        {done ? (
                          <TouchableOpacity
                            style={[styles.smBtn, { backgroundColor: tokens.surface, borderColor: tokens.line2, alignSelf: 'flex-start' }]}
                            onPress={() => router.push(`/quiz-result/${q.id}`)}
                          >
                            <Text style={{ fontWeight: '700', color: tokens.ink, fontSize: 12 }}>
                              {q.status === 'graded' ? t('View Result') : t('View')}
                            </Text>
                          </TouchableOpacity>
                        ) : !closed ? (
                          <TouchableOpacity
                            style={[styles.smBtn, { backgroundColor: tokens.accent, borderColor: tokens.accent, alignSelf: 'flex-start' }]}
                            onPress={() => router.push(`/quiz/${q.id}`)}
                          >
                            <Text style={{ fontWeight: '800', color: tokens.accentInk, fontSize: 12 }}>
                              {q.status === 'started' ? t('Continue') : t('Start Quiz')}
                            </Text>
                          </TouchableOpacity>
                        ) : (
                          <Text style={{ color: tokens.bad, fontWeight: '700', fontSize: 12 }}>{t('Closed')}</Text>
                        )}
                      </View>
                    </View>
                  );
                })
              ) : (
                <Text style={{ color: tokens.muted, fontSize: 13 }}>
                  {t(
                    data.classes.some((c: any) => !c.pending)
                      ? 'No quizzes yet. New ones from your teacher show up here.'
                      : 'Join a class with the code from your teacher to see their quizzes.'
                  )}
                </Text>
              )}
            </View>
          </>
        )}
      </ScrollView>

      {/* Class Create / Rename Modal */}
      <Modal visible={!!classModal} transparent animationType="fade" onRequestClose={() => setClassModal(null)}>
        <Pressable style={styles.backdrop} onPress={() => setClassModal(null)}>
          <Pressable
            style={[styles.modalCard, { backgroundColor: tokens.surface, borderColor: tokens.line }]}
            onPress={(e) => e.stopPropagation()}
          >
            <Text style={[styles.h2, { color: tokens.ink }]}>
              {t(classModal === 'new' ? 'New Class' : 'Rename Class')}
            </Text>
            <TextInput
              style={[styles.input, { backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink, marginTop: 12 }]}
              value={classNameInput}
              onChangeText={setClassNameInput}
              placeholder={t('Enter a class name')}
              placeholderTextColor={tokens.muted}
              maxLength={60}
            />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <TouchableOpacity
                style={[styles.ghostBtn, { flex: 1, backgroundColor: tokens.surface2, borderColor: tokens.line2 }]}
                onPress={() => setClassModal(null)}
              >
                <Text style={{ fontWeight: '700', color: tokens.ink }}>{t('Cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryBtn, { flex: 1, backgroundColor: tokens.accent }]}
                onPress={async () => {
                  const name = classNameInput.trim();
                  if (!name) return;
                  try {
                    if (classModal === 'new') {
                      const r = await be.quiz('class_create', { p_name: name });
                      setSelClassId(r.id);
                      toast(t('Class created.'), 'good');
                    } else if (curCls) {
                      await be.quiz('class_update', { p_class: curCls.id, p_name: name, p_needs_approval: null });
                    }
                    setClassModal(null);
                    load();
                  } catch (e: any) {
                    toast(t(e.message), 'bad');
                  }
                }}
              >
                <Text style={{ fontWeight: '800', color: tokens.accentInk }}>
                  {t(classModal === 'new' ? 'Create' : 'Save')}
                </Text>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Import Quiz Text / File Modal */}
      <Modal visible={importModal} transparent animationType="fade" onRequestClose={() => setImportModal(false)}>
        <Pressable style={styles.backdrop} onPress={() => setImportModal(false)}>
          <Pressable
            style={[styles.modalCard, { backgroundColor: tokens.surface, borderColor: tokens.line }]}
            onPress={(e) => e.stopPropagation()}
          >
            <Text style={[styles.h2, { color: tokens.ink }]}>{t('Import Text')}</Text>
            <TouchableOpacity
              style={[styles.ghostBtn, { backgroundColor: tokens.surface2, borderColor: tokens.line2, marginTop: 10 }]}
              onPress={() => {
                setImportModal(false);
                handleImportFile();
              }}
            >
              <Ionicons name="folder-open-outline" size={16} color={tokens.ink} />
              <Text style={{ fontWeight: '700', color: tokens.ink }}>{t('Import Text')} (.txt)</Text>
            </TouchableOpacity>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: tokens.surface2,
                  borderColor: tokens.line2,
                  color: tokens.ink,
                  marginTop: 10,
                  minHeight: 120,
                  textAlignVertical: 'top',
                },
              ]}
              value={importText}
              onChangeText={setImportText}
              placeholder={'QUIZ: N5 Check\n1. [MC] Question...\nA. Choice 1\nB. Choice 2\nANSWER: A'}
              placeholderTextColor={tokens.muted}
              multiline
            />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              <TouchableOpacity
                style={[styles.ghostBtn, { flex: 1, backgroundColor: tokens.surface2, borderColor: tokens.line2 }]}
                onPress={() => setImportModal(false)}
              >
                <Text style={{ fontWeight: '700', color: tokens.ink }}>{t('Cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryBtn, { flex: 1, backgroundColor: tokens.accent }]}
                onPress={handleImportPaste}
              >
                <Text style={{ fontWeight: '800', color: tokens.accentInk }}>{t('Import Text')}</Text>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 14, paddingBottom: 100, gap: 14 },
  panel: { borderRadius: 18, borderWidth: 1, padding: 16 },
  h1: { fontSize: 22, fontWeight: '900' },
  h2: { fontSize: 18, fontWeight: '900' },
  muted: { fontSize: 13 },
  headActions: { flexDirection: 'row', gap: 10, marginTop: 12 },
  primaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 11, borderRadius: 12 },
  ghostBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 11, borderRadius: 12, borderWidth: 1 },
  panelHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  quizCard: { borderRadius: 14, borderWidth: 1, padding: 14 },
  pillsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99 },
  quizBtns: { flexDirection: 'row', gap: 8, marginTop: 10 },
  smBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1 },
  tabChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, borderWidth: 1 },
  codeBox: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 12, borderWidth: 1 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 8, borderBottomWidth: 1 },
  inlineForm: { flexDirection: 'row', gap: 8 },
  input: { borderRadius: 10, borderWidth: 1.5, paddingHorizontal: 12, paddingVertical: 9, fontSize: 14 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 18 },
  modalCard: { width: '100%', maxWidth: 400, borderRadius: 18, borderWidth: 1, padding: 18 },
});
