import { ALL_HIRAGANA, GRID, cardFor, toKata } from '../data/kana';
import { ALL_KANJI, kanjiCard, isKanjiWord } from '../data/kanji';
import { HIRAGANA_WORDS, KATAKANA_WORDS } from '../data/words';
import { KanaStat, User } from '../types/hiraku';

export const TOTAL_KANA = ALL_HIRAGANA.length * 2;

export function dateKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function seeded(str: string): () => number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(arr: T[], rand: () => number = Math.random): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function fmtDuration(ms: number, noSeconds = false, t?: (s: string, v?: any) => string): string {
  const tr = t || ((s: string, v?: any) => (v ? s.replace(/\{(\w+)\}/g, (_, k) => String(v[k])) : s));
  const s = Math.round(ms / 1000);
  if (s < 1) return noSeconds ? tr('{m}m', { m: 0 }) : tr('<1s');
  if (s < 60) return noSeconds ? tr('{m}m', { m: 1 }) : tr('{s}s', { s });
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m >= 60) return tr('{h}h {m}m', { h: Math.floor(m / 60), m: m % 60 });
  return noSeconds || !rem ? tr('{m}m', { m }) : tr('{m}m {s}s', { m, s: rem });
}

export function timeAgo(at: number, t: (s: string, v?: any) => string, locale: string): string {
  const d = Math.floor((Date.now() - at) / 1000);
  if (d < 60) return t('Just now');
  if (d < 3600) return t('{n} min ago', { n: Math.floor(d / 60) });
  if (d < 86400) return t('{n} h ago', { n: Math.floor(d / 3600) });
  const days = Math.floor(d / 86400);
  if (days === 1) return t('Yesterday');
  if (days < 7) return t('{n} days ago', { n: days });
  return new Date(at).toLocaleDateString(locale, { month: 'short', day: 'numeric' });
}

export function streaks(activity: Record<string, number> = {}) {
  const days = Object.keys(activity)
    .filter((k) => activity[k] > 0)
    .sort();
  let longest = 0;
  let run = 0;
  let prev: Date | null = null;
  for (const k of days) {
    const d = new Date(k + 'T00:00:00');
    run = prev && dateKey(addDays(prev, 1)) === k ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = d;
  }
  let current = 0;
  let d = new Date();
  if (!activity[dateKey(d)]) d = addDays(d, -1);
  while (activity[dateKey(d)] > 0) {
    current++;
    d = addDays(d, -1);
  }
  return { current, longest, activeDays: days.length, practicedToday: (activity[dateKey()] || 0) > 0 };
}

const levelStart = (n: number) => 25 * n * (n - 1);
export function level(xp = 0) {
  let n = 1;
  while (xp >= levelStart(n + 1)) n++;
  return { n, into: xp - levelStart(n), need: levelStart(n + 1) - levelStart(n) };
}

export const LEVEL_TITLES = [
  'Beginner 初心者',
  'Learner 学習者',
  'Reader 読者',
  'Scholar 学者',
  'Master 達人',
  'Sensei 先生',
];
export const levelTitleKey = (n: number) => LEVEL_TITLES[Math.min(LEVEL_TITLES.length - 1, Math.floor((n - 1) / 4))];

export type MasteryLevel = 'unseen' | 'learning' | 'familiar' | 'mastered';
export function mastery(ks?: KanaStat): MasteryLevel {
  if (!ks || !ks.s) return 'unseen';
  const acc = ks.c / ks.s;
  if (ks.s >= 3 && acc >= 0.8) return 'mastered';
  return acc >= 0.5 ? 'familiar' : 'learning';
}

export function masteredCount(kanaStats: Record<string, KanaStat> = {}, kanji = false): number {
  return Object.entries(kanaStats).filter(([k, v]) => isKanjiWord(k) === kanji && mastery(v) === 'mastered').length;
}

export const anyCard = (k: string) => cardFor(k) || kanjiCard(k);

export function weakKana(kanaStats: Record<string, KanaStat> = {}): string[] {
  return Object.entries(kanaStats)
    .filter(([, v]) => v.s >= 3 && v.c / v.s < 0.75)
    .sort((a, b) => a[1].c / a[1].s - b[1].c / b[1].s)
    .slice(0, 8)
    .map(([k]) => k);
}

export const reviews = (u: User) => (u.stats.reviewed || 0) + (u.stats.selfChecked || 0);

export interface AchievementDef {
  id: string;
  icon: string;
  name: string;
  desc: string;
  test: (u: User, s: ReturnType<typeof streaks>) => boolean;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first', icon: '初', name: 'First Steps', desc: 'Finish your first session', test: (u) => u.stats.sessions >= 1 },
  { id: 'hundred', icon: '百', name: 'Century', desc: 'Review 100 cards or words', test: (u) => reviews(u) >= 100 },
  { id: 'thousand', icon: '千', name: 'Thousand Cranes', desc: 'Review 1,000 cards or words', test: (u) => reviews(u) >= 1000 },
  { id: 'streak3', icon: '炎', name: 'Kindling', desc: 'Reach a 3-day streak', test: (_u, s) => s.longest >= 3 },
  { id: 'streak7', icon: '週', name: 'Full Week', desc: 'Reach a 7-day streak', test: (_u, s) => s.longest >= 7 },
  { id: 'streak30', icon: '月', name: 'Moon Cycle', desc: 'Reach a 30-day streak', test: (_u, s) => s.longest >= 30 },
  { id: 'perfect', icon: '完', name: 'Flawless', desc: 'Score 100% in a session of 10+', test: (u) => u.stats.perfect >= 1 },
  {
    id: 'hira',
    icon: 'あ',
    name: 'Hiragana Hero',
    desc: 'Master all 46 basic hiragana',
    test: (u) => GRID.slice(0, 11).flat().filter(Boolean).every((k) => mastery(u.kanaStats[k]) === 'mastered'),
  },
  {
    id: 'kata',
    icon: 'ア',
    name: 'Katakana Knight',
    desc: 'Master all 46 basic katakana',
    test: (u) => GRID.slice(0, 11).flat().filter(Boolean).every((k) => mastery(u.kanaStats[toKata(k)]) === 'mastered'),
  },
  { id: 'speed', icon: '速', name: 'Lightning Reader', desc: 'Read 15 words in Time Attack', test: (u) => (u.best.sprint || 0) >= 15 },
  { id: 'words', icon: '語', name: 'Wordsmith', desc: 'Answer 100 challenge words', test: (u) => u.stats.words >= 100 },
  { id: 'night', icon: '夜', name: 'Night Owl', desc: 'Study after 11 PM', test: (u) => u.history.some((h) => new Date(h.at).getHours() >= 23) },
];

export const TIPS: [string, string][] = [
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

export function tipOfDay(): [string, string] {
  const idx = Math.floor(seeded('tip' + dateKey())() * TIPS.length);
  return TIPS[idx];
}

export function greeting(): [string, string, string] {
  const h = new Date().getHours();
  if (h < 5 || h >= 18) return ['こんばんは', 'Konbanwa', 'Good evening'];
  if (h < 12) return ['おはようございます', 'Ohayō gozaimasu', 'Good morning'];
  return ['こんにちは', 'Konnichiwa', 'Good afternoon'];
}

export function allWords() {
  return [
    ...HIRAGANA_WORDS.map((w) => [...w, 'hiragana'] as const),
    ...KATAKANA_WORDS.map((w) => [...w, 'katakana'] as const),
  ];
}

export const CHALLENGES = {
  hiragana: { name: 'Hiragana Words', jp: 'ひらがな', desc: 'Read 10 everyday words written in hiragana.' },
  katakana: { name: 'Katakana Words', jp: 'カタカナ', desc: 'Decode 10 loanwords like コーヒー and テレビ.' },
  kanji: { name: 'Kanji Words', jp: '漢字', desc: 'Read 10 N5 Kanji words and type how they are read.' },
  sprint: { name: 'Time Attack', jp: '60秒', desc: 'How many words can you read in 60 seconds?' },
  daily: { name: 'Daily Set', jp: '今日', desc: 'Eight hand-picked words, new every day.' },
} as const;

export type ChallengeId = keyof typeof CHALLENGES;

export const KANJI_CHARS = [
  ...new Set(ALL_KANJI.flatMap((c) => [...c.kanji].filter((ch) => /\p{Script=Han}/u.test(ch)))),
];

export function charInfo(ch: string) {
  if (/\p{Script=Han}/u.test(ch)) {
    const words = ALL_KANJI.filter((c) => c.kanji.includes(ch));
    const own = words.find((c) => c.kanji === ch);
    return {
      reading: own ? own.reading : '',
      romaji: own ? own.romaji : '',
      meaning: own ? own.meaning : words[0]?.meaning || '',
      words: words.slice(0, 4),
    };
  }
  const h = ch.replace(/[ァ-ヶ]/g, (x) => String.fromCharCode(x.charCodeAt(0) - 0x60));
  const card = cardFor(h);
  return { reading: '', romaji: card?.romaji || '', meaning: '', words: [] };
}

export function shortLabel(ch: string): string {
  const ci = charInfo(ch);
  return /\p{Script=Han}/u.test(ch) ? (ci.meaning || ci.romaji).split(/[,;(]/)[0].trim() : ci.romaji;
}

export function itemWord(id: string) {
  const k = id.slice(id.indexOf(':') + 1);
  if (id.startsWith('j:')) {
    const c = kanjiCard(k);
    return c ? { id, k: c.kanji, reading: c.readings[0], romaji: c.alt[0], meaning: c.meaning } : null;
  }
  const list = id.startsWith('hw:') ? HIRAGANA_WORDS : KATAKANA_WORDS;
  const w = list.find((x) => x[0] === k);
  return w ? { id, k: w[0], reading: '', romaji: '', meaning: w[1], emoji: w[2] } : null;
}

export function itemCard(id: string) {
  const k = id.slice(id.indexOf(':') + 1);
  return anyCard(k);
}

export function verdict(pct: number): string {
  if (pct === 100) return 'Perfect!';
  if (pct >= 80) return 'Excellent!';
  if (pct >= 60) return 'Nice work!';
  if (pct >= 40) return 'Keep going!';
  return "It's okay, practice makes perfect";
}
