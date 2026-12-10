import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { Logo } from '../components/hiraku/Logo';

export default function AuthScreen() {
  const { be, me, setMe, tokens, t, lang, setLang, setThemeMode, toast } = useApp();
  const router = useRouter();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [needsConfirmEmail, setNeedsConfirmEmail] = useState<string | null>(null);

  if (me) return <Redirect href="/(tabs)" />;

  const isLogin = mode === 'login';

  const submit = async () => {
    setError('');
    if (!email.trim() || !password) {
      setError(t('Please enter a valid email address.'));
      return;
    }
    if (!isLogin && password !== confirm) {
      setError(t('Passwords do not match.'));
      return;
    }
    setBusy(true);
    try {
      if (isLogin) {
        const u = await be.signIn({ email: email.trim(), password });
        setMe(u);
        const first = await be.firstLogin().catch(() => false);
        toast(t(first ? 'Welcome, {name}!' : 'Welcome back, {name}!', { name: u.displayName }), 'good');
        router.replace('/(tabs)');
      } else {
        const res = await be.signUp({
          email: email.trim(),
          password,
          username: username.trim(),
          displayName: displayName.trim() || username.trim(),
        });
        if (res.needsConfirmation) {
          setNeedsConfirmEmail(email.trim());
        } else if (res.user) {
          setMe(res.user);
          toast(t('ようこそ, {name}! Your journey starts now.', { name: res.user.displayName }), 'good');
          router.replace('/(tabs)');
        }
      }
    } catch (e: any) {
      setError(t(e.message || 'Could not start: {msg}', { msg: e.message }));
    } finally {
      setBusy(false);
    }
  };

  if (needsConfirmEmail) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg, justifyContent: 'center', padding: 24 }}>
        <View style={[styles.card, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
          <Text style={[styles.title, { color: tokens.ink }]}>{t('Check Your Email')}</Text>
          <Text style={[styles.sub, { color: tokens.muted }]}>
            {t('We sent a confirmation link to {email}. Click it, then come back and log in.', {
              email: needsConfirmEmail,
            })}
          </Text>
          <TouchableOpacity
            style={[styles.primaryBtn, { backgroundColor: tokens.accent, marginTop: 18 }]}
            onPress={() => {
              setNeedsConfirmEmail(null);
              setMode('login');
            }}
          >
            <Text style={[styles.primaryBtnTxt, { color: tokens.accentInk }]}>{t('Go to Log In')}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.topRow}>
            <View style={styles.brand}>
              <Logo size={36} />
              <Text style={[styles.brandTxt, { color: tokens.ink }]}>Hiraku</Text>
            </View>
            <View style={styles.toggles}>
              <TouchableOpacity
                style={[styles.pillBtn, { backgroundColor: tokens.surface, borderColor: tokens.line2 }]}
                onPress={() => setLang(lang === 'ja' ? 'en' : 'ja')}
              >
                <Ionicons name="globe-outline" size={15} color={tokens.ink} />
                <Text style={[styles.pillTxt, { color: tokens.ink }]}>{lang === 'ja' ? 'EN' : '日本語'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.iconBtn, { backgroundColor: tokens.surface, borderColor: tokens.line2 }]}
                onPress={() => setThemeMode(tokens.isDark ? 'light' : 'dark')}
              >
                <Ionicons name={tokens.isDark ? 'sunny-outline' : 'moon-outline'} size={17} color={tokens.ink} />
              </TouchableOpacity>
            </View>
          </View>

          <View style={[styles.heroBanner, { backgroundColor: tokens.accent }]}>
            <Text style={[styles.heroEyebrow, { color: tokens.accentInk }]}>{t('ひらく — to open')}</Text>
            <Text style={[styles.heroDesc, { color: tokens.accentInk }]}>
              {t('Open the door to Japanese. Learn hiragana, katakana and N5 kanji, and read your first real words.')}
            </Text>
            <View style={styles.bullets}>
              <Text style={[styles.bullet, { color: tokens.accentInk }]}>• {t('Flashcards for every kana and 80 N5 kanji')}</Text>
              <Text style={[styles.bullet, { color: tokens.accentInk }]}>• {t('Reading challenges and a fresh daily set')}</Text>
              <Text style={[styles.bullet, { color: tokens.accentInk }]}>• {t('Streaks and progress that keep you going')}</Text>
            </View>
          </View>

          <View style={[styles.card, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
            <View style={[styles.seg, { backgroundColor: tokens.surface2 }]}>
              <TouchableOpacity
                style={[styles.segBtn, isLogin && { backgroundColor: tokens.surface }]}
                onPress={() => {
                  setMode('login');
                  setError('');
                }}
              >
                <Text style={[styles.segTxt, { color: isLogin ? tokens.ink : tokens.muted }]}>{t('Log in')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.segBtn, !isLogin && { backgroundColor: tokens.surface }]}
                onPress={() => {
                  setMode('register');
                  setError('');
                }}
              >
                <Text style={[styles.segTxt, { color: !isLogin ? tokens.ink : tokens.muted }]}>
                  {t('Create Account')}
                </Text>
              </TouchableOpacity>
            </View>

            <Text style={[styles.title, { color: tokens.ink }]}>
              {t(isLogin ? 'ようこそ! Welcome' : 'はじめまして! Nice to Meet You')}
            </Text>
            <Text style={[styles.sub, { color: tokens.muted }]}>
              {t(isLogin ? 'Log in to start learning.' : 'Create a free account to track your progress.')}
            </Text>

            {be.kind === 'demo' && (
              <View style={[styles.demoBox, { backgroundColor: tokens.indigoSoft }]}>
                <Text style={[styles.demoTxt, { color: tokens.indigo }]}>
                  {t('Demo mode: accounts are saved in this browser only. Add your Supabase keys to go live.')}
                </Text>
              </View>
            )}

            <Text style={[styles.label, { color: tokens.ink2 }]}>{t('Email')}</Text>
            <TextInput
              style={[styles.input, { backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink }]}
              value={email}
              onChangeText={setEmail}
              placeholder={t('Enter your email')}
              placeholderTextColor={tokens.muted}
              autoCapitalize="none"
              keyboardType="email-address"
            />

            {!isLogin && (
              <>
                <Text style={[styles.label, { color: tokens.ink2 }]}>{t('Username')}</Text>
                <TextInput
                  style={[styles.input, { backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink }]}
                  value={username}
                  onChangeText={setUsername}
                  placeholder={t('Enter a username')}
                  placeholderTextColor={tokens.muted}
                  autoCapitalize="none"
                />

                <Text style={[styles.label, { color: tokens.ink2 }]}>
                  {t('Display Name')} <Text style={{ color: tokens.muted }}>{t('(optional)')}</Text>
                </Text>
                <TextInput
                  style={[styles.input, { backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink }]}
                  value={displayName}
                  onChangeText={setDisplayName}
                  placeholder={t('Enter your name')}
                  placeholderTextColor={tokens.muted}
                />
              </>
            )}

            <Text style={[styles.label, { color: tokens.ink2 }]}>{t('Password')}</Text>
            <View style={styles.pwWrap}>
              <TextInput
                style={[
                  styles.input,
                  { backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink, paddingRight: 44 },
                ]}
                value={password}
                onChangeText={setPassword}
                placeholder={t(isLogin ? 'Enter your password' : 'Create a password (8+ characters)')}
                placeholderTextColor={tokens.muted}
                secureTextEntry={!showPw}
              />
              <TouchableOpacity style={styles.eyeBtn} onPress={() => setShowPw(!showPw)}>
                <Ionicons name={showPw ? 'eye-off-outline' : 'eye-outline'} size={20} color={tokens.muted} />
              </TouchableOpacity>
            </View>

            {!isLogin && (
              <>
                <Text style={[styles.label, { color: tokens.ink2 }]}>{t('Confirm Password')}</Text>
                <TextInput
                  style={[styles.input, { backgroundColor: tokens.surface2, borderColor: tokens.line2, color: tokens.ink }]}
                  value={confirm}
                  onChangeText={setConfirm}
                  placeholder={t('Re-enter your password')}
                  placeholderTextColor={tokens.muted}
                  secureTextEntry={!showPw}
                />
              </>
            )}

            {!!error && <Text style={[styles.errTxt, { color: tokens.bad }]}>{error}</Text>}

            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: tokens.accent, opacity: busy ? 0.6 : 1 }]}
              onPress={submit}
              disabled={busy}
            >
              <Text style={[styles.primaryBtnTxt, { color: tokens.accentInk }]}>
                {t(isLogin ? 'Log in' : 'Start Learning')}
              </Text>
            </TouchableOpacity>

            <View style={styles.switchRow}>
              <Text style={{ color: tokens.muted, fontSize: 13 }}>
                {t(isLogin ? 'New here?' : 'Already have an account?')}{' '}
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setMode(isLogin ? 'register' : 'login');
                  setError('');
                }}
              >
                <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: 13 }}>
                  {t(isLogin ? 'Create an Account' : 'Log in')}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 16, paddingBottom: 40, gap: 16 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandTxt: { fontSize: 21, fontWeight: '900' },
  toggles: { flexDirection: 'row', gap: 8 },
  pillBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, height: 34, borderRadius: 17, borderWidth: 1 },
  pillTxt: { fontSize: 12, fontWeight: '700' },
  iconBtn: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  heroBanner: { borderRadius: 18, padding: 18 },
  heroEyebrow: { fontSize: 13, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },
  heroDesc: { fontSize: 15, fontWeight: '600', marginTop: 6, lineHeight: 22 },
  bullets: { marginTop: 10, gap: 4 },
  bullet: { fontSize: 13, opacity: 0.92 },
  card: { borderRadius: 20, borderWidth: 1, padding: 18 },
  seg: { flexDirection: 'row', borderRadius: 12, padding: 4, marginBottom: 16 },
  segBtn: { flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: 'center' },
  segTxt: { fontSize: 13, fontWeight: '800' },
  title: { fontSize: 22, fontWeight: '900' },
  sub: { fontSize: 13, marginTop: 4, marginBottom: 14 },
  demoBox: { padding: 10, borderRadius: 10, marginBottom: 12 },
  demoTxt: { fontSize: 12, fontWeight: '600' },
  label: { fontSize: 13, fontWeight: '700', marginBottom: 5, marginTop: 10 },
  input: { borderRadius: 12, borderWidth: 1.5, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15 },
  pwWrap: { position: 'relative' },
  eyeBtn: { position: 'absolute', right: 12, top: 12 },
  errTxt: { fontSize: 13, fontWeight: '700', marginTop: 10 },
  primaryBtn: { paddingVertical: 14, borderRadius: 12, alignItems: 'center', marginTop: 16 },
  primaryBtnTxt: { fontSize: 15, fontWeight: '800' },
  switchRow: { flexDirection: 'row', justifyContent: 'center', marginTop: 14 },
});
