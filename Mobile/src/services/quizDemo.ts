import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { User } from '../types/hiraku';

const KEY = 'hiraku-demo-quiz';

interface QuizDb {
  klasses: any[];
  roster: any[];
  quizzes: any[];
  questions: any[];
  attempts: any[];
}

const fresh = (): QuizDb => ({ klasses: [], roster: [], quizzes: [], questions: [], attempts: [] });

async function load(): Promise<QuizDb> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : fresh();
  } catch {
    return fresh();
  }
}

async function save(d: QuizDb) {
  await AsyncStorage.setItem(KEY, JSON.stringify(d));
}

const fail = (m: string): never => {
  throw new Error(m);
};
const now = () => new Date().toISOString();
const uuid = () => Crypto.randomUUID();
const code = (d: QuizDb) => {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c: string;
  do {
    c = Array.from({ length: 6 }, () => a[Math.floor(Math.random() * a.length)]).join('');
  } while (d.klasses.some((k) => k.code === c));
  return c;
};

export async function demoQuiz(
  fn: string,
  p: Record<string, any>,
  { me, users }: { me: User; users: User[] }
): Promise<any> {
  const d = await load();
  const person = (id: string) => {
    const u = users.find((x) => x.id === id);
    return u ? { id: u.id, username: u.username, name: u.displayName, avatar: u.avatar } : null;
  };
  const role = (r: 'teacher' | 'student') => {
    if (r === 'teacher' && me.role !== 'teacher') fail('Only teachers can do this.');
    if (r === 'student' && me.role !== 'student') fail('Teachers cannot join classes or take quizzes.');
  };
  const qs = (quizId: string) =>
    d.questions.filter((q) => q.quiz_id === quizId).sort((a, b) => a.position - b.position);
  const pts = (quizId: string) => qs(quizId).reduce((a, q) => a + q.points, 0);
  const total = (quizId: string, marks: Record<string, number>) =>
    qs(quizId).every((q) => q.id in marks) ? qs(quizId).reduce((a, q) => a + marks[q.id], 0) : null;
  const closed = (z: any) => !!z.closes_at && Date.parse(z.closes_at) <= Date.now();
  const mode = (z: any) => z.score_mode || 'instant';
  const myClass = (id: string) => d.klasses.find((k) => k.id === id && k.teacher_id === me.id);
  const classJson = (k: any) => {
    const r = (st: string) =>
      d.roster
        .filter((x) => x.class_id === k.id && x.status === st)
        .map((x) => ({ ...person(x.student_id), joined: x.joined_at }))
        .filter((x) => x.id);
    return {
      id: k.id,
      name: k.name,
      code: k.code,
      needsApproval: k.needs_approval,
      students: r('active').sort((a: any, b: any) => a.name.localeCompare(b.name)),
      pending: r('pending'),
    };
  };
  const canSee = (z: any, sid: string) =>
    d.klasses.some(
      (k) =>
        k.teacher_id === z.teacher_id &&
        (z.class_ids == null || z.class_ids.includes(k.id)) &&
        d.roster.some((x) => x.class_id === k.id && x.student_id === sid && x.status === 'active')
    );
  const okName = (v: any) => {
    const n = String(v ?? '').trim();
    if (!n || n.length > 60) fail('Give the class a name (up to 60 characters).');
    return n;
  };
  const mine = (id: string) => d.quizzes.find((z) => z.id === id && z.teacher_id === me.id);
  const out = async (v: any) => {
    await save(d);
    return JSON.parse(JSON.stringify(v));
  };
  const myResult = (quizId: string) => {
    const a = d.attempts.find((x) => x.quiz_id === quizId && x.student_id === me.id);
    if (!a || a.status === 'started') return { error: 'Quiz not found.' };
    const z = d.quizzes.find((x) => x.id === quizId);
    const hide = mode(z) === 'hidden';
    return {
      title: z.title,
      status: hide ? 'submitted' : a.status,
      hidden: hide,
      submittedAt: a.submitted_at,
      late: a.late,
      score: a.status === 'graded' && !hide ? a.score : null,
      maxScore: a.max_score,
      feedback: hide ? '' : a.feedback,
      questions: qs(quizId).map((q) => ({
        id: q.id,
        kind: q.kind,
        prompt: q.prompt,
        choices: q.choices,
        points: q.points,
        given: a.answers[q.id] ?? null,
        mark: hide ? null : a.marks[q.id] ?? null,
      })),
    };
  };
  const detail = (a: any) => {
    const z = d.quizzes.find((x) => x.id === a.quiz_id);
    return {
      attempt: a.id,
      quiz: z.id,
      title: z.title,
      student: person(a.student_id),
      status: a.status,
      submittedAt: a.submitted_at,
      late: a.late,
      score: a.score,
      maxScore: a.max_score,
      feedback: a.feedback,
      questions: qs(z.id).map((q) => ({
        id: q.id,
        kind: q.kind,
        prompt: q.prompt,
        choices: q.choices,
        answer: q.answer,
        points: q.points,
        given: a.answers[q.id] ?? null,
        mark: a.marks[q.id] ?? null,
      })),
    };
  };

  switch (fn) {
    case 'class_list': {
      role('teacher');
      if (!d.klasses.some((k) => k.teacher_id === me.id)) {
        d.klasses.push({
          id: uuid(),
          teacher_id: me.id,
          name: 'My Class',
          code: code(d),
          needs_approval: false,
          created_at: now(),
        });
      }
      return out({ classes: d.klasses.filter((k) => k.teacher_id === me.id).map(classJson) });
    }
    case 'class_create': {
      role('teacher');
      const name = okName(p.p_name);
      if (d.klasses.filter((k) => k.teacher_id === me.id).length >= 20)
        return { error: 'You can have at most 20 classes.' };
      const k = { id: uuid(), teacher_id: me.id, name, code: code(d), needs_approval: false, created_at: now() };
      d.klasses.push(k);
      return out(classJson(k));
    }
    case 'class_update': {
      role('teacher');
      const k = myClass(p.p_class);
      if (!k) return { error: 'Class not found.' };
      if (p.p_name != null) k.name = okName(p.p_name);
      if (p.p_needs_approval != null) k.needs_approval = !!p.p_needs_approval;
      return out(classJson(k));
    }
    case 'class_delete': {
      role('teacher');
      if (d.klasses.filter((k) => k.teacher_id === me.id).length <= 1)
        return { error: 'You need at least one class.' };
      const k = myClass(p.p_class);
      if (!k) return { error: 'Class not found.' };
      d.klasses = d.klasses.filter((x) => x !== k);
      d.roster = d.roster.filter((x) => x.class_id !== k.id);
      d.quizzes.forEach((z) => {
        if (z.teacher_id === me.id && z.class_ids) z.class_ids = z.class_ids.filter((x: string) => x !== k.id);
      });
      return out({ ok: true });
    }
    case 'class_new_code': {
      role('teacher');
      const k = myClass(p.p_class);
      if (!k) return { error: 'Class not found.' };
      k.code = code(d);
      return out({ code: k.code });
    }
    case 'class_add_student': {
      role('teacher');
      const k = myClass(p.p_class);
      if (!k) return { error: 'Class not found.' };
      const name = String(p.p_username || '').trim().replace(/^@/, '').toLowerCase();
      const s = users.find((u) => u.username.toLowerCase() === name);
      if (!s) return { error: 'No student has that username.' };
      if (s.role === 'teacher') return { error: 'That account is a teacher, not a student.' };
      const r = d.roster.find((x) => x.class_id === k.id && x.student_id === s.id);
      if (r) r.status = 'active';
      else d.roster.push({ class_id: k.id, student_id: s.id, status: 'active', joined_at: now() });
      return out(person(s.id));
    }
    case 'class_remove_student': {
      role('teacher');
      const k = myClass(p.p_class);
      if (k) d.roster = d.roster.filter((x) => !(x.class_id === k.id && x.student_id === p.p_student));
      return out({ ok: true });
    }
    case 'class_approve': {
      role('teacher');
      const k = myClass(p.p_class);
      if (!k) return { error: 'Class not found.' };
      const r = d.roster.find((x) => x.class_id === k.id && x.student_id === p.p_student && x.status === 'pending');
      if (r) {
        if (p.p_ok) r.status = 'active';
        else d.roster = d.roster.filter((x) => x !== r);
      }
      return out(classJson(k));
    }
    case 'quiz_set_classes': {
      role('teacher');
      const z = mine(p.p_quiz);
      if (!z) return { error: 'Quiz not found.' };
      let ids = null;
      if (p.p_classes != null) {
        ids = d.klasses.filter((k) => k.teacher_id === me.id && p.p_classes.includes(k.id)).map((k) => k.id);
        if (!ids.length) return { error: 'Pick at least one class.' };
      }
      z.class_ids = ids;
      return out({ ok: true, classIds: ids });
    }
    case 'class_join': {
      role('student');
      const c = String(p.p_code || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      const k = d.klasses.find((x) => x.code === c && users.find((u) => u.id === x.teacher_id)?.role === 'teacher');
      if (!k) return { error: 'That class code was not found.' };
      let r = d.roster.find((x) => x.class_id === k.id && x.student_id === me.id);
      if (!r) {
        r = { class_id: k.id, student_id: me.id, status: k.needs_approval ? 'pending' : 'active', joined_at: now() };
        d.roster.push(r);
      }
      return out({ ...person(k.teacher_id), className: k.name, pending: r.status === 'pending' });
    }
    case 'class_leave': {
      role('student');
      d.roster = d.roster.filter((x) => !(x.class_id === p.p_class && x.student_id === me.id));
      return out({ ok: true });
    }
    case 'quiz_list': {
      if (me.role === 'teacher') {
        return out({
          role: 'teacher',
          quizzes: d.quizzes
            .filter((z) => z.teacher_id === me.id)
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
            .map((z) => ({
              id: z.id,
              title: z.title,
              description: z.description,
              timeLimit: z.time_limit,
              published: z.published,
              updatedAt: z.updated_at,
              closesAt: z.closes_at ?? null,
              closed: closed(z),
              scoreMode: mode(z),
              classIds: z.class_ids ?? null,
              classNames: (z.class_ids || []).map((id: string) => d.klasses.find((k) => k.id === id)?.name).filter(Boolean),
              questions: qs(z.id).length,
              points: pts(z.id),
              submitted: d.attempts.filter((a) => a.quiz_id === z.id && a.status !== 'started').length,
              toGrade: d.attempts.filter((a) => a.quiz_id === z.id && a.status === 'submitted').length,
            })),
        });
      }
      const mineR = d.roster.filter((x) => x.student_id === me.id).sort((a, b) => a.joined_at.localeCompare(b.joined_at));
      return out({
        role: 'student',
        classes: mineR
          .map((x) => {
            const k = d.klasses.find((c) => c.id === x.class_id);
            return k && { id: k.id, name: k.name, pending: x.status === 'pending', teacher: person(k.teacher_id) };
          })
          .filter(Boolean),
        quizzes: d.quizzes
          .map((z) => [z, d.attempts.find((a) => a.quiz_id === z.id && a.student_id === me.id)] as const)
          .filter(([z, a]) => (z.published && canSee(z, me.id)) || (a && a.status !== 'started'))
          .sort((x, y) => String(y[0].published_at).localeCompare(String(x[0].published_at)))
          .map(([z, a]) => ({
            id: z.id,
            title: z.title,
            description: z.description,
            timeLimit: z.time_limit,
            publishedAt: z.published_at,
            closesAt: z.closes_at ?? null,
            closed: closed(z),
            teacher: person(z.teacher_id)?.name,
            questions: qs(z.id).length,
            points: pts(z.id),
            hidden: mode(z) === 'hidden' && !!a && a.status !== 'started',
            status: mode(z) === 'hidden' && a?.status === 'graded' ? 'submitted' : a?.status ?? null,
            score: a?.status === 'graded' && mode(z) !== 'hidden' ? a.score : null,
            startedAt: a?.started_at ?? null,
          })),
      });
    }
    case 'quiz_get': {
      role('teacher');
      const z = mine(p.p_quiz);
      if (!z) return { error: 'Quiz not found.' };
      return out({
        id: z.id,
        title: z.title,
        description: z.description,
        timeLimit: z.time_limit,
        closesAt: z.closes_at ?? null,
        published: z.published,
        scoreMode: mode(z),
        classIds: z.class_ids ?? null,
        locked: d.attempts.some((a) => a.quiz_id === z.id),
        questions: qs(z.id).map((q) => ({
          id: q.id,
          kind: q.kind,
          prompt: q.prompt,
          choices: q.choices,
          answer: q.answer,
          points: q.points,
        })),
      });
    }
    case 'quiz_save': {
      role('teacher');
      const x = p.p_data || {};
      const title = String(x.title || '').trim();
      const descr = String(x.description || '').trim();
      if (!title) return { error: 'Give the quiz a title.' };
      if (title.length > 120) return { error: 'The title can be at most 120 characters.' };
      if (descr.length > 500) return { error: 'The description can be at most 500 characters.' };
      let tl: number | null = null;
      if (x.timeLimit !== '' && x.timeLimit != null) {
        if (!/^\d{1,3}$/.test(String(x.timeLimit)) || +x.timeLimit < 1 || +x.timeLimit > 300)
          return { error: 'The time limit must be 1 to 300 minutes.' };
        tl = +x.timeLimit;
      }
      let ca: string | null = null;
      if (x.closesAt) {
        const dt = new Date(x.closesAt);
        if (Number.isNaN(+dt)) return { error: 'The deadline is not a valid date and time.' };
        if (+dt > Date.now() + 2 * 365 * 864e5) return { error: 'The deadline must be within 2 years.' };
        ca = dt.toISOString();
      }
      if (!Array.isArray(x.questions) || !x.questions.length) return { error: 'Add at least one question.' };
      if (x.questions.length > 200) return { error: 'A quiz can have at most 200 questions.' };
      const rows = x.questions.map((q: any, i: number) => {
        const n = i + 1;
        const prompt = String(q.prompt || '').trim();
        const answer = String(q.answer ?? '').trim();
        const points = q.points == null || q.points === '' ? 1 : q.points;
        if (!['mc', 'open'].includes(q.kind)) fail(`Question ${n}: choose Multiple Choice or Open-Ended.`);
        if (!prompt || prompt.length > 2000) fail(`Question ${n}: the question must be 1 to 2000 characters.`);
        if (!/^\d{1,3}$/.test(String(points)) || +points < 1 || +points > 100)
          fail(`Question ${n}: points must be 1 to 100.`);
        let choices: string[] = [];
        if (q.kind === 'mc') {
          if (!Array.isArray(q.choices)) fail(`Question ${n}: add the choices.`);
          choices = q.choices.map((c: any) => String(c).trim());
          if (choices.length < 2 || choices.length > 6) fail(`Question ${n}: give 2 to 6 choices.`);
          if (choices.some((c) => !c || c.length > 500))
            fail(`Question ${n}: every choice needs text (up to 500 characters).`);
          if (!/^\d$/.test(answer) || +answer >= choices.length) fail(`Question ${n}: pick the correct choice.`);
        } else if (answer.length > 2000) fail(`Question ${n}: the model answer can be at most 2000 characters.`);
        return { id: q.id || null, position: n, kind: q.kind, prompt, choices, answer, points: +points };
      });
      let z: any;
      if (p.p_quiz) {
        z = mine(p.p_quiz);
        if (!z) return { error: 'Quiz not found.' };
        Object.assign(z, { title, description: descr, time_limit: tl, closes_at: ca, updated_at: now() });
      } else {
        z = {
          id: uuid(),
          teacher_id: me.id,
          title,
          description: descr,
          time_limit: tl,
          closes_at: ca,
          published: false,
          created_at: now(),
          updated_at: now(),
          published_at: null,
        };
        d.quizzes.push(z);
      }
      const all = d.attempts.filter((a) => a.quiz_id === z.id);
      const locked = all.length > 0;
      const done = all.filter((a) => a.status !== 'started');
      const keep = new Set<string>();
      for (const r of rows) {
        const old = r.id && d.questions.find((q) => q.id === r.id && q.quiz_id === z.id);
        if (!old) {
          const q = { ...r, id: uuid(), quiz_id: z.id };
          d.questions.push(q);
          keep.add(q.id);
          done.forEach((a) => {
            a.marks[q.id] = 0;
          });
          continue;
        }
        keep.add(old.id);
        const id = old.id;
        const regrade =
          old.kind !== r.kind ||
          (r.kind === 'mc' && (old.answer !== r.answer || JSON.stringify(old.choices) !== JSON.stringify(r.choices)));
        for (const a of done) {
          const v = a.answers[id];
          if (old.kind === 'mc' && r.kind === 'open') {
            if (Number.isInteger(v) && v < old.choices.length) {
              a.answers[id] = `${String.fromCharCode(65 + v)}. ${old.choices[v]}`;
              delete a.marks[id];
            } else {
              delete a.answers[id];
              a.marks[id] = 0;
            }
          } else if (old.kind === 'open' && r.kind === 'mc') {
            delete a.answers[id];
            a.marks[id] = 0;
          } else if (regrade) {
            if (Number.isInteger(v) && v < r.choices.length) a.marks[id] = String(v) === r.answer ? r.points : 0;
            else {
              delete a.answers[id];
              a.marks[id] = 0;
            }
          } else if (old.points !== r.points && id in a.marks) {
            a.marks[id] = a.marks[id] >= old.points ? r.points : Math.min(a.marks[id], r.points);
          }
        }
        Object.assign(old, {
          position: r.position,
          kind: r.kind,
          prompt: r.prompt,
          choices: r.choices,
          answer: r.answer,
          points: r.points,
        });
      }
      d.questions = d.questions.filter((q) => q.quiz_id !== z.id || keep.has(q.id));
      for (const a of all) {
        for (const k of Object.keys(a.answers)) if (!keep.has(k)) delete a.answers[k];
        for (const k of Object.keys(a.marks)) if (!keep.has(k)) delete a.marks[k];
        a.max_score = pts(z.id);
        if (a.status === 'started') continue;
        const t = total(z.id, a.marks);
        Object.assign(a, {
          score: t ?? 0,
          status: t == null ? 'submitted' : 'graded',
          graded_at: t == null ? null : a.graded_at || now(),
        });
      }
      return out({ id: z.id, locked });
    }
    case 'quiz_set_score_mode': {
      role('teacher');
      if (!['instant', 'hidden', 'released'].includes(p.p_mode)) return { error: 'Choose when students see their score.' };
      const z = mine(p.p_quiz);
      if (!z) return { error: 'Quiz not found.' };
      z.score_mode = p.p_mode;
      return out({ ok: true, scoreMode: p.p_mode });
    }
    case 'quiz_publish': {
      role('teacher');
      const z = mine(p.p_quiz);
      if (!z) return { error: 'Quiz not found.' };
      z.published = !!p.p_on;
      if (z.published) z.published_at ||= now();
      return out({ ok: true });
    }
    case 'quiz_delete': {
      role('teacher');
      const z = mine(p.p_quiz);
      if (z) {
        d.quizzes = d.quizzes.filter((x) => x !== z);
        d.questions = d.questions.filter((q) => q.quiz_id !== z.id);
        d.attempts = d.attempts.filter((a) => a.quiz_id !== z.id);
      }
      return out({ ok: true });
    }
    case 'quiz_start': {
      role('student');
      const z = d.quizzes.find((x) => x.id === p.p_quiz);
      let a = z && d.attempts.find((x) => x.quiz_id === z.id && x.student_id === me.id);
      if (!z || (!a && !canSee(z, me.id))) return { error: 'Quiz not found.' };
      if (!a) {
        if (!z.published || closed(z)) return { error: 'This quiz is closed.' };
        a = {
          id: uuid(),
          quiz_id: z.id,
          student_id: me.id,
          status: 'started',
          started_at: now(),
          submitted_at: null,
          graded_at: null,
          late: false,
          answers: {},
          marks: {},
          feedback: '',
          score: 0,
          max_score: pts(z.id),
        };
        d.attempts.push(a);
      }
      return out({
        attempt: a.id,
        status: a.status,
        title: z.title,
        description: z.description,
        timeLimit: z.time_limit,
        closesAt: z.closes_at ?? null,
        startedAt: a.started_at,
        now: now(),
        questions: qs(z.id).map((q) => ({
          id: q.id,
          kind: q.kind,
          prompt: q.prompt,
          choices: q.choices,
          points: q.points,
        })),
      });
    }
    case 'quiz_submit': {
      role('student');
      const a = d.attempts.find((x) => x.id === p.p_attempt && x.student_id === me.id);
      if (!a) return { error: 'Quiz not found.' };
      if (a.status !== 'started') return { error: 'You already handed in this quiz.' };
      const z = d.quizzes.find((x) => x.id === a.quiz_id);
      const given = p.p_answers && typeof p.p_answers === 'object' ? p.p_answers : {};
      const answers: Record<string, any> = {};
      const marks: Record<string, number> = {};
      for (const q of qs(z.id)) {
        const v = given[q.id];
        if (q.kind === 'mc') {
          if (Number.isInteger(v) && v >= 0 && v < q.choices.length) {
            answers[q.id] = v;
            marks[q.id] = String(v) === q.answer ? q.points : 0;
          } else marks[q.id] = 0;
        } else if (typeof v === 'string' && v.trim()) answers[q.id] = v.trim().slice(0, 2000);
        else marks[q.id] = 0;
      }
      const t = total(z.id, marks);
      Object.assign(a, {
        answers,
        marks,
        submitted_at: now(),
        late:
          (z.time_limit != null && Date.now() > Date.parse(a.started_at) + (z.time_limit + 2) * 60000) ||
          (!!z.closes_at && Date.now() > Date.parse(z.closes_at) + 120000),
        status: t == null ? 'submitted' : 'graded',
        graded_at: t == null ? null : now(),
        score: t ?? 0,
      });
      await save(d);
      return myResult(z.id);
    }
    case 'quiz_my_result':
      role('student');
      return myResult(p.p_quiz);
    case 'quiz_results': {
      role('teacher');
      const z = mine(p.p_quiz);
      if (!z) return { error: 'Quiz not found.' };
      const ids = [
        ...new Set([
          ...d.roster
            .filter(
              (x) =>
                x.status === 'active' &&
                d.klasses.some(
                  (k) => k.id === x.class_id && k.teacher_id === me.id && (z.class_ids == null || z.class_ids.includes(k.id))
                )
            )
            .map((x) => x.student_id),
          ...d.attempts.filter((a) => a.quiz_id === z.id).map((a) => a.student_id),
        ]),
      ];
      const order: Record<string, number> = { submitted: 0, graded: 1, started: 2, not_started: 3 };
      const rows = ids
        .map((id) => {
          const a = d.attempts.find((x) => x.quiz_id === z.id && x.student_id === id);
          const pp = person(id);
          return (
            pp && {
              ...pp,
              attempt: a?.id ?? null,
              status: a?.status ?? 'not_started',
              score: a?.status === 'graded' ? a.score : null,
              submittedAt: a?.submitted_at ?? null,
              late: a?.late ?? null,
            }
          );
        })
        .filter(Boolean)
        .sort((x: any, y: any) => order[x.status] - order[y.status] || x.name.localeCompare(y.name));
      return out({ id: z.id, title: z.title, published: z.published, scoreMode: mode(z), maxScore: pts(z.id), rows });
    }
    case 'quiz_attempt_detail': {
      role('teacher');
      const a = d.attempts.find((x) => x.id === p.p_attempt && mine(x.quiz_id));
      return a ? out(detail(a)) : { error: 'Quiz not found.' };
    }
    case 'quiz_grade': {
      role('teacher');
      const a = d.attempts.find((x) => x.id === p.p_attempt && mine(x.quiz_id));
      if (!a) return { error: 'Quiz not found.' };
      if (a.status === 'started') return { error: 'This student has not handed in the quiz yet.' };
      const m = { ...a.marks };
      for (const q of qs(a.quiz_id)) {
        const v = p.p_marks?.[q.id];
        if (v == null) continue;
        if (!Number.isInteger(v) || v < 0 || v > q.points) fail(`Points for a question must be 0 to ${q.points}.`);
        m[q.id] = v;
      }
      const t = total(a.quiz_id, m);
      Object.assign(a, {
        marks: m,
        feedback: String(p.p_feedback || '').trim().slice(0, 1000),
        status: t == null ? 'submitted' : 'graded',
        graded_at: t == null ? null : now(),
        score: t ?? 0,
      });
      return out(detail(a));
    }
    case 'quiz_reset_attempt':
      role('teacher');
      d.attempts = d.attempts.filter((a) => !(a.id === p.p_attempt && mine(a.quiz_id)));
      return out({ ok: true });
    case 'admin_role_changed':
      if (p.p_role === 'teacher') {
        d.roster = d.roster.filter((x) => x.student_id !== p.p_user);
        d.attempts = d.attempts.filter((a) => !(a.student_id === p.p_user && a.status === 'started'));
      } else {
        d.quizzes.forEach((z) => {
          if (z.teacher_id === p.p_user) z.published = false;
        });
      }
      return out({ ok: true });
    default:
      fail('Unknown action');
  }
}
