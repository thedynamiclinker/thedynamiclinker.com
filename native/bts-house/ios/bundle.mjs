// Build from the same snapshot and game list used by the standalone website.
import {createHash, webcrypto} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {runInNewContext} from 'node:vm';

const output = resolve(process.argv[2]);
const base = '/yhwh/ios/ancestral/', home = '/bts-house/';
const read = path => readFileSync(join('site', path));
const write = (path, bytes) => {
  const file = join(output, path);
  mkdirSync(dirname(file), {recursive: true});
  writeFileSync(file, bytes);
};
const release = JSON.parse(read(base + 'coo-release.json'));
const self = {location: {pathname: home}};
runInNewContext(read('/abc-house/catalog.js').toString(), {
  self, crypto: webcrypto, TextEncoder,
  fetch: async url => {
    if (url !== base + 'coo-release.json') throw Error('Unexpected request ' + url);
    return {ok: true, json: async () => release};
  }
});
const {bts, styles, scripts, latest} = self.ABCBundle;
const {files} = await latest();
if (!bts) throw Error('Expected the BTS House catalog');
for (const name of ['abc-angry.css', 'abc-matter.js', 'abc-angry-engine.js', 'abc-angry.js',
  'art/abc-angry.webp', 'abc-sudoku.css', 'abc-sudoku-engine.js', 'abc-sudoku.js', 'art/abc-sudoku.webp']) {
  if (!files[name]) throw Error('Missing BTS House asset ' + name);
}
for (const [name, hash] of Object.entries(release.webAssets)) {
  if (/^fonts\/OFL(?:-[\w-]+)?\.txt$/.test(name)) files[name] = hash;
}
for (const [name, hash] of Object.entries(files)) {
  if (!/^(?:(?:fonts|art)\/)?[\w.-]+\.(?:js|css|webp|woff|ttf|txt)$/.test(name)) throw Error(name);
  const bytes = read(base + name);
  if (createHash('sha256').update(bytes).digest('hex') !== hash) throw Error('Invalid asset ' + name);
  write(base + name, bytes);
}
for (const name of ['index.html', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest']) {
  write(home + name, read(home + name));
}
write('/abc-house/shell.css', read('/abc-house/shell.css'));

// The signed bundle is the snapshot. Pass the complete file list so the same
// launcher can discover Angry BTS and Sudoku without a service worker or SRI.
const catalog = {base, home, bts, styles, scripts, files: Object.fromEntries(Object.keys(files).map(k => [k, true]))};
write('/abc-house/catalog.js', 'self.ABCBundle = ' + JSON.stringify(catalog) + ';\n');
let start = read('/abc-house/start.js').toString();
for (const [from, to] of [
  ["location.origin==='https://appassets.androidplatform.net'", "location.protocol==='btshouse:'"],
  ['return {files:Object.fromEntries([...styles,...scripts].map(key=>[key,true]))};', 'return ABCBundle;'],
  ['Press Back or Home to leave.', 'Tap Resume to go back to the games.']
]) {
  if (!start.includes(from)) throw Error('Check the native launcher adaptation: ' + from);
  start = start.replace(from, to);
}
write('/abc-house/start.js', start);
console.log('Packed BTS House from Ancestral', release.version, release.webSource);
