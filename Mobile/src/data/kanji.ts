// JLPT N5 kanji vocabulary, grouped by topic.
import { kanaToRomaji, normalize } from './kana';

export interface KanjiCard {
  kana: string;
  kanji: string;
  script: 'kanji';
  cat: string;
  reading: string;
  readings: string[];
  romaji: string;
  alt: string[];
  meaning: string;
}

export interface KanjiCategory {
  id: string;
  name: string;
  icon: string;
  words: [string, string, string][];
}

export const KANJI_CATEGORIES: KanjiCategory[] = [
  {
    id: 'numbers',
    name: 'Numbers & Time',
    icon: '一',
    words: [
      ['一', 'いち', 'one'], ['二', 'に', 'two'], ['三', 'さん', 'three'], ['四', 'よん/し', 'four'], ['五', 'ご', 'five'],
      ['六', 'ろく', 'six'], ['七', 'なな/しち', 'seven'], ['八', 'はち', 'eight'], ['九', 'きゅう/く', 'nine'], ['十', 'じゅう', 'ten'],
      ['百', 'ひゃく', 'hundred'], ['千', 'せん', 'thousand'], ['万', 'まん', 'ten thousand'], ['今', 'いま', 'now'],
      ['今日', 'きょう', 'today'], ['明日', 'あした', 'tomorrow'], ['毎日', 'まいにち', 'every day'], ['時', 'とき', 'time'],
    ],
  },
  {
    id: 'people',
    name: 'People & Family',
    icon: '人',
    words: [
      ['人', 'ひと', 'person'], ['男', 'おとこ', 'man'], ['女', 'おんな', 'woman'], ['子供', 'こども', 'child'],
      ['父', 'ちち', '(my) father'], ['母', 'はは', '(my) mother'], ['兄', 'あに', '(my) older brother'], ['姉', 'あね', '(my) older sister'],
      ['友達', 'ともだち', 'friend'], ['先生', 'せんせい', 'teacher'],
    ],
  },
  {
    id: 'places',
    name: 'Places & Directions',
    icon: '駅',
    words: [
      ['家', 'いえ', 'house, home'], ['学校', 'がっこう', 'school'], ['会社', 'かいしゃ', 'company'], ['駅', 'えき', 'station'],
      ['店', 'みせ', 'shop, store'], ['上', 'うえ', 'above, up'], ['下', 'した', 'below, under'], ['中', 'なか', 'inside'],
      ['外', 'そと', 'outside'], ['東', 'ひがし', 'east'], ['西', 'にし', 'west'], ['南', 'みなみ', 'south'], ['北', 'きた', 'north'],
    ],
  },
  {
    id: 'nature',
    name: 'Nature, Objects & Body',
    icon: '山',
    words: [
      ['山', 'やま', 'mountain'], ['川', 'かわ', 'river'], ['水', 'みず', 'water'], ['火', 'ひ', 'fire'], ['木', 'き', 'tree'],
      ['天', 'てん', 'sky, heavens'], ['雨', 'あめ', 'rain'], ['車', 'くるま', 'car'], ['電車', 'でんしゃ', 'train'], ['本', 'ほん', 'book'],
      ['目', 'め', 'eye'], ['耳', 'みみ', 'ear'], ['口', 'くち', 'mouth'], ['手', 'て', 'hand'], ['足', 'あし', 'foot, leg'],
    ],
  },
  {
    id: 'verbs',
    name: 'Verbs',
    icon: '行',
    words: [
      ['行く', 'いく', 'to go'], ['来る', 'くる', 'to come'], ['食べる', 'たべる', 'to eat'], ['飲む', 'のむ', 'to drink'],
      ['見る', 'みる', 'to see, watch'], ['聞く', 'きく', 'to listen, hear, ask'], ['話す', 'はなす', 'to speak, talk'],
      ['読む', 'よむ', 'to read'], ['書く', 'かく', 'to write'], ['買う', 'かう', 'to buy'], ['出る', 'でる', 'to exit, leave'],
      ['入る', 'はいる', 'to enter'], ['休む', 'やすむ', 'to rest'], ['会う', 'あう', 'to meet'],
    ],
  },
  {
    id: 'adjectives',
    name: 'Adjectives',
    icon: '大',
    words: [
      ['大きい', 'おおきい', 'big'], ['小さい', 'ちいさい', 'small'], ['高い', 'たかい', 'high, tall, expensive'], ['安い', 'やすい', 'cheap, inexpensive'],
      ['新しい', 'あたらしい', 'new'], ['古い', 'ふるい', 'old'], ['長い', 'ながい', 'long'], ['早い', 'はやい', 'early, fast'],
      ['多い', 'おおい', 'many, a lot'], ['少ない', 'すくない', 'few, little'],
    ],
  },
];

function toCard([kanji, reading, meaning]: [string, string, string], cat: string): KanjiCard {
  const readings = reading.split('/');
  const romajis = readings.map(kanaToRomaji);
  return {
    kana: kanji,
    kanji,
    script: 'kanji',
    cat,
    reading: readings.join('・'),
    readings,
    romaji: romajis.join(' / '),
    alt: romajis,
    meaning,
  };
}

export const ALL_KANJI: KanjiCard[] = KANJI_CATEGORIES.flatMap((c) => c.words.map((w) => toCard(w, c.id)));
const BY_KANJI = new Map(ALL_KANJI.map((c) => [c.kanji, c]));

export const kanjiCard = (k: string): KanjiCard | null => BY_KANJI.get(k) || null;
export const isKanjiWord = (k: string): boolean => BY_KANJI.has(k);

export function buildKanjiDeck(cats: string[]): KanjiCard[] {
  const on = new Set(cats);
  return ALL_KANJI.filter((c) => on.has(c.cat));
}

export const cleanMeaning = (s: string): string =>
  String(s)
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z ]/g, ' ')
    .replace(/\b(to|a|an|the|my)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export function meaningCorrect(input: string, meaning: string): boolean {
  const v = cleanMeaning(input);
  if (!v) return false;
  const opts = meaning.split(',').map(cleanMeaning).filter(Boolean);
  return opts.some((o) => o === v || o.replace(/ /g, '') === v.replace(/ /g, ''));
}

export const readingCorrect = (input: string, card: KanjiCard): boolean => {
  const n = normalize(input);
  return n.length > 0 && card.alt.some((a) => normalize(a) === n);
};
