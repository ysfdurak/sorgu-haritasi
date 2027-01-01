// Denetim 2026-12-02 (0.6.0 sonrası): sınır durumlar, sızıntı/saldırgan girdi, kaynak bütünlüğü, iddia = kanıt, performans bütçesi
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { run } from '../web/js/core.js';
import { runProject, projectMarkdown } from '../web/js/project.js';
import { unpackPowerBI } from '../web/js/pbix.js';
import { readProjectFile } from '../web/js/readers.js';
import { flowSvg } from '../web/js/flowmap.js';
import { DIALECTS } from '../web/js/lexer.js';
import { RULE_LABELS } from '../web/js/i18n.js';
import { fold } from '../web/js/fold.js';
import { metin } from '../tools/sayilar.mjs';

const R = p => readFileSync(fileURLToPath(new URL('../' + p, import.meta.url)), 'utf8');

test('DEN-01 Türkçe harf: İSİM, İsim ve ISIM aynı ad; SİPARİŞ ile Sipariş aynı tablo', () => {
  assert.equal(fold('İSİM'), fold('İsim')); assert.equal(fold('ISIM'), fold('isim')); assert.equal(fold('ID'), 'id');
  const r = run('SELECT ID, İsim FROM Personel WHERE ISIM = 1', { dialect: 'tsql', schema: 'CREATE TABLE Personel (ID int, İSİM nvarchar(50));' });
  assert.deepEqual(r.issues.filter(i => i.code === 'unresolved'), []);
  const p = runProject([{ name: 'a.sql', sql: 'INSERT INTO dbo.SİPARİŞ (Tutar) SELECT 1;' }, { name: 'b.sql', sql: 'SELECT Tutar FROM dbo.Sipariş;' }], { dialect: 'tsql' });
  assert.equal(p.tables.length, 1); assert.equal(p.feeds.length, 1, 'yazan ve okuyan dosya bağlanır');
});

// Küçük ZIP yazıcı; boyut alanı elle verilebilir (sıkıştırma bombası taklidi)
function zip(entries) {
  const loc = [], cen = []; let off = 0;
  for (const [name, data, fakeSize] of entries) {
    const raw = Buffer.from(data); const comp = zlib.deflateRawSync(raw); const nm = Buffer.from(name); const size = fakeSize ?? raw.length;
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(size, 22); lh.writeUInt16LE(nm.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(size, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    loc.push(lh, nm, comp); cen.push(ch, nm); off += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(cen); const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...loc, cd, end]));
}

test('DEN-02 Sıkıştırma bombası: açılmış boyutu sınırı aşan girdi açılmaz, bellek taşmaz', async () => {
  // 300 MB sıfır → ~300 KB sıkıştırılmış; bildirilen boyut da büyük
  const big = Buffer.alloc(300 * 1024 * 1024);
  const z = zip([['DataModelSchema', big]]);
  const before = process.memoryUsage().rss;
  const r = await unpackPowerBI('bomba.pbit', z);
  assert.equal(r.note, 'tooLarge');
  assert.ok(process.memoryUsage().rss - before < 200 * 1024 * 1024, 'açılmadan reddedilir');
  // Boyutu küçük gösterilen bomba da akış sırasında kesilir
  const z2 = zip([['DataModelSchema', Buffer.alloc(220 * 1024 * 1024), 1000]]);
  assert.equal((await unpackPowerBI('yalanci.pbit', z2)).note, 'tooLarge');
  // Bozuk ZIP ve boş dosya çökmeden not döner
  assert.equal((await readProjectFile('bos.pbix', new Uint8Array(0))).note, 'notZip');
  assert.equal((await readProjectFile('bozuk.pbix', new Uint8Array([80, 75, 5, 6, 1, 2, 3]))).note, 'notZip');
});

test('DEN-03 Saldırgan adlar: Power BI ölçü/sayfa/tablo ve dosya adları HTML, SVG ve Markdown çıktısında kaçışlanır', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const tm = `table 'T${evil}'\n\tmeasure 'M${evil}' = SUM('T${evil}'[A])\n\tcolumn A\n\t\tsourceColumn: A\n\tpartition p = m\n\t\tsource = let K = Sql.Database("s", "d", [Query="SELECT A FROM dbo.X"]) in K\n`;
  const vis = JSON.stringify({ name: 'v', visual: { visualType: 'card', query: { queryState: { V: { projections: [{ field: { Measure: { Expression: { SourceRef: { Entity: 'T' + evil } }, Property: 'M' + evil } } }] } } } } });
  const p = runProject([
    { name: `R/${evil}.SemanticModel/definition/tables/t.tmdl`, sql: tm },
    { name: `R/${evil}.Report/definition/pages/p/page.json`, sql: JSON.stringify({ displayName: 'Sayfa' + evil }) },
    { name: `R/${evil}.Report/definition/pages/p/visuals/v/visual.json`, sql: vis },
    { name: `${evil}.sql`, sql: `INSERT INTO dbo.X (A) SELECT [${evil}] FROM dbo.Y;` }
  ], { dialect: 'tsql' });
  const md = projectMarkdown(p, 'tr');
  assert.doesNotMatch(md, /<img/i, 'Markdown raporda etiket oluşmaz');
  const svg = flowSvg(p, 'dbo.x', { pages: p.powerbi.flatMap(g => g.visuals.map(v => v.page)) });
  assert.doesNotMatch(svg, /<img/i); assert.match(svg, /&lt;img/);
  assert.equal(p.powerbi[0].visuals[0].page, 'Sayfa' + evil, 'veri olduğu gibi saklanır, kaçış çıktıda yapılır');
});

test('DEN-04 Sınır durumlar: boş dosya, yalnız yorum, BOM\'lu ve CRLF TMDL, sekmeli YAML çökmeden okunur', async () => {
  const p = runProject([
    { name: 'bos.sql', sql: '' }, { name: 'yorum.sql', sql: '-- yalnız yorum\n/* blok */' },
    { name: 'M.SemanticModel/definition/tables/t.tmdl', sql: '﻿table T\r\n\tmeasure X = SUM(T[A])\r\n\tcolumn A\r\n\t\tsourceColumn: A\r\n' },
    { name: 'models/s.yml', sql: 'models:\n\t- name: a\n\t  description: x\n' }
  ], { dialect: 'tsql' });
  assert.equal(p.powerbi[0].measures[0].name, 'X');
  assert.deepEqual(p.powerbi[0].measures[0].refs, [{ kind: 'column', table: 'T', name: 'A' }]);
  assert.ok(p.files.every(f => !f.error || f.error === 'noSqlSource'));
});

test('DEN-05 İddia = kanıt: README, site kartı ve DURUM\'daki sayılar koddan', () => {
  const sql = Object.keys(RULE_LABELS.tr).filter(k => !k.startsWith('pbi')), pbi = Object.keys(RULE_LABELS.tr).filter(k => k.startsWith('pbi'));
  assert.equal(sql.length, 116); assert.equal(pbi.length, 8); assert.equal(DIALECTS.length, 8);
  assert.deepEqual(Object.keys(RULE_LABELS.tr).sort(), Object.keys(RULE_LABELS.en).sort(), 'TR ve EN kural adları eşit');
  assert.equal(R('sayilar.json'), metin(), 'sayilar.json geride: node tools/sayilar.mjs (site ve GitHub profili bu dosyayı okur)');
  const readme = R('README.md');
  assert.match(readme, /116 SQL kuralı \+ 8 Power BI model kuralı/); assert.match(readme, /Sekiz diyalekt/); assert.match(readme, /Eight dialects/);
  const server = R('mcp/server.mjs'); assert.equal((server.match(/server\.registerTool\('/g) || []).length, 11, 'MCP 11 araç');
  assert.match(R('DURUM.md'), /MCP 11 araç/);
  // Tek kaynak: eklenti lisansı depo lisansının birebir kopyası, sürümler eşit
  assert.equal(R('vscode/LICENSE'), R('LICENSE')); assert.equal(R('vscode/NOTICE'), R('NOTICE'));
  assert.equal(JSON.parse(R('vscode/package.json')).version, JSON.parse(R('mcp/package.json')).version);
});

test('DEN-06 Performans bütçesi: 400 dosyalık proje (≈32.000 satır) 5 sn altında okunur', () => {
  const files = [];
  for (let i = 0; i < 400; i++) {
    const body = Array.from({ length: 20 }, (_, k) => `  SUM(s.t${k}) AS t${k},`).join('\n');
    files.push({ name: `p/y${i}.sql`, sql: `CREATE PROCEDURE dbo.y${i} AS\nBEGIN\nINSERT INTO rapor.r${i} (a, ${Array.from({ length: 20 }, (_, k) => 't' + k).join(', ')})\nSELECT s.a,\n${body}\n  0 AS son\nFROM dbo.kaynak${i % 40} s JOIN dbo.boyut b ON b.id = s.bid LEFT JOIN rapor.r${(i + 1) % 400} x ON x.a = s.a\nWHERE s.tarih >= '2026-01-01'\nGROUP BY s.a;\n${Array.from({ length: 30 }, (_, k) => `-- açıklama ${k}`).join('\n')}\nEND` });
  }
  const t0 = Date.now(); const p = runProject(files, { dialect: 'tsql' }); const ms = Date.now() - t0;
  assert.equal(p.files.length, 400); assert.ok(ms < 5000, `${ms} ms`);
});

test('DEN-07 Kural ayarı tarayıcıda da uygulanır: worker işi config ve ekip ayarını çekirdeğe iletir', async () => {
  const { runJob } = await import('../web/js/job.js');
  const sql = 'SELECT a FROM dbo.T WITH (NOLOCK)';
  const plain = runJob({ sql, dialect: 'tsql' });
  const f0 = plain.findings.find(f => f.rule === 'nolock'); assert.ok(f0, 'nolock bulgusu var');
  const changed = runJob({ sql, dialect: 'tsql', config: { kurallar: { nolock: 'bilgi' } } });
  const f1 = changed.findings.find(f => f.rule === 'nolock');
  assert.equal(f1.sev, 'info'); assert.equal(f1.sevFrom, f0.sev);
  const off = runJob({ sql, dialect: 'tsql', config: { kurallar: { nolock: 'kapali' } } });
  assert.equal(off.findings.some(f => f.rule === 'nolock'), false);
  const pr = runJob({ type: 'project', files: [{ name: 'a.sql', sql }], dialect: 'tsql', config: { kurallar: { nolock: 'kapali' } } });
  assert.equal(pr.files[0].findings.some(f => f.rule === 'nolock'), false, 'klasör taramasında da');
});

test('DEN-08 Betik döngüsü: FOR … IN/AS (SELECT …) DO içindeki okunan tablo kaybolmaz (BigQuery, Snowflake, Databricks)', () => {
  const tables = (sql, dialect) => [...run(sql, { dialect }).nodes.values()].filter(n => n.kind === 'table').map(n => n.name.toLowerCase());
  assert.ok(tables('FOR p IN (SELECT a FROM ds.kaynak GROUP BY a) DO\n  INSERT INTO ds.hedef (a) VALUES (p.a);\nEND FOR;', 'bigquery').includes('ds.kaynak'));
  assert.ok(tables('FOR q AS SELECT a FROM sch.kaynak DO\n  INSERT INTO sch.hedef VALUES (q.a);\nEND FOR;', 'databricks').includes('sch.kaynak'));
  assert.ok(tables('FOR q AS (SELECT a FROM sch.k2) DO\n  INSERT INTO sch.h2 VALUES (q.a);\nEND FOR;', 'databricks').includes('sch.k2'));
  const sf = run('FOR i IN 1 TO 3 DO\n  INSERT INTO db.h SELECT * FROM db.k;\nEND FOR;', { dialect: 'snowflake' });
  assert.ok([...sf.nodes.values()].some(n => n.kind === 'table' && n.name.toLowerCase() === 'db.k'));
  assert.equal(sf.issues.filter(i => i.code === 'parse').length, 0);
});

test('DEN-09 PBIR: alt klasördeki sayfanın (pages/<sayfa>/<alt>/visuals) görselleri de okunur (Measure Sieve karşılaştırması)', () => {
  const vis = (e, p) => JSON.stringify({ name: 'v', visual: { visualType: 'tableEx', query: { queryState: { Values: { projections: [{ field: { Column: { Expression: { SourceRef: { Entity: e } }, Property: p } } }] } } } } });
  const tm = 'table Urun\n\tcolumn Ad\n\t\tsourceColumn: Ad\n\tcolumn Resim\n\t\tsourceColumn: Resim\n';
  const p = runProject([
    { name: 'R.SemanticModel/definition/tables/Urun.tmdl', sql: tm },
    { name: 'R.Report/definition/pages/p1/page.json', sql: JSON.stringify({ displayName: 'Ana' }) },
    { name: 'R.Report/definition/pages/p1/visuals/v1/visual.json', sql: vis('Urun', 'Ad') },
    { name: 'R.Report/definition/pages/p1/alt/page.json', sql: JSON.stringify({ displayName: 'Ayrıntı' }) },
    { name: 'R.Report/definition/pages/p1/alt/visuals/v2/visual.json', sql: vis('Urun', 'Resim') }
  ], { dialect: 'tsql' });
  const g = p.powerbi[0];
  assert.equal(g.visuals.length, 2);
  assert.deepEqual(g.visuals.map(v => v.page).sort(), ['Ana', 'Ayrıntı']);
  assert.deepEqual(g.unusedColumns, [], 'Resim sütunu alt sayfada kullanılıyor');
});
