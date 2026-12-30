// Panel sayfası: panel.js ve isci.js tek dosyaya toplanır → ssms-eklenti/panel/dist (eklenti paketine girer)
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const K = path.dirname(fileURLToPath(import.meta.url)), P = path.join(K, 'panel'), D = path.join(P, 'dist');
fs.rmSync(D, { recursive: true, force: true }); fs.mkdirSync(D, { recursive: true });
const o = { bundle: true, format: 'iife', platform: 'browser', target: 'es2022', charset: 'utf8', legalComments: 'none', minify: true };
await build({ ...o, entryPoints: [path.join(P, 'panel.mjs')], outfile: path.join(D, 'panel.js') });
await build({ ...o, entryPoints: [path.join(K, '../web/js/worker.js')], outfile: path.join(D, 'isci.js') });
for (const f of ['panel.html', 'panel.css']) fs.copyFileSync(path.join(P, f), path.join(D, f));
console.log(fs.readdirSync(D).map(f => `${f} ${Math.round(fs.statSync(path.join(D, f)).size / 1024)} KB`).join(' · '));
