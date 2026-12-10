// Parses a Hiraku Quiz format text into { quiz, errors } (ported from Web/public/quiz-pdf.js)

export interface ParsedQuestion {
  number: number;
  kind: 'mc' | 'open';
  prompt: string;
  choices: string[];
  answer: string;
  points: number;
  problems: { msg: string; x: string | number }[];
}

export interface ParsedQuiz {
  title: string;
  description: string;
  timeLimit: string;
  questions: ParsedQuestion[];
}

const LETTERS = 'ABCDEF';

export function parseQuizText(text: string): {
  quiz: ParsedQuiz;
  errors: { n: number; msg: string; x: string | number }[];
} {
  const lines = String(text)
    .split(/\r?\n/)
    .map((l) => l.replace(/[\s　]+/g, ' ').trim());
  const quiz: ParsedQuiz = { title: '', description: '', timeLimit: '', questions: [] };
  const errors: { n: number; msg: string; x: string | number }[] = [];
  let q: (Omit<ParsedQuestion, 'kind'> & { kind: 'mc' | 'open' | null; letter: string }) | null = null;
  let last: string | null = null;
  let expect = 1;

  const problem = (msg: string, x: string | number = '') => {
    if (!q) return;
    q.problems.push({ msg, x });
    errors.push({ n: q.number, msg, x });
  };

  const close = () => {
    if (!q) return;
    if (!q.kind) {
      q.kind = q.choices.length ? 'mc' : 'open';
      problem('missing [MC] or [OPEN] tag');
    }
    if (q.kind === 'mc') {
      if (q.choices.length < 2) problem('needs at least 2 choices');
      if (q.choices.length > 6) problem('can have at most 6 choices');
      if (!q.letter) problem('missing ANSWER letter');
      else if (!/^[A-F]$/.test(q.letter) || LETTERS.indexOf(q.letter) >= q.choices.length) {
        problem('ANSWER {x} is not one of the choices', q.letter);
      } else {
        q.answer = String(LETTERS.indexOf(q.letter));
      }
    } else {
      q.answer = q.letter || '';
      if (q.choices.length) {
        q.prompt += '\n' + q.choices.map((c, i) => `${LETTERS[i]}. ${c}`).join('\n');
        q.choices = [];
      }
    }
    if (!q.prompt.trim()) problem('the question text is empty');
    quiz.questions.push({
      number: q.number,
      kind: q.kind,
      prompt: q.prompt,
      choices: q.choices,
      answer: q.answer,
      points: q.points,
      problems: q.problems,
    });
    q = null;
  };

  for (const ln of lines) {
    if (!ln) {
      if (last === 'desc') last = null;
      continue;
    }
    let m: RegExpMatchArray | null;
    if (!q && (m = ln.match(/^QUIZ\s*[:：]\s*(.*)$/i))) {
      quiz.title = m[1];
      last = 'title';
      continue;
    }
    if (!q && (m = ln.match(/^DESCRIPTION\s*[:：]\s*(.*)$/i))) {
      quiz.description = m[1];
      last = 'desc';
      continue;
    }
    if (!q && (m = ln.match(/^TIME\s*LIMIT\s*[:：]\s*(\d+)/i))) {
      quiz.timeLimit = m[1];
      last = null;
      continue;
    }
    if ((m = ln.match(/^(\d{1,3})\s*[.)．](?:\s+|(?=\[)|$)(?:\[\s*(MC|OPEN)\s*\]\s*)?(.*)$/i))) {
      close();
      q = {
        number: +m[1],
        kind: m[2] ? (m[2].toUpperCase() === 'MC' ? 'mc' : 'open') : null,
        prompt: m[3],
        choices: [],
        answer: '',
        points: 1,
        letter: '',
        problems: [],
      };
      if (q.number !== expect) problem('expected number {x}', expect);
      expect = q.number + 1;
      last = 'prompt';
      continue;
    }
    if (q && (m = ln.match(/^([A-F])\s*[.)．]\s+(.+)$/))) {
      q.choices.push(m[2]);
      last = 'choice';
      continue;
    }
    if (q && (m = ln.match(/^ANSWER\s*[:：]\s*(.*)$/i))) {
      q.letter = q.kind === 'open' ? m[1] : m[1].trim().toUpperCase().replace(/[.)]$/, '');
      last = 'answer';
      continue;
    }
    if (q && (m = ln.match(/^POINTS\s*[:：]\s*(.*)$/i))) {
      const p = Number(m[1]);
      if (Number.isInteger(p) && p >= 1 && p <= 100) q.points = p;
      else problem('POINTS must be a number from 1 to 100');
      last = null;
      continue;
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
  if (!quiz.title) errors.unshift({ n: 0, msg: 'missing QUIZ: title line', x: '' });
  if (!quiz.questions.length) errors.push({ n: 0, msg: 'no questions found', x: '' });
  return { quiz, errors };
}
