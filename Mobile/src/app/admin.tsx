import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Alert,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { Avatar } from '../components/hiraku/Avatar';

export default function AdminScreen() {
  const { be, me, refreshMe, tokens, t, toast } = useApp();
  const router = useRouter();

  const [filter, setFilter] = useState<'all' | 'student' | 'teacher'>('all');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<{ teachers: number; total: number; users: any[] } | null>(null);
  const [err, setErr] = useState('');

  const load = async (q = search, f = filter) => {
    setErr('');
    try {
      const role = f === 'all' ? null : f;
      const res = await be.quiz('admin_users', role ? { p_search: q, p_role: role } : { p_search: q });
      if (role) res.users = res.users.filter((u: any) => u.role === role);
      setData(res);
    } catch (e: any) {
      setErr(e.message);
    }
  };

  useEffect(() => {
    if (!me?.isAdmin) {
      router.replace('/(tabs)');
      return;
    }
    const timer = setTimeout(() => load(search, filter), 220);
    return () => clearTimeout(timer);
  }, [search, filter]);

  const toggleRole = (u: any, nextRole: 'student' | 'teacher') => {
    if (u.role === nextRole) return;
    const toStudent = nextRole === 'student';
    Alert.alert(
      t(toStudent ? 'Make {name} a student?' : 'Make {name} a teacher?', { name: u.name }),
      t(
        toStudent
          ? 'Their quizzes are closed so students cannot start them. Their quizzes, class and grades are kept if you make them a teacher again.'
          : 'They can build quizzes and get a class code. They leave any class they joined as a student.'
      ),
      [
        { text: t('Cancel'), style: 'cancel' },
        {
          text: t(toStudent ? 'Make Student' : 'Make Teacher'),
          onPress: async () => {
            try {
              await be.quiz('admin_set_role', { p_user: u.id, p_role: nextRole });
              toast(t(toStudent ? '{name} is now a student.' : '{name} is now a teacher.', { name: u.name }), 'good');
              if (u.id === me?.id) await refreshMe();
              load();
            } catch (e: any) {
              toast(t(e.message), 'bad');
            }
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg }}>
      <View style={[styles.header, { backgroundColor: tokens.surface, borderBottomColor: tokens.line }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={tokens.ink} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: tokens.ink }]}>{t('Admin')}</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={[styles.muted, { color: tokens.muted }]}>
          {t('Make players teachers or students. Teachers can build quizzes and have a class.')}
        </Text>

        <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
          <View style={styles.headRow}>
            <Text style={[styles.h2, { color: tokens.ink }]}>{t('Players')}</Text>
            {data && (
              <Text style={[styles.mutedSm, { color: tokens.muted }]}>
                {t(data.teachers === 1 ? '{t} teacher · {n} players' : '{t} teachers · {n} players', {
                  t: data.teachers,
                  n: data.total,
                })}
              </Text>
            )}
          </View>

          <View style={[styles.segRow, { backgroundColor: tokens.surface2, marginTop: 10 }]}>
            {(
              [
                ['all', 'All'],
                ['student', 'Students'],
                ['teacher', 'Teachers'],
              ] as const
            ).map(([v, l]) => {
              const on = filter === v;
              return (
                <TouchableOpacity
                  key={v}
                  style={[styles.segBtn, on && { backgroundColor: tokens.accent }]}
                  onPress={() => setFilter(v)}
                >
                  <Text style={{ fontSize: 12, fontWeight: '800', color: on ? tokens.accentInk : tokens.ink }}>
                    {t(l)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TextInput
            style={[
              styles.input,
              { backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink, marginTop: 10 },
            ]}
            value={search}
            onChangeText={setSearch}
            placeholder={t('Enter a username or name')}
            placeholderTextColor={tokens.muted}
            autoCapitalize="none"
          />

          {err ? (
            <Text style={{ color: tokens.bad, marginTop: 12 }}>{t(err)}</Text>
          ) : !data ? (
            <Text style={{ color: tokens.muted, marginTop: 12 }}>{t('Loading…')}</Text>
          ) : data.users.length === 0 ? (
            <Text style={{ color: tokens.muted, marginTop: 12 }}>
              {t(
                filter === 'teacher'
                  ? 'No teachers match.'
                  : filter === 'student'
                  ? 'No students match.'
                  : 'No players match that search.'
              )}
            </Text>
          ) : (
            <View style={{ marginTop: 12, gap: 10 }}>
              {data.users.map((u) => (
                <View key={u.id} style={[styles.userRow, { borderBottomColor: tokens.line }]}>
                  <Avatar avatar={u.avatar} displayName={u.name} username={u.username} size={34} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '800', color: tokens.ink }}>
                      {u.name} {u.me ? `(${t('You')})` : ''} {u.admin ? `· ${t('Admin')}` : ''}
                    </Text>
                    <Text style={{ fontSize: 12, color: tokens.muted }}>@{u.username}</Text>
                  </View>
                  <View style={[styles.roleSeg, { backgroundColor: tokens.surface2 }]}>
                    {(['student', 'teacher'] as const).map((r) => {
                      const on = u.role === r;
                      return (
                        <TouchableOpacity
                          key={r}
                          style={[styles.roleBtn, on && { backgroundColor: tokens.accent }]}
                          onPress={() => toggleRole(u, r)}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '800', color: on ? tokens.accentInk : tokens.ink }}>
                            {t(r === 'student' ? 'Student' : 'Teacher')}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1 },
  backBtn: { padding: 4 },
  title: { fontSize: 19, fontWeight: '900' },
  scroll: { padding: 14, gap: 12 },
  muted: { fontSize: 13 },
  mutedSm: { fontSize: 12 },
  panel: { borderRadius: 18, borderWidth: 1, padding: 16 },
  headRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  h2: { fontSize: 17, fontWeight: '900' },
  segRow: { flexDirection: 'row', borderRadius: 10, padding: 3, gap: 3 },
  segBtn: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  input: { borderRadius: 12, borderWidth: 1.5, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  userRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 10, borderBottomWidth: 1 },
  roleSeg: { flexDirection: 'row', borderRadius: 8, padding: 2, gap: 2 },
  roleBtn: { paddingHorizontal: 8, paddingVertical: 6, borderRadius: 6 },
});
