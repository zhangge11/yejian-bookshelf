'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { catalog } = require('../src/catalog');
const { shelveBooks, migrate, restore, planFor } = require('../src/library')(catalog);

test('collect checked books without dates, preserving personal records and skipping duplicates', () => {
  const rows = migrate([]);
  const first = {
    ...rows[0],
    status: 1,
    notes: '第七页',
    category: '我的分类',
    reason: '朋友推荐',
  };
  const planned = { ...rows[1], shelf: true, plan: planFor('2026-03-01', 0, '第一章') };
  rows.splice(0, 2, first, planned);
  const { next, added } = shelveBooks(rows, [catalog[0], catalog[1], rows[0], rows[3]], 419);
  assert.equal(next.length, rows.length);
  assert.equal(added.length, 2);
  assert.equal(next[1], planned);
  assert.equal(next[2], rows[2]);
  assert.deepEqual(next[0], { ...first, shelf: true, updated: 419, added: 419 });
  assert.equal(first.shelf, false);
  assert.equal(next[3].plan, null);
  assert.equal(shelveBooks(next, [first, planned], 450).added.length, 0);
  assert.deepEqual(restore({ version: 2, books: next }), next);
});

test('a removed recommendation can be collected without putting it back into recommendations', () => {
  const choice = { ...catalog[0], id: 'new-title', rec: false };
  const { next, added } = shelveBooks([], [choice, choice]);
  assert.equal(added.length, 1);
  assert.equal(next[0].shelf, true);
  assert.equal(next[0].rec, false);
  assert.equal(next[0].plan, null);
  assert.deepEqual(restore({ version: 2, books: next }), next);
  assert.deepEqual(shelveBooks(next, []), { next, added: [] });
});
