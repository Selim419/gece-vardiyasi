// Gives every script and style address a version taken from its content, so a browser can never mix cached old files with new ones.
// usage: node tests/stamp.mjs (before every commit), node tests/stamp.mjs --check
import { readFileSync, writeFileSync, readdirSync } from 'fs'; import { createHash } from 'crypto'; import { fileURLToPath } from 'url';
const root = fileURLToPath(new URL('..', import.meta.url)), page = root + 'index.html';
const v = f => createHash('sha256').update(readFileSync(root + f, 'utf8').replace(/\r/g, '')).digest('hex').slice(0, 8);
const imports = { three: './lib/three.module.js', 'three/addons/': './lib/jsm/' };
for (const f of readdirSync(root).filter(f => f.endsWith('.js')).sort()) imports['./' + f] = `./${f}?v=${v(f)}`;
const old = readFileSync(page, 'utf8');
const now = old.replace(/(<script type="importmap">).*?(<\/script>)/s, (_, a, b) => a + JSON.stringify({ imports }) + b)
  .replace(/(src=")game\.js[^"]*/, (_, a) => a + 'game.js?v=' + v('game.js')).replace(/(href=")menu\.css[^"]*/, (_, a) => a + 'menu.css?v=' + v('menu.css'));
if (process.argv.includes('--check')) { console.log(now === old ? 'ok   versions match the files' : 'BAD  run node tests/stamp.mjs'); process.exit(now === old ? 0 : 1); }
if (now !== old) writeFileSync(page, now); console.log(now === old ? 'unchanged' : 'stamped');
