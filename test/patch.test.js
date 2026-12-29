'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const I = require('../src/interaction.js');
const C = require('../src/clippings.js');
const create = require('../src/library.js');
const { catalog } = require('../src/catalog.js');

const png = [137, 80, 78, 71, 13, 10, 26, 10];
const jpeg = [255, 216, 255, 224];
const webp = [82, 73, 70, 70, 9, 0, 0, 0, 87, 69, 66, 80];
const maxSize = 32 * 1024 * 1024;
function file(name, type, head = png, size = head.length) {
  const bytes = new Blob([Uint8Array.from(head)]);
  return { name, type, size, slice: (from, to) => bytes.slice(from, to) };
}
function shared(lib, label) {
  const check = (name, fn) => test(label + ' · ' + name, fn);
  check('剪贴板优先读取图片条目，兼容仅有 files 的来源，不截获普通文本', () => {
    const first = file('Screenshot', 'image/png');
    const second = file('copy.jpg', 'image/png');
    const item = { kind: 'file', type: 'image/png', getAsFile: () => first };
    const text = { kind: 'string', type: 'text/plain', getAsFile: () => assert.fail() };
    assert.equal(I.pastedImage({ items: [text, item], files: [second] }), first);
    assert.equal(I.pastedImage({ items: [item] }), first);
    assert.equal(I.pastedImage({ files: [second] }), second);
    assert.equal(
      I.pastedImage({
        items: [
          { ...item, getAsFile: () => null },
          {
            ...item,
            getAsFile: () => {
              throw Error('expired');
            },
          },
        ],
        files: [second],
      }),
      second,
    );
    const untyped = file('', '');
    assert.equal(
      I.pastedImage({ items: [{ kind: 'file', type: '', getAsFile: () => untyped }] }),
      untyped,
    );
    assert.equal(I.pastedImage({ files: [untyped, second] }), second);
    assert.equal(I.pastedImage({ items: [{ ...item, getAsFile: () => untyped }] }), untyped);
    assert.equal(
      I.pastedImage({ items: [{ ...item, getAsFile: () => file('x', 'text/html') }] }),
      null,
    );
    assert.equal(I.pastedImage({ items: [text], files: [] }), null);
    assert.equal(
      I.pastedImage({
        items: [{ ...item, type: 'text/html' }],
        files: [file('x.png', 'text/plain')],
      }),
      null,
    );
    assert.equal(I.pastedImage(null), null);
  });
  check('粘贴以真实图片头为准，文件选择和拖放仍要求后缀、类型与文件头一致', async () => {
    for (const image of [
      file('截图', 'image/png'),
      file(undefined, undefined),
      file('', ''),
      file('view.webp', 'image/png'),
      file('image.jpg', 'image/png', png, maxSize),
      file('任意名称', 'image/jpeg', jpeg),
      file('无后缀', '', webp),
      file('view.png', 'image/png', jpeg),
    ]) {
      assert.equal(await I.acceptFile(image, 'pasted-image'), true);
      assert.equal(await I.acceptFile(image, 'image'), false);
    }
    for (const image of [
      file('x.PNG', 'image/png'),
      file('x.jpg', 'image/jpeg', jpeg),
      file('x.webp', '', webp),
    ]) {
      assert.equal(await I.acceptFile(image, 'image'), true);
      assert.equal(await I.acceptFile(image, 'pasted-image'), true);
    }
  });
  check('粘贴拦截伪装、空值、截断文件、不可读内容及越界尺寸', async () => {
    const unreadable = file('x.png', 'image/png');
    unreadable.slice = () => {
      throw Error('unreadable');
    };
    for (const image of [
      null,
      unreadable,
      file('x.png', 'text/plain'),
      file('x.png', 42),
      file('x.png', 'application/octet-stream'),
      file('x.png', 'image/png', [60, 104, 116, 109, 108, 62]),
      file('x.png', 'image/png', png.slice(0, -1)),
      file('x.jpg', 'image/jpeg', [255, 216, 0]),
      file('x.webp', 'image/webp', webp.slice(0, -1)),
      file('x', 'image/gif', [71, 73, 70, 56]),
      file('x', 'image/png', [137]),
      ...[0, -1, NaN, 0.5, maxSize + 1, Infinity].map((size) =>
        file('x.png', 'image/png', png, size),
      ),
    ])
      assert.equal(await I.acceptFile(image, 'pasted-image'), false);
  });

  const base = { ...lib.picks[0], shelf: true, quotes: [], notes: '' };
  const snippet = (book, text, type = 'Highlight', at = '20') =>
    book +
    '\n- Your ' +
    type +
    ' at location ' +
    at +
    ' | Added on Tuesday\n\n' +
    text +
    '\n==========\n';
  check('按书筛选 Kindle，数量与重复批注随勾选变化，跳过样本不会消耗书籍 ID', () => {
    const old = snippet(base.title, '已有书摘录');
    const sample = snippet('模拟试读', '试读内容');
    const annotation = snippet('模拟试读', '样本批注', 'Note');
    const raw =
      old + old + sample + annotation + annotation + snippet('杂项', '独立笔记', 'Note', '30');
    const preview = C.preview(raw, [base], lib.norm);
    assert.equal(preview.groups.length, 3);
    const all = C.select(preview, () => true);
    assert.deepEqual([all.count, all.duplicates, all.fresh], [3, 2, 2]);
    const matched = C.select(preview, (g) => g.old);
    assert.deepEqual([matched.count, matched.duplicates, matched.fresh], [1, 1, 0]);
    const updated = C.apply(matched, [base], () => assert.fail('跳过的书不能创建'), 131);
    assert.equal(updated.length, 1);
    assert.equal(updated[0].quotes[0].text, '已有书摘录');
    assert.equal(updated[0].updated, 131);
    const none = C.select(preview, () => false);
    assert.deepEqual([none.count, none.duplicates, none.fresh], [0, 0, 0]);
    assert.equal(C.apply(none, [base], () => assert.fail())[0], base);
    const trial = C.select(preview, (g) => g.key === lib.norm('模拟试读'));
    assert.deepEqual([trial.count, trial.duplicates, trial.fresh], [1, 1, 1]);
    const rows = C.apply(trial, [base], () => 'clip-sample', 141);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].quotes[0].note, '样本批注');
    assert.equal(rows[0].shelf, true);
    assert.equal(rows[1], base);
    assert.equal(preview.groups.length, 3);
    assert.deepEqual(base.quotes, []);
    assert.deepEqual(lib.validate(rows), rows);
  });
  check('书籍详情的同名目标优先，补批注算更新，重放和未选中均不改原书', () => {
    const other = { ...base, id: 'other-copy' };
    const target = { ...base, id: 'chosen-copy', quotes: [{ text: '原文', location: '位置 20' }] };
    const before = [other, target];
    const raw = snippet(base.title, '补写批注', 'Note') + snippet('新书样本', '应跳过');
    const preview = (rows) => C.preview(raw, rows, lib.norm, { title: base.title, id: target.id });
    const selected = C.select(preview(before), (g) => g.old);
    assert.equal(selected.groups[0].old, target);
    assert.equal(selected.groups[0].merged, 1);
    assert.equal(selected.count, 1);
    const saved = C.apply(selected, before, () => assert.fail());
    assert.equal(saved[0], other);
    assert.equal(saved[1].quotes[0].note, '补写批注');
    assert.equal(target.quotes[0].note, undefined);
    const replay = C.select(preview(saved), (g) => g.old);
    assert.equal(replay.count, 0);
    assert.equal(replay.duplicates, 1);
    assert.equal(C.apply(replay, saved, () => assert.fail())[1], saved[1]);
  });

  check('非表单取消文案可定制且经过转义，保留两种表单默认值和确认行为', () => {
    let box;
    const document = {
      querySelector: () => null,
      createElement: () => {
        const controls = { '#stay': {}, '#proceed': {} };
        return {
          setAttribute() {},
          addEventListener() {},
          querySelector: (k) => controls[k],
          showModal() {},
          close() {},
          remove() {},
        };
      },
      body: {
        append(node) {
          box = node;
        },
      },
    };
    const make = vm.runInNewContext(
      fs.readFileSync(require.resolve('../src/dialogs.js'), 'utf8') + '\ncreateDialogs',
      { window: {}, document },
    );
    const { ask } = make({
      dialog: { addEventListener() {} },
      esc: (text) => text.replaceAll('<', '&lt;'),
    });
    for (const [destructive, label, expected] of [
      [false, undefined, '返回编辑'],
      [true, undefined, '继续编辑'],
      [false, '取消', '取消'],
      [true, '取消', '取消'],
      [false, '<取消', '&lt;取消'],
    ]) {
      let changes = 0;
      const open = () => ask('标题', '说明', '确认', () => changes++, destructive, label);
      open();
      assert.ok(box.innerHTML.includes('id="stay" autofocus>' + expected + '</button>'));
      box.querySelector('#stay').onclick();
      assert.equal(changes, 0);
      open();
      box.querySelector('#proceed').onclick();
      assert.equal(changes, 1);
    }
  });
}
if (require.main === module) shared(create(catalog), 'Library');
module.exports = shared;
