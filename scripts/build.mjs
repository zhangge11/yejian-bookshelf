// Bundle the static site into a single file that opens directly from disk.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { Script } from 'node:vm';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (file, encoding = 'utf8') => readFile(join(root, file), encoding);
const license = await read('LICENSE');
let html = await read('index.html');
let css = await read('assets/style.css');

for (const [match, asset] of css.matchAll(/url\(["']?\.\/([\w-]+\.webp)["']?\)/g)) {
  const bytes = await read('assets/' + asset, 'base64');
  css = css.replace(match, () => 'url(data:image/webp;base64,' + bytes + ')');
}
if (/url\((?!data:)/.test(css)) throw Error('Unbundled image in the stylesheet');
html = html.replace(
  /<link\s+rel="stylesheet"\s+href="assets\/style\.css"\s*\/?>/,
  () => '<style>\n' + css + '</style>',
);
for (const [match, path] of html.matchAll(/<script src="(src\/[\w-]+\.js)"><\/script>/g)) {
  const code = await read(path);
  new Script(code, { filename: path });
  if (/<\/script/i.test(code)) throw Error('Unexpected closing script tag in ' + path);
  html = html.replace(match, () => '<script>\n' + code + '</script>');
}
if (/<script\s+src|<link\s+rel="stylesheet"/i.test(html))
  throw Error('Unexpected external resources');
html = html.replace(/<!doctype html>/i, () => '<!DOCTYPE html>\n<!--\n' + license + '-->');
await mkdir(join(root, 'dist'), { recursive: true });
await writeFile(join(root, 'dist/yejian.html'), html);
console.log('Built dist/yejian.html');
