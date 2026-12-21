'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { catalog } = require('../src/catalog.js');
const R = require('../src/reading.js');
const F = require('../src/files.js');
const { restore, validate, norm, filterBooks } = require('../src/library.js')(catalog);
const book = {
  ...catalog[0],
  shelf: true,
  notes: '旧笔记',
  review: '看完的感受',
  quotes: [{ text: '一颗星。', location: '序' }],
};
const row = {
  id: 'a',
  day: '2024-02-29',
  seconds: 1350,
  position: 75,
  unit: 'page',
  note: '小小的发现',
  round: 1,
};
const logged = {
  ...book,
  ...R.record(book, row, { total: 300 }),
  rating: 4,
  favorite: true,
  tags: ['科学', '星星'],
};
const unpack = (raw) => R.unpack(JSON.parse(JSON.stringify(raw)), restore, validate);

test('a v4 backup is a lossless copy with bin, goals, tagged books, dated sessions and quotes', () => {
  const settings = { goals: { 2024: 12 }, bin: [{ book: catalog[1], deleted: 1234 }] };
  const snapshot = R.pack([logged], settings);
  const restored = unpack(snapshot);
  assert.deepEqual(restored, { books: [logged], ...settings });
  assert.deepEqual(restore(snapshot), [logged]);
  assert.deepEqual(unpack({ version: 3, books: [book] }), { books: [book], goals: {}, bin: [] });
  assert.deepEqual(unpack({ version: 2, books: [catalog[2]] }).books, [catalog[2]]);
  assert.equal(unpack({ version: 1, books: [] }).books.length, catalog.length);
  restored.books[0].sessions[0].note = '修改';
  assert.equal(logged.sessions[0].note, '小小的发现');
});

test('invalid nested entries are rejected, including deleted books and invalid goal keys', () => {
  const data = R.pack([logged], { bin: [], goals: {} });
  for (const change of [
    { goals: { 2024: -1 } },
    { goals: [] },
    { goals: { '0000': 1 } },
    { goals: { '2041x': 12 } },
    { bin: [{ book: { ...book, rating: 6 }, deleted: 1 }] },
    { bin: [{ book, deleted: 'yesterday' }] },
    ...[
      { favorite: 'yes' },
      { rating: 0.1 },
      { tags: [''] },
      { tags: ['A'.repeat(41)] },
      { priorReads: ['2025-02-29'] },
      { sessions: [row, row] },
      { sessions: 42 },
      { totalPages: 40 },
    ].map((fields) => ({ books: [{ ...logged, ...fields }] })),
  ])
    assert.throws(() => unpack({ ...data, ...change }));
  for (const patch of [
    { round: 2 },
    { day: '2023-02-29' },
    { id: 'a b' },
    { note: 5 },
    { position: 301 },
    { position: -1 },
    { seconds: 86401 },
    { seconds: 1.5 },
    { position: 101, unit: 'percent' },
    { unit: 'book' },
    { seconds: 0, position: null, note: ' ' },
  ]) {
    assert.throws(() => R.record(logged, { ...row, ...patch }));
  }
});
test('a page position is independent of minutes and of logging time', () => {
  assert.equal(R.progress(logged).percent, 25);
  assert.equal(logged.status, 1);
  const note = { ...row, day: '2024-03-01', id: 'b', position: null, seconds: 0, note: '随手记' };
  const next = R.record(logged, note);
  const previous = { ...row, id: 'c', day: '2024-02-28', position: 20 };
  const edited = R.record({ ...logged, ...next }, previous);
  assert.equal(R.progress(edited).percent, 25);
  const replacement = R.record(edited, { ...row, position: 150 });
  assert.equal(replacement.sessions.length, 3);
  assert.equal(R.progress(replacement).percent, 50);
  const another = R.record(replacement, { ...row, id: 'd', unit: 'percent', position: 67 });
  assert.equal(R.progress(another).label, '67%');
  assert.equal(R.progress({ ...logged, totalPages: 0 }).percent, null);
  assert.equal(
    R.progress({ ...logged, totalPages: 1000, sessions: [{ ...row, position: 999 }] }).percent,
    99,
  );
  const rec = R.record(catalog[0], row, { now: 66 });
  assert.equal(rec.added, 66);
  assert.equal(rec.shelf, true);
});

test('a reread retains every earlier cycle and counts a title once per year', () => {
  const first = { ...logged, finishedAt: '2024-02-29T21:09', status: 2 };
  const again = { ...first, ...R.startAgain(first) };
  assert.equal(again.status, 1);
  assert.equal(R.progress(again).position, null);
  assert.equal(R.progress(again).round, 2);
  assert.deepEqual(again.quotes, first.quotes);
  const complete = {
    ...again,
    ...R.record(
      again,
      { ...row, id: 'd', round: 2, position: 300, day: '2024-03-01' },
      { complete: true },
    ),
  };
  const stats = R.summary(R.timeline([complete]), '2024');
  assert.equal(stats.count, 1);
  assert.equal(stats.finishes.length, 2);
  assert.equal(stats.days, 2);
  assert.equal(stats.sessions, 2);
  assert.equal(stats.seconds, 2700);
  assert.deepEqual(stats.categories, [[first.category, 1]]);
  assert.equal(R.summary(R.timeline([complete]), '2024-02').count, 1);
  assert.equal(R.summary(R.timeline([{ ...book, status: 2 }]), '2024').count, 0);
  assert.throws(() => R.startAgain(logged));
  assert.throws(() => R.record(first, row, { complete: true }));
});

test('calendar with Monday first, inclusive pace and time spent follow civil days', () => {
  assert.equal(R.calendar('2024-02').dates.length, 29);
  assert.equal(R.calendar('2025-02').dates.length, 28);
  assert.equal(R.calendar('2024-01').blank, 0);
  assert.equal(R.calendar('2024-09').blank, 6);
  const goal = { ...logged, plan: { start: '2024-03-01', end: '2024-03-03', goal: '' } };
  assert.match(R.planPace(goal, '2024-02-29'), /计划 3 天 · 每天约 75 页/);
  assert.match(R.planPace(goal, '2024-03-02'), /113 页/);
  assert.match(R.planPace(goal, '2024-03-03'), /225 页/);
  assert.match(R.planPace(goal, '2024-03-04'), /已过/);
  assert.equal(R.planPace({ ...goal, status: 2 }, '2024-03-04'), '');
  assert.equal(R.elapsed({ start: 0, ms: 45123 }, 55000), 45);
  assert.equal(R.elapsed({ start: 300, ms: 1000 }, 16000), 16);
  assert.equal(R.elapsed({ start: 3000, ms: 5000 }, 1000), 5);
  assert.equal(R.clock(3605), '01:00:05');
});
test('rating, tags, filters, picking an unread title and whole-notebook search use saved data', () => {
  const next = { ...catalog[2], rating: 5, status: 2, favorite: true, shelf: true };
  const list = [catalog[1], next, logged];
  assert.deepEqual(R.tagsFrom('星星、星星 科学，夜晚;#历史'), ['星星', '科学', '夜晚', '历史']);
  assert.ok(
    R.matches(logged, { favorite: true, tag: '科学', rating: 3, quotes: true, review: true }),
  );
  assert.ok(!R.matches(logged, { rating: 5 }));
  assert.deepEqual(R.candidates(list, list, 'want'), []);
  assert.deepEqual(R.candidates(list, list, 'new'), [catalog[1]]);
  assert.deepEqual(R.candidates(list, [next, logged], 'shown'), [logged]);
  assert.deepEqual(R.candidates(list, list, 'favorite'), [logged]);
  assert.deepEqual(filterBooks(list, { order: 'rating' }), [next, logged, catalog[1]]);
  assert.deepEqual(filterBooks(list, { query: '小小的发现' }), [logged]);
  assert.equal(filterBooks(list, { order: 'progress' })[0].id, logged.id);
  assert.equal(R.entries(list, 'quote', '星星 序')[0].location, '序');
  assert.equal(R.entries(list, 'session', '发现')[0].idx, 'a');
  assert.equal(R.entries(list, 'review')[0].text, '看完的感受');
});
test('batch paste preserves existing records and skips duplicates, even when mixing formats', () => {
  const rows = F.parseList(
    '《' + book.title + '》——作者\n测试 | 某人 | 其他\n测试\n《测试二》——作者',
    [logged],
    'shelf',
    norm,
  );
  assert.equal(rows.length, 4);
  assert.equal(rows[0].reason, '已在书架');
  assert.equal(rows[2].reason, '本次重复');
  let id = 0;
  const next = F.addList(rows, [logged], 'shelf', () => String(++id), 777);
  assert.equal(next.length, 3);
  assert.equal(next[1].author, '作者');
  assert.deepEqual(next[2], logged);
  const existing = { ...logged, shelf: false };
  const joined = F.addList(
    F.parseList(book.title, [existing], 'shelf', norm),
    [existing],
    'shelf',
    () => '',
    88,
  );
  assert.equal(joined[0].added, 88);
  assert.deepEqual(joined[0].quotes, book.quotes);
  assert.equal(F.parseList('书名\t作者\t分类\n甲\t乙\t丙', [], 'rec', norm)[0].category, '丙');
  assert.throws(() => F.parseList('甲\n'.repeat(2001), [], 'rec', norm));
});
test('export files preserve readable text, prevent executable spreadsheet cells and escape calendar lines', () => {
  const sample = {
    ...logged,
    title: '含「,」和"引号"的书',
    author: '=1+1',
    review: '第一行\n第二行|\t表格',
    plan: {
      start: '2024-02-29',
      end: '2024-03-01',
      goal: '一；二,三;四\n下一行' + '宇宙'.repeat(79),
    },
  };
  const csv = F.csv([sample]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"\'=1+1"'));
  assert.equal(F.parseList(csv, [], 'shelf', norm)[0].title, sample.title);
  const md = F.notebook([sample]);
  for (const word of ['旧笔记', '第一行', '小小的发现', '00:22:30', '一颗星。'])
    assert.ok(md.includes(word));
  const cal = F.calendar([sample], new Date('2025-01-01T00:00Z'));
  for (const line of cal.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75);
  const unfolded = cal.replace(/\r\n /g, '');
  assert.ok(unfolded.includes('DTEND;VALUE=DATE:20240302'));
  assert.ok(unfolded.includes('三\\;四\\n下一行'));
  assert.ok(!cal.includes('VALARM'));
});
