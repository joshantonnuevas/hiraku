// Data layer. Uses Supabase when config.js has keys, otherwise a demo backend that keeps data in this browser.
// Both expose the same async API and return users in the same shape:
// { id, email, username, displayName, bio, avatar, dailyGoal, createdAt, xp, stats, activity, kanaStats, best, history }

import { answerKey, gradeItem, challengePoints, CATEGORY_NAMES } from './items.js';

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
  if (/^rate limited$/i.test(m)) return 'Rate Limited. Please try again later.';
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
  const wrap = async (p) => {
    const { data, error } = await p;
    if (error) throw new Error(friendly(error));
    if (data && typeof data === 'object' && typeof data.error === 'string') throw new Error(friendly({ message: data.error })); // e.g. "Rate limited"
    return data;
  };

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
    // Save the player's time zone once (the server never lets it change afterwards).
    if (!profile.time_zone) { try { const tz = Intl.DateTimeFormat().resolvedOptions().timeZone; if (tz) sb.rpc('set_time_zone', { p_tz: tz }).then(() => {}, () => {}); } catch {} }
    return {
      id: uid, email: session.user.email, username: profile.username, displayName: profile.display_name, bio: profile.bio,
      avatar: profile.avatar_url, dailyGoal: profile.daily_goal, onBoard: profile.on_leaderboard !== false, palette: profile.palette || null, role: profile.role === 'teacher' ? 'teacher' : 'student', isAdmin: profile.is_admin === true, createdAt: Date.parse(profile.created_at), xp: profile.xp,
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
    leaderboard(period) { return wrap(sb.rpc('leaderboard', { p_period: period })); },
    // Teacher quizzes: every read and write is a database function that checks the caller (see 2026-12-09-teacher-quizzes.sql).
    quiz(fn, params = {}) {
      if (!QUIZ_FNS.has(fn)) fail('Unknown action');
      return wrap(sb.rpc(fn, params)).catch((e) => {
        if (/Could not find the function|PGRST202|schema cache/i.test(e.message)) throw new Error(fn.startsWith('admin_') ? 'The Admin page is not switched on yet. Run 2026-12-09-admin-role.sql in Supabase.' : fn.startsWith('class_') || fn === 'quiz_set_classes' ? 'Classes are not switched on yet. Run 2026-12-09-many-classes.sql in Supabase.' : 'Quizzes are not switched on yet. Run 2026-12-09-teacher-quizzes.sql in Supabase.');
        throw e;
      });
    },
    async updateProfile(fields) {
      const row = {};
      if ('displayName' in fields) row.display_name = String(fields.displayName).trim();
      if ('bio' in fields) row.bio = String(fields.bio).trim().slice(0, 160);
      if ('dailyGoal' in fields) row.daily_goal = Math.round(Number(fields.dailyGoal));
      if ('onBoard' in fields) row.on_leaderboard = !!fields.onBoard;
      if ('palette' in fields) row.palette = String(fields.palette);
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
    // Graded play: the server deals, grades every answer and computes the score. The browser never reports results.
    // Returns { id, items, mode, label }: the server picks the cards; the browser only names a mode and options.
    startSession(p) { return wrap(sb.rpc('start_session', { p_kind: p.kind, p_mode: p.mode, p_challenge_id: p.challengeId || null, p_options: p.options || {} })); },
    answer(sid, index, text, ms) { return wrap(sb.rpc('submit_answer', { p_session: sid, p_index: index, p_answer: text, p_ms: ms })); },
    async hint(sid) { await wrap(sb.rpc('session_hint', { p_session: sid })); },
    // No date is sent: the server takes the day from when the round started, in the player's saved time zone.
    async finishSession(sid) {
      let res = await sb.rpc('finish_session', { p_session: sid });
      // Until 2026-12-01-no-client-date.sql is run the old function still wants a date; the server clamps it anyway.
      if (res.error?.code === 'PGRST202') { const d = new Date(); res = await sb.rpc('finish_session', { p_session: sid, p_day: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }); }
      const r = await wrap(Promise.resolve(res));
      return { user: await me(), xpGain: r.xp_gain, newBest: r.new_best, score: r.score, correct: r.correct, total: r.total, bestCombo: r.best_combo };
    },
    async resetProgress(password) { await this.verifyPassword(password); await wrap(sb.rpc('reset_progress')); return me(); },
    // true only the first time this account signs in (the server remembers it).
    async firstLogin() { const r = await wrap(sb.rpc('first_login')); return !!r?.first; },
    // Live chat: the last 50 messages once, then new ones pushed over the Realtime WebSocket (no polling).
    async chatHistory() {
      const cols = 'id,user_id,username,display_name,avatar_url,body,created_at';
      const q = (c) => sb.from('chat_messages').select(c).order('id', { ascending: false }).limit(50);
      let res = await q(cols + ',reply_to,reply_name,reply_body');
      if (res.error) res = await q(cols); // replies not switched on yet
      const rows = (await wrap(Promise.resolve(res))).reverse().map(chatRow);
      if (rows.length) {
        const ids = rows.map((r) => r.id);
        let rx = await sb.from('chat_reactions').select('message_id,user_id,emoji,display_name').in('message_id', ids);
        if (rx.error) rx = await sb.from('chat_reactions').select('message_id,user_id,emoji').in('message_id', ids);
        const { data } = rx;
        const byId = new Map(rows.map((r) => [r.id, r]));
        (data || []).forEach((x) => byId.get(x.message_id)?.reactions.push({ uid: x.user_id, emoji: x.emoji, name: x.display_name }));
      }
      return rows;
    },
    sendChat(body, replyTo) { return wrap(sb.rpc('send_chat', replyTo ? { p_body: body, p_reply_to: replyTo } : { p_body: body })); },
    react(messageId, emoji) { return wrap(sb.rpc('toggle_reaction', { p_message: messageId, p_emoji: emoji })); },
    subscribeChat(userId, onMessage, onOnline, onReact = () => {}) {
      const ch = sb.channel('hiraku-chat', { config: { presence: { key: userId } } });
      const reaction = (r, on) => r?.message_id && onReact({ mid: r.message_id, uid: r.user_id, emoji: r.emoji, name: r.display_name, on });
      ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, (p) => onMessage(chatRow(p.new)))
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_reactions' }, (p) => reaction(p.new, true))
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'chat_reactions' }, (p) => reaction(p.old, false))
        .on('presence', { event: 'sync' }, () => onOnline(Object.keys(ch.presenceState()).length))
        .subscribe((status) => { if (status === 'SUBSCRIBED') ch.track({ online: true }).catch(() => {}); });
      return () => { sb.removeChannel(ch); };
    },
    async deleteAccount(password) {
      await this.verifyPassword(password);
      await this.removeAvatar().catch(() => {});
      await wrap(sb.rpc('delete_account'));
      await sb.auth.signOut().catch(() => {});
    },
  };
}

const QUIZ_FNS = new Set(['class_list', 'class_create', 'class_update', 'class_delete', 'class_approve', 'class_new_code', 'class_add_student', 'class_remove_student', 'class_join', 'class_leave', 'quiz_set_classes',
  'quiz_list', 'quiz_get', 'quiz_save', 'quiz_publish', 'quiz_delete', 'quiz_start', 'quiz_submit', 'quiz_my_result',
  'quiz_results', 'quiz_attempt_detail', 'quiz_grade', 'quiz_reset_attempt', 'quiz_set_score_mode', 'admin_users', 'admin_set_role']);

// ================================================================ Demo (browser-only)
export const CHAT_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🎉'];
const chatRow = (r) => ({ id: r.id, uid: r.user_id, username: r.username, name: r.display_name, avatar: r.avatar_url, body: r.body, at: Date.parse(r.created_at) || r.created_at,
  reply: r.reply_to ? { id: r.reply_to, name: r.reply_name, body: r.reply_body } : null, reactions: [] });

function demoBackend() {
  const KEY = 'hiraku-demo-db';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || { users: {}, current: null }; } catch { return { users: {}, current: null }; } };
  const save = (db) => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { fail('Your browser blocked local storage, so demo mode cannot save.'); } };
  const hash = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('hiraku:' + s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const view = (u) => { if (!u) return null; const { pw, ...rest } = u; return structuredClone(rest); };
  const current = (db) => db.users[db.current] || fail('Please log in again.');
  // Graded sessions, mirroring the server: same answer key, same timing rules, same scoring.
  const sessions = new Map(); let ANSWERS;
  let chatSent = []; const chatLocal = new Set(); const chatBus = typeof BroadcastChannel === 'function' ? new BroadcastChannel('hiraku-demo-chat') : null;
  const chatEmit = (d) => { chatBus?.postMessage(d); chatLocal.forEach((f) => f(d)); };
  const mine = (sid) => { const s = sessions.get(sid); if (!s || s.user !== current(load()).id) fail('Invalid progress data'); return s; };

  return {
    kind: 'demo',
    async me() { const db = load(); const u = view(db.users[db.current]); if (u) { u.role = u.role === 'teacher' ? 'teacher' : 'student'; u.isAdmin = u.isAdmin === true; } return u; },
    // Demo quizzes run the same rules in this browser. Make a demo account a teacher from the console:
    // localStorage db -> users[email].role = 'teacher'.
    async quiz(fn, params = {}) {
      if (!QUIZ_FNS.has(fn)) fail('Unknown action');
      const { demoQuiz } = await import('./quiz-demo.js');
      const db = load(); const u = current(db);
      if (fn.startsWith('admin_')) {
        // Demo admins: set users[email].isAdmin = true in the console. Same rules as 2026-12-09-admin-role.sql.
        if (u.isAdmin !== true) fail('Only admins can do this.');
        const all = Object.values(db.users);
        if (fn === 'admin_users') {
          const q = String(params.p_search || '').trim().replace(/^@/, '').toLowerCase();
          const users = all.filter((x) => !q || x.username.toLowerCase().includes(q) || x.displayName.toLowerCase().includes(q))
            .filter((x) => !params.p_role || (x.role === 'teacher' ? 'teacher' : 'student') === params.p_role)
            .map((x) => ({ id: x.id, username: x.username, name: x.displayName, avatar: x.avatar, role: x.role === 'teacher' ? 'teacher' : 'student', admin: x.isAdmin === true, me: x.id === u.id, joined: new Date(x.createdAt).toISOString() }))
            .sort((a, b) => (b.role === 'teacher') - (a.role === 'teacher') || a.name.toLowerCase().localeCompare(b.name.toLowerCase())).slice(0, 100);
          return { teachers: all.filter((x) => x.role === 'teacher').length, total: all.length, users };
        }
        if (!['student', 'teacher'].includes(params.p_role)) fail('Choose Student or Teacher.');
        const target = all.find((x) => x.id === params.p_user); if (!target) fail('That player was not found.');
        target.role = params.p_role; save(db);
        demoQuiz('admin_role_changed', { p_user: target.id, p_role: params.p_role }, { me: u, users: all });
        return { ok: true, role: params.p_role };
      }
      const r = demoQuiz(fn, params, { me: { ...u, role: u.role === 'teacher' ? 'teacher' : 'student' }, users: Object.values(db.users) });
      if (r && typeof r === 'object' && typeof r.error === 'string') fail(r.error);
      return r;
    },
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
      if ('onBoard' in f) u.onBoard = !!f.onBoard;
      if ('palette' in f) { if (!['sakura', 'shu', 'ai', 'matcha', 'classic'].includes(f.palette)) fail('Unknown theme'); u.palette = f.palette; }
      save(db); return view(u);
    },
    // Same ranking as the server: weekly XP (last 7 days) or all-time XP, hidden players left out.
    async leaderboard(period) {
      const db = load(); const me = current(db); const since = Date.now() - 7 * 864e5;
      const rows = Object.values(db.users).filter((u) => u.onBoard !== false).map((u) => ({
        username: u.username, name: u.displayName, avatar: u.avatar, xp: u.xp, me: u.id === me.id,
        pts: period === 'all' ? u.xp : u.history.filter((h) => h.at > since).reduce((a, h) => a + (h.xp || 0), 0),
      })).filter((r) => r.pts > 0).sort((a, b) => b.pts - a.pts || b.xp - a.xp || a.username.localeCompare(b.username));
      rows.forEach((r, i) => { r.rank = i && rows[i - 1].pts === r.pts ? rows[i - 1].rank : i + 1; });
      const mine = rows.find((r) => r.me);
      return { period, players: rows.length, top: rows.slice(0, 10), me: mine ? { rank: mine.rank, pts: mine.pts } : null, hidden: me.onBoard === false };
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
    async startSession({ kind, mode, challengeId, options = {} }) {
      const u = current(load()); ANSWERS ||= answerKey();
      const all = [...ANSWERS].map(([id, it]) => ({ id, ...it }));
      const pick = (list, n) => list.map((x) => [Math.random(), x.id]).sort((a, b) => a[0] - b[0]).slice(0, n).map((x) => x[1]);
      const n = { 10: 10, 20: 20, 50: 50 }[options.count] || 300;
      let items, label;
      if (kind === 'cards') {
        challengeId = null;
        if (!['type', 'meaning', 'flip'].includes(mode)) fail('Invalid progress data');
        if (options.source === 'kana' && mode !== 'meaning') {
          const sc = options.script, { dakuten: d, handakuten: hd, yoon: y } = options;
          items = pick(all.filter((x) => x.pool === 'k' && ((x.script === 'h' && sc !== 'katakana') || (x.script === 'k' && sc !== 'hiragana'))
            && (x.grp === 'basic' || (x.grp === 'dakuten' && d) || (x.grp === 'handakuten' && hd)) && (!x.yoon || y)), n);
          label = { hiragana: 'Hiragana', katakana: 'Katakana', both: 'Hiragana + Katakana' }[sc] + ([d && 'Dakuten', hd && 'Handakuten', y && 'Combinations'].some(Boolean) ? ' + ' + [d && 'Dakuten', hd && 'Handakuten', y && 'Combinations'].filter(Boolean).join(', ') : '');
        } else if (options.source === 'kanji') {
          const cats = Object.keys(CATEGORY_NAMES).filter((c) => (options.cats || []).includes(c));
          if (!cats.length) fail('Invalid progress data');
          items = pick(all.filter((x) => x.pool === 'j' && cats.includes(x.cat)), n);
          label = 'N5 Kanji' + (cats.length === Object.keys(CATEGORY_NAMES).length ? '' : ' · ' + cats.map((c) => CATEGORY_NAMES[c]).join(', '));
        } else if (options.source === 'weak' && mode !== 'meaning') {
          const weak = Object.entries(u.kanaStats).filter(([, v]) => v.s >= 3 && v.c / v.s < 0.75).sort((a, b) => a[1].c / a[1].s - b[1].c / b[1].s).slice(0, 8)
            .map(([k]) => (ANSWERS.has('k:' + k) ? 'k:' + k : 'j:' + k)).filter((id) => ANSWERS.has(id));
          items = pick([...weak, ...weak].map((id) => ({ id })), 16); label = 'Trouble Spots Drill';
        } else if (options.source === 'missed') {
          const prev = sessions.get(options.from);
          if (!prev || prev.user !== u.id || !prev.finished || prev.kind !== 'cards') fail('Invalid progress data');
          mode = prev.mode; items = pick(prev.results.filter((r) => !r.ok).map((r) => ({ id: r.k })), 300); label = 'Missed Cards';
        } else fail('Invalid progress data');
      } else if (kind === 'challenge') {
        mode = 'type';
        const pool = (p) => all.filter((x) => p.includes(x.pool));
        if (challengeId === 'hiragana') { items = pick(pool(['hw']), 10); label = 'Hiragana Words'; }
        else if (challengeId === 'katakana') { items = pick(pool(['kw']), 10); label = 'Katakana Words'; }
        else if (challengeId === 'kanji') { items = pick(pool(['j']), 10); label = 'Kanji Words'; }
        else if (challengeId === 'sprint') { items = pick(pool(['hw', 'kw']), 300); label = 'Time Attack'; }
        else if (challengeId === 'daily') {
          const day = String(options.day || ''); let h = 0; const score = (id) => { h = 0; for (const ch of day + id) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0; return h; };
          items = pool(['hw', 'kw']).map((x) => [score(x.id), x.id]).sort((a, b) => a[0] - b[0]).slice(0, 8).map((x) => x[1]); label = 'Daily Set';
        } else fail('Invalid progress data');
      } else fail('Invalid progress data');
      if (!items?.length) fail('Invalid progress data');
      const sid = crypto.randomUUID();
      sessions.set(sid, { user: u.id, kind, mode, challengeId, label, items,
        startedAt: Date.now(), lastAt: Date.now(), answered: 0, hints: 0, score: 0, combo: 0, bestCombo: 0, results: [], finished: false });
      return { id: sid, items, mode, label };
    },
    async answer(sid, index, text, ms) {
      const s = mine(sid);
      if (!(index >= 0 && index < s.items.length)) fail('Invalid progress data');
      if (index < s.answered) return { ...s.results[index], score: s.score, combo: s.combo };
      if (s.finished || index > s.answered) fail('Invalid progress data');
      const elapsed = (Date.now() - s.startedAt) / 1000;
      if (elapsed > 10800) fail('This session expired. Please start a new one.');
      if (s.challengeId === 'sprint' && elapsed > 65) return { ok: false, pts: 0, score: s.score, combo: s.combo, counted: false };
      const pace = s.kind === 'challenge' ? 1.5 : s.mode === 'meaning' ? 1 : 0.8;
      const self = s.mode === 'flip'; const counted = elapsed + 1.5 >= (s.answered + 1) * pace;
      const gap = (Date.now() - (s.answered ? s.lastAt : s.startedAt)) / 1000;
      const prevOk = !s.answered || s.results[s.answered - 1].ok;
      const secs = !s.answered ? gap : prevOk ? gap - 1.1 : 1e6; // server clock only; no speed bonus right after a miss
      const sent = String(text || '').slice(0, 60);
      const ok = counted && (self ? sent === 'known' : gradeItem(ANSWERS.get(s.items[index]), s.mode, sent));
      const pts = ok && s.kind === 'challenge' ? (s.challengeId === 'sprint' ? 1 : challengePoints(secs, s.hints)) : 0;
      s.combo = ok ? s.combo + 1 : 0; s.bestCombo = Math.max(s.bestCombo, s.combo);
      s.answered++; s.lastAt = Date.now(); s.hints = 0; s.score += pts;
      s.results.push({ k: s.items[index], ok, self, pts });
      return { ok, pts, score: s.score, combo: s.combo, counted };
    },
    async hint(sid) { const s = mine(sid); if (!s.finished && s.kind === 'challenge' && s.challengeId !== 'sprint') s.hints = Math.min(s.hints + 1, 10); },
    async finishSession(sid) {
      const ses = mine(sid); const sd = new Date(ses.startedAt); const day = `${sd.getFullYear()}-${String(sd.getMonth() + 1).padStart(2, '0')}-${String(sd.getDate()).padStart(2, '0')}`; if (ses.finished) fail('Invalid progress data'); ses.finished = true;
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
      const xpGain = mode === 'challenge' ? vOk * 3 + (perfect ? 10 : 0) : 0; u.xp += xpGain; // flashcards are study-only
      let newBest = false;
      if (ses.challengeId && ses.score > (u.best[ses.challengeId] || 0)) { u.best[ses.challengeId] = ses.score; newBest = true; }
      u.history.unshift({ at: Date.now(), date: day, mode, label: ses.label, challengeId: ses.challengeId, total, correct: allOk, durationMs, score: ses.score, xp: xpGain });
      u.history = u.history.slice(0, 30); save(db);
      return { user: view(u), xpGain, newBest, score: ses.score, correct: allOk, total, bestCombo: ses.bestCombo };
    },
    async resetProgress(pw) {
      await this.verifyPassword(pw); const db = load(); const u = current(db);
      Object.assign(u, { xp: 0, stats: blankStats(), activity: {}, kanaStats: {}, best: {}, history: [] }); save(db); return view(u);
    },
    async deleteAccount(pw) { await this.verifyPassword(pw); const db = load(); delete db.users[db.current]; db.current = null; save(db); },
    async firstLogin() { const db = load(); const u = current(db); const first = !u.welcomed; u.welcomed = true; save(db); return first; },
    // Demo chat: kept in this browser; other tabs get new messages live through a BroadcastChannel.
    async chatHistory() { try { return JSON.parse(localStorage.getItem('hiraku-demo-chat')) || []; } catch { return []; } },
    async sendChat(body, replyTo) {
      const u = current(load()); const msg = String(body).replace(/[\x00-\x09\x0B-\x1F\x7F]/g, '').replace(/\n{3,}/g, '\n\n').trim();
      if (!msg) fail('Message is empty.'); if (msg.length > 300) fail('Messages can be at most 300 characters.');
      const now = Date.now(); chatSent = chatSent.filter((x) => x > now - 60000); if (chatSent.length >= 10) fail('Rate limited'); chatSent.push(now);
      const list = await this.chatHistory();
      let reply = null;
      if (replyTo) { const t = list.find((m) => m.id === replyTo); if (!t) fail('That message is no longer available.'); reply = { id: t.id, name: t.name, body: t.body.slice(0, 100) }; }
      const row = { id: now, uid: u.id, username: u.username, name: u.displayName, avatar: u.avatar, body: msg, at: now, reply, reactions: [] };
      localStorage.setItem('hiraku-demo-chat', JSON.stringify([...list, row].slice(-50))); // same cap as the server
      chatEmit({ type: 'msg', row });
      return { id: row.id };
    },
    async react(mid, emoji) {
      const u = current(load()); if (!CHAT_REACTIONS.includes(emoji)) fail('Unknown reaction');
      const list = await this.chatHistory(); const m = list.find((x) => x.id === mid); if (!m) fail('That message is no longer available.');
      m.reactions ||= []; const i = m.reactions.findIndex((r) => r.uid === u.id && r.emoji === emoji);
      if (i >= 0) m.reactions.splice(i, 1); else m.reactions.push({ uid: u.id, emoji, name: u.displayName });
      localStorage.setItem('hiraku-demo-chat', JSON.stringify(list));
      chatEmit({ type: 'react', r: { mid, uid: u.id, emoji, name: u.displayName, on: i < 0 } });
      return { on: i < 0 };
    },
    subscribeChat(userId, onMessage, onOnline, onReact = () => {}) {
      const h = (d) => (d?.type === 'react' ? onReact(d.r) : d?.type === 'msg' ? onMessage(d.row) : null);
      chatLocal.add(h); const onBus = (e) => h(e.data); chatBus?.addEventListener('message', onBus); onOnline(1);
      return () => { chatLocal.delete(h); chatBus?.removeEventListener('message', onBus); };
    },
  };
}

export async function createBackend() {
  let cfg = {};
  try { cfg = (await import('./config.js')).default || {}; } catch {}
  if (cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) return supabaseBackend(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  return demoBackend();
}
