import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMinutes, wasteByDay, formatMinutes, formatMinutesShort,
} from '../../js/logic.js';
import { mergeData, emptyData, normalize } from '../../js/merge.js';

test('old sleep data is dropped safely', () => {
  const d = normalize({ version: 1, sleep: [{ id: 's', start: 1, end: 2 }], waste: [{ id: 'w', date: '2026-11-20', minutes: 5 }] });
  assert.equal('sleep' in d, false);
  assert.equal(d.waste.length, 1);
  assert.equal('sleep' in mergeData({ sleep: [{ id: 's', start: 1 }] }, emptyData()), false);
});

test('waste: minutes typed', () => {
  assert.equal(parseMinutes('5'), 5);
  assert.equal(parseMinutes(' 90 '), 90);
  for (const bad of ['', '0', '-5', '2.5', 'abc', '1441']) assert.equal(parseMinutes(bad), null, bad);
});

test('waste: entries add up per day', () => {
  const map = wasteByDay([
    { date: '2026-11-20', minutes: 5 }, { date: '2026-11-20', minutes: 30 }, { date: '2026-11-21', minutes: 0 },
  ]);
  assert.deepEqual([...map], [['2026-11-20', 35]]);
});

test('waste: minutes below one hour, hours above', () => {
  assert.equal(formatMinutes(45), '45 min');
  assert.equal(formatMinutes(60), '1 h');
  assert.equal(formatMinutes(80), '1 h 20 min');
  assert.equal(formatMinutesShort(45), '45m');
  assert.equal(formatMinutesShort(120), '2h');
  assert.equal(formatMinutesShort(65), '1h05');
});

test('waste: entries from two devices are all kept after sync', () => {
  const a = emptyData();
  const b = emptyData();
  a.waste.push({ id: 'x', date: '2026-11-20', minutes: 5, createdAt: 1, updatedAt: 1 });
  b.waste.push({ id: 'y', date: '2026-11-20', minutes: 10, createdAt: 2, updatedAt: 2 });
  assert.equal(wasteByDay(mergeData(a, b).waste).get('2026-11-20'), 15);
});

test('boost: own collection, kept after sync, older data without it still loads', () => {
  const a = emptyData();
  const b = normalize({ version: 1, waste: [{ id: 'w', date: '2026-11-20', minutes: 5 }] });
  assert.deepEqual(b.boost, []);
  a.boost.push({ id: 'x', date: '2026-11-20', minutes: 60, createdAt: 1, updatedAt: 1 });
  b.boost.push({ id: 'y', date: '2026-11-20', minutes: 30, createdAt: 2, updatedAt: 2 });
  const m = mergeData(a, b);
  assert.equal(wasteByDay(m.boost).get('2026-11-20'), 90);
  assert.equal(wasteByDay(m.waste).get('2026-11-20'), 5);
});
