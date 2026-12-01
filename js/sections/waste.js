// Waste/Boost section: two kinds of time per day, side by side.
// - Wasted: time lost (e.g. 5 minutes on Instagram), collection "waste".
// - Boosted: time of deep, timed focus, collection "boost".
// Each "+" is one item ({ date, minutes }) in its collection, so presses on two devices never
// overwrite each other. A month calendar shows the totals of every day.
import * as store from '../store.js';
import { el, icon, openSheet, field } from '../ui.js';
import { monthGrid, monthTitle, WEEKDAY_HEADERS, parseDate, dayNumber, formatLong } from '../dates.js';
import { minutesByDay, formatMinutes, formatMinutesShort, parseMinutes } from '../logic.js';

const QUICK = [5, 10, 15, 30];

const KINDS = [
  { col: 'waste', label: 'Wasted', word: 'wasted', ic: 'trash', title: 'Time wasted' },
  { col: 'boost', label: 'Boosted', word: 'boosted', ic: 'rocket', title: 'Time boosted' },
];

/** Minutes wasted today (0 when none). */
export function wasteToday(today) {
  return minutesByDay(store.list('waste')).get(today) || 0;
}

/** Minutes boosted (deep focus) today (0 when none). */
export function boostToday(today) {
  return minutesByDay(store.list('boost')).get(today) || 0;
}

/** @param ctx { today: () => "YYYY-MM-DD" } */
export function createWaste(ctx) {
  let ym = null;
  let shownToday = null;

  const monthEl = el('div', { class: 'month daily-month' });
  const totals = KINDS.map((k) => el('p', { class: `waste-total ${k.col}-total`, 'aria-live': 'polite' }));
  const buttons = KINDS.map((k) => el('button', {
    type: 'button', class: `done-btn half-btn ${k.col}-add`, 'aria-label': `Add ${k.word} minutes`, onclick: () => openAdd(k),
  }, [
    el('span', { class: 'done-icon' }, [icon(k.ic, 44)]),
    el('span', { class: 'done-text', text: k.label }),
  ]));
  const undoBtn = el('button', { type: 'button', class: 'undo-btn', text: 'Undo', onclick: undo });
  const action = el('div', { class: 'daily-action' }, [
    el('div', { class: 'half-pair' }, buttons),
    el('div', { class: 'daily-row' }, [undoBtn]),
  ]);

  function add(k, minutes) {
    store.add(k.col, { date: ctx.today(), minutes });
  }

  /** Takes back the latest "+" of today, Wasted or Boosted. */
  function undo() {
    const last = KINDS.flatMap((k) => store.list(k.col)
      .filter((e) => e.date === ctx.today())
      .map((e) => ({ col: k.col, e })))
      .sort((a, b) => (b.e.createdAt || 0) - (a.e.createdAt || 0))[0];
    if (last) store.remove(last.col, last.e.id);
  }

  function openAdd(k) {
    const input = el('input', {
      type: 'text', class: 'input', inputmode: 'numeric', pattern: '[0-9]*', autocomplete: 'off', maxlength: '4', placeholder: 'Minutes',
    });
    const error = el('p', { class: 'field-error', role: 'alert' });
    const quick = el('div', { class: 'waste-quick' }, QUICK.map((m) => el('button', {
      type: 'button', class: 'chip', text: `+${m} min`, onclick: () => { add(k, m); sheet.close(); },
    })));
    const form = el('form', { class: 'sheet-form', novalidate: true }, [
      field('Minutes', input),
      quick,
      error,
      el('button', { class: 'btn btn-primary btn-block', type: 'submit', text: 'Add' }),
    ]);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const m = parseMinutes(input.value);
      if (!m) { error.textContent = 'Enter the minutes (1 to 1440).'; input.focus(); return; }
      add(k, m);
      sheet.close();
    });
    const sheet = openSheet({ title: k.title, content: form, focus: input });
  }

  function shift(n) {
    const d = new Date(ym.y, ym.m + n, 1);
    ym = { y: d.getFullYear(), m: d.getMonth() };
    render();
  }

  function render() {
    const today = ctx.today();
    const t = parseDate(today);
    if (!ym || shownToday !== today) { ym = { y: t.getFullYear(), m: t.getMonth() }; shownToday = today; }
    const isCurrent = ym.y === t.getFullYear() && ym.m === t.getMonth();
    const byDay = KINDS.map((k) => minutesByDay(store.list(k.col)));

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
          const mins = KINDS.map((k, i) => (c.inMonth ? byDay[i].get(c.date) || 0 : 0));
          const said = KINDS.map((k, i) => (mins[i] ? `, ${formatMinutes(mins[i])} ${k.word}` : '')).join('');
          return el('div', {
            role: 'gridcell',
            class: `day daily-day waste-day${c.inMonth ? '' : ' out'}${c.date === today ? ' today' : ''}`,
            'aria-label': `${formatLong(c.date, today)}${said}`,
            'aria-current': c.date === today ? 'date' : null,
          }, [
            el('span', { class: 'day-num', text: String(dayNumber(c.date)) }),
            ...KINDS.map((k, i) => (mins[i]
              ? el('span', { class: `waste-mark ${k.col}-mark`, 'aria-hidden': 'true', text: formatMinutesShort(mins[i]) })
              : null)),
          ]);
        }),
      ]),
    );

    let any = false;
    KINDS.forEach((k, i) => {
      const m = byDay[i].get(today) || 0;
      any ||= m > 0;
      totals[i].replaceChildren(icon(k.ic, 18), el('span', { text: m ? `Today: ${formatMinutes(m)} ${k.word}` : `Today: nothing ${k.word}` }));
      totals[i].classList.toggle(`${k.col}-on`, m > 0);
    });
    undoBtn.hidden = !any;
  }

  return {
    id: 'waste',
    title: 'Waste/Boost',
    className: 'panel-daily panel-waste',
    body: [monthEl, el('div', { class: 'daily-info' }, totals), action],
    render,
  };
}
