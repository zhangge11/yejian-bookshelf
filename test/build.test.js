'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const { join } = require('node:path');
const { Script } = require('node:vm');

test('offline build contains the source scripts, images and license', () => {
  const root = join(__dirname, '..');
  execFileSync(process.execPath, [join(root, 'scripts/build.mjs')]);
  const html = readFileSync(join(root, 'dist/yejian.html'), 'utf8');
  assert.match(html, /MIT License/);
  assert.doesNotMatch(html, /<script\s+src=|<link\s+rel="stylesheet"|@import/);
  const scripts = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g), (match) => match[1]);
  assert.equal(scripts.length, 3);
  new Script(scripts.join('\n'));
  for (const asset of ['landscape', 'covers-1', 'covers-2']) {
    const bytes = readFileSync(join(root, 'assets', asset + '.webp'));
    assert.ok(html.includes('data:image/webp;base64,' + bytes.toString('base64')));
  }
});
