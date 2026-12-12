'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { sceneAt, nextChange, readPreference } = require('../src/landscape.js')();

test('each local month and time slot selects its own landscape', () => {
  const seen = new Set();
  const year = [
    'winter',
    'winter',
    'spring',
    'spring',
    'spring',
    'summer',
    'summer',
    'summer',
    'autumn',
    'autumn',
    'autumn',
    'winter',
  ];
  for (const [month, season] of year.entries()) {
    for (const [hour, slot] of [
      [0, 'night'],
      [5, 'morning'],
      [11, 'day'],
      [18, 'night'],
      [23, 'night'],
    ]) {
      const id = sceneAt(new Date(2027, month, 1, hour));
      assert.equal(id, season + '-' + slot);
      seen.add(id);
    }
  }
  assert.equal(seen.size, 12);
});

test('wake up at each time boundary and at midnight when the season changes', () => {
  for (const month of [2, 5, 8, 11]) {
    for (const hour of [0, 5, 11, 18]) {
      const edge = new Date(2028, month, 1, hour);
      const before = new Date(+edge - 1000);
      const delay = nextChange(before);
      assert.ok(delay >= 1000 && delay < 2000);
      const after = new Date(+before + delay);
      assert.equal(sceneAt(after), sceneAt(edge));
      assert.notEqual(sceneAt(after), sceneAt(before));
    }
  }
});

test('accept only known scenes, fall back when storage is absent or corrupt', () => {
  const fallback = { fixed: '', edges: true };
  for (const value of [null, '', 'bad JSON', '{"fixed":"other"}', '{"fixed":"__proto__"}']) {
    assert.deepEqual(
      readPreference(() => value),
      fallback,
    );
  }
  assert.deepEqual(
    readPreference(() => {
      throw Error('blocked');
    }),
    fallback,
  );
  for (const fixed of ['winter-night', 'spring-morning', 'original']) {
    assert.deepEqual(
      readPreference((key) => {
        assert.equal(key, 'yejian.landscape.v1');
        return JSON.stringify({ fixed, edges: false });
      }),
      { fixed, edges: false },
    );
  }
});
