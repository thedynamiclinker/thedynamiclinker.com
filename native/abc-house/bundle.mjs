// node native/abc-house/bundle.mjs <apk-assets-directory>
import { createHash, webcrypto } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

if (process.argv.length !== 3) throw Error('Expected one APK assets directory');
const output = resolve(process.argv[2]);
const site = fileURLToPath(new URL('../../site/', import.meta.url));
const home = '/abc-house/';
const base = '/yhwh/ios/ancestral/';
const release = JSON.parse(readFileSync(join(site, base, 'coo-release.json'), 'utf8'));

// Reuse the installable site's asset filter and load order. Resolve its only
// request against the published files in this checkout, even on an offline build.
const self = { location: { pathname: home } };
runInNewContext(readFileSync(join(site, home, 'catalog.js'), 'utf8'), {
  self, crypto: webcrypto, TextEncoder,
  fetch: async url => {
    if (url !== base + 'coo-release.json') throw Error('Unexpected request ' + url);
    return { ok: true, json: async () => release };
  },
});
const { files } = await self.ABCBundle.latest();
const { styles, scripts } = self.ABCBundle;

// Older standalone launchers only enabled Page 2 in BTS House. ABC uses the
// same puzzle engine and physics, with family portraits and its own saves.
const catalog = {
  base, home, bts: false,
  styles: [...new Set([...styles, 'abc-sudoku.css', 'abc-angry.css'])],
  scripts: [...new Set([...scripts, 'abc-sudoku-engine.js', 'abc-sudoku.js',
    'abc-matter.js', 'abc-angry-engine.js', 'abc-angry.js', 'abc-angry-family.js'])],
};
for (const name of [...catalog.styles, ...catalog.scripts, 'art/abc-sudoku.webp',
  'abc-listen-en.js', 'abc-listen-zh.js', 'abc-pig-3.js', 'abc-pig-4.js', 'abc-parents.js']) {
  if (!files[name]) throw Error('Incomplete ABC House release: ' + name);
}

// Retain the licenses for the fonts in this snapshot.
for (const name of Object.keys(release.webAssets)) {
  if (/^fonts\/OFL(?:-[\w-]+)?\.txt$/.test(name)) files[name] = release.webAssets[name];
}
for (const [name, digest] of Object.entries(files)) {
  const bytes = readFileSync(join(site, base, name));
  if (createHash('sha256').update(bytes).digest('hex') !== digest) {
    throw Error('Ancestral release mismatch: ' + name);
  }
  const dest = join(output, base, name);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, bytes);
}

mkdirSync(join(output, home), { recursive: true });
for (const name of ['index.html', 'start.js', 'shell.css', 'manifest.webmanifest',
  'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png']) {
  copyFileSync(join(site, home, name), join(output, home, name));
}
// start.js detects the Android asset origin and skips service worker updates.
writeFileSync(join(output, home, 'catalog.js'), 'self.ABCBundle = ' + JSON.stringify(catalog) + ';\n');
console.log('ABC House bundled from Ancestral ' + release.version + ' (' + release.webSource + ')');
