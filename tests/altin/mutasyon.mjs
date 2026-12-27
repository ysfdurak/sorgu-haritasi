#!/usr/bin/env node
// Soru setinin ne kadarını gördüğünü ölçer: çekirdekteki koşullar tek tek ters çevrilir, set her bozukluğu yakalıyor mu bakılır.
//   node tests/altin/mutasyon.mjs [--adet 300] [--tohum 1] [--dosya rules.js,parser.js] [--cikti kacan.json] [--paralel 2] [--yalniz kacan.json]
// CI'da koşmaz (dakikalar sürer). Depo değişmez: bozukluk geçici bir kopyada yapılır. Yakalanmayanların bir bölümü eşdeğerdir (sonucu hiç değiştirmez).
import { readFileSync, writeFileSync, mkdtempSync, cpSync, rmSync, symlinkSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const BURASI = dirname(fileURLToPath(import.meta.url)), KOK = resolve(BURASI, '..', '..');
const DOSYA = ['analyze.js', 'rules.js', 'parser.js', 'lexer.js', 'fanout.js', 'nulls.js', 'diff.js', 'docgen.js', 'describe.js', 'xlsx.js', 'project.js', 'score.js', 'config.js', 'core.js', 'jinja.js', 'powerbi.js', 'embedded.js'].map(x => 'web/js/' + x).concat('mcp/server.mjs', 'mcp/cli.mjs');

const ICERDE = /(lexer|parser|analyze|rules|fanout|nulls|diff|score|jinja)\.js$/;

if (process.argv[2] === '--tek') await tek(...process.argv.slice(3));
else await ana(Object.fromEntries(process.argv.slice(2).reduce((l, x, i, a) => (i % 2 ? l : [...l, [x.replace(/^--/, ''), a[i + 1]]]), [])));

/** Kod metnindeki değiştirilebilir yerler; dize, yorum ve düzenli ifade atlanır. */
function yerler(s) {
  const l = []; let i = 0, once = ''; const sablon = [];
  while (i < s.length) {
    const c = s[i], iki = s.slice(i, i + 2);
    if (iki === '//') { while (i < s.length && s[i] !== '\n') i++; continue; }
    if (iki === '/*') { i = s.indexOf('*/', i) + 2; continue; }
    if (c === "'" || c === '"') { let j = i + 1; while (s[j] !== c) j += s[j] === '\\' ? 2 : 1; const d = s.slice(i, j + 1); if (["'high'", "'mid'", "'info'"].includes(d)) l.push([i, d, d === "'high'" ? "'mid'" : "'high'"]); i = j + 1; once = 'x'; continue; }
    if (c === '`' || (c === '}' && sablon.at(-1) === 0)) { if (c === '}') sablon.pop(); let j = i + 1; while (s[j] !== '`' && s.slice(j, j + 2) !== '${') j += s[j] === '\\' ? 2 : 1; if (s[j] === '`') { i = j + 1; once = 'x'; } else { sablon.push(0); i = j + 2; once = '('; } continue; }
    if (c === '{' && sablon.length) sablon[sablon.length - 1]++;
    if (c === '}' && sablon.length) sablon[sablon.length - 1]--;
    if (c === '/' && /[(,=:[!&|?{};+\n>]|return|^$/.test(once)) { let j = i + 1, k = false; while (s[j] !== '/' || k) { if (s[j] === '\\') j++; else if (s[j] === '[') k = true; else if (s[j] === ']') k = false; j++; } i = j + 1; while (/[a-z]/.test(s[i])) i++; once = 'x'; continue; }
    const uc = s.slice(i, i + 3);
    if (uc === '===') { l.push([i, uc, '!==']); i += 3; once = '='; continue; }
    if (uc === '!==') { l.push([i, uc, '===']); i += 3; once = '='; continue; }
    if (iki === '&&') { l.push([i, iki, '||']); i += 2; once = '&'; continue; }
    if (iki === '||') { l.push([i, iki, '&&']); i += 2; once = '|'; continue; }
    if (iki === '=>') { i += 2; once = '>'; continue; }
    if (iki === '<=') { l.push([i, iki, '<']); i += 2; once = '='; continue; }
    if (iki === '>=') { l.push([i, iki, '>']); i += 2; once = '='; continue; }
    if (/^ [<>] /.test(s.slice(i, i + 3))) { l.push([i + 1, s[i + 1], s[i + 1] + '=']); i += 3; once = '>'; continue; }
    if (/^ [+-] 1\b/.test(s.slice(i, i + 5))) { l.push([i, s.slice(i, i + 4), s[i + 1] === '+' ? ' + 0' : ' - 0']); i += 4; once = 'x'; continue; }
    const w = /^[A-Za-z_$][\w$]*/.exec(s.slice(i, i + 60));
    if (w) {
      if (w[0] === 'true' || w[0] === 'false') l.push([i, w[0], w[0] === 'true' ? 'false' : 'true']);
      if (w[0] === 'if' && s[i + 3] === '(') l.push([i, 'if (', 'if (!']);
      i += w[0].length; once = w[0] === 'return' ? 'return' : 'x'; continue;
    }
    if (!/\s/.test(c)) once = c; i++;
  }
  // if (!a && b) yerine if (!(a && b)): kapanan ayraç bulunur
  return l.map(([p, a, b]) => { if (a !== 'if (') return { p, a, b }; let d = 0, j = p + 3; for (; j < s.length; j++) { if (s[j] === '(') d++; else if (s[j] === ')' && !--d) break; } const ic = s.slice(p + 3, j + 1); return { p, a: s.slice(p, j + 1), b: `if (!${ic})` }; });
}

/** Tek bozuk kopya: ilk yeni yanlışta durur. Çıkış: 0 kaçtı, 1 yakalandı, 2 koşmadı. */
async function tek(kok, sorular, temel, hizli) {
  const { kostur, yukle, hazirla } = await import('./uyarlayici.mjs'), { denetle } = await import('./yaris.mjs'), set = JSON.parse(readFileSync(sorular, 'utf8')), once = temel === '-' ? null : JSON.parse(readFileSync(temel, 'utf8'));
  if (hizli === '1') process.env.ALTIN_HIZLI = '1';
  try {
    const v = await yukle(kok); await hazirla(v, hizli === '1' ? [] : set.sorular); if (hizli === '1') v.kural ??= {};
    const cikti = {}, tam = hizli !== '1', sira = s => (tam && s.tur !== 'sql' ? 0 : 1);
    // Karışık sıra: bozukluk ilk birkaç soruda yakalansın. Süreç dışı bakışta önce klasör, Power BI, MCP ve komut satırı soruları
    set.sorular = set.sorular.map((s, i) => [sira(s), (i * 7919) % set.sorular.length, s]).sort((x, y) => x[0] - y[0] || x[1] - y[1]).map(x => x[2]);
    for (const s of set.sorular) {
      if (hizli === '1' && !['sql', 'fark'].includes(s.tur)) continue;
      const c = await kostur(v, s), y = denetle(s.beklenen, c, set.tolerans).yanlis.filter(x => hizli !== '1' || x.gelen !== 'alan yok').map(x => x.alan);
      if (!once) { cikti[s.id] = y; continue; }
      const yeni = y.find(x => !(once[s.id] ?? []).includes(x)); if (yeni) { process.stdout.write(JSON.stringify({ soru: s.id, konu: s.konu, alan: yeni })); process.exit(1); }
    }
    if (!once) process.stdout.write(JSON.stringify(cikti));
    process.exit(0);
  } catch (e) { process.stdout.write(JSON.stringify({ soru: 'çöktü', alan: String(e.message).slice(0, 80) })); process.exit(e instanceof SyntaxError ? 2 : 1); }
}

async function ana(a) {
  const n = Number(a.adet ?? 300), paralel = Number(a.paralel ?? 2), sorular = resolve(a.sorular ?? join(BURASI, 'altin.json')), gecici = mkdtempSync(join(tmpdir(), 'mutasyon-'));
  let t = Number(a.tohum ?? 1) >>> 0; const rast = () => { t = (t + 0x6D2B79F5) >>> 0; let x = Math.imul(t ^ (t >>> 15), 1 | t); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const kopya = i => { const k = join(gecici, String(i)); for (const d of ['web', 'mcp']) cpSync(join(KOK, d), join(k, d), { recursive: true, filter: x => !/node_modules|fonts|\/media/.test(x) }); for (const y of [join(KOK, 'mcp', 'node_modules'), join(KOK, 'node_modules')]) if (existsSync(y)) { symlinkSync(y, join(k, 'mcp', 'node_modules')); break; } return k; };
  const kos = (kok, temel, hizli) => new Promise(r => { let c = ''; const p = spawn(process.execPath, [fileURLToPath(import.meta.url), '--tek', kok, sorular, temel, hizli], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 90_000 }); p.stdout.on('data', d => { c += d; }); p.on('exit', k => r({ kod: k ?? 1, c })); });
  let hepsi = (a.dosya ? a.dosya.split(',').map(x => DOSYA.find(y => y.endsWith('/' + x))) : DOSYA).flatMap(d => yerler(readFileSync(join(KOK, d), 'utf8')).map(y => ({ d, ...y }))); const toplam = hepsi.length;
  if (a.yalniz) hepsi = JSON.parse(readFileSync(a.yalniz, 'utf8')); else { for (let i = hepsi.length - 1; i > 0; i--) { const j = Math.floor(rast() * (i + 1)); [hepsi[i], hepsi[j]] = [hepsi[j], hepsi[i]]; } hepsi = hepsi.slice(0, n); }
  const klasor = Array.from({ length: paralel }, (_, i) => kopya(i)), temel = {};
  for (const h of ['1', '0']) { const r = await kos(klasor[0], '-', h); if (r.kod) throw new Error('bozulmamış kod koşmadı: ' + r.c); temel[h] = join(gecici, `temel${h}.json`); writeFileSync(temel[h], r.c); }
  const kacan = [], dosyada = {}; let yakalanan = 0, gecersiz = 0, i = 0;
  await Promise.all(klasor.map(async k => {
    for (let m; (m = hepsi[i++]);) {
      const yol = join(k, m.d), asil = readFileSync(join(KOK, m.d), 'utf8'); if (asil.slice(m.p, m.p + m.a.length) !== m.a) { gecersiz++; continue; }
      writeFileSync(yol, asil.slice(0, m.p) + m.b + asil.slice(m.p + m.a.length));
      // Okuyucu ve kuralların sonucu süreç içindeki bakışta zaten görünür; rapor, proje ve sunucu dosyaları gerçek süreçlerle denenir
      const ic = ICERDE.test(m.d); let r = m.d.startsWith('mcp/') ? { kod: 0 } : await kos(k, temel['1'], '1'); if (!r.kod && !ic) r = await kos(k, temel['0'], '0');
      writeFileSync(yol, asil); const s = (dosyada[m.d] ??= [0, 0]); if (r.kod === 2) { gecersiz++; continue; } s[1]++;
      if (r.kod) { yakalanan++; s[0]++; } else { const bas = asil.lastIndexOf('\n', m.p) + 1; kacan.push({ ...m, satir: asil.slice(0, m.p).split('\n').length, cevre: asil.slice(Math.max(bas, m.p - 110), m.p) + '⟦' + m.a.slice(0, 60) + '→' + m.b.slice(0, 20) + '⟧' + asil.slice(m.p + m.a.length, m.p + m.a.length + 90).split('\n')[0] }); }
      if ((yakalanan + kacan.length) % 20 === 0) console.error(`${yakalanan + kacan.length} denendi, ${kacan.length} kaçtı`);
      if (a.cikti) writeFileSync(a.cikti, JSON.stringify(kacan, null, 1));
    }
  }));
  rmSync(gecici, { recursive: true, force: true });
  const den = yakalanan + kacan.length; console.log(`${den} mutasyon (${toplam} yerden), yakalanan ${yakalanan} (%${Math.round(100 * yakalanan / den)}), kaçan ${kacan.length}, geçersiz ${gecersiz}`);
  for (const [d, [x, y]] of Object.entries(dosyada).sort()) console.log(`  ${d}: ${x}/${y}`);
}
