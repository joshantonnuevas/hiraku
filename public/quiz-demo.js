// Demo-mode copy of the quiz database functions in 2026-12-09-teacher-quizzes.sql, kept in this browser.
// Same inputs, same outputs, same rules, so the pages behave the same without Supabase.

const KEY = 'hiraku-demo-quiz';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } };
const fresh = () => ({ classes: {}, members: [], quizzes: [], questions: [], attempts: [] });
const save = (d) => localStorage.setItem(KEY, JSON.stringify(d));
const fail = (m) => { throw new Error(m); };
const now = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();
const code = (d) => { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let c; do { c = Array.from({ length: 6 }, () => a[Math.floor(Math.random() * a.length)]).join(''); } while (Object.values(d.classes).includes(c)); return c; };

export function demoQuiz(fn, p, { me, users }) {
  const d = load() || fresh();
  const person = (id) => { const u = users.find((x) => x.id === id); return u ? { id: u.id, username: u.username, name: u.displayName, avatar: u.avatar } : null; };
  const role = (r) => { if (r === 'teacher' && me.role !== 'teacher') fail('Only teachers can do this.'); if (r === 'student' && me.role !== 'student') fail('Teachers cannot join classes or take quizzes.'); };
  const qs = (quiz) => d.questions.filter((q) => q.quiz_id === quiz).sort((a, b) => a.position - b.position);
  const pts = (quiz) => qs(quiz).reduce((a, q) => a + q.points, 0);
  const total = (quiz, marks) => (qs(quiz).every((q) => q.id in marks) ? qs(quiz).reduce((a, q) => a + marks[q.id], 0) : null);
  const closed = (z) => !!z.closes_at && Date.parse(z.closes_at) <= Date.now();
  const mode = (z) => z.score_mode || 'instant';
  const mine = (id) => d.quizzes.find((z) => z.id === id && z.teacher_id === me.id);
  const out = (v) => { save(d); return structuredClone(v); };
  const myResult = (quiz) => {
    const a = d.attempts.find((x) => x.quiz_id === quiz && x.student_id === me.id);
    if (!a || a.status === 'started') return { error: 'Quiz not found.' };
    const z = d.quizzes.find((x) => x.id === quiz); const hide = mode(z) === 'hidden';
    return { title: z.title, status: hide ? 'submitted' : a.status, hidden: hide, submittedAt: a.submitted_at, late: a.late, score: a.status === 'graded' && !hide ? a.score : null, maxScore: a.max_score, feedback: hide ? '' : a.feedback,
      questions: qs(quiz).map((q) => ({ id: q.id, kind: q.kind, prompt: q.prompt, choices: q.choices, points: q.points, given: a.answers[q.id] ?? null, mark: hide ? null : a.marks[q.id] ?? null })) };
  };
  const detail = (a) => {
    const z = d.quizzes.find((x) => x.id === a.quiz_id);
    return { attempt: a.id, quiz: z.id, title: z.title, student: person(a.student_id), status: a.status, submittedAt: a.submitted_at, late: a.late, score: a.score, maxScore: a.max_score, feedback: a.feedback,
      questions: qs(z.id).map((q) => ({ id: q.id, kind: q.kind, prompt: q.prompt, choices: q.choices, answer: q.answer, points: q.points, given: a.answers[q.id] ?? null, mark: a.marks[q.id] ?? null })) };
  };

  switch (fn) {
    case 'class_info': {
      role('teacher'); d.classes[me.id] ||= code(d);
      return out({ code: d.classes[me.id], students: d.members.filter((m) => m.teacher_id === me.id).map((m) => ({ ...person(m.student_id), joined: m.joined_at })).filter((x) => x.id).sort((a, b) => a.name.localeCompare(b.name)) });
    }
    case 'class_new_code': role('teacher'); d.classes[me.id] = code(d); return out({ code: d.classes[me.id] });
    case 'class_add_student': {
      role('teacher'); const name = String(p.p_username || '').trim().replace(/^@/, '').toLowerCase();
      const s = users.find((u) => u.username.toLowerCase() === name);
      if (!s) return { error: 'No student has that username.' };
      if (s.role === 'teacher') return { error: 'That account is a teacher, not a student.' };
      if (!d.members.some((m) => m.teacher_id === me.id && m.student_id === s.id)) d.members.push({ teacher_id: me.id, student_id: s.id, joined_at: now() });
      return out(person(s.id));
    }
    case 'class_remove_student': role('teacher'); d.members = d.members.filter((m) => !(m.teacher_id === me.id && m.student_id === p.p_student)); return out({ ok: true });
    case 'class_join': {
      role('student'); const c = String(p.p_code || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      const tid = Object.keys(d.classes).find((k) => d.classes[k] === c && users.find((u) => u.id === k)?.role === 'teacher');
      if (!tid) return { error: 'That class code was not found.' };
      if (!d.members.some((m) => m.teacher_id === tid && m.student_id === me.id)) d.members.push({ teacher_id: tid, student_id: me.id, joined_at: now() });
      return out(person(tid));
    }
    case 'class_leave': role('student'); d.members = d.members.filter((m) => !(m.teacher_id === p.p_teacher && m.student_id === me.id)); return out({ ok: true });
    case 'quiz_list': {
      if (me.role === 'teacher') {
        return out({ role: 'teacher', quizzes: d.quizzes.filter((z) => z.teacher_id === me.id).sort((a, b) => b.created_at.localeCompare(a.created_at)).map((z) => ({
          id: z.id, title: z.title, description: z.description, timeLimit: z.time_limit, published: z.published, updatedAt: z.updated_at, closesAt: z.closes_at ?? null, closed: closed(z), scoreMode: mode(z),
          questions: qs(z.id).length, points: pts(z.id),
          submitted: d.attempts.filter((a) => a.quiz_id === z.id && a.status !== 'started').length, toGrade: d.attempts.filter((a) => a.quiz_id === z.id && a.status === 'submitted').length })) });
      }
      const teachers = d.members.filter((m) => m.student_id === me.id);
      return out({ role: 'student', classes: teachers.map((m) => person(m.teacher_id)).filter(Boolean),
        quizzes: d.quizzes.filter((z) => teachers.some((m) => m.teacher_id === z.teacher_id)).map((z) => [z, d.attempts.find((a) => a.quiz_id === z.id && a.student_id === me.id)])
          .filter(([z, a]) => z.published || (a && a.status !== 'started')).sort((x, y) => String(y[0].published_at).localeCompare(String(x[0].published_at)))
          .map(([z, a]) => ({ id: z.id, title: z.title, description: z.description, timeLimit: z.time_limit, publishedAt: z.published_at, closesAt: z.closes_at ?? null, closed: closed(z), teacher: person(z.teacher_id)?.name,
            questions: qs(z.id).length, points: pts(z.id), hidden: mode(z) === 'hidden' && !!a && a.status !== 'started', status: mode(z) === 'hidden' && a?.status === 'graded' ? 'submitted' : a?.status ?? null, score: a?.status === 'graded' && mode(z) !== 'hidden' ? a.score : null, startedAt: a?.started_at ?? null })) });
    }
    case 'quiz_get': {
      role('teacher'); const z = mine(p.p_quiz); if (!z) return { error: 'Quiz not found.' };
      return out({ id: z.id, title: z.title, description: z.description, timeLimit: z.time_limit, closesAt: z.closes_at ?? null, published: z.published, scoreMode: mode(z), locked: d.attempts.some((a) => a.quiz_id === z.id),
        questions: qs(z.id).map((q) => ({ id: q.id, kind: q.kind, prompt: q.prompt, choices: q.choices, answer: q.answer, points: q.points })) });
    }
    case 'quiz_save': {
      role('teacher'); const x = p.p_data || {}; const title = String(x.title || '').trim(); const descr = String(x.description || '').trim();
      if (!title) return { error: 'Give the quiz a title.' };
      if (title.length > 120) return { error: 'The title can be at most 120 characters.' };
      if (descr.length > 500) return { error: 'The description can be at most 500 characters.' };
      let tl = null;
      if (x.timeLimit !== '' && x.timeLimit != null) { if (!/^\d{1,3}$/.test(String(x.timeLimit)) || +x.timeLimit < 1 || +x.timeLimit > 300) return { error: 'The time limit must be 1 to 300 minutes.' }; tl = +x.timeLimit; }
      let ca = null;
      if (x.closesAt) { ca = new Date(x.closesAt); if (Number.isNaN(+ca)) return { error: 'The deadline is not a valid date and time.' }; if (+ca > Date.now() + 2 * 365 * 864e5) return { error: 'The deadline must be within 2 years.' }; ca = ca.toISOString(); }
      if (!Array.isArray(x.questions) || !x.questions.length) return { error: 'Add at least one question.' };
      if (x.questions.length > 200) return { error: 'A quiz can have at most 200 questions.' };
      const rows = x.questions.map((q, i) => {
        const n = i + 1; const prompt = String(q.prompt || '').trim(); const answer = String(q.answer ?? '').trim(); const points = q.points == null || q.points === '' ? 1 : q.points;
        if (!['mc', 'open'].includes(q.kind)) fail(`Question ${n}: choose Multiple Choice or Open-Ended.`);
        if (!prompt || prompt.length > 2000) fail(`Question ${n}: the question must be 1 to 2000 characters.`);
        if (!/^\d{1,3}$/.test(String(points)) || +points < 1 || +points > 100) fail(`Question ${n}: points must be 1 to 100.`);
        let choices = [];
        if (q.kind === 'mc') {
          if (!Array.isArray(q.choices)) fail(`Question ${n}: add the choices.`);
          choices = q.choices.map((c) => String(c).trim());
          if (choices.length < 2 || choices.length > 6) fail(`Question ${n}: give 2 to 6 choices.`);
          if (choices.some((c) => !c || c.length > 500)) fail(`Question ${n}: every choice needs text (up to 500 characters).`);
          if (!/^\d$/.test(answer) || +answer >= choices.length) fail(`Question ${n}: pick the correct choice.`);
        } else if (answer.length > 2000) fail(`Question ${n}: the model answer can be at most 2000 characters.`);
        return { id: q.id || null, position: n, kind: q.kind, prompt, choices, answer, points: +points };
      });
      let z;
      if (p.p_quiz) {
        z = mine(p.p_quiz); if (!z) return { error: 'Quiz not found.' };
        Object.assign(z, { title, description: descr, time_limit: tl, closes_at: ca, updated_at: now() });
      } else {
        z = { id: uuid(), teacher_id: me.id, title, description: descr, time_limit: tl, closes_at: ca, published: false, created_at: now(), updated_at: now(), published_at: null };
        d.quizzes.push(z);
      }
      // Same rules as the server: change anything, then fix up answers already handed in.
      const all = d.attempts.filter((a) => a.quiz_id === z.id); const locked = all.length > 0;
      const done = all.filter((a) => a.status !== 'started'); const keep = new Set();
      for (const r of rows) {
        const old = r.id && d.questions.find((q) => q.id === r.id && q.quiz_id === z.id);
        if (!old) {
          const q = { ...r, id: uuid(), quiz_id: z.id }; d.questions.push(q); keep.add(q.id);
          done.forEach((a) => { a.marks[q.id] = 0; });
          continue;
        }
        keep.add(old.id); const id = old.id;
        const regrade = old.kind !== r.kind || (r.kind === 'mc' && (old.answer !== r.answer || JSON.stringify(old.choices) !== JSON.stringify(r.choices)));
        for (const a of done) {
          const v = a.answers[id];
          if (old.kind === 'mc' && r.kind === 'open') {
            if (Number.isInteger(v) && v < old.choices.length) { a.answers[id] = `${String.fromCharCode(65 + v)}. ${old.choices[v]}`; delete a.marks[id]; }
            else { delete a.answers[id]; a.marks[id] = 0; }
          } else if (old.kind === 'open' && r.kind === 'mc') { delete a.answers[id]; a.marks[id] = 0; }
          else if (regrade) {
            if (Number.isInteger(v) && v < r.choices.length) a.marks[id] = String(v) === r.answer ? r.points : 0;
            else { delete a.answers[id]; a.marks[id] = 0; }
          } else if (old.points !== r.points && id in a.marks) a.marks[id] = a.marks[id] >= old.points ? r.points : Math.min(a.marks[id], r.points);
        }
        Object.assign(old, { position: r.position, kind: r.kind, prompt: r.prompt, choices: r.choices, answer: r.answer, points: r.points });
      }
      d.questions = d.questions.filter((q) => q.quiz_id !== z.id || keep.has(q.id));
      for (const a of all) {
        for (const k of Object.keys(a.answers)) if (!keep.has(k)) delete a.answers[k];
        for (const k of Object.keys(a.marks)) if (!keep.has(k)) delete a.marks[k];
        a.max_score = pts(z.id);
        if (a.status === 'started') continue;
        const t = total(z.id, a.marks);
        Object.assign(a, { score: t ?? 0, status: t == null ? 'submitted' : 'graded', graded_at: t == null ? null : a.graded_at || now() });
      }
      return out({ id: z.id, locked });
    }
    case 'quiz_set_score_mode': {
      role('teacher'); if (!['instant', 'hidden', 'released'].includes(p.p_mode)) return { error: 'Choose when students see their score.' };
      const z = mine(p.p_quiz); if (!z) return { error: 'Quiz not found.' };
      z.score_mode = p.p_mode; return out({ ok: true, scoreMode: p.p_mode });
    }
    case 'quiz_publish': {
      role('teacher'); const z = mine(p.p_quiz); if (!z) return { error: 'Quiz not found.' };
      z.published = !!p.p_on; if (z.published) z.published_at ||= now(); return out({ ok: true });
    }
    case 'quiz_delete': {
      role('teacher'); const z = mine(p.p_quiz);
      if (z) { d.quizzes = d.quizzes.filter((x) => x !== z); d.questions = d.questions.filter((q) => q.quiz_id !== z.id); d.attempts = d.attempts.filter((a) => a.quiz_id !== z.id); }
      return out({ ok: true });
    }
    case 'quiz_start': {
      role('student'); const z = d.quizzes.find((x) => x.id === p.p_quiz && d.members.some((m) => m.teacher_id === x.teacher_id && m.student_id === me.id));
      if (!z) return { error: 'Quiz not found.' };
      let a = d.attempts.find((x) => x.quiz_id === z.id && x.student_id === me.id);
      if (!a) {
        if (!z.published || closed(z)) return { error: 'This quiz is closed.' };
        a = { id: uuid(), quiz_id: z.id, student_id: me.id, status: 'started', started_at: now(), submitted_at: null, graded_at: null, late: false, answers: {}, marks: {}, feedback: '', score: 0, max_score: pts(z.id) };
        d.attempts.push(a);
      }
      return out({ attempt: a.id, status: a.status, title: z.title, description: z.description, timeLimit: z.time_limit, closesAt: z.closes_at ?? null, startedAt: a.started_at, now: now(),
        questions: qs(z.id).map((q) => ({ id: q.id, kind: q.kind, prompt: q.prompt, choices: q.choices, points: q.points })) });
    }
    case 'quiz_submit': {
      role('student'); const a = d.attempts.find((x) => x.id === p.p_attempt && x.student_id === me.id);
      if (!a) return { error: 'Quiz not found.' };
      if (a.status !== 'started') return { error: 'You already handed in this quiz.' };
      const z = d.quizzes.find((x) => x.id === a.quiz_id); const given = p.p_answers && typeof p.p_answers === 'object' ? p.p_answers : {};
      const answers = {}, marks = {};
      for (const q of qs(z.id)) {
        const v = given[q.id];
        if (q.kind === 'mc') {
          if (Number.isInteger(v) && v >= 0 && v < q.choices.length) { answers[q.id] = v; marks[q.id] = String(v) === q.answer ? q.points : 0; } else marks[q.id] = 0;
        } else if (typeof v === 'string' && v.trim()) answers[q.id] = v.trim().slice(0, 2000); else marks[q.id] = 0;
      }
      const t = total(z.id, marks);
      Object.assign(a, { answers, marks, submitted_at: now(), late: (z.time_limit != null && Date.now() > Date.parse(a.started_at) + (z.time_limit + 2) * 60000) || (!!z.closes_at && Date.now() > Date.parse(z.closes_at) + 120000),
        status: t == null ? 'submitted' : 'graded', graded_at: t == null ? null : now(), score: t ?? 0 });
      save(d); return structuredClone(myResult(z.id));
    }
    case 'quiz_my_result': role('student'); return structuredClone(myResult(p.p_quiz));
    case 'quiz_results': {
      role('teacher'); const z = mine(p.p_quiz); if (!z) return { error: 'Quiz not found.' };
      const ids = [...new Set([...d.members.filter((m) => m.teacher_id === me.id).map((m) => m.student_id), ...d.attempts.filter((a) => a.quiz_id === z.id).map((a) => a.student_id)])];
      const order = { submitted: 0, graded: 1, started: 2, not_started: 3 };
      const rows = ids.map((id) => { const a = d.attempts.find((x) => x.quiz_id === z.id && x.student_id === id); const pp = person(id);
        return pp && { ...pp, attempt: a?.id ?? null, status: a?.status ?? 'not_started', score: a?.status === 'graded' ? a.score : null, submittedAt: a?.submitted_at ?? null, late: a?.late ?? null }; })
        .filter(Boolean).sort((x, y) => order[x.status] - order[y.status] || x.name.localeCompare(y.name));
      return out({ id: z.id, title: z.title, published: z.published, scoreMode: mode(z), maxScore: pts(z.id), rows });
    }
    case 'quiz_attempt_detail': {
      role('teacher'); const a = d.attempts.find((x) => x.id === p.p_attempt && mine(x.quiz_id));
      return a ? out(detail(a)) : { error: 'Quiz not found.' };
    }
    case 'quiz_grade': {
      role('teacher'); const a = d.attempts.find((x) => x.id === p.p_attempt && mine(x.quiz_id));
      if (!a) return { error: 'Quiz not found.' };
      if (a.status === 'started') return { error: 'This student has not handed in the quiz yet.' };
      const m = { ...a.marks };
      for (const q of qs(a.quiz_id)) {
        const v = p.p_marks?.[q.id]; if (v == null) continue;
        if (!Number.isInteger(v) || v < 0 || v > q.points) fail(`Points for a question must be 0 to ${q.points}.`);
        m[q.id] = v;
      }
      const t = total(a.quiz_id, m);
      Object.assign(a, { marks: m, feedback: String(p.p_feedback || '').trim().slice(0, 1000), status: t == null ? 'submitted' : 'graded', graded_at: t == null ? null : now(), score: t ?? 0 });
      return out(detail(a));
    }
    case 'quiz_reset_attempt': role('teacher'); d.attempts = d.attempts.filter((a) => !(a.id === p.p_attempt && mine(a.quiz_id))); return out({ ok: true });
    case 'admin_role_changed': // after the demo admin changes a role: same clean-up as admin_set_role
      if (p.p_role === 'teacher') { d.members = d.members.filter((m) => m.student_id !== p.p_user); d.attempts = d.attempts.filter((a) => !(a.student_id === p.p_user && a.status === 'started')); }
      else d.quizzes.forEach((z) => { if (z.teacher_id === p.p_user) z.published = false; });
      return out({ ok: true });
    default: fail('Unknown action');
  }
}
