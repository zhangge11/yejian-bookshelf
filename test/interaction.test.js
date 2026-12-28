'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const wait = require('node:timers/promises').setTimeout;
const I = require('../src/interaction.js');
const Reading = require('../src/reading.js');
const { catalog } = require('../src/catalog.js');
const library = require('../src/library.js')(catalog);

test('sort follows only the bookshelf, ignores unsupported choices and tolerates blocked storage', () => {
  const options = ['new', 'progress', 'update'];
  const values = new Map();
  const open = () =>
    I.sortPreference(options, () => ({
      getItem: (k) => values.get(k),
      setItem: (k, v) => values.set(k, v),
    }));
  const first = open();
  assert.equal(first.read('all'), 'new');
  first.save('all', 'progress');
  first.save('rec', 'update');
  assert.equal(first.read('rec'), 'new');
  assert.equal(first.read('all'), 'progress');
  assert.equal(open().read('all'), 'progress');
  assert.deepEqual([...values], [['yejian.books.v2.sort', 'progress']]);
  values.set('yejian.books.v2.sort', 'constructor');
  assert.equal(open().read('all'), 'new');
  const local = I.sortPreference(options, () => {
    throw Error('disabled');
  });
  local.save('all', 'progress');
  assert.equal(local.read('all'), 'progress');
});

test('composition cancels a pending query and emits just the final text; clear, detach and navigation cancel immediately', async () => {
  const field = Object.assign(new EventTarget(), { value: 'stale', isConnected: true });
  const calls = [];
  const cancel = I.bindSearch(field, (value) => calls.push(value), 10);
  const fire = (name, composing = false) =>
    field.dispatchEvent(Object.assign(new Event(name), { isComposing: composing }));
  fire('input');
  fire('compositionstart');
  field.value = 'shijian';
  fire('input', true);
  fire('input');
  await wait(24);
  assert.deepEqual(calls, []);
  field.value = '时间';
  fire('compositionend');
  fire('input');
  field.value = '时间简史';
  fire('input');
  await wait(24);
  assert.deepEqual(calls, ['时间简史']);
  field.value = 'draft';
  fire('input');
  field.value = '';
  fire('input');
  assert.deepEqual(calls, ['时间简史', '']);
  field.value = 'late';
  fire('input');
  cancel();
  await wait(24);
  field.isConnected = false;
  fire('input');
  await wait(24);
  assert.deepEqual(calls, ['时间简史', '']);
});

test('status change can be undone while filtered out, and today is always opt-in', () => {
  const prev = Object.freeze({
    ...catalog[0],
    shelf: true,
    status: 1,
    updated: 777,
    review: '保存',
    priorReads: ['2023-12-31'],
  });
  const rows = Object.freeze([prev, catalog[1]]);
  const result = I.statusChange(rows, prev.id, 2, 999);
  assert.equal(result.next[0].status, 2);
  assert.equal(result.next[0].finishedAt, undefined);
  assert.equal(library.filterBooks(result.next, { filter: 1 }).length, 0);
  const dated = result.markToday('2026-03-09');
  assert.equal(dated[0].finishedAt, '2026-03-09');
  assert.equal(dated[0].review, '保存');
  assert.strictEqual(result.previous, rows);
  assert.strictEqual(library.filterBooks(result.previous, { filter: 1 })[0], prev);
  assert.equal(prev.updated, 777);
  assert.equal(I.statusChange([{ ...prev, finishedAt: '2026-01-02' }], prev.id, 2).markToday, null);
  assert.equal(I.statusChange(rows, prev.id, 0).markToday, null);
  assert.equal(I.statusChange(rows, prev.id, 42), null);
  assert.equal(I.statusChange(rows, 'missing', 1), null);
});

test('cached search covers extracts, tags and plans, and updates on replacement', () => {
  let reads = 0;
  const b = {
    ...catalog[0],
    get notes() {
      reads++;
      return 'Early Note';
    },
    tags: ['April'],
    quotes: [{ text: 'Nebula', location: 'Volume 1' }],
  };
  for (const query of ['NOTE', 'neBula', 'early'])
    assert.equal(library.filterBooks([b], { query }).length, 1);
  assert.equal(reads, 1);
  for (const query of ['nebula april', 'volume'])
    assert.equal(Reading.entries([b], 'quote', query).length, 1);
  assert.equal(reads, 2);
  const edited = { ...b, notes: 'New', quotes: [], plan: { goal: 'Chapter 3' } };
  assert.deepEqual(Reading.entries([edited], 'all', 'Nebula'), []);
  assert.deepEqual(library.filterBooks([edited], { query: 'EARLY' }), []);
  assert.equal(library.filterBooks([edited], { query: 'chapter 3' }).length, 1);
});

test('file revision protocol keeps missing, empty, corrupt and successful data distinct', () => {
  const hash = '1234abcd'.repeat(8);
  assert.deepEqual(I.snapshot('missing\n'), { raw: null, revision: null });
  assert.deepEqual(I.snapshot(hash + '\n '), { raw: ' ', revision: hash });
  assert.equal(I.snapshot(hash + '\n{\n  "version":4}').raw, '{\n  "version":4}');
  for (const bad of ['missing', 'missing\n{}', 'ok', '{}', null])
    assert.throws(() => I.snapshot(bad));
  assert.equal(I.savedRevision('ok:' + hash), hash);
  for (const bad of ['ok', 'ok:xyz', 'stale', hash, 'ok:' + hash + '1'])
    assert.equal(I.savedRevision(bad), null);
});

test('timer captions elide hours only below one hour and do not accept title separators or control characters', () => {
  assert.equal(I.timerMessage(true, Reading.clock(24), '时间简史'), 'yejian-timer|00:24|时间简史');
  assert.equal(
    I.timerMessage(true, Reading.clock(3661), 'A|\r\nB\u202e'),
    'yejian-timer|01:01:01|A B',
  );
  assert.equal(I.timerMessage(false, 'ignored', 'name'), 'yejian-timer|idle');
  assert.equal(I.timerMessage(true, Reading.clock(0), '|'), 'yejian-timer|00:00|阅读计时');
  assert.ok(I.timerMessage(true, '20:20:20', '📚'.repeat(999)).length < 240);
});

test('export results offer a reveal capability only on successful saves and never take filesystem paths', () => {
  const token = '0123456789abcdef'.repeat(2),
    type = 'yejian-export';
  const done = I.receipt({ type, state: 'saved', token });
  assert.equal(done.reveal, 'yejian-reveal|' + token);
  for (const state of ['failed', 'cancelled', 'blocked', 'missing', 'unavailable']) {
    const result = I.receipt({ type, state, token });
    assert.ok(result.message);
    assert.equal(result.reveal, null);
  }
  assert.equal(I.receipt({ type, state: 'saved', token: 'c:\\anything' }).reveal, null);
  assert.equal(I.receipt({ type, state: 'constructor' }), null);
  assert.equal(I.receipt({ type: 'other', state: 'saved', token }), null);
});

test('drop allowlist checks extensions, size, signatures, and advertised types', async () => {
  const file = (name, type, bytes) =>
    Object.assign(new Blob([Uint8Array.from(bytes)], { type }), { name });
  const png = [137, 80, 78, 71, 13, 10, 26, 10];
  assert.ok(await I.acceptFile(file('x.PNG', 'image/png', png), 'image'));
  assert.ok(await I.acceptFile(file('x.jpg', 'image/jpeg', [255, 216, 255]), 'image'));
  assert.ok(
    await I.acceptFile(
      file('x.webp', 'image/webp', [82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80]),
      'image',
    ),
  );
  for (const candidate of [
    file('x.svg', 'image/png', png),
    file('x.png', 'image/jpeg', png),
    file('x.png', 'image/png', [60, 62]),
    file('a.jpeg.exe', '', png),
    { name: 'large.jpg', size: 34 * 1024 * 1024, type: 'image/jpeg' },
  ])
    assert.equal(await I.acceptFile(candidate, 'image'), false);
  assert.ok(await I.acceptFile(file('Copy.JSON', 'application/json', [123, 125]), 'json'));
  assert.equal(
    await I.acceptFile(file('Copy.html', 'application/json', [123, 125]), 'json'),
    false,
  );
  assert.equal(
    await I.acceptFile({ name: 'x.json', size: 129 * 1024 * 1024, type: '' }, 'json'),
    false,
  );
});

test('shortcut coverage and application dialogs remain shared across editions', () => {
  for (const id of [
    'goalForm',
    'batchEntry',
    'pastRead',
    'template',
    'weekPlanner',
    'readLog',
    'journalEditor',
    'schedule',
    'editor',
    'tasteForm',
  ])
    assert.ok(I.forms.split(',').includes('#' + id));
  const dir = join(__dirname, '../src');
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.js')))
    assert.doesNotMatch(readFileSync(join(dir, name), 'utf8'), /\b(?:alert|confirm)\s*\(/);
});
