// Bundle the static site into a single file that opens directly from disk.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { Script } from 'node:vm';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (file, encoding = 'utf8') => readFile(join(root, file), encoding);
const license = await read('LICENSE');
let html = await read('index.html');

async function inlineImages(text, pattern) {
  for (const [match, asset] of text.matchAll(pattern)) {
    const bytes = await read('assets/' + asset, 'base64');
    text = text.replace(match, () => "'data:image/webp;base64," + bytes + "'");
  }
  return text;
}

for (const [tag, path] of html.matchAll(
  /<link rel="stylesheet" href="(assets\/[\w-]+\.css)"\s*\/?>/g,
)) {
  const css = await inlineImages(await read(path), /["']?\.\/([\w-]+\.webp)["']?/g);
  if (/url\((?!["']?data:)/.test(css)) throw Error('Unbundled image in ' + path);
  html = html.replace(tag, () => '<style>\n' + css + '</style>');
}
for (const [match, path] of html.matchAll(/<script src="(src\/[\w-]+\.js)"><\/script>/g)) {
  const code = await inlineImages(
    await read(path),
    /["']assets\/((?:scenery\/)?[\w-]+\.webp)["']/g,
  );
  new Script(code, { filename: path });
  if (/<\/script/i.test(code)) throw Error('Unexpected closing script tag in ' + path);
  html = html.replace(match, () => '<script>\n' + code + '</script>');
}
if (/<script\s+src|<link\s+rel="stylesheet"|assets\/[\w/-]+\.webp/i.test(html))
  throw Error('Unexpected external resources');
html = html.replace(/<!doctype html>/i, () => '<!DOCTYPE html>\n<!--\n' + license + '-->');
await mkdir(join(root, 'dist'), { recursive: true });
await writeFile(join(root, 'dist/yejian.html'), html);
console.log('Built dist/yejian.html');
