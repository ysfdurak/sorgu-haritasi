// SSMS paketi: ssms.cjs (çekirdek + menü komutu) ve harita-kalip.html (web uygulamasının tek dosyalık, ağa kapalı hâli) → ssms/dist
//   node build.mjs [--node <node.exe yolu>]   node.exe verilirse pakete kopyalanır
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCHEMA_QUERIES } from '../web/js/schemaquery.js';
import { SITE } from '../web/js/i18n.js';
const K = path.dirname(fileURLToPath(import.meta.url)), W = path.join(K, '../web'), D = path.join(K, 'dist');
const oku = p => fs.readFileSync(p, 'utf8');
fs.rmSync(D, { recursive: true, force: true }); fs.mkdirSync(D, { recursive: true });
const paket = async (giris, format) => (await build({ entryPoints: [giris], bundle: true, format, platform: 'browser', target: 'es2022', charset: 'utf8', legalComments: 'none', write: false })).outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
await build({ entryPoints: [path.join(K, 'src/ssms.mjs')], bundle: true, platform: 'node', format: 'cjs', target: 'node20', charset: 'utf8', legalComments: 'none', outfile: path.join(D, 'ssms.cjs'), logLevel: 'warning' });
const [uyg, isci] = [await paket(path.join(W, 'js/app.js'), 'iife'), await paket(path.join(W, 'js/worker.js'), 'iife')];
const yazi = oku(path.join(W, 'fonts/fonts.css')).replace(/url\((['"]?)([^)'"]+\.woff2)\1\)/g, (_, q, f) => `url(data:font/woff2;base64,${fs.readFileSync(path.join(W, 'fonts', f)).toString('base64')})`);
let h = oku(path.join(W, 'index.html'));
const degis = (a, b) => { const y = h.replace(a, () => b); if (y === h) throw new Error('index.html değişmiş, eşleşmeyen parça: ' + a); h = y; };
// connect-src yok: sayfa hiçbir adrese istek atamaz
degis('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; worker-src blob:; base-uri 'none'; form-action 'none'">\n<meta name="robots" content="noindex">`);
for (const r of [/<link rel="canonical"[^>]*>\n/, /<link rel="alternate"[^>]*>\n/, /<link rel="alternate"[^>]*>\n/, /<link rel="alternate"[^>]*>\n/, /<link rel="manifest"[^>]*>\n/, /<link rel="apple-touch-icon"[^>]*>\n/, /<script src="geri-bildirim\.js"[^>]*><\/script>\n/]) degis(r, '');
degis('href="kurallar.html"', `href="${SITE}kurallar.html"`); // kural sayfası pakette yok; adresi app.js de dile göre aynı kökle yazar
// Gömmeden önce sayfada yalnız bu üç yerel dosya kalmış olmalı; index.html'e yenisi eklenirse paketleme durur
const dis = [...h.matchAll(/(?:src|href)="(?!https:|data:|#)([^"]+)"/g)].map(m => m[1]).join();
if (dis !== 'fonts/fonts.css,app.css,js/app.js') throw new Error('tek dosyalık sayfada beklenmeyen dış dosya: ' + dis);
degis('<link rel="stylesheet" href="fonts/fonts.css">', `<style>${yazi}</style>`);
degis('<link rel="stylesheet" href="app.css">', `<style>${oku(path.join(W, 'app.css'))}</style>`);
degis('<script type="module" src="js/app.js"></script>', `<script type="application/json" id="ilkSorgu">/*ILK_SORGU*/</script>\n<script type="text/plain" id="gomuluIsci">${isci}</script>\n<script>${uyg}</script>`);
fs.writeFileSync(path.join(D, 'harita-kalip.html'), h);
fs.writeFileSync(path.join(D, 'sema-sorgusu.sql'), '\ufeff' + `-- Kendi veritabanınızda çalıştırın; sonuç ızgarasına sağ tıklayıp "Save Results As" ile sema.csv adıyla kaydedin.\n-- Run it in your own database; right-click the results grid, choose "Save Results As" and name it sema.csv.\n-- Klasör / Folder: %LOCALAPPDATA%\\QueryMap\n` + SCHEMA_QUERIES.tsql + '\n');
for (const f of ['LICENSE', 'NOTICE']) fs.copyFileSync(path.join(K, '..', f), path.join(D, f));
for (const f of fs.readdirSync(path.join(K, 'paket'))) fs.copyFileSync(path.join(K, 'paket', f), path.join(D, f));
const n = process.argv.indexOf('--node'); if (n > 0) fs.copyFileSync(process.argv[n + 1], path.join(D, 'node.exe'));
console.log(fs.readdirSync(D).map(f => `${f} ${Math.round(fs.statSync(path.join(D, f)).size / 1024)} KB`).join('\n'));
