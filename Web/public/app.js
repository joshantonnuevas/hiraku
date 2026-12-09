import { buildDeck, cardFor, toKata, GRID, ALL_HIRAGANA, kanaToRomaji, syllables, romajiOf } from './kana.js';
import { HIRAGANA_WORDS, KATAKANA_WORDS } from './words.js';
import { createBackend } from './backend.js';
import { t, lang, setLang, locale } from './i18n.js';
import { KANJI_CATEGORIES, ALL_KANJI, kanjiCard, isKanjiWord, buildKanjiDeck } from './kanji.js';
import { answerKey, cardItem, answerText, gradeItem, challengePoints } from './items.js';
import { initQuizzes } from './quiz.js';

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
function fmtDuration(ms, noSeconds = false) {
  const s = Math.round(ms / 1000); if (s < 1) return t('<1s'); if (s < 60) return t('{s}s', { s });
  const m = Math.floor(s / 60); if (m < 60) return noSeconds ? t('{m}m', { m }) : t('{m}m {s}s', { m, s: pad(s % 60) });
  return t('{h}h {m}m', { h: Math.floor(m / 60), m: pad(m % 60) });
}
function timeAgo(at) {
  const s = (Date.now() - at) / 1000;
  if (s < 60) return t('Just now'); if (s < 3600) return t('{n} min ago', { n: Math.floor(s / 60) });
  if (s < 86400) return t('{n} h ago', { n: Math.floor(s / 3600) }); const d = Math.floor(s / 86400);
  return d === 1 ? t('Yesterday') : t('{n} days ago', { n: d });
}
const fmtNum = (n) => Number(n || 0).toLocaleString(locale());
const plural = (n, one, many, vars = {}) => t(n === 1 ? one : many, { n, ...vars });

let be; // backend (Supabase or demo)

function toast(msg, kind = 'info') {
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`; el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.classList.add('out'), 2600); setTimeout(() => el.remove(), 3000);
}

function modal({ title, text, confirm = t('Confirm'), danger = false, password = false, field = null }) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    wrap.innerHTML = `<form class="modal" role="dialog" aria-modal="true" aria-labelledby="mt">
      <h3 id="mt">${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}
      ${password ? `<label class="field"><span>${t('Password')}</span><input type="password" name="pw" required autocomplete="current-password" placeholder="${t('Enter your password')}"></label>` : ''}
      ${field ? `<label class="field"><span>${esc(field.label)}</span><input name="val" required maxlength="${field.maxlength || 60}" autocomplete="off" value="${esc(field.value || '')}" placeholder="${esc(field.placeholder || '')}"></label>` : ''}
      <div class="modal-actions"><button type="button" class="btn ghost" data-x>${t('Cancel')}</button><button class="btn ${danger ? 'danger' : 'primary'}">${esc(confirm)}</button></div>
    </form>`;
    document.body.append(wrap);
    const close = (v) => { wrap.remove(); resolve(v); };
    wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.hasAttribute('data-x')) close(null); });
    wrap.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); close(password ? e.target.pw.value : field ? e.target.val.value.trim() : true); });
    (wrap.querySelector('input') || wrap.querySelector('.btn:last-child')).focus();
  });
}

// Tooltips for any element with data-tip
const tip = $('#tooltip');
// Mouse only: on a phone or tablet a tap fakes a hover, and the tooltip would stay stuck on screen
// (often on top of whatever the tap just opened).
const hideTip = () => tip.classList.remove('show');
document.addEventListener('pointerover', (e) => {
  const t = e.pointerType === 'mouse' && e.target.closest('[data-tip]');
  if (!t) { hideTip(); return; }
  tip.textContent = t.dataset.tip; tip.classList.add('show');
  const r = t.getBoundingClientRect(); const w = tip.offsetWidth;
  tip.style.left = `${Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8)}px`;
  const above = r.top - tip.offsetHeight - 8;
  const below = above < 6 || t.closest('.topbar, .session-top');
  tip.style.top = `${below ? r.bottom + 8 : above}px`;
});
addEventListener('scroll', hideTip, { passive: true });
document.addEventListener('pointerdown', hideTip, true);
document.addEventListener('keydown', hideTip, true);

// ---------------------------------------------------------------- light / dark theme
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
const effectiveTheme = () => document.documentElement.dataset.theme || (darkQuery.matches ? 'dark' : 'light');
// Line icons drawn on a 24px grid, used in place of emoji so the interface reads calm and consistent.
const ICON_PATHS = {
  book: '<path d="M2 4.5h6a4 4 0 0 1 4 4V21a3 3 0 0 0-3-3H2z"/><path d="M22 4.5h-6a4 4 0 0 0-4 4V21a3 3 0 0 1 3-3h7z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>',
  flame: '<path d="M12 22c3.9 0 7-2.8 7-6.8 0-3.3-2-5.6-3.6-7.4-.3 2.3-1.5 3.6-2.9 3.6.4-3.1-.9-6.4-4-8.4.2 3.4-3.5 6.2-3.5 11.1C5 19.2 8.1 22 12 22z"/>',
  bulb: '<path d="M9 18h6M10 21.5h4"/><path d="M12 2.5a6.5 6.5 0 0 0-3.9 11.7c.6.5.9 1.1.9 1.8h6c0-.7.3-1.3.9-1.8A6.5 6.5 0 0 0 12 2.5z"/>',
  logout: '<path d="M15 3.5h3a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2h-3M10 16.5 14.5 12 10 7.5M14.5 12H3.5"/>',
  keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M7.5 14h9"/>',
  cards: '<rect x="3" y="6" width="12" height="15" rx="2.5"/><path d="M8.5 3H19a2 2 0 0 1 2 2v12"/>',
  bolt: '<path d="M13 2.5 4.5 13.5h6.5l-1 8 8.5-11h-6.5z"/>',
  eye: '<path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z"/><circle cx="12" cy="12" r="3"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  camera: '<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2.5h6L16.5 7h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="12.5" r="3.5"/>',
  pencil: '<path d="M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 3L8 18.5z"/><path d="M13.5 7l3 3"/>',
  quiz: '<rect x="4.5" y="3.5" width="15" height="18" rx="2.5"/><path d="M9 3.5V2.5h6v1"/><path d="M8.5 11l2 2 4-4.5M8.5 17h7"/>',
  upload: '<path d="M12 15.5V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5"/>',
  copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="2.5"/><path d="M15.5 8.5V5a1.5 1.5 0 0 0-1.5-1.5H5A1.5 1.5 0 0 0 3.5 5v9A1.5 1.5 0 0 0 5 15.5h3.5"/>',
  refresh: '<path d="M20 11.5A8 8 0 0 0 6 6.3L4 8.5M4 4v4.5h4.5M4 12.5a8 8 0 0 0 14 5.2l2-2.2M20 20v-4.5h-4.5"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  shield: '<path d="M12 2.5 4.5 5.5v6c0 4.6 3.2 8.4 7.5 10 4.3-1.6 7.5-5.4 7.5-10v-6z"/><path d="M8.8 12l2.2 2.2 4.2-4.4"/>',
  alert: '<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.5h.01"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  chevL: '<path d="m14.5 6-6 6 6 6"/>',
  chevR: '<path d="m9.5 6 6 6-6 6"/>',
};
const icon = (name, size = 18) => `<svg class="ico" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICON_PATHS[name]}</svg>`;
const CLOSE_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const SUN = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z"/></svg>';
function themeButton(extra = '') {
  const dark = effectiveTheme() === 'dark';
  return `<button type="button" class="icon-btn theme-btn ${extra}" data-theme-toggle aria-label="${t(dark ? 'Switch to light mode' : 'Switch to dark mode')}" data-tip="${t(dark ? 'Light Mode' : 'Dark Mode')}">${dark ? SUN : MOON}</button>`;
}
// Color themes. Classic is the default (boot.js sets it, or the saved one, before the first paint).
const PALETTES = [
  { v: 'classic', name: 'Classic', ja: '橙', a: '#d9452b', b: '#c9921b', meta: '#bf3a22' },
  { v: 'sakura', name: 'Sakura', ja: '桜', a: '#7d2e46', b: '#e8a0b4', meta: '#7d2e46' },
  { v: 'shu', name: 'Shu', ja: '朱', a: '#c8102e', b: '#e8705f', meta: '#c8102e' },
  { v: 'ai', name: 'Ai', ja: '藍', a: '#1f3a5f', b: '#c9a227', meta: '#1f3a5f' },
  { v: 'matcha', name: 'Matcha', ja: '抹茶', a: '#55721a', b: '#8b5e3c', meta: '#55721a' },
];
const currentPalette = () => document.documentElement.dataset.palette || 'sakura';
function applyPalette(v) {
  const p = PALETTES.find((x) => x.v === v) || PALETTES[0];
  if (p.v === 'sakura') document.documentElement.removeAttribute('data-palette'); else document.documentElement.dataset.palette = p.v;
  try { localStorage.setItem('hiraku-palette', p.v); } catch {}
  $('meta[name="theme-color"]')?.setAttribute('content', p.meta);
  $$('#paletteGrid [data-v]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.v === p.v)));
  syncPaletteDots();
  return p.v;
}
// Header button: shows the current theme's colors and opens a small picker.
function paletteButton() {
  const p = PALETTES.find((x) => x.v === currentPalette()) || PALETTES[0];
  return `<button type="button" class="icon-btn pal-btn" data-palette-open aria-haspopup="true" aria-expanded="false" aria-label="${t('Color Theme')}" data-tip="${t('Color Theme')}"><span class="pal-dot" style="--a:${p.a};--b:${p.b}"></span></button>`;
}
function syncPaletteDots() {
  const p = PALETTES.find((x) => x.v === currentPalette()) || PALETTES[0];
  $$('.pal-dot').forEach((d) => { d.style.setProperty('--a', p.a); d.style.setProperty('--b', p.b); });
}
let palPop = null;
function closePalettePop() { palPop?.remove(); palPop = null; $$('[data-palette-open]').forEach((b) => b.setAttribute('aria-expanded', 'false')); }
function openPalettePop(btn) {
  if (palPop) return closePalettePop();
  palPop = document.createElement('div');
  palPop.className = 'pal-pop'; palPop.setAttribute('role', 'radiogroup'); palPop.setAttribute('aria-label', t('Color Theme'));
  palPop.innerHTML = `<p>${t('Color Theme')}</p><div>${PALETTES.map((p) => `<button type="button" role="radio" class="pal" data-v="${p.v}" aria-checked="${currentPalette() === p.v}">
    <span class="pal-sw" style="--a:${p.a};--b:${p.b}"></span><b>${lang === 'ja' ? p.ja : p.name}</b></button>`).join('')}</div>`;
  document.body.append(palPop);
  const r = btn.getBoundingClientRect(), w = palPop.offsetWidth;
  palPop.style.top = `${r.bottom + 8}px`;
  palPop.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.right - w))}px`;
  btn.setAttribute('aria-expanded', 'true');
  tip.classList.remove('show');
  palPop.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    const v = applyPalette(b.dataset.v); $$('.pal', palPop).forEach((x) => x.setAttribute('aria-checked', String(x.dataset.v === v)));
    setTimeout(closePalettePop, 180);
    if (me) { try { me = await be.updateProfile({ palette: v }); } catch {} }
  });
  $('.pal[aria-checked="true"]', palPop)?.focus();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-palette-open]');
  if (b) { openPalettePop(b); return; }
  if (palPop && !e.target.closest('.pal-pop')) closePalettePop();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && palPop) closePalettePop(); });
addEventListener('resize', () => closePalettePop());
addEventListener('hashchange', () => closePalettePop());
function setTheme(v) {
  if (v === 'auto') { delete document.documentElement.dataset.theme; try { localStorage.removeItem('hiraku-theme'); } catch {} }
  else { document.documentElement.dataset.theme = v; try { localStorage.setItem('hiraku-theme', v); } catch {} }
  syncTheme();
}
function syncTheme() {
  const dark = effectiveTheme() === 'dark';
  $$('[data-theme-toggle]').forEach((b) => { b.innerHTML = dark ? SUN : MOON; b.setAttribute('aria-label', t(dark ? 'Switch to light mode' : 'Switch to dark mode')); b.dataset.tip = t(dark ? 'Light Mode' : 'Dark Mode'); });
  const cur = document.documentElement.dataset.theme || 'auto';
  $$('#themeSeg button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === cur)));
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-theme-toggle]')) return;
  setTheme(effectiveTheme() === 'dark' ? 'light' : 'dark');
  tip.classList.remove('show');
});
darkQuery.addEventListener?.('change', syncTheme);

// ---------------------------------------------------------------- English / 日本語
function langButton(extra = '') {
  const ja = lang === 'ja';
  const label = ja ? 'Switch to English' : '日本語に切り替え';
  return `<button type="button" class="lang-btn ${extra}" data-lang-toggle aria-label="${label}" data-tip="${label}"><span aria-hidden="true">${icon('globe')}</span><b>${ja ? 'EN' : '日本語'}</b></button>`;
}
function applyLang(v) {
  if (v === lang) return;
  setLang(v); tip.classList.remove('show');
  const y = scrollY;
  const form = $('#authForm');
  const kept = form ? [...form.elements].filter((el) => el.name).map((el) => [el.name, el.value]) : [];
  render();
  const f2 = $('#authForm');
  if (f2) kept.forEach(([n, val]) => { if (f2.elements[n]) f2.elements[n].value = val; });
  if (me) window.scrollTo(0, y);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-lang-toggle], #langSeg button');
  if (!b) return;
  applyLang(b.dataset.v || (lang === 'ja' ? 'en' : 'ja'));
});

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
const tipCard = ([title, body], eyebrow = t('Tip')) => `<div class="panel tip-card"><p class="eyebrow">${icon('bulb', 15)}${eyebrow}</p><h3>${esc(t(title))}</h3><p class="muted">${esc(t(body))}</p></div>`;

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
    <div class="panel-head"><p class="eyebrow">${t('This Week')}</p><span class="muted small">${t(total === 1 ? '{n} review' : '{n} reviews', { n: fmtNum(total) })} <span class="wk-key"></span> ${t('goal {n}', { n: goal })}</span></div>
    <div class="wk-plot">
      <div class="wk-area">
        <div class="wk-goal" style="bottom:${pct(goal)}%"></div>
        ${days.map((d, i) => {
          const n = counts[i]; const day = d.toLocaleDateString(locale(), { weekday: 'long' });
          return `<div class="wk-col ${i === 6 ? 'today' : ''}" data-tip="${plural(n, '{day}: {n} review', '{day}: {n} reviews', { day: i === 6 ? t('Today') : day })}">
            ${n ? `<i class="${n >= goal ? 'met' : ''}" style="height:${pct(n)}%"></i><em style="bottom:${pct(n)}%">${n}</em>` : '<b class="wk-zero"></b>'}
          </div>`;
        }).join('')}
      </div>
    </div>
    <div class="wk-labels">${days.map((d, i) => `<span class="${i === 6 ? 'today' : ''}">${i === 6 ? t('Today') : d.toLocaleDateString(locale(), { weekday: 'short' })}</span>`).join('')}</div>
    <div class="wk-facts">
      <div><strong>${active}/7</strong><span>${t('Days Practiced')}</span></div>
      <div><strong>${met}</strong><span>${t('Goal met')}</span></div>
      <div><strong>${fmtNum(Math.round(total / 7))}</strong><span>${t('Daily Average')}</span></div>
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
const levelTitle = (n) => t(LEVEL_TITLES[Math.min(LEVEL_TITLES.length - 1, Math.floor((n - 1) / 4))]);

function mastery(ks) {
  if (!ks || !ks.s) return 'unseen';
  const acc = ks.c / ks.s;
  if (ks.s >= 3 && acc >= 0.8) return 'mastered';
  return acc >= 0.5 ? 'familiar' : 'learning';
}
const TOTAL_KANA = ALL_HIRAGANA.length * 2;
function masteredCount(kanaStats = {}, kanji = false) { return Object.entries(kanaStats).filter(([k, v]) => isKanjiWord(k) === kanji && mastery(v) === 'mastered').length; }
const anyCard = (k) => cardFor(k) || kanjiCard(k);
function weakKana(kanaStats = {}) {
  return Object.entries(kanaStats).filter(([, v]) => v.s >= 3 && v.c / v.s < 0.75)
    .sort((a, b) => a[1].c / a[1].s - b[1].c / b[1].s).slice(0, 8).map(([k]) => k);
}

// Every answer counts as a review, including self-checked (flip) ones; accuracy uses checked answers only.
const reviews = (u) => (u.stats.reviewed || 0) + (u.stats.selfChecked || 0);
const ACHIEVEMENTS = [
  { id: 'first', icon: '初', name: 'First Steps', desc: 'Finish your first session', test: (u) => u.stats.sessions >= 1 },
  { id: 'hundred', icon: '百', name: 'Century', desc: 'Review 100 cards or words', test: (u) => reviews(u) >= 100 },
  { id: 'thousand', icon: '千', name: 'Thousand Cranes', desc: 'Review 1,000 cards or words', test: (u) => reviews(u) >= 1000 },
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
  if (u.avatar && /^(https:\/\/|data:image\/(jpeg|png|webp);base64,)/.test(u.avatar)) return `<img class="avatar ${cls}" src="${esc(u.avatar)}" alt="${esc(u.displayName)}" referrerpolicy="no-referrer">`;
  const hue = [...u.username].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  return `<span class="avatar ${cls}" style="--h:${hue}" aria-label="${esc(u.displayName)}">${esc([...u.displayName][0]?.toUpperCase() || '?')}</span>`;
}

// ---------------------------------------------------------------- app state + router
let me = null;
let pending = null;   // a session queued for the flashcards/challenge route
let cleanup = null;   // teardown for the current view (timers, key handlers)
const defaultConfig = { script: 'hiragana', dakuten: false, handakuten: false, yoon: false, timer: 0, count: 20, mode: 'type' };
let config = { ...defaultConfig, ...store.get('hiraku-config', {}) };
const defaultKanji = { cats: KANJI_CATEGORIES.map((c) => c.id), mode: 'type', timer: 0, count: 20 };
let kconfig = { ...defaultKanji, ...store.get('hiraku-kanji', {}) };
kconfig.cats = kconfig.cats.filter((id) => KANJI_CATEGORIES.some((c) => c.id === id));
if (!kconfig.cats.length) kconfig.cats = defaultKanji.cats;
const defaultWrite = { script: 'hiragana', set: 'basic', mode: 'trace', order: 'order', count: 10 };
let wconfig = { ...defaultWrite, ...store.get('hiraku-write', {}) };

const go = (h) => { if (location.hash === h) render(); else location.hash = h; };
window.addEventListener('hashchange', render);

// A tab left open keeps running the old app after a deploy. Check for a newer version when the tab comes back
// into view (and every 10 minutes), and reload as soon as the person isn't in the middle of a session.
const VERSION = new URL(import.meta.url).searchParams.get('v');
let stale = false;
const inSession = () => /^#\/(flashcards|challenge|write|quiz\/|quiz-edit|quiz-grade)/.test(location.hash);
async function checkVersion() {
  if (!VERSION || stale) return;
  try {
    const html = await (await fetch('/', { cache: 'no-store' })).text();
    const live = html.match(/app\.js\?v=([\w-]+)/)?.[1];
    if (live && live !== VERSION) { stale = true; if (!inSession()) location.reload(); }
  } catch {}
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkVersion(); });
// iPhone Safari and in-app browsers can restore a suspended page without a visibility event.
addEventListener('pageshow', (e) => { if (e.persisted) checkVersion(); });
addEventListener('focus', () => checkVersion());
setInterval(checkVersion, 10 * 60 * 1000);

async function render() {
  if (stale && !inSession()) return location.reload();
  if (cleanup) { cleanup(); cleanup = null; }
  tip.classList.remove('show');
  const [route = '', arg] = location.hash.replace(/^#\/?/, '').split('/');
  if (me?.palette && me.palette !== currentPalette()) applyPalette(me.palette); // follow the account on a new device
  chatShow(!!me && ['', 'home', 'profile'].includes(route));
  if (!me && route !== 'register') return renderAuth('login');
  if (!me) return renderAuth('register');
  if (route === 'login' || route === 'register') return go('#/home');
  window.scrollTo(0, 0);
  if (route === 'flashcards') return runFlashcards(pending?.type === 'cards' ? pending : newDeckSession());
  if (route === 'challenge') return runChallenge(arg || 'hiragana');
  if (route === 'write') return runWriting(pending?.type === 'write' ? pending : newWriteSession());
  if (route === 'profile') return renderProfile();
  if (quizzes.routes[route]) return quizzes.routes[route](arg);
  return renderHome();
}

function topbar(active) {
  const s = streaks(me.activity);
  return `${be.kind === 'demo' ? `<div class="demo-banner">${t('Demo mode · progress is saved in this browser only')}</div>` : ''}<header class="topbar">
    <a class="brand" href="#/home"><img class="brand-mark" src="/logo.svg" alt="" width="40" height="40"><span>Hiraku</span></a>
    <nav class="nav">
      <a href="#/home" class="${active === 'home' ? 'active' : ''}" aria-label="${t('Learn')}"><span class="nav-ico">${icon('book', 20)}</span><span class="nav-txt">${t('Learn')}</span></a>
      <a href="#/quizzes" class="${active === 'quizzes' ? 'active' : ''}" aria-label="${t('Quizzes')}"><span class="nav-ico">${icon('quiz', 20)}</span><span class="nav-txt">${t('Quizzes')}</span></a>
      <a href="#/profile" class="${active === 'profile' ? 'active' : ''}" aria-label="${t('Profile')}"><span class="nav-ico">${icon('user', 20)}</span><span class="nav-txt">${t('Profile')}</span></a>
    </nav>
    <div class="topbar-right">
      ${langButton()}
      ${paletteButton()}${themeButton()}
      <span class="chip streak-chip ${s.practicedToday ? 'lit' : ''}" data-tip="${t(s.practicedToday ? 'You practiced today' : 'Practice today to keep your streak')}">${icon('flame', 16)}${s.current}</span>
      <div class="user-menu">
        <button type="button" class="avatar-link" id="userMenuBtn" aria-haspopup="menu" aria-expanded="false" aria-label="${t('Account menu')}">${avatar(me, 'sm')}</button>
        <div class="menu" id="userMenu" role="menu" hidden>
          <div class="menu-head">${avatar(me, 'sm')}<div><strong>${esc(me.displayName)}</strong><span>@${esc(me.username)}${me.email ? ` · ${esc(me.email)}` : ''}</span></div></div>
          <a role="menuitem" href="#/profile" data-menu-close>${icon('user')}${t('View Profile')}</a>
          <a role="menuitem" href="#/profile" data-menu-settings>${icon('settings')}${t('Settings')}</a>
          <a role="menuitem" href="#/home" data-menu-close>${icon('book')}${t('Practice')}</a>
          <a role="menuitem" href="#/quizzes" data-menu-close>${icon('quiz')}${t('Quizzes')}</a>
          ${me.isAdmin ? `<a role="menuitem" href="#/admin" data-menu-close>${icon('shield')}${t('Admin')}</a>` : ''}
          <button type="button" role="menuitem" data-lang-toggle>${icon('globe')}${lang === 'ja' ? 'English' : '日本語'}</button>
          <hr>
          <button type="button" role="menuitem" class="danger-item" data-logout>${icon('logout')}${t('Log Out')}</button>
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
  me = null; toast(t('Logged out. またね!')); go('#/login');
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

const quizzes = initQuizzes({ app, $, $$, t, esc, icon, toast, modal, go, topbar, avatar, locale,
  be: () => be, me: () => me, reloadMe: async () => { me = (await be.me()) || me; }, setCleanup: (fn) => { const prev = cleanup; cleanup = prev ? () => { prev(); fn(); } : fn; } });

// ---------------------------------------------------------------- auth
function renderAuth(mode) {
  const login = mode === 'login';
  // Floating kana stay near the left and right edges so they never sit behind the text.
  const floaters = shuffle([...'あいうえおかきくけこさしすせそアイウエオカキクケコサシスセソ']).slice(0, 12);
  app.innerHTML = `<div class="auth">
    <aside class="auth-art" aria-hidden="true">
      <div class="seigaiha"></div>
      ${floaters.map((k, i) => `<span class="floater" style="--x:${i % 2 ? 84 + (i * 7) % 10 : 2 + (i * 5) % 9}%;--y:${(i * 47) % 86 + 4}%;--d:${(i % 5) * 1.3}s;--s:${1 + (i % 3) * 0.6}">${k}</span>`).join('')}
      <div class="auth-quote">
        <div class="brand big"><img class="brand-mark" src="/logo.svg" alt="" width="40" height="40"><span>Hiraku</span></div>
        <p class="jp">${t('ひらく — to open')}</p>
        <p class="lead">${t('Open the door to Japanese. Learn hiragana, katakana and N5 kanji, and read your first real words.')}</p>
        <ul class="auth-points">
          <li><span>${icon('cards', 20)}</span>${t('Flashcards for every kana and 80 N5 kanji')}</li>
          <li><span>${icon('bolt', 20)}</span>${t('Reading challenges and a fresh daily set')}</li>
          <li><span>${icon('flame', 20)}</span>${t('Streaks and progress that keep you going')}</li>
        </ul>
      </div>
    </aside>
    <main class="auth-main">
      <div class="auth-tools">${langButton()}${paletteButton()}${themeButton()}</div>
      <form class="auth-card" id="authForm" novalidate>
        <div class="tabs" role="tablist">
          <a href="#/login" role="tab" aria-selected="${login}" class="${login ? 'active' : ''}">${t('Log in')}</a>
          <a href="#/register" role="tab" aria-selected="${!login}" class="${!login ? 'active' : ''}">${t('Create Account')}</a>
        </div>
        <h1>${t(login ? 'ようこそ! Welcome' : 'はじめまして! Nice to Meet You')}</h1>
        <p class="muted">${t(login ? 'Log in to start learning.' : 'Create a free account to track your progress.')}</p>
        <label class="field"><span>${t('Email')}</span><input name="email" type="email" autocomplete="email" required placeholder="${t('Enter your email')}"></label>
        ${login ? '' : `<div class="field-row">
          <label class="field"><span>${t('Username')}</span><input name="username" autocomplete="username" required minlength="3" maxlength="20" pattern="[A-Za-z0-9_]+" placeholder="${t('Enter a username')}"></label>
          <label class="field"><span>${t('Display Name')} <em>${t('(optional)')}</em></span><input name="displayName" maxlength="40" placeholder="${t('Enter your name')}"></label>
        </div>`}
        <label class="field"><span>${t('Password')}</span>
          <div class="pw"><input name="password" type="password" autocomplete="${login ? 'current-password' : 'new-password'}" required ${login ? '' : 'minlength="8"'} placeholder="${t(login ? 'Enter your password' : 'Create a password (8+ characters)')}"><button type="button" class="pw-toggle" aria-label="${t('Show password')}">${icon('eye', 20)}</button></div>
        </label>
        ${login ? '' : `<label class="field"><span>${t('Confirm Password')}</span><input name="confirm" type="password" autocomplete="new-password" required placeholder="${t('Re-enter your password')}"></label>`}
        <p class="form-error" id="authError" role="alert"></p>
        ${be.kind === 'demo' ? `<p class="demo-note">${t('Demo mode: accounts are saved in this browser only. Add your Supabase keys to go live.')}</p>` : ''}
        <button class="btn primary block lg">${t(login ? 'Log in' : 'Start Learning')}</button>
        <p class="muted small center">${login ? `${t('New here?')} <a href="#/register">${t('Create an Account')}</a>` : `${t('Already have an account?')} <a href="#/login">${t('Log in')}</a>`}</p>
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
      if (body.password !== form.confirm.value) return (err.textContent = t('Passwords do not match.'));
    }
    const btn = form.querySelector('.btn.primary'); btn.disabled = true;
    try {
      if (login) me = await be.signIn(body);
      else {
        const r = await be.signUp(body);
        if (r.needsConfirmation) {
          try { me = await be.signIn(body); welcomeIntro(me.displayName, await be.firstLogin().catch(() => true)); return go('#/home'); } catch {}
          form.innerHTML = `<h1>${t('Check Your Email')}</h1><p>${t('We sent a confirmation link to {email}. Click it, then come back and log in.', { email: `<strong>${esc(body.email)}</strong>` })}</p><a class="btn primary block lg" href="#/login">${t('Go to Log In')}</a>`;
          return;
        }
        me = r.user;
      }
      // The account decides: its very first sign-in says ようこそ, every later one おかえり.
      welcomeIntro(me.displayName, await be.firstLogin().catch(() => !login));
      go('#/home');
    } catch (ex) { err.textContent = t(ex.message); btn.disabled = false; }
  };
}

// ---------------------------------------------------------------- welcome after signing in
// Only after a real sign-in or sign-up (never on reloads). About 1.5s, in the current theme's colors:
// the fox appears, a 開 hanko seal stamps down with a few petals, おかえり is brushed in, then it lifts away.
// Tap anywhere to skip. With reduced motion it is a plain toast instead.
function welcomeIntro(name, fresh) {
  const jp = fresh ? 'ようこそ' : 'おかえり';
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { toast(t(fresh ? 'Welcome, {name}!' : 'Welcome back, {name}!', { name }), 'good'); return; }
  $('.welcome')?.remove();
  const el = document.createElement('div');
  el.className = 'welcome'; el.setAttribute('role', 'status');
  const petals = Array.from({ length: 9 }, (_, i) => `<i style="--a:${(i * 40 + Math.random() * 20).toFixed(0)}deg;--d:${(46 + Math.random() * 34).toFixed(0)}px;--s:${(0.9 + Math.random() * 0.6).toFixed(2)}"></i>`).join('');
  el.innerHTML = `<div class="wl-inner">
      <div class="wl-mark"><img src="/logo.svg" alt="" width="92" height="92"><span class="wl-seal" lang="ja" aria-hidden="true">開</span><div class="petals wl-petals" aria-hidden="true">${petals}</div></div>
      <p class="wl-jp" lang="ja">${jp}</p>
      <p class="wl-en"></p>
    </div>`;
  // "Welcome back, <b>Name</b>!" with the name set as text, never HTML
  const line = $('.wl-en', el), [before, after] = (fresh ? t('Welcome, {name}!', { name: '\u0000' }) : t('Welcome back, {name}!', { name: '\u0000' })).split('\u0000');
  const b = document.createElement('b'); b.textContent = name || '';
  line.append(before, b, after || '');
  document.body.append(el);
  let done = false;
  const leave = () => { if (done) return; done = true; el.classList.add('out'); setTimeout(() => el.remove(), 420); };
  const timer = setTimeout(leave, 1350);
  el.addEventListener('pointerdown', () => { clearTimeout(timer); leave(); });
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
  kanji: { name: 'Kanji Words', jp: '漢字', desc: 'Read 10 N5 Kanji words and type how they are read.', cls: 'c-kanji' },
};
function allWords() { return [...HIRAGANA_WORDS.map((w) => [...w, 'hiragana']), ...KATAKANA_WORDS.map((w) => [...w, 'katakana'])]; }

// ---------------------------------------------------------------- leaderboard
const boardCache = {};
let boardPeriod = store.get('hiraku-board', 'week') === 'all' ? 'all' : 'week';
function boardRow(r, top) {
  const who = { avatar: r.avatar, displayName: r.name || r.username, username: r.username || '?' };
  return `<li class="${top ? 'podium' : ''} ${r.me ? 'me' : ''}">
    <span class="b-rank${top && r.rank <= 3 ? ` r${r.rank}` : ''}">${r.rank}</span>${avatar(who, 'sm')}
    <span class="b-name"><strong><span>${esc(who.displayName)}</span>${r.me ? ` <em>${t('You')}</em>` : ''}</strong><small>Lv ${level(r.xp).n} · @${esc(r.username)}</small></span>
    <span class="b-pts">${Number(r.pts).toLocaleString()}<small>XP</small></span></li>`;
}
function boardHtml(d) {
  if (!d) return `<p class="muted small board-note">${t('Loading…')}</p>`;
  if (d.error) return `<p class="muted small board-note">${t(d.limited ? 'Rate Limited. Please try again later.' : 'The leaderboard could not be loaded.')} <button type="button" class="link-btn" id="boardRetry">${t('Try Again')}</button></p>`;
  const week = d.period === 'week';
  if (!d.top.length) return `<p class="muted small board-note">${t(week ? 'No one has earned XP this week yet. Finish a session to take first place!' : 'No one has earned XP yet. Finish a session to take first place!')}</p>`;
  const podium = d.top.slice(0, 3), rest = d.top.slice(3);
  let note = '';
  if (d.hidden) note = t('You are hidden from the leaderboard. You can change this in Profile → Settings.');
  else if (!d.me) note = t(week ? 'Earn XP this week to join the leaderboard.' : 'Earn XP to join the leaderboard.');
  else if (!d.top.some((r) => r.me)) note = t('You are #{rank} of {n} with {pts} XP.', { rank: d.me.rank, n: d.players, pts: Number(d.me.pts).toLocaleString() });
  return `<ol class="board-podium" style="--n:${podium.length}">${podium.map((r) => boardRow(r, true)).join('')}</ol>
    ${rest.length ? `<ol class="board-list">${rest.map((r) => boardRow(r, false)).join('')}</ol>` : ''}
    ${note ? `<p class="board-me">${note}</p>` : ''}`;
}
async function loadBoard(period) {
  try { boardCache[period] = await be.leaderboard(period); } catch (e) { boardCache[period] = { error: true, limited: /Rate Limited/i.test(e.message) }; }
  const el = $('#board'); if (!el || boardPeriod !== period) return;
  el.innerHTML = boardHtml(boardCache[period]);
  const retry = $('#boardRetry', el); if (retry) retry.onclick = () => { el.innerHTML = boardHtml(null); loadBoard(period); };
}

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
  if (!me.stats.sessions) sub = t('Pick a script below and flip your first flashcards. Every card counts toward your streak.');
  else if (goalPct >= 1) sub = t('Daily goal reached. すごい! Anything more today is a bonus.');
  else if (!s.practicedToday && s.current > 0) sub = t('Your {n}-day streak is waiting. A few cards today keeps it alive.', { n: s.current });
  else sub = plural(me.dailyGoal - todayCount, "{n} more review to hit today's goal.", "{n} more reviews to hit today's goal.");
  const R = 44, C = 2 * Math.PI * R;

  app.innerHTML = `${topbar('home')}
  <main class="page home">
    <section class="hero">
      <div class="hero-text">
        <p class="eyebrow"><span lang="ja">${gJp}</span> · ${gRo}</p>
        <h1>${t('{greet}, {name}', { greet: t(gEn), name: esc(me.displayName) })}</h1>
        <p class="lead">${sub}</p>
        <div class="hero-tip"><span class="ht-icon">${icon('bulb', 18)}</span><div><strong>${t('Tip of the Day')} · ${esc(t(tipOfDay()[0]))}</strong><p>${esc(t(tipOfDay()[1]))}</p></div></div>
      </div>
      <div class="hero-stats">
        <div class="goal-ring" data-tip="${t('{n} of {goal} reviews today', { n: todayCount, goal: me.dailyGoal })}">
          <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="${R}" class="track"/><circle cx="50" cy="50" r="${R}" class="fill" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - goalPct)}"/></svg>
          <div><strong>${todayCount}</strong><span>${t('/ {n} today', { n: me.dailyGoal })}</span></div>
        </div>
        <div class="mini-stats">
          <div><span class="big">${icon('flame', 20)}${s.current}</span><span>${t('Day Streak')}</span></div>
          <div><span class="big">Lv ${lv.n}</span><span>${levelTitle(lv.n)}</span><div class="bar"><i style="width:${(lv.into / lv.need) * 100}%"></i></div></div>
        </div>
      </div>
    </section>

    <section class="home-grid">
      <div class="panel practice">
        <div class="ptabs" role="tablist" aria-label="${t('Practice')}">
          <button type="button" role="tab" id="pt-cards" aria-controls="pp-cards" data-tab="cards"><b lang="ja" aria-hidden="true">あ</b>${t('Kana')}</button>
          <button type="button" role="tab" id="pt-kanji" aria-controls="pp-kanji" data-tab="kanji"><b lang="ja" aria-hidden="true">漢</b>${t('Kanji')}</button>
          <button type="button" role="tab" id="pt-write" aria-controls="pp-write" data-tab="write"><b lang="ja" aria-hidden="true">書</b>${t('Writing')}</button>
        </div>
        <div class="ptab setup" role="tabpanel" id="pp-cards" aria-labelledby="pt-cards" data-tab="cards">
        <div class="panel-head"><h2>${t('Flashcards')}</h2><span class="muted" id="deckCount"></span></div>
        <div class="opt"><span class="opt-label">${t('Characters')}</span>
          <div class="seg" data-key="script">
            <button data-v="hiragana"><b lang="ja">あ</b>${t('Hiragana')}</button>
            <button data-v="katakana"><b lang="ja">ア</b>${t('Katakana')}</button>
            <button data-v="both"><b lang="ja">あア</b>${t('Both')}</button>
          </div>
        </div>
        <div class="opt"><span class="opt-label">${t('Include')}</span>
          <div class="toggles">
            <button class="toggle" data-key="dakuten"><b lang="ja">が</b><span>${t('Dakuten')}<small>゛ g z d b</small></span></button>
            <button class="toggle" data-key="handakuten"><b lang="ja">ぱ</b><span>${t('Handakuten')}<small>゜ p</small></span></button>
            <button class="toggle" data-key="yoon"><b lang="ja">きゃ</b><span>${t('Combinations')}<small>kya, sho, chu…</small></span></button>
          </div>
        </div>
        <div class="opt-row">
          <div class="opt"><span class="opt-label">${t('Timer per Card')}</span>
            <div class="seg small" data-key="timer"><button data-v="0">${t('Off')}</button>${[3, 5, 10].map((n) => `<button data-v="${n}">${t('{s}s', { s: n })}</button>`).join('')}</div>
          </div>
          <div class="opt"><span class="opt-label">${t('Cards')}</span>
            <div class="seg small" data-key="count"><button data-v="10">10</button><button data-v="20">20</button><button data-v="50">50</button><button data-v="999">${t('All')}</button></div>
          </div>
        </div>
        <div class="opt"><span class="opt-label">${t('Answer Style')}</span>
          <div class="seg small" data-key="mode"><button data-v="type">${icon('keyboard')}${t('Type the Reading')}</button><button data-v="flip">${icon('cards')}${esc(t('Flip & Self-Check'))}</button></div>
        </div>
        <div class="deck-preview" id="deckPreview" aria-hidden="true"></div>
        <button class="btn primary lg block" id="startCards">${t('Start Flashcards →')}</button>
        </div>
        <div class="ptab kanji-setup" role="tabpanel" id="pp-kanji" aria-labelledby="pt-kanji" data-tab="kanji">
      <div class="panel-head"><div><h2>${t('N5 Kanji Vocabulary')} <span class="kanji-jp" lang="ja">漢字</span></h2><p class="muted small">${t('Real JLPT N5 words. Read the kanji, then type its reading or its meaning.')}</p></div><span class="muted" id="kanjiCount"></span></div>
      <div class="kanji-body">
        <div class="opt"><span class="opt-label">${t('Topics')}</span>
          <div class="kanji-cats">${KANJI_CATEGORIES.map((c) => `<button class="toggle" data-cat="${c.id}"><b lang="ja">${c.icon}</b><span>${t(c.name)}<small><span lang="ja">${c.words.slice(0, 4).map((w) => w[0]).join(' ')}</span> · ${t('{n} words', { n: c.words.length })}</small></span></button>`).join('')}</div>
        </div>
        <div class="kanji-side">
          <div class="opt"><span class="opt-label">${t('Answer with')}</span>
            <div class="seg small" data-kkey="mode"><button data-v="type">${t('Reading')}</button><button data-v="meaning">${t('Meaning')}</button><button data-v="flip">${t('Flip')}</button></div>
            <p class="muted small kanji-mode-help" id="kanjiHelp"></p>
          </div>
          <div class="opt-row">
            <div class="opt"><span class="opt-label">${t('Timer per Card')}</span>
              <div class="seg small" data-kkey="timer"><button data-v="0">${t('Off')}</button>${[5, 10].map((n) => `<button data-v="${n}">${t('{s}s', { s: n })}</button>`).join('')}</div>
            </div>
            <div class="opt"><span class="opt-label">${t('Cards')}</span>
              <div class="seg small" data-kkey="count"><button data-v="10">10</button><button data-v="20">20</button><button data-v="999">${t('All')}</button></div>
            </div>
          </div>
          <button class="btn primary lg block" id="startKanji">${t('Start Kanji Flashcards →')}</button>
        </div>
      </div>
        </div>
        <div class="ptab write-setup" role="tabpanel" id="pp-write" aria-labelledby="pt-write" data-tab="write">
      <div class="panel-head"><div><h2>${t('Writing Practice')}${lang === 'ja' ? '' : ' <span class="kanji-jp" lang="ja">書き方</span>'}</h2><p class="muted small">${t('Draw each character stroke by stroke, in the right order. Study only, no XP.')}</p></div><span class="muted" id="writeCount"></span></div>
      <div class="write-body">
        <div class="write-opts">
          <div class="opt"><span class="opt-label">${t('Characters')}</span>
            <div class="seg" data-wkey="script">
              <button data-v="hiragana"><b lang="ja">あ</b>${t('Hiragana')}</button>
              <button data-v="katakana"><b lang="ja">ア</b>${t('Katakana')}</button>
              <button data-v="kanji"><b lang="ja">漢</b>${t('Kanji')}</button>
            </div>
          </div>
          <div class="opt-row">
            <div class="opt"><span class="opt-label">${t('Mode')}</span><div class="seg small" data-wkey="mode"><button data-v="trace">${t('Trace')}</button><button data-v="memory">${t('From Memory')}</button></div></div>
            <div class="opt"><span class="opt-label">${t('Order')}</span><div class="seg small" data-wkey="order"><button data-v="order">${t('In Order')}</button><button data-v="shuffle">${t('Shuffled')}</button></div></div>
          </div>
          <div class="opt-row">
            <div class="opt" id="wSetOpt"><span class="opt-label">${t('Include')}</span><div class="seg small" data-wkey="set"><button data-v="basic">${t('Basic')}</button><button data-v="all">${t('+ Dakuten')}</button></div></div>
            <div class="opt"><span class="opt-label">${t('Cards')}</span><div class="seg small" data-wkey="count"><button data-v="10">10</button><button data-v="20">20</button><button data-v="999">${t('All')}</button></div></div>
          </div>
          <button class="btn primary lg block" id="startWrite">${t('Start Writing →')}</button>
        </div>
        <div class="write-demo"><svg id="writeDemo" viewBox="0 0 109 109" aria-hidden="true"></svg><p class="muted small" id="writeDemoCap"></p></div>
      </div>
        </div>
      </div>

      <div class="side-col">
        <div class="panel wotd">
          <p class="eyebrow">${t('Word of the Day')}</p>
          <div class="wotd-word" lang="ja">${wotd[0]}</div>
          <details><summary>${t('Reveal Reading')}</summary><p><strong>${kanaToRomaji(wotd[0])}</strong> · ${esc(wotd[1])}</p></details>
        </div>
        <div class="panel weak">
          <p class="eyebrow">${t('Trouble Spots')}</p>
          ${weak.length ? `<div class="weak-kana">${weak.map((k) => `<span lang="ja" data-tip="${t('{n}% correct', { n: (me.kanaStats[k].c / me.kanaStats[k].s * 100).toFixed(0) })}">${k}</span>`).join('')}</div>
            <button class="btn ghost block" id="drillWeak">${t('Drill These {n}', { n: weak.length })}</button>`
          : `<p class="muted small">${t('Kana you keep missing will show up here so you can drill them. Nothing yet — nice!')}</p>`}
        </div>
        ${weekBars(me.activity, me.dailyGoal)}
      </div>
    </section>

    <section class="challenges-sec">
      <div class="section-head"><h2>${t('Reading Challenges')}</h2><p class="muted">${t('Read the word, type it in romaji or kana. Challenges earn XP.')}</p></div>
      <div class="challenges">
        ${Object.entries(CHALLENGES).map(([id, c]) => {
          const best = me.best[id];
          const badge = id === 'daily' ? (dailyDone ? `<span class="badge done">${t('✓ Done Today')}</span>` : `<span class="badge new">${t('New')}</span>`)
            : best ? `<span class="badge">${t(id === 'sprint' ? 'Best {n} words' : 'Best {n} pts', { n: best })}</span>` : '';
          return `<a class="challenge ${c.cls}" href="#/challenge/${id}">
            <span class="ch-top"><span class="ch-jp" lang="ja" aria-hidden="true">${c.jp}</span>${badge}</span>
            <h3>${t(c.name)}</h3><p>${t(c.desc)}</p><span class="ch-go">${t('Play')}${icon('arrow', 16)}</span>
          </a>`;
        }).join('')}
      </div>
    </section>

    <section class="panel board">
      <div class="panel-head">
        <div><h2>${t('Leaderboard')}${lang === 'ja' ? '' : ' <span class="kanji-jp" lang="ja">ランキング</span>'}</h2><p class="muted small">${t('Ranked by XP from Reading Challenges. Updates after every challenge.')}</p></div>
        <div class="seg small" id="boardSeg"><button data-v="week">${t('This Week')}</button><button data-v="all">${t('All Time')}</button></div>
      </div>
      <div id="board">${boardHtml(boardCache[boardPeriod])}</div>
    </section>
  </main>`;

  // Practice tabs: one setup at a time, remembered between visits.
  const tabs = $$('.ptabs [role=tab]');
  const showTab = (id, focus) => {
    if (!tabs.some((b) => b.dataset.tab === id)) id = 'cards';
    tabs.forEach((b) => { const on = b.dataset.tab === id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); });
    $$('.practice .ptab').forEach((p) => { p.hidden = p.dataset.tab !== id; });
    store.set('hiraku-practice-tab', id);
  };
  tabs.forEach((b, n) => {
    b.onclick = () => showTab(b.dataset.tab);
    b.onkeydown = (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return;
      e.preventDefault(); showTab(tabs[(n + d + tabs.length) % tabs.length].dataset.tab, true);
    };
  });
  showTab(store.get('hiraku-practice-tab', 'cards'));

  const sync = () => {
    $$('.seg[data-key]').forEach((seg) => $$('button', seg).forEach((b) => b.setAttribute('aria-pressed', String(String(config[seg.dataset.key]) === b.dataset.v))));
    $$('.setup .toggle').forEach((b) => b.setAttribute('aria-pressed', String(!!config[b.dataset.key])));
    const deck = buildDeck(config);
    $('#deckCount').textContent = t('{n} characters in deck', { n: deck.length });
    $('#deckPreview').innerHTML = shuffle(deck, seeded(JSON.stringify(config))).slice(0, 14).map((k) => `<span lang="ja">${k.kana}</span>`).join('');
    store.set('hiraku-config', config);
  };
  $$('.seg[data-key] button').forEach((b) => b.onclick = () => {
    const key = b.parentElement.dataset.key; const v = b.dataset.v;
    config[key] = /^\d+$/.test(v) ? Number(v) : v; sync();
  });
  $$('.setup .toggle').forEach((b) => b.onclick = () => { config[b.dataset.key] = !config[b.dataset.key]; sync(); });
  sync();

  const boardSync = () => $$('#boardSeg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === boardPeriod)));
  $$('#boardSeg button').forEach((b) => b.onclick = () => {
    boardPeriod = b.dataset.v; store.set('hiraku-board', boardPeriod); boardSync();
    $('#board').innerHTML = boardHtml(boardCache[boardPeriod]); loadBoard(boardPeriod);
  });
  boardSync(); loadBoard(boardPeriod);

  const HELP = { type: 'Type how the word is read, in romaji or kana. 四 accepts yon, shi, よん or し.', meaning: 'Type the English meaning. Any listed meaning counts.', flip: 'Flip the card and mark whether you knew it.' };
  const ksync = () => {
    $$('.seg[data-kkey]').forEach((seg) => $$('button', seg).forEach((b) => b.setAttribute('aria-pressed', String(String(kconfig[seg.dataset.kkey]) === b.dataset.v))));
    $$('.kanji-cats .toggle').forEach((b) => b.setAttribute('aria-pressed', String(kconfig.cats.includes(b.dataset.cat))));
    $('#kanjiCount').textContent = t('{n} words selected', { n: buildKanjiDeck(kconfig.cats).length });
    $('#kanjiHelp').textContent = t(HELP[kconfig.mode]);
    store.set('hiraku-kanji', kconfig);
  };
  $$('.seg[data-kkey] button').forEach((b) => b.onclick = () => {
    const key = b.parentElement.dataset.kkey; const v = b.dataset.v;
    kconfig[key] = /^\d+$/.test(v) ? Number(v) : v; ksync();
  });
  $$('.kanji-cats .toggle').forEach((b) => b.onclick = () => {
    const id = b.dataset.cat; const on = kconfig.cats.includes(id);
    if (on && kconfig.cats.length === 1) return toast(t('Pick at least one topic.'));
    kconfig.cats = on ? kconfig.cats.filter((x) => x !== id) : KANJI_CATEGORIES.map((c) => c.id).filter((x) => x === id || kconfig.cats.includes(x));
    ksync();
  });
  ksync();
  $('#startKanji').onclick = () => { pending = newKanjiSession(); go('#/flashcards'); };

  let demoStop = () => {};
  const wsync = () => {
    $$('.seg[data-wkey]').forEach((seg) => $$('button', seg).forEach((b) => b.setAttribute('aria-pressed', String(String(wconfig[seg.dataset.wkey]) === b.dataset.v))));
    $('#wSetOpt').hidden = wconfig.script === 'kanji'; $('#wSetOpt').parentElement.classList.toggle('one', wconfig.script === 'kanji');
    const chars = writeChars(wconfig);
    $('#writeCount').textContent = t('{n} characters', { n: chars.length });
    store.set('hiraku-write', wconfig);
    demoStop(); demoStop = writeDemo($('#writeDemo'), $('#writeDemoCap'), chars);
  };
  $$('.seg[data-wkey] button').forEach((b) => b.onclick = () => {
    const key = b.parentElement.dataset.wkey; const v = b.dataset.v;
    wconfig[key] = /^\d+$/.test(v) ? Number(v) : v; wsync();
  });
  wsync();
  cleanup = () => demoStop();
  $('#startWrite').onclick = () => { pending = newWriteSession(); go('#/write'); };
  $('#startCards').onclick = () => { pending = newDeckSession(); go('#/flashcards'); };
  const dw = $('#drillWeak');
  if (dw) dw.onclick = () => {
    pending = { type: 'cards', source: 'weak', options: {}, timer: 0, mode: 'type', label: t('Trouble Spots Drill') };
    go('#/flashcards');
  };
}

function newKanjiSession() {
  const deck = buildKanjiDeck(kconfig.cats);
  const all = kconfig.cats.length === KANJI_CATEGORIES.length;
  const names = KANJI_CATEGORIES.filter((c) => kconfig.cats.includes(c.id)).map((c) => t(c.name));
  return { type: 'cards', kind: 'kanji', source: 'kanji', options: { cats: kconfig.cats, count: String(kconfig.count) }, size: Math.min(deck.length, kconfig.count),
    timer: kconfig.timer, mode: kconfig.mode, label: t('N5 Kanji') + (all ? '' : ` · ${names.join(t(', '))}`) };
}
function newDeckSession() {
  const deck = buildDeck(config);
  const names = { hiragana: t('Hiragana'), katakana: t('Katakana'), both: t('Hiragana + Katakana') };
  const extras = [config.dakuten && 'Dakuten', config.handakuten && 'Handakuten', config.yoon && 'Combinations'].filter(Boolean).map((x) => t(x));
  return { type: 'cards', source: 'kana', options: { script: config.script, dakuten: !!config.dakuten, handakuten: !!config.handakuten, yoon: !!config.yoon, count: String(config.count) },
    size: Math.min(deck.length, config.count), timer: config.timer, mode: config.mode, label: names[config.script] + (extras.length ? ` + ${extras.join(t(', '))}` : '') };
}

// ---------------------------------------------------------------- live chat
// History is read once; after that new messages arrive over the Realtime WebSocket. Nothing polls.
const CHAT_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12Z"/></svg>';
const SEND_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12 20 4l-4 16-4-7-8-1Z"/></svg>';
let chat = null; // { el, fab, stop, open, unread, loaded, ids }
function chatShow(visible) {
  if (!visible) { if (chat) { chat.fab.hidden = true; chat.el.hidden = true; document.body.classList.remove('has-chat'); } if (!me && chat) { chat.stop(); chat.fab.remove(); chat.el.remove(); chat = null; } return; }
  if (!chat) chatMount();
  chat.fab.hidden = chat.open; chat.el.hidden = !chat.open; document.body.classList.add('has-chat');
}
const REPLY_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v5"/></svg>';
const SMILE_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/></svg>';
const CHAT_REACTIONS = ['\u{1F44D}', '\u2764\uFE0F', '\u{1F602}', '\u{1F62E}', '\u{1F622}', '\u{1F389}']; // stored values, drawn as line icons
const REACT_META = {
  '\u{1F44D}': ['Like', '<path d="M7 10.5V20H4.5a1 1 0 0 1-1-1v-7.5a1 1 0 0 1 1-1zM7 10.5l3.6-6.6a1.8 1.8 0 0 1 3.3 1.3L13 9.5h5.4a2 2 0 0 1 2 2.4l-1.4 6.5a2 2 0 0 1-2 1.6H7"/>'],
  '\u2764\uFE0F': ['Love', '<path d="M12 20s-7.5-4.6-7.5-10.1A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/>'],
  '\u{1F602}': ['Haha', '<circle cx="12" cy="12" r="9"/><path d="M8 13.5c.9 2 2.3 3 4 3s3.1-1 4-3zM8.2 9.8l1.6-.9M15.8 9.8l-1.6-.9"/>'],
  '\u{1F62E}': ['Wow', '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="15.2" r="2.2"/><path d="M9 9.5h.01M15 9.5h.01"/>'],
  '\u{1F622}': ['Sad', '<circle cx="12" cy="12" r="9"/><path d="M8.5 16.2c.9-1.3 2-1.9 3.5-1.9s2.6.6 3.5 1.9M9 10h.01M15 10h.01"/>'],
  '\u{1F389}': ['Celebrate', '<path d="M4 20l3.2-10.4 7.2 7.2z"/><path d="M13 4.5v2M18.5 9.5h2M16.5 5.5l-1.5 1.5M19 3.5l.01.01M20.5 14.5l.01.01"/>'],
};
const reactIcon = (e) => `<svg class="ico" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${(REACT_META[e] || REACT_META['\u{1F44D}'])[1]}</svg>`;
const reactName = (e) => t((REACT_META[e] || ['Like'])[0]);
function chatMount() {
  const fab = document.createElement('button');
  fab.className = 'chat-fab'; fab.type = 'button'; fab.innerHTML = `${CHAT_ICON}<span class="chat-badge" hidden></span>`;
  const el = document.createElement('section');
  el.className = 'chat'; el.hidden = true; el.setAttribute('aria-label', t('Live Chat'));
  el.innerHTML = `<header class="chat-head"><div><h2>${t('Live Chat')}</h2><span class="chat-online"><i></i><b id="chatOnline">1</b> ${t('online')}</span></div>
      <button class="icon-btn" type="button" id="chatClose" aria-label="${t('Close Chat')}">${CLOSE_ICON}</button></header>
    <ol class="chat-list" id="chatList" aria-live="polite"><li class="chat-note">${t('Loading…')}</li></ol>
    <div class="chat-replying" id="chatReplying" hidden><span>${REPLY_ICON}</span><div><b></b><small></small></div>
      <button class="icon-btn" type="button" id="chatReplyCancel" aria-label="${t('Cancel Reply')}">${CLOSE_ICON}</button></div>
    <form class="chat-form" id="chatForm" autocomplete="off">
      <textarea id="chatInput" rows="1" maxlength="300" placeholder="${t('Write a message')}" aria-label="${t('Write a message')}"></textarea>
      <button class="btn primary" id="chatSend" aria-label="${t('Send')}">${SEND_ICON}</button>
    </form>`;
  document.body.append(el, fab);
  chat = { el, fab, open: false, unread: 0, loaded: false, ids: new Set(), msgs: new Map(), replyTo: null, stop: () => {} };
  fab.setAttribute('aria-label', t('Open Live Chat'));
  const list = $('#chatList', el), input = $('#chatInput', el), form = $('#chatForm', el), replying = $('#chatReplying', el);
  const nearBottom = () => list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  const time = (at) => new Date(at).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });
  const li$ = (id) => list.querySelector(`li[data-id="${Number(id)}"]`);
  const bump = () => { chat.unread++; const b = $('.chat-badge', fab); b.hidden = false; b.textContent = chat.unread > 9 ? '9+' : chat.unread; };

  // Reactions: one chip per emoji with its count; yours are highlighted. Tap a chip to add or take back yours.
  const drawReacts = (id) => {
    const m = chat.msgs.get(id), li = li$(id); if (!m || !li) return;
    const box = $('.chat-reacts', li); const counts = new Map();
    m.reactions.forEach((r) => { const c = counts.get(r.emoji) || { n: 0, mine: false, names: [] }; c.n++; if (r.uid === me.id) c.mine = true; else c.names.push(r.name || t('Someone')); counts.set(r.emoji, c); });
    // Who reacted: "You", "You and Kenji", "You, Kenji and 3 others"
    const who = (c) => { const n = c.mine ? [t('You'), ...c.names] : c.names;
      if (n.length <= 1) return n[0] || ''; if (n.length <= 3) return t('{a} and {b}', { a: n.slice(0, -1).join(', '), b: n[n.length - 1] });
      return t('{a} and {n} others', { a: n.slice(0, 2).join(', '), n: n.length - 2 }); };
    const shown = CHAT_REACTIONS.filter((e) => counts.has(e));
    box.innerHTML = shown.map((e) => { const c = counts.get(e), w = esc(who(c));
      return `<button type="button" class="chat-react${c.mine ? ' on' : ''}" data-emoji="${e}" data-who="${w}" aria-pressed="${c.mine}" aria-label="${reactName(e)} ${w}">${reactIcon(e)}<b>${c.n}</b></button>`; }).join('');
    box.hidden = !counts.size;
    $('.chat-who', li).innerHTML = shown.map((e) => `<span>${reactIcon(e)} ${esc(who(counts.get(e)))}</span>`).join('');
  };
  const setReact = ({ mid, uid, emoji, name, on }) => {
    const m = chat.msgs.get(mid); if (!m) return;
    const has = m.reactions.some((r) => r.uid === uid && r.emoji === emoji);
    if (on && !has) m.reactions.push({ uid, emoji, name });
    if (!on && has) m.reactions = m.reactions.filter((r) => !(r.uid === uid && r.emoji === emoji));
    const stick = nearBottom(); drawReacts(mid); if (stick) list.scrollTop = list.scrollHeight;
  };
  const toggleReact = async (mid, emoji) => {
    const m = chat.msgs.get(mid); if (!m) return;
    const on = !m.reactions.some((r) => r.uid === me.id && r.emoji === emoji);
    setReact({ mid, uid: me.id, emoji, name: me.displayName, on }); // show it right away; the live update confirms it
    try { await be.react(mid, emoji); }
    catch (ex) { setReact({ mid, uid: me.id, emoji, on: !on }); toast(t(/Rate Limited/i.test(ex.message) ? 'Rate Limited. Please try again later.' : ex.message), 'bad'); }
  };

  // Tap (or click) a message to open its actions: the six reactions and Reply. Tap again or elsewhere to close.
  const closeActions = () => { $$('.chat-msg.acting', list).forEach((x) => x.classList.remove('acting')); };
  const openActions = (li) => { const was = li.classList.contains('acting'); closeActions(); if (!was) { li.classList.add('acting'); if (li === list.lastElementChild) list.scrollTop = list.scrollHeight; } };
  const startReply = (id) => {
    const m = chat.msgs.get(id); if (!m) return;
    chat.replyTo = id; replying.hidden = false;
    $('b', replying).textContent = t('Replying to {name}', { name: m.uid === me.id ? t('Yourself') : m.name });
    $('small', replying).textContent = m.body;
    closeActions(); input.focus();
  };
  const stopReply = () => { chat.replyTo = null; replying.hidden = true; };
  $('#chatReplyCancel', el).onclick = () => { stopReply(); input.focus(); };

  const row = (m) => {
    const mine = m.uid === me.id;
    const li = document.createElement('li'); li.className = 'chat-msg' + (mine ? ' mine' : ''); li.dataset.id = m.id;
    li.innerHTML = `${mine ? '' : avatar({ avatar: m.avatar, displayName: m.name || m.username, username: m.username || '?' }, 'xs')}
      <div class="chat-col">
        <div class="chat-bubble" tabindex="0" role="button" aria-label="${t('Message Actions')}">
          <div class="chat-meta"><b>${mine ? t('You') : esc(m.name)}</b><time>${esc(time(m.at))}</time></div>${m.reply ? '<button type="button" class="chat-quote"><b></b><span></span></button>' : ''}<p></p></div>
        <div class="chat-reacts" hidden></div>
        <div class="chat-who"></div>
        <div class="chat-actions">${CHAT_REACTIONS.map((e) => `<button type="button" class="chat-pick" data-emoji="${e}" aria-label="${reactName(e)}" data-tip="${reactName(e)}">${reactIcon(e)}</button>`).join('')}
          <button type="button" class="chat-reply-btn">${REPLY_ICON}<span>${t('Reply')}</span></button></div>
      </div>
      <button type="button" class="chat-more" aria-label="${t('React or Reply')}" tabindex="-1">${SMILE_ICON}</button>`;
    $('p', li).textContent = m.body; // plain text only, never HTML
    if (m.reply) { $('.chat-quote b', li).textContent = m.reply.name || ''; $('.chat-quote span', li).textContent = m.reply.body || ''; }
    return li;
  };
  list.addEventListener('click', (e) => {
    const li = e.target.closest('.chat-msg'); if (!li) return;
    const id = Number(li.dataset.id), btn = e.target.closest('button');
    if (btn?.matches('.chat-react, .chat-pick')) { toggleReact(id, btn.dataset.emoji); closeActions(); return; }
    if (btn?.matches('.chat-reply-btn')) { startReply(id); return; }
    if (btn?.matches('.chat-quote')) {
      const target = li$(chat.msgs.get(id)?.reply?.id);
      if (target) { target.scrollIntoView({ block: 'center', behavior: 'smooth' }); target.classList.remove('flash'); void target.offsetWidth; target.classList.add('flash'); }
      else toast(t('That message is no longer available.'));
      return;
    }
    if (btn?.matches('.chat-more') || e.target.closest('.chat-bubble')) openActions(li);
  });
  list.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.chat-bubble')) { e.preventDefault(); openActions(e.target.closest('.chat-msg')); } });
  el.addEventListener('pointerdown', (e) => { if (!e.target.closest('.chat-msg.acting')) closeActions(); });

  const add = (m, live) => {
    if (chat.ids.has(m.id)) return; chat.ids.add(m.id);
    m = { ...m, reactions: [...(m.reactions || [])] }; chat.msgs.set(m.id, m);
    const stick = !live || nearBottom() || m.uid === me.id;
    $('.chat-note', list)?.remove(); list.append(row(m)); drawReacts(m.id);
    while (list.children.length > 200) { chat.msgs.delete(Number(list.firstElementChild.dataset.id)); list.firstElementChild.remove(); }
    if (stick) list.scrollTop = list.scrollHeight;
    if (live && !chat.open && m.uid !== me.id) bump();
  };
  const load = async () => {
    if (chat.loaded) return; chat.loaded = true;
    try {
      const rows = await be.chatHistory();
      list.innerHTML = rows.length ? '' : `<li class="chat-note">${t('No messages yet. Say hello!')}</li>`;
      rows.forEach((m) => add(m, false));
    } catch (e) { chat.loaded = false; list.innerHTML = `<li class="chat-note">${t(/Rate Limited/i.test(e.message) ? 'Rate Limited. Please try again later.' : 'Could not load the chat.')}</li>`; }
  };
  chat.stop = be.subscribeChat(me.id,
    (m) => { if (chat.loaded) add(m, true); else if (m.uid !== me.id && !chat.open) bump(); },
    (n) => { $('#chatOnline', el).textContent = n; },
    (r) => { if (chat.loaded) setReact(r); });
  const setOpen = (v) => {
    chat.open = v; el.hidden = !v; fab.hidden = v; document.body.classList.toggle('chat-open', v);
    if (v) { chat.unread = 0; $('.chat-badge', fab).hidden = true; load().then(() => { list.scrollTop = list.scrollHeight; }); if (matchMedia('(pointer: fine)').matches) input.focus(); }
    else closeActions();
  };
  fab.onclick = () => setOpen(true);
  $('#chatClose', el).onclick = () => setOpen(false);
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if ($('.chat-msg.acting', list)) closeActions(); else if (chat.replyTo) stopReply(); else setOpen(false);
  });
  const grow = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 120) + 'px'; };
  input.addEventListener('input', grow);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const body = input.value.trim(); if (!body) return;
    const btn = $('#chatSend', el); btn.disabled = true;
    try { await be.sendChat(body, chat.replyTo); input.value = ''; grow(); stopReply(); }
    catch (ex) { toast(t(/Rate Limited/i.test(ex.message) ? 'Rate Limited. Please try again later.' : ex.message), 'bad'); }
    finally { btn.disabled = false; input.focus(); }
  };
}

// ---------------------------------------------------------------- writing practice
// Stroke data: KanjiVG (https://kanjivg.tagaini.net) by Ulrich Apel, CC BY-SA 3.0, built into
// public/strokes.json by `npm run strokes`. Paths use a 109 × 109 box.
let STROKES = null;
async function loadStrokes() {
  if (!STROKES) STROKES = await (await fetch('/strokes.json' + (VERSION ? `?v=${VERSION}` : ''))).json();
  return STROKES;
}
const KANJI_CHARS = [...new Set(ALL_KANJI.flatMap((c) => [...c.kanji].filter((ch) => /\p{Script=Han}/u.test(ch))))];
function writeChars(c) {
  if (c.script === 'kanji') return KANJI_CHARS;
  const kana = ALL_HIRAGANA.filter((k) => !k.yoon && (c.set === 'all' || k.group === 'basic')).map((k) => k.kana);
  return c.script === 'katakana' ? kana.map(toKata) : kana;
}
function newWriteSession() {
  let chars = writeChars(wconfig);
  if (wconfig.order === 'shuffle') chars = shuffle(chars);
  chars = chars.slice(0, wconfig.count);
  const names = { hiragana: 'Hiragana', katakana: 'Katakana', kanji: 'N5 Kanji' };
  return { type: 'write', chars, mode: wconfig.mode, label: `${t('Writing')} · ${t(names[wconfig.script])}` };
}
// What a character says: its reading, and for kanji the words it appears in.
function charInfo(ch) {
  if (/\p{Script=Han}/u.test(ch)) {
    const words = ALL_KANJI.filter((c) => c.kanji.includes(ch));
    const own = words.find((c) => c.kanji === ch);
    return { reading: own ? own.reading : '', romaji: own ? own.romaji : '', meaning: own ? own.meaning : words[0]?.meaning || '', words: words.slice(0, 4) };
  }
  const h = ch.replace(/[ァ-ヶ]/g, (x) => String.fromCharCode(x.charCodeAt(0) - 0x60));
  return { reading: '', romaji: romajiOf[h] || '', meaning: '', words: [] };
}
// One short label per character for result tiles: romaji for kana, the first meaning for kanji.
function shortLabel(ch) {
  const ci = charInfo(ch);
  return /\p{Script=Han}/u.test(ch) ? (ci.meaning || ci.romaji).split(/[,;(]/)[0].trim() : ci.romaji;
}
const SVGNS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const GRID_SVG = '<rect class="w-frame" x="1" y="1" width="107" height="107" rx="6"/><path class="w-guide" d="M54.5 4 V105 M4 54.5 H105"/>';
// Animates a path being drawn. Returns a promise that resolves when it finishes.
function drawPath(path, ms) {
  const len = path.getTotalLength();
  path.style.strokeDasharray = `${len} ${len}`; path.style.strokeDashoffset = len;
  return new Promise((res) => {
    const a = path.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: ms, easing: 'ease-in-out', fill: 'forwards' });
    a.onfinish = () => { path.style.strokeDashoffset = 0; res(); }; a.oncancel = () => res();
  });
}
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// Home preview: draws characters from the chosen set in stroke order, one after another.
function writeDemo(svg, cap, chars) {
  let alive = true, timer;
  const sample = chars.filter((_, i) => i % Math.max(1, Math.floor(chars.length / 8)) === 0).slice(0, 8);
  let i = 0;
  const loop = async () => {
    if (!alive || !svg.isConnected) return;
    const data = await loadStrokes().catch(() => null);
    if (!alive || !data) return;
    const ch = sample[i % sample.length]; i++;
    const st = data[ch]; if (!st) return;
    const info = charInfo(ch);
    cap.innerHTML = `<b lang="ja">${ch}</b> · ${esc(info.romaji || info.meaning)} · ${t(st.s.length === 1 ? '{n} stroke' : '{n} strokes', { n: st.s.length })}`;
    svg.innerHTML = GRID_SVG;
    const paths = st.s.map((d) => svg.appendChild(svgEl('path', { d, class: 'w-ink' })));
    if (calm()) { timer = setTimeout(loop, 3000); return; }
    paths.forEach((p) => { p.style.strokeDasharray = '400 400'; p.style.strokeDashoffset = 400; });
    for (const p of paths) { if (!alive) return; await drawPath(p, 380 + p.getTotalLength() * 6); }
    timer = setTimeout(loop, 1400);
  };
  loop();
  return () => { alive = false; clearTimeout(timer); };
}

async function runWriting(sess) {
  pending = null;
  app.innerHTML = '<div class="boot"><img class="brand-mark" src="/logo.svg" alt="" width="40" height="40"></div>';
  let data;
  try { data = await loadStrokes(); } catch { toast(t('Could not load the stroke data. Check your connection.'), 'bad'); return go('#/home'); }
  if (!location.hash.startsWith('#/write')) return;
  const chars = sess.chars.filter((c) => data[c]);
  if (!chars.length) return go('#/home');
  const memory = sess.mode === 'memory';
  app.innerHTML = `<div class="session-layout write-layout">
  <aside class="sess-side">
    <div class="panel w-info" id="wInfo"></div>
  </aside>
  <div class="session">
    <div class="session-top">
      <button class="icon-btn" id="quit" aria-label="${t('Quit Session')}" data-tip="${t('Quit (Esc)')}">${CLOSE_ICON}</button>
      <div class="progress"><i id="prog"></i></div>
      <span class="counter" id="counter">1 / ${chars.length}</span>
      ${paletteButton()}${themeButton()}
    </div>
    <p class="session-label">${esc(sess.label)} · ${t(memory ? 'From Memory' : 'Trace')}</p>
    <div class="stage write-stage" id="stage">
      <p class="w-line" id="wLine"></p>
      <div class="w-pad-wrap"><svg class="w-pad" id="pad" viewBox="0 0 109 109" role="img" aria-label="${t('Drawing area')}"></svg><span class="w-done" id="wDone" hidden></span></div>
      <p class="w-msg" id="wMsg" aria-live="polite"></p>
      <div class="w-actions">
        <button class="btn ghost" id="wHint">${t('Hint')}</button>
        <button class="btn ghost" id="wShow">${t('Show Strokes')}</button>
        <button class="btn ghost" id="wRestart">${t('Restart')}</button>
        <button class="btn primary" id="wNext">${t('Skip →')}</button>
      </div>
    </div>
  </div>
  <aside class="sess-side">
    <div class="panel w-set"><p class="eyebrow">${t('Practice Set')}</p><div class="w-chips" id="wChips">${chars.map((c, n) => `<span lang="ja" data-n="${n}">${c}</span>`).join('')}</div></div>
  </aside>
  </div>`;
  const pad = $('#pad');
  const t0 = Date.now();
  const results = [];
  let i = 0, st, exp, done, misses, strokeMiss, drawing = null, busy = false, finished = false, autoNext;

  const toBox = (e) => { const pt = pad.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const q = pt.matrixTransform(pad.getScreenCTM().inverse()); return [q.x, q.y]; };
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const polyLen = (pts) => pts.reduce((s2, p, k) => (k ? s2 + dist(pts[k - 1], p) : 0), 0);
  function resample(pts, n = 24) {
    if (pts.length < 2) return Array(n).fill(pts[0]);
    const L = polyLen(pts); const out = [pts[0]]; let acc = 0, k = 1, step = L / (n - 1), prev = pts[0];
    while (out.length < n - 1 && k < pts.length) {
      const d = dist(prev, pts[k]);
      if (acc + d >= step && d > 0) { const r = (step - acc) / d; prev = [prev[0] + r * (pts[k][0] - prev[0]), prev[1] + r * (pts[k][1] - prev[1])]; out.push(prev); acc = 0; }
      else { acc += d; prev = pts[k]; k++; }
    }
    while (out.length < n) out.push(pts[pts.length - 1]);
    return out;
  }
  // Is the drawn stroke the expected one: same place, same direction, similar shape?
  function matches(user, e) {
    const u = resample(user); const ulen = polyLen(user);
    const short = e.len < 22; const tol = short ? 17 : 14;
    if (short) return dist(u[0], e.pts[0]) < tol * 1.6 && dist(u[23], e.pts[23]) < tol * 1.8 && ulen < Math.max(40, e.len * 3);
    const avg = u.reduce((a, p, k) => a + dist(p, e.pts[k]), 0) / u.length;
    return avg < tol && dist(u[0], e.pts[0]) < tol * 1.7 && dist(u[23], e.pts[23]) < tol * 1.7 && ulen > e.len * 0.45 && ulen < e.len * 2;
  }

  function info() {
    const ch = chars[i]; const ci = charInfo(ch);
    const kanji = /\p{Script=Han}/u.test(ch);
    $('#wLine').innerHTML = `<b>${esc(kanji ? (ci.reading ? `${ci.reading} · ${ci.meaning}` : ci.meaning) : ci.romaji)}</b><span>${t(st.s.length === 1 ? '{n} stroke' : '{n} strokes', { n: st.s.length })}</span>`;
    $('#wInfo').innerHTML = `<p class="eyebrow">${t('Character')}</p>
      <div class="w-big" lang="ja">${ch}</div>
      <dl class="w-facts">
        ${kanji ? `${ci.reading ? `<div><dt>${t('Reading')}</dt><dd lang="ja">${esc(ci.reading)}</dd></div>` : ''}<div><dt>${t('Meaning')}</dt><dd>${esc(ci.meaning)}</dd></div>`
          : `<div><dt>${t('Romaji')}</dt><dd>${esc(ci.romaji)}</dd></div>`}
        <div><dt>${t('Strokes')}</dt><dd>${st.s.length}</dd></div>
      </dl>
      ${ci.words.length ? `<p class="eyebrow w-sub">${t('Used In')}</p><ul class="w-words">${ci.words.map((w) => `<li><span lang="ja">${w.kanji}</span><small>${esc(w.reading)} · ${esc(w.meaning)}</small></li>`).join('')}</ul>` : ''}`;
    $$('#wChips span').forEach((el) => { const n = +el.dataset.n; el.className = n === i ? 'cur' : n < i ? (results[n]?.ok ? 'ok' : 'no') : ''; });
  }

  function show() {
    clearTimeout(autoNext);
    st = data[chars[i]]; done = 0; misses = 0; strokeMiss = 0; busy = false;
    pad.innerHTML = GRID_SVG;
    const ghost = pad.appendChild(svgEl('g', { class: 'w-ghost' }));
    exp = st.s.map((d) => {
      const el = ghost.appendChild(svgEl('path', { d }));
      const len = el.getTotalLength();
      return { d, el, len, pts: Array.from({ length: 24 }, (_, k) => { const q = el.getPointAtLength((len * k) / 23); return [q.x, q.y]; }) };
    });
    ghost.style.display = memory ? 'none' : '';
    if (!memory) { const nums = pad.appendChild(svgEl('g', { class: 'w-nums' })); st.n.forEach(([x, y], k) => { const tx = nums.appendChild(svgEl('text', { x, y })); tx.textContent = k + 1; }); }
    pad.appendChild(svgEl('g', { id: 'inkLayer' }));
    pad.appendChild(svgEl('circle', { id: 'startDot', r: 3.2, class: 'w-start' }));
    $('#wDone').hidden = true; $('#wMsg').textContent = memory ? t('Write it from memory. Tap Hint if you get stuck.') : t('Start at the dot and follow the stroke order.');
    $('#wMsg').className = 'w-msg';
    $('#wNext').textContent = t('Skip →');
    $('#counter').textContent = `${i + 1} / ${chars.length}`;
    $('#prog').style.width = `${(i / chars.length) * 100}%`;
    placeDot(); info();
  }
  function placeDot() {
    const dot = $('#startDot'); if (!dot) return;
    const e = exp[done]; const visible = e && (!memory || strokeMiss >= 2);
    dot.style.display = visible ? '' : 'none';
    if (e) { dot.setAttribute('cx', e.pts[0][0]); dot.setAttribute('cy', e.pts[0][1]); }
  }
  function ink(d, cls = 'w-ink') { return $('#inkLayer').appendChild(svgEl('path', { d, class: cls })); }
  async function hint() {
    if (busy || done >= exp.length) return; busy = true;
    const p = ink(exp[done].d, 'w-hint'); placeDot(); $('#startDot').style.display = '';
    await drawPath(p, calm() ? 1 : 300 + exp[done].len * 6);
    setTimeout(() => { p.remove(); busy = false; placeDot(); if (memory && strokeMiss < 2) $('#startDot').style.display = 'none'; }, 600);
  }
  async function showAll() {
    if (busy) return; busy = true;
    $('#inkLayer').innerHTML = ''; done = 0; placeDot(); $('#startDot').style.display = 'none';
    for (const e of exp) { const p = ink(e.d, 'w-demo'); await drawPath(p, calm() ? 1 : 300 + e.len * 6); }
    await new Promise((r) => setTimeout(r, 700));
    $('#inkLayer').innerHTML = ''; busy = false; placeDot();
    $('#wMsg').textContent = t('Now you try. Start with stroke 1.');
  }
  function complete() {
    const clean = misses === 0;
    results[i] = { k: chars[i], ok: clean, romaji: shortLabel(chars[i]), misses };
    $('#startDot').style.display = 'none';
    $('#wDone').hidden = false; $('#wDone').textContent = clean ? 'きれい!' : 'できた!';
    $('#wMsg').textContent = clean ? t('Perfect strokes!') : plural(misses, 'Done, with {n} retry.', 'Done, with {n} retries.'); $('#wMsg').className = 'w-msg good';
    $('#wNext').textContent = i + 1 < chars.length ? t('Next →') : t('Finish');
    info();
    autoNext = setTimeout(next, clean ? 900 : 1500);
  }
  function next() {
    clearTimeout(autoNext);
    if (!results[i]) results[i] = { k: chars[i], ok: false, romaji: shortLabel(chars[i]), misses, skipped: true };
    if (i + 1 < chars.length) { i++; show(); } else finish();
  }
  function finish() {
    finished = true;
    const durationMs = Date.now() - t0;
    const clean = results.filter((r) => r.ok).length;
    renderSummary({ title: sess.label, results, durationMs, noSave: true,
      extraStats: [[results.length, t('Characters')], [clean, t('Clean')], [results.filter((r) => r.skipped).length, t('Skipped')]],
      actions: [
        ...(results.some((r) => !r.ok) ? [{ label: t('Practice {n} Missed', { n: results.filter((r) => !r.ok).length }), run: () => { pending = { ...sess, chars: results.filter((r) => !r.ok).map((r) => r.k) }; go('#/write'); } }] : []),
        { label: t('New Round'), run: () => { pending = newWriteSession(); go('#/write'); } },
        { label: t('Home'), run: () => go('#/home') },
      ] });
  }

  pad.addEventListener('pointerdown', (e) => {
    if (busy || finished || done >= exp.length || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault(); try { pad.setPointerCapture(e.pointerId); } catch {}
    drawing = { id: e.pointerId, pts: [toBox(e)], el: ink('', 'w-pen') };
  });
  pad.addEventListener('pointermove', (e) => {
    if (!drawing || e.pointerId !== drawing.id) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of evs.length ? evs : [e]) drawing.pts.push(toBox(ev));
    drawing.el.setAttribute('d', 'M' + drawing.pts.map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L'));
  });
  const end = (e) => {
    if (!drawing || e.pointerId !== drawing.id) return;
    const { pts, el } = drawing; drawing = null;
    if (polyLen(pts) < 2 && exp[done].len > 8) { el.remove(); return; }
    if (matches(pts, exp[done])) {
      el.remove(); ink(exp[done].d); done++; strokeMiss = 0;
      $('#wMsg').className = 'w-msg'; $('#wMsg').textContent = done < exp.length ? t('Good. Stroke {n} next.', { n: done + 1 }) : '';
      placeDot();
      if (done === exp.length) complete();
    } else {
      misses++; strokeMiss++;
      el.classList.add('w-wrong'); setTimeout(() => el.remove(), 450);
      $('#wMsg').className = 'w-msg bad';
      $('#wMsg').textContent = strokeMiss >= 2 ? t('Watch stroke {n}, then try again.', { n: done + 1 }) : t('Not quite. Check where stroke {n} starts and which way it goes.', { n: done + 1 });
      if (strokeMiss >= 2) hint(); else placeDot();
    }
  };
  pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);

  $('#wHint').onclick = hint;
  $('#wShow').onclick = showAll;
  $('#wRestart').onclick = () => { if (!busy) { $('#inkLayer').innerHTML = ''; done = 0; strokeMiss = 0; placeDot(); $('#wMsg').className = 'w-msg'; $('#wMsg').textContent = t('Start again from stroke 1.'); } };
  $('#wNext').onclick = next;
  const quit = async () => { if (finished) return go('#/home'); if (!results.length || await confirmQuit(results.length)) go('#/home'); };
  $('#quit').onclick = quit;
  const onKey = (e) => {
    if (document.querySelector('.modal-wrap') || finished) return;
    if (e.key === 'Escape') quit();
    else if (e.key === 'Enter' || e.key === 'ArrowRight') next();
    else if (e.key.toLowerCase() === 'h') hint();
  };
  addEventListener('keydown', onKey);
  cleanup = () => { removeEventListener('keydown', onKey); clearTimeout(autoNext); };
  show();
}

// ---------------------------------------------------------------- shared session pieces
function sessionShell({ label, counter }) {
  return `<div class="session-layout">
  <aside class="sess-side" aria-label="${t('Session Stats')}">
    <div class="panel live">
      <p class="eyebrow">${t('Live Stats')}</p>
      <div class="live-grid">
        <div><strong id="lvOk">0</strong><span>${t('Correct')}</span></div>
        <div><strong id="lvNo">0</strong><span>${t('Missed')}</span></div>
        <div><strong id="lvAcc">–</strong><span>${t('Accuracy')}</span></div>
        <div><strong id="lvTime">0:00</strong><span>${t('Elapsed')}</span></div>
      </div>
    </div>
    ${tipCard(TIPS[Math.floor(Math.random() * TIPS.length)])}
  </aside>
  <div class="session">
    <div class="session-top">
      <button class="icon-btn" id="quit" aria-label="${t('Quit Session')}" data-tip="${t('Quit (Esc)')}">${CLOSE_ICON}</button>
      <div class="progress"><i id="prog"></i></div>
      <span class="counter" id="counter">${counter}</span>
      ${paletteButton()}${themeButton()}
    </div>
    <p class="session-label">${esc(label)}</p>
    <div class="stage" id="stage"></div>
  </div>
  <aside class="sess-side" aria-label="${t('Recent Answers')}">
    <div class="panel recent">
      <p class="eyebrow">${t('Recent Answers')}</p>
      <ul id="recentList"><li class="muted small empty">${t('Your answers will appear here as you go.')}</li></ul>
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
  if (await modal({ title: t('Quit this session?'), text: t('Your answers so far will still be saved to your progress.'), confirm: t('Quit and Save') })) return true;
  return false;
}

// The server grades every answer. A run starts a session with the dealt items, sends each answer in order
// (retrying briefly if the network drops) and finishes it; the browser's own grading is only instant feedback.
const KEY = answerKey();
async function startRun(kind, mode, challengeId, options) {
  const r = await be.startSession({ kind, mode, challengeId, options });
  if (r && r.error) throw new Error(r.error);
  const sid = r.id; let failed = null; let chain = Promise.resolve();
  const send = (fn) => (chain = chain.then(async () => {
    if (failed) return null;
    for (let n = 0; ; n++) {
      try { return await fn(); } catch (e) {
        if (n >= 2 || /Invalid progress|expired|Rate Limited/i.test(e.message)) { failed = e; return null; } // never retry into a rate limit
        await new Promise((res) => setTimeout(res, 600 * (n + 1)));
      }
    }
  }));
  return {
    sid, items: r.items, mode: r.mode, label: r.label,
    answer: (index, text, ms = 0) => send(() => be.answer(sid, index, text, Math.round(ms))),
    hint: () => send(() => be.hint(sid)),
    async finish() { await chain; return be.finishSession(sid); },
  };
}
// "Could not find the function" means this page is older than the database: load the new version once instead of showing the error.
function reloadIfOutdated(e) {
  if (!/Could not find the function|schema cache/i.test(e?.message || '')) return false;
  try { if (sessionStorage.getItem('hiraku-outdated-reload')) return false; sessionStorage.setItem('hiraku-outdated-reload', '1'); } catch { return false; }
  location.reload(); return true;
}
// The server deals; this asks for a deck and shows a short loading state. Returns null (and goes home) if it can't start.
async function dealRun(route, kind, mode, challengeId, options) {
  app.innerHTML = '<div class="boot"><img class="brand-mark" src="/logo.svg" alt="" width="40" height="40"></div>';
  try {
    await checkVersion(); // never start a deck on an outdated page
    if (stale) { location.reload(); return null; }
    const run = await startRun(kind, mode, challengeId, options);
    try { sessionStorage.removeItem('hiraku-outdated-reload'); } catch {}
    return location.hash.startsWith(route) ? run : null;
  } catch (e) {
    if (reloadIfOutdated(e)) return null;
    const limited = /rate limited|please wait \d+ seconds?|too many sessions/i.test(e.message || '');
    toast(limited ? t('Rate Limited. Please try again later.') : t('Could not start: {msg}', { msg: t(e.message) }), 'bad');
    go('#/home'); return null;
  }
}
const WORDS = new Map([...HIRAGANA_WORDS.map((w) => ['hw:' + w[0], w]), ...KATAKANA_WORDS.map((w) => ['kw:' + w[0], w])]);
const itemCard = (id) => (id.startsWith('j:') ? kanjiCard(id.slice(2)) : id.startsWith('k:') ? cardFor(id.slice(2)) : null);
function itemWord(id) {
  if (id.startsWith('j:')) { const c = kanjiCard(id.slice(2)); return c && { id, k: c.kanji, meaning: c.meaning, emoji: '', romaji: c.romaji, reading: c.readings[0] }; }
  const w = WORDS.get(id); return w && { id, k: w[0], meaning: w[1], emoji: w[2], romaji: kanaToRomaji(w[0]) };
}
// Labels saved by the server are English; show them in the current language piece by piece.
const labelText = (l) => String(l || '').split(/( · | \+ |, )/).map((p) => (p === ', ' ? t(', ') : t(p))).join('');
async function saveProgress(run) {
  try {
    const r = await run.finish();
    const before = level(me.xp).n; me = r.user;
    if (level(me.xp).n > before) toast(t('Level up! You reached level {n}', { n: level(me.xp).n }), 'good');
    return r;
  } catch (e) { if (reloadIfOutdated(e)) return { xpGain: 0 }; toast(/Rate Limited/i.test(e.message) ? t('Rate Limited. Please try again later.') : t('Could not save progress: {msg}', { msg: t(e.message) }), 'bad'); return { xpGain: 0 }; }
}

function verdict(pct) {
  if (pct === 100) return ['完璧!', 'kanpeki', 'Perfect!'];
  if (pct >= 85) return ['すばらしい!', 'subarashii', 'Excellent!'];
  if (pct >= 65) return ['いいね!', 'ii ne', 'Nice work!'];
  if (pct >= 40) return ['がんばって!', 'ganbatte', 'Keep going!'];
  return ['だいじょうぶ', 'daijoubu', "It's okay, practice makes perfect"];
}

function renderSummary({ title, results, durationMs, extraStats = [], xpGain, study, noSave, actions, newBest, wordMode }) {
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
    <p class="muted">${t('{verdict} {title} complete.', { verdict: t(vEn), title: esc(title) })}</p>
    ${newBest ? `<p class="badge best">${t('New personal best!')}</p>` : ''}
    ${study ? `<p class="muted small study-note">${t('Flashcards are for practice, so they give no XP. Earn XP and climb the leaderboard in the Reading Challenges.')}</p>` : ''}
    <div class="sum-stats">
      ${extraStats.map(([v, l]) => `<div><strong>${v}</strong><span>${l}</span></div>`).join('')}
      <div><strong>${fmtDuration(durationMs)}</strong><span>${t('Time')}</span></div>
      ${noSave ? '' : study ? `<div><strong>+${results.length}</strong><span>${t('Toward Daily Goal')}</span></div>` : `<div><strong>+${xpGain || 0}</strong><span>${t('XP Earned')}</span></div>`}
    </div>
    ${wordMode ? `<div class="vocab"><h3>${t('Words You Read')}</h3><ul>${results.map((r) => `<li class="${r.ok ? 'ok' : 'no'}"><span lang="ja">${r.k}</span><span>${r.romaji}</span><span class="muted">${esc(r.meaning)}</span></li>`).join('')}</ul></div>`
      : missed.length ? `<div class="missed"><h3>${t('Review These')}</h3><div class="missed-grid">${missed.map((r) => `<div><span lang="ja">${r.k}</span><small>${r.romaji}</small></div>`).join('')}</div></div>`
      : `<p class="muted">${t("You didn't miss a single one.")}</p>`}
    <div class="sum-actions">${actions.map((a, i) => `<button class="btn ${i === 0 ? 'primary' : 'ghost'}" data-a="${i}">${a.label}</button>`).join('')}</div>
  </div>`;
  requestAnimationFrame(() => requestAnimationFrame(() => { const f = $('.sum-ring .fill'); if (f) f.style.strokeDashoffset = 'var(--off)'; }));
  $$('.sum-actions .btn').forEach((b) => b.onclick = actions[b.dataset.a].run);
  $('.sum-actions .btn')?.focus();
  $('#counter').textContent = t('Done');
  $('#prog').style.width = '100%';
  $('#quit').onclick = () => go('#/home');
}

// ---------------------------------------------------------------- flashcards
async function runFlashcards(sess) {
  pending = null;
  const run = await dealRun('#/flashcards', 'cards', sess.mode, null, { source: sess.source, ...sess.options });
  if (!run) return;
  const { timer, label } = sess; const mode = run.mode;
  const cards = run.items.map(itemCard).filter(Boolean);
  const typing = mode !== 'flip';
  const placeholder = t(mode === 'meaning' ? 'Type the meaning in English' : 'Type in romaji or kana');
  if (!cards.length) return go('#/home');
  app.innerHTML = sessionShell({ label, counter: `1 / ${cards.length}` });
  const stage = $('#stage');
  let i = 0, combo = 0, bestCombo = 0, waiting = false, stopTimer = () => {}, autoNext;
  const results = []; const t0 = Date.now();

  stage.innerHTML = `
    <div class="combo" id="combo" aria-live="polite"></div>
    <div class="card-wrap"><div class="flashcard" id="card">
      <div class="face front"><span class="script-tag" id="tag"></span><span class="kana" id="kana" lang="ja"></span><span class="flip-hint" id="flipHint">${mode === 'flip' ? t('Tap or press Space to flip') : ''}</span></div>
      <div class="face back"><span class="kana small" id="kanaBack" lang="ja"></span><span class="card-reading" id="readingBack" lang="ja"></span><span class="romaji" id="romaji"></span><span class="card-meaning" id="meaningBack"></span><span class="given" id="given"></span></div>
    </div></div>
    <div class="timer" id="timer" hidden><i></i></div>
    <div class="answer-area" id="answerArea">
      ${typing
        ? `<form id="ansForm" class="ans-form" autocomplete="off"><input id="ans" class="ans-input" placeholder="${placeholder}" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="${placeholder}"><button class="btn primary">${t('Check')}</button></form>
           <div class="row-actions"><button class="link-btn" id="idk">${t("I don't know")}</button><span class="muted small" id="hint"></span></div>`
        : `<div class="grade" id="grade" hidden><button class="btn bad" id="miss">${t('✗ Missed')} <kbd>1</kbd></button><button class="btn good" id="got">${t('✓ Got It')} <kbd>2</kbd></button></div>
           <button class="btn primary" id="flipBtn">${t('Flip Card')} <kbd>Space</kbd></button>`}
    </div>`;
  const card = $('#card');

  function show() {
    const c = cards[i]; waiting = false;
    // Reset to the front instantly (no reverse flip), then deal the new card in on the wrapper.
    card.classList.add('no-anim'); card.classList.remove('flipped', 'right', 'wrong'); void card.offsetWidth; card.classList.remove('no-anim');
    const wrap = card.parentElement; wrap.classList.remove('enter'); void wrap.offsetWidth; wrap.classList.add('enter');
    $('#tag').textContent = c.script === 'kanji' ? '漢字' : c.script === 'katakana' ? 'カタカナ' : 'ひらがな';
    $('#kana').textContent = c.kana; $('#kanaBack').textContent = c.kana;
    $('#kanaBack').classList.toggle('kanji-back', c.script === 'kanji'); card.classList.toggle('is-kanji', c.script === 'kanji');
    $('#readingBack').textContent = c.script === 'kanji' ? c.readings.join(' / ') : '';
    $('#kana').classList.toggle('long', c.kana.length === 2);
    $('#kana').classList.toggle('xlong', c.kana.length > 2);
    $('#meaningBack').textContent = c.meaning || '';
    $('#romaji').textContent = c.romaji; $('#given').textContent = '';
    $('#romaji').classList.toggle('mid', c.romaji.length > 6 && c.romaji.length <= 10);
    $('#romaji').classList.toggle('tight', c.romaji.length > 10);
    $('#counter').textContent = `${i + 1} / ${cards.length}`;
    $('#prog').style.width = `${(i / cards.length) * 100}%`;
    if (typing) { const a = $('#ans'); a.value = ''; a.disabled = false; a.focus(); $('#hint').textContent = ''; }
    else { $('#grade').hidden = true; $('#flipBtn').hidden = false; }
    stopTimer = startTimer(timer, $('#timer'), () => timeUp());
  }
  function timeUp() {
    if (typing) answer(false, t("Time's up"));
    else { flip(); grade(false, t("Time's up")); }
  }
  function flip() { card.classList.add('flipped'); if (mode === 'flip') { $('#grade').hidden = false; $('#flipBtn').hidden = true; } }
  function record(ok, sent) {
    const c = cards[i];
    run.answer(i, sent);
    results.push({ k: c.kana, ok, romaji: c.romaji, meaning: c.meaning }); updateLiveSide(results);
    combo = ok ? combo + 1 : 0; bestCombo = Math.max(bestCombo, combo);
    const cb = $('#combo');
    cb.textContent = combo >= 3 ? t('{n} in a row', { n: combo }) : ''; cb.classList.remove('pop'); void cb.offsetWidth; if (combo >= 3) cb.classList.add('pop');
  }
  function answer(ok, given, sent = '') {
    if (waiting) return; waiting = true; stopTimer();
    record(ok, sent);
    card.classList.add('flipped', ok ? 'right' : 'wrong');
    $('#given').textContent = ok ? t('Correct!') : given ? t('You typed “{v}”', { v: given }) : t('Not quite');
    if (typing) $('#ans').disabled = !ok;
    if (ok) autoNext = setTimeout(next, 650);
    else { $('#hint').textContent = t('Press Enter to continue'); const a = $('#ans'); a.disabled = false; a.value = ''; a.placeholder = t('Press Enter to continue'); a.focus(); }
  }
  function grade(ok, given) {
    if (waiting) return; waiting = true; stopTimer();
    record(ok, ok ? 'known' : 'missed'); card.classList.add(ok ? 'right' : 'wrong');
    if (given) $('#given').textContent = given;
    autoNext = setTimeout(next, ok ? 350 : 900);
  }
  function next() {
    clearTimeout(autoNext); i++;
    if (typing) $('#ans').placeholder = placeholder;
    if (i >= cards.length) return finish(); show();
  }
  async function finish(early) {
    stopTimer(); document.removeEventListener('keydown', onKey);
    const durationMs = Date.now() - t0;
    if (!results.length) return go('#/home');
    $('#stage').innerHTML = `<p class="muted center">${t('Saving…')}</p>`;
    const r = await saveProgress(run);
    if (early && location.hash !== '#/flashcards') return;
    const missed = results.filter((x) => !x.ok).map((x) => anyCard(x.k)).filter(Boolean);
    const actions = [];
    if (missed.length) actions.push({ label: t('Practice {n} Missed', { n: missed.length }), run: () => { pending = { type: 'cards', kind: sess.kind, source: 'missed', options: { from: run.sid }, timer, mode, label: t('Missed Cards') }; go('#/flashcards'); } });
    actions.push({ label: t('New Round'), run: () => { pending = sess.kind === 'kanji' ? newKanjiSession() : newDeckSession(); go('#/flashcards'); } });
    actions.push({ label: t('Home'), run: () => go('#/home') });
    renderSummary({ title: label, results, durationMs, xpGain: r.xpGain, study: true, actions,
      extraStats: [[r.bestCombo ?? bestCombo, t('Best Combo')], [esc(fmtDuration(durationMs / results.length)), t('Per Card')]] });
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
  if (typing) {
    $('#ansForm').onsubmit = (e) => {
      e.preventDefault();
      if (waiting) { if (card.classList.contains('wrong')) next(); return; }
      const v = $('#ans').value.trim(); if (!v) return;
      const sent = answerText(mode, v, cards[i].kana);
      answer(gradeItem(KEY.get(cardItem(cards[i])), mode, sent), v, sent);
    };
    $('#idk').onclick = () => { if (!waiting) answer(false); else if (card.classList.contains('wrong')) next(); };
  } else {
    $('#flipBtn').onclick = flip; card.onclick = () => { if (!card.classList.contains('flipped')) flip(); };
    $('#miss').onclick = () => grade(false); $('#got').onclick = () => grade(true);
  }
  show();
}

// ---------------------------------------------------------------- word challenges
async function runChallenge(id) {
  const def = CHALLENGES[id]; if (!def) return go('#/home');
  const run = await dealRun('#/challenge', 'challenge', 'type', id, id === 'daily' ? { day: dateKey() } : {});
  if (!run) return;
  const words = run.items.map(itemWord).filter(Boolean);
  const sprint = id === 'sprint';
  const SPRINT_SECONDS = 60;
  app.innerHTML = sessionShell({ label: t(def.name), counter: sprint ? t('{n} read', { n: 0 }) : `1 / ${words.length}` });
  const stage = $('#stage');
  stage.innerHTML = `
    <div class="score-line"><span>${t('Score')} <strong id="score">0</strong></span>${sprint ? '<span class="clock" id="clock">60</span>' : ''}</div>
    <div class="word-card" id="wcard">
      <div class="word" id="word" lang="ja"></div>
      <div class="reveal" id="reveal"></div>
      <div class="meaning" id="meaning"></div>
    </div>
    <div class="timer" id="timer" hidden><i></i></div>
    <form id="ansForm" class="ans-form" autocomplete="off"><input id="ans" class="ans-input" placeholder="${t('Type in romaji or kana')}" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="${t('Your answer in romaji or kana')}"><button class="btn primary">${t('Check')}</button></form>
    <div class="row-actions">${sprint ? `<button class="link-btn" id="skip">${t('Skip →')}</button>` : `<button class="link-btn" id="hintBtn">${t('Hint (−3)')}</button><button class="link-btn" id="skip">${t('Give Up')}</button>`}<span class="muted small" id="note"></span></div>`;
  let i = 0, score = 0, hints = 0, waiting = false, wordStart = 0, autoNext, stopTimer = () => {};
  const results = []; const t0 = Date.now();
  const wcard = $('#wcard'), input = $('#ans');

  function show() {
    const w = words[i]; waiting = false; hints = 0; wordStart = Date.now();
    wcard.className = 'word-card enter'; setTimeout(() => wcard.classList.remove('enter'), 300);
    $('#word').textContent = w.k;
    $('#word').style.fontSize = w.k.length > 6 ? 'clamp(2.4rem, 9vw, 4rem)' : '';
    $('#reveal').classList.toggle('hide-kana', !!w.reading);
    $('#reveal').innerHTML = syllables(w.reading || w.k).map((p) => `<span><b lang="ja">${p.kana}</b><i>${p.romaji}</i></span>`).join('');
    $('#meaning').textContent = '';
    input.value = ''; input.disabled = false; input.focus(); $('#note').textContent = '';
    if (!sprint) $('#counter').textContent = `${i + 1} / ${words.length}`;
    if (!sprint) $('#prog').style.width = `${(i / words.length) * 100}%`;
  }
  function hint() {
    if (waiting) return;
    const spans = $$('#reveal span:not(.shown)'); if (!spans.length) return;
    spans[0].classList.add('shown'); hints++; run.hint();
  }
  function answer(ok, given, sent = '') {
    if (waiting) return; waiting = true;
    const w = words[i]; const secs = (Date.now() - wordStart) / 1000;
    let pts = 0;
    if (ok) pts = sprint ? 1 : challengePoints(secs, hints);
    score += pts; $('#score').textContent = score;
    // The server's score is the one that counts; show it as soon as it arrives.
    run.answer(i, sent, secs * 1000).then((r) => { if (r && typeof r.score === 'number' && $('#score')) { score = r.score; $('#score').textContent = score; } });
    results.push({ ...w, ok }); updateLiveSide(results);
    wcard.classList.add(ok ? 'right' : 'wrong');
    $$('#reveal span').forEach((s) => s.classList.add('shown'));
    $('#meaning').textContent = w.meaning;
    $('#note').textContent = ok ? (sprint ? '' : t('+{n} pts', { n: pts })) : given ? t('You typed “{v}” · Press Enter', { v: given }) : t('Press Enter to continue');
    if (sprint) { $('#counter').textContent = t('{n} read', { n: results.filter((r) => r.ok).length }); autoNext = setTimeout(next, ok ? 450 : 1100); }
    else if (ok) autoNext = setTimeout(next, 1100);
    else { input.value = ''; input.placeholder = t('Press Enter to continue'); }
  }
  function next() {
    clearTimeout(autoNext); i++; input.placeholder = t('Type in romaji or kana');
    if (i >= words.length) return finish(); show();
  }
  async function finish(early) {
    stopTimer(); clearTimeout(autoNext); cleanupKeys();
    const durationMs = Date.now() - t0;
    if (!results.length) return go('#/home');
    stage.innerHTML = `<p class="muted center">${t('Saving…')}</p>`;
    const correct = results.filter((r) => r.ok).length;
    const local = sprint ? correct : score;
    const r = await saveProgress(run);
    const finalScore = r.score ?? local;
    if (early && !location.hash.startsWith('#/challenge')) return;
    renderSummary({
      title: t(def.name), results, durationMs, xpGain: r.xpGain, newBest: r.newBest, wordMode: true,
      extraStats: [[finalScore, t(sprint ? 'Words Read' : 'Points')], [me.best[id] || finalScore, t('Personal Best')]],
      actions: [
        ...(id === 'daily' ? [] : [{ label: t('Play Again'), run: () => go('#/challenge/' + id) }]),
        { label: t('Home'), run: () => go('#/home') },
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
    const sent = answerText('type', v, words[i].k);
    answer(gradeItem(KEY.get(words[i].id), 'type', sent), v, sent);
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
  const months = [...Array(12)].map((_, i) => new Date(2023, i, 1).toLocaleDateString(locale(), { month: 'short' }));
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
      const date = day.toLocaleDateString(locale(), { month: 'long', day: 'numeric', year: 'numeric' });
      cells += `<i class="l${lvl(n)}" data-tip="${n ? plural(n, '{n} review on {date}', '{n} reviews on {date}', { date }) : t('No practice on {date}', { date })}"></i>`;
    }
    cols += `<div class="hm-col">${cells}</div>`;
  }
  return { total, html: `<div class="heatmap-scroll"><div class="heatmap">
    <div class="hm-months">${labels}</div>
    <div class="hm-body"><div class="hm-days"><span></span><span>${t('Mon')}</span><span></span><span>${t('Wed')}</span><span></span><span>${t('Fri')}</span><span></span></div><div class="hm-grid">${cols}</div></div>
  </div></div>
  <div class="hm-foot"><span class="muted small">${t('Shades follow your daily goal of {n}.', { n: goal })}</span><span class="legend">${t('Less')} <i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i> ${t('More')}</span></div>` };
}

function renderProfile() {
  const u = me; const s = streaks(u.activity); const lv = level(u.xp);
  const acc = u.stats.reviewed ? Math.round((u.stats.correct / u.stats.reviewed) * 100) : 0;
  const joined = new Date(u.createdAt).toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
  const unlocked = ACHIEVEMENTS.filter((a) => a.test(u, s));
  const scriptTab = store.get('hiraku-chart', 'hiragana');
  const tab = store.get('hiraku-settings-tab', 'profile');
  const theme = document.documentElement.dataset.theme || 'auto';

  app.innerHTML = `${topbar('profile')}
  <main class="page profile">
    <section class="panel profile-head">
      <div class="avatar-edit">
        ${avatar(u, 'xl')}
        <label class="avatar-btn" data-tip="${t('Change Photo')}" aria-label="${t('Change Photo')}">${icon('camera', 18)}<input type="file" id="photo" accept="image/png,image/jpeg,image/webp" hidden></label>
      </div>
      <div class="who">
        <h1>${esc(u.displayName)}</h1>
        <p class="muted">${t('@{user} · Learning since {date}', { user: esc(u.username), date: joined })}</p>
        ${u.bio ? `<p class="bio">${esc(u.bio)}</p>` : `<p class="bio muted"><em>${t('No bio yet. Add one in settings below.')}</em></p>`}
      </div>
      <div class="level-card">
        <div class="level-badge"><span>Lv</span>${lv.n}</div>
        <div><strong>${levelTitle(lv.n)}</strong><div class="bar"><i style="width:${(lv.into / lv.need) * 100}%"></i></div><span class="muted small">${t('{a} / {b} XP to level {n}', { a: fmtNum(lv.into), b: fmtNum(lv.need), n: lv.n + 1 })}</span></div>
      </div>
    </section>

    <section class="stat-tiles">
      <div class="tile fire"><span class="t-label">${t('Current Streak')}</span><strong>${s.current}<small>${t(s.current === 1 ? 'day' : 'days')}</small></strong></div>
      <div class="tile"><span class="t-label">${t('Longest Streak')}</span><strong>${s.longest}<small>${t(s.longest === 1 ? 'day' : 'days')}</small></strong></div>
      <div class="tile"><span class="t-label">${t('Total Reviews')}</span><strong>${fmtNum(reviews(u))}</strong></div>
      <div class="tile"><span class="t-label">${t('Accuracy')}</span><strong>${acc}<small>%</small></strong><i class="t-bar"><b style="width:${acc}%"></b></i></div>
      <div class="tile"><span class="t-label">${t('Time Studied')}</span><strong>${fmtDuration(u.stats.timeMs, true)}</strong></div>
      <div class="tile"><span class="t-label">${t('Kana Mastered')}</span><strong>${masteredCount(u.kanaStats)}<small>/${TOTAL_KANA}</small></strong><i class="t-bar"><b style="width:${(masteredCount(u.kanaStats) / TOTAL_KANA * 100).toFixed(1)}%"></b></i></div>
    </section>

    <section class="profile-grid">
      <div class="panel">
        <div class="panel-head"><h2 id="chartTitle">${t(scriptTab === 'kanji' ? 'Kanji Mastery' : 'Kana Mastery')}</h2>
          <div class="seg small" id="chartTabs"><button data-v="hiragana" aria-pressed="${scriptTab === 'hiragana'}">ひらがな</button><button data-v="katakana" aria-pressed="${scriptTab === 'katakana'}">カタカナ</button><button data-v="kanji" aria-pressed="${scriptTab === 'kanji'}">漢字</button></div>
        </div>
        <div class="kana-chart" id="kanaChart"></div>
        <div class="chart-legend"><span><i class="m-unseen"></i>${t('Not Seen')}</span><span><i class="m-learning"></i>${t('Learning')}</span><span><i class="m-familiar"></i>${t('Familiar')}</span><span><i class="m-mastered"></i>${t('Mastered')}</span></div>
      </div>
      <div class="col">
        <div class="panel">
          <div class="panel-head"><h2>${t('Achievements')}</h2><span class="muted small">${unlocked.length} / ${ACHIEVEMENTS.length}</span></div>
          <div class="achievements">${ACHIEVEMENTS.map((a) => { const on = unlocked.includes(a); return `<div class="ach ${on ? 'on' : ''}" data-tip="${esc(t(a.desc))}${on ? ' ✓' : ''}"><span lang="ja">${a.icon}</span><small>${t(a.name)}</small></div>`; }).join('')}</div>
        </div>
        <div class="panel">
          <div class="panel-head"><h2>${t('Personal Bests')}</h2></div>
          <ul class="bests">${Object.entries(CHALLENGES).filter(([id]) => id !== 'daily').map(([id, c]) => `<li><span>${t(c.name)}</span><strong>${u.best[id] ? t(id === 'sprint' ? '{n} words' : '{n} pts', { n: u.best[id] }) : '—'}</strong></li>`).join('')}
            <li><span>${t('Daily Sets Completed')}</span><strong>${new Set(u.history.filter((h) => h.challengeId === 'daily').map((h) => h.date)).size}${u.history.length >= 30 ? '+' : ''}</strong></li></ul>
        </div>
        ${streakCard(u)}
      </div>
    </section>

    <section class="profile-grid lower">
      <div class="panel">
        <div class="panel-head"><h2>${t('Recent Sessions')}</h2></div>
        ${u.history.length ? `<ul class="history">${u.history.slice(0, 5).map((h) => `<li>
          <span class="h-icon">${icon(h.mode === 'challenge' ? 'pencil' : 'cards', 18)}</span>
          <div><strong>${esc(labelText(h.label || (h.mode === 'challenge' ? 'Challenge' : 'Flashcards')))}</strong><span class="muted small">${timeAgo(h.at)} · ${fmtDuration(h.durationMs)}</span></div>
          <span class="h-score ${h.total && h.correct / h.total >= 0.8 ? 'good' : ''}">${h.correct}/${h.total}</span></li>`).join('')}</ul>`
          : `<p class="muted">${t('No sessions yet.')} <a href="#/home">${t('Start your first one →')}</a></p>`}
        </div>
        ${studyRhythm(u)}
    </section>

    <section class="panel settings">
      <div class="settings-nav">
        <h2>${t('Settings')}</h2>
        <div class="tabs vertical" id="setTabs">
          ${[['profile', 'Profile'], ['password', 'Password'], ['look', 'Appearance'], ['danger', 'Account']].map(([k, l]) => `<button data-t="${k}" class="${tab === k ? 'active' : ''}">${t(l)}</button>`).join('')}
        </div>
      </div>
      <div class="settings-body">
        <form class="set-pane" data-p="profile" id="profileForm" ${tab === 'profile' ? '' : 'hidden'}>
          <label class="field"><span>${t('Display Name')}</span><input name="displayName" maxlength="40" value="${esc(u.displayName)}" required placeholder="${t('Enter your display name')}"></label>
          <label class="field"><span>${t('Bio')}</span><textarea name="bio" maxlength="160" rows="2" placeholder="${t('Share why you are learning Japanese')}">${esc(u.bio)}</textarea></label>
          <label class="field"><span>${t('Daily Goal')} <em>${t('(reviews per day)')}</em></span><input name="dailyGoal" type="number" min="5" max="500" value="${u.dailyGoal}" placeholder="${t('Enter a number from 5 to 500')}"></label>
          <label class="check-row"><input type="checkbox" name="onBoard" ${u.onBoard !== false ? 'checked' : ''}><span><strong>${t('Show Me on the Leaderboard')}</strong><small class="muted">${t('Others see your display name, username, photo and XP.')}</small></span></label>
          <div class="photo-row">${avatar(u, 'sm')}<label class="btn ghost sm">${t('Upload Photo')}<input type="file" id="photo2" accept="image/png,image/jpeg,image/webp" hidden></label>${u.avatar ? `<button type="button" class="link-btn" id="removePhoto">${t('Remove Photo')}</button>` : ''}</div>
          <button class="btn primary">${t('Save Profile')}</button>
        </form>
        <form class="set-pane" data-p="password" id="pwForm" ${tab === 'password' ? '' : 'hidden'}>
          <label class="field"><span>${t('Current Password')}</span><input name="current" type="password" autocomplete="current-password" required placeholder="${t('Enter your current password')}"></label>
          <label class="field"><span>${t('New Password')}</span><input name="next" type="password" autocomplete="new-password" minlength="8" required placeholder="${t('Create a new password (8+ characters)')}"></label>
          <label class="field"><span>${t('Confirm New Password')}</span><input name="confirm" type="password" autocomplete="new-password" required placeholder="${t('Re-enter your new password')}"></label>
          <p class="form-error" id="pwError"></p>
          <button class="btn primary">${t('Change Password')}</button>
        </form>
        <div class="set-pane" data-p="look" ${tab === 'look' ? '' : 'hidden'}>
          <p class="opt-label">${t('Theme')}</p>
          <p class="muted small" style="margin-bottom:.8rem">${t("System follows your device's setting. You can also switch any time with the sun/moon button at the top of every page.")}</p>
          <div class="seg small" id="themeSeg">${[['auto', 'System'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => `<button data-v="${v}" aria-pressed="${theme === v}">${t(l)}</button>`).join('')}</div>
          <p class="opt-label" style="margin-top:1.4rem">${t('Color Theme')}</p>
          <p class="muted small" style="margin-bottom:.8rem">${t('Pick the colors for buttons, links and highlights. It is saved to your account.')}</p>
          <div class="palette-grid" id="paletteGrid" role="radiogroup" aria-label="${t('Color Theme')}">${PALETTES.map((p) => `<button type="button" role="radio" class="pal" data-v="${p.v}" aria-checked="${currentPalette() === p.v}">
            <span class="pal-sw" style="--a:${p.a};--b:${p.b}"></span><b>${lang === 'ja' ? p.ja : p.name}</b><small>${lang === 'ja' ? p.name : p.ja}</small></button>`).join('')}</div>
          <p class="opt-label" style="margin-top:1.4rem">${t('Language')} <span lang="ja">· 言語</span></p>
          <p class="muted small" style="margin-bottom:.8rem">${t('Choose the language for menus, buttons and messages. The language button at the top of every page does the same.')}</p>
          <div class="seg small" id="langSeg"><button data-v="en" aria-pressed="${lang === 'en'}">English</button><button data-v="ja" aria-pressed="${lang === 'ja'}" lang="ja">日本語</button></div>
        </div>
        <div class="set-pane" data-p="danger" ${tab === 'danger' ? '' : 'hidden'}>
          <button class="btn ghost block" id="logout">${t('Log Out')}</button>
          <div class="danger-zone">
            <div><strong>${t('Reset Progress')}</strong><p class="muted small">${t('Clears your streak, stats and history. Your account stays.')}</p></div><button class="btn danger-outline sm" id="resetBtn">${t('Reset')}</button>
          </div>
          <div class="danger-zone">
            <div><strong>${t('Delete Account')}</strong><p class="muted small">${t('Permanently removes your account and all data.')}</p></div><button class="btn danger sm" id="deleteBtn">${t('Delete')}</button>
          </div>
        </div>
      </div>
    </section>
  </main>`;

  const drawChart = (script) => {
    $('#chartTitle').textContent = t(script === 'kanji' ? 'Kanji Mastery' : 'Kana Mastery');
    if (script === 'kanji') {
      $('#kanaChart').innerHTML = `<p class="muted small kanji-mastered">${t('{n} of {total} N5 words mastered', { n: masteredCount(u.kanaStats, true), total: ALL_KANJI.length })}</p>` +
        KANJI_CATEGORIES.map((cat) => `<div class="chart-sep">${t(cat.name)}</div><div class="kanji-row">${cat.words.map(([k]) => {
          const c = kanjiCard(k); const ks = u.kanaStats[k]; const m = mastery(ks);
          return `<span class="m-${m}" role="button" tabindex="0" data-k="${k}" data-tip="${esc(c.meaning)} · ${ks ? t('{c}/{s} correct', { c: ks.c, s: ks.s }) : t('not seen yet')}"><b lang="ja">${k}</b><small lang="ja">${c.reading}</small></span>`;
        }).join('')}</div>`).join('');
      return;
    }
    $('#kanaChart').innerHTML = GRID.map((row, ri) => `${ri === 11 ? `<div class="chart-sep">${t('Dakuten · Handakuten')}</div>` : ''}<div class="chart-row">${row.map((h) => {
      if (!h) return '<span class="empty"></span>';
      const k = script === 'katakana' ? toKata(h) : h; const ks = u.kanaStats[k]; const m = mastery(ks);
      return `<span class="m-${m}" role="button" tabindex="0" data-k="${k}" data-tip="${romajiOf[h]} · ${ks ? t('{c}/{s} correct', { c: ks.c, s: ks.s }) : t('not seen yet')}"><b lang="ja">${k}</b><small>${romajiOf[h]}</small></span>`;
    }).join('')}</div>`).join('');
  };
  drawChart(scriptTab);
  // Tap a character in the mastery grid to watch its stroke order.
  const chart = $('#kanaChart');
  chart.onclick = (e) => { const c = e.target.closest('[data-k]'); if (c) openStrokeOrder(c.dataset.k, u, c); };
  chart.onkeydown = (e) => { const c = e.target.closest('[data-k]'); if (c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openStrokeOrder(c.dataset.k, u, c); } };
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
      toast(t('Photo updated'), 'good'); renderProfile();
    } catch (ex) { toast(t(ex.message || 'Could not read that image.'), 'bad'); }
  };
  $('#photo').onchange = onPhoto; $('#photo2').onchange = onPhoto;
  const rp = $('#removePhoto');
  if (rp) rp.onclick = async () => { me = await be.removeAvatar(); toast(t('Photo removed')); renderProfile(); };

  $('#profileForm').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target;
    try {
      const fields = { displayName: f.displayName.value, bio: f.bio.value, dailyGoal: Number(f.dailyGoal.value) };
      if (f.onBoard.checked !== (u.onBoard !== false)) fields.onBoard = f.onBoard.checked;
      me = await be.updateProfile(fields);
      toast(t('Profile saved'), 'good'); renderProfile();
    } catch (ex) { toast(t(ex.message), 'bad'); }
  };
  $('#pwForm').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target; const err = $('#pwError'); err.textContent = '';
    if (f.next.value.length < 8) return (err.textContent = t('New password must be at least 8 characters.'));
    if (f.next.value !== f.confirm.value) return (err.textContent = t('New passwords do not match.'));
    const btn = f.querySelector('.btn'); btn.disabled = true;
    try { await be.changePassword(f.current.value, f.next.value); f.reset(); toast(t('Password changed'), 'good'); }
    catch (ex) { err.textContent = t(ex.message); }
    btn.disabled = false;
  };
  $$('#themeSeg button').forEach((b) => b.onclick = () => setTheme(b.dataset.v));
  $$('#paletteGrid [data-v]').forEach((b) => b.onclick = async () => {
    const v = applyPalette(b.dataset.v);
    try { me = await be.updateProfile({ palette: v }); } catch {} // the device keeps it even if the account save fails
  });
  $('#logout').onclick = logout;
  $('#resetBtn').onclick = async () => {
    const pw = await modal({ title: t('Reset all progress?'), text: t('Your streak, heatmap, stats and achievements will be cleared. This cannot be undone.'), confirm: t('Reset Progress'), danger: true, password: true });
    if (pw == null) return;
    try { me = await be.resetProgress(pw); toast(t('Progress reset. A fresh start!')); renderProfile(); }
    catch (ex) { toast(t(ex.message), 'bad'); }
  };
  $('#deleteBtn').onclick = async () => {
    const pw = await modal({ title: t('Delete your account?'), text: t('This permanently deletes your account and all progress. This cannot be undone.'), confirm: t('Delete Forever'), danger: true, password: true });
    if (pw == null) return;
    try { await be.deleteAccount(pw); me = null; toast(t('Account deleted. さようなら!')); go('#/login'); }
    catch (ex) { toast(t(ex.message), 'bad'); }
  };
}

const COMPACT_WEEKS = 18;
function streakCard(u) {
  const hm = heatmap(u.activity, u.dailyGoal, COMPACT_WEEKS);
  const since = dateKey(addDays(new Date(), -COMPACT_WEEKS * 7));
  const recent = Object.entries(u.activity).filter(([k, n]) => k >= since && n > 0).map(([, n]) => n);
  const f = { active: recent.length, best: recent.length ? Math.max(...recent) : 0, goalDays: recent.filter((n) => n >= u.dailyGoal).length };
  return `<div class="panel streak-card">
    <div class="panel-head"><div><h2>${t('Streak Calendar')}</h2><p class="muted small">${t('{n} reviews in the last 4 months', { n: fmtNum(hm.total) })}</p></div>
      <button type="button" class="btn ghost sm" id="hmExpand" aria-haspopup="dialog">${t('⤢ Full Year')}</button></div>
    ${hm.html}
    <div class="hm-facts">
      <div><strong>${f.active}</strong><span>${t('Active Days')}</span></div>
      <div><strong>${fmtNum(f.best)}</strong><span>${t('Most in a Day')}</span></div>
      <div><strong>${f.goalDays}</strong><span>${t('Goal Days')}</span></div>
    </div>
  </div>`;
}
// Popup from the mastery grid: plays a character's (or a word's) stroke order with KanjiVG data.
async function openStrokeOrder(k, u, from) {
  let data;
  try { data = await loadStrokes(); } catch { return toast(t('Could not load the stroke data. Check your connection.'), 'bad'); }
  const chars = [...k].filter((ch) => data[ch]);
  if (!chars.length) return;
  const kanji = isKanjiWord(k);
  const card = kanji ? kanjiCard(k) : null;
  const h = k.replace(/[ァ-ヶ]/g, (x) => String.fromCharCode(x.charCodeAt(0) - 0x60));
  const ks = u.kanaStats[k]; const m = mastery(ks);
  const total = chars.reduce((a, ch) => a + data[ch].s.length, 0);
  const label = { unseen: 'Not Seen', learning: 'Learning', familiar: 'Familiar', mastered: 'Mastered' }[m];
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal so-modal" role="dialog" aria-modal="true" aria-labelledby="soTitle">
    <div class="so-head">
      <div><h3 id="soTitle" lang="ja">${esc(k)}</h3>
        <p class="so-sub">${kanji ? `<span lang="ja">${esc(card?.reading || '')}</span> · ${esc(card?.meaning || '')}` : esc(romajiOf[h] || '')}</p></div>
      <button type="button" class="icon-btn" data-x aria-label="${t('Close')}">${CLOSE_ICON}</button>
    </div>
    <div class="so-pads${chars.length > 1 ? ' multi' : ''}">${chars.map(() => `<svg class="so-pad" viewBox="0 0 109 109" aria-hidden="true">${GRID_SVG}</svg>`).join('')}</div>
    <div class="so-facts">
      <span class="so-pill m-${m}">${t(label)}</span>
      <span>${t(total === 1 ? '{n} stroke' : '{n} strokes', { n: total })}</span>
      ${ks ? `<span>${t('{c}/{s} correct', { c: ks.c, s: ks.s })}</span>` : ''}
    </div>
    <div class="so-actions">
      <button type="button" class="btn ghost" data-replay>${t('Replay')}</button>
      <button type="button" class="btn primary" data-write>${t('Practice Writing')}</button>
    </div>
  </div>`;
  document.body.append(wrap);
  const pads = [...wrap.querySelectorAll('.so-pad')];
  let run = 0;
  const play = async () => {
    const id = ++run;
    pads.forEach((svg, n) => {
      svg.innerHTML = GRID_SVG;
      const ghost = svg.appendChild(svgEl('g', { class: 'w-ghost' }));
      data[chars[n]].s.forEach((d) => ghost.appendChild(svgEl('path', { d })));
    });
    const ink = pads.map((svg, n) => data[chars[n]].s.map((d) => { const p = svg.appendChild(svgEl('path', { d, class: 'w-ink' })); p.style.opacity = 0; return p; }));
    const nums = pads.map((svg) => svg.appendChild(svgEl('g', { class: 'w-nums' })));
    const num = (n, j) => { const [x, y] = data[chars[n]].n[j] || []; if (x == null) return; const tx = nums[n].appendChild(svgEl('text', { x, y })); tx.textContent = j + 1; };
    if (calm()) { ink.forEach((ps, n) => ps.forEach((p, j) => { p.style.opacity = 1; num(n, j); })); return; }
    for (let n = 0; n < ink.length; n++) {
      for (let j = 0; j < ink[n].length; j++) {
        if (id !== run || !wrap.isConnected) return;
        const p = ink[n][j]; p.style.opacity = 1; num(n, j);
        await drawPath(p, 320 + p.getTotalLength() * 5);
        await new Promise((r) => setTimeout(r, 90));
      }
    }
  };
  const close = () => { run++; wrap.remove(); document.removeEventListener('keydown', onKey); from?.focus(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.closest('[data-x]')) close(); });
  wrap.querySelector('[data-replay]').onclick = play;
  wrap.querySelector('[data-write]').onclick = () => {
    close();
    pending = { type: 'write', chars, mode: 'trace', label: `${t('Writing')} · ${k}` };
    go('#/write');
  };
  wrap.querySelector('[data-x]').focus();
  play();
}
function openYearHeatmap(u) {
  const hm = heatmap(u.activity, u.dailyGoal);
  const s = streaks(u.activity);
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal hm-modal" role="dialog" aria-modal="true" aria-labelledby="hmTitle">
    <div class="panel-head"><div><h3 id="hmTitle">${t('{n} Reviews in the Last Year', { n: fmtNum(hm.total) })}</h3><p class="muted small">${t(`{n} active day${s.activeDays === 1 ? '' : 's'} · longest streak {m} day${s.longest === 1 ? '' : 's'}`, { n: s.activeDays, m: s.longest })}</p></div>
      <button type="button" class="icon-btn" data-x aria-label="${t('Close')}">${CLOSE_ICON}</button></div>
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
  const names = [...Array(7)].map((_, i) => new Date(2023, 0, 1 + i).toLocaleDateString(locale(), { weekday: 'short' }));
  const longNames = [...Array(7)].map((_, i) => new Date(2023, 0, 1 + i).toLocaleDateString(locale(), { weekday: 'long' }));
  if (!total) return `<div class="panel"><div class="panel-head"><h2>${t('Study Rhythm')}</h2></div>
    <div class="rhythm ghost" aria-hidden="true">${[40, 65, 30, 80, 55, 25, 45].map((h, i) => `<div class="rh-col"><div class="bar-track"><i style="height:${h}%"></i></div><span>${names[i]}</span></div>`).join('')}</div>
    <p class="muted small rhythm-empty">${t('Practice on a few different days and this chart will show your best day, favorite time of day and average session size.')}</p></div>`;
  const max = Math.max(...byDay); const top = byDay.indexOf(max);
  const hours = u.history.map((h) => new Date(h.at).getHours());
  const slot = (h) => (h < 5 ? 'Late night' : h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : h < 21 ? 'Evening' : 'Night');
  const counts = {}; hours.forEach((h) => { counts[slot(h)] = (counts[slot(h)] || 0) + 1; });
  const fav = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
  const avgSession = u.stats.sessions ? Math.round(reviews(u) / u.stats.sessions) : 0;
  return `<div class="panel">
    <div class="panel-head"><h2>${t('Study Rhythm')}</h2></div>
    <div class="rhythm">${byDay.map((n, i) => `<div class="rh-col ${i === top ? 'top' : ''}" data-tip="${plural(n, '{n} review on {day}s', '{n} reviews on {day}s', { day: longNames[i] }).replace('{n}', fmtNum(n))}"><div class="bar-track"><i style="height:${(n / max) * 100}%"></i></div><span>${names[i]}</span></div>`).join('')}</div>
    <div class="rhythm-facts">
      <div><span class="muted small">${t('Best Day')}</span><strong>${longNames[top]}</strong></div>
      ${fav ? `<div><span class="muted small">${t('Favorite Time')}</span><strong>${t(fav)}</strong></div>` : ''}
      <div><span class="muted small">${t('Avg. per Session')}</span><strong>${plural(avgSession, '{n} review', '{n} reviews')}</strong></div>
    </div>
  </div>`;
}

function resizeImage(file, size) {
  return new Promise((resolve, reject) => {
    if (file.size > 15 * 1024 * 1024) return reject(new Error(t('That image is too large (max 15 MB).')));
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
  app.innerHTML = '<div class="boot"><img class="brand-mark" src="/logo.svg" alt="" width="40" height="40"></div>';
  be = await createBackend();
  try { me = await be.me(); } catch (e) { me = null; console.error(e); }
  be.onSignedOut(() => { if (me) { me = null; go('#/login'); } });
  render();
})();

// ---------------------------------------------------------------- cursor (mouse only)
// The cursor itself is plain CSS (see styles.css), so it never lags. This only adds a small
// Burst of little particles where you click, matching the color theme (petals, embers, sparks, drops, tea leaves). Off on touch screens and for reduced motion.
(function petalClicks() {
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const burst = document.createElement('div'); burst.className = 'petals'; burst.setAttribute('aria-hidden', 'true');
    burst.style.left = e.clientX + 'px'; burst.style.top = e.clientY + 'px';
    const n = 6, turn = Math.random() * 60;
    burst.innerHTML = Array.from({ length: n }, (_, i) => `<i style="--a:${(turn + i * 360 / n + (Math.random() * 24 - 12)).toFixed(0)}deg;--d:${(22 + Math.random() * 16).toFixed(0)}px;--s:${(0.7 + Math.random() * 0.5).toFixed(2)}"></i>`).join('');
    document.body.append(burst);
    setTimeout(() => burst.remove(), 700);
  });
})();

// ---------------------------------------------------------------- living background
// Two soft glows that drift and faint kana that float up behind the page. Only transforms and
// opacity animate (cheap on phones); fewer kana on small screens; still for reduced motion.
const MOTIFS = [
  ['lantern', '<path d="M24 4v4M18 8h12M18 40h12M24 40v4"/><path d="M17 8c-6 4-6 28 0 32h14c6-4 6-28 0-32z"/><path d="M15 16h18M14 24h20M15 32h18"/>', 'rise', 'sway'],
  ['koi', '<path d="M6 24c8-10 22-10 30 0-8 10-22 10-30 0z"/><path d="M36 24l8-7v14z"/><circle cx="13" cy="22" r="1.4"/><path d="M20 17c3 2 3 12 0 14M26 18c2 2 2 10 0 12"/>', 'swim', 'bob'],
  ['fuji', '<path d="M3 40l14-22c2-3 4-4 7-4s5 1 7 4l14 22z"/><path d="M17 18l3 4 4-3 4 3 3-4"/>', 'swim', 'still'],
  ['torii', '<path d="M5 10c6 2 32 2 38 0M7 16h34M13 10v32M35 10v32M24 10v6"/>', 'rise', 'sway'],
  ['fan', '<path d="M24 40L6 20a26 26 0 0 1 36 0z"/><path d="M24 40L12 14M24 40V10M24 40l12-26"/><circle cx="24" cy="40" r="2"/>', 'rise', 'spin'],
  ['daruma', '<path d="M24 6c-10 0-16 8-16 18s6 18 16 18 16-8 16-18S34 6 24 6z"/><path d="M15 20c0-5 4-8 9-8s9 3 9 8-4 8-9 8-9-3-9-8z"/><circle cx="21" cy="20" r="1.2"/><circle cx="27" cy="20" r="1.2"/><path d="M18 34h12"/>', 'rise', 'bob'],
  ['onigiri', '<path d="M24 6c-4 0-17 22-17 28 0 5 5 8 17 8s17-3 17-8C41 28 28 6 24 6z"/><path d="M15 30h18v12H15z"/>', 'rise', 'sway'],
  ['neko', '<path d="M14 18l-2-10 7 5M34 18l2-10-7 5"/><circle cx="24" cy="22" r="10"/><path d="M15 30c-2 4-2 10 0 12h18c2-2 2-8 0-12"/><path d="M34 27l5-9M20 21h.01M28 21h.01M22 26c1 1 3 1 4 0"/>', 'rise', 'bob'],
  ['wave', '<path d="M4 34c6 0 8-12 18-12 6 0 9 5 7 9-2 3-7 2-7-1"/><path d="M4 40c8 0 10-4 18-4s10 4 22 4"/><path d="M30 22c4-6 10-8 14-6"/>', 'swim', 'bob'],
  ['cloud', '<path d="M8 30h32M12 30c-4 0-5-6 0-7 0-5 7-7 10-3 2-5 10-5 12 1 5 0 6 7 1 9"/><path d="M20 24c2-2 5-2 6 0"/>', 'swim', 'still'],
  ['sakura', '<path d="M24 24c-5-4-6-12 0-17 6 5 5 13 0 17zM24 24c-6 2-13-2-14-10 8-1 13 4 14 10zM24 24c-2 6-10 9-16 4 4-7 12-8 16-4zM24 24c2 6 10 9 16 4-4-7-12-8-16-4zM24 24c6 2 13-2 14-10-8-1-13 4-14 10z"/><circle cx="24" cy="24" r="2"/>', 'rise', 'spin'],
  ['lantern', '<path d="M24 4v4M18 8h12M18 40h12M24 40v4"/><path d="M17 8c-6 4-6 28 0 32h14c6-4 6-28 0-32z"/><path d="M15 16h18M14 24h20M15 32h18"/>', 'rise', 'sway'],
  ['sakura', '<path d="M24 24c-5-4-6-12 0-17 6 5 5 13 0 17zM24 24c-6 2-13-2-14-10 8-1 13 4 14 10zM24 24c-2 6-10 9-16 4 4-7 12-8 16-4zM24 24c2 6 10 9 16 4-4-7-12-8-16-4zM24 24c6 2 13-2 14-10-8-1-13 4-14 10z"/><circle cx="24" cy="24" r="2"/>', 'rise', 'spin'],
  ['koi', '<path d="M6 24c8-10 22-10 30 0-8 10-22 10-30 0z"/><path d="M36 24l8-7v14z"/><circle cx="13" cy="22" r="1.4"/><path d="M20 17c3 2 3 12 0 14M26 18c2 2 2 10 0 12"/>', 'swim', 'bob'],
];
(function livingBackground() {
  const KANA = 'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんアイウエオカキクケコサシスセソタチツテト';
  const bg = document.createElement('div'); bg.id = 'bg'; bg.setAttribute('aria-hidden', 'true');
  const rnd = (a, b) => a + Math.random() * (b - a);
  let html = '<i class="glow g1"></i><i class="glow g2"></i><i class="glow g3"></i>';
  for (let i = 0; i < 8; i++) {
    const dur = rnd(26, 48);
    html += `<span lang="ja" style="--x:${rnd(2, 96).toFixed(1)}vw;--s:${rnd(1.3, 3.2).toFixed(2)}rem;--d:${dur.toFixed(1)}s;--w:${(-rnd(0, dur)).toFixed(1)}s;--r:${rnd(-40, 40).toFixed(0)}deg;--o:${rnd(0.07, 0.15).toFixed(3)}">${KANA[Math.floor(Math.random() * KANA.length)]}</span>`;
  }
  // Line-art Japanese motifs in the theme color. "rise" ones float up like the kana, "swim" ones cross the
  // screen sideways; each also sways, spins or bobs a little.
  const shuffled = [...MOTIFS].sort(() => Math.random() - 0.5);
  shuffled.forEach(([name, path, move, wiggle], i) => {
    const dur = move === 'swim' ? rnd(55, 90) : rnd(30, 52);
    const pos = move === 'swim' ? `--y:${rnd(8, 88).toFixed(1)}vh` : `--x:${rnd(3, 93).toFixed(1)}vw`;
    html += `<b class="m ${move}${name === 'koi' ? ' rev' : ''}" data-m="${name}" style="${pos};--s:${rnd(2.4, 3.8).toFixed(2)}rem;--d:${dur.toFixed(1)}s;--w:${(-rnd(0, dur)).toFixed(1)}s;--r:${rnd(-15, 15).toFixed(0)}deg;--o:${rnd(0.12, 0.2).toFixed(3)}">`
      + `<i class="${wiggle}" style="--sd:${rnd(3, 6).toFixed(1)}s"><svg viewBox="0 0 48 48">${path}</svg></i></b>`;
  });
  bg.innerHTML = html;
  document.body.prepend(bg);
})();
