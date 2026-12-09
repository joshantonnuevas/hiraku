// A date and time picker that matches the site (the browser's own picker cannot be styled).
// Works with the same 'YYYY-MM-DDTHH:MM' local-time strings as <input type="datetime-local">.
// On phones it opens as a sheet from the bottom; elsewhere it opens under the field.

const pad = (n) => String(n).padStart(2, '0');
const toStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const parse = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : null; };
const sameDay = (a, b) => a && b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// "Dec 9, 2026, 11:55 PM" / "2026年12月9日 23:55" for the field itself.
export function formatDateTime(v, locale) {
  const d = parse(v); if (!d) return '';
  return d.toLocaleString(locale, { year: 'numeric', month: 'short', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit' });
}

let open = null;   // only one picker at a time

export function openDateTimePicker({ anchor, value, onPick, t, locale, icon }) {
  open?.close(false);
  const now = new Date();
  const start = parse(value);
  let sel = start ? new Date(start) : null;                        // chosen day (and time)
  let hour = start ? start.getHours() : 23, minute = start ? start.getMinutes() : 55;
  let view = new Date((sel || now).getFullYear(), (sel || now).getMonth(), 1);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const phone = matchMedia('(max-width: 560px)').matches;
  const h12 = !locale.startsWith('ja');

  const wrap = document.createElement('div');
  wrap.className = 'dtp-wrap' + (phone ? ' sheet' : '');
  wrap.innerHTML = `${phone ? '<div class="dtp-backdrop"></div>' : ''}<div class="dtp" role="dialog" aria-modal="${phone}" aria-label="${t('Pick a Deadline')}"></div>`;
  const box = wrap.querySelector('.dtp');
  document.body.appendChild(wrap);

  const weekdays = [...Array(7)].map((_, i) => new Date(2023, 0, 1 + i).toLocaleDateString(locale, { weekday: 'narrow' }));   // Jan 1 2023 is a Sunday
  const minutes = [...new Set([...Array(12)].map((_, i) => i * 5).concat(minute))].sort((a, b) => a - b);

  const draw = () => {
    const y = view.getFullYear(), m = view.getMonth();
    const first = new Date(y, m, 1).getDay(); const days = new Date(y, m + 1, 0).getDate();
    const prevOff = new Date(y, m, 0) < today;   // the whole previous month is in the past
    let cells = '';
    for (let i = 0; i < first; i++) cells += '<span></span>';
    for (let d = 1; d <= days; d++) {
      const day = new Date(y, m, d); const past = day < today;
      cells += `<button type="button" class="dtp-day${sameDay(day, today) ? ' today' : ''}${sameDay(day, sel) ? ' on' : ''}" data-day="${d}" ${past ? 'disabled' : ''} aria-pressed="${sameDay(day, sel)}" aria-label="${day.toLocaleDateString(locale, { dateStyle: 'full' })}">${d}</button>`;
    }
    const hours = h12 ? [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] : [...Array(24)].map((_, i) => i);
    const pm = hour >= 12; const shown = h12 ? (hour % 12 || 12) : hour;
    const col = (name, items, cur) => `<div class="dtp-col" data-col="${name}">${items.map(([v, label]) => `<button type="button" data-${name}="${v}" aria-pressed="${v === cur}" class="${v === cur ? 'on' : ''}">${label}</button>`).join('')}</div>`;
    box.innerHTML = `
      <div class="dtp-cal">
        <div class="dtp-head">
          <strong>${view.toLocaleDateString(locale, { year: 'numeric', month: 'long' })}</strong>
          <span><button type="button" class="dtp-nav" data-nav="-1" aria-label="${t('Previous Month')}" ${prevOff ? 'disabled' : ''}>${icon('chevL', 18)}</button><button type="button" class="dtp-nav" data-nav="1" aria-label="${t('Next Month')}">${icon('chevR', 18)}</button></span>
        </div>
        <div class="dtp-week">${weekdays.map((w) => `<span>${w}</span>`).join('')}</div>
        <div class="dtp-days">${cells}</div>
      </div>
      <div class="dtp-time">
        <span class="dtp-label">${icon('clock', 15)}${t('Time')}</span>
        <div class="dtp-cols">
          ${col('h', hours.map((v) => [v, h12 ? v : pad(v)]), shown)}
          ${col('m', minutes.map((v) => [v, pad(v)]), minute)}
          ${h12 ? col('p', [[0, t('AM')], [1, t('PM')]], pm ? 1 : 0) : ''}
        </div>
      </div>
      <div class="dtp-foot">
        <span class="dtp-sum">${sel ? formatDateTime(toStr(withTime(sel)), locale) : t('Pick a day')}</span>
        <span class="dtp-btns"><button type="button" class="btn ghost sm" data-clear>${t('Clear')}</button><button type="button" class="btn primary sm" data-done ${sel ? '' : 'disabled'}>${t('Done')}</button></span>
      </div>`;
    box.querySelectorAll('.dtp-col').forEach((c) => { const on = c.querySelector('.on'); if (on) c.scrollTop = on.offsetTop - c.clientHeight / 2 + on.offsetHeight / 2; });
  };
  const withTime = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, minute);

  const place = () => {
    if (phone) return;
    const r = anchor.getBoundingClientRect(); const w = box.offsetWidth, h = box.offsetHeight;
    let left = Math.min(Math.max(8, r.right - w), innerWidth - w - 8);
    let top = r.bottom + 6; if (top + h > innerHeight - 8 && r.top - h - 6 > 8) top = r.top - h - 6;
    box.style.left = `${left}px`; box.style.top = `${Math.max(8, top)}px`;
  };

  box.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.dataset.nav) { view = new Date(view.getFullYear(), view.getMonth() + +b.dataset.nav, 1); draw(); place(); return; }
    if (b.dataset.day) { sel = new Date(view.getFullYear(), view.getMonth(), +b.dataset.day); draw(); return; }
    if (b.dataset.h != null) { const v = +b.dataset.h; hour = h12 ? (v % 12) + (hour >= 12 ? 12 : 0) : v; }
    else if (b.dataset.m != null) minute = +b.dataset.m;
    else if (b.dataset.p != null) hour = (hour % 12) + (+b.dataset.p ? 12 : 0);
    else if (b.hasAttribute('data-clear')) { close(false); onPick(''); return; }
    else if (b.hasAttribute('data-done')) { close(true); return; }
    // Time changed: keep the columns where they are.
    const keep = [...box.querySelectorAll('.dtp-col')].map((c) => c.scrollTop);
    draw(); box.querySelectorAll('.dtp-col').forEach((c, i) => { c.scrollTop = keep[i]; });
  });

  const outside = (e) => { if (!box.contains(e.target) && !anchor.contains(e.target)) close(true); };
  const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(false); anchor.focus(); } };
  const onScroll = (e) => { if (!box.contains(e.target)) place(); };
  function close(commit) {
    if (open !== api) return;
    open = null;
    document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', key, true);
    removeEventListener('resize', place); removeEventListener('scroll', onScroll, true);
    wrap.remove(); anchor.setAttribute('aria-expanded', 'false');
    if (commit && sel) { const v = toStr(withTime(sel)); if (v !== value) onPick(v); }
  }
  const api = { close };
  open = api;
  draw(); place();
  anchor.setAttribute('aria-expanded', 'true');
  setTimeout(() => { document.addEventListener('pointerdown', outside, true); }, 0);
  document.addEventListener('keydown', key, true);
  addEventListener('resize', place); addEventListener('scroll', onScroll, true);
  (box.querySelector('.dtp-day.on') || box.querySelector('.dtp-day.today') || box.querySelector('.dtp-day:not([disabled])'))?.focus({ preventScroll: true });
  return api;
}

// Close any open picker (on page change).
export const closeDateTimePicker = () => open?.close(false);
