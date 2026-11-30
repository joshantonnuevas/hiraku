// Data layer. Uses Supabase when config.js has keys, otherwise a demo backend that keeps data in this browser.
// Both expose the same async API and return users in the same shape:
// { id, email, username, displayName, bio, avatar, dailyGoal, createdAt, xp, stats, activity, kanaStats, best, history }

import { answerKey, gradeItem, challengePoints } from './items.js';

const SUPABASE_ESM = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const blankStats = () => ({ reviewed: 0, correct: 0, selfChecked: 0, sessions: 0, cards: 0, words: 0, timeMs: 0, perfect: 0 });
function fail(msg) { throw new Error(msg); }
function validateSignup({ email, password, username }) {
  if (!EMAIL_RE.test(email)) fail('Please enter a valid email address.');
  if (!USERNAME_RE.test(username)) fail('Username must be 3–20 letters, numbers or underscores.');
  if (password.length < 8) fail('Password must be at least 8 characters.');
}
function friendly(error) {
  const m = error?.message || String(error);
  if (/invalid login credentials/i.test(m)) return 'Wrong email or password.';
  if (/email not confirmed/i.test(m)) return 'Please confirm your email first. Check your inbox for the link.';
  if (/already registered|already been registered/i.test(m)) return 'An account with that email already exists.';
  if (/rate limit/i.test(m)) return 'Too many attempts. Please wait a minute and try again.';
  if (/check constraint.*daily_goal/i.test(m)) return 'Daily goal must be between 5 and 500.';
  if (/check constraint.*display_name/i.test(m)) return 'Display name must be 1–40 characters.';
  if (/Invalid progress data|session expired/i.test(m)) return 'This session looked unusual, so it was not saved.';
  if (/password should be at least|weak password|pwned|leaked/i.test(m)) return 'Please choose a stronger password (at least 8 characters, not a common or leaked one).';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Could not reach the server. Check your connection.';
  return m;
}

// ================================================================ Supabase
async function supabaseBackend(url, key) {
  const { createClient } = await import(SUPABASE_ESM);
  const sb = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } });
  const wrap = async (p) => { const { data, error } = await p; if (error) throw new Error(friendly(error)); return data; };

  async function me() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return null;
    const uid = session.user.id;
    const [profile, activity, history] = await Promise.all([
      wrap(sb.from('profiles').select('*').eq('id', uid).maybeSingle()),
      wrap(sb.from('activity').select('day,count').eq('user_id', uid)),
      wrap(sb.from('study_sessions').select('*').eq('user_id', uid).order('created_at', { ascending: false }).limit(30)),
    ]);
    if (!profile) return null;
    return {
      id: uid, email: session.user.email, username: profile.username, displayName: profile.display_name, bio: profile.bio,
      avatar: profile.avatar_url, dailyGoal: profile.daily_goal, createdAt: Date.parse(profile.created_at), xp: profile.xp,
      stats: { ...blankStats(), ...profile.stats }, kanaStats: profile.kana_stats || {}, best: profile.best || {},
      activity: Object.fromEntries(activity.map((a) => [a.day, a.count])),
      history: history.map((h) => ({ at: Date.parse(h.created_at), date: h.day, mode: h.mode, label: h.label, challengeId: h.challenge_id, total: h.total, correct: h.correct, durationMs: h.duration_ms, score: h.score })),
    };
  }
  async function uid() { const { data: { user } } = await sb.auth.getUser(); if (!user) fail('Please log in again.'); return user; }

  return {
    kind: 'supabase',
    me,
    onSignedOut(cb) { sb.auth.onAuthStateChange((evt) => { if (evt === 'SIGNED_OUT') cb(); }); },
    async signUp({ email, password, username, displayName }) {
      validateSignup({ email, password, username });
      const free = await wrap(sb.rpc('username_available', { name: username }));
      if (!free) fail('That username is already taken.');
      const data = await wrap(sb.auth.signUp({ email, password, options: { data: { username, display_name: displayName }, emailRedirectTo: location.origin } }));
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) fail('An account with that email already exists.');
      if (!data.session) return { needsConfirmation: true };
      return { user: await me() };
    },
    async signIn({ email, password }) {
      await wrap(sb.auth.signInWithPassword({ email, password }));
      const u = await me(); if (!u) fail('Your profile could not be loaded.');
      return u;
    },
    async signOut() { await sb.auth.signOut(); },
    async updateProfile(fields) {
      const row = {};
      if ('displayName' in fields) row.display_name = String(fields.displayName).trim();
      if ('bio' in fields) row.bio = String(fields.bio).trim().slice(0, 160);
      if ('dailyGoal' in fields) row.daily_goal = Math.round(Number(fields.dailyGoal));
      if (!row.display_name && 'display_name' in row) fail('Display name cannot be empty.');
      const user = await uid();
      await wrap(sb.from('profiles').update(row).eq('id', user.id));
      return me();
    },
    async setAvatar(blob) {
      const user = await uid();
      const old = await wrap(sb.storage.from('avatars').list(user.id));
      const path = `${user.id}/avatar-${Date.now()}.jpg`;
      await wrap(sb.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', upsert: true }));
      const { data: { publicUrl } } = sb.storage.from('avatars').getPublicUrl(path);
      await wrap(sb.from('profiles').update({ avatar_url: publicUrl }).eq('id', user.id));
      if (old?.length) await sb.storage.from('avatars').remove(old.map((f) => `${user.id}/${f.name}`));
      return me();
    },
    async removeAvatar() {
      const user = await uid();
      const old = await wrap(sb.storage.from('avatars').list(user.id));
      if (old?.length) await sb.storage.from('avatars').remove(old.map((f) => `${user.id}/${f.name}`));
      await wrap(sb.from('profiles').update({ avatar_url: null }).eq('id', user.id));
      return me();
    },
    async verifyPassword(password) {
      const user = await uid();
      const { error } = await sb.auth.signInWithPassword({ email: user.email, password });
      if (error) fail('That password is incorrect.');
    },
    async changePassword(current, next) {
      if (next.length < 8) fail('New password must be at least 8 characters.');
      await this.verifyPassword(current);
      await wrap(sb.auth.updateUser({ password: next }));
    },
    // Graded play: the server deals, grades and scores. startSession returns null only while the
    // database hasn't been updated yet (the app then falls back to recordProgress).
    async startSession(p) {
      const { data, error } = await sb.rpc('start_session', { p_kind: p.kind, p_mode: p.mode, p_challenge_id: p.challengeId || null, p_label: p.label || '', p_items: p.items });
      if (error && (error.code === 'PGRST202' || /could not find the function/i.test(error.message || ''))) return null;
      if (error) throw new Error(friendly(error));
      return data;
    },
    answer(sid, index, text, ms) { return wrap(sb.rpc('submit_answer', { p_session: sid, p_index: index, p_answer: text, p_ms: ms })); },
    async hint(sid) { await wrap(sb.rpc('session_hint', { p_session: sid })); },
    async finishSession(sid, day) {
      const r = await wrap(sb.rpc('finish_session', { p_session: sid, p_day: day }));
      return { user: await me(), xpGain: r.xp_gain, newBest: r.new_best, score: r.score, correct: r.correct, total: r.total, bestCombo: r.best_combo };
    },
    async recordProgress(p) {
      const r = await wrap(sb.rpc('record_progress', {
        p_day: p.date, p_mode: p.mode, p_label: p.label || '', p_challenge_id: p.challengeId || null,
        p_total: p.total, p_correct: p.correct, p_duration_ms: Math.round(p.durationMs), p_score: p.score || 0, p_results: p.results || [],
      }));
      return { user: await me(), xpGain: r.xp_gain, newBest: r.new_best };
    },
    async resetProgress(password) { await this.verifyPassword(password); await wrap(sb.rpc('reset_progress')); return me(); },
    async deleteAccount(password) {
      await this.verifyPassword(password);
      await this.removeAvatar().catch(() => {});
      await wrap(sb.rpc('delete_account'));
      await sb.auth.signOut().catch(() => {});
    },
  };
}

// ================================================================ Demo (browser-only)
function demoBackend() {
  const KEY = 'hiraku-demo-db';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || { users: {}, current: null }; } catch { return { users: {}, current: null }; } };
  const save = (db) => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { fail('Your browser blocked local storage, so demo mode cannot save.'); } };
  const hash = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('hiraku:' + s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const view = (u) => { if (!u) return null; const { pw, ...rest } = u; return structuredClone(rest); };
  const current = (db) => db.users[db.current] || fail('Please log in again.');
  // Graded sessions, mirroring the server: same answer key, same timing rules, same scoring.
  const sessions = new Map(); let ANSWERS;
  const POOLS = { hiragana: ['hw'], katakana: ['kw'], kanji: ['j'], daily: ['hw', 'kw'], sprint: ['hw', 'kw'] };
  const mine = (sid) => { const s = sessions.get(sid); if (!s || s.user !== current(load()).id) fail('Invalid progress data'); return s; };

  return {
    kind: 'demo',
    async me() { const db = load(); return view(db.users[db.current]); },
    onSignedOut() {},
    async signUp({ email, password, username, displayName }) {
      validateSignup({ email, password, username });
      const db = load(); const e = email.toLowerCase();
      if (db.users[e]) fail('An account with that email already exists.');
      if (Object.values(db.users).some((u) => u.username.toLowerCase() === username.toLowerCase())) fail('That username is already taken.');
      db.users[e] = { id: crypto.randomUUID(), email: e, username, displayName: (displayName || username).slice(0, 40), bio: '', avatar: null, dailyGoal: 30,
        createdAt: Date.now(), xp: 0, stats: blankStats(), activity: {}, kanaStats: {}, best: {}, history: [], pw: await hash(password) };
      db.current = e; save(db);
      return { user: view(db.users[e]) };
    },
    async signIn({ email, password }) {
      const db = load(); const u = db.users[email.toLowerCase()];
      if (!u || u.pw !== await hash(password)) fail('Wrong email or password.');
      db.current = u.email; save(db); return view(u);
    },
    async signOut() { const db = load(); db.current = null; save(db); },
    async updateProfile(f) {
      const db = load(); const u = current(db);
      if ('displayName' in f) { const n = String(f.displayName).trim().slice(0, 40); if (!n) fail('Display name cannot be empty.'); u.displayName = n; }
      if ('bio' in f) u.bio = String(f.bio).trim().slice(0, 160);
      if ('dailyGoal' in f) { const g = Math.round(Number(f.dailyGoal)); if (!(g >= 5 && g <= 500)) fail('Daily goal must be between 5 and 500.'); u.dailyGoal = g; }
      save(db); return view(u);
    },
    async setAvatar(blob) {
      const dataUrl = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
      const db = load(); const u = current(db); u.avatar = dataUrl; save(db); return view(u);
    },
    async removeAvatar() { const db = load(); const u = current(db); u.avatar = null; save(db); return view(u); },
    async verifyPassword(pw) { const db = load(); if (current(db).pw !== await hash(pw)) fail('That password is incorrect.'); },
    async changePassword(cur, next) {
      if (next.length < 8) fail('New password must be at least 8 characters.');
      await this.verifyPassword(cur); const db = load(); current(db).pw = await hash(next); save(db);
    },
    async startSession({ kind, mode, challengeId, label, items }) {
      const u = current(load()); ANSWERS ||= answerKey();
      let pools, max;
      if (kind === 'cards' && ['type', 'meaning', 'flip'].includes(mode)) { challengeId = null; pools = mode === 'meaning' ? ['j'] : ['k', 'j']; max = 300; }
      else if (kind === 'challenge' && POOLS[challengeId]) { mode = 'type'; pools = POOLS[challengeId]; max = challengeId === 'sprint' ? 200 : challengeId === 'daily' ? 8 : 10; }
      else fail('Invalid progress data');
      if (!items?.length || items.length > max || items.some((id) => !pools.includes(ANSWERS.get(id)?.pool))) fail('Invalid progress data');
      const sid = crypto.randomUUID();
      sessions.set(sid, { user: u.id, kind, mode, challengeId, label: String(label || '').replace(/[<>]/g, '').slice(0, 60), items: [...items],
        startedAt: Date.now(), lastAt: Date.now(), answered: 0, hints: 0, score: 0, combo: 0, bestCombo: 0, results: [], finished: false });
      return sid;
    },
    async answer(sid, index, text, ms) {
      const s = mine(sid);
      if (!(index >= 0 && index < s.items.length)) fail('Invalid progress data');
      if (index < s.answered) return { ...s.results[index], score: s.score, combo: s.combo };
      if (s.finished || index > s.answered) fail('Invalid progress data');
      const elapsed = (Date.now() - s.startedAt) / 1000;
      if (elapsed > 10800) fail('This session expired. Please start a new one.');
      if (s.challengeId === 'sprint' && elapsed > 65) return { ok: false, pts: 0, score: s.score, combo: s.combo, counted: false };
      const self = s.mode === 'flip'; const counted = elapsed >= (s.answered + 1) * 0.35;
      const sent = String(text || '').slice(0, 60);
      const ok = counted && (self ? sent === 'known' : gradeItem(ANSWERS.get(s.items[index]), s.mode, sent));
      const pts = ok && s.kind === 'challenge' ? (s.challengeId === 'sprint' ? 1 : challengePoints(Math.max(0, ms || 0) / 1000, s.hints)) : 0;
      s.combo = ok ? s.combo + 1 : 0; s.bestCombo = Math.max(s.bestCombo, s.combo);
      s.answered++; s.lastAt = Date.now(); s.hints = 0; s.score += pts;
      s.results.push({ k: s.items[index], ok, self, pts });
      return { ok, pts, score: s.score, combo: s.combo, counted };
    },
    async hint(sid) { const s = mine(sid); if (!s.finished && s.kind === 'challenge' && s.challengeId !== 'sprint') s.hints = Math.min(s.hints + 1, 10); },
    async finishSession(sid, day) {
      const ses = mine(sid); if (ses.finished) fail('Invalid progress data'); ses.finished = true;
      const total = ses.answered;
      if (!total) return { user: await this.me(), xpGain: 0, newBest: false, score: 0, correct: 0, total: 0, bestCombo: 0 };
      const db = load(); const u = current(db); const s = { ...blankStats(), ...u.stats };
      const allOk = ses.results.filter((r) => r.ok).length;
      const verified = ses.results.filter((r) => !r.self); const vOk = verified.filter((r) => r.ok).length; const selfN = total - verified.length;
      const durationMs = Math.min(ses.lastAt - ses.startedAt, 10800000);
      const mode = ses.kind === 'cards' ? 'flashcards' : 'challenge';
      u.activity[day] = (u.activity[day] || 0) + total;
      s.reviewed += verified.length; s.correct += vOk; s.selfChecked += selfN; s.sessions++; s.timeMs += durationMs;
      if (mode === 'flashcards') s.cards += total; else s.words += total;
      const perfect = verified.length >= 10 && vOk === verified.length && !selfN; if (perfect) s.perfect++;
      u.stats = s;
      if (mode === 'flashcards') for (const r of ses.results) { const k = (u.kanaStats[r.k.slice(r.k.indexOf(':') + 1)] ||= { s: 0, c: 0 }); k.s++; if (r.ok) k.c++; }
      const xpGain = vOk * (mode === 'challenge' ? 3 : 1) + (perfect ? 10 : 0); u.xp += xpGain;
      let newBest = false;
      if (ses.challengeId && ses.score > (u.best[ses.challengeId] || 0)) { u.best[ses.challengeId] = ses.score; newBest = true; }
      u.history.unshift({ at: Date.now(), date: day, mode, label: ses.label, challengeId: ses.challengeId, total, correct: allOk, durationMs, score: ses.score });
      u.history = u.history.slice(0, 30); save(db);
      return { user: view(u), xpGain, newBest, score: ses.score, correct: allOk, total, bestCombo: ses.bestCombo };
    },
    async resetProgress(pw) {
      await this.verifyPassword(pw); const db = load(); const u = current(db);
      Object.assign(u, { xp: 0, stats: blankStats(), activity: {}, kanaStats: {}, best: {}, history: [] }); save(db); return view(u);
    },
    async deleteAccount(pw) { await this.verifyPassword(pw); const db = load(); delete db.users[db.current]; db.current = null; save(db); },
  };
}

export async function createBackend() {
  let cfg = {};
  try { cfg = (await import('./config.js')).default || {}; } catch {}
  if (cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) return supabaseBackend(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  return demoBackend();
}
