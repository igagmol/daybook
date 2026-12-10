// Pure list logic used by the sections. Unit tested.
import { addDays, parseDate } from './dates.js';

/** Priority ascending (1 first), then due date ascending, then creation time. */
export function sortTasks(tasks) {
  return [...tasks].sort(
    (a, b) =>
      a.priority - b.priority ||
      (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) ||
      (a.createdAt || 0) - (b.createdAt || 0),
  );
}

export function isOverdue(due, today) {
  return due < today;
}

/** Events sorted by date, then time (events without a time first), then creation. */
export function sortEvents(events) {
  return [...events].sort(
    (a, b) =>
      (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) ||
      (a.time || '').localeCompare(b.time || '') ||
      (a.createdAt || 0) - (b.createdAt || 0),
  );
}

/** Upcoming events from today onward, grouped by date: [{ date, events }]. */
export function upcomingGroups(events, today) {
  const groups = [];
  for (const ev of sortEvents(events.filter((e) => e.date >= today))) {
    const last = groups[groups.length - 1];
    if (last && last.date === ev.date) last.events.push(ev);
    else groups.push({ date: ev.date, events: [ev] });
  }
  return groups;
}

export function sortRecipes(recipes) {
  return [...recipes].sort((a, b) =>
    a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || (a.createdAt || 0) - (b.createdAt || 0),
  );
}

export function filterRecipes(recipes, query) {
  const q = query.trim().toLowerCase();
  if (!q) return recipes;
  return recipes.filter((r) => r.name.toLowerCase().includes(q));
}

/** Parse a user-typed euro amount ("12,5", "12.50") into integer cents, or null. */
export function parseAmount(text) {
  const t = String(text).trim().replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(t) && !/^\.\d{1,2}$/.test(t)) return null;
  const cents = Math.round(parseFloat(t) * 100);
  return cents > 0 ? cents : null;
}

export function formatEuro(cents) {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const euros = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}€${euros}.${String(abs % 100).padStart(2, '0')}`;
}

/* ---------- Ingredients ---------- */

/** Case- and space-insensitive key for an ingredient or shopping item name. */
export function nameKey(name) {
  return String(name).trim().replace(/\s+/g, ' ').toLocaleLowerCase('es');
}

/**
 * Catalog id for an ingredient name. Deterministic, so two devices that add or
 * migrate the same ingredient create the same catalog entry (no duplicates after sync).
 */
export function ingredientId(name) {
  return `ing:${nameKey(name)}`;
}

/** Clean up a typed ingredient name: trims, collapses spaces, drops list bullets and a final period. */
export function cleanIngredientName(text) {
  return String(text)
    .replace(/^\s*(?:[-–—•*·]+|\d+[.)])\s*/, '')
    .replace(/[.;,]+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Split old free-text recipe notes into ingredient names: one per line, no duplicates. */
export function parseIngredientLines(text) {
  const out = [];
  const seen = new Set();
  for (const line of String(text || '').split(/\r?\n/)) {
    const name = cleanIngredientName(line).slice(0, 120);
    if (!name || seen.has(nameKey(name))) continue;
    seen.add(nameKey(name));
    out.push(name);
  }
  return out;
}

/**
 * One-time migration of recipes that still have the old "notes" text and no ingredient list.
 * Each line of the notes becomes an ingredient, added to the catalog.
 * Mutates `data` (recipes + ingredients). Returns true when something changed.
 */
export function migrateRecipes(data, stamp = Date.now) {
  let changed = false;
  const catalog = new Map(data.ingredients.map((i) => [i.id, i]));
  for (const r of data.recipes) {
    if (r.deletedAt || Array.isArray(r.ingredients)) continue;
    const names = parseIngredientLines(r.notes);
    r.ingredients = names.map((name) => ({ id: ingredientId(name), name }));
    delete r.notes;
    r.updatedAt = stamp();
    changed = true;
    for (const ing of r.ingredients) {
      const existing = catalog.get(ing.id);
      if (existing && !existing.deletedAt) continue;
      const t = stamp();
      if (existing) {
        delete existing.deletedAt;
        Object.assign(existing, { name: ing.name, updatedAt: t });
      } else {
        const item = { id: ing.id, name: ing.name, createdAt: t, updatedAt: t };
        data.ingredients.push(item);
        catalog.set(item.id, item);
      }
    }
  }
  return changed;
}

/** Catalog suggestions for a typed query, excluding ids already in the recipe. */
export function suggestIngredients(catalog, query, excludeIds = [], limit = 30) {
  const q = nameKey(query);
  const skip = new Set(excludeIds);
  return [...catalog]
    .filter((i) => !skip.has(i.id) && (!q || nameKey(i.name).includes(q)))
    .sort((a, b) => {
      // Names that start with the query first, then alphabetical.
      const sa = q && nameKey(a.name).startsWith(q) ? 0 : 1;
      const sb = q && nameKey(b.name).startsWith(q) ? 0 : 1;
      return sa - sb || a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
    })
    .slice(0, limit);
}

/* ---------- Shopping ---------- */

/**
 * Group shopping items with the same name so an ingredient needed by several
 * meals shows once. Keeps the order of first appearance.
 */
export function groupShopping(items) {
  const groups = new Map();
  for (const it of items) {
    const k = nameKey(it.text);
    const g = groups.get(k);
    if (g) { g.ids.push(it.id); g.count++; }
    else groups.set(k, { key: k, text: it.text, ids: [it.id], count: 1 });
  }
  return [...groups.values()];
}

/* ---------- Events ---------- */

/**
 * Home-screen indicator for the Events tile: "red" when an event is today,
 * "yellow" when one is tomorrow or the day after, otherwise null. Red wins.
 */
export function eventAlert(events, today) {
  const soon = new Set([addDays(today, 1), addDays(today, 2)]);
  let level = null;
  for (const e of events) {
    if (e.date === today) return 'red';
    if (soon.has(e.date)) level = 'yellow';
  }
  return level;
}

/** Ids of events whose date is before today (they are deleted automatically). */
export function pastEventIds(events, today) {
  return events.filter((e) => e.date < today).map((e) => e.id);
}

/* ---------- Daily check-ins (Habits, Water) ---------- */

/** Id of the check-in item for one section and one day: one item per day, merged last-writer-wins. */
export const checkinId = (kind, date) => `${kind}:${date}`;

/** Map date -> count (only days with at least one completion) for one section. */
export function checkinCounts(checkins, kind) {
  const map = new Map();
  for (const c of checkins) {
    const n = Number(c.count) || 0;
    if (c.kind === kind && n > 0) map.set(c.date, n);
  }
  return map;
}

/** True on Sundays: a Sunday never breaks a streak (it counts only when something was done). */
export const isSunday = (date) => parseDate(date).getDay() === 0;

/**
 * Consecutive days that reached the goal, ending today.
 * If today is not done yet, the streak still counts up to yesterday (it is not broken until the day ends).
 * Sundays are forgiven: a Sunday without the goal is skipped (it neither breaks nor adds to the streak);
 * a Sunday with the goal counts like any other day.
 */
export function currentStreak(counts, today, goal = 1) {
  const ok = (d) => (Number(counts.get(d)) || 0) >= goal;
  let day = ok(today) ? today : addDays(today, -1);
  let n = 0;
  for (;;) {
    if (ok(day)) n++;
    else if (!isSunday(day)) break;
    day = addDays(day, -1);
  }
  return n;
}

/* ---------- The four daily habits: Water, Meditation, Exercise, Finished ---------- */

/**
 * kind: check-in kind (id "<kind>:<date>").
 * max: presses allowed per day (Infinity = no limit).
 * goal: count that makes the day "done" for the calendar tick and the streak.
 */
export const HABITS = {
  water: { kind: 'water', title: 'Water', max: 5, goal: 1 },
  meditation: { kind: 'meditation', title: 'Meditation', max: 3, goal: 1 },
  exercise: { kind: 'exercise', title: 'Exercise', max: 3, goal: 1 },
  finished: { kind: 'finished', title: 'Finished', max: Infinity, goal: 1 },
  // Life reminders (thin bars under Tasks): tap each time you remember. Name and phrase are editable.
  french: { kind: 'french', title: 'French', note: 'Think in French', max: Infinity, goal: 1, reminder: true },
  god: { kind: 'god', title: 'God', note: 'Live giving thanks to God', max: Infinity, goal: 1, reminder: true },
};

/** Exercise and Meditation: presses allowed per day. */
export const HABIT_MAX = 3;

/** Map date -> count (1..max) for one habit kind. Days with no press are left out. */
export function habitDays(checkins, kind = 'exercise', max = HABITS[kind]?.max ?? HABIT_MAX) {
  const map = new Map();
  for (const c of checkins) {
    if (c.kind !== kind) continue;
    const n = Math.min(Math.max(Math.floor(Number(c.count) || 0), 0), max);
    if (n) map.set(c.date, n);
  }
  return map;
}

/**
 * Colour level 0..3 of a habit for one day's count: 0 grey, then three greens.
 * Exercise/Meditation: one level per press. Finished: 1-2, 3-4, 5+. Water: 1-2, 3-4, full (5).
 */
export function habitLevel(kind, n) {
  if (!n) return 0;
  if (kind === 'finished' || kind === 'water' || kind === 'french' || kind === 'god') return n >= 5 ? 3 : n >= 3 ? 2 : 1;
  return Math.min(n, 3);
}

/**
 * Colours of a habit for one day's count. Each press makes the colour stronger, so every tap is visible:
 * Exercise green, Meditation orange, Water blue (5 steps), Finished violet that keeps glowing more up to 10.
 * Returns null for 0 (the grey "not done" look). { bg, fg, glow } are CSS colour strings.
 */
const PAINT = {
  exercise: { h: 142, s: [62, 78], l: [86, 46], steps: 3 },
  meditation: { h: 28, s: [90, 100], l: [86, 54], steps: 3 },
  water: { h: 203, s: [80, 92], l: [88, 50], steps: 5 },
  finished: { h: 268, s: [60, 92], l: [90, 56], steps: 10 },
  french: { h: 226, s: [70, 88], l: [91, 50], steps: 10 },
  god: { h: 350, s: [45, 68], l: [91, 31], steps: 10 },
};

export function habitPaint(kind, n) {
  const p = PAINT[kind];
  if (!p || !n) return null;
  const t = Math.min(n, p.steps) / p.steps;
  const mix = ([a, b]) => Math.round(a + (b - a) * t);
  const s = mix(p.s);
  const l = mix(p.l);
  const top = Math.min(l + 10, 96);
  return {
    t,
    bg: `linear-gradient(155deg, hsl(${p.h} ${s}% ${top}%), hsl(${p.h} ${s}% ${l}%))`,
    solid: `hsl(${p.h} ${s}% ${l}%)`,
    fg: l < 64 ? '#FFFFFF' : `hsl(${p.h} 60% 22%)`,
    glow: `0 ${Math.round(4 + 6 * t)}px ${Math.round(10 + 22 * t)}px hsl(${p.h} ${s}% ${l}% / ${(0.15 + 0.45 * t).toFixed(2)})`,
  };
}

/**
 * One-time migration (v2.0.0): the section "Habits" is now "Exercise".
 * Each live check-in of kind "habits" becomes "exercise:<date>" (same count) and the old item is tombstoned.
 * Deterministic ids, so two devices that migrate the same data end up with the same items.
 * Mutates `data.checkins`. Returns true when something changed.
 */
export function migrateHabitsToExercise(data, stamp = Date.now) {
  let changed = false;
  const byId = new Map(data.checkins.map((c) => [c.id, c]));
  for (const c of data.checkins.slice()) {
    if (c.kind !== 'habits' || c.deletedAt) continue;
    const id = checkinId('exercise', c.date);
    const existing = byId.get(id);
    const t = stamp();
    if (!existing) {
      const item = { id, kind: 'exercise', date: c.date, count: c.count, createdAt: c.createdAt || t, updatedAt: t };
      data.checkins.push(item);
      byId.set(id, item);
    } else if (existing.deletedAt || (Number(existing.count) || 0) < (Number(c.count) || 0)) {
      delete existing.deletedAt;
      Object.assign(existing, { kind: 'exercise', date: c.date, count: c.count, updatedAt: t });
    }
    c.deletedAt = t;
    c.updatedAt = t;
    changed = true;
  }
  return changed;
}

/* ---------- Waste/Boost (time lost / time of deep focus) ---------- */

/** Minutes typed by the user: a whole number from 1 to 1440, or null. */
export function parseMinutes(text) {
  const t = String(text).trim();
  if (!/^\d{1,4}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= 1440 ? n : null;
}

/** Map date -> total minutes that day (Wasted or Boosted). Each "+" is one entry, so two devices never overwrite each other. */
export function minutesByDay(entries) {
  const map = new Map();
  for (const e of entries) {
    const m = Number(e.minutes) || 0;
    if (m > 0) map.set(e.date, (map.get(e.date) || 0) + m);
  }
  return map;
}

export const wasteByDay = minutesByDay;

/** "45 min", "1 h", "1 h 20 min": minutes below one hour, hours above. */
export function formatMinutes(total) {
  const m = Math.max(0, Math.round(total));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

const pad2 = (n) => String(n).padStart(2, '0');

/** Short form for a calendar cell: "45m", "1h", "1h20". */
export function formatMinutesShort(total) {
  const m = Math.max(0, Math.round(total));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h}h${pad2(m % 60)}` : `${h}h`;
}

/* ---------- Water ---------- */

/** Glasses of water a day that fill the bottle. */
export const WATER_GLASSES = 5;
