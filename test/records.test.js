'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { catalog } = require('../src/catalog.js');
const { restore, filterBooks, completionPatch, shelveBooks, readRecords } =
  require('../src/library.js')(catalog);
const entry = {
  ...catalog[0],
  shelf: true,
  notes: '读到第一章',
  review: '记录\n灯塔与航海',
  quotes: [
    { text: '光是一段旅程。', location: '第三章' },
    { text: '夜色中的\n海浪', location: '' },
  ],
  finishedAt: '2024-02-29T21:09',
  status: 2,
};

test('journal data survives a JSON backup, status changes and a second read', () => {
  const data = JSON.parse(JSON.stringify({ version: 3, books: [entry] }));
  const [after] = restore(data);
  assert.deepEqual(after, entry);
  after.status = 1;
  const again = restore({ version: 2, books: [after] })[0];
  assert.equal(again.finishedAt, '2024-02-29T21:09');
  assert.deepEqual(again.quotes, entry.quotes);
  assert.equal(again.notes, '读到第一章');
  assert.deepEqual(shelveBooks([again], [entry]).next, [again]);
  assert.deepEqual(restore({ version: 2, books: [catalog[0]] }), [catalog[0]]);
  assert.deepEqual(readRecords({ ...entry, quotes: [] }).quotes, []);
});
test('completion stores only the precision provided and never changes local dates', () => {
  const date = '2026-12-12';
  const record = completionPatch(catalog[0], date, 77);
  assert.deepEqual(record, { status: 2, shelf: true, added: 77, finishedAt: date });
  assert.equal(completionPatch(entry, date + 'T00:00', 88).added, entry.added);
  assert.equal(completionPatch(entry, date + 'T00:00', 88).finishedAt, date + 'T00:00');
  assert.deepEqual(completionPatch(entry, ''), { finishedAt: '' });
});
test('search includes review, multiple quotes, location and completion date', () => {
  for (const query of ['航海', '光是一段', '海浪', '第三章', '2024-02-29', '21:09']) {
    assert.deepEqual(filterBooks([entry, catalog[1]], { query }), [entry]);
  }
  const older = { ...catalog[1], finishedAt: '2024-02-28T23:59' };
  const day = { ...catalog[2], finishedAt: '2024-02-29' };
  assert.deepEqual(filterBooks([older, catalog[3], day, entry], { order: 'finished' }), [
    entry,
    day,
    older,
    catalog[3],
  ]);
});
test('malformed journal data is rejected before replacing the existing collection', () => {
  for (const bad of [
    { review: 4 },
    { quotes: [null] },
    { quotes: ['x'] },
    { quotes: [{ text: ' ' }] },
    { quotes: [{ text: 'ok', location: 3 }] },
    { quotes: {} },
    ...[
      '2025-02-29',
      '2025-00-04',
      '2025-12-04T24:00',
      '2025-12-02T23:60',
      '2025-12-02T1:00',
      '2026-12-31Z',
      0,
    ].map((finishedAt) => ({ finishedAt })),
  ]) {
    assert.throws(() => restore({ version: 3, books: [{ ...entry, ...bad }] }));
  }
});
