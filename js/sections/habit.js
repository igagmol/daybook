// The four daily habits share one section design: Water, Meditation, Exercise and Finished.
// Each day has one item in the "checkins" collection with a fixed id, e.g. "exercise:2026-12-10".
// The home tile adds one with a tap; the section shows the streak, the last 7 days, a month
// calendar, a big "+" button and Undo. "Today" is the device's local date.
// Sundays never break a streak (see currentStreak in logic.js).
import * as store from '../store.js';
import { el, icon, openSheet, field } from '../ui.js';
import { monthGrid, monthTitle, WEEKDAY_HEADERS, parseDate, dayNumber, formatLong, addDays, weekdayShort } from '../dates.js';
import { checkinId, currentStreak, habitDays, habitLevel, habitPaint, HABITS } from '../logic.js';

/** Today's count for a habit (0..max). */
export function habitCount(id, today) {
  const h = HABITS[id];
  return Math.min(Math.max(Math.floor(Number(store.find('checkins', checkinId(h.kind, today))?.count) || 0), 0), h.max);
}

export function setHabitCount(id, today, n) {
  const h = HABITS[id];
  store.upsert('checkins', checkinId(h.kind, today), { kind: h.kind, date: today, count: n });
}

/** Adds one for today. Returns the new count, or null when the day is already full. */
export function addOne(id, today) {
  const n = habitCount(id, today);
  if (n >= HABITS[id].max) return null;
  setHabitCount(id, today, n + 1);
  return n + 1;
}

/** Takes one back for today. Returns the new count, or null when there was nothing to take back. */
export function takeOne(id, today) {
  const n = habitCount(id, today);
  if (n <= 0) return null;
  setHabitCount(id, today, n - 1);
  return n - 1;
}

/** "2/3", "4/5" or just "7" for Finished (no limit). */
export function countText(id, n) {
  const h = HABITS[id];
  return h.max === Infinity ? String(n) : `${n}/${h.max}`;
}

/** Editable name and phrase of a reminder (French, God), synced in "settings". Defaults from HABITS. */
export function habitLabel(id) {
  const h = HABITS[id];
  const s = h.reminder ? store.find('settings', `label:${id}`) : null;
  return { label: (s?.label || '').trim() || h.title, note: s ? (s.note || '').trim() : (h.note || '') };
}

const BUTTON_TEXT = { water: 'Glass', meditation: 'Done', exercise: 'Done', finished: 'Finished one' };
const STREAK_WORD = { water: 'day', meditation: 'day', exercise: 'day', finished: 'day' };

/**
 * @param ctx { today: () => "YYYY-MM-DD" }
 * @param id one of the HABITS keys
 * @param iconName icon for the big button
 */
export function createHabit(ctx, id, iconName) {
  const h = HABITS[id];
  let ym = null; // month shown { y, m }
  let shownToday = null;

  const streakEl = el('p', { class: 'streak', 'aria-live': 'polite' });
  const weekEl = el('div', { class: 'week-strip', 'aria-label': 'Last 7 days' });
  const monthEl = el('div', { class: 'month daily-month' });
  const doneBtn = el('button', { type: 'button', class: 'done-btn', onclick: () => { addOne(id, ctx.today()); } });
  const undoBtn = el('button', { type: 'button', class: 'undo-btn', text: 'Undo', onclick: () => { takeOne(id, ctx.today()); } });
  const info = el('div', { class: 'daily-info' }, [streakEl]);
  const action = el('div', { class: 'daily-action' }, [doneBtn, el('div', { class: 'daily-row' }, [undoBtn])]);

  const said = (n) => (h.reminder ? `${n} ${n === 1 ? 'time' : 'times'}` : h.max === Infinity ? `${n} finished` : `${n} of ${h.max}`);
  const noteEl = h.reminder ? el('p', { class: 'remind-note' }) : null;
  const editBtn = h.reminder ? el('button', { type: 'button', class: 'undo-btn edit-btn', text: 'Edit', onclick: openEdit }) : null;
  if (h.reminder) info.prepend(noteEl);
  if (h.reminder) info.append(editBtn);

  function openEdit() {
    const cur = habitLabel(id);
    const name = el('input', { type: 'text', class: 'input', autocomplete: 'off', maxlength: '30', value: cur.label });
    const note = el('input', { type: 'text', class: 'input', autocomplete: 'off', maxlength: '120', value: cur.note });
    const form = el('form', { class: 'sheet-form', novalidate: true }, [
      field('Name', name),
      field('Reminder', note, 'A short phrase you want to keep in mind.'),
      el('button', { class: 'btn btn-primary btn-block', type: 'submit', text: 'Save' }),
    ]);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      store.upsert('settings', `label:${id}`, { label: name.value.trim() || h.title, note: note.value.trim() });
      sheet.close();
    });
    const sheet = openSheet({ title: 'Edit reminder', content: form, focus: name });
  }

  /** Calendar mark: a tick with the count (Exercise, Meditation) or the number itself (Water, Finished). */
  function mark(n) {
    const p = habitPaint(h.kind, n);
    const tick = h.max <= 3;
    return el('span', {
      class: `mark mark-${habitLevel(h.kind, n)}`, 'aria-hidden': 'true',
      style: p ? `background:${p.solid};color:${p.fg};box-shadow:${p.t >= 1 ? p.glow : 'none'}` : null,
    }, [
      tick ? icon('check', 16) : el('span', { class: 'mark-big', text: String(n) }),
      tick ? el('span', { class: 'mark-num', text: String(n) }) : null,
    ]);
  }

  function shift(n) {
    const d = new Date(ym.y, ym.m + n, 1);
    ym = { y: d.getFullYear(), m: d.getMonth() };
    render();
  }

  function render() {
    const today = ctx.today();
    const t = parseDate(today);
    // A new day (or first render) brings the calendar back to the current month.
    if (!ym || shownToday !== today) { ym = { y: t.getFullYear(), m: t.getMonth() }; shownToday = today; }
    const isCurrent = ym.y === t.getFullYear() && ym.m === t.getMonth();
    const days = habitDays(store.list('checkins'), h.kind, h.max);

    // Last 7 days, oldest first, today last.
    weekEl.replaceChildren(...Array.from({ length: 7 }, (_, i) => {
      const date = addDays(today, i - 6);
      const n = days.get(date) || 0;
      const lvl = habitLevel(h.kind, n);
      const p = habitPaint(h.kind, n);
      return el('div', {
        class: `week-day level-${lvl}${date === today ? ' today' : ''}`,
        style: p ? `background:${p.bg};color:${p.fg}` : null,
        'aria-label': `${formatLong(date, today)}, ${said(n)}`,
      }, [
        el('span', { class: 'week-wd', text: weekdayShort(date) }),
        el('span', { class: 'week-num', text: String(n) }),
      ]);
    }));

    monthEl.replaceChildren(
      el('div', { class: 'month-head' }, [
        el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Previous month', onclick: () => shift(-1) }, [icon('back', 22)]),
        el('h2', { class: 'month-title', text: monthTitle(ym.y, ym.m), 'aria-live': 'polite' }),
        el('button', {
          type: 'button', class: 'icon-btn', 'aria-label': 'Next month', disabled: isCurrent, onclick: () => shift(1),
        }, [icon('next', 22)]),
      ]),
      el('div', { class: 'month-grid', role: 'grid' }, [
        ...WEEKDAY_HEADERS.map((w) => el('div', { class: 'wd', role: 'columnheader', text: w })),
        ...monthGrid(ym.y, ym.m).flat().map((c) => {
          const n = c.inMonth ? days.get(c.date) || 0 : 0;
          return el('div', {
            role: 'gridcell',
            class: `day daily-day${c.inMonth ? '' : ' out'}${c.date === today ? ' today' : ''}`,
            'aria-label': `${formatLong(c.date, today)}${n ? `, ${said(n)}` : ''}`,
            'aria-current': c.date === today ? 'date' : null,
          }, [
            el('span', { class: 'day-num', text: String(dayNumber(c.date)) }),
            n ? mark(n) : null,
          ]);
        }),
      ]),
    );

    if (h.reminder) {
      const { label, note } = habitLabel(id);
      title = label;
      noteEl.textContent = note;
      noteEl.hidden = !note;
    }

    const n = days.get(today) || 0;
    const streak = currentStreak(days, today, h.goal);
    const word = STREAK_WORD[id] || 'day';
    let text;
    if (!streak) text = 'Start your streak today';
    else if (n >= h.goal) text = `${streak}-${word} streak`;
    else text = `${streak}-${word} streak · keep it going today`;
    streakEl.replaceChildren(icon('flame', 18), el('span', { text }));
    streakEl.classList.toggle('streak-on', streak > 0);

    const full = n >= h.max;
    doneBtn.className = `done-btn done-${habitLevel(h.kind, n)} done-${id}`;
    const p = habitPaint(h.kind, n);
    doneBtn.style.background = p ? p.bg : '';
    doneBtn.style.color = p ? p.fg : '';
    doneBtn.style.boxShadow = p ? p.glow : '';
    doneBtn.disabled = full;
    doneBtn.setAttribute('aria-label', `${BUTTON_TEXT[id] || title}, ${said(n)} today`);
    doneBtn.replaceChildren(...[
      el('span', { class: 'done-icon' }, [icon(full ? 'check' : iconName, 44)]),
      el('span', { class: 'done-text', text: h.max === Infinity ? '+1' : BUTTON_TEXT[id] }),
      h.max === Infinity
        ? el('span', { class: 'done-sub', text: `${said(n)} today` })
        : el('span', { class: 'done-pips', 'aria-hidden': 'true' },
          Array.from({ length: h.max }, (_, j) => el('span', { class: `pip${j < n ? ' on' : ''}` }))),
    ]);
    undoBtn.hidden = !n;
  }

  let title = h.title;

  return {
    id,
    title: h.title,
    getTitle: () => title,
    className: `panel-daily panel-${id}`,
    body: [info, weekEl, monthEl, action],
    render,
  };
}
