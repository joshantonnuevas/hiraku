// Kana data, romaji conversion and answer checking.

const BASIC = [
  ['あ','a'],['い','i'],['う','u'],['え','e'],['お','o'],
  ['か','ka'],['き','ki'],['く','ku'],['け','ke'],['こ','ko'],
  ['さ','sa'],['し','shi'],['す','su'],['せ','se'],['そ','so'],
  ['た','ta'],['ち','chi'],['つ','tsu'],['て','te'],['と','to'],
  ['な','na'],['に','ni'],['ぬ','nu'],['ね','ne'],['の','no'],
  ['は','ha'],['ひ','hi'],['ふ','fu'],['へ','he'],['ほ','ho'],
  ['ま','ma'],['み','mi'],['む','mu'],['め','me'],['も','mo'],
  ['や','ya'],['ゆ','yu'],['よ','yo'],
  ['ら','ra'],['り','ri'],['る','ru'],['れ','re'],['ろ','ro'],
  ['わ','wa'],['を','wo',['o']],['ん','n',['nn']],
];
const DAKUTEN = [
  ['が','ga'],['ぎ','gi'],['ぐ','gu'],['げ','ge'],['ご','go'],
  ['ざ','za'],['じ','ji'],['ず','zu'],['ぜ','ze'],['ぞ','zo'],
  ['だ','da'],['ぢ','ji'],['づ','zu'],['で','de'],['ど','do'],
  ['ば','ba'],['び','bi'],['ぶ','bu'],['べ','be'],['ぼ','bo'],
];
const HANDAKUTEN = [['ぱ','pa'],['ぴ','pi'],['ぷ','pu'],['ぺ','pe'],['ぽ','po']];

// Combination (yōon) sounds: base kana + small ゃゅょ
const YOON_BASES = [
  ['き','k','basic'],['し','sh','basic'],['ち','ch','basic'],['に','n','basic'],['ひ','h','basic'],['み','m','basic'],['り','r','basic'],
  ['ぎ','g','dakuten'],['じ','j','dakuten'],['び','b','dakuten'],['ぴ','p','handakuten'],
];
const YOON = [];
for (const [base, c, group] of YOON_BASES) {
  for (const [small, v] of [['ゃ','a'],['ゅ','u'],['ょ','o']]) {
    const r = (c === 'sh' || c === 'ch' || c === 'j') ? c + v : c + 'y' + v;
    YOON.push({ kana: base + small, romaji: r, alt: [], group, yoon: true });
  }
}

const mk = (group) => ([kana, romaji, alt = []]) => ({ kana, romaji, alt, group, yoon: false });
export const ALL_HIRAGANA = [...BASIC.map(mk('basic')), ...DAKUTEN.map(mk('dakuten')), ...HANDAKUTEN.map(mk('handakuten')), ...YOON];

export const toKata = (s) => s.replace(/[ぁ-ゖ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60));
export const toHira = (s) => s.replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));

/** Build a deck from user options. */
export function buildDeck({ script = 'hiragana', dakuten = false, handakuten = false, yoon = false } = {}) {
  const pool = ALL_HIRAGANA.filter((k) =>
    (k.group === 'basic' || (k.group === 'dakuten' && dakuten) || (k.group === 'handakuten' && handakuten)) &&
    (!k.yoon || yoon));
  const deck = [];
  for (const k of pool) {
    if (script === 'hiragana' || script === 'both') deck.push({ ...k, script: 'hiragana' });
    if (script === 'katakana' || script === 'both') deck.push({ ...k, kana: toKata(k.kana), script: 'katakana' });
  }
  return deck;
}

/** Look up a card by its kana (either script). */
export function cardFor(kana) {
  const h = toHira(kana);
  const k = ALL_HIRAGANA.find((x) => x.kana === h);
  return k ? { ...k, kana, script: kana === h ? 'hiragana' : 'katakana' } : null;
}

// Chart layout for the mastery grid ('' = empty cell)
export const GRID = [
  ['あ','い','う','え','お'], ['か','き','く','け','こ'], ['さ','し','す','せ','そ'], ['た','ち','つ','て','と'],
  ['な','に','ぬ','ね','の'], ['は','ひ','ふ','へ','ほ'], ['ま','み','む','め','も'], ['や','','ゆ','','よ'],
  ['ら','り','る','れ','ろ'], ['わ','','','','を'], ['ん','','','',''],
  ['が','ぎ','ぐ','げ','ご'], ['ざ','じ','ず','ぜ','ぞ'], ['だ','ぢ','づ','で','ど'], ['ば','び','ぶ','べ','ぼ'], ['ぱ','ぴ','ぷ','ぺ','ぽ'],
];
export const BASIC_COUNT = BASIC.length;
export const romajiOf = Object.fromEntries(ALL_HIRAGANA.map((k) => [k.kana, k.romaji]));

// ---------- kana → romaji (Hepburn) for whole words ----------
const SINGLE = { ...romajiOf, 'ぁ':'a','ぃ':'i','ぅ':'u','ぇ':'e','ぉ':'o','ゃ':'ya','ゅ':'yu','ょ':'yo','ゎ':'wa','ゔ':'vu','を':'o' };
const DIGRAPH = {
  ...Object.fromEntries(YOON.map((k) => [k.kana, k.romaji])),
  'てぃ':'ti','でぃ':'di','とぅ':'tu','どぅ':'du','でゅ':'dyu','てゅ':'tyu',
  'ふぁ':'fa','ふぃ':'fi','ふぇ':'fe','ふぉ':'fo','ふゅ':'fyu',
  'うぃ':'wi','うぇ':'we','うぉ':'wo','いぇ':'ye',
  'しぇ':'she','じぇ':'je','ちぇ':'che',
  'ゔぁ':'va','ゔぃ':'vi','ゔぇ':'ve','ゔぉ':'vo',
  'くぁ':'kwa','ぐぁ':'gwa','つぁ':'tsa',
};
export function kanaToRomaji(word) {
  const h = toHira(word);
  let out = '', geminate = false;
  for (let i = 0; i < h.length;) {
    const c = h[i];
    if (c === 'っ') { geminate = true; i++; continue; }
    if (c === 'ー') { const m = out.match(/[aeiou](?=[^aeiou]*$)/); if (m) out += m[0]; i++; continue; }
    let r;
    if (DIGRAPH[h.slice(i, i + 2)]) { r = DIGRAPH[h.slice(i, i + 2)]; i += 2; }
    else { r = SINGLE[c] ?? ''; i++; }
    if (geminate && r) { out += r.startsWith('ch') ? 't' : r[0]; geminate = false; }
    out += r;
  }
  return out;
}

/** Split a word into readable chunks (for hints): ['ko','o','hi','i'] */
export function syllables(word) {
  const h = toHira(word); const parts = [];
  for (let i = 0; i < h.length;) {
    let len = DIGRAPH[h.slice(i, i + 2)] ? 2 : 1;
    if (h[i] === 'っ' && i + 1 < h.length) len += DIGRAPH[h.slice(i + 1, i + 3)] ? 2 : 1;
    while (h[i + len] === 'ー') len++;
    parts.push({ kana: word.slice(i, i + len), romaji: kanaToRomaji(word.slice(i, i + len)) });
    i += len;
  }
  return parts;
}

// ---------- lenient answer checking ----------
// Accepts Hepburn, Kunrei (si, ti, tu, hu, zi, sya…), macrons (ō), dashes for long vowels (ko-hi-) and ou/oo.
export function normalize(s) {
  return String(s).toLowerCase().normalize('NFC').trim()
    .replace(/[āâ]/g, 'aa').replace(/[īî]/g, 'ii').replace(/[ūû]/g, 'uu').replace(/[ēê]/g, 'ee').replace(/[ōô]/g, 'oo')
    .replace(/([aeiou])[-ー‐–—]/g, '$1$1')
    .replace(/[^a-z]/g, '')
    .replace(/tch/g, 'cch')
    .replace(/dzu/g, 'zu').replace(/dzi/g, 'ji')
    .replace(/sy(?=[aueo])/g, 'sh').replace(/[tc]y(?=[aueo])/g, 'ch').replace(/[zj]y(?=[aueo])/g, 'j')
    .replace(/si/g, 'shi').replace(/ti/g, 'chi').replace(/tu/g, 'tsu').replace(/(?<![sc])hu/g, 'fu')
    .replace(/[zd]i/g, 'ji').replace(/du/g, 'zu')
    .replace(/m(?=[bp])/g, 'n')
    .replace(/ou/g, 'oo');
}
export function isCorrect(input, answers) {
  const n = normalize(input);
  return n.length > 0 && answers.some((a) => normalize(a) === n);
}
