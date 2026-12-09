// Reads a teacher's quiz PDF in the browser and turns it into questions.
// pdf.js (Apache-2.0, v4.10.38, legacy build for older iPhones) is vendored in /vendor/pdfjs and only loaded
// when a PDF is picked. The format is described in the "Hiraku Quiz PDF Format" spec:
//
//   QUIZ: N5 Kanji Check          (required, once)
//   DESCRIPTION: ...              (optional)
//   TIME LIMIT: 20                (optional, minutes)
//   1. [MC] Question text         (number, then [MC] or [OPEN])
//   A. choice  ... up to F.       (multiple choice only, 2 to 6)
//   ANSWER: A                     (mc: letter; open: model answer, optional)
//   POINTS: 2                     (optional, 1 to 100, default 1)

const PDFJS = '/vendor/pdfjs/';
const MAX_BYTES = 15 * 1024 * 1024;

async function loadPdfJs() {
  const lib = await import(PDFJS + 'pdf.min.js');
  lib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js';
  return lib;
}

// Rebuilds the text lines of every page from the positioned text pieces, top to bottom, left to right.
export async function pdfText(file) {
  if (file.size > MAX_BYTES) throw new Error('That PDF is larger than 15 MB.');
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') throw new Error('Please choose a PDF file.');
  const lib = await loadPdfJs();
  let doc;
  try {
    doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), cMapUrl: PDFJS + 'cmaps/', cMapPacked: true, isEvalSupported: false, disableFontFace: true }).promise;
  } catch (e) {
    throw new Error(/password/i.test(e?.name + e?.message) ? 'That PDF is password protected. Remove the password and try again.' : 'That file could not be read as a PDF.');
  }
  const lines = [];
  for (let p = 1; p <= Math.min(doc.numPages, 60); p++) {
    const page = await doc.getPage(p);
    const { items } = await page.getTextContent();
    const rows = [];
    for (const it of items) {
      if (!it.str) continue;
      const x = it.transform[4], y = it.transform[5], h = Math.abs(it.transform[3]) || it.height || 10;
      let row = rows.find((r) => Math.abs(r.y - y) <= Math.max(2, h * 0.4));
      if (!row) { row = { y, parts: [] }; rows.push(row); }
      row.parts.push({ x, w: it.width || 0, s: it.str, h });
    }
    rows.sort((a, b) => b.y - a.y);
    for (const r of rows) {
      r.parts.sort((a, b) => a.x - b.x);
      let s = '', end = null;
      for (const part of r.parts) {
        // A visible gap between two pieces is a space (Word and Google Docs often split words into pieces).
        if (end !== null && part.x - end > part.h * 0.15 && !/\s$/.test(s) && !/^\s/.test(part.s)) s += ' ';
        s += part.s; end = part.x + part.w;
      }
      lines.push(s);
    }
    lines.push('');
  }
  await doc.destroy?.();
  const text = lines.join('\n');
  if (!text.trim()) throw new Error('No text was found in this PDF. Scanned or photographed pages cannot be read; export the quiz from Word or Google Docs instead.');
  return text;
}

const LETTERS = 'ABCDEF';
// Parses the text into { quiz: {title, description, timeLimit, questions:[{kind, prompt, choices, answer, points, problems}]}, errors: [] }.
// Questions keep the editor's shape: mc answer = index of the right choice as a string ('' when unknown).
export function parseQuiz(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.replace(/[\s　]+/g, ' ').trim());
  const quiz = { title: '', description: '', timeLimit: '', questions: [] };
  const errors = []; let q = null, last = null, expect = 1;
  const problem = (msg, x = '') => { q.problems.push({ msg, x }); errors.push({ n: q.number, msg, x }); };
  const close = () => {
    if (!q) return;
    if (!q.kind) { q.kind = q.choices.length ? 'mc' : 'open'; problem('missing [MC] or [OPEN] tag'); }
    if (q.kind === 'mc') {
      if (q.choices.length < 2) problem('needs at least 2 choices');
      if (q.choices.length > 6) problem('can have at most 6 choices');
      if (!q.letter) problem('missing ANSWER letter');
      else if (!/^[A-F]$/.test(q.letter) || LETTERS.indexOf(q.letter) >= q.choices.length) problem('ANSWER {x} is not one of the choices', q.letter);
      else q.answer = String(LETTERS.indexOf(q.letter));
    } else {
      q.answer = q.letter || '';
      if (q.choices.length) { q.prompt += '\n' + q.choices.map((c, i) => `${LETTERS[i]}. ${c}`).join('\n'); q.choices = []; }
    }
    if (!q.prompt.trim()) problem('the question text is empty');
    delete q.letter; quiz.questions.push(q); q = null;
  };
  for (const ln of lines) {
    if (!ln) { if (last === 'desc') last = null; continue; }
    let m;
    if (!q && (m = ln.match(/^QUIZ\s*[:：]\s*(.*)$/i))) { quiz.title = m[1]; last = 'title'; continue; }
    if (!q && (m = ln.match(/^DESCRIPTION\s*[:：]\s*(.*)$/i))) { quiz.description = m[1]; last = 'desc'; continue; }
    if (!q && (m = ln.match(/^TIME\s*LIMIT\s*[:：]\s*(\d+)/i))) { quiz.timeLimit = m[1]; last = null; continue; }
    if ((m = ln.match(/^(\d{1,3})\s*[.)．](?:\s+|(?=\[)|$)(?:\[\s*(MC|OPEN)\s*\]\s*)?(.*)$/i))) {
      close();
      q = { number: +m[1], kind: m[2] ? (m[2].toUpperCase() === 'MC' ? 'mc' : 'open') : null, prompt: m[3], choices: [], answer: '', points: 1, letter: '', problems: [] };
      if (q.number !== expect) problem('expected number {x}', expect);
      expect = q.number + 1; last = 'prompt'; continue;
    }
    if (q && (m = ln.match(/^([A-F])\s*[.)．]\s+(.+)$/))) { q.choices.push(m[2]); last = 'choice'; continue; }
    if (q && (m = ln.match(/^ANSWER\s*[:：]\s*(.*)$/i))) { q.letter = q.kind === 'open' ? m[1] : m[1].trim().toUpperCase().replace(/[.)]$/, ''); last = 'answer'; continue; }
    if (q && (m = ln.match(/^POINTS\s*[:：]\s*(.*)$/i))) {
      const p = Number(m[1]);
      if (Number.isInteger(p) && p >= 1 && p <= 100) q.points = p; else problem('POINTS must be a number from 1 to 100');
      last = null; continue;
    }
    if (q && last === 'prompt') q.prompt += '\n' + ln;
    else if (q && last === 'choice') q.choices[q.choices.length - 1] += ' ' + ln;
    else if (q && last === 'answer' && q.kind === 'open') q.letter += '\n' + ln;
    else if (!q && last === 'desc') quiz.description += ' ' + ln;
    else if (!q && last === 'title') quiz.title += ' ' + ln;
    else errors.push({ n: q?.number || 0, msg: 'line not understood: "{x}"', x: ln.slice(0, 80) });
  }
  close();
  quiz.title = quiz.title.trim().slice(0, 120);
  quiz.description = quiz.description.trim().slice(0, 500);
  if (!quiz.title) errors.unshift({ n: 0, msg: 'missing QUIZ: title line' });
  if (!quiz.questions.length) errors.push({ n: 0, msg: 'no questions found' });
  return { quiz, errors };
}
