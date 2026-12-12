'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { catalog, categories } = require('../src/catalog');
const createLibrary = require('../src/library');
const { migrate, restore, planFor, filterBooks, categoriesOf, shift, restorePicks } =
  createLibrary(catalog);

test('built-in recommendations do not populate a new shelf', () => {
  const books = migrate([]);
  assert.equal(books.length, 48);
  assert.equal(new Set(books.map((book) => book.title)).size, 48);
  assert.deepEqual(new Set(categoriesOf(books)), new Set(categories));
  assert.ok(
    books.every((book) => book.reason && book.rec && !book.shelf && !book.plan && !book.notes),
  );
  assert.deepEqual(restore({ version: 2, books }), catalog);
});

test('version 1 upgrades preserve reading state, custom notes and recommendations', () => {
  const original = {
    ...catalog[1],
    id: 'custom',
    title: '《悉达多》',
    reason: '书店推荐',
    notes: '第三章',
    status: 1,
    cover: null,
    rec: false,
  };
  const example = { ...catalog[0], sample: true, id: 'demo' };
  const manual = { ...catalog[2], id: 'other', rec: false, title: '随笔集' };
  const books = restore({ version: 1, books: [example, original, manual] });
  assert.equal(books.length, catalog.length + 1);
  assert.equal(books.filter((book) => book.shelf).length, 2);
  const updated = books.find((book) => book.id === 'custom');
  assert.equal(updated.notes, original.notes);
  assert.equal(updated.reason, original.reason);
  assert.equal(updated.status, 1);
  assert.equal(updated.category, catalog[1].category);
  assert.ok(updated.rec);
  assert.equal(books.find((book) => book.id === 'other').rec, false);
  assert.equal(books.find((book) => book.id === 'other').category, '未分类');
});

test('version 2 round-trips an edited shelf, category, plan and cover', () => {
  const books = [
    {
      ...catalog[0],
      shelf: true,
      plan: planFor('2024-02-20', 0, '第一章'),
      category: '读书会',
      status: 1,
      notes: '阅读笔记',
      cover: 'data:image/png;base64,YWJj',
    },
  ];
  const copy = restore(JSON.parse(JSON.stringify({ version: 2, books })));
  assert.deepEqual(copy, books);
  assert.deepEqual(restore({ version: 2, books: [] }), []);
});

test('invalid data is rejected before replacing the shelf', () => {
  const read = (books) => restore({ version: 2, books });
  const book = { ...catalog[0], shelf: true };
  assert.throws(() => read([book, book]));
  assert.throws(() => restore({ version: 0, books: [] }));
  assert.throws(() => restore({ version: 2, books: null }));
  for (const patch of [
    { id: '' },
    { status: 3 },
    { category: 1 },
    { cover: 24 },
    { cover: 'https://example.invalid/image' },
    { rec: false, shelf: false },
    { shelf: false, plan: planFor('2024-01-01', 0, '') },
    { plan: { start: '2024-03-01', end: '2024-02-29', goal: '' } },
    { plan: { start: '2023-02-29', end: '2023-03-01', goal: '' } },
  ]) {
    assert.throws(() => read([{ ...book, ...patch }]));
  }
});

test('two-week plan slots span leap days and year boundaries', () => {
  assert.equal(shift('2024-02-28', 1), '2024-02-29');
  assert.equal(shift('2025-02-28', 1), '2025-03-01');
  assert.deepEqual(planFor('2024-12-25', 1, '选读'), {
    start: '2025-01-08',
    end: '2025-01-21',
    goal: '选读',
  });
});

test('category, shelf membership and reading status are independent', () => {
  const books = migrate([]);
  books[0].shelf = true;
  books[0].status = 2;
  books[0].notes = '我的想法';
  assert.equal(filterBooks(books, { page: 'rec', category: '宇宙与科学', filter: 0 }).length, 7);
  assert.deepEqual(filterBooks(books, { page: 'rec', filter: 1 }), [books[0]]);
  assert.deepEqual(filterBooks(books, { page: 'all', filter: 2, query: '我的想法' }), [books[0]]);
  assert.deepEqual(filterBooks(books, { query: '霍金' }), [books[0]]);
  assert.equal(catalog[0].shelf, false);
});

test('the planner sorts by calendar date without reordering the catalog', () => {
  const first = { ...catalog[0], shelf: true, plan: planFor('2024-02-01', 1, '科学') };
  const second = { ...catalog[1], shelf: true, plan: planFor('2024-02-01', 0, '小说') };
  const books = [first, second];
  assert.deepEqual(filterBooks(books, { page: 'plan' }), [second, first]);
  assert.deepEqual(filterBooks(books, { page: 'plan', query: '小说' }), [second]);
  assert.equal(books[0], first);
});

test('restoring a removed recommendation keeps the existing book and is idempotent', () => {
  const existing = {
    ...catalog[1],
    id: 'my-copy',
    shelf: true,
    rec: false,
    reason: '自己写的理由',
  };
  let seq = 0;
  const restored = restorePicks([existing], () => String(++seq));
  assert.equal(restored.length, catalog.length);
  assert.deepEqual(restored[0], { ...existing, rec: true });
  assert.deepEqual(
    restorePicks(restored, () => String(++seq)),
    restored,
  );
});
