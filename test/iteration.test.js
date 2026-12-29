'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const create = require('../src/library.js');
const R = require('../src/reading.js');
const A = require('../src/arrange.js');
const I = require('../src/interaction.js');
const F = require('../src/files.js');
const C = require('../src/clippings.js');
const B = require('../src/bookshelf.js');
const { catalog } = require('../src/catalog.js');
const row = (id, position, seconds, day = '2024-04-22', round = 1, unit = 'page') => ({
  id,
  position,
  seconds,
  day,
  round,
  unit,
  note: '',
});

function shared(lib, label) {
  const check = (s, run) => test(label + ' · ' + s, run);
  const a = {
    ...lib.picks[0],
    shelf: true,
    status: 1,
    tags: ['科普', '天文'],
    collections: ['寒假', '2026 必读'],
    review: '星星在哪里？',
    paused: true,
    quotes: [{ text: '问一个问题', location: '第 1 章', note: '从这里出发' }],
  };
  const b = { ...lib.picks[1], shelf: true, rec: false, tags: ['天文'], collections: ['寒假'] };
  const c = { ...lib.picks[2], shelf: false };
  const books = [a, b, c];
  const unpack = (x) => R.unpack(JSON.parse(JSON.stringify(x)), lib.restore, lib.validate);
  check('推荐支持按不同字段和空白组合检索，批注与书单可检索', () => {
    for (const [query, title] of [
      [' 霍金 \n 黑洞 ', '时间简史'],
      ['费曼\t物理', '费曼物理学讲义'],
    ])
      assert.ok(lib.filterBooks(lib.picks, { page: 'rec', query }).some((x) => x.title === title));
    assert.equal(lib.filterBooks(books, { query: '霍金  火星不存在' }).length, 0);
    assert.deepEqual(lib.filterBooks(books, { query: '寒假 出发 1 章' }), [a]);
    assert.equal(R.entries(books, 'quote', '2026 这里 问题', a.id)[0].note, '从这里出发');
    assert.equal(R.entries(books, 'quote', '这里', b.id).length, 0);
    assert.equal(R.entries(books, 'review', '星星', a.id).length, 1);
    assert.equal(B.inProgress(books).length, 0);
    assert.deepEqual(
      B.inProgress([{ ...a, paused: false }]).map((x) => x.id),
      [a.id],
    );
    assert.ok(R.matches(a, { paused: true, collection: '2026 必读' }));
    assert.ok(!R.matches(b, { paused: true }));
  });
  check('旧备份 v1–v4 与 v4 可选字段、回收站和年度目标往返', () => {
    for (const version of [1, 2, 3, 4]) {
      const old = { ...a, quotes: [{ text: '旧版金句', location: '' }] };
      delete old.paused;
      delete old.collections;
      const loaded = unpack({ version, books: [old], collection: lib.edition.collection });
      const book = loaded.books.find((x) => x.id === a.id);
      assert.deepEqual(book.quotes, old.quotes);
      assert.equal(book.paused, undefined);
      assert.equal(book.collections, undefined);
      const again = unpack(R.pack(loaded.books, loaded, lib.edition.collection));
      assert.deepEqual(again, loaded);
    }
    const full = {
      goals: { 2025: 12 },
      bin: [{ book: { ...a, id: 'moved' }, deleted: 8418 }],
      books,
    };
    assert.deepEqual(unpack(R.pack(books, full, lib.edition.collection)), full);
    assert.deepEqual(
      lib.validate([{ ...a, collections: [' A ', 'A', '2026 必读'] }])[0].collections,
      ['A', '2026 必读'],
    );
    for (const patch of [
      { paused: 1 },
      { paused: null },
      { collections: {} },
      { collections: [''] },
      { collections: ['a\nb'] },
      { collections: ['x'.repeat(41)] },
      { collections: Array(21).fill('a') },
      { quotes: [{ text: 'z', note: 5 }] },
    ])
      assert.throws(() => unpack({ version: 4, books: [{ ...a, ...patch }] }));
    assert.equal(lib.validate([{ ...a, status: 0 }])[0].paused, false);
    assert.equal(I.statusChange(books, a.id, 2).book.paused, false);
    assert.equal(lib.completionPatch(a, '2026-04-18').paused, false);
    assert.equal(R.record(a, row('one', 42, 300), { complete: true }).paused, false);
  });
  check('批量预览不修改原书，合并去重，移出书架保留推荐并回收独立书', () => {
    const original = structuredClone(books);
    const ids = new Set(books.map((x) => x.id));
    const sample = A.batch(books, ids, { field: 'tags', value: ['新书', '天文', '新书'] }, 40);
    assert.equal(sample.count, 2);
    assert.deepEqual(sample.next[0].tags, ['科普', '天文', '新书']);
    assert.equal(sample.next[2], c);
    const change = (field, value, remove = false) =>
      A.batch(books, ids, { field, value, remove }, 4500);
    assert.equal(change('category', '自然').next[0].category, '自然');
    assert.equal(change('status', 2).next[0].paused, false);
    assert.equal(change('status', 1).next[0].paused, false);
    assert.deepEqual(change('tags', ['天文'], true).next[0].tags, ['科普']);
    assert.deepEqual(change('collections', ['专题 A', '寒假']).next[1].collections, [
      '寒假',
      '专题 A',
    ]);
    assert.deepEqual(change('collections', ['寒假'], true).next[0].collections, ['2026 必读']);
    const drop = change('shelf', false);
    assert.equal(drop.count, 2);
    assert.deepEqual(drop.removed, [{ book: b, deleted: 4500 }]);
    assert.equal(drop.next[0].shelf, false);
    assert.equal(drop.next[0].rec, true);
    assert.deepEqual(drop.next[0].quotes, a.quotes);
    assert.deepEqual(lib.validate(drop.next), drop.next);
    assert.throws(() => change('status', 3));
    assert.throws(() =>
      change(
        'collections',
        Array.from({ length: 21 }, (_, i) => String(i)),
      ),
    );
    assert.deepEqual(books, original);
  });
  check('分类、标签、书单重命名与合并只影响目标记录', () => {
    const rows = [
      { ...a, category: '科幻' },
      { ...b, category: '科幻文学' },
    ];
    const renamed = A.editLabels(rows, 'category', '科幻', '科幻文学');
    assert.equal(renamed.count, 1);
    assert.equal(renamed.merged, true);
    assert.deepEqual(A.labels(renamed.next, 'category'), [['科幻文学', 2]]);
    assert.deepEqual(A.editLabels(rows, 'tags', '天文', '科普').next[0].tags, ['科普']);
    assert.deepEqual(A.editLabels(rows, 'collections', '寒假', '2026 必读').next[0].collections, [
      '2026 必读',
    ]);
    assert.deepEqual(A.editLabels(rows, 'tags', '天文', null).next[1].tags, []);
    assert.throws(() => A.editLabels(rows, 'category', '科幻', null));
    assert.throws(() => A.editLabels(rows, 'tags', '天文', '两个 标签'));
    assert.equal(A.editLabels(rows, 'collections', '寒假', '春日 专题').count, 2);
    assert.equal(rows[0].category, '科幻');
  });
  check('多书 Kindle、跨位置配对、重放和已有金句补批注', () => {
    const snippet = (book, info, text) =>
      book + '\r\n- ' + info + '\r\n\r\n' + text + '\r\n==========\r\n';
    const high = snippet(
      '时间简史 (斯蒂芬·霍金)',
      'Your Highlight on Page 8 | Location 109-112 | Added on Tuesday',
      '一段高亮',
    );
    const note = snippet(
      '时间简史 (斯蒂芬·霍金)',
      '您在位置 #110 的笔记 | 添加于 2026 年',
      '专属想法',
    );
    const other = snippet(
      '另一本书 (作者乙)',
      '您在第 33 页（位置 #31-32）的标注 | 添加于',
      '第二段',
    );
    const free = snippet(
      '另一本书 (作者乙)',
      'Your Note at location 400 | Added on Monday',
      '独立想法',
    );
    const raw =
      '\uFEFF' +
      note +
      high +
      high +
      other +
      free +
      snippet('书名', 'Your Bookmark at location 123', '') +
      '无效记录';
    const result = C.preview(raw, books, lib.norm);
    assert.equal(result.groups.length, 2);
    assert.equal(result.count, 3);
    assert.equal(result.duplicates, 1);
    assert.equal(result.skipped, 2);
    const merged = C.apply(result, books, () => 'clip-1', 69);
    assert.equal(merged.length, books.length + 1);
    assert.equal(merged[0].author, '作者乙');
    assert.match(merged[0].notes, /独立想法/);
    assert.deepEqual(merged[1].quotes.at(-1), {
      text: '一段高亮',
      note: '专属想法',
      location: '第 8 页 · 位置 109-112',
    });
    assert.deepEqual(lib.validate(merged), merged);
    assert.equal(C.preview(raw, merged, lib.norm).count, 0);
    const justText = C.apply(C.preview(high, books, lib.norm), books, () => 'unused');
    const supplement = C.preview(high + note, justText, lib.norm);
    assert.equal(supplement.groups[0].merged, 1);
    assert.equal(supplement.groups[0].added, 0);
    const separate = C.preview(note, justText, lib.norm);
    assert.equal(separate.groups[0].merged, 1);
    assert.equal(separate.groups[0].quotes.at(-1).note, '专属想法');
  });
  check('微信读书支持想法在原文前后、章节、书名缺省和格式容错', () => {
    const text =
      '《时间简史》\n霍金\n3个想法\n第一章 星空\n◆ 2026/12/24 发表想法\n一条想法\n原文：星光\n◆ 新的视角\n我的批注：第二条\n## 后记\n>> 尾声摘录\n-- 来自微信读书';
    const parsed = C.preview(text, books, lib.norm);
    assert.equal(parsed.groups[0].old, a);
    assert.equal(parsed.count, 3);
    assert.deepEqual(parsed.groups[0].quotes.slice(-3), [
      { text: '星光', note: '一条想法', location: '第一章 星空' },
      { text: '新的视角', note: '第二条', location: '第一章 星空' },
      { text: '尾声摘录', location: '后记' },
    ]);
    const clip = '◆ 文字\n◆ 文字';
    assert.equal(C.preview(clip, books, lib.norm).missing, 2);
    assert.equal(C.preview(clip, books, lib.norm, a).duplicates, 1);
    const review = '《时间简史》\n◆ 2026/12/24 发表书评\n读完再看看天空。';
    const more = C.apply(C.preview(review, books, lib.norm), books, () => 'test');
    assert.equal(more[0].review, a.review + '\n\n读完再看看天空。');
    assert.equal(C.preview(review, more, lib.norm).count, 0);
    assert.equal(C.preview('杂乱的说明文字', books, lib.norm, a).count, 0);
    assert.throws(() => C.parse('坏格式\0'));
    assert.throws(() => C.parse('x'.repeat(64001)));
  });
  check('多段微信读书导出按标题分组，详情指定的同名书优先，超限时拒绝全部导入', () => {
    const joined =
      '# 时间简史\n作者：霍金\n## 第一章\n◆ 宇宙的开端\n—— 来自微信读书\n\n《新标题》\n作者：甲\n第二章\n◆ 一条摘录';
    const alternate = { ...a, id: 'earlier', shelf: false };
    const grouped = C.preview(joined, [alternate, ...books], lib.norm, { id: 'earlier' });
    assert.equal(grouped.groups.length, 2);
    assert.equal(grouped.groups[0].old, alternate);
    assert.equal(grouped.groups[0].quotes.at(-1).text, '宇宙的开端');
    assert.equal(grouped.groups[1].author, '甲');
    assert.equal(grouped.groups[1].quotes[0].location, '第二章');
    assert.throws(() => C.parse('◆ 行\n'.repeat(5001)), /5000/);
  });
  check('Obsidian YAML 可解析且不可被多行书名插入字段，书单不带私人手记', () => {
    const book = {
      ...a,
      title: '书: "#[]"\n---\nother: yes\u2028#题',
      author: '1: 2',
      notes: '个人笔记',
      priorReads: ['2024-04-30'],
      sessions: [row('r1', 23, 500), row('r2', 27, 1500, '2026-01-02', 2)],
      tags: ['a:b', '#页间'],
      rating: 5,
      updated: 259200000,
    };
    const doc = F.bookNote(book);
    assert.ok(doc.startsWith('---\n'));
    const yaml = doc.split('\n---\n')[0].slice(4);
    const fields = Object.fromEntries(
      yaml
        .split('\n')
        .map((s) => [s.slice(0, s.indexOf(':')), JSON.parse(s.slice(s.indexOf(':') + 1))]),
    );
    assert.deepEqual(fields, {
      title: book.title,
      author: book.author,
      category: book.category,
      status: '在读',
      rating: 5,
      tags: book.tags,
      collections: book.collections,
      finished: null,
      updated: '1970-01-04T00:00:00.000Z',
      paused: true,
    });
    for (const word of [
      '推荐理由',
      '个人笔记',
      '我的批注',
      '从这里出发',
      '第 1 次阅读',
      '第 2 次阅读',
      '00:25:00',
      '星星在哪里',
    ])
      assert.ok(doc.includes(word), word);
    const subset = F.collection([book, b], '2026 必读');
    assert.ok(subset.includes('1 本'));
    assert.ok(
      !subset.includes('个人笔记') && !subset.includes('从这里出发') && !subset.includes(b.title),
    );
  });
}
if (require.main === module) shared(create(catalog), 'Library');
module.exports = shared;

test('高亮对正则符号、HTML 与重叠片段只返回原始文本切片', () => {
  const phrase = '<img src=x onerror=alert(1)> 黑洞 黑 *[?] LENS';
  const query = '黑 黑洞  *[?] <img  (1)  Lens';
  const pieces = I.highlighter(query)(phrase);
  assert.equal(pieces.map(([s]) => s).join(''), phrase);
  assert.deepEqual(
    pieces.filter(([, v]) => v).map(([s]) => s),
    ['<img', '(1)', '黑洞', '黑', '*[?]', 'LENS'],
  );
  assert.equal(I.highlighter(' \n\t  '), null);
  assert.equal(I.highlighter('x'.repeat(4097)), null);
  assert.deepEqual(I.highlighter('.*')('普通字符'), [['普通字符', false]]);
});
test('速度和剩余耗时按有效计时加权，过滤倒页、百分比、短读与异常值', () => {
  const sample = {
    status: 1,
    totalPages: 150,
    sessions: [row('a', 10, 0), row('b', 20, 600), row('c', 30, 600)],
  };
  assert.deepEqual(R.readingSpeed(sample), {
    pagesPerHour: 60,
    remainingSeconds: 7200,
    samples: 2,
    historical: false,
  });
  assert.equal(R.speedText(sample), '约 60 页/小时 · 预计还需 2 小时读完');
  const speed = (sessions) => R.readingSpeed({ status: 1, sessions });
  assert.equal(speed([row('a', 100, 300)]), null);
  assert.equal(
    speed([row('a', 10, 90), row('b', 50, 5), row('c', 31, 9), row('d', 9412, 3600)]),
    null,
  );
  assert.equal(
    speed([row('a', 10, 0), row('b', 19, 90, undefined, 1, 'percent'), row('c', 42, 540)]),
    null,
  );
  assert.equal(speed([...sample.sessions, row('d', 60, 300)]).pagesPerHour, 60);
  assert.equal(speed([row('a', 0, 0), row('b', null, 90), row('c', 5, 210)]).pagesPerHour, 60);
  assert.deepEqual(
    R.readingSpeed({
      ...sample,
      priorReads: ['2024-04-22'],
      sessions: [...sample.sessions, row('d', 12, 380, '2024-05-01', 2)],
    }),
    { pagesPerHour: 60, remainingSeconds: 8280, samples: 2, historical: true },
  );
  assert.equal(speed(sample.sessions).remainingSeconds, null);
  assert.equal(R.speedText({ ...sample, status: 2 }), '');
});
test('年度热力图从周一开始，闰年 366 格和罕见的 54 列布局均不丢天数', () => {
  const book = {
    id: 'reading',
    sessions: [0, 840, 900, 1800, 3600].map((s, i) =>
      row('s' + i, 10 + i, s, '2024-02-' + (25 + i)),
    ),
    priorReads: ['2024-02-29T11:00'],
    finishedAt: '2024-02-29',
  };
  const days = R.timeline([book]);
  const leap = R.heatmap(days, '2024', '2024-03-01');
  assert.equal(leap.cells.length, 366);
  assert.equal(leap.cells[0].weekday, 0);
  assert.equal(leap.cells.at(-1).day, '2024-12-31');
  assert.deepEqual(
    leap.cells.slice(54, 60).map((c) => c.level),
    [0, 1, 1, 2, 3, 4],
  );
  assert.equal(leap.cells[59].finished, 1);
  assert.equal(leap.cells[59].seconds, 3600);
  assert.equal(leap.longest, 5);
  assert.equal(leap.streak, 5);
  assert.equal(R.heatmap(days, 2026, '2026-02-18').cells.length, 365);
  assert.equal(R.heatmap(days, 2012, '2026-02-18').weeks, 54);
  assert.equal(R.heatmap(days, 2024, '2024-03-02').streak, 0);
  assert.throws(() => R.heatmap(days, 12345, '2024-03-02'));
});
test('当前连续阅读可跨年，年度最长从元旦重新计算，忽略未来日期', () => {
  const days = R.timeline([
    { id: 'a', priorReads: ['2025-12-31', '2026-01-01', '2026-01-02'], finishedAt: '2026-01-03' },
  ]);
  const data = R.heatmap(days, 2026, '2026-01-02');
  assert.equal(data.streak, 3);
  assert.equal(data.longest, 2);
  assert.equal(R.heatmap(days, 2025, '2026-02-01').longest, 1);
});
test('倒计时到点封顶，转正计时保留读过的时长，暂停和异常输入安全', () => {
  const timer = { start: 1000, ms: 15000 };
  const down = R.timerMode(timer, 25, 9000);
  assert.equal(R.timerView(down, 9000).display, '00:25:00');
  assert.equal(R.timerView(down, 10000).display, '00:24:59');
  assert.deepEqual(R.timerMode(down, 25, 10000), down, '重新点选相同模式不能重置倒计时');
  assert.deepEqual(R.timerView(down, 9000000), {
    duration: 1523,
    display: '00:00:00',
    countdown: true,
    done: true,
  });
  const again = R.timerMode(down, 0, 9000000);
  assert.equal(R.timerView(again, 9002000).duration, 1525);
  assert.equal(R.timerView({ ...down, start: 0, ms: 25000 }, 9999999).display, '00:24:58');
  for (const n of [-1, 1.2, NaN, 1441]) assert.throws(() => R.timerMode(timer, n, 0));
});
test('划线导入限制文件类型、大小、MIME 和缺失文件', async () => {
  const ok = (name, size, type) => I.acceptFile({ name, size, type }, 'clippings');
  assert.ok(await ok('My Clippings.txt', 100, 'text/plain'));
  assert.ok(await ok('微信读书.MD', 12, 'text/markdown'));
  assert.ok(!(await ok('a.txt', 12, 'text/html')));
  assert.ok(!(await ok('a.md', 8 * 1024 * 1024 + 1, 'text/plain')));
  assert.ok(!(await ok('a.md', 0, 'text/plain')));
  assert.ok(!(await ok('a.html', 12, 'text/plain')));
});
