import { test } from 'node:test';
import assert from 'node:assert/strict';
import { habitDays, currentStreak, habitLevel, habitPaint, migrateHabitsToExercise, HABITS, isSunday } from '../../js/logic.js';
import { normalize, mergeData } from '../../js/merge.js';

const counts = (obj) => new Map(Object.entries(obj));
// 2026-12-06 and 2026-12-13 are Sundays.

test('habits: four habits with their limits and goals', () => {
  assert.deepEqual(Object.keys(HABITS), ['water', 'meditation', 'exercise', 'finished', 'french', 'god']);
  assert.equal(HABITS.french.max, Infinity);
  assert.equal(HABITS.god.reminder, true);
  assert.equal(HABITS.exercise.max, 3);
  assert.equal(HABITS.meditation.max, 3);
  assert.equal(HABITS.water.max, 5);
  assert.equal(HABITS.finished.max, Infinity);
  assert.equal(isSunday('2026-12-06'), true);
  assert.equal(isSunday('2026-12-07'), false);
});

test('habits: presses per day per kind, capped at the max; other kinds ignored', () => {
  const list = [
    { kind: 'exercise', date: '2026-12-01', count: 3 },
    { kind: 'exercise', date: '2026-12-02', count: 7 },
    { kind: 'exercise', date: '2026-12-03', count: 0 },
    { kind: 'meditation', date: '2026-12-01', count: 2 },
    { kind: 'finished', date: '2026-12-01', count: 12 },
    { kind: 'habits', date: '2026-12-04', count: 1 },
  ];
  assert.deepEqual([...habitDays(list, 'exercise')], [['2026-12-01', 3], ['2026-12-02', 3]]);
  assert.deepEqual([...habitDays(list, 'meditation')], [['2026-12-01', 2]]);
  assert.deepEqual([...habitDays(list, 'finished')], [['2026-12-01', 12]]);
});

test('streak: a Sunday without a press does not break it', () => {
  // Sat 5, (Sun 6 skipped), Mon 7, Tue 8
  assert.equal(currentStreak(counts({ '2026-12-05': 1, '2026-12-07': 1, '2026-12-08': 1 }), '2026-12-08'), 3);
});

test('streak: a Sunday with a press counts', () => {
  assert.equal(currentStreak(counts({ '2026-12-05': 1, '2026-12-06': 1, '2026-12-07': 1 }), '2026-12-07'), 3);
});

test('streak: other missed days still break it', () => {
  assert.equal(currentStreak(counts({ '2026-12-03': 1, '2026-12-05': 1, '2026-12-07': 1 }), '2026-12-07'), 2);
  assert.equal(currentStreak(new Map(), '2026-12-07'), 0);
});

test('streak: on Monday morning, a skipped Sunday keeps Saturday streak alive', () => {
  assert.equal(currentStreak(counts({ '2026-12-04': 1, '2026-12-05': 1 }), '2026-12-07'), 2);
});

test('streak: today Sunday and nothing done yet', () => {
  assert.equal(currentStreak(counts({ '2026-12-12': 1, '2026-12-11': 1 }), '2026-12-13'), 2);
});

test('streak: water counts from one glass', () => {
  const water = counts({ '2026-12-07': 5, '2026-12-08': 1, '2026-12-09': 2 });
  assert.equal(HABITS.water.goal, 1);
  assert.equal(currentStreak(water, '2026-12-09', HABITS.water.goal), 3);
});

test('colours: every press is stronger; Finished keeps growing up to 10', () => {
  assert.equal(habitPaint('meditation', 0), null);
  const t = (kind, n) => habitPaint(kind, n).t;
  assert.ok(t('meditation', 1) < t('meditation', 2) && t('meditation', 2) < t('meditation', 3));
  assert.ok(t('water', 4) < t('water', 5));
  for (let n = 1; n < 10; n++) assert.ok(t('finished', n) < t('finished', n + 1), `finished ${n}`);
  assert.equal(t('finished', 10), t('finished', 25));
  assert.match(habitPaint('meditation', 3).solid, /^hsl\(28 /);
  for (let n = 1; n < 10; n++) assert.ok(t('god', n) < t('god', n + 1) && t('french', n) < t('french', n + 1));
  assert.notEqual(habitPaint('french', 5).solid, habitPaint('water', 5).solid);
});

test('levels: grey, then three greens', () => {
  assert.deepEqual([0, 1, 2, 3].map((n) => habitLevel('exercise', n)), [0, 1, 2, 3]);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 9].map((n) => habitLevel('finished', n)), [0, 1, 1, 2, 2, 3, 3]);
  assert.deepEqual([0, 2, 4, 5].map((n) => habitLevel('water', n)), [0, 1, 2, 3]);
});

test('migration: old Habits check-ins become Exercise, once', () => {
  let t = 100;
  const stamp = () => ++t;
  const data = normalize({ checkins: [
    { id: 'habits:2026-12-01', kind: 'habits', date: '2026-12-01', count: 2, createdAt: 1, updatedAt: 1 },
    { id: 'habits:2026-12-02', kind: 'habits', date: '2026-12-02', count: 3, createdAt: 2, updatedAt: 2, deletedAt: 2 },
    { id: 'water:2026-12-01', kind: 'water', date: '2026-12-01', count: 4, createdAt: 3, updatedAt: 3 },
  ] });
  assert.equal(migrateHabitsToExercise(data, stamp), true);
  const live = data.checkins.filter((c) => !c.deletedAt);
  assert.deepEqual(live.map((c) => c.id).sort(), ['exercise:2026-12-01', 'water:2026-12-01']);
  assert.equal(live.find((c) => c.kind === 'exercise').count, 2);
  assert.equal(migrateHabitsToExercise(data, stamp), false);
});

test('migration: two devices migrating the same data agree after sync', () => {
  const old = { checkins: [{ id: 'habits:2026-12-01', kind: 'habits', date: '2026-12-01', count: 1, createdAt: 1, updatedAt: 1 }] };
  const a = normalize(structuredClone(old));
  const b = normalize(structuredClone(old));
  migrateHabitsToExercise(a, () => 10);
  migrateHabitsToExercise(b, () => 20);
  const merged = mergeData(a, b).checkins.filter((c) => !c.deletedAt);
  assert.deepEqual(merged.map((c) => [c.id, c.count]), [['exercise:2026-12-01', 1]]);
});
