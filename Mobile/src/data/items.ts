// The answer key. Every card and word has an id ('k:あ', 'j:今日', 'hw:ねこ', 'kw:コーヒー') and a list of accepted answers.
import { ALL_HIRAGANA, toKata, kanaToRomaji, normalize } from './kana';
import { ALL_KANJI, KANJI_CATEGORIES, cleanMeaning } from './kanji';
import { HIRAGANA_WORDS, KATAKANA_WORDS } from './words';

export interface AnswerItem {
  pool: 'k' | 'j' | 'hw' | 'kw';
  readings: string[];
  meanings: string[];
  script: 'h' | 'k' | null;
  grp: string | null;
  yoon: boolean;
  cat: string | null;
}

const uniq = (a: string[]) => [...new Set(a.filter(Boolean))];
const squash = (s: string) => cleanMeaning(s).replace(/ /g, '');

export const cardItem = (c: { script?: string; kanji?: string; kana: string }) =>
  c.script === 'kanji' ? 'j:' + (c.kanji ?? c.kana) : 'k:' + c.kana;

export const itemKey = (id: string) => id.slice(id.indexOf(':') + 1);

const KANA_RUN = /[ぁ-ゖァ-ヺ][ぁ-ゖァ-ヺー]*/g;

export function answerText(mode: string, input: string, prompt = ''): string {
  if (mode === 'meaning') return squash(input).slice(0, 60);
  const v = String(input).normalize('NFKC').replace(/\s+/g, '');
  if (prompt && v === prompt) return '';
  return normalize(v.replace(KANA_RUN, (m) => kanaToRomaji(m))).slice(0, 60);
}

export function answerKey(): Map<string, AnswerItem> {
  const key = new Map<string, AnswerItem>();
  const add = (
    id: string,
    pool: AnswerItem['pool'],
    readings: string[],
    meanings: string[] = [],
    attrs: Partial<AnswerItem> = {}
  ) =>
    key.set(id, {
      pool,
      readings: uniq(readings.map(normalize)),
      meanings: uniq(meanings.map(squash)),
      script: null,
      grp: null,
      yoon: false,
      cat: null,
      ...attrs,
    });

  for (const k of ALL_HIRAGANA) {
    const r = [k.romaji, ...k.alt];
    const a = { grp: k.group, yoon: !!k.yoon };
    add('k:' + k.kana, 'k', r, [], { ...a, script: 'h' });
    add('k:' + toKata(k.kana), 'k', r, [], { ...a, script: 'k' });
  }
  for (const c of ALL_KANJI) add('j:' + c.kanji, 'j', c.alt, c.meaning.split(','), { cat: c.cat });
  for (const [w] of HIRAGANA_WORDS) add('hw:' + w, 'hw', [kanaToRomaji(w)], [], { script: 'h' });
  for (const [w] of KATAKANA_WORDS) add('kw:' + w, 'kw', [kanaToRomaji(w)], [], { script: 'k' });
  return key;
}

export const CATEGORY_NAMES: Record<string, string> = Object.fromEntries(
  KANJI_CATEGORIES.map((c) => [c.id, c.name])
);

export function gradeItem(item: AnswerItem | undefined, mode: string, sent: string): boolean {
  if (!item || !sent) return false;
  return mode === 'meaning' ? item.meanings.includes(sent) : item.readings.includes(sent);
}

export const challengePoints = (secs: number, hints: number): number =>
  Math.max(2, 10 + Math.min(5, Math.max(0, Math.round(5 - (secs - 3) * 0.7))) - hints * 3);
