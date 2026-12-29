// Both editions share one source graph. The desktop document uses URL references
// and a whitelist of manifest resources. The browser page remains self-contained.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { Script } from 'node:vm';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (file) => readFile(join(root, file), 'utf8');
export async function bundle({
  output = join(root, 'dist'),
  name = 'yejian',
  extension = '',
  style = '',
  extraAssets = {},
} = {}) {
  const images = new Map();
  let page = (await read('index.html')).replace(
    /<!doctype html>/i,
    '<!DOCTYPE html>\n<!--\n' + (await read('LICENSE')) + '-->',
  );
  const css = (value) => {
    const result = value.replace(/url\(["']?\.\/([\w-]+\.webp)["']?\)/g, "url('assets/$1')");
    if (/url\((?!["']?(?:data:|assets\/))/.test(result)) throw Error('Unbundled style image');
    return '<style>\n' + result + '\n</style>';
  };
  for (const [tag, path] of page.matchAll(
    /<link rel="stylesheet" href="(assets\/[\w-]+\.css)"\s*\/?>/g,
  )) {
    const block = css(await read(path));
    page = page.replace(tag, () => block);
  }
  if (style) page = page.replace('</head>', () => css(style) + '\n</head>');
  for (const [tag, path] of page.matchAll(/<script src="(src\/[\w-]+\.js)"><\/script>/g)) {
    let js = await read(path);
    if (extension && path === 'src/app.js') js = extension + '\n' + js;
    if (/<\/script/i.test(js)) throw Error('Unexpected closing script tag in ' + path);
    new Script(js, { filename: path });
    page = page.replace(tag, () => '<script>\n' + js + '\n</script>');
  }
  if (/<script\s+src|<link\s+rel="stylesheet"/i.test(page))
    throw Error('Unexpected external resources');
  const refs = /(['"])assets\/((?:scenery\/)?[\w-]+\.webp)\1/g;
  const dest = join(output, 'desktop');
  for (const [, , key] of page.matchAll(refs)) {
    if (images.has(key)) continue;
    const bytes = await readFile(extraAssets[key] ?? join(root, 'assets', key));
    if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP')
      throw Error('Invalid WebP: ' + key);
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
    const file = join(dest, 'assets', key);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, bytes);
    images.set(key, { bytes, hash });
  }
  // The HTML parser normalizes line endings before checking inline script hashes.
  // Keep source files usable over file:// and seal each bundled edition separately.
  const policyTag = /<meta\s+http-equiv="Content-Security-Policy"\s+content="[^"]+"\s*\/?>/;
  if (!policyTag.test(page)) throw Error('Missing page policy');
  const seal = (html, localAssets) => {
    const hashes = Array.from(
      html.matchAll(/<script>([\s\S]*?)<\/script>/g),
      ([, code]) =>
        "'sha256-" +
        createHash('sha256').update(code.replace(/\r\n?/g, '\n')).digest('base64') +
        "'",
    );
    if (!hashes.length) throw Error('No scripts to seal');
    const policy =
      "default-src 'none'; script-src " +
      hashes.join(' ') +
      "; style-src 'unsafe-inline'; img-src " +
      (localAssets ? "'self' " : '') +
      "data: blob:; font-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; worker-src 'none'";
    return html.replace(
      policyTag,
      () => '<meta http-equiv="Content-Security-Policy" content="' + policy + '" />',
    );
  };
  const desktop = seal(
    page.replace(refs, (_, q, key) => q + 'assets/' + key + '?v=' + images.get(key).hash + q),
    true,
  );
  const offline = seal(
    page.replace(
      refs,
      (_, q, key) => q + 'data:image/webp;base64,' + images.get(key).bytes.toString('base64') + q,
    ),
    false,
  );
  if (/assets\/[\w/-]+\.webp/.test(offline) || /data:image\/webp;base64,/.test(desktop))
    throw Error('Mixed image modes');
  await writeFile(join(dest, 'images.txt'), [...images.keys()].sort().join('\n') + '\n');
  await writeFile(join(dest, 'yejian.html'), desktop);
  await writeFile(join(output, name + '.html'), offline);
  return {
    count: images.size,
    htmlBytes: Buffer.byteLength(desktop),
    offlineBytes: Buffer.byteLength(offline),
  };
}
