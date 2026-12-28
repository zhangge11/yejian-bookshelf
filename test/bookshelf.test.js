'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { readFileSync, readdirSync } = require('node:fs');
const { progressInfo, inProgress } = require('../src/bookshelf.js');
const { captionMessage } = require('../src/landscape.js')();

const today = '2026-02-20';
const session = { round: 1, day: '2026-02-18', seconds: 480, position: 126, unit: 'page' };

test('resume pairs the latest recorded position with the last session and total duration', () => {
  const book = {
    totalPages: 300,
    sessions: [session, { ...session, day: today, seconds: 4200, position: null }],
  };
  assert.deepEqual(progressInfo(book, today), {
    caption: '已读 42% · 第 126/300 页',
    percent: 42,
    day: today,
    recent: '最近阅读 今天 · 累计 1 小时 18 分钟',
  });
});

test('resume never invents page counts, percentages or timestamps', () => {
  const show = (row) => progressInfo({ sessions: [row] }, today);
  assert.equal(show(session).caption, '第 126 页');
  assert.equal(show(session).percent, null);
  assert.equal(show(session).recent, '最近阅读 2026.02.18 · 累计 8 分钟');
  assert.equal(show({ ...session, unit: 'percent', position: 0 }).caption, '已读 0%');
  assert.equal(show({ ...session, unit: 'percent', position: 64 }).caption, '已读 64%');
  assert.equal(show({ ...session, position: null }).caption, '');
  assert.deepEqual(progressInfo({}, today), {
    caption: '',
    recent: '',
    percent: null,
    day: undefined,
  });
});

test('rereading resets progress but keeps lifetime reading time', () => {
  const info = progressInfo({ priorReads: ['2026-02-19T10:00'], sessions: [session] }, today);
  assert.equal(info.caption, '');
  assert.equal(info.percent, null);
  assert.equal(info.recent, '累计 8 分钟');
});

test('only books being read on this shelf can be cycled, without sorting the library itself', () => {
  const list = Object.freeze([
    { id: 'older', shelf: true, status: 1, updated: 10 },
    { id: 'plan', shelf: false, status: 1, updated: 66 },
    { id: 'finished', shelf: true, status: 2, updated: 55 },
    { id: 'want', shelf: true, status: 0, updated: 88 },
    { id: 'newer', shelf: true, status: 1, updated: 20 },
  ]);
  assert.deepEqual(
    inProgress(list).map((b) => b.id),
    ['newer', 'older'],
  );
  assert.equal(list[0].id, 'older');
  assert.deepEqual(inProgress([]), []);
});

test('the frame bridge accepts opaque hex colors only', () => {
  assert.equal(captionMessage('night', '#152532', '#F1F0E6'), 'yejian-theme|dark|#152532|#F1F0E6');
  for (const period of ['day', 'morning']) {
    assert.equal(
      captionMessage(period, '#F2F6F8', '#202d29'),
      'yejian-theme|light|#F2F6F8|#202d29',
    );
  }
  for (const token of [
    '#FFF',
    '#12345678',
    'CanvasText',
    'rgba(0,0,0,1)',
    '',
    '#abcdgg',
    '#abcdef|foo',
  ]) {
    assert.equal(captionMessage('day', token, '#FFFFFF'), null);
    assert.equal(captionMessage('night', '#000000', token), null);
  }
});

test('component CSS draws colors from the theme and limits backdrop blur to large surfaces', () => {
  const folder = join(__dirname, '../assets');
  const css = readdirSync(folder)
    .filter((name) => name.endsWith('.css') && name !== 'tokens.css')
    .map((name) => readFileSync(join(folder, name), 'utf8'))
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(/i);
  const rules = Array.from(css.matchAll(/([^{}]+)\{[^{}]*\bbackdrop-filter\s*:/g), (m) => m[1]);
  assert.deepEqual(rules.flatMap((selector) => selector.split(',').map((s) => s.trim())).sort(), [
    '#menu:not([hidden])',
    '.bar',
    '.resume',
    'dialog[open]',
    'header',
  ]);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
});
