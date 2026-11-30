import { buildDeck, cardFor, toKata, GRID, ALL_HIRAGANA, kanaToRomaji, syllables, isCorrect, romajiOf } from './kana.js';
import { HIRAGANA_WORDS, KATAKANA_WORDS } from './words.js';
import { createBackend } from './backend.js';

// ---------------------------------------------------------------- utilities
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const shuffle = (a, rnd = Math.random) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pad = (n) => String(n).padStart(2, '0');
const dateKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
function seeded(str) { let h = 1779033703 ^ str.length; for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); } return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; }
function fmtDuration(ms) {
  const s = Math.round(ms / 1000); if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60); if (m < 60) return `${m}m ${pad(s % 60)}s`;
  return `${Math.floor(m / 60)}h ${pad(m % 60)}m`;
}
function timeAgo(t) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now'; if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`; const d = Math.floor(s / 86400);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}
const fmtNum = (n) => Number(n || 0).toLocaleString();

let be; // backend (Supabase or demo)

function toast(msg, kind = 'info') {
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`; el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.classList.add('out'), 2600); setTimeout(() => el.remove(), 3000);
}

function modal({ title, text, confirm = 'Confirm', danger = false, password = false }) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    wrap.innerHTML = `<form class="modal" role="dialog" aria-modal="true" aria-labelledby="mt">
      <h3 id="mt">${esc(title)}</h3><p>${esc(text)}</p>
      ${password ? '<label class="field"><span>Password</span><input type="password" name="pw" required autocomplete="current-password"></label>' : ''}
      <div class="modal-actions"><button type="button" class="btn ghost" data-x>Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}">${esc(confirm)}</button></div>
    </form>`;
    document.body.append(wrap);
    const close = (v) => { wrap.remove(); resolve(v); };
    wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.hasAttribute('data-x')) close(null); });
    wrap.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); close(password ? e.target.pw.value : true); });
    (wrap.querySelector('input') || wrap.querySelector('.btn:last-child')).focus();
  });
}

// Tooltips for any element with data-tip
const tip = $('#tooltip');
document.addEventListener('mouseover', (e) => {
  const t = e.target.closest('[data-tip]');
  if (!t) { tip.classList.remove('show'); return; }
  tip.textContent = t.dataset.tip; tip.classList.add('show');
  const r = t.getBoundingClientRect(); const w = tip.offsetWidth;
  tip.style.left = `${Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8)}px`;
  const above = r.top - tip.offsetHeight - 8;
  const below = above < 6 || t.closest('.topbar, .session-top');
  tip.style.top = `${(below ? r.bottom + 8 : above) + scrollY}px`;
});

// ---------------------------------------------------------------- light / dark theme
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
const effectiveTheme = () => document.documentElement.dataset.theme || (darkQuery.matches ? 'dark' : 'light');
const SUN = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z"/></svg>';
function themeButton(extra = '') {
  const dark = effectiveTheme() === 'dark';
  return `<button type="button" class="icon-btn theme-btn ${extra}" data-theme-toggle aria-label="Switch to ${dark ? 'light' : 'dark'} mode" data-tip="${dark ? 'Light' : 'Dark'} mode">${dark ? SUN : MOON}</button>`;
}
function setTheme(v) {
  if (v === 'auto') { delete document.documentElement.dataset.theme; try { localStorage.removeItem('hiraku-theme'); } catch {} }
  else { document.documentElement.dataset.theme = v; try { localStorage.setItem('hiraku-theme', v); } catch {} }
  syncTheme();
}
function syncTheme() {
  const dark = effectiveTheme() === 'dark';
  $$('[data-theme-toggle]').forEach((b) => { b.innerHTML = dark ? SUN : MOON; b.setAttribute('aria-label', `Switch to ${dark ? 'light' : 'dark'} mode`); b.dataset.tip = `${dark ? 'Light' : 'Dark'} mode`; });
  const t = document.documentElement.dataset.theme || 'auto';
  $$('#themeSeg button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === t)));
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-theme-toggle]')) return;
  setTheme(effectiveTheme() === 'dark' ? 'light' : 'dark');
  tip.classList.remove('show');
});
darkQuery.addEventListener?.('change', syncTheme);

// ---------------------------------------------------------------- tips & mini charts
const TIPS = [
  ['シ or ツ?', 'Look at the long stroke. In シ (shi) it sweeps up from the bottom left. In ツ (tsu) it falls down from the top. ン (n) and ソ (so) follow the same rule.'],
  ['Dakuten adds a voice', 'The two little marks ゛ turn k into g, s into z, t into d and h into b: か→が, さ→ざ, た→だ, は→ば.'],
  ['Handakuten is only for h', 'The small circle ゜ only goes on the h-row and turns it into p: は→ぱ, ひ→ぴ, ふ→ぷ.'],
  ['Small っ means double', 'A small っ or ッ is a tiny pause that doubles the next consonant: きって is kitte, ロボット is robotto.'],
  ['Stretch with ー', 'Katakana uses a long dash ー to hold a vowel: コーヒー is koohii (coffee), ケーキ is keeki (cake).'],
  ['Why two scripts?', 'Hiragana writes native words and grammar endings. Katakana writes loanwords, foreign names and sound effects.'],
  ['ぬ or め?', 'They look alike, but ぬ (nu) ends with a little loop and め (me) does not.'],
  ['わ, れ and ね', 'All three share the same left stroke. わ (wa) ends in a curve, れ (re) kicks outward and ね (ne) finishes with a loop.'],
  ['る or ろ?', 'る (ru) has a loop at the bottom. ろ (ro) stays open.'],
  ['き or さ?', 'き (ki) has two horizontal strokes, さ (sa) has only one.'],
  ['Small ゃ ゅ ょ', 'A small ゃ, ゅ or ょ blends with the kana before it into one sound: き + ゃ = きゃ (kya), not ki-ya.'],
  ['は is sometimes "wa"', 'When は is the topic particle, as in わたしは, it is read "wa". Inside normal words it stays "ha".'],
  ['を is a particle', 'を almost only appears as the object particle and is usually pronounced simply "o".'],
  ['Little and often', 'Ten minutes every day beats an hour once a week. That is exactly what your streak is tracking.'],
  ['Say it out loud', 'Reading each card aloud adds sound memory to visual memory, so the kana sticks faster.'],
  ['Same sounds, two shapes', 'Every hiragana has a katakana twin with the same sound. Learning them in pairs (か/カ, き/キ) halves the work.'],
];
const tipOfDay = () => TIPS[Math.floor(seeded('tip' + dateKey())() * TIPS.length)];
const tipCard = ([title, body], eyebrow = 'Tip') => `<div class="panel tip-card"><p class="eyebrow">💡 ${eyebrow}</p><h3>${esc(title)}</h3><p class="muted">${esc(body)}</p></div>`;

function weekBars(activity, goal) {
  const days = [...Array(7)].map((_, i) => addDays(new Date(), i - 6));
  const counts = days.map((d) => activity[dateKey(d)] || 0);
  // Leave headroom above both the goal line and the tallest bar.
  const max = Math.max(goal * 1.3, Math.max(...counts) * 1.15, 1);
  const total = counts.reduce((a, b) => a + b, 0);
  const active = counts.filter((n) => n > 0).length;
  const met = counts.filter((n) => n >= goal).length;
  const pct = (n) => Math.min(100, (n / max) * 100);
  return `<div class="panel week">
    <div class="panel-head"><p class="eyebrow">This week</p><span class="muted small">${fmtNum(total)} reviews <span class="wk-key"></span> goal ${goal}</span></div>
    <div class="wk-plot">
      <div class="wk-area">
        <div class="wk-goal" style="bottom:${pct(goal)}%"></div>
        ${days.map((d, i) => {
          const n = counts[i]; const day = d.toLocaleDateString(undefined, { weekday: 'long' });
          return `<div class="wk-col ${i === 6 ? 'today' : ''}" data-tip="${i === 6 ? 'Today' : day}: ${n} review${n === 1 ? '' : 's'}">
            ${n ? `<i class="${n >= goal ? 'met' : ''}" style="height:${pct(n)}%"></i><em style="bottom:${pct(n)}%">${n}</em>` : '<b class="wk-zero"></b>'}
          </div>`;
        }).join('')}
      </div>
    </div>
    <div class="wk-labels">${days.map((d, i) => `<span class="${i === 6 ? 'today' : ''}">${i === 6 ? 'Today' : d.toLocaleDateString(undefined, { weekday: 'short' })}</span>`).join('')}</div>
    <div class="wk-facts">
      <div><strong>${active}/7</strong><span>days practiced</span></div>
      <div><strong>${met}</strong><span>goal met</span></div>
      <div><strong>${fmtNum(Math.round(total / 7))}</strong><span>daily average</span></div>
    </div>
  </div>`;
}

// ---------------------------------------------------------------- derived stats
function streaks(activity = {}) {
  const days = Object.keys(activity).filter((k) => activity[k] > 0).sort();
  let longest = 0, run = 0, prev = null;
  for (const k of days) {
    const d = new Date(k + 'T00:00:00');
    run = prev && dateKey(addDays(prev, 1)) === k ? run + 1 : 1;
    longest = Math.max(longest, run); prev = d;
  }
  let current = 0; let d = new Date();
  if (!activity[dateKey(d)]) d = addDays(d, -1);
  while (activity[dateKey(d)] > 0) { current++; d = addDays(d, -1); }
  return { current, longest, activeDays: days.length, practicedToday: (activity[dateKey()] || 0) > 0 };
}
const levelStart = (n) => 25 * n * (n - 1);
function level(xp = 0) {
  let n = 1; while (xp >= levelStart(n + 1)) n++;
  return { n, into: xp - levelStart(n), need: levelStart(n + 1) - levelStart(n) };
}
const LEVEL_TITLES = ['Beginner 初心者', 'Learner 学習者', 'Reader 読者', 'Scholar 学者', 'Master 達人', 'Sensei 先生'];
const levelTitle = (n) => LEVEL_TITLES[Math.min(LEVEL_TITLES.length - 1, Math.floor((n - 1) / 4))];

function mastery(ks) {
  if (!ks || !ks.s) return 'unseen';
  const acc = ks.c / ks.s;
  if (ks.s >= 3 && acc >= 0.8) return 'mastered';
  return acc >= 0.5 ? 'familiar' : 'learning';
}
const TOTAL_KANA = ALL_HIRAGANA.length * 2;
function masteredCount(kanaStats = {}) { return Object.values(kanaStats).filter((k) => mastery(k) === 'mastered').length; }
function weakKana(kanaStats = {}) {
  return Object.entries(kanaStats).filter(([, v]) => v.s >= 3 && v.c / v.s < 0.75)
    .sort((a, b) => a[1].c / a[1].s - b[1].c / b[1].s).slice(0, 8).map(([k]) => k);
}

const ACHIEVEMENTS = [
  { id: 'first', icon: '初', name: 'First Steps', desc: 'Finish your first session', test: (u) => u.stats.sessions >= 1 },
  { id: 'hundred', icon: '百', name: 'Century', desc: 'Review 100 cards or words', test: (u) => u.stats.reviewed >= 100 },
  { id: 'thousand', icon: '千', name: 'Thousand Cranes', desc: 'Review 1,000 cards or words', test: (u) => u.stats.reviewed >= 1000 },
  { id: 'streak3', icon: '炎', name: 'Kindling', desc: 'Reach a 3-day streak', test: (u, s) => s.longest >= 3 },
  { id: 'streak7', icon: '週', name: 'Full Week', desc: 'Reach a 7-day streak', test: (u, s) => s.longest >= 7 },
  { id: 'streak30', icon: '月', name: 'Moon Cycle', desc: 'Reach a 30-day streak', test: (u, s) => s.longest >= 30 },
  { id: 'perfect', icon: '完', name: 'Flawless', desc: 'Score 100% in a session of 10+', test: (u) => u.stats.perfect >= 1 },
  { id: 'hira', icon: 'あ', name: 'Hiragana Hero', desc: 'Master all 46 basic hiragana', test: (u) => GRID.slice(0, 11).flat().filter(Boolean).every((k) => mastery(u.kanaStats[k]) === 'mastered') },
  { id: 'kata', icon: 'ア', name: 'Katakana Knight', desc: 'Master all 46 basic katakana', test: (u) => GRID.slice(0, 11).flat().filter(Boolean).every((k) => mastery(u.kanaStats[toKata(k)]) === 'mastered') },
  { id: 'speed', icon: '速', name: 'Lightning Reader', desc: 'Read 15 words in Time Attack', test: (u) => (u.best.sprint || 0) >= 15 },
  { id: 'words', icon: '語', name: 'Wordsmith', desc: 'Answer 100 challenge words', test: (u) => u.stats.words >= 100 },
  { id: 'night', icon: '夜', name: 'Night Owl', desc: 'Study after 11 PM', test: (u) => u.history.some((h) => new Date(h.at).getHours() >= 23) },
];

function avatar(u, cls = '') {
  if (u.avatar) return `<img class="avatar ${cls}" src="${u.avatar}" alt="${esc(u.displayName)}">`;
  const hue = [...u.username].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  return `<span class="avatar ${cls}" style="--h:${hue}" aria-label="${esc(u.displayName)}">${esc([...u.displayName][0]?.toUpperCase() || '?')}</span>`;
}

// ---------------------------------------------------------------- app state + router
let me = null;
let pending = null;   // a session queued for the flashcards/challenge route
let cleanup = null;   // teardown for the current view (timers, key handlers)
const defaultConfig = { script: 'hiragana', dakuten: false, handakuten: false, yoon: false, timer: 0, count: 20, mode: 'type' };
let config = { ...defaultConfig, ...store.get('hiraku-config', {}) };

const go = (h) => { if (location.hash === h) render(); else location.hash = h; };
window.addEventListener('hashchange', render);

async function render() {
  if (cleanup) { cleanup(); cleanup = null; }
  tip.classList.remove('show');
  const [route = '', arg] = location.hash.replace(/^#\/?/, '').split('/');
  if (!me && route !== 'register') return renderAuth('login');
  if (!me) return renderAuth('register');
  if (route === 'login' || route === 'register') return go('#/home');
  window.scrollTo(0, 0);
  if (route === 'flashcards') return runFlashcards(pending?.type === 'cards' ? pending : newDeckSession());
  if (route === 'challenge') return runChallenge(arg || 'hiragana');
  if (route === 'profile') return renderProfile();
  return renderHome();
}

function topbar(active) {
  const s = streaks(me.activity);
  return `${be.kind === 'demo' ? '<div class="demo-banner">Demo mode · progress is saved in this browser only</div>' : ''}<header class="topbar">
    <a class="brand" href="#/home"><span class="brand-mark">ひ</span><span>Hiraku</span></a>
    <nav class="nav">
      <a href="#/home" class="${active === 'home' ? 'active' : ''}">Learn</a>
      <a href="#/profile" class="${active === 'profile' ? 'active' : ''}">Profile</a>
    </nav>
    <div class="topbar-right">
      ${themeButton()}
      <span class="chip streak-chip ${s.practicedToday ? 'lit' : ''}" data-tip="${s.practicedToday ? 'You practiced today' : 'Practice today to keep your streak'}">🔥 ${s.current}</span>
      <div class="user-menu">
        <button type="button" class="avatar-link" id="userMenuBtn" aria-haspopup="menu" aria-expanded="false" aria-label="Account menu">${avatar(me, 'sm')}</button>
        <div class="menu" id="userMenu" role="menu" hidden>
          <div class="menu-head">${avatar(me, 'sm')}<div><strong>${esc(me.displayName)}</strong><span>@${esc(me.username)}${me.email ? ` · ${esc(me.email)}` : ''}</span></div></div>
          <a role="menuitem" href="#/profile" data-menu-close><span aria-hidden="true">👤</span>View profile</a>
          <a role="menuitem" href="#/profile" data-menu-settings><span aria-hidden="true">⚙️</span>Settings</a>
          <a role="menuitem" href="#/home" data-menu-close><span aria-hidden="true">📚</span>Practice</a>
          <hr>
          <button type="button" role="menuitem" class="danger-item" data-logout><span aria-hidden="true">↪</span>Log out</button>
        </div>
      </div>
    </div>
  </header>`;
}

function setMenu(open) {
  const btn = $('#userMenuBtn'), menu = $('#userMenu'); if (!btn || !menu) return;
  menu.hidden = !open; btn.setAttribute('aria-expanded', String(open));
  if (open) { tip.classList.remove('show'); menu.querySelector('[role=menuitem]')?.focus(); }
}
async function logout() {
  await be.signOut().catch(() => {});
  me = null; toast('Logged out. またね!'); go('#/login');
}
document.addEventListener('click', (e) => {
  if (e.target.closest('#userMenuBtn')) { setMenu($('#userMenu').hidden); return; }
  if (e.target.closest('[data-logout]')) { setMenu(false); logout(); return; }
  if (e.target.closest('[data-menu-settings]')) {
    setMenu(false);
    const jump = () => $('.settings')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (location.hash === '#/profile') { e.preventDefault(); jump(); } else setTimeout(jump, 120);
    return;
  }
  if (e.target.closest('[data-menu-close]')) { setMenu(false); return; }
  if (!e.target.closest('#userMenu')) setMenu(false);
});
document.addEventListener('keydown', (e) => {
  const menu = $('#userMenu'); if (!menu || menu.hidden) return;
  if (e.key === 'Escape') { e.stopPropagation(); setMenu(false); $('#userMenuBtn').focus(); return; }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const items = $$('[role=menuitem]', menu); const i = items.indexOf(document.activeElement);
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
  }
}, true);

// ---------------------------------------------------------------- auth
function renderAuth(mode) {
  const login = mode === 'login';
  const floaters = shuffle([...'あいうえおかきくけこさしすせそアイウエオカキクケコサシスセソ']).slice(0, 14);
  app.innerHTML = `<div class="auth">
    <aside class="auth-art" aria-hidden="true">
      <div class="seigaiha"></div>
      ${floaters.map((k, i) => `<span class="floater" style="--x:${(i * 37) % 90 + 3}%;--y:${(i * 53) % 85 + 5}%;--d:${(i % 5) * 1.3}s;--s:${1 + (i % 3) * 0.6}">${k}</span>`).join('')}
      <div class="auth-quote">
        <div class="brand big"><span class="brand-mark">ひ</span><span>Hiraku</span></div>
        <p class="jp">ひらく — to open</p>
        <p>Open the door to Japanese. Learn all 92 basic kana, their dakuten and handakuten forms, and read your first real words.</p>
      </div>
    </aside>
    <main class="auth-main">
      ${themeButton('floating')}
      <form class="auth-card" id="authForm" novalidate>
        <div class="tabs" role="tablist">
          <a href="#/login" role="tab" aria-selected="${login}" class="${login ? 'active' : ''}">Log in</a>
          <a href="#/register" role="tab" aria-selected="${!login}" class="${!login ? 'active' : ''}">Create account</a>
        </div>
        <h1>${login ? 'おかえり! Welcome back' : 'はじめまして! Nice to meet you'}</h1>
        <p class="muted">${login ? 'Log in to continue your streak.' : 'Create a free account to track your progress.'}</p>
        <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required placeholder="you@example.com"></label>
        ${login ? '' : `<div class="field-row">
          <label class="field"><span>Username</span><input name="username" autocomplete="username" required minlength="3" maxlength="20" pattern="[A-Za-z0-9_]+" placeholder="sakura_fan"></label>
          <label class="field"><span>Display name <em>(optional)</em></span><input name="displayName" maxlength="40" placeholder="Sakura"></label>
        </div>`}
        <label class="field"><span>Password</span>
          <div class="pw"><input name="password" type="password" autocomplete="${login ? 'current-password' : 'new-password'}" required minlength="6" placeholder="${login ? 'Your password' : 'At least 6 characters'}"><button type="button" class="pw-toggle" aria-label="Show password">👁</button></div>
        </label>
        ${login ? '' : '<label class="field"><span>Confirm password</span><input name="confirm" type="password" autocomplete="new-password" required></label>'}
        <p class="form-error" id="authError" role="alert"></p>
        ${be.kind === 'demo' ? '<p class="demo-note">Demo mode: accounts are saved in this browser only. Add your Supabase keys to go live.</p>' : ''}
        <button class="btn primary block lg">${login ? 'Log in' : 'Start learning'}</button>
        <p class="muted small center">${login ? 'New here? <a href="#/register">Create an account</a>' : 'Already have an account? <a href="#/login">Log in</a>'}</p>
      </form>
    </main>
  </div>`;
  const form = $('#authForm');
  $('.pw-toggle').onclick = () => { const i = form.password; i.type = i.type === 'password' ? 'text' : 'password'; };
  form.email.focus();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const err = $('#authError'); err.textContent = '';
    const body = { email: form.email.value.trim(), password: form.password.value };
    if (!login) {
      body.username = form.username.value.trim();
      body.displayName = form.displayName.value.trim();
      if (body.password !== form.confirm.value) return (err.textContent = 'Passwords do not match.');
    }
    const btn = form.querySelector('.btn.primary'); btn.disabled = true;
    try {
      if (login) me = await be.signIn(body);
      else {
        const r = await be.signUp(body);
        if (r.needsConfirmation) {
          try { me = await be.signIn(body); toast(`ようこそ, ${me.displayName}! Your journey starts now.`, 'good'); return go('#/home'); } catch {}
          form.innerHTML = `<h1>📬 Check your email</h1><p>We sent a confirmation link to <strong>${esc(body.email)}</strong>. Click it, then come back and log in.</p><a class="btn primary block lg" href="#/login">Go to log in</a>`;
          return;
        }
        me = r.user;
        toast(`ようこそ, ${me.displayName}! Your journey starts now.`, 'good');
      }
      go('#/home');
    } catch (ex) { err.textContent = ex.message; btn.disabled = false; }
  };
}

// ---------------------------------------------------------------- home
function greeting() {
  const h = new Date().getHours();
  if (h >= 5 && h < 11) return ['おはよう', 'ohayou', 'Good morning'];
  if (h >= 11 && h < 18) return ['こんにちは', 'konnichiwa', 'Good afternoon'];
  return ['こんばんは', 'konbanwa', 'Good evening'];
}
const CHALLENGES = {
  hiragana: { name: 'Hiragana Words', jp: 'ひらがな', desc: 'Read 10 everyday words written in hiragana.', cls: 'c-hira' },
  katakana: { name: 'Katakana Words', jp: 'カタカナ', desc: 'Decode 10 loanwords like コーヒー and テレビ.', cls: 'c-kata' },
  sprint: { name: 'Time Attack', jp: '六十秒', desc: 'How many words can you read in 60 seconds?', cls: 'c-sprint' },
  daily: { name: 'Daily Set', jp: '今日', desc: 'Eight hand-picked words, new every day.', cls: 'c-daily' },
};
function allWords() { return [...HIRAGANA_WORDS.map((w) => [...w, 'hiragana']), ...KATAKANA_WORDS.map((w) => [...w, 'katakana'])]; }

function renderHome() {
  const s = streaks(me.activity);
  const todayCount = me.activity[dateKey()] || 0;
  const goalPct = Math.min(1, todayCount / me.dailyGoal);
  const lv = level(me.xp);
  const [gJp, gRo, gEn] = greeting();
  const words = allWords();
  const wotd = words[Math.floor(seeded('wotd' + dateKey())() * words.length)];
  const weak = weakKana(me.kanaStats);
  const dailyDone = me.history.some((h) => h.challengeId === 'daily' && h.date === dateKey());
  let sub;
  if (!me.stats.sessions) sub = 'Pick a script below and flip your first flashcards. Every card counts toward your streak.';
  else if (goalPct >= 1) sub = `Daily goal reached. すごい! Anything more today is a bonus.`;
  else if (!s.practicedToday && s.current > 0) sub = `Your ${s.current}-day streak is waiting. A few cards today keeps it alive.`;
  else sub = `${me.dailyGoal - todayCount} more reviews to hit today's goal.`;
  const R = 44, C = 2 * Math.PI * R;

  app.innerHTML = `${topbar('home')}
  <main class="page">
    <section class="hero">
      <div class="hero-text">
        <p class="eyebrow"><span lang="ja">${gJp}</span> · ${gRo}</p>
        <h1>${gEn}, ${esc(me.displayName)}</h1>
        <p class="lead">${sub}</p>
        <div class="hero-tip"><span class="ht-icon" aria-hidden="true">💡</span><div><strong>Tip of the day · ${esc(tipOfDay()[0])}</strong><p>${esc(tipOfDay()[1])}</p></div></div>
      </div>
      <div class="hero-stats">
        <div class="goal-ring" data-tip="${todayCount} of ${me.dailyGoal} reviews today">
          <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="${R}" class="track"/><circle cx="50" cy="50" r="${R}" class="fill" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - goalPct)}"/></svg>
          <div><strong>${todayCount}</strong><span>/ ${me.dailyGoal} today</span></div>
        </div>
        <div class="mini-stats">
          <div><span class="big">🔥 ${s.current}</span><span>day streak</span></div>
          <div><span class="big">Lv ${lv.n}</span><span>${levelTitle(lv.n)}</span><div class="bar"><i style="width:${(lv.into / lv.need) * 100}%"></i></div></div>
        </div>
      </div>
    </section>

    <section class="home-grid">
      <div class="panel setup">
        <div class="panel-head"><h2>Flashcards</h2><span class="muted" id="deckCount"></span></div>
        <div class="opt"><span class="opt-label">Characters</span>
          <div class="seg" data-key="script">
            <button data-v="hiragana"><b lang="ja">あ</b>Hiragana</button>
            <button data-v="katakana"><b lang="ja">ア</b>Katakana</button>
            <button data-v="both"><b lang="ja">あア</b>Both</button>
          </div>
        </div>
        <div class="opt"><span class="opt-label">Include</span>
          <div class="toggles">
            <button class="toggle" data-key="dakuten"><b lang="ja">が</b><span>Dakuten<small>゛ g z d b</small></span></button>
            <button class="toggle" data-key="handakuten"><b lang="ja">ぱ</b><span>Handakuten<small>゜ p</small></span></button>
            <button class="toggle" data-key="yoon"><b lang="ja">きゃ</b><span>Combinations<small>kya, sho, chu…</small></span></button>
          </div>
        </div>
        <div class="opt-row">
          <div class="opt"><span class="opt-label">Timer per card</span>
            <div class="seg small" data-key="timer"><button data-v="0">Off</button><button data-v="3">3s</button><button data-v="5">5s</button><button data-v="10">10s</button></div>
          </div>
          <div class="opt"><span class="opt-label">Cards</span>
            <div class="seg small" data-key="count"><button data-v="10">10</button><button data-v="20">20</button><button data-v="50">50</button><button data-v="999">All</button></div>
          </div>
        </div>
        <div class="opt"><span class="opt-label">Answer style</span>
          <div class="seg small" data-key="mode"><button data-v="type">⌨️ Type the romaji</button><button data-v="flip">🃏 Flip &amp; self-check</button></div>
        </div>
        <div class="deck-preview" id="deckPreview" aria-hidden="true"></div>
        <button class="btn primary lg block" id="startCards">Start flashcards →</button>
      </div>

      <div class="side-col">
        <div class="panel wotd">
          <p class="eyebrow">Word of the day</p>
          <div class="wotd-word" lang="ja">${wotd[0]}</div>
          <details><summary>Reveal reading</summary><p><strong>${kanaToRomaji(wotd[0])}</strong> · ${esc(wotd[1])} ${wotd[2]}</p></details>
        </div>
        <div class="panel weak">
          <p class="eyebrow">Trouble spots</p>
          ${weak.length ? `<div class="weak-kana">${weak.map((k) => `<span lang="ja" data-tip="${(me.kanaStats[k].c / me.kanaStats[k].s * 100).toFixed(0)}% correct">${k}</span>`).join('')}</div>
            <button class="btn ghost block" id="drillWeak">Drill these ${weak.length}</button>`
          : `<p class="muted small">Kana you keep missing will show up here so you can drill them. Nothing yet — nice!</p>`}
        </div>
        ${weekBars(me.activity, me.dailyGoal)}
      </div>
    </section>

    <section>
      <div class="section-head"><h2>Reading challenges</h2><p class="muted">Read the word, type it in romaji.</p></div>
      <div class="challenges">
        ${Object.entries(CHALLENGES).map(([id, c]) => {
          const best = me.best[id];
          const badge = id === 'daily' ? (dailyDone ? '<span class="badge done">✓ Done today</span>' : '<span class="badge new">New</span>')
            : best ? `<span class="badge">Best ${best}${id === 'sprint' ? ' words' : ' pts'}</span>` : '';
          return `<a class="challenge ${c.cls}" href="#/challenge/${id}">
            <span class="ch-jp" lang="ja" aria-hidden="true">${c.jp}</span>
            ${badge}
            <h3>${c.name}</h3><p>${c.desc}</p><span class="ch-go">Play →</span>
          </a>`;
        }).join('')}
      </div>
    </section>
  </main>`;

  const sync = () => {
    $$('.seg[data-key]').forEach((seg) => $$('button', seg).forEach((b) => b.setAttribute('aria-pressed', String(String(config[seg.dataset.key]) === b.dataset.v))));
    $$('.toggle').forEach((b) => b.setAttribute('aria-pressed', String(!!config[b.dataset.key])));
    const deck = buildDeck(config);
    $('#deckCount').textContent = `${deck.length} characters in deck`;
    $('#deckPreview').innerHTML = shuffle(deck, seeded(JSON.stringify(config))).slice(0, 14).map((k) => `<span lang="ja">${k.kana}</span>`).join('');
    store.set('hiraku-config', config);
  };
  $$('.seg[data-key] button').forEach((b) => b.onclick = () => {
    const key = b.parentElement.dataset.key; const v = b.dataset.v;
    config[key] = /^\d+$/.test(v) ? Number(v) : v; sync();
  });
  $$('.toggle').forEach((b) => b.onclick = () => { config[b.dataset.key] = !config[b.dataset.key]; sync(); });
  sync();
  $('#startCards').onclick = () => { pending = newDeckSession(); go('#/flashcards'); };
  const dw = $('#drillWeak');
  if (dw) dw.onclick = () => {
    const cards = shuffle([...weak, ...weak].map(cardFor).filter(Boolean));
    pending = { type: 'cards', cards, timer: 0, mode: 'type', label: 'Trouble spots drill' };
    go('#/flashcards');
  };
}

function newDeckSession() {
  const deck = buildDeck(config);
  const names = { hiragana: 'Hiragana', katakana: 'Katakana', both: 'Hiragana + Katakana' };
  const extras = [config.dakuten && 'dakuten', config.handakuten && 'handakuten', config.yoon && 'combos'].filter(Boolean);
  return { type: 'cards', cards: shuffle(deck).slice(0, config.count), timer: config.timer, mode: config.mode, label: names[config.script] + (extras.length ? ` + ${extras.join(', ')}` : '') };
}

// ---------------------------------------------------------------- shared session pieces
function sessionShell({ label, counter }) {
  return `<div class="session-layout">
  <aside class="sess-side" aria-label="Session stats">
    <div class="panel live">
      <p class="eyebrow">Live stats</p>
      <div class="live-grid">
        <div><strong id="lvOk">0</strong><span>correct</span></div>
        <div><strong id="lvNo">0</strong><span>missed</span></div>
        <div><strong id="lvAcc">–</strong><span>accuracy</span></div>
        <div><strong id="lvTime">0:00</strong><span>elapsed</span></div>
      </div>
    </div>
    ${tipCard(TIPS[Math.floor(Math.random() * TIPS.length)])}
  </aside>
  <div class="session">
    <div class="session-top">
      <button class="icon-btn" id="quit" aria-label="Quit session" data-tip="Quit (Esc)">✕</button>
      <div class="progress"><i id="prog"></i></div>
      <span class="counter" id="counter">${counter}</span>
      ${themeButton()}
    </div>
    <p class="session-label">${esc(label)}</p>
    <div class="stage" id="stage"></div>
  </div>
  <aside class="sess-side" aria-label="Recent answers">
    <div class="panel recent">
      <p class="eyebrow">Recent answers</p>
      <ul id="recentList"><li class="muted small empty">Your answers will appear here as you go.</li></ul>
    </div>
  </aside>
  </div>`;
}
// Updates the live side panels during a session; returns a stop function for the clock.
function startLiveSide(t0) {
  const iv = setInterval(() => {
    const el = $('#lvTime'); if (!el) return clearInterval(iv);
    const sec = Math.floor((Date.now() - t0) / 1000); el.textContent = `${Math.floor(sec / 60)}:${pad(sec % 60)}`;
  }, 1000);
  return () => clearInterval(iv);
}
function updateLiveSide(results) {
  const ok = results.filter((r) => r.ok).length; const no = results.length - ok;
  if (!$('#lvOk')) return;
  $('#lvOk').textContent = ok; $('#lvNo').textContent = no;
  $('#lvAcc').textContent = results.length ? `${Math.round((ok / results.length) * 100)}%` : '–';
  $('#recentList').innerHTML = results.slice(-8).reverse().map((r) => `<li class="${r.ok ? 'ok' : 'no'}">
    <span lang="ja">${r.k}</span><span class="r-ro">${r.romaji}</span>${r.meaning ? `<span class="muted small r-me">${esc(r.meaning)}</span>` : ''}<b>${r.ok ? '✓' : '✗'}</b></li>`).join('');
}
function startTimer(seconds, el, onDone) {
  if (!seconds) { el.hidden = true; return () => {}; }
  el.hidden = false;
  const fill = el.firstElementChild; const end = performance.now() + seconds * 1000; let raf;
  const tick = (now) => {
    const left = Math.max(0, end - now); const f = left / (seconds * 1000);
    fill.style.transform = `scaleX(${f})`; el.classList.toggle('urgent', f < 0.3);
    if (left <= 0) return onDone();
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}
async function confirmQuit(answered) {
  if (!answered) return go('#/home');
  if (await modal({ title: 'Quit this session?', text: 'Your answers so far will still be saved to your progress.', confirm: 'Quit and save' })) return true;
  return false;
}

async function saveProgress(payload) {
  try {
    const r = await be.recordProgress({ date: dateKey(), ...payload });
    const before = level(me.xp).n; me = r.user;
    if (level(me.xp).n > before) toast(`Level up! You reached level ${level(me.xp).n} 🎉`, 'good');
    return r;
  } catch (e) { toast('Could not save progress: ' + e.message, 'bad'); return { xpGain: 0 }; }
}

function verdict(pct) {
  if (pct === 100) return ['完璧!', 'kanpeki', 'Perfect!'];
  if (pct >= 85) return ['すばらしい!', 'subarashii', 'Excellent!'];
  if (pct >= 65) return ['いいね!', 'ii ne', 'Nice work!'];
  if (pct >= 40) return ['がんばって!', 'ganbatte', 'Keep going!'];
  return ['だいじょうぶ', 'daijoubu', "It's okay, practice makes perfect"];
}

function renderSummary({ title, results, durationMs, extraStats = [], xpGain, actions, newBest, wordMode }) {
  const correct = results.filter((r) => r.ok).length;
  const pct = results.length ? Math.round((correct / results.length) * 100) : 0;
  const [vJp, vRo, vEn] = verdict(pct);
  const missed = results.filter((r) => !r.ok);
  const R = 54, C = 2 * Math.PI * R;
  $('#stage').innerHTML = `<div class="summary">
    <div class="sum-ring ${pct >= 85 ? 'great' : pct >= 50 ? 'ok' : 'low'}">
      <svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="${R}" class="track"/><circle cx="60" cy="60" r="${R}" class="fill" stroke-dasharray="${C}" stroke-dashoffset="${C}" style="--off:${C * (1 - pct / 100)}"/></svg>
      <div><strong>${pct}%</strong><span>${correct}/${results.length}</span></div>
    </div>
    <h2><span lang="ja">${vJp}</span> <small>${vRo}</small></h2>
    <p class="muted">${vEn} ${esc(title)} complete.</p>
    ${newBest ? '<p class="badge best">🏆 New personal best!</p>' : ''}
    <div class="sum-stats">
      ${extraStats.map(([v, l]) => `<div><strong>${v}</strong><span>${l}</span></div>`).join('')}
      <div><strong>${fmtDuration(durationMs)}</strong><span>time</span></div>
      <div><strong>+${xpGain || 0}</strong><span>XP earned</span></div>
    </div>
    ${wordMode ? `<div class="vocab"><h3>Words you read</h3><ul>${results.map((r) => `<li class="${r.ok ? 'ok' : 'no'}"><span lang="ja">${r.k}</span><span>${r.romaji}</span><span class="muted">${r.emoji || ''} ${esc(r.meaning)}</span></li>`).join('')}</ul></div>`
      : missed.length ? `<div class="missed"><h3>Review these</h3><div class="missed-grid">${missed.map((r) => `<div><span lang="ja">${r.k}</span><small>${r.romaji}</small></div>`).join('')}</div></div>`
      : '<p class="muted">You didn\'t miss a single one. 🎯</p>'}
    <div class="sum-actions">${actions.map((a, i) => `<button class="btn ${i === 0 ? 'primary' : 'ghost'}" data-a="${i}">${a.label}</button>`).join('')}</div>
  </div>`;
  requestAnimationFrame(() => requestAnimationFrame(() => { const f = $('.sum-ring .fill'); if (f) f.style.strokeDashoffset = 'var(--off)'; }));
  $$('.sum-actions .btn').forEach((b) => b.onclick = actions[b.dataset.a].run);
  $('.sum-actions .btn')?.focus();
  $('#counter').textContent = 'Done';
  $('#prog').style.width = '100%';
  $('#quit').onclick = () => go('#/home');
}

// ---------------------------------------------------------------- flashcards
function runFlashcards(sess) {
  pending = null;
  const { cards, timer, mode, label } = sess;
  if (!cards.length) return go('#/home');
  app.innerHTML = sessionShell({ label, counter: `1 / ${cards.length}` });
  const stage = $('#stage');
  let i = 0, combo = 0, bestCombo = 0, waiting = false, stopTimer = () => {}, autoNext;
  const results = []; const t0 = Date.now();

  stage.innerHTML = `
    <div class="combo" id="combo" aria-live="polite"></div>
    <div class="card-wrap"><div class="flashcard" id="card">
      <div class="face front"><span class="script-tag" id="tag"></span><span class="kana" id="kana" lang="ja"></span><span class="flip-hint" id="flipHint">${mode === 'flip' ? 'Tap or press Space to flip' : ''}</span></div>
      <div class="face back"><span class="kana small" id="kanaBack" lang="ja"></span><span class="romaji" id="romaji"></span><span class="given" id="given"></span></div>
    </div></div>
    <div class="timer" id="timer" hidden><i></i></div>
    <div class="answer-area" id="answerArea">
      ${mode === 'type'
        ? `<form id="ansForm" class="ans-form" autocomplete="off"><input id="ans" class="ans-input" placeholder="type romaji…" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Your answer in romaji"><button class="btn primary">Check</button></form>
           <div class="row-actions"><button class="link-btn" id="idk">I don't know</button><span class="muted small" id="hint"></span></div>`
        : `<div class="grade" id="grade" hidden><button class="btn bad" id="miss">✗ Missed <kbd>1</kbd></button><button class="btn good" id="got">✓ Got it <kbd>2</kbd></button></div>
           <button class="btn primary" id="flipBtn">Flip card <kbd>Space</kbd></button>`}
    </div>`;
  const card = $('#card');

  function show() {
    const c = cards[i]; waiting = false;
    card.classList.remove('flipped', 'right', 'wrong');
    card.classList.add('enter'); setTimeout(() => card.classList.remove('enter'), 300);
    $('#tag').textContent = c.script === 'katakana' ? 'カタカナ' : 'ひらがな';
    $('#kana').textContent = c.kana; $('#kanaBack').textContent = c.kana;
    $('#kana').classList.toggle('long', c.kana.length > 1);
    $('#romaji').textContent = c.romaji; $('#given').textContent = '';
    $('#counter').textContent = `${i + 1} / ${cards.length}`;
    $('#prog').style.width = `${(i / cards.length) * 100}%`;
    if (mode === 'type') { const a = $('#ans'); a.value = ''; a.disabled = false; a.focus(); $('#hint').textContent = ''; }
    else { $('#grade').hidden = true; $('#flipBtn').hidden = false; }
    stopTimer = startTimer(timer, $('#timer'), () => timeUp());
  }
  function timeUp() {
    if (mode === 'type') answer(false, '⏱ time\'s up');
    else { flip(); grade(false, '⏱ time\'s up'); }
  }
  function flip() { card.classList.add('flipped'); if (mode === 'flip') { $('#grade').hidden = false; $('#flipBtn').hidden = true; } }
  function record(ok) {
    const c = cards[i];
    results.push({ k: c.kana, ok, romaji: c.romaji }); updateLiveSide(results);
    combo = ok ? combo + 1 : 0; bestCombo = Math.max(bestCombo, combo);
    const cb = $('#combo');
    cb.textContent = combo >= 3 ? `${combo} in a row 🔥` : ''; cb.classList.remove('pop'); void cb.offsetWidth; if (combo >= 3) cb.classList.add('pop');
  }
  function answer(ok, given) {
    if (waiting) return; waiting = true; stopTimer();
    record(ok);
    card.classList.add('flipped', ok ? 'right' : 'wrong');
    $('#given').textContent = ok ? 'Correct!' : given ? `You typed “${given}”` : 'Not quite';
    if (mode === 'type') $('#ans').disabled = !ok;
    if (ok) autoNext = setTimeout(next, 650);
    else { $('#hint').textContent = 'Press Enter to continue'; const a = $('#ans'); a.disabled = false; a.value = ''; a.placeholder = 'press Enter'; a.focus(); }
  }
  function grade(ok, given) {
    if (waiting) return; waiting = true; stopTimer();
    record(ok); card.classList.add(ok ? 'right' : 'wrong');
    if (given) $('#given').textContent = given;
    autoNext = setTimeout(next, ok ? 350 : 900);
  }
  function next() {
    clearTimeout(autoNext); i++;
    if (mode === 'type') $('#ans').placeholder = 'type romaji…';
    if (i >= cards.length) return finish(); show();
  }
  async function finish(early) {
    stopTimer(); document.removeEventListener('keydown', onKey);
    const durationMs = Date.now() - t0;
    if (!results.length) return go('#/home');
    $('#stage').innerHTML = '<p class="muted center">Saving…</p>';
    const correct = results.filter((r) => r.ok).length;
    const r = await saveProgress({ mode: 'flashcards', label, total: results.length, correct, durationMs, results: results.map(({ k, ok }) => ({ k, ok })) });
    if (early && location.hash !== '#/flashcards') return;
    const missed = results.filter((x) => !x.ok).map((x) => cardFor(x.k)).filter(Boolean);
    const actions = [];
    if (missed.length) actions.push({ label: `Practice ${missed.length} missed`, run: () => { pending = { type: 'cards', cards: shuffle(missed), timer, mode, label: 'Missed cards' }; go('#/flashcards'); } });
    actions.push({ label: 'New round', run: () => { pending = newDeckSession(); go('#/flashcards'); } });
    actions.push({ label: 'Home', run: () => go('#/home') });
    renderSummary({ title: label, results, durationMs, xpGain: r.xpGain, actions,
      extraStats: [[bestCombo, 'best combo'], [fmtDuration(durationMs / results.length).replace(/^0s$/, '<1s'), 'per card']] });
  }
  function onKey(e) {
    if (document.querySelector('.modal-wrap')) return;
    if (e.key === 'Escape') { e.preventDefault(); quit(); return; }
    if (mode === 'flip') {
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!card.classList.contains('flipped')) flip(); }
      else if (card.classList.contains('flipped') && !waiting && (e.key === '1' || e.key === 'ArrowLeft')) grade(false);
      else if (card.classList.contains('flipped') && !waiting && (e.key === '2' || e.key === 'ArrowRight')) grade(true);
    }
  }
  async function quit() {
    const ok = await confirmQuit(results.length);
    if (ok) { stopTimer(); clearTimeout(autoNext); await finish(true); }
  }
  document.addEventListener('keydown', onKey);
  const stopSide = startLiveSide(t0);
  cleanup = () => { stopTimer(); clearTimeout(autoNext); stopSide(); document.removeEventListener('keydown', onKey); };
  $('#quit').onclick = quit;
  if (mode === 'type') {
    $('#ansForm').onsubmit = (e) => {
      e.preventDefault();
      if (waiting) { if (card.classList.contains('wrong')) next(); return; }
      const v = $('#ans').value.trim(); if (!v) return;
      const c = cards[i]; answer(isCorrect(v, [c.romaji, ...c.alt]), v);
    };
    $('#idk').onclick = () => { if (!waiting) answer(false); else if (card.classList.contains('wrong')) next(); };
  } else {
    $('#flipBtn').onclick = flip; card.onclick = () => { if (!card.classList.contains('flipped')) flip(); };
    $('#miss').onclick = () => grade(false); $('#got').onclick = () => grade(true);
  }
  show();
}

// ---------------------------------------------------------------- word challenges
function runChallenge(id) {
  const def = CHALLENGES[id]; if (!def) return go('#/home');
  const toCard = (w) => ({ k: w[0], meaning: w[1], emoji: w[2], romaji: kanaToRomaji(w[0]) });
  let words;
  if (id === 'hiragana') words = shuffle(HIRAGANA_WORDS).slice(0, 10).map(toCard);
  else if (id === 'katakana') words = shuffle(KATAKANA_WORDS).slice(0, 10).map(toCard);
  else if (id === 'daily') words = shuffle(allWords(), seeded('daily' + dateKey())).slice(0, 8).map(toCard);
  else words = shuffle(allWords()).map(toCard);
  const sprint = id === 'sprint';
  const SPRINT_SECONDS = 60;
  app.innerHTML = sessionShell({ label: def.name, counter: sprint ? '0 read' : `1 / ${words.length}` });
  const stage = $('#stage');
  stage.innerHTML = `
    <div class="score-line"><span>Score <strong id="score">0</strong></span>${sprint ? '<span class="clock" id="clock">60</span>' : ''}</div>
    <div class="word-card" id="wcard">
      <div class="word" id="word" lang="ja"></div>
      <div class="reveal" id="reveal"></div>
      <div class="meaning" id="meaning"></div>
    </div>
    <div class="timer" id="timer" hidden><i></i></div>
    <form id="ansForm" class="ans-form" autocomplete="off"><input id="ans" class="ans-input" placeholder="type the romaji…" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Your answer in romaji"><button class="btn primary">Check</button></form>
    <div class="row-actions">${sprint ? '<button class="link-btn" id="skip">Skip →</button>' : '<button class="link-btn" id="hintBtn">💡 Hint (−3)</button><button class="link-btn" id="skip">Give up</button>'}<span class="muted small" id="note"></span></div>`;
  let i = 0, score = 0, hints = 0, waiting = false, wordStart = 0, autoNext, stopTimer = () => {};
  const results = []; const t0 = Date.now();
  const wcard = $('#wcard'), input = $('#ans');

  function show() {
    const w = words[i]; waiting = false; hints = 0; wordStart = Date.now();
    wcard.className = 'word-card enter'; setTimeout(() => wcard.classList.remove('enter'), 300);
    $('#word').textContent = w.k;
    $('#word').style.fontSize = w.k.length > 6 ? 'clamp(2.4rem, 9vw, 4rem)' : '';
    $('#reveal').innerHTML = syllables(w.k).map((p) => `<span><b lang="ja">${p.kana}</b><i>${p.romaji}</i></span>`).join('');
    $('#meaning').textContent = '';
    input.value = ''; input.disabled = false; input.focus(); $('#note').textContent = '';
    if (!sprint) $('#counter').textContent = `${i + 1} / ${words.length}`;
    if (!sprint) $('#prog').style.width = `${(i / words.length) * 100}%`;
  }
  function hint() {
    if (waiting) return;
    const spans = $$('#reveal span:not(.shown)'); if (!spans.length) return;
    spans[0].classList.add('shown'); hints++;
  }
  function answer(ok, given) {
    if (waiting) return; waiting = true;
    const w = words[i]; const secs = (Date.now() - wordStart) / 1000;
    let pts = 0;
    if (ok) pts = sprint ? 1 : Math.max(2, 10 + Math.min(5, Math.max(0, Math.round(5 - (secs - 3) * 0.7))) - hints * 3);
    score += pts; $('#score').textContent = score;
    results.push({ ...w, ok }); updateLiveSide(results);
    wcard.classList.add(ok ? 'right' : 'wrong');
    $$('#reveal span').forEach((s) => s.classList.add('shown'));
    $('#meaning').textContent = `${w.emoji} ${w.meaning}`;
    $('#note').textContent = ok ? (sprint ? '' : `+${pts} pts`) : given ? `You typed “${given}” · Press Enter` : 'Press Enter to continue';
    if (sprint) { $('#counter').textContent = `${results.filter((r) => r.ok).length} read`; autoNext = setTimeout(next, ok ? 450 : 1100); }
    else if (ok) autoNext = setTimeout(next, 1100);
    else { input.value = ''; input.placeholder = 'press Enter'; }
  }
  function next() {
    clearTimeout(autoNext); i++; input.placeholder = 'type the romaji…';
    if (i >= words.length) return finish(); show();
  }
  async function finish(early) {
    stopTimer(); clearTimeout(autoNext); cleanupKeys();
    const durationMs = Date.now() - t0;
    if (!results.length) return go('#/home');
    stage.innerHTML = '<p class="muted center">Saving…</p>';
    const correct = results.filter((r) => r.ok).length;
    const finalScore = sprint ? correct : score;
    const r = await saveProgress({ mode: 'challenge', challengeId: id, label: def.name, total: results.length, correct, durationMs, score: finalScore });
    if (early && !location.hash.startsWith('#/challenge')) return;
    renderSummary({
      title: def.name, results, durationMs, xpGain: r.xpGain, newBest: r.newBest, wordMode: true,
      extraStats: [[finalScore, sprint ? 'words read' : 'points'], [me.best[id] || finalScore, 'personal best']],
      actions: [
        ...(id === 'daily' ? [] : [{ label: 'Play again', run: () => go('#/challenge/' + id) }]),
        { label: 'Home', run: () => go('#/home') },
      ],
    });
  }
  const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('.modal-wrap')) { e.preventDefault(); quit(); } };
  const cleanupKeys = () => document.removeEventListener('keydown', onKey);
  async function quit() {
    if (sprint && results.length) { stopTimer(); clearTimeout(autoNext); return finish(true); }
    const ok = await confirmQuit(results.length);
    if (ok) { stopTimer(); clearTimeout(autoNext); await finish(true); }
  }
  document.addEventListener('keydown', onKey);
  const stopSide = startLiveSide(t0);
  cleanup = () => { stopTimer(); clearTimeout(autoNext); stopSide(); cleanupKeys(); };
  $('#quit').onclick = quit;
  $('#ansForm').onsubmit = (e) => {
    e.preventDefault();
    if (waiting) { if (!sprint && wcard.classList.contains('wrong')) next(); return; }
    const v = input.value.trim(); if (!v) return;
    answer(isCorrect(v, [words[i].romaji]), v);
  };
  $('#skip').onclick = () => { if (!waiting) answer(false); else if (wcard.classList.contains('wrong')) next(); input.focus(); };
  $('#hintBtn') && ($('#hintBtn').onclick = () => { hint(); input.focus(); });
  if (sprint) {
    const end = Date.now() + SPRINT_SECONDS * 1000;
    $('#timer').hidden = false;
    const iv = setInterval(() => {
      const left = Math.max(0, end - Date.now());
      $('#clock').textContent = Math.ceil(left / 1000);
      $('#timer i').style.transform = `scaleX(${left / (SPRINT_SECONDS * 1000)})`;
      $('#timer').classList.toggle('urgent', left < 10000);
      if (left <= 0) { clearInterval(iv); waiting = true; finish(); }
    }, 100);
    stopTimer = () => clearInterval(iv);
  }
  show();
}

// ---------------------------------------------------------------- profile
function heatmap(activity, goal, weeks = 53) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const start = addDays(today, -((weeks - 1) * 7) - today.getDay());
  const lvl = (n) => (!n ? 0 : n < goal / 2 ? 1 : n < goal ? 2 : n < goal * 2 ? 3 : 4);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  let cols = '', labels = '', total = 0, lastMonth = -1;
  for (let w = 0; addDays(start, w * 7) <= today; w++) {
    let cells = '';
    const first = addDays(start, w * 7);
    // label a column if the month changes within it (like GitHub)
    const m = addDays(first, 6 - 0).getDate() <= 7 || w === 0 ? addDays(first, 6).getMonth() : -1;
    labels += `<span>${m !== -1 && m !== lastMonth && w < weeks - 1 ? months[m] : ''}</span>`;
    if (m !== -1) lastMonth = m;
    for (let d = 0; d < 7; d++) {
      const day = addDays(first, d);
      if (day > today) { cells += '<i class="future"></i>'; continue; }
      const n = activity[dateKey(day)] || 0; total += n;
      const label = day.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
      cells += `<i class="l${lvl(n)}" data-tip="${n ? `${n} review${n === 1 ? '' : 's'}` : 'No practice'} on ${label}"></i>`;
    }
    cols += `<div class="hm-col">${cells}</div>`;
  }
  return { total, html: `<div class="heatmap-scroll"><div class="heatmap">
    <div class="hm-months">${labels}</div>
    <div class="hm-body"><div class="hm-days"><span></span><span>Mon</span><span></span><span>Wed</span><span></span><span>Fri</span><span></span></div><div class="hm-grid">${cols}</div></div>
  </div></div>
  <div class="hm-foot"><span class="muted small">Shades follow your daily goal of ${goal}.</span><span class="legend">Less <i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i> More</span></div>` };
}

function renderProfile() {
  const u = me; const s = streaks(u.activity); const lv = level(u.xp);
  const acc = u.stats.reviewed ? Math.round((u.stats.correct / u.stats.reviewed) * 100) : 0;
  const joined = new Date(u.createdAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const unlocked = ACHIEVEMENTS.filter((a) => a.test(u, s));
  const scriptTab = store.get('hiraku-chart', 'hiragana');
  const tab = store.get('hiraku-settings-tab', 'profile');
  const theme = document.documentElement.dataset.theme || 'auto';

  app.innerHTML = `${topbar('profile')}
  <main class="page profile">
    <section class="panel profile-head">
      <div class="avatar-edit">
        ${avatar(u, 'xl')}
        <label class="avatar-btn" data-tip="Change photo">📷<input type="file" id="photo" accept="image/png,image/jpeg,image/webp" hidden></label>
      </div>
      <div class="who">
        <h1>${esc(u.displayName)}</h1>
        <p class="muted">@${esc(u.username)} · Learning since ${joined}</p>
        ${u.bio ? `<p class="bio">${esc(u.bio)}</p>` : '<p class="bio muted"><em>No bio yet. Add one in settings below.</em></p>'}
      </div>
      <div class="level-card">
        <div class="level-badge"><span>Lv</span>${lv.n}</div>
        <div><strong>${levelTitle(lv.n)}</strong><div class="bar"><i style="width:${(lv.into / lv.need) * 100}%"></i></div><span class="muted small">${fmtNum(lv.into)} / ${fmtNum(lv.need)} XP to level ${lv.n + 1}</span></div>
      </div>
    </section>

    <section class="stat-tiles">
      <div class="tile fire"><span class="t-icon">🔥</span><strong>${s.current}</strong><span>current streak</span></div>
      <div class="tile"><span class="t-icon">🏔️</span><strong>${s.longest}</strong><span>longest streak</span></div>
      <div class="tile"><span class="t-icon">🃏</span><strong>${fmtNum(u.stats.reviewed)}</strong><span>total reviews</span></div>
      <div class="tile"><span class="t-icon">🎯</span><strong>${acc}%</strong><span>accuracy</span></div>
      <div class="tile"><span class="t-icon">⏳</span><strong>${fmtDuration(u.stats.timeMs).replace(/ \d+s$/, '')}</strong><span>time studied</span></div>
      <div class="tile"><span class="t-icon" lang="ja">字</span><strong>${masteredCount(u.kanaStats)}<small>/${TOTAL_KANA}</small></strong><span>kana mastered</span></div>
    </section>

    <section class="profile-grid">
      <div class="panel">
        <div class="panel-head"><h2>Kana mastery</h2>
          <div class="seg small" id="chartTabs"><button data-v="hiragana" aria-pressed="${scriptTab === 'hiragana'}">ひらがな</button><button data-v="katakana" aria-pressed="${scriptTab === 'katakana'}">カタカナ</button></div>
        </div>
        <div class="kana-chart" id="kanaChart"></div>
        <div class="chart-legend"><span><i class="m-unseen"></i>Not seen</span><span><i class="m-learning"></i>Learning</span><span><i class="m-familiar"></i>Familiar</span><span><i class="m-mastered"></i>Mastered</span></div>
      </div>
      <div class="col">
        <div class="panel">
          <div class="panel-head"><h2>Achievements</h2><span class="muted small">${unlocked.length} / ${ACHIEVEMENTS.length}</span></div>
          <div class="achievements">${ACHIEVEMENTS.map((a) => { const on = unlocked.includes(a); return `<div class="ach ${on ? 'on' : ''}" data-tip="${esc(a.desc)}${on ? ' ✓' : ''}"><span lang="ja">${a.icon}</span><small>${a.name}</small></div>`; }).join('')}</div>
        </div>
        <div class="panel">
          <div class="panel-head"><h2>Personal bests</h2></div>
          <ul class="bests">${Object.entries(CHALLENGES).filter(([id]) => id !== 'daily').map(([id, c]) => `<li><span>${c.name}</span><strong>${u.best[id] ? `${u.best[id]} ${id === 'sprint' ? 'words' : 'pts'}` : '—'}</strong></li>`).join('')}
            <li><span>Daily sets completed</span><strong>${new Set(u.history.filter((h) => h.challengeId === 'daily').map((h) => h.date)).size}${u.history.length >= 30 ? '+' : ''}</strong></li></ul>
        </div>
        ${streakCard(u)}
      </div>
    </section>

    <section class="profile-grid lower">
      <div class="panel">
        <div class="panel-head"><h2>Recent sessions</h2></div>
        ${u.history.length ? `<ul class="history">${u.history.slice(0, 5).map((h) => `<li>
          <span class="h-icon">${h.mode === 'challenge' ? '📝' : '🃏'}</span>
          <div><strong>${esc(h.label || (h.mode === 'challenge' ? 'Challenge' : 'Flashcards'))}</strong><span class="muted small">${timeAgo(h.at)} · ${fmtDuration(h.durationMs)}</span></div>
          <span class="h-score ${h.total && h.correct / h.total >= 0.8 ? 'good' : ''}">${h.correct}/${h.total}</span></li>`).join('')}</ul>`
          : '<p class="muted">No sessions yet. <a href="#/home">Start your first one →</a></p>'}
        </div>
        ${studyRhythm(u)}
    </section>

    <section class="panel settings">
      <div class="settings-nav">
        <h2>Settings</h2>
        <div class="tabs vertical" id="setTabs">
          ${[['profile', '👤 Profile'], ['password', '🔑 Password'], ['look', '🎨 Appearance'], ['danger', '🚪 Account']].map(([k, l]) => `<button data-t="${k}" class="${tab === k ? 'active' : ''}">${l}</button>`).join('')}
        </div>
      </div>
      <div class="settings-body">
        <form class="set-pane" data-p="profile" id="profileForm" ${tab === 'profile' ? '' : 'hidden'}>
          <label class="field"><span>Display name</span><input name="displayName" maxlength="40" value="${esc(u.displayName)}" required></label>
          <label class="field"><span>Bio</span><textarea name="bio" maxlength="160" rows="2" placeholder="Why are you learning Japanese?">${esc(u.bio)}</textarea></label>
          <label class="field"><span>Daily goal <em>(reviews per day)</em></span><input name="dailyGoal" type="number" min="5" max="500" value="${u.dailyGoal}"></label>
          <div class="photo-row">${avatar(u, 'sm')}<label class="btn ghost sm">Upload photo<input type="file" id="photo2" accept="image/png,image/jpeg,image/webp" hidden></label>${u.avatar ? '<button type="button" class="link-btn" id="removePhoto">Remove photo</button>' : ''}</div>
          <button class="btn primary">Save profile</button>
        </form>
        <form class="set-pane" data-p="password" id="pwForm" ${tab === 'password' ? '' : 'hidden'}>
          <label class="field"><span>Current password</span><input name="current" type="password" autocomplete="current-password" required></label>
          <label class="field"><span>New password</span><input name="next" type="password" autocomplete="new-password" minlength="6" required></label>
          <label class="field"><span>Confirm new password</span><input name="confirm" type="password" autocomplete="new-password" required></label>
          <p class="form-error" id="pwError"></p>
          <button class="btn primary">Change password</button>
        </form>
        <div class="set-pane" data-p="look" ${tab === 'look' ? '' : 'hidden'}>
          <p class="opt-label">Theme</p>
          <p class="muted small" style="margin-bottom:.8rem">System follows your device's setting. You can also switch any time with the sun/moon button at the top of every page.</p>
          <div class="seg small" id="themeSeg">${[['auto', '🖥 System'], ['light', '☀️ Light'], ['dark', '🌙 Dark']].map(([v, l]) => `<button data-v="${v}" aria-pressed="${theme === v}">${l}</button>`).join('')}</div>
        </div>
        <div class="set-pane" data-p="danger" ${tab === 'danger' ? '' : 'hidden'}>
          <button class="btn ghost block" id="logout">Log out</button>
          <div class="danger-zone">
            <div><strong>Reset progress</strong><p class="muted small">Clears your streak, stats and history. Your account stays.</p></div><button class="btn danger-outline sm" id="resetBtn">Reset</button>
          </div>
          <div class="danger-zone">
            <div><strong>Delete account</strong><p class="muted small">Permanently removes your account and all data.</p></div><button class="btn danger sm" id="deleteBtn">Delete</button>
          </div>
        </div>
      </div>
    </section>
  </main>`;

  const drawChart = (script) => {
    $('#kanaChart').innerHTML = GRID.map((row, ri) => `${ri === 11 ? '<div class="chart-sep">Dakuten · Handakuten</div>' : ''}<div class="chart-row">${row.map((h) => {
      if (!h) return '<span class="empty"></span>';
      const k = script === 'katakana' ? toKata(h) : h; const ks = u.kanaStats[k]; const m = mastery(ks);
      return `<span class="m-${m}" data-tip="${romajiOf[h]} · ${ks ? `${ks.c}/${ks.s} correct` : 'not seen yet'}"><b lang="ja">${k}</b><small>${romajiOf[h]}</small></span>`;
    }).join('')}</div>`).join('');
  };
  drawChart(scriptTab);
  $('#hmExpand').onclick = () => openYearHeatmap(u);
  $$('.heatmap-scroll').forEach((sc) => { sc.scrollLeft = sc.scrollWidth; });
  $$('#chartTabs button').forEach((b) => b.onclick = () => {
    store.set('hiraku-chart', b.dataset.v); $$('#chartTabs button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); drawChart(b.dataset.v);
  });
  $$('#setTabs button').forEach((b) => b.onclick = () => {
    store.set('hiraku-settings-tab', b.dataset.t);
    $$('#setTabs button').forEach((x) => x.classList.toggle('active', x === b));
    $$('.set-pane').forEach((p) => (p.hidden = p.dataset.p !== b.dataset.t));
  });

  const onPhoto = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const blob = await resizeImage(file, 256);
      me = await be.setAvatar(blob);
      toast('Photo updated', 'good'); renderProfile();
    } catch (ex) { toast(ex.message || 'Could not read that image.', 'bad'); }
  };
  $('#photo').onchange = onPhoto; $('#photo2').onchange = onPhoto;
  const rp = $('#removePhoto');
  if (rp) rp.onclick = async () => { me = await be.removeAvatar(); toast('Photo removed'); renderProfile(); };

  $('#profileForm').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target;
    try {
      me = await be.updateProfile({ displayName: f.displayName.value, bio: f.bio.value, dailyGoal: Number(f.dailyGoal.value) });
      toast('Profile saved', 'good'); renderProfile();
    } catch (ex) { toast(ex.message, 'bad'); }
  };
  $('#pwForm').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target; const err = $('#pwError'); err.textContent = '';
    if (f.next.value.length < 6) return (err.textContent = 'New password must be at least 6 characters.');
    if (f.next.value !== f.confirm.value) return (err.textContent = 'New passwords do not match.');
    const btn = f.querySelector('.btn'); btn.disabled = true;
    try { await be.changePassword(f.current.value, f.next.value); f.reset(); toast('Password changed', 'good'); }
    catch (ex) { err.textContent = ex.message; }
    btn.disabled = false;
  };
  $$('#themeSeg button').forEach((b) => b.onclick = () => setTheme(b.dataset.v));
  $('#logout').onclick = logout;
  $('#resetBtn').onclick = async () => {
    const pw = await modal({ title: 'Reset all progress?', text: 'Your streak, heatmap, stats and achievements will be cleared. This cannot be undone.', confirm: 'Reset progress', danger: true, password: true });
    if (pw == null) return;
    try { me = await be.resetProgress(pw); toast('Progress reset. A fresh start!'); renderProfile(); }
    catch (ex) { toast(ex.message, 'bad'); }
  };
  $('#deleteBtn').onclick = async () => {
    const pw = await modal({ title: 'Delete your account?', text: 'This permanently deletes your account and all progress. This cannot be undone.', confirm: 'Delete forever', danger: true, password: true });
    if (pw == null) return;
    try { await be.deleteAccount(pw); me = null; toast('Account deleted. さようなら!'); go('#/login'); }
    catch (ex) { toast(ex.message, 'bad'); }
  };
}

const COMPACT_WEEKS = 18;
function streakCard(u) {
  const hm = heatmap(u.activity, u.dailyGoal, COMPACT_WEEKS);
  const since = dateKey(addDays(new Date(), -COMPACT_WEEKS * 7));
  const recent = Object.entries(u.activity).filter(([k, n]) => k >= since && n > 0).map(([, n]) => n);
  const f = { active: recent.length, best: recent.length ? Math.max(...recent) : 0, goalDays: recent.filter((n) => n >= u.dailyGoal).length };
  return `<div class="panel streak-card">
    <div class="panel-head"><div><h2>Streak calendar</h2><p class="muted small">${fmtNum(hm.total)} reviews in the last 4 months</p></div>
      <button type="button" class="btn ghost sm" id="hmExpand" aria-haspopup="dialog">⤢ Full year</button></div>
    ${hm.html}
    <div class="hm-facts">
      <div><strong>${f.active}</strong><span>active days</span></div>
      <div><strong>${fmtNum(f.best)}</strong><span>most in a day</span></div>
      <div><strong>${f.goalDays}</strong><span>goal days</span></div>
    </div>
  </div>`;
}
function openYearHeatmap(u) {
  const hm = heatmap(u.activity, u.dailyGoal);
  const s = streaks(u.activity);
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal hm-modal" role="dialog" aria-modal="true" aria-labelledby="hmTitle">
    <div class="panel-head"><div><h3 id="hmTitle">${fmtNum(hm.total)} reviews in the last year</h3><p class="muted small">${s.activeDays} active day${s.activeDays === 1 ? '' : 's'} · longest streak ${s.longest} day${s.longest === 1 ? '' : 's'}</p></div>
      <button type="button" class="icon-btn" data-x aria-label="Close">✕</button></div>
    ${hm.html}
  </div>`;
  document.body.append(wrap);
  const sc = wrap.querySelector('.heatmap-scroll'); sc.scrollLeft = sc.scrollWidth;
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); $('#hmExpand')?.focus(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.closest('[data-x]')) close(); });
  wrap.querySelector('[data-x]').focus();
}
function studyRhythm(u) {
  const byDay = Array(7).fill(0);
  for (const [k, n] of Object.entries(u.activity)) byDay[new Date(k + 'T00:00:00').getDay()] += n;
  const total = byDay.reduce((a, b) => a + b, 0);
  const names = [...Array(7)].map((_, i) => new Date(2023, 0, 1 + i).toLocaleDateString(undefined, { weekday: 'short' }));
  const longNames = [...Array(7)].map((_, i) => new Date(2023, 0, 1 + i).toLocaleDateString(undefined, { weekday: 'long' }));
  if (!total) return `<div class="panel"><div class="panel-head"><h2>Study rhythm</h2></div>
    <div class="rhythm ghost" aria-hidden="true">${[40, 65, 30, 80, 55, 25, 45].map((h, i) => `<div class="rh-col"><div class="bar-track"><i style="height:${h}%"></i></div><span>${names[i]}</span></div>`).join('')}</div>
    <p class="muted small rhythm-empty">Practice on a few different days and this chart will show your best day, favorite time of day and average session size.</p></div>`;
  const max = Math.max(...byDay); const top = byDay.indexOf(max);
  const hours = u.history.map((h) => new Date(h.at).getHours());
  const slot = (h) => (h < 5 ? 'Late night 🌙' : h < 12 ? 'Morning 🌅' : h < 17 ? 'Afternoon ☀️' : h < 21 ? 'Evening 🌆' : 'Night 🌃');
  const counts = {}; hours.forEach((h) => { counts[slot(h)] = (counts[slot(h)] || 0) + 1; });
  const fav = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
  const avgSession = u.stats.sessions ? Math.round(u.stats.reviewed / u.stats.sessions) : 0;
  return `<div class="panel">
    <div class="panel-head"><h2>Study rhythm</h2></div>
    <div class="rhythm">${byDay.map((n, i) => `<div class="rh-col ${i === top ? 'top' : ''}" data-tip="${fmtNum(n)} reviews on ${longNames[i]}s"><div class="bar-track"><i style="height:${(n / max) * 100}%"></i></div><span>${names[i]}</span></div>`).join('')}</div>
    <div class="rhythm-facts">
      <div><span class="muted small">Best day</span><strong>${longNames[top]}</strong></div>
      ${fav ? `<div><span class="muted small">Favorite time</span><strong>${fav}</strong></div>` : ''}
      <div><span class="muted small">Avg. per session</span><strong>${avgSession} reviews</strong></div>
    </div>
  </div>`;
}

function resizeImage(file, size) {
  return new Promise((resolve, reject) => {
    if (file.size > 15 * 1024 * 1024) return reject(new Error('That image is too large (max 15 MB).'));
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = c.height = size;
      const s = Math.min(img.width, img.height);
      c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
      URL.revokeObjectURL(url); c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not read that image.'))), 'image/jpeg', 0.86);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that image.')); };
    img.src = url;
  });
}

// ---------------------------------------------------------------- boot
(async () => {
  app.innerHTML = '<div class="boot"><span class="brand-mark">ひ</span></div>';
  be = await createBackend();
  try { me = await be.me(); } catch (e) { me = null; console.error(e); }
  be.onSignedOut(() => { if (me) { me = null; go('#/login'); } });
  render();
})();
