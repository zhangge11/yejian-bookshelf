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
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /connect-src 'none'/);
  const desktop = readFileSync(join(root, 'dist/desktop/yejian.html'), 'utf8');
  const manifestImages = readFileSync(join(root, 'dist/desktop/images.txt'), 'utf8')
    .trim()
    .split(/\r?\n/);
  assert.equal(new Set(manifestImages).size, 19);
  assert.ok(Buffer.byteLength(desktop) < 500000);
  assert.match(
    desktop.slice(0, 8192),
    /default-src 'none'; script-src (?:'sha256-[A-Za-z0-9+/]{43}=' ?)+;/,
  );
  assert.doesNotMatch(desktop, /data:image\/webp;base64,/);
  const { createHash } = require('node:crypto');
  for (const page of [html, desktop]) {
    const policy = page.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
    const allowed = policy.match(/script-src ([^;]+)/)[1].split(' ');
    const required = Array.from(
      page.matchAll(/<script>([\s\S]*?)<\/script>/g),
      ([, js]) =>
        "'sha256-" + createHash('sha256').update(js.replace(/\r\n?/g, '\n')).digest('base64') + "'",
    );
    assert.deepEqual(allowed, required);
    assert.match(policy, /connect-src 'none'/);
  }
  for (const item of manifestImages) {
    const content = readFileSync(join(root, 'assets', item));
    const digest = createHash('sha256').update(content).digest('hex').slice(0, 16);
    assert.ok(desktop.includes('assets/' + item + '?v=' + digest));
    assert.deepEqual(readFileSync(join(root, 'dist/desktop/assets', item)), content);
  }
  assert.doesNotMatch(html, /<script\s+src=|<link\s+rel="stylesheet"|@import/);
  const scripts = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g), (match) => match[1]);
  const manifest = readFileSync(join(root, 'index.html'), 'utf8');
  assert.equal(scripts.length, manifest.match(/<script src=/g).length);
  assert.match(html, /--glass-filter:/);
  assert.match(html, /id="toggleBanner"/);
  new Script(scripts.join('\n'));
  const assets = ['landscape', 'covers-1', 'covers-2'];
  for (const season of ['spring', 'summer', 'autumn', 'winter']) {
    for (const time of ['', '-morning', '-day', '-night']) assets.push('scenery/' + season + time);
  }
  assert.equal(html.match(/data:image\/webp;base64,/g).length, assets.length);
  assert.doesNotMatch(html, /assets\/[\w/-]+\.webp/);
  for (const asset of assets) {
    const bytes = readFileSync(join(root, 'assets', asset + '.webp'));
    assert.ok(html.includes('data:image/webp;base64,' + bytes.toString('base64')));
  }
});
