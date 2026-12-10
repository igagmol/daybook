// Home screen: a date header, two wide cards (Events, Tasks) with a live preview,
// and four habit tiles (Water, Meditation, Exercise, Finished).
// Cards: tap the title to open the section, "+" to add, act on today's items right there.
// Habit tiles: tap to add one, long press to take one back, the corner arrow opens the section.
import * as store from './store.js';
import { el, icon, showToast, hideToast } from './ui.js';
import { formatShort, formatLong, parseDate } from './dates.js';
import { sortTasks, sortEvents, isOverdue, eventAlert, HABITS, habitLevel, habitPaint } from './logic.js';
import { habitCount, addOne, takeOne, countText, habitLabel } from './sections/habit.js';

const PREVIEW_ROWS = 3;
const TASK_ROWS = 4;
const REMINDERS = [
  ['french', 'bubble'],
  ['god', 'cross'],
];
const HABIT_TILES = [
  ['water', null],
  ['meditation', 'lotus'],
  ['exercise', 'dumbbell'],
  ['finished', 'flag'],
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

let toastTimer = null;
function flashToast(text) {
  clearTimeout(toastTimer);
  showToast(text);
  toastTimer = setTimeout(hideToast, 1800);
}

/* ---------- Water bottle icon ---------- */

const SVG_NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs) => {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};
const BOTTLE = 'M9.5 2.5h5v3c0 .8.6 1.3 1.3 1.9 1 .8 1.7 2 1.7 3.6v9.2a1.8 1.8 0 0 1-1.8 1.8H8.3a1.8 1.8 0 0 1-1.8-1.8V11c0-1.6.7-2.8 1.7-3.6.7-.6 1.3-1.1 1.3-1.9z';
const BOTTLE_TOP = 9;
const BOTTLE_BOTTOM = 22;

function buildBottle() {
  const glasses = HABITS.water.max;
  const svg = svgEl('svg', { viewBox: '0 0 24 24', class: 'bottle', 'aria-hidden': 'true', focusable: 'false' });
  const clip = svgEl('clipPath', { id: 'bottle-clip' });
  clip.append(svgEl('path', { d: BOTTLE }));
  const water = svgEl('rect', { class: 'bottle-water', x: '0', width: '24', y: String(BOTTLE_BOTTOM), height: '0', 'clip-path': 'url(#bottle-clip)' });
  const lines = svgEl('g', { class: 'bottle-lines' });
  for (let i = 1; i < glasses; i++) {
    const y = BOTTLE_BOTTOM - ((BOTTLE_BOTTOM - BOTTLE_TOP) * i) / glasses;
    lines.append(svgEl('path', { d: `M6.5 ${y}h1.6M15.9 ${y}h1.6` }));
  }
  const defs = svgEl('defs', {});
  defs.append(clip);
  svg.append(defs, water, lines, svgEl('path', { class: 'bottle-outline', d: BOTTLE }), svgEl('path', { class: 'bottle-outline', d: 'M9 2.5h6' }));
  svg._fill = (n) => {
    const h = ((BOTTLE_BOTTOM - BOTTLE_TOP) * n) / glasses;
    water.setAttribute('y', String(BOTTLE_BOTTOM - h));
    water.setAttribute('height', String(h));
  };
  return svg;
}

/**
 * @param opts {
 *   today: () => date, openPanel(id), openAccount(),
 *   addEvent(), addTask()
 * }
 */
export function createHome(opts) {
  const { today } = opts;
  const completing = new Set(); // task ids fading out after a tap on their circle

  /* ----- Header ----- */
  const dayEl = el('p', { class: 'home-day' });
  const dateEl = el('h1', { class: 'home-date' });
  const header = el('header', { class: 'home-head' }, [
    el('div', { class: 'home-when' }, [dayEl, dateEl]),
    el('button', { type: 'button', class: 'icon-btn account-btn', 'aria-label': 'Account', onclick: opts.openAccount }, [icon('user', 22)]),
  ]);

  /* ----- Sync warning (shown while changes are only on this phone) ----- */
  const syncText = el('span', { class: 'sync-banner-text' });
  const syncBanner = el('button', { type: 'button', class: 'sync-banner', hidden: true, onclick: () => opts.reconnect?.() }, [
    icon('alert', 18), syncText,
  ]);
  function setSyncWarning(text) {
    syncBanner.hidden = !text;
    syncText.textContent = text || '';
  }

  /* ----- Wide cards ----- */
  function card(id, title, ic, addLabel, onAdd) {
    const list = el('ul', { class: 'card-list' });
    const dot = id === 'events' ? el('span', { class: 'card-dot', hidden: true, 'aria-hidden': 'true' }) : null;
    const node = el('section', { class: `tile card-tile tile-${id}`, 'data-id': id, 'aria-label': title }, [
      el('div', { class: 'card-top' }, [
        el('button', { type: 'button', class: 'card-open', 'aria-label': `Open ${title}`, onclick: () => opts.openPanel(id) }, [
          el('span', { class: 'card-icon' }, [icon(ic, 18)]),
          el('span', { class: 'tile-label', text: title }),
          dot,
          el('span', { class: 'card-chev' }, [icon('next', 16)]),
        ]),
        el('button', { type: 'button', class: 'card-add', 'aria-label': addLabel, onclick: onAdd }, [icon('plus', 20)]),
      ]),
      list,
    ]);
    return { node, list, dot };
  }

  const events = card('events', 'Events', 'calendar', 'Add event', opts.addEvent);
  const tasks = card('tasks', 'Tasks', 'check', 'Add task', opts.addTask);

  function more(n, id) {
    return el('li', { class: 'card-more' }, [
      el('button', { type: 'button', text: `+${n} more`, onclick: () => opts.openPanel(id) }),
    ]);
  }

  function renderEvents() {
    const t = today();
    const all = store.list('events');
    const todays = sortEvents(all.filter((e) => e.date === t));
    const level = eventAlert(all, t);
    events.dot.hidden = level !== 'yellow' || todays.length > 0;
    events.dot.className = 'card-dot';
    const rows = todays.slice(0, PREVIEW_ROWS).map((e) => el('li', { class: 'card-row' }, [
      el('span', { class: 'row-time', text: e.time || 'All day' }),
      el('span', { class: 'row-title', text: e.title }),
      el('button', {
        type: 'button', class: 'row-del', 'aria-label': `Delete ${e.title}`,
        onclick: () => store.remove('events', e.id),
      }, [icon('close', 16)]),
    ]));
    if (todays.length > PREVIEW_ROWS) rows.push(more(todays.length - PREVIEW_ROWS, 'events'));
    if (!todays.length) {
      const next = sortEvents(all.filter((e) => e.date > t))[0];
      rows.push(el('li', { class: 'card-empty' }, [
        el('span', { text: 'Nothing today' }),
        next ? el('span', { class: 'card-next', text: `Next · ${formatLong(next.date, t)}${next.time ? ` ${next.time}` : ''} · ${next.title}` }) : null,
      ]));
    }
    events.list.replaceChildren(...rows);
    events.node.setAttribute('aria-label', `Events, ${todays.length ? `${todays.length} today` : 'nothing today'}`);
  }

  function completeTask(id, li) {
    if (completing.has(id)) return;
    completing.add(id);
    li.classList.add('done');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(() => {
      completing.delete(id);
      store.remove('tasks', id); // tombstone: never comes back, even after a sync
    }, reduce ? 0 : 260);
  }

  function renderTasks() {
    const t = today();
    const all = sortTasks(store.list('tasks'));
    const rows = all.slice(0, TASK_ROWS).map((task) => {
      const li = el('li', { class: `card-row task-preview${completing.has(task.id) ? ' done' : ''}` });
      li.append(
        el('button', {
          type: 'button', class: 'row-check', 'aria-label': `Complete ${task.name}`,
          onclick: () => completeTask(task.id, li),
        }, [icon('check', 14)]),
        el('span', { class: 'row-title', text: task.name }),
        el('span', { class: `row-due${isOverdue(task.due, t) ? ' overdue' : ''}`, text: task.due === t ? 'Today' : formatShort(task.due, t) }),
      );
      return li;
    });
    if (all.length > TASK_ROWS) rows.push(more(all.length - TASK_ROWS, 'tasks'));
    if (!all.length) rows.push(el('li', { class: 'card-empty' }, [el('span', { text: 'All clear' })]));
    tasks.list.replaceChildren(...rows);
    tasks.node.setAttribute('aria-label', `Tasks, ${all.length} to do`);
  }

  /* ----- Habit tiles ----- */
  function habitTile(id, ic) {
    const h = HABITS[id];
    const art = id === 'water' ? buildBottle() : icon(ic, h.reminder ? 22 : 30);
    const labelEl = el('span', { class: 'tile-label', text: h.title });
    const noteEl = h.reminder ? el('span', { class: 'remind-sub' }) : null;
    const count = el('span', { class: 'habit-count' });
    const pips = h.max === Infinity || h.max > 3 ? null : el('span', { class: 'habit-pips', 'aria-hidden': 'true' },
      Array.from({ length: h.max }, () => el('span', { class: 'pip' })));
    const main = h.reminder
      ? el('button', { type: 'button', class: 'habit-main remind-main' }, [
        el('span', { class: 'habit-art' }, [art]),
        el('span', { class: 'remind-text' }, [labelEl, noteEl]),
        count,
      ])
      : el('button', { type: 'button', class: 'habit-main' }, [
        el('span', { class: 'habit-art' }, [art]),
        el('span', { class: 'habit-foot' }, [
          labelEl,
          el('span', { class: 'habit-meta' }, [count, pips]),
        ]),
      ]);
    const open = el('button', { type: 'button', class: 'habit-open', 'aria-label': `Open ${h.title}`, onclick: () => opts.openPanel(id) }, [icon('arrow', h.reminder ? 16 : 18)]);
    const node = el('div', { class: `tile habit-tile${h.reminder ? ' remind-tile' : ''} tile-${id}`, 'data-id': id }, [main, open]);

    node._paint = () => {
      const n = habitCount(id, today());
      const { label, note } = habitLabel(id);
      labelEl.textContent = label;
      if (noteEl) { noteEl.textContent = note; noteEl.hidden = !note; }
      open.setAttribute('aria-label', `Open ${label}`);
      node.dataset.level = String(habitLevel(h.kind, n));
      const paint = habitPaint(h.kind, n);
      node.style.background = paint ? paint.bg : '';
      node.style.color = paint ? paint.fg : '';
      node.style.boxShadow = paint ? paint.glow : '';
      node.classList.toggle('is-full', n >= h.max);
      count.textContent = countText(id, n);
      if (pips) [...pips.children].forEach((p, j) => p.classList.toggle('on', j < n));
      if (id === 'water') art._fill(n);
      const hint = h.max === Infinity ? 'Tap to add one' : n >= h.max ? 'Done for today' : 'Tap to add one';
      main.setAttribute('aria-label', `${label}, ${h.max === Infinity ? `${n} today` : `${n} of ${h.max} today`}. ${hint}, long press to take one back.`);
    };

    // Long press takes one back (for a tap by mistake).
    let holdTimer = null;
    let held = false;
    const cancelHold = () => { clearTimeout(holdTimer); holdTimer = null; };
    main.addEventListener('pointerdown', () => {
      held = false;
      cancelHold();
      holdTimer = setTimeout(() => {
        held = true;
        if (takeOne(id, today()) !== null) flashToast(`${habitLabel(id).label}: one taken back`);
      }, 550);
    });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) main.addEventListener(ev, cancelHold);
    main.addEventListener('contextmenu', (e) => e.preventDefault());
    main.addEventListener('click', () => {
      if (held) { held = false; return; }
      const n = addOne(id, today());
      if (n === null) return;
      art.classList.remove('pop');
      void art.getBoundingClientRect(); // restart the animation
      art.classList.add('pop');
      if (n === h.max && id === 'water') flashToast('Bottle full, well done!');
    });
    return node;
  }

  const remindTiles = REMINDERS.map(([id, ic]) => habitTile(id, ic));
  const habitTiles = HABIT_TILES.map(([id, ic]) => habitTile(id, ic));

  const grid = el('nav', { class: 'tiles', 'aria-label': 'Sections' }, [events.node, tasks.node, ...remindTiles, ...habitTiles]);
  const node = el('main', { class: 'home', id: 'home' }, [header, syncBanner, grid]);

  function render() {
    const d = parseDate(today());
    dayEl.textContent = WEEKDAYS[d.getDay()];
    dateEl.textContent = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
    renderEvents();
    renderTasks();
    for (const t of [...remindTiles, ...habitTiles]) t._paint();
  }

  /** Element to focus when a section closes. */
  const focusTarget = (id) => node.querySelector(`.tile-${id} .card-open, .tile-${id} .habit-open`);

  return { node, render, focusTarget, setSyncWarning };
}
