// Habits section: one "Done" button (Habit, up to 3 presses a day), a month calendar and a streak.
// Each day has one item in the "checkins" collection with a fixed id, e.g. "habits:2026-11-22".
// Old "language" check-ins (the removed Language button) may still be in the data and are ignored.
// "Today" is the device's local date, so the button resets at local midnight.
import * as store from '../store.js';
import { el, icon } from '../ui.js';
import { monthGrid, monthTitle, WEEKDAY_HEADERS, parseDate, dayNumber, formatLong } from '../dates.js';
import { checkinId, currentStreak, HABIT_MAX, habitDays } from '../logic.js';

const KIND = 'habits';

/** Presses today (0 to 3): also the colour of the Habits tile. */
export function habitsLevel(today) {
  return Math.min(Number(store.find('checkins', checkinId(KIND, today))?.count) || 0, HABIT_MAX);
}

/** @param ctx { today: () => "YYYY-MM-DD" } */
export function createHabits(ctx) {
  let ym = null; // month shown { y, m }
  let shownToday = null;

  const monthEl = el('div', { class: 'month daily-month' });
  const streakEl = el('p', { class: 'streak', 'aria-live': 'polite' });
  const doneBtn = el('button', { type: 'button', class: 'done-btn done-habits', onclick: press });
  const undoBtn = el('button', { type: 'button', class: 'undo-btn', text: 'Undo', onclick: undo });
  const info = el('div', { class: 'daily-info' }, [streakEl]);
  const action = el('div', { class: 'daily-action' }, [
    doneBtn,
    el('div', { class: 'daily-row' }, [undoBtn]),
  ]);

  function setCount(n) {
    store.upsert('checkins', checkinId(KIND, ctx.today()), { kind: KIND, date: ctx.today(), count: n });
  }

  function press() {
    const n = habitsLevel(ctx.today());
    if (n < HABIT_MAX) setCount(n + 1);
  }

  /** Takes back the latest press of today. */
  function undo() {
    const n = habitsLevel(ctx.today());
    if (n > 0) setCount(n - 1);
  }

  function mark(total) {
    return el('span', { class: `mark mark-${total}`, 'aria-hidden': 'true' }, [
      icon('check', 16),
      el('span', { class: 'mark-num', text: String(total) }),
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
    const days = habitDays(store.list('checkins'));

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
          const label = n ? `, done ${n} of ${HABIT_MAX}` : '';
          return el('div', {
            role: 'gridcell',
            class: `day daily-day${c.inMonth ? '' : ' out'}${c.date === today ? ' today' : ''}`,
            'aria-label': `${formatLong(c.date, today)}${label}`,
            'aria-current': c.date === today ? 'date' : null,
          }, [
            el('span', { class: 'day-num', text: String(dayNumber(c.date)) }),
            n ? mark(n) : null,
          ]);
        }),
      ]),
    );

    const n = days.get(today) || 0;
    const streak = currentStreak(days, today);
    let text;
    if (!streak) text = 'Start your streak today';
    else if (n) text = `${streak}-day streak`;
    else text = `${streak}-day streak · keep it going today`;
    streakEl.replaceChildren(icon('flame', 18), el('span', { text }));
    streakEl.classList.toggle('streak-on', streak > 0);

    doneBtn.className = `done-btn done-habits done-${n}`;
    doneBtn.disabled = n >= HABIT_MAX;
    doneBtn.setAttribute('aria-label', `Habit done, ${n} of ${HABIT_MAX} today`);
    doneBtn.replaceChildren(
      el('span', { class: 'done-icon' }, [icon('check', 44)]),
      el('span', { class: 'done-text', text: 'Done' }),
      el('span', { class: 'done-pips', 'aria-hidden': 'true' },
        Array.from({ length: HABIT_MAX }, (_, j) => el('span', { class: `pip${j < n ? ' on' : ''}` }))),
    );
    undoBtn.hidden = !n;
  }

  return {
    id: 'habits',
    title: 'Habits',
    className: 'panel-daily',
    body: [monthEl, info, action],
    render,
  };
}
