// Builds public/strokes.json: stroke-order paths for every kana and every kanji used in the N5 words.
// Stroke data comes from KanjiVG (https://kanjivg.tagaini.net), © Ulrich Apel, CC BY-SA 3.0.
// strokes.json is a derived work and is shared under the same licence (see public/strokes-LICENSE.txt).
// Run: npm run strokes   (needs curl and internet access; the result is committed, so the site needs neither)
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { ALL_HIRAGANA, toKata } from '../public/kana.js';
import { ALL_KANJI } from '../public/kanji.js';

const kana = ALL_HIRAGANA.filter((k) => [...k.kana].length === 1).map((k) => k.kana);
const chars = [...kana, ...kana.map(toKata), ...new Set(ALL_KANJI.flatMap((c) => [...c.kanji].filter((ch) => /\p{Script=Han}/u.test(ch))))];
const out = {};
for (const ch of chars) {
  const hex = ch.codePointAt(0).toString(16).padStart(5, '0');
  const svg = execFileSync('curl', ['-sf', '--max-time', '30', `https://raw.githubusercontent.com/KanjiVG/kanjivg/master/kanji/${hex}.svg`], { encoding: 'utf8' });
  const strokes = [...svg.matchAll(/<path id="kvg:[0-9a-f]+-s(\d+)"[^>]* d="([^"]+)"/g)].sort((a, b) => a[1] - b[1]).map((m) => m[2]);
  const nums = [...svg.matchAll(/matrix\(1 0 0 1 ([\d.]+) ([\d.]+)\)">(\d+)</g)].sort((a, b) => a[3] - b[3]).map((m) => [+m[1], +m[2]]);
  if (!strokes.length) throw new Error('no strokes for ' + ch);
  out[ch] = { s: strokes, n: nums };
  process.stdout.write(ch);
}
writeFileSync(new URL('../public/strokes.json', import.meta.url), JSON.stringify(out));
console.log(`\n${Object.keys(out).length} characters written to public/strokes.json`);
