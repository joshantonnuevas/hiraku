// Teacher quizzes: classes, quiz builder with PDF import, taking quizzes, results and grading.
// Teachers are set by the site admin in Supabase (profiles.role). Everything else goes through be.quiz(fn, params),
// which calls the database functions in 2026-12-09-teacher-quizzes.sql (or their demo copies in quiz-demo.js).

import { openDateTimePicker, closeDateTimePicker, formatDateTime } from './datetime-picker.js';

export function initQuizzes(ctx) {
  const { app, $, $$, t, esc, icon, toast, modal, go, topbar, avatar, locale, setCleanup } = ctx;
  const be = () => ctx.be();
  const me = () => ctx.me();
  const call = (fn, params) => be().quiz(fn, params);
  const isTeacher = () => me()?.role === 'teacher';
  const LETTERS = 'ABCDEF';
  const person = (p) => ({ avatar: p.avatar, username: p.username || '?', displayName: p.name || p.username || '?' });
  const when = (iso) => (iso ? new Date(iso).toLocaleString(locale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
  const still = (hash) => location.hash === hash;
  // <input type=datetime-local> works in local time; the server stores an exact moment.
  const toLocalInput = (iso) => { if (!iso) return ''; const d = new Date(iso); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
  const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);
  const deadlinePill = (q) => (q.closesAt ? (q.closed ? pill('bad', t('Closed')) : pill('', t('Due {when}', { when: when(q.closesAt) }))) : '');
  const meta = (q) => [t(q.questions === 1 ? '{n} Question' : '{n} Questions', { n: q.questions }), t(q.points === 1 ? '{n} Point' : '{n} Points', { n: q.points }), q.timeLimit ? t('{n} Min', { n: q.timeLimit }) : t('No Time Limit')].join(' · ');
  const loading = (active) => { app.innerHTML = `${topbar(active)}<main class="page quiz-page"><div class="panel quiz-loading"><span class="spinner"></span>${t('Loading…')}</div></main>`; };
  const failed = (e, back = '#/quizzes') => {
    app.querySelector('main').innerHTML = `<div class="panel quiz-empty"><h2>${t('Something Went Wrong')}</h2><p class="muted">${esc(tr(e.message))}</p><a class="btn ghost" href="${back}">${t('Back to Quizzes')}</a></div>`;
  };
  // Server messages that carry a number ("Question 3: ...") are translated by their pattern.
  const tr = (m) => { let x; if ((x = /^Question (\d+): (.*)$/.exec(m))) return t('Question {n}: ' + x[2], { n: x[1] }); if ((x = /^Points for a question must be 0 to (\d+)\.$/.exec(m))) return t('Points for a question must be 0 to {n}.', { n: x[1] }); return t(m); };
  const busy = async (btn, fn) => { if (btn) btn.disabled = true; try { return await fn(); } catch (e) { toast(tr(e.message), 'bad'); return undefined; } finally { if (btn) btn.disabled = false; } };
  const pill = (cls, text) => `<span class="q-pill ${cls}">${text}</span>`;
  const multiline = (s) => `<span class="pre">${esc(s)}</span>`;

  // ------------------------------------------------------------------ PDF import (shared by the list and the editor)
  let pendingImport = null;
  async function readPdf(file) {
    const { pdfText, parseQuiz } = await import('./quiz-pdf.js');
    return parseQuiz(await pdfText(file));
  }
  function pdfInput(id) { return `<label class="btn ghost" for="${id}">${icon('upload')}${t('Import PDF')}<input type="file" id="${id}" accept="application/pdf,.pdf" hidden></label>`; }
  function bindPdf(id, onParsed) {
    const input = $('#' + id); if (!input) return;
    input.onchange = async () => {
      const file = input.files[0]; input.value = ''; if (!file) return;
      const label = input.closest('label'); label.classList.add('loading');
      try { onParsed(await readPdf(file)); } catch (e) { toast(tr(e.message), 'bad'); } finally { label.classList.remove('loading'); }
    };
  }
  const problemText = (p) => t(p.msg, { x: esc(p.x) });

  // ------------------------------------------------------------------ list page
  async function renderList() {
    loading('quizzes');
    let data;
    try { data = await call('quiz_list'); } catch (e) { if (still('#/quizzes')) failed(e, '#/home'); return; }
    if (!still('#/quizzes')) return;
    if (data.role === 'teacher') return teacherList(data);
    return studentList(data);
  }

  async function teacherList(data) {
    const main = app.querySelector('main');
    main.innerHTML = `
      <section class="panel quiz-head">
        <div><h1>${t('Quizzes')}</h1><p class="muted">${t('Build quizzes, run your classes and grade answers.')}</p></div>
        <div class="quiz-head-actions">${pdfInput('pdfList')}<a class="btn primary" href="#/quiz-edit/new">${icon('plus')}${t('New Quiz')}</a></div>
      </section>
      <section class="quiz-grid">
        <div class="panel">
          <div class="panel-head"><h2>${t('Your Quizzes')}</h2><span class="muted small">${data.quizzes.length}</span></div>
          ${data.quizzes.length ? `<ul class="quiz-list">${data.quizzes.map((q) => `<li>
            <div class="ql-main"><strong>${esc(q.title)}</strong><span class="muted small">${meta(q)}</span>
              <span class="ql-pills">${q.published ? (q.closed ? '' : pill('live', t('Published'))) : pill('draft', t('Draft'))}${deadlinePill(q)}${q.classIds ? pill('', q.classNames.length ? esc(q.classNames.join(', ')) : t('No Class')) : ''}${q.toGrade ? pill('warn', t('{n} To Grade', { n: q.toGrade })) : ''}${q.submitted ? pill('', t('{n} Handed In', { n: q.submitted })) : ''}</span></div>
            <div class="ql-actions"><a class="btn ghost sm" href="#/quiz-edit/${q.id}">${t('Edit')}</a><a class="btn ${q.toGrade ? 'primary' : 'ghost'} sm" href="#/quiz-results/${q.id}">${t('Results')}</a></div>
          </li>`).join('')}</ul>`
          : `<div class="quiz-empty-inline"><p class="muted">${t('No quizzes yet. Start one from scratch or import a PDF.')}</p></div>`}
        </div>
        <div class="panel class-panel" id="classPanel"><div class="quiz-loading"><span class="spinner"></span>${t('Loading…')}</div></div>
      </section>`;
    bindPdf('pdfList', (parsed) => { pendingImport = parsed; go('#/quiz-edit/new'); });
    let classes, sel = (() => { try { return localStorage.getItem('hiraku-class-sel'); } catch { return null; } })();
    try { classes = (await call('class_list')).classes; } catch (e) { $('#classPanel').innerHTML = `<p class="muted">${esc(tr(e.message))}</p>`; return; }
    if (!still('#/quizzes')) return;
    const reload = async (pick) => { const r = await call('class_list').catch(() => null); if (r && still('#/quizzes')) { classes = r.classes; if (pick) sel = pick; draw(); } };
    const draw = () => {
      if (!classes.some((c) => c.id === sel)) sel = classes[0].id;
      try { localStorage.setItem('hiraku-class-sel', sel); } catch {}
      const cls = classes.find((c) => c.id === sel);
      const el = $('#classPanel');
      el.innerHTML = `
        <div class="panel-head"><h2>${t('Your Classes')}</h2><button type="button" class="btn ghost sm" id="newClass">${icon('plus', 16)}${t('New Class')}</button></div>
        ${classes.length > 1 ? `<div class="class-tabs" role="tablist">${classes.map((c) => `<button type="button" role="tab" data-class="${c.id}" aria-selected="${c.id === sel}">${esc(c.name)}${c.pending.length ? `<span class="tab-count">${c.pending.length}</span>` : ''}</button>`).join('')}</div>` : ''}
        <div class="class-title"><strong>${esc(cls.name)}</strong><span class="muted small">${t(cls.students.length === 1 ? '{n} Student' : '{n} Students', { n: cls.students.length })}</span>
          <span class="class-title-btns"><button type="button" class="link-btn" id="renameClass">${t('Rename')}</button>${classes.length > 1 ? `<button type="button" class="link-btn danger" id="deleteClass">${t('Delete')}</button>` : ''}</span></div>
        <div class="class-code">
          <div><span class="muted small">${t('Class Code')}</span><strong id="classCode">${esc(cls.code)}</strong></div>
          <button type="button" class="btn ghost sm" id="copyCode">${icon('copy', 16)}${t('Copy')}</button>
          <button type="button" class="btn ghost sm" id="newCode" data-tip="${t('Make a new code. The old one stops working.')}">${icon('refresh', 16)}${t('New Code')}</button>
        </div>
        <label class="check-row approve-row"><span><strong>${t('Approve Students Before They Join')}</strong><small class="muted">${t(cls.needsApproval ? 'Students who enter the code wait until you approve them.' : 'Anyone with the code joins right away.')}</small></span><span class="switch"><input type="checkbox" role="switch" id="needsApproval" ${cls.needsApproval ? 'checked' : ''}><span class="switch-track" aria-hidden="true"></span></span></label>
        ${cls.pending.length ? `<h3 class="class-sub">${t('Waiting for Approval')} <span class="tab-count">${cls.pending.length}</span></h3>
          <ul class="people pending">${cls.pending.map((s) => `<li>${avatar(person(s), 'sm')}<div><strong>${esc(s.name)}</strong><span class="muted small">@${esc(s.username)}</span></div>
            <button type="button" class="btn ghost sm" data-decline="${s.id}" data-name="${esc(s.name)}">${t('Decline')}</button><button type="button" class="btn primary sm" data-approve="${s.id}">${t('Approve')}</button></li>`).join('')}</ul>` : ''}
        <form class="inline-form" id="addStudent">
          <input name="u" required maxlength="21" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="${t("Enter a student's username")}" aria-label="${t('Username')}">
          <button class="btn primary">${t('Add')}</button>
        </form>
        ${cls.students.length ? `<ul class="people">${cls.students.map((s) => `<li>${avatar(person(s), 'sm')}<div><strong>${esc(s.name)}</strong><span class="muted small">@${esc(s.username)}</span></div>
          <button type="button" class="link-btn" data-remove="${s.id}" data-name="${esc(s.name)}">${t('Remove')}</button></li>`).join('')}</ul>`
        : `<p class="muted small class-none">${t('No students yet. Share the class code or add them by username.')}</p>`}`;
      $$('[data-class]', el).forEach((b) => b.onclick = () => { sel = b.dataset.class; draw(); });
      $('#newClass').onclick = async (e) => {
        const name = await modal({ title: t('New Class'), confirm: t('Create'), field: { label: t('Class Name'), placeholder: t('Enter a class name'), maxlength: 60 } });
        if (!name) return;
        const r = await busy(e.currentTarget, () => call('class_create', { p_name: name })); if (r) { toast(t('Class created.'), 'good'); reload(r.id); }
      };
      $('#renameClass').onclick = async (e) => {
        const name = await modal({ title: t('Rename Class'), confirm: t('Save'), field: { label: t('Class Name'), value: cls.name, maxlength: 60 } });
        if (!name || name === cls.name) return;
        const r = await busy(e.currentTarget, () => call('class_update', { p_class: cls.id, p_name: name, p_needs_approval: null })); if (r) reload();
      };
      $('#deleteClass')?.addEventListener('click', async (e) => {
        if (!await modal({ title: t('Delete {name}?', { name: cls.name }), text: t('Its students leave this class and its code stops working. Answers they handed in are kept.'), confirm: t('Delete'), danger: true })) return;
        if (await busy(e.currentTarget, () => call('class_delete', { p_class: cls.id }))) { toast(t('Class deleted.')); reload(); }
      });
      $('#copyCode').onclick = async () => {
        try { await navigator.clipboard.writeText(cls.code); toast(t('Class code copied.')); } catch { toast(cls.code); }
      };
      $('#newCode').onclick = async (e) => {
        if (!await modal({ title: t('Make a New Code?'), text: t('Students who already joined stay in your class. The old code stops working.'), confirm: t('New Code') })) return;
        const r = await busy(e.currentTarget, () => call('class_new_code', { p_class: cls.id })); if (r) { cls.code = r.code; draw(); }
      };
      $('#needsApproval').onchange = async (e) => {
        const on = e.target.checked; e.target.disabled = true;
        const r = await busy(null, () => call('class_update', { p_class: cls.id, p_name: null, p_needs_approval: on }));
        if (r) { Object.assign(cls, r); toast(t(on ? 'New students now wait for your approval.' : 'Anyone with the code now joins right away.')); }
        draw();
      };
      $$('[data-approve]', el).forEach((b) => b.onclick = async () => { const r = await busy(b, () => call('class_approve', { p_class: cls.id, p_student: b.dataset.approve, p_ok: true })); if (r) { Object.assign(cls, r); draw(); } });
      $$('[data-decline]', el).forEach((b) => b.onclick = async () => {
        if (!await modal({ title: t('Decline {name}?', { name: b.dataset.name }), text: t('They will not join this class. They can ask again with the code.'), confirm: t('Decline'), danger: true })) return;
        const r = await busy(b, () => call('class_approve', { p_class: cls.id, p_student: b.dataset.decline, p_ok: false })); if (r) { Object.assign(cls, r); draw(); }
      });
      $('#addStudent').onsubmit = async (e) => {
        e.preventDefault();
        const r = await busy(e.target.querySelector('button'), () => call('class_add_student', { p_class: cls.id, p_username: e.target.u.value }));
        if (!r) return;
        toast(t('{name} was added to {class}.', { name: r.name, class: cls.name }));
        reload();
      };
      $$('[data-remove]', el).forEach((b) => b.onclick = async () => {
        if (!await modal({ title: t('Remove {name}?', { name: b.dataset.name }), text: t('They will no longer see quizzes for this class. Answers they already handed in are kept.'), confirm: t('Remove'), danger: true })) return;
        if (await busy(b, () => call('class_remove_student', { p_class: cls.id, p_student: b.dataset.remove }))) { cls.students = cls.students.filter((x) => x.id !== b.dataset.remove); draw(); }
      });
    };
    draw();
  }

  function studentList(data) {
    const main = app.querySelector('main');
    const row = (q) => {
      let side;
      if (q.status === 'graded') side = `<span class="ql-score">${q.score}<small>/ ${q.points}</small></span><a class="btn ghost sm" href="#/quiz-result/${q.id}">${t('View Result')}</a>`;
      else if (q.status === 'submitted') side = `${pill('warn', t(q.hidden ? 'Score Not Released Yet' : 'Waiting for Grade'))}<a class="btn ghost sm" href="#/quiz-result/${q.id}">${t('View')}</a>`;
      else if (q.closed && q.status !== 'started') side = pill('bad', t('Closed'));
      else if (q.status === 'started') side = `<a class="btn primary sm" href="#/quiz/${q.id}">${t('Continue')}</a>`;
      else side = `<a class="btn primary sm" href="#/quiz/${q.id}">${t('Start Quiz')}</a>`;
      return `<li><div class="ql-main"><strong>${esc(q.title)}</strong><span class="muted small">${t('From {name}', { name: esc(q.teacher) })} · ${meta(q)}</span>${q.closesAt && !q.closed && q.status !== 'submitted' && q.status !== 'graded' ? `<span class="ql-pills">${deadlinePill(q)}</span>` : ''}${q.description ? `<span class="ql-desc small">${esc(q.description)}</span>` : ''}</div><div class="ql-actions">${side}</div></li>`;
    };
    main.innerHTML = `
      <section class="panel quiz-head">
        <div><h1>${t('Quizzes')}</h1><p class="muted">${t('Quizzes and exams from your teachers.')}</p></div>
      </section>
      <section class="quiz-grid">
        <div class="panel">
          <div class="panel-head"><h2>${t('Your Quizzes')}</h2><span class="muted small">${data.quizzes.length}</span></div>
          ${data.quizzes.length ? `<ul class="quiz-list">${data.quizzes.map(row).join('')}</ul>`
          : `<div class="quiz-empty-inline"><p class="muted">${t(data.classes.length ? 'No quizzes yet. New ones from your teacher show up here.' : 'Join a class with the code from your teacher to see their quizzes.')}</p></div>`}
        </div>
        <div class="panel class-panel">
          <div class="panel-head"><h2>${t('Join a Class')}</h2></div>
          <form class="inline-form" id="joinClass">
            <input name="code" required maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="${t('Enter your class code')}" aria-label="${t('Class Code')}">
            <button class="btn primary">${t('Join')}</button>
          </form>
          <h3 class="class-sub">${t('Your Classes')}</h3>
          ${data.classes.length ? `<ul class="people">${data.classes.map((c) => `<li>${avatar(person(c.teacher), 'sm')}<div><strong>${esc(c.name)}</strong><span class="muted small">${esc(c.teacher.name)}</span>${c.pending ? `<span class="class-wait">${pill('warn', t('Waiting for Approval'))}</span>` : ''}</div>
            <button type="button" class="link-btn" data-leave="${c.id}" data-pending="${c.pending}" data-name="${esc(c.name)}">${t(c.pending ? 'Cancel' : 'Leave')}</button></li>`).join('')}</ul>`
          : `<p class="muted small class-none">${t('You have not joined a class yet.')}</p>`}
        </div>
      </section>`;
    $('#joinClass').onsubmit = async (e) => {
      e.preventDefault();
      const r = await busy(e.target.querySelector('button'), () => call('class_join', { p_code: e.target.code.value }));
      if (r) { toast(r.pending ? t('Request sent. You will see quizzes from {class} once {name} approves you.', { class: r.className, name: r.name }) : t('You joined {class} with {name}.', { class: r.className, name: r.name }), 'good'); renderList(); }
    };
    $$('[data-leave]').forEach((b) => b.onclick = async () => {
      const pending = b.dataset.pending === 'true';
      if (!await modal(pending ? { title: t('Cancel your request?'), text: t('You can ask again with the class code.'), confirm: t('Cancel Request'), danger: true }
        : { title: t('Leave {name}?', { name: b.dataset.name }), text: t('You will no longer see quizzes for this class.'), confirm: t('Leave'), danger: true })) return;
      if (await busy(b, () => call('class_leave', { p_class: b.dataset.leave }))) renderList();
    });
  }

  // ------------------------------------------------------------------ editor
  const blankQ = (kind) => ({ kind, prompt: '', choices: kind === 'mc' ? ['', '', '', ''] : [], answer: '', points: 1, problems: [] });
  async function renderEditor(id) {
    const hash = location.hash;
    if (!isTeacher()) return go('#/quizzes');
    loading('quizzes');
    let draft;
    if (id === 'new') draft = { id: null, title: '', description: '', timeLimit: '', closesAt: '', published: false, scoreMode: 'instant', classIds: null, savedClasses: null, locked: false, questions: [] };
    else {
      try { const q = await call('quiz_get', { p_quiz: id }); draft = { ...q, classIds: q.classIds ?? null, savedClasses: q.classIds ?? null, scoreMode: q.scoreMode || 'instant', savedMode: q.scoreMode || 'instant', timeLimit: q.timeLimit ?? '', closesAt: toLocalInput(q.closesAt), questions: q.questions.map((x) => ({ ...x, choices: [...x.choices], problems: [] })) }; }
      catch (e) { if (still(hash)) failed(e); return; }
      if (!still(hash)) return;
    }
    const myClasses = (await call('class_list').catch(() => null))?.classes || [];
    if (!still(hash)) return;
    let issues = [];
    let dirty = false;
    const take = (parsed) => {
      const { quiz, errors } = parsed;
      if (!draft.title) draft.title = quiz.title;
      if (!draft.description) draft.description = quiz.description;
      if (draft.timeLimit === '' && quiz.timeLimit) draft.timeLimit = quiz.timeLimit;
      const start = draft.questions.length;
      draft.questions.push(...quiz.questions.map((q) => ({ kind: q.kind, prompt: q.prompt, choices: q.choices, answer: q.answer, points: q.points, problems: q.problems })));
      issues = errors.map((er) => ({ ...er, at: er.n ? start + quiz.questions.findIndex((q) => q.number === er.n) : -1 }));
      dirty = true;
      toast(t(quiz.questions.length === 1 ? 'Imported {n} question.' : 'Imported {n} questions.', { n: quiz.questions.length }), errors.length ? 'info' : 'good');
    };
    if (id === 'new' && pendingImport) { take(pendingImport); pendingImport = null; }
    if (id === 'new' && !draft.questions.length) draft.questions.push(blankQ('mc'));
    const warn = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
    addEventListener('beforeunload', warn);
    setCleanup(() => { removeEventListener('beforeunload', warn); closeDateTimePicker(); });

    const qCard = (q, i) => {
      return `<section class="panel q-edit ${q.problems?.length ? 'has-problem' : ''}" data-i="${i}">
        <div class="q-edit-head">
          <strong class="q-num">${t('Question {n}', { n: i + 1 })}</strong>
          <div class="seg small q-kind"><button type="button" data-kind="mc" aria-pressed="${q.kind === 'mc'}">${t('Multiple Choice')}</button><button type="button" data-kind="open" aria-pressed="${q.kind === 'open'}">${t('Open-Ended')}</button></div>
          <label class="q-points"><span>${t('Points')}</span><input type="number" inputmode="numeric" min="1" max="100" data-f="points" value="${esc(q.points)}"></label>
          <div class="q-tools">
            <button type="button" class="icon-btn" data-move="-1" aria-label="${t('Move Up')}" data-tip="${t('Move Up')}" ${i === 0 ? 'disabled' : ''}>${icon('up', 16)}</button>
            <button type="button" class="icon-btn" data-move="1" aria-label="${t('Move Down')}" data-tip="${t('Move Down')}" ${i === draft.questions.length - 1 ? 'disabled' : ''}>${icon('down', 16)}</button>
            <button type="button" class="icon-btn" data-del aria-label="${t('Delete Question')}" data-tip="${t('Delete Question')}">${icon('trash', 16)}</button>
          </div>
        </div>
        ${q.problems?.length ? `<p class="q-problem">${icon('alert', 16)}${q.problems.map(problemText).join(' · ')}</p>` : ''}
        <label class="field"><span>${t('Question')}</span><textarea rows="2" data-f="prompt" maxlength="2000" placeholder="${t('Enter your question')}">${esc(q.prompt)}</textarea></label>
        ${q.kind === 'mc' ? `<div class="choices-edit" role="radiogroup" aria-label="${t('Correct Answer')}">
            <span class="field-label">${t('Choices')} <em>${t('Tap the letter of the correct answer.')}</em></span>
            ${q.choices.map((c, ci) => `<div class="choice-edit ${String(ci) === String(q.answer) ? 'correct' : ''}">
              <button type="button" class="choice-key" data-correct="${ci}" role="radio" aria-checked="${String(ci) === String(q.answer)}" aria-label="${t('Mark {x} as correct', { x: LETTERS[ci] })}">${String(ci) === String(q.answer) ? icon('check', 16) : LETTERS[ci]}</button>
              <input data-choice="${ci}" value="${esc(c)}" maxlength="500" placeholder="${t('Enter choice {x}', { x: LETTERS[ci] })}">
              <button type="button" class="icon-btn" data-rmchoice="${ci}" aria-label="${t('Remove Choice')}" ${q.choices.length <= 2 ? 'disabled' : ''}>${icon('x', 15)}</button>
            </div>`).join('')}
            ${q.choices.length < 6 ? `<button type="button" class="link-btn add-choice" data-addchoice>${icon('plus', 15)}${t('Add Choice')}</button>` : ''}
          </div>`
        : `<label class="field"><span>${t('Model Answer')} <em>${t('Optional. Only you see it while grading.')}</em></span><textarea rows="2" data-f="answer" maxlength="2000" placeholder="${t('Enter a model answer')}">${esc(q.answer)}</textarea></label>`}
      </section>`;
    };

    const total = () => draft.questions.reduce((a, q) => a + (Number(q.points) || 0), 0);
    const draw = () => {
      const main = app.querySelector('main');
      const keep = window.scrollY;
      main.innerHTML = `
        <section class="panel quiz-head">
          <div><a class="back-link" href="#/quizzes">${icon('back', 16)}${t('Quizzes')}</a><h1>${t(id === 'new' ? 'New Quiz' : 'Edit Quiz')}</h1></div>
          <div class="quiz-head-actions">${pdfInput('pdfEdit')}${draft.id ? `<button type="button" class="btn ghost" id="delQuiz">${icon('trash')}${t('Delete')}</button>` : ''}</div>
        </section>
        ${draft.locked ? `<p class="q-note">${icon('alert', 16)}${t('Students have already answered this quiz. You can still change anything, and their scores update when you save.')}</p>` : ''}
        ${issues.length ? `<section class="panel q-issues"><div class="panel-head"><h2>${t(issues.length === 1 ? 'The PDF Had {n} Problem' : 'The PDF Had {n} Problems', { n: issues.length })}</h2><button type="button" class="link-btn" id="hideIssues">${t('Hide')}</button></div>
          <ul>${issues.map((p) => `<li>${p.at >= 0 ? `<a href="#" data-goto="${p.at}">${t('Question {n}', { n: p.n })}</a>: ` : ''}${problemText(p)}</li>`).join('')}</ul>
          <p class="muted small">${t('Fix them below, or fix the PDF and import it again.')}</p></section>` : ''}
        <section class="panel quiz-info">
          <label class="field"><span>${t('Title')}</span><input data-top="title" maxlength="120" value="${esc(draft.title)}" placeholder="${t('Enter your quiz title')}"></label>
          <div class="quiz-info-row">
            <label class="field"><span>${t('Description')} <em>${t('Optional')}</em></span><input data-top="description" maxlength="500" value="${esc(draft.description)}" placeholder="${t('Enter your instructions for students')}"></label>
            <label class="field"><span>${t('Time Limit')} <em>${t('Minutes')}</em></span><input data-top="timeLimit" type="number" inputmode="numeric" min="1" max="300" value="${esc(draft.timeLimit)}" placeholder="${t('No Limit')}"></label>
            <div class="field"><span id="dlLabel">${t('Deadline')} <em>${t('Optional')}</em></span><span class="deadline-wrap"><button type="button" class="dt-field${draft.closesAt ? ' has-value' : ' empty'}" id="deadlineBtn" aria-haspopup="dialog" aria-expanded="false" aria-labelledby="dlLabel deadlineBtn">${icon('calendar', 18)}<span>${draft.closesAt ? esc(formatDateTime(draft.closesAt, locale())) : t('No Deadline')}</span></button>${draft.closesAt ? `<button type="button" class="icon-btn" id="clearDeadline" aria-label="${t('Remove Deadline')}" data-tip="${t('Remove Deadline')}">${icon('x', 15)}</button>` : ''}</span></div>
          </div>
          ${myClasses.length > 1 || draft.classIds ? `<div class="class-pick"><span class="field-label">${t('Give This Quiz To')}</span>
            <div class="chips" role="group" aria-label="${t('Give This Quiz To')}"><button type="button" class="chip-btn" data-pick="all" aria-pressed="${!draft.classIds}">${t('All My Classes')}</button>${myClasses.map((c) => `<button type="button" class="chip-btn" data-pick="${c.id}" aria-pressed="${!!draft.classIds?.includes(c.id)}">${esc(c.name)}</button>`).join('')}</div></div>` : ''}
          <div class="score-mode"><span class="field-label">${t('Show Students Their Score')}</span>
            <div class="seg small" role="group" aria-label="${t('Show Students Their Score')}"><button type="button" data-mode="instant" aria-pressed="${draft.scoreMode === 'instant'}">${t('Right Away')}</button><button type="button" data-mode="release" aria-pressed="${draft.scoreMode !== 'instant'}">${t('When I Release')}</button></div>
            ${draft.scoreMode !== 'instant' ? `<span class="muted small">${t(draft.scoreMode === 'released' ? 'Scores are released. You can hide them again from Results.' : 'Students see only that they handed in. Release scores from Results.')}</span>` : ''}</div>
        </section>
        <div class="q-list">${draft.questions.map(qCard).join('')}</div>
        ${`<div class="q-add"><button type="button" class="btn ghost" data-add="mc">${icon('plus')}${t('Add Multiple Choice')}</button><button type="button" class="btn ghost" data-add="open">${icon('plus')}${t('Add Open-Ended')}</button></div>`}
        <div class="quiz-bar"><span class="muted"><strong id="qCount">${draft.questions.length}</strong> ${t(draft.questions.length === 1 ? 'Question' : 'Questions')} · <strong id="qTotal">${total()}</strong> ${t('Points')}</span>
          <span class="quiz-bar-btns">${draft.published ? `<button type="button" class="btn ghost" id="saveClose">${t('Close Quiz')}</button><button type="button" class="btn primary" id="saveOnly">${t('Save')}</button>`
          : `<button type="button" class="btn ghost" id="saveOnly">${t('Save Draft')}</button><button type="button" class="btn primary" id="savePub">${t('Save and Publish')}</button>`}</span></div>`;
      window.scrollTo(0, keep);
      bind();
    };

    const bind = () => {
      const main = app.querySelector('main');
      bindPdf('pdfEdit', (parsed) => {
        // A blank starter question is replaced instead of kept above the imported ones.
        if (draft.questions.length === 1 && !draft.questions[0].prompt.trim()) draft.questions = [];
        take(parsed); draw();
      });
      $('#hideIssues')?.addEventListener('click', () => { issues = []; draw(); });
      $('#clearDeadline')?.addEventListener('click', () => { draft.closesAt = ''; dirty = true; draw(); });
      $('#deadlineBtn').onclick = (e) => openDateTimePicker({ anchor: e.currentTarget, value: draft.closesAt, t, locale: locale(), icon,
        onPick: (v) => { draft.closesAt = v; dirty = true; draw(); $('#deadlineBtn')?.focus({ preventScroll: true }); } });
      $$('[data-goto]').forEach((a) => a.onclick = (e) => { e.preventDefault(); $(`.q-edit[data-i="${a.dataset.goto}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
      main.onchange = (e) => { const el = e.target; if (el.dataset.top === 'closesAt') { draft.closesAt = el.value; dirty = true; draw(); } };
      main.oninput = (e) => {
        const el = e.target; dirty = true;
        if (el.dataset.top) { draft[el.dataset.top] = el.value; return; }
        const card = el.closest('.q-edit'); if (!card) return; const q = draft.questions[+card.dataset.i];
        if (el.dataset.f) q[el.dataset.f] = el.dataset.f === 'points' ? el.value : el.value;
        if (el.dataset.choice) q.choices[+el.dataset.choice] = el.value;
        if (el.dataset.f === 'points') $('#qTotal').textContent = total();
      };
      main.onclick = async (e) => {
        const b = e.target.closest('button'); if (!b || b.disabled) return;
        const card = b.closest('.q-edit'); const i = card ? +card.dataset.i : -1; const q = draft.questions[i];
        if (b.dataset.kind && q && q.kind !== b.dataset.kind) {
          q.kind = b.dataset.kind; q.answer = '';
          if (q.kind === 'mc' && q.choices.length < 2) q.choices = ['', '', '', ''];
          if (q.kind === 'open') q.choices = [];
          q.problems = []; dirty = true; draw();
        } else if (b.dataset.correct != null) { q.answer = b.dataset.correct; q.problems = q.problems.filter((p) => !/ANSWER/.test(p.msg)); dirty = true; draw(); }
        else if (b.dataset.rmchoice != null) { const ci = +b.dataset.rmchoice; q.choices.splice(ci, 1); if (q.answer !== '') { const a = +q.answer; q.answer = a === ci ? '' : String(a > ci ? a - 1 : a); } dirty = true; draw(); }
        else if (b.hasAttribute('data-addchoice')) { q.choices.push(''); dirty = true; draw(); $(`.q-edit[data-i="${i}"] [data-choice="${q.choices.length - 1}"]`)?.focus(); }
        else if (b.dataset.move) { const j = i + +b.dataset.move; [draft.questions[i], draft.questions[j]] = [draft.questions[j], draft.questions[i]]; dirty = true; draw(); }
        else if (b.hasAttribute('data-del')) {
          if (q.prompt.trim() && !await modal({ title: t('Delete Question {n}?', { n: i + 1 }), text: t('This question will be removed from the quiz.'), confirm: t('Delete'), danger: true })) return;
          draft.questions.splice(i, 1); dirty = true; draw();
        } else if (b.dataset.pick) {
          if (b.dataset.pick === 'all') draft.classIds = null;
          else { const set = new Set(draft.classIds || []); set.has(b.dataset.pick) ? set.delete(b.dataset.pick) : set.add(b.dataset.pick); draft.classIds = set.size ? [...set] : null; }
          dirty = true; draw();
        } else if (b.dataset.mode) {
          const m = b.dataset.mode === 'instant' ? 'instant' : draft.savedMode && draft.savedMode !== 'instant' ? draft.savedMode : 'hidden';
          if (m !== draft.scoreMode) { draft.scoreMode = m; dirty = true; draw(); }
        } else if (b.dataset.add) {
          draft.questions.push(blankQ(b.dataset.add)); dirty = true; draw();
          $(`.q-edit[data-i="${draft.questions.length - 1}"] textarea`)?.focus();
        } else if (b.id === 'saveOnly') save(b, null);
        else if (b.id === 'savePub') save(b, true);
        else if (b.id === 'saveClose') save(b, false);
        else if (b.id === 'delQuiz') {
          if (!await modal({ title: t('Delete this quiz?'), text: t('The quiz and every answer to it will be deleted. This cannot be undone.'), confirm: t('Delete'), danger: true })) return;
          if (await busy(b, () => call('quiz_delete', { p_quiz: draft.id }))) { dirty = false; toast(t('Quiz deleted.')); go('#/quizzes'); }
        }
      };
    };

    // Same checks as the server, shown on the question before anything is sent.
    const check = () => {
      if (!draft.title.trim()) return t('Give the quiz a title.');
      if (draft.timeLimit !== '' && !(/^\d{1,3}$/.test(String(draft.timeLimit)) && +draft.timeLimit >= 1 && +draft.timeLimit <= 300)) return t('The time limit must be 1 to 300 minutes.');
      if (!draft.questions.length) return t('Add at least one question.');
      for (const [i, q] of draft.questions.entries()) {
        const n = i + 1;
        if (!q.prompt.trim()) return [i, t('Question {n}: the question is empty.', { n })];
        if (!(/^\d{1,3}$/.test(String(q.points)) && +q.points >= 1 && +q.points <= 100)) return [i, t('Question {n}: points must be 1 to 100.', { n })];
        if (q.kind === 'mc') {
          if (q.choices.some((c) => !c.trim())) return [i, t('Question {n}: every choice needs text.', { n })];
          if (q.answer === '' || +q.answer >= q.choices.length) return [i, t('Question {n}: pick the correct choice.', { n })];
        }
      }
      return null;
    };
    const save = async (btn, publish) => {
      const bad = check();
      if (bad) {
        const [i, msg] = Array.isArray(bad) ? bad : [-1, bad];
        toast(msg, 'bad');
        const el = i >= 0 ? $(`.q-edit[data-i="${i}"]`) : $('[data-top="title"]');
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' }); el?.classList.add('shake'); setTimeout(() => el?.classList.remove('shake'), 500);
        return;
      }
      const data = { title: draft.title, description: draft.description, timeLimit: draft.timeLimit === '' ? null : String(draft.timeLimit), closesAt: fromLocalInput(draft.closesAt),
        questions: draft.questions.map((q) => ({ id: q.id || null, kind: q.kind, prompt: q.prompt, choices: q.kind === 'mc' ? q.choices : [], answer: String(q.answer ?? ''), points: Number(q.points) })) };
      const r = await busy(btn, () => call('quiz_save', { p_quiz: draft.id, p_data: data }));
      if (!r) return;
      if (draft.scoreMode !== (draft.savedMode || 'instant') && !await busy(btn, () => call('quiz_set_score_mode', { p_quiz: r.id, p_mode: draft.scoreMode }))) return;
      const sameClasses = JSON.stringify([...(draft.classIds || [])].sort()) === JSON.stringify([...(draft.savedClasses || [])].sort()) && !draft.classIds === !draft.savedClasses;
      if (!sameClasses && !await busy(btn, () => call('quiz_set_classes', { p_quiz: r.id, p_classes: draft.classIds }))) return;
      draft.id = r.id; draft.savedMode = draft.scoreMode; draft.savedClasses = draft.classIds;
      if (publish !== null && !await busy(btn, () => call('quiz_publish', { p_quiz: r.id, p_on: publish }))) return;
      dirty = false;
      toast(t(publish === true ? 'Quiz published. Your students can take it now.' : publish === false ? 'Quiz closed. Students can no longer start it.' : 'Quiz saved.'), 'good');
      go('#/quizzes');
    };
    draw();
  }

  // ------------------------------------------------------------------ taking a quiz (student)
  async function renderTake(id) {
    const hash = location.hash;
    if (isTeacher()) return go('#/quiz-results/' + id);
    loading('quizzes');
    let s;
    try { s = await call('quiz_start', { p_quiz: id }); } catch (e) { if (still(hash)) failed(e); return; }
    if (!still(hash)) return;
    if (s.status !== 'started') return go('#/quiz-result/' + id);
    const KEY = 'hiraku-quiz-' + s.attempt;
    let answers = {}; try { answers = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
    const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(answers)); } catch {} };
    const answered = () => s.questions.filter((q) => (q.kind === 'mc' ? Number.isInteger(answers[q.id]) : String(answers[q.id] || '').trim())).length;
    const pts = s.questions.reduce((a, q) => a + q.points, 0);
    const offset = Date.parse(s.now) - Date.now();
    const end = Math.min(s.timeLimit ? Date.parse(s.startedAt) + s.timeLimit * 60000 : Infinity, s.closesAt ? Date.parse(s.closesAt) : Infinity);
    let handed = false;

    app.querySelector('main').innerHTML = `
      <section class="panel quiz-head take-head">
        <div><a class="back-link" href="#/quizzes">${icon('back', 16)}${t('Quizzes')}</a><h1>${esc(s.title)}</h1>
          <p class="muted">${meta({ questions: s.questions.length, points: pts, timeLimit: s.timeLimit })}${s.closesAt ? ` · ${t('Due {when}', { when: when(s.closesAt) })}` : ''}</p>
          ${s.description ? `<p class="take-desc">${multiline(s.description)}</p>` : ''}</div>
      </section>
      ${s.questions.map((q, i) => `<section class="panel q-take" data-q="${q.id}">
        <p class="q-num">${t('Question {n}', { n: i + 1 })} <span class="muted">· ${t(q.points === 1 ? '{n} Point' : '{n} Points', { n: q.points })}</span></p>
        <p class="q-prompt">${multiline(q.prompt)}</p>
        ${q.kind === 'mc' ? `<div class="q-choices" role="radiogroup">${q.choices.map((c, ci) => `<label class="q-choice"><input type="radio" name="q-${q.id}" value="${ci}" ${answers[q.id] === ci ? 'checked' : ''}><span class="choice-key">${LETTERS[ci]}</span><span class="pre">${esc(c)}</span></label>`).join('')}</div>`
        : `<textarea class="q-open" rows="3" maxlength="2000" placeholder="${t('Enter your answer')}" data-open="${q.id}">${esc(answers[q.id] || '')}</textarea>`}
      </section>`).join('')}
      <div class="quiz-bar"><span class="muted"><strong id="answered">${answered()}</strong> / ${s.questions.length} ${t('Answered')}${Number.isFinite(end) ? ` · <span class="q-timer" id="timer"></span>` : ''}</span>
        <span class="quiz-bar-btns"><button type="button" class="btn primary" id="handIn">${t('Hand In')}</button></span></div>`;

    const main = app.querySelector('main');
    main.onchange = (e) => { const r = e.target.closest('input[type=radio]'); if (!r) return; answers[r.name.slice(2)] = +r.value; keep(); $('#answered').textContent = answered(); };
    main.oninput = (e) => { const ta = e.target.closest('[data-open]'); if (!ta) return; answers[ta.dataset.open] = ta.value; keep(); $('#answered').textContent = answered(); };
    const handIn = async (auto) => {
      if (handed) return; handed = true;
      const btn = $('#handIn'); if (btn) btn.disabled = true;
      try {
        await call('quiz_submit', { p_attempt: s.attempt, p_answers: answers });
        try { localStorage.removeItem(KEY); } catch {}
        toast(t(auto ? 'Time is up. Your answers were handed in.' : 'Handed in. Good work!'), 'good');
        go('#/quiz-result/' + id);
      } catch (e) { handed = false; if (btn) btn.disabled = false; toast(tr(e.message), 'bad'); }
    };
    $('#handIn').onclick = async () => {
      const left = s.questions.length - answered();
      const ok = await modal({ title: t('Hand In Your Answers?'), text: left ? t(left === 1 ? '{n} question is still unanswered. You cannot change your answers after handing in.' : '{n} questions are still unanswered. You cannot change your answers after handing in.', { n: left }) : t('You cannot change your answers after handing in.'), confirm: t('Hand In') });
      if (ok) handIn(false);
    };
    if (Number.isFinite(end)) {
      const tick = () => {
        const ms = end - (Date.now() + offset); const el = $('#timer'); if (!el) return;
        const sec = Math.max(0, Math.ceil(ms / 1000));
        const p2 = (n) => String(n).padStart(2, '0');
        el.textContent = sec >= 86400 ? t('Due {when}', { when: when(new Date(end).toISOString()) })
          : t('{t} left', { t: sec >= 3600 ? `${Math.floor(sec / 3600)}:${p2(Math.floor(sec / 60) % 60)}:${p2(sec % 60)}` : `${Math.floor(sec / 60)}:${p2(sec % 60)}` });
        el.classList.toggle('low', sec <= 60);
        if (ms <= 0) handIn(true);
      };
      tick(); const iv = setInterval(tick, 500);
      setCleanup(() => clearInterval(iv));
    }
  }

  // ------------------------------------------------------------------ a student's result
  const givenText = (q) => {
    if (q.given == null || q.given === '') return `<em class="muted">${t('No answer')}</em>`;
    if (q.kind === 'mc') return `<span class="choice-key sm">${LETTERS[q.given]}</span>${multiline(q.choices[q.given] ?? '')}`;
    return multiline(q.given);
  };
  const markPill = (q) => (q.mark == null ? pill('warn', t('Waiting for Grade')) : pill(q.mark === q.points ? 'good' : q.mark === 0 ? 'bad' : 'part', `${q.mark} / ${q.points}`));
  async function renderResult(id) {
    const hash = location.hash;
    loading('quizzes');
    let r;
    try { r = await call('quiz_my_result', { p_quiz: id }); } catch (e) { if (still(hash)) failed(e); return; }
    if (!still(hash)) return;
    const sofar = r.questions.reduce((a, q) => a + (q.mark ?? 0), 0);
    const waiting = r.questions.filter((q) => q.mark == null).length;
    app.querySelector('main').innerHTML = `
      <section class="panel quiz-head result-head">
        <div><a class="back-link" href="#/quizzes">${icon('back', 16)}${t('Quizzes')}</a><h1>${esc(r.title)}</h1>
          <p class="muted">${t('Handed in {when}', { when: when(r.submittedAt) })}${r.late ? ` · ${t('Late')}` : ''}</p></div>
        <div class="result-score">${r.hidden ? `<strong class="result-wait">${icon('check', 22)}${t('Handed In')}</strong><span class="muted small">${t('Your teacher will release your score later.')}</span>` : r.status === 'graded' ? `<strong>${r.score}<small>/ ${r.maxScore}</small></strong><span class="muted small">${Math.round((r.score / Math.max(1, r.maxScore)) * 100)}%</span>`
          : `<strong>${sofar}<small>/ ${r.maxScore}</small></strong><span class="muted small">${t(waiting === 1 ? 'So far · {n} answer waiting for your teacher' : 'So far · {n} answers waiting for your teacher', { n: waiting })}</span>`}</div>
      </section>
      ${r.feedback ? `<section class="panel q-feedback"><p class="q-num">${t('Feedback From Your Teacher')}</p><p>${multiline(r.feedback)}</p></section>` : ''}
      ${r.questions.map((q, i) => `<section class="panel q-review">
        <div class="q-review-head"><p class="q-num">${t('Question {n}', { n: i + 1 })}</p>${r.hidden ? '' : markPill(q)}</div>
        <p class="q-prompt">${multiline(q.prompt)}</p>
        <div class="q-given"><span class="field-label">${t('Your Answer')}</span><div>${givenText(q)}</div></div>
      </section>`).join('')}`;
  }

  // ------------------------------------------------------------------ teacher: results for one quiz
  const statusPill = (s) => ({ not_started: pill('', t('Not Started')), started: pill('', t('In Progress')), submitted: pill('warn', t('To Grade')), graded: pill('good', t('Graded')) }[s]);
  async function renderResults(id) {
    const hash = location.hash;
    if (!isTeacher()) return go('#/quiz-result/' + id);
    loading('quizzes');
    let r;
    try { r = await call('quiz_results', { p_quiz: id }); } catch (e) { if (still(hash)) failed(e); return; }
    if (!still(hash)) return;
    const done = r.rows.filter((x) => x.status === 'submitted' || x.status === 'graded');
    const graded = r.rows.filter((x) => x.status === 'graded');
    const avg = graded.length ? Math.round(graded.reduce((a, x) => a + x.score, 0) / graded.length * 10) / 10 : null;
    app.querySelector('main').innerHTML = `
      <section class="panel quiz-head">
        <div><a class="back-link" href="#/quizzes">${icon('back', 16)}${t('Quizzes')}</a><h1>${esc(r.title)}</h1>
          <p class="muted">${r.published ? t('Published · students can take it') : t('Not published · students cannot start it')}${r.scoreMode === 'hidden' ? ` · ${t('Scores hidden from students')}` : r.scoreMode === 'released' ? ` · ${t('Scores released')}` : ''}</p></div>
        <div class="quiz-head-actions"><a class="btn ghost" href="#/quiz-edit/${r.id}">${icon('pencil')}${t('Edit')}</a>
          ${r.scoreMode === 'hidden' ? `<button type="button" class="btn primary" id="relToggle">${t('Release Scores')}</button>` : r.scoreMode === 'released' ? `<button type="button" class="btn ghost" id="relToggle">${t('Hide Scores')}</button>` : ''}
          <button type="button" class="btn ${r.published ? 'ghost' : 'primary'}" id="pubToggle">${t(r.published ? 'Close Quiz' : 'Publish')}</button></div>
      </section>
      <section class="quiz-stats">
        <div class="tile"><span class="t-label">${t('Handed In')}</span><strong>${done.length}<small>/ ${r.rows.length}</small></strong></div>
        <div class="tile"><span class="t-label">${t('To Grade')}</span><strong>${done.length - graded.length}</strong></div>
        <div class="tile"><span class="t-label">${t('Average')}</span><strong>${avg ?? '—'}${avg != null ? `<small>/ ${r.maxScore}</small>` : ''}</strong></div>
      </section>
      <section class="panel">
        <div class="panel-head"><h2>${t('Students')}</h2></div>
        ${r.rows.length ? `<ul class="people results">${r.rows.map((x) => `<li>${avatar(person(x), 'sm')}
          <div><strong>${esc(x.name)}</strong><span class="muted small">${x.submittedAt ? t('Handed in {when}', { when: when(x.submittedAt) }) + (x.late ? ` · ${t('Late')}` : '') : '@' + esc(x.username)}</span></div>
          <span class="res-side">${statusPill(x.status)}${x.status === 'graded' ? `<span class="ql-score">${x.score}<small>/ ${r.maxScore}</small></span>` : ''}${x.attempt && x.status !== 'started' ? `<a class="btn ${x.status === 'submitted' ? 'primary' : 'ghost'} sm" href="#/quiz-grade/${x.attempt}">${t(x.status === 'submitted' ? 'Grade' : 'Review')}</a>` : ''}</span>
        </li>`).join('')}</ul>`
        : `<p class="muted">${t('No students in your class yet. Share your class code from the Quizzes page.')}</p>`}
      </section>`;
    $('#relToggle')?.addEventListener('click', async (e) => {
      const on = r.scoreMode === 'hidden';
      if (on && done.length > graded.length && !await modal({ title: t('Release scores now?'), text: t('Some answers are not graded yet. Students will see points for what is graded so far.'), confirm: t('Release Scores') })) return;
      if (await busy(e.currentTarget, () => call('quiz_set_score_mode', { p_quiz: r.id, p_mode: on ? 'released' : 'hidden' }))) { toast(t(on ? 'Scores released. Students can see them now.' : 'Scores hidden from students.'), 'good'); renderResults(id); }
    });
    $('#pubToggle').onclick = async (e) => {
      if (r.published && !await modal({ title: t('Close this quiz?'), text: t('Students who have not started it can no longer take it. Handed-in answers stay.'), confirm: t('Close Quiz') })) return;
      if (await busy(e.currentTarget, () => call('quiz_publish', { p_quiz: r.id, p_on: !r.published }))) { toast(t(r.published ? 'Quiz closed. Students can no longer start it.' : 'Quiz published. Your students can take it now.'), 'good'); renderResults(id); }
    };
  }

  // ------------------------------------------------------------------ teacher: grade one student's answers
  async function renderGrade(attemptId) {
    const hash = location.hash;
    if (!isTeacher()) return go('#/quizzes');
    loading('quizzes');
    let d;
    try { d = await call('quiz_attempt_detail', { p_attempt: attemptId }); } catch (e) { if (still(hash)) failed(e); return; }
    if (!still(hash)) return;
    const marks = Object.fromEntries(d.questions.map((q) => [q.id, q.mark]));
    const sum = () => d.questions.reduce((a, q) => a + (Number.isInteger(marks[q.id]) ? marks[q.id] : 0), 0);
    const left = () => d.questions.filter((q) => !Number.isInteger(marks[q.id])).length;
    app.querySelector('main').innerHTML = `
      <section class="panel quiz-head grade-head">
        <div class="grade-who">${avatar(person(d.student), 'md')}<div><a class="back-link" href="#/quiz-results/${d.quiz}">${icon('back', 16)}${esc(d.title)}</a><h1>${esc(d.student.name)}</h1>
          <p class="muted">${t('Handed in {when}', { when: when(d.submittedAt) })}${d.late ? ` · <span class="late">${t('Late')}</span>` : ''}</p></div></div>
      </section>
      ${d.questions.map((q, i) => `<section class="panel q-review" data-q="${q.id}">
        <div class="q-review-head"><p class="q-num">${t('Question {n}', { n: i + 1 })} <span class="muted">· ${t(q.kind === 'mc' ? 'Multiple Choice' : 'Open-Ended')}</span></p>
          <label class="q-mark"><input type="number" inputmode="numeric" min="0" max="${q.points}" value="${q.mark ?? ''}" data-mark="${q.id}" placeholder="—" aria-label="${t('Points for question {n}', { n: i + 1 })}"><span>/ ${q.points}</span></label></div>
        <p class="q-prompt">${multiline(q.prompt)}</p>
        ${q.kind === 'mc' ? `<ul class="q-key">${q.choices.map((c, ci) => `<li class="${String(ci) === q.answer ? 'right' : ''} ${q.given === ci ? 'picked' : ''}"><span class="choice-key sm">${String(ci) === q.answer ? icon('check', 14) : LETTERS[ci]}</span><span class="pre">${esc(c)}</span>${q.given === ci ? `<em>${t('Their Answer')}</em>` : ''}</li>`).join('')}</ul>
          <p class="muted small">${q.given == null ? t('Left blank.') : String(q.given) === q.answer ? t('Marked correct automatically.') : t('Marked wrong automatically.')} ${t('Change the points if the answer key was wrong.')}</p>`
        : `<div class="q-given"><span class="field-label">${t('Their Answer')}</span><div>${q.given ? multiline(q.given) : `<em class="muted">${t('No answer')}</em>`}</div></div>
          ${q.answer ? `<div class="q-given model"><span class="field-label">${t('Model Answer')}</span><div>${multiline(q.answer)}</div></div>` : ''}
          <div class="q-quick"><button type="button" class="btn ghost sm" data-full="${q.id}">${t('Full Points')}</button><button type="button" class="btn ghost sm" data-zero="${q.id}">${t('Zero')}</button></div>`}
      </section>`).join('')}
      <section class="panel"><label class="field"><span>${t('Feedback')} <em>${t('Optional. The student sees it with their score.')}</em></span><textarea id="feedback" rows="2" maxlength="1000" placeholder="${t('Enter your feedback for the student')}">${esc(d.feedback)}</textarea></label>
        <button type="button" class="btn ghost sm danger-text" id="retake">${t('Let Them Retake the Quiz')}</button></section>
      <div class="quiz-bar"><span class="muted">${t('Score')} <strong id="gSum">${sum()}</strong> / ${d.maxScore}<span id="gLeft"></span></span>
        <span class="quiz-bar-btns"><button type="button" class="btn primary" id="saveGrades">${t('Save Grades')}</button></span></div>`;
    const upd = () => { $('#gSum').textContent = sum(); const n = left(); $('#gLeft').textContent = n ? ` · ${t(n === 1 ? '{n} to grade' : '{n} to grade', { n })}` : ''; };
    upd();
    const main = app.querySelector('main');
    const setMark = (qid, v) => { const q = d.questions.find((x) => x.id === qid); const inp = $(`[data-mark="${qid}"]`); marks[qid] = v; inp.value = v ?? ''; inp.classList.toggle('bad', false); upd(); };
    main.oninput = (e) => {
      const inp = e.target.closest('[data-mark]'); if (!inp) return;
      const q = d.questions.find((x) => x.id === inp.dataset.mark); const v = inp.value === '' ? null : Number(inp.value);
      const ok = v === null || (Number.isInteger(v) && v >= 0 && v <= q.points);
      inp.classList.toggle('bad', !ok); marks[q.id] = ok ? v : NaN; upd();
    };
    main.onclick = async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.full) setMark(b.dataset.full, d.questions.find((x) => x.id === b.dataset.full).points);
      else if (b.dataset.zero) setMark(b.dataset.zero, 0);
      else if (b.id === 'saveGrades') {
        const bad = d.questions.find((q) => Number.isNaN(marks[q.id]));
        if (bad) { toast(t('Points for a question must be 0 to {n}.', { n: bad.points }), 'bad'); $(`[data-mark="${bad.id}"]`).focus(); return; }
        const send = Object.fromEntries(Object.entries(marks).filter(([, v]) => Number.isInteger(v)));
        const r = await busy(b, () => call('quiz_grade', { p_attempt: d.attempt, p_marks: send, p_feedback: $('#feedback').value }));
        if (r) { toast(t(r.status === 'graded' ? 'Grades saved. The student can see their score.' : 'Saved. Some answers still need points.'), 'good'); go('#/quiz-results/' + d.quiz); }
      } else if (b.id === 'retake') {
        if (!await modal({ title: t('Let {name} retake the quiz?', { name: d.student.name }), text: t('Their answers and score for this quiz will be deleted so they can start again.'), confirm: t('Delete Answers'), danger: true })) return;
        if (await busy(b, () => call('quiz_reset_attempt', { p_attempt: d.attempt }))) { toast(t('Answers deleted. They can take the quiz again.')); go('#/quiz-results/' + d.quiz); }
      }
    };
  }

  // ------------------------------------------------------------------ admin: make players teachers or students
  async function renderAdmin() {
    if (!me()?.isAdmin) return go('#/home');
    loading('admin');
    let search = '', timer = null, data, filter = 'all', oldServer = false;
    const list = async () => {
      const role = filter === 'all' ? null : filter;
      try {
        // Older databases (before 2026-12-09-admin-filter.sql) have no p_role: ask for everyone and filter here.
        if (role && !oldServer) { try { data = await call('admin_users', { p_search: search, p_role: role }); } catch { oldServer = true; } }
        if (!role || oldServer) data = await call('admin_users', { p_search: search });
        if (role) data.users = data.users.filter((u) => u.role === role);
      } catch (e) { if (still('#/admin')) failed(e, '#/home'); return; }
      if (!still('#/admin')) return;
      $$('[data-filter]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filter === filter)));
      $('#adminCount').textContent = t(data.teachers === 1 ? '{t} teacher · {n} players' : '{t} teachers · {n} players', { t: data.teachers, n: data.total });
      $('#adminList').innerHTML = data.users.length ? data.users.map((u) => `<li>${avatar(person(u), 'sm')}
        <div><strong>${esc(u.name)}${u.me ? ` <span class="q-pill">${t('You')}</span>` : ''}${u.admin ? ` <span class="q-pill part">${t('Admin')}</span>` : ''}</strong><span class="muted small">@${esc(u.username)}</span></div>
        <div class="seg small role-seg" role="group" aria-label="${t('Role')}"><button type="button" data-role="student" data-id="${u.id}" data-name="${esc(u.name)}" aria-pressed="${u.role === 'student'}">${t('Student')}</button><button type="button" data-role="teacher" data-id="${u.id}" data-name="${esc(u.name)}" aria-pressed="${u.role === 'teacher'}">${t('Teacher')}</button></div></li>`).join('')
        : `<li class="muted">${t(filter === 'teacher' ? 'No teachers match.' : filter === 'student' ? 'No students match.' : 'No players match that search.')}</li>`;
    };
    app.querySelector('main').innerHTML = `
      <section class="panel quiz-head">
        <div><h1>${t('Admin')}</h1><p class="muted">${t('Make players teachers or students. Teachers can build quizzes and have a class.')}</p></div>
      </section>
      <section class="panel">
        <div class="panel-head"><h2>${t('Players')}</h2><span class="muted small" id="adminCount"></span></div>
        <div class="admin-tools"><div class="seg small admin-filter" role="group" aria-label="${t('Show')}"><button type="button" data-filter="all" aria-pressed="true">${t('All')}</button><button type="button" data-filter="student" aria-pressed="false">${t('Students')}</button><button type="button" data-filter="teacher" aria-pressed="false">${t('Teachers')}</button></div>
        <div class="inline-form admin-search"><input id="adminSearch" type="search" maxlength="40" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="${t('Enter a username or name')}" aria-label="${t('Search')}"></div></div>
        <ul class="people admin-list" id="adminList"><li class="quiz-loading"><span class="spinner"></span>${t('Loading…')}</li></ul>
        <p class="muted small admin-note">${t('Showing up to 100 players. Admins are added in the Supabase SQL Editor.')}</p>
      </section>`;
    $('#adminSearch').oninput = (e) => { clearTimeout(timer); timer = setTimeout(() => { search = e.target.value; list(); }, 250); };
    $$('[data-filter]').forEach((b) => b.onclick = () => { if (filter === b.dataset.filter) return; filter = b.dataset.filter; list(); });
    setCleanup(() => clearTimeout(timer));
    $('#adminList').onclick = async (e) => {
      const b = e.target.closest('[data-role]'); if (!b || b.getAttribute('aria-pressed') === 'true') return;
      const toStudent = b.dataset.role === 'student';
      const ok = await modal(toStudent
        ? { title: t('Make {name} a student?', { name: b.dataset.name }), text: t('Their quizzes are closed so students cannot start them. Their quizzes, class and grades are kept if you make them a teacher again.'), confirm: t('Make Student') }
        : { title: t('Make {name} a teacher?', { name: b.dataset.name }), text: t('They can build quizzes and get a class code. They leave any class they joined as a student.'), confirm: t('Make Teacher') });
      if (!ok) return;
      if (await busy(b, () => call('admin_set_role', { p_user: b.dataset.id, p_role: b.dataset.role }))) {
        toast(t(toStudent ? '{name} is now a student.' : '{name} is now a teacher.', { name: b.dataset.name }), 'good');
        if (b.dataset.id === me().id) await ctx.reloadMe();
        list();
      }
    };
    list();
  }

  return {
    routes: { quizzes: renderList, 'quiz-edit': renderEditor, quiz: renderTake, 'quiz-result': renderResult, 'quiz-results': renderResults, 'quiz-grade': renderGrade, admin: renderAdmin },
  };
}
