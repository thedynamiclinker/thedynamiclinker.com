// Before packaging either native target, attach the same pinned, offline
// strength checker as the web build. No passwords go to an external service.
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const dir = '../site/go-stroke-yourself/';
const html = readFileSync(dir+'index.html','utf8');
const app = '<script src="./app.js" defer></script>';
if (!html.includes(app) || html.includes('strength.js')) throw Error('Unexpected native app entry');
const library = readFileSync('node_modules/zxcvbn/dist/zxcvbn.js','utf8');
const license = readFileSync('node_modules/zxcvbn/LICENSE.txt','utf8');
writeFileSync(dir+'strength.js','/*\n'+license+'\n*/\n'+library);
writeFileSync(dir+'index.html',html.replace(app,'<script src="./strength.js" defer></script>\n'+app));
