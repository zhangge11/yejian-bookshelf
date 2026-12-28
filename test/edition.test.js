'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { catalog } = require('../src/catalog.js');
const create = require('../src/library.js');
const R = require('../src/reading.js');

// Edition packages can run this contract against their own factory without
// copying tests or distributing their local content with the public repo.
function checkEdition(name, extension, count) {
  const original = structuredClone(catalog);
  let id = 0;
  const lib = create(catalog, extension, () => 'added-' + ++id);
  const get = (raw) => R.unpack(JSON.parse(JSON.stringify(raw)), lib.restore, lib.validate);
  test(name + ' uses the shared catalog, validation and v1–v3 migration', () => {
    assert.deepEqual(catalog, original);
    assert.equal(catalog.length, 48);
    assert.equal(lib.picks.length, count);
    assert.equal(new Set(lib.picks.map((x) => lib.norm(x.title))).size, count);
    assert.deepEqual(lib.validate(lib.picks), lib.picks);
    assert.deepEqual(get({ version: 1, books: [] }).books, lib.picks);
    for (const version of [2, 3, 4]) {
      const data = { version, books: lib.picks, collection: lib.edition.collection };
      assert.deepEqual(get(data).books, lib.picks);
      for (const patch of [
        { rec: false, shelf: false },
        { shelf: false, plan: { start: '2026-01-12', end: '2026-01-13', goal: '一章' } },
        { category: '  ' },
      ])
        assert.throws(
          () => get({ ...data, books: [{ ...lib.picks[0], ...patch }] }),
          /分类或书架状态有误/,
        );
      assert.throws(
        () => get({ ...data, books: [lib.picks[0], lib.picks[0]] }),
        /书籍标识缺失或重复/,
      );
    }
  });
  test(name + ' round trips the complete v4 payload without resurrecting removed picks', () => {
    const row = {
      ...lib.picks[0],
      shelf: true,
      rec: false,
      category: '自己的分类',
      notes: '我的笔记',
      review: '二读后补记',
      finishedAt: '2026-10-20T12:24',
      status: 2,
      priorReads: ['2020-05-01', '2024-02-29T18:12'],
      quotes: [
        { text: '摘录甲', location: '前言' },
        { text: '乙', location: '后记' },
      ],
      cover: 'data:image/webp;base64,UklGRg==',
      rating: 5,
      totalPages: 312,
      tags: ['重读', '好书'],
      favorite: true,
      plan: { start: '2026-10-01', end: '2026-10-20', goal: '三周读完' },
      sessions: [1, 2, 3].map((round) => ({
        id: 's' + round,
        day: '2026-10-0' + round,
        seconds: 325,
        position: 45,
        unit: 'page',
        note: '重读 ' + round,
        round,
      })),
    };
    const meta = {
      goals: { 2026: 12, 2027: 30 },
      bin: [{ deleted: 456789, book: { ...row, id: 'bin', title: '回收站' } }],
    };
    const data = R.pack([row], meta, lib.edition.collection);
    assert.deepEqual(get(data), { books: [row], ...meta });
    assert.deepEqual(get({ ...data, collection: 'other-edition' }), { books: [row], ...meta });
    assert.deepEqual(get({ ...data, books: [] }).books, []);
    assert.deepEqual(get(R.pack([row], meta)), { books: [row], ...meta });
    assert.equal(lib.restorePicks([], () => 'pick-' + ++id).length, count);
    assert.deepEqual(catalog, original);
  });
  return lib;
}

checkEdition('Public', null, 48);
const sample = checkEdition(
  'Example extension',
  ({ catalog }) => {
    catalog[0].reason = '自定义推荐';
    catalog.push({ ...catalog[0], title: '扩展书目', id: 'sample' });
    return {
      catalog,
      collection: 'demo',
      badge: () => '★★',
      art: () => 'sample-art',
      planner: { label: '扩展计划' },
      afterRestore: (rows, data) =>
        data.collection === 'demo' ? rows : rows.concat(catalog.at(-1)),
    };
  },
  49,
);
test('a plugin only augments legacy imports and leaves the public library unchanged', () => {
  assert.equal(sample.edition.badge(sample.picks[0]), '★★');
  assert.equal(sample.edition.planner.label, '扩展计划');
  assert.equal(sample.restore({ version: 3, books: [] }).length, 1);
  assert.equal(sample.restore({ version: 4, books: [] }).length, 0);
  assert.notEqual(sample.picks[0].reason, catalog[0].reason);
  assert.equal(create(catalog).edition.planner, undefined);
});
module.exports = checkEdition;
