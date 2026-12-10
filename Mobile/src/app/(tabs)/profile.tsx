import React, { useEffect, useState } from 'react';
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
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../../context/AppContext';
import { TopBar } from '../../components/hiraku/TopBar';
import { Avatar } from '../../components/hiraku/Avatar';
import { Heatmap } from '../../components/hiraku/Heatmap';
import { StrokeOrderModal } from '../../components/hiraku/StrokeOrderModal';
import { GRID, romajiOf, toKata } from '../../data/kana';
import { ALL_KANJI, KANJI_CATEGORIES, kanjiCard } from '../../data/kanji';
import { PALETTES } from '../../constants/palettes';
import {
  ACHIEVEMENTS,
  addDays,
  CHALLENGES,
  ChallengeId,
  dateKey,
  fmtDuration,
  level,
  levelTitleKey,
  masteredCount,
  mastery,
  MasteryLevel,
  reviews,
  streaks,
  timeAgo,
  TOTAL_KANA,
} from '../../utils/hiraku';

export default function ProfileScreen() {
  const {
    be,
    me,
    setMe,
    logout,
    tokens,
    t,
    lang,
    setLang,
    locale,
    themeMode,
    setThemeMode,
    palette,
    setPalette,
    toast,
  } = useApp();
  const router = useRouter();

  const [chartTab, setChartTab] = useState<'hiragana' | 'katakana' | 'kanji'>('hiragana');
  const [setTab, setSetTab] = useState<'profile' | 'password' | 'look' | 'danger'>('profile');
  const [strokeTarget, setStrokeTarget] = useState<string | null>(null);
  const [yearOpen, setYearOpen] = useState(false);

  // Profile form state
  const [displayName, setDisplayName] = useState(me?.displayName || '');
  const [bio, setBio] = useState(me?.bio || '');
  const [dailyGoal, setDailyGoal] = useState(String(me?.dailyGoal || 30));
  const [onBoard, setOnBoard] = useState(me?.onBoard !== false);

  // Password form state
  const [curPw, setCurPw] = useState('');
  const [nextPw, setNextPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwErr, setPwErr] = useState('');

  // Confirm modal for reset/delete
  const [pwPrompt, setPwPrompt] = useState<'reset' | 'delete' | null>(null);
  const [promptPw, setPromptPw] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem('hiraku-chart').then((v) => {
      if (v === 'hiragana' || v === 'katakana' || v === 'kanji') setChartTab(v);
    });
    AsyncStorage.getItem('hiraku-settings-tab').then((v) => {
      if (v === 'profile' || v === 'password' || v === 'look' || v === 'danger') setSetTab(v);
    });
  }, []);

  useEffect(() => {
    if (me) {
      setDisplayName(me.displayName);
      setBio(me.bio || '');
      setDailyGoal(String(me.dailyGoal));
      setOnBoard(me.onBoard !== false);
    }
  }, [me]);

  if (!me) return null;

  const s = streaks(me.activity);
  const lv = level(me.xp);
  const acc = me.stats.reviewed ? Math.round((me.stats.correct / me.stats.reviewed) * 100) : 0;
  const joined = new Date(me.createdAt).toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  const unlocked = ACHIEVEMENTS.filter((a) => a.test(me, s));

  const masteryColors: Record<MasteryLevel, { bg: string; border: string }> = {
    unseen: { bg: tokens.surface2, border: tokens.line },
    learning: { bg: tokens.badSoft, border: tokens.bad },
    familiar: { bg: tokens.indigoSoft, border: tokens.indigo },
    mastered: { bg: tokens.goodSoft, border: tokens.good },
  };

  // Streak calendar facts (last 18 weeks)
  const since = dateKey(addDays(new Date(), -18 * 7));
  const recentCounts = Object.entries(me.activity)
    .filter(([k, n]) => k >= since && n > 0)
    .map(([, n]) => n);
  const hmFacts = {
    active: recentCounts.length,
    best: recentCounts.length ? Math.max(...recentCounts) : 0,
    goalDays: recentCounts.filter((n) => n >= me.dailyGoal).length,
    total: recentCounts.reduce((a, b) => a + b, 0),
  };

  // Study rhythm
  const byDay = Array(7).fill(0);
  for (const [k, n] of Object.entries(me.activity)) {
    byDay[new Date(k + 'T00:00:00').getDay()] += n;
  }
  const rhythmTotal = byDay.reduce((a, b) => a + b, 0);
  const rhythmMax = Math.max(...byDay, 1);
  const topDayIdx = byDay.indexOf(Math.max(...byDay));
  const dayNames = Array.from({ length: 7 }, (_, i) =>
    new Date(2023, 0, 1 + i).toLocaleDateString(locale, { weekday: 'short' })
  );
  const longDayNames = Array.from({ length: 7 }, (_, i) =>
    new Date(2023, 0, 1 + i).toLocaleDateString(locale, { weekday: 'long' })
  );
  const hours = me.history.map((h) => new Date(h.at).getHours());
  const slot = (h: number) => (h < 5 ? 'Late night' : h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : h < 21 ? 'Evening' : 'Night');
  const slotCounts: Record<string, number> = {};
  hours.forEach((h) => {
    const sl = slot(h);
    slotCounts[sl] = (slotCounts[sl] || 0) + 1;
  });
  const favSlot = Object.entries(slotCounts).sort((a, b) => b[1] - a[1])[0]?.[0];
  const avgSession = me.stats.sessions ? Math.round(reviews(me) / me.stats.sessions) : 0;

  const pickPhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
      base64: true,
    });
    if (res.canceled || !res.assets[0]) return;
    try {
      const u = await be.setAvatar({ uri: res.assets[0].uri, base64: res.assets[0].base64 });
      setMe(u);
      toast(t('Photo updated'), 'good');
    } catch (e: any) {
      toast(t(e.message || 'Could not read that image.'), 'bad');
    }
  };

  const removePhoto = async () => {
    try {
      const u = await be.removeAvatar();
      setMe(u);
      toast(t('Photo removed'));
    } catch (e: any) {
      toast(t(e.message), 'bad');
    }
  };

  const saveProfile = async () => {
    setBusy(true);
    try {
      const u = await be.updateProfile({
        displayName,
        bio,
        dailyGoal: Number(dailyGoal),
        onBoard,
      });
      setMe(u);
      toast(t('Profile saved'), 'good');
    } catch (e: any) {
      toast(t(e.message), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const changePassword = async () => {
    setPwErr('');
    if (nextPw.length < 8) {
      setPwErr(t('New password must be at least 8 characters.'));
      return;
    }
    if (nextPw !== confirmPw) {
      setPwErr(t('New passwords do not match.'));
      return;
    }
    setBusy(true);
    try {
      await be.changePassword(curPw, nextPw);
      setCurPw('');
      setNextPw('');
      setConfirmPw('');
      toast(t('Password changed'), 'good');
    } catch (e: any) {
      setPwErr(t(e.message));
    } finally {
      setBusy(false);
    }
  };

  const handleDangerConfirm = async () => {
    if (!pwPrompt) return;
    setBusy(true);
    try {
      if (pwPrompt === 'reset') {
        const u = await be.resetProgress(promptPw);
        setMe(u);
        toast(t('Progress reset. A fresh start!'));
      } else {
        await be.deleteAccount(promptPw);
        setMe(null);
        toast(t('Account deleted. さようなら!'));
        router.replace('/auth');
      }
      setPwPrompt(null);
      setPromptPw('');
    } catch (e: any) {
      toast(t(e.message), 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg }} edges={['top']}>
      <TopBar />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Profile Header */}
        <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
          <View style={styles.headRow}>
            <TouchableOpacity onPress={pickPhoto} style={styles.avatarWrap}>
              <Avatar avatar={me.avatar} displayName={me.displayName} username={me.username} size={72} />
              <View style={[styles.camBadge, { backgroundColor: tokens.accent }]}>
                <Ionicons name="camera" size={14} color={tokens.accentInk} />
              </View>
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={[styles.nameTxt, { color: tokens.ink }]}>{me.displayName}</Text>
              <Text style={[styles.mutedSm, { color: tokens.muted }]}>
                {t('@{user} · Learning since {date}', { user: me.username, date: joined })}
              </Text>
              <Text style={[styles.bioTxt, { color: me.bio ? tokens.ink2 : tokens.muted }]}>
                {me.bio || t('No bio yet. Add one in settings below.')}
              </Text>
            </View>
          </View>

          <View style={[styles.levelCard, { backgroundColor: tokens.surface2, borderColor: tokens.line }]}>
            <View style={[styles.lvBadge, { backgroundColor: tokens.accent }]}>
              <Text style={{ color: tokens.accentInk, fontSize: 10, fontWeight: '800' }}>Lv</Text>
              <Text style={{ color: tokens.accentInk, fontSize: 18, fontWeight: '900' }}>{lv.n}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '800', color: tokens.ink, fontSize: 15 }}>{t(levelTitleKey(lv.n))}</Text>
              <View style={[styles.bar, { backgroundColor: tokens.line2 }]}>
                <View
                  style={[styles.barFill, { backgroundColor: tokens.accent, width: `${Math.round((lv.into / lv.need) * 100)}%` }]}
                />
              </View>
              <Text style={[styles.mutedSm, { color: tokens.muted, marginTop: 3 }]}>
                {t('{a} / {b} XP to level {n}', { a: lv.into, b: lv.need, n: lv.n + 1 })}
              </Text>
            </View>
          </View>

          {me.isAdmin && (
            <TouchableOpacity
              style={[styles.adminBtn, { backgroundColor: tokens.indigoSoft, borderColor: tokens.indigo }]}
              onPress={() => router.push('/admin')}
            >
              <Ionicons name="shield-checkmark-outline" size={18} color={tokens.indigo} />
              <Text style={{ color: tokens.indigo, fontWeight: '800', fontSize: 14 }}>{t('Admin')}</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Stat Tiles */}
        <View style={styles.tilesGrid}>
          {[
            { label: t('Current Streak'), val: `${s.current} ${t(s.current === 1 ? 'day' : 'days')}` },
            { label: t('Longest Streak'), val: `${s.longest} ${t(s.longest === 1 ? 'day' : 'days')}` },
            { label: t('Total Reviews'), val: String(reviews(me)) },
            { label: t('Accuracy'), val: `${acc}%` },
            { label: t('Time Studied'), val: fmtDuration(me.stats.timeMs, true, t) },
            { label: t('Kana Mastered'), val: `${masteredCount(me.kanaStats)}/${TOTAL_KANA}` },
          ].map((tile, i) => (
            <View key={i} style={[styles.tile, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
              <Text style={[styles.tileLbl, { color: tokens.muted }]}>{tile.label}</Text>
              <Text style={[styles.tileVal, { color: tokens.ink }]}>{tile.val}</Text>
            </View>
          ))}
        </View>

        {/* Mastery Chart */}
        <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
          <View style={styles.panelHead}>
            <Text style={[styles.h2, { color: tokens.ink }]}>
              {t(chartTab === 'kanji' ? 'Kanji Mastery' : 'Kana Mastery')}
            </Text>
          </View>
          <View style={[styles.segRow, { backgroundColor: tokens.surface2, marginVertical: 10 }]}>
            {(
              [
                ['hiragana', 'ひらがな'],
                ['katakana', 'カタカナ'],
                ['kanji', '漢字'],
              ] as const
            ).map(([v, l]) => {
              const on = chartTab === v;
              return (
                <TouchableOpacity
                  key={v}
                  style={[styles.segBtn, on && { backgroundColor: tokens.accent }]}
                  onPress={() => {
                    setChartTab(v);
                    AsyncStorage.setItem('hiraku-chart', v).catch(() => {});
                  }}
                >
                  <Text style={[styles.segBtnTxt, { color: on ? tokens.accentInk : tokens.ink }]}>{l}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {chartTab === 'kanji' ? (
            <View style={{ gap: 10 }}>
              <Text style={[styles.mutedSm, { color: tokens.muted }]}>
                {t('{n} of {total} N5 words mastered', {
                  n: masteredCount(me.kanaStats, true),
                  total: ALL_KANJI.length,
                })}
              </Text>
              {KANJI_CATEGORIES.map((cat) => (
                <View key={cat.id}>
                  <Text style={[styles.sepTxt, { color: tokens.muted }]}>{t(cat.name)}</Text>
                  <View style={styles.kanjiGrid}>
                    {cat.words.map(([k]) => {
                      const c = kanjiCard(k);
                      const m = mastery(me.kanaStats[k]);
                      return (
                        <TouchableOpacity
                          key={k}
                          style={[
                            styles.kanjiCell,
                            { backgroundColor: masteryColors[m].bg, borderColor: masteryColors[m].border },
                          ]}
                          onPress={() => setStrokeTarget(k)}
                        >
                          <Text style={{ fontSize: 16, fontWeight: '800', color: tokens.ink }}>{k}</Text>
                          <Text style={{ fontSize: 9, color: tokens.muted }} numberOfLines={1}>
                            {c?.reading}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              ))}
            </View>
          ) : (
            <View style={{ gap: 6 }}>
              {GRID.map((row, ri) => (
                <React.Fragment key={ri}>
                  {ri === 11 && <Text style={[styles.sepTxt, { color: tokens.muted }]}>{t('Dakuten · Handakuten')}</Text>}
                  <View style={styles.kanaRow}>
                    {row.map((h, ci) => {
                      if (!h) return <View key={ci} style={styles.kanaEmpty} />;
                      const k = chartTab === 'katakana' ? toKata(h) : h;
                      const m = mastery(me.kanaStats[k]);
                      return (
                        <TouchableOpacity
                          key={k}
                          style={[
                            styles.kanaCell,
                            { backgroundColor: masteryColors[m].bg, borderColor: masteryColors[m].border },
                          ]}
                          onPress={() => setStrokeTarget(k)}
                        >
                          <Text style={{ fontSize: 16, fontWeight: '800', color: tokens.ink }}>{k}</Text>
                          <Text style={{ fontSize: 10, color: tokens.muted }}>{romajiOf[h]}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </React.Fragment>
              ))}
            </View>
          )}

          <View style={styles.legend}>
            {(
              [
                ['unseen', 'Not Seen'],
                ['learning', 'Learning'],
                ['familiar', 'Familiar'],
                ['mastered', 'Mastered'],
              ] as const
            ).map(([m, l]) => (
              <View key={m} style={styles.legendItem}>
                <View
                  style={[styles.legendDot, { backgroundColor: masteryColors[m].bg, borderColor: masteryColors[m].border }]}
                />
                <Text style={{ fontSize: 11, color: tokens.muted }}>{t(l)}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Achievements */}
        <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
          <View style={styles.panelHead}>
            <Text style={[styles.h2, { color: tokens.ink }]}>{t('Achievements')}</Text>
            <Text style={[styles.mutedSm, { color: tokens.muted }]}>
              {unlocked.length} / {ACHIEVEMENTS.length}
            </Text>
          </View>
          <View style={styles.achGrid}>
            {ACHIEVEMENTS.map((a) => {
              const on = unlocked.includes(a);
              return (
                <TouchableOpacity
                  key={a.id}
                  onPress={() => toast(`${t(a.name)}: ${t(a.desc)}`, on ? 'good' : 'info')}
                  style={[
                    styles.achCard,
                    {
                      backgroundColor: on ? tokens.accentSoft : tokens.surface2,
                      borderColor: on ? tokens.accent : tokens.line,
                      opacity: on ? 1 : 0.55,
                    },
                  ]}
                >
                  <Text style={{ fontSize: 22, fontWeight: '900', color: on ? tokens.accent : tokens.muted }}>
                    {a.icon}
                  </Text>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.ink, textAlign: 'center' }}>
                    {t(a.name)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Personal Bests */}
        <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
          <Text style={[styles.h2, { color: tokens.ink, marginBottom: 10 }]}>{t('Personal Bests')}</Text>
          {(Object.entries(CHALLENGES) as [ChallengeId, (typeof CHALLENGES)[ChallengeId]][])
            .filter(([id]) => id !== 'daily')
            .map(([id, c]) => (
              <View key={id} style={[styles.bestRow, { borderBottomColor: tokens.line }]}>
                <Text style={{ color: tokens.ink2, fontWeight: '600' }}>{t(c.name)}</Text>
                <Text style={{ color: tokens.ink, fontWeight: '800' }}>
                  {me.best[id] ? t(id === 'sprint' ? '{n} words' : '{n} pts', { n: me.best[id] }) : '—'}
                </Text>
              </View>
            ))}
          <View style={[styles.bestRow, { borderBottomWidth: 0 }]}>
            <Text style={{ color: tokens.ink2, fontWeight: '600' }}>{t('Daily Sets Completed')}</Text>
            <Text style={{ color: tokens.ink, fontWeight: '800' }}>
              {new Set(me.history.filter((h) => h.challengeId === 'daily').map((h) => h.date)).size}
              {me.history.length >= 30 ? '+' : ''}
            </Text>
          </View>
        </View>

        {/* Streak Calendar */}
        <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
          <View style={styles.panelHead}>
            <View>
              <Text style={[styles.h2, { color: tokens.ink }]}>{t('Streak Calendar')}</Text>
              <Text style={[styles.mutedSm, { color: tokens.muted }]}>
                {t('{n} reviews in the last 4 months', { n: hmFacts.total })}
              </Text>
            </View>
            <TouchableOpacity
              style={[styles.smBtn, { backgroundColor: tokens.surface2, borderColor: tokens.line2 }]}
              onPress={() => setYearOpen(true)}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.ink }}>{t('⤢ Full Year')}</Text>
            </TouchableOpacity>
          </View>
          <View style={{ marginTop: 10 }}>
            <Heatmap activity={me.activity} goal={me.dailyGoal} weeks={18} />
          </View>
          <View style={[styles.hmFactsRow, { borderTopColor: tokens.line }]}>
            <View style={{ alignItems: 'center', flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: tokens.ink }}>{hmFacts.active}</Text>
              <Text style={{ fontSize: 11, color: tokens.muted }}>{t('Active Days')}</Text>
            </View>
            <View style={{ alignItems: 'center', flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: tokens.ink }}>{hmFacts.best}</Text>
              <Text style={{ fontSize: 11, color: tokens.muted }}>{t('Most in a Day')}</Text>
            </View>
            <View style={{ alignItems: 'center', flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: tokens.ink }}>{hmFacts.goalDays}</Text>
              <Text style={{ fontSize: 11, color: tokens.muted }}>{t('Goal Days')}</Text>
            </View>
          </View>
        </View>

        {/* Recent Sessions */}
        <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
          <Text style={[styles.h2, { color: tokens.ink, marginBottom: 10 }]}>{t('Recent Sessions')}</Text>
          {me.history.length ? (
            me.history.slice(0, 5).map((h, i) => (
              <View key={i} style={[styles.histRow, { borderBottomColor: tokens.line }]}>
                <Ionicons
                  name={h.mode === 'challenge' ? 'pencil-outline' : 'albums-outline'}
                  size={18}
                  color={tokens.accent}
                />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '700', color: tokens.ink }}>
                    {h.label || t(h.mode === 'challenge' ? 'Challenge' : 'Flashcards')}
                  </Text>
                  <Text style={{ fontSize: 11, color: tokens.muted }}>
                    {timeAgo(h.at, t, locale)} · {fmtDuration(h.durationMs, false, t)}
                  </Text>
                </View>
                <Text
                  style={{
                    fontWeight: '800',
                    color: h.total && h.correct / h.total >= 0.8 ? tokens.good : tokens.ink,
                  }}
                >
                  {h.correct}/{h.total}
                </Text>
              </View>
            ))
          ) : (
            <Text style={{ color: tokens.muted, fontSize: 13 }}>{t('No sessions yet.')}</Text>
          )}
        </View>

        {/* Study Rhythm */}
        <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
          <Text style={[styles.h2, { color: tokens.ink, marginBottom: 10 }]}>{t('Study Rhythm')}</Text>
          {!rhythmTotal ? (
            <Text style={[styles.mutedSm, { color: tokens.muted }]}>
              {t('Practice on a few different days and this chart will show your best day, favorite time of day and average session size.')}
            </Text>
          ) : (
            <>
              <View style={styles.rhythmChart}>
                {byDay.map((n, i) => (
                  <View key={i} style={styles.rhythmCol}>
                    <View style={[styles.rhythmTrack, { backgroundColor: tokens.surface2 }]}>
                      <View
                        style={[
                          styles.rhythmFill,
                          {
                            height: `${Math.max(5, Math.round((n / rhythmMax) * 100))}%`,
                            backgroundColor: i === topDayIdx ? tokens.accent : tokens.sakura,
                          },
                        ]}
                      />
                    </View>
                    <Text style={{ fontSize: 11, color: i === topDayIdx ? tokens.accent : tokens.muted, fontWeight: '700' }}>
                      {dayNames[i]}
                    </Text>
                  </View>
                ))}
              </View>
              <View style={[styles.hmFactsRow, { borderTopColor: tokens.line }]}>
                <View style={{ alignItems: 'center', flex: 1 }}>
                  <Text style={{ fontSize: 13, fontWeight: '800', color: tokens.ink }}>{longDayNames[topDayIdx]}</Text>
                  <Text style={{ fontSize: 11, color: tokens.muted }}>{t('Best Day')}</Text>
                </View>
                {favSlot && (
                  <View style={{ alignItems: 'center', flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: '800', color: tokens.ink }}>{t(favSlot)}</Text>
                    <Text style={{ fontSize: 11, color: tokens.muted }}>{t('Favorite Time')}</Text>
                  </View>
                )}
                <View style={{ alignItems: 'center', flex: 1 }}>
                  <Text style={{ fontSize: 13, fontWeight: '800', color: tokens.ink }}>
                    {t(avgSession === 1 ? '{n} review' : '{n} reviews', { n: avgSession })}
                  </Text>
                  <Text style={{ fontSize: 11, color: tokens.muted }}>{t('Avg. per Session')}</Text>
                </View>
              </View>
            </>
          )}
        </View>

        {/* Settings */}
        <View style={[styles.panel, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
          <Text style={[styles.h2, { color: tokens.ink, marginBottom: 10 }]}>{t('Settings')}</Text>
          <View style={[styles.segRow, { backgroundColor: tokens.surface2, marginBottom: 14 }]}>
            {(
              [
                ['profile', 'Profile'],
                ['password', 'Password'],
                ['look', 'Appearance'],
                ['danger', 'Account'],
              ] as const
            ).map(([k, l]) => {
              const on = setTab === k;
              return (
                <TouchableOpacity
                  key={k}
                  style={[styles.segBtn, on && { backgroundColor: tokens.accent }]}
                  onPress={() => {
                    setSetTab(k);
                    AsyncStorage.setItem('hiraku-settings-tab', k).catch(() => {});
                  }}
                >
                  <Text style={[styles.segBtnTxt, { color: on ? tokens.accentInk : tokens.ink }]}>{t(l)}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {setTab === 'profile' && (
            <View style={{ gap: 10 }}>
              <Text style={[styles.lbl, { color: tokens.ink2 }]}>{t('Display Name')}</Text>
              <TextInput
                style={[styles.input, { backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink }]}
                value={displayName}
                onChangeText={setDisplayName}
                maxLength={40}
              />
              <Text style={[styles.lbl, { color: tokens.ink2 }]}>{t('Bio')}</Text>
              <TextInput
                style={[styles.input, { backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink, minHeight: 68 }]}
                value={bio}
                onChangeText={setBio}
                maxLength={160}
                multiline
                placeholder={t('Share why you are learning Japanese')}
                placeholderTextColor={tokens.muted}
              />
              <Text style={[styles.lbl, { color: tokens.ink2 }]}>
                {t('Daily Goal')} {t('(reviews per day)')}
              </Text>
              <TextInput
                style={[styles.input, { backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink }]}
                value={dailyGoal}
                onChangeText={setDailyGoal}
                keyboardType="number-pad"
              />
              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '700', color: tokens.ink }}>{t('Show Me on the Leaderboard')}</Text>
                  <Text style={{ fontSize: 11, color: tokens.muted }}>
                    {t('Others see your display name, username, photo and XP.')}
                  </Text>
                </View>
                <Switch value={onBoard} onValueChange={setOnBoard} trackColor={{ true: tokens.accent }} />
              </View>
              <View style={styles.photoRow}>
                <TouchableOpacity
                  style={[styles.smBtn, { backgroundColor: tokens.surface2, borderColor: tokens.line2 }]}
                  onPress={pickPhoto}
                >
                  <Text style={{ fontWeight: '700', color: tokens.ink }}>{t('Upload Photo')}</Text>
                </TouchableOpacity>
                {me.avatar && (
                  <TouchableOpacity onPress={removePhoto}>
                    <Text style={{ fontWeight: '700', color: tokens.bad }}>{t('Remove Photo')}</Text>
                  </TouchableOpacity>
                )}
              </View>
              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: tokens.accent }]}
                onPress={saveProfile}
                disabled={busy}
              >
                <Text style={[styles.primaryBtnTxt, { color: tokens.accentInk }]}>{t('Save Profile')}</Text>
              </TouchableOpacity>
            </View>
          )}

          {setTab === 'password' && (
            <View style={{ gap: 10 }}>
              <Text style={[styles.lbl, { color: tokens.ink2 }]}>{t('Current Password')}</Text>
              <TextInput
                style={[styles.input, { backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink }]}
                value={curPw}
                onChangeText={setCurPw}
                secureTextEntry
              />
              <Text style={[styles.lbl, { color: tokens.ink2 }]}>{t('New Password')}</Text>
              <TextInput
                style={[styles.input, { backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink }]}
                value={nextPw}
                onChangeText={setNextPw}
                secureTextEntry
              />
              <Text style={[styles.lbl, { color: tokens.ink2 }]}>{t('Confirm New Password')}</Text>
              <TextInput
                style={[styles.input, { backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink }]}
                value={confirmPw}
                onChangeText={setConfirmPw}
                secureTextEntry
              />
              {!!pwErr && <Text style={{ color: tokens.bad, fontWeight: '700', fontSize: 13 }}>{pwErr}</Text>}
              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: tokens.accent }]}
                onPress={changePassword}
                disabled={busy}
              >
                <Text style={[styles.primaryBtnTxt, { color: tokens.accentInk }]}>{t('Change Password')}</Text>
              </TouchableOpacity>
            </View>
          )}

          {setTab === 'look' && (
            <View style={{ gap: 12 }}>
              <Text style={[styles.lbl, { color: tokens.ink2 }]}>{t('Theme')}</Text>
              <View style={[styles.segRow, { backgroundColor: tokens.surface2 }]}>
                {(
                  [
                    ['auto', 'System'],
                    ['light', 'Light'],
                    ['dark', 'Dark'],
                  ] as const
                ).map(([v, l]) => {
                  const on = themeMode === v;
                  return (
                    <TouchableOpacity
                      key={v}
                      style={[styles.segBtn, on && { backgroundColor: tokens.accent }]}
                      onPress={() => setThemeMode(v)}
                    >
                      <Text style={[styles.segBtnTxt, { color: on ? tokens.accentInk : tokens.ink }]}>{t(l)}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={[styles.lbl, { color: tokens.ink2 }]}>{t('Color Theme')}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {PALETTES.map((p) => {
                  const on = p.v === palette;
                  return (
                    <TouchableOpacity
                      key={p.v}
                      onPress={() => setPalette(p.v, true)}
                      style={[
                        styles.palBox,
                        {
                          backgroundColor: on ? tokens.accentSoft : tokens.surface2,
                          borderColor: on ? tokens.accent : tokens.line2,
                        },
                      ]}
                    >
                      <View style={[styles.palCircle, { backgroundColor: p.a, borderColor: p.b }]} />
                      <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.ink }}>
                        {lang === 'ja' ? p.ja : p.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={[styles.lbl, { color: tokens.ink2 }]}>{t('Language')} · 言語</Text>
              <View style={[styles.segRow, { backgroundColor: tokens.surface2 }]}>
                <TouchableOpacity
                  style={[styles.segBtn, lang === 'en' && { backgroundColor: tokens.accent }]}
                  onPress={() => setLang('en')}
                >
                  <Text style={[styles.segBtnTxt, { color: lang === 'en' ? tokens.accentInk : tokens.ink }]}>
                    English
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.segBtn, lang === 'ja' && { backgroundColor: tokens.accent }]}
                  onPress={() => setLang('ja')}
                >
                  <Text style={[styles.segBtnTxt, { color: lang === 'ja' ? tokens.accentInk : tokens.ink }]}>
                    日本語
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {setTab === 'danger' && (
            <View style={{ gap: 12 }}>
              <TouchableOpacity
                style={[styles.ghostBtn, { backgroundColor: tokens.surface2, borderColor: tokens.line2 }]}
                onPress={logout}
              >
                <Text style={{ fontWeight: '800', color: tokens.ink }}>{t('Log Out')}</Text>
              </TouchableOpacity>

              <View style={[styles.dangerRow, { borderColor: tokens.line }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '800', color: tokens.ink }}>{t('Reset Progress')}</Text>
                  <Text style={{ fontSize: 12, color: tokens.muted }}>
                    {t('Clears your streak, stats and history. Your account stays.')}
                  </Text>
                </View>
                <TouchableOpacity
                  style={[styles.smBtn, { borderColor: tokens.bad, borderWidth: 1 }]}
                  onPress={() => {
                    setPromptPw('');
                    setPwPrompt('reset');
                  }}
                >
                  <Text style={{ color: tokens.bad, fontWeight: '800' }}>{t('Reset')}</Text>
                </TouchableOpacity>
              </View>

              <View style={[styles.dangerRow, { borderColor: tokens.line }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '800', color: tokens.ink }}>{t('Delete Account')}</Text>
                  <Text style={{ fontSize: 12, color: tokens.muted }}>
                    {t('Permanently removes your account and all data.')}
                  </Text>
                </View>
                <TouchableOpacity
                  style={[styles.smBtn, { backgroundColor: tokens.bad }]}
                  onPress={() => {
                    setPromptPw('');
                    setPwPrompt('delete');
                  }}
                >
                  <Text style={{ color: '#fff', fontWeight: '800' }}>{t('Delete')}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      </ScrollView>

      <StrokeOrderModal
        visible={!!strokeTarget}
        kana={strokeTarget}
        kanaStats={me.kanaStats}
        onClose={() => setStrokeTarget(null)}
      />

      {/* Full Year Heatmap Modal */}
      <Modal visible={yearOpen} transparent animationType="fade" onRequestClose={() => setYearOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setYearOpen(false)}>
          <Pressable
            style={[styles.modalCard, { backgroundColor: tokens.surface, borderColor: tokens.line }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.panelHead}>
              <Text style={[styles.h2, { color: tokens.ink }]}>{t('Streak Calendar')}</Text>
              <TouchableOpacity onPress={() => setYearOpen(false)}>
                <Ionicons name="close" size={22} color={tokens.ink} />
              </TouchableOpacity>
            </View>
            <View style={{ marginTop: 12 }}>
              <Heatmap activity={me.activity} goal={me.dailyGoal} weeks={53} />
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Password Confirm Modal for Reset/Delete */}
      <Modal visible={!!pwPrompt} transparent animationType="fade" onRequestClose={() => setPwPrompt(null)}>
        <Pressable style={styles.backdrop} onPress={() => setPwPrompt(null)}>
          <Pressable
            style={[styles.modalCard, { backgroundColor: tokens.surface, borderColor: tokens.line }]}
            onPress={(e) => e.stopPropagation()}
          >
            <Text style={[styles.h2, { color: tokens.ink }]}>
              {t(pwPrompt === 'reset' ? 'Reset all progress?' : 'Delete your account?')}
            </Text>
            <Text style={[styles.mutedSm, { color: tokens.muted, marginTop: 6 }]}>
              {t(
                pwPrompt === 'reset'
                  ? 'Your streak, heatmap, stats and achievements will be cleared. This cannot be undone.'
                  : 'This permanently deletes your account and all progress. This cannot be undone.'
              )}
            </Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink, marginTop: 12 },
              ]}
              value={promptPw}
              onChangeText={setPromptPw}
              placeholder={t('Password')}
              placeholderTextColor={tokens.muted}
              secureTextEntry
            />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <TouchableOpacity
                style={[styles.ghostBtn, { flex: 1, backgroundColor: tokens.surface2, borderColor: tokens.line2 }]}
                onPress={() => setPwPrompt(null)}
              >
                <Text style={{ fontWeight: '700', color: tokens.ink }}>{t('Cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryBtn, { flex: 1, marginTop: 0, backgroundColor: tokens.bad }]}
                onPress={handleDangerConfirm}
                disabled={busy}
              >
                <Text style={{ fontWeight: '800', color: '#fff' }}>
                  {t(pwPrompt === 'reset' ? 'Reset Progress' : 'Delete Forever')}
                </Text>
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
  headRow: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  avatarWrap: { position: 'relative' },
  camBadge: { position: 'absolute', bottom: 0, right: 0, width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  nameTxt: { fontSize: 22, fontWeight: '900' },
  mutedSm: { fontSize: 12 },
  bioTxt: { fontSize: 13, marginTop: 4 },
  levelCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14, borderWidth: 1, marginTop: 14 },
  lvBadge: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  bar: { height: 6, borderRadius: 3, marginTop: 6, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 3 },
  adminBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: 12, borderWidth: 1, marginTop: 12 },
  tilesGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { width: '48.8%', borderRadius: 14, borderWidth: 1, padding: 12 },
  tileLbl: { fontSize: 11, fontWeight: '700' },
  tileVal: { fontSize: 20, fontWeight: '900', marginTop: 4 },
  panelHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  h2: { fontSize: 18, fontWeight: '900' },
  segRow: { flexDirection: 'row', borderRadius: 10, padding: 3, gap: 3 },
  segBtn: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  segBtnTxt: { fontSize: 12, fontWeight: '800' },
  sepTxt: { fontSize: 11, fontWeight: '800', marginTop: 8, marginBottom: 4, textTransform: 'uppercase' },
  kanaRow: { flexDirection: 'row', gap: 5 },
  kanaEmpty: { flex: 1 },
  kanaCell: { flex: 1, borderRadius: 8, borderWidth: 1, paddingVertical: 6, alignItems: 'center' },
  kanjiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  kanjiCell: { width: '23%', borderRadius: 10, borderWidth: 1, paddingVertical: 6, paddingHorizontal: 4, alignItems: 'center' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 14 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 12, height: 12, borderRadius: 3, borderWidth: 1 },
  achGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  achCard: { width: '31.5%', borderRadius: 12, borderWidth: 1, padding: 10, alignItems: 'center', gap: 4 },
  bestRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1 },
  smBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, borderWidth: 1 },
  hmFactsRow: { flexDirection: 'row', marginTop: 12, paddingTop: 12, borderTopWidth: 1 },
  histRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1 },
  rhythmChart: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', height: 100, gap: 6 },
  rhythmCol: { flex: 1, alignItems: 'center', gap: 4 },
  rhythmTrack: { width: '100%', height: 76, borderRadius: 8, justifyContent: 'flex-end', overflow: 'hidden' },
  rhythmFill: { width: '100%', borderRadius: 8 },
  lbl: { fontSize: 12, fontWeight: '800' },
  input: { borderRadius: 12, borderWidth: 1.5, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 },
  primaryBtn: { paddingVertical: 13, borderRadius: 12, alignItems: 'center', marginTop: 6 },
  primaryBtnTxt: { fontSize: 15, fontWeight: '800' },
  ghostBtn: { paddingVertical: 12, borderRadius: 12, alignItems: 'center', borderWidth: 1 },
  palBox: { width: '30%', alignItems: 'center', paddingVertical: 10, borderRadius: 12, borderWidth: 1.5, gap: 4 },
  palCircle: { width: 22, height: 22, borderRadius: 11, borderWidth: 3 },
  dangerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, borderWidth: 1 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 18 },
  modalCard: { width: '100%', maxWidth: 400, borderRadius: 18, borderWidth: 1, padding: 18 },
});
