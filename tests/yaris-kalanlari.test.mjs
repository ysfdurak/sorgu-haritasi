// 27 Aralık 2026, sürüm yarışı: yayındaki sürüm ile birleştirilmiş yeni sürüm aynı 1.231 girdide karşılaştırıldı. Aşağıdaki
// yazımlarda yeni sürüm geçerli SQL'e "okunamayan parça" diyor, tablo düşürüyor ya da olmayan SELECT * bulgusu veriyordu.
// Beklenen değerler yazımın anlamından elle çıkarıldı (Oracle, MySQL, SQL Server, BigQuery, Databricks belgeleri), kodun çıktısından değil.
import './_ortak.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run, outputsOf } from '../web/js/core.js';
import { runProject, projectMarkdown } from '../web/js/project.js';
import { projectXlsx } from '../web/js/xlsx.js';
import { ortakYukle } from '../web/js/pbiusage.js';

const oku = (d, q) => {
  const r = run(q, { dialect: d }), ad = (...k) => [...new Set([...r.nodes.values()].filter(n => k.includes(n.kind)).map(n => n.name.toLowerCase()))].sort();
  return { oku: ad('table'), yaz: ad('target', 'view'), sorun: r.issues.filter(i => i.code !== 'procedural' && i.code !== 'unresolved').map(i => `${i.code}:${i.line}:${i.text}`), bulgu: r.findings.map(f => f.rule), r };
};
const temiz = (d, q, o, y = []) => { const x = oku(d, q); assert.deepEqual([x.oku, x.yaz, x.sorun], [o, y, []], `${d}: ${q}`); return x; };

test('Hakemin yalnız eski sürümde doğru bulduğu dört girdi: bildirim yok, tablolar doğru', () => {
  temiz('mysql', "SELECT name FROM users WHERE name LIKE BINARY 'A%'", ['users']); // gh023
  temiz('oracle', 'CREATE TABLE rapor_2026 AS\nSELECT * FROM satis WHERE yil = 2026\n/\nCREATE INDEX ix_rapor ON rapor_2026 (tarih)\n/\n', ['satis'], ['rapor_2026']); // gh032
  temiz('oracle', "CREATE OR REPLACE VIEW v_aktif AS\nSELECT id, ad FROM musteri WHERE durum = 'A'\n/\nCREATE OR REPLACE SYNONYM aktif FOR v_aktif\n/\n", ['musteri'], ['v_aktif']); // gh036
  temiz('tsql', "SELECT @s = N'SET x = 0;' + (SELECT QUOTENAME(c.name) + N' = NULL' FROM tempdb.sys.columns AS c WHERE c.name <> N'k' ORDER BY c.column_id FOR XML PATH(N''), TYPE).value('(./text())[1]', 'nvarchar(max)')", ['tempdb.sys.columns']); // z0901
});

test("Oracle: satırda tek başına / ifadeyi bitirir; ardından gelen komut önceki ifadeye karışmaz", () => {
  const BAS = [['SELECT id FROM a WHERE k = 1', ['a'], []], ['INSERT INTO t SELECT id FROM a WHERE k > 5', ['a'], ['t']], ['CREATE OR REPLACE VIEW v AS SELECT id FROM a ORDER BY id', ['a'], ['v']]];
  const SON = ['CREATE INDEX i ON a (id)', 'CREATE SYNONYM s FOR a', 'DROP TABLE eski_yedek', 'ALTER TABLE a ADD c NUMBER', 'GRANT SELECT ON a TO u', "COMMENT ON TABLE a IS 'x'", 'COMMIT', 'PROMPT bitti', 'SPOOL OFF', 'SET TIMING ON', '@sonraki.sql', 'PURGE RECYCLEBIN', 'EXIT'];
  for (const [b, o, y] of BAS) for (const s of SON) for (const ayrac of ['\n/\n', '\r\n  / \r\n']) {
    const x = temiz('oracle', b + ayrac + s + ayrac, o, y);
    assert.ok(!x.bulgu.includes('divZero'), 'bölme sanılmaz: ' + s);
  }
});

test('Oracle: satırlara bölünmüş bölme hâlâ bölmedir', () => {
  for (const q of ['SELECT toplam\n/\nadet AS oran\nFROM satis', 'SELECT SUM(t)\n/\nNULLIF(SUM(a), 0) AS b\nFROM satis', 'SELECT x\n/\n(SELECT COUNT(*) FROM satis) AS p FROM satis', 'SELECT kapanis\n/\nstart\nFROM satis']) {
    const x = temiz('oracle', q, ['satis']); assert.equal(x.r.statements.length, 1, q);
  }
});

test('Oracle: INSERT INTO (alt sorgu) hedefi ve kaynağı gösterir; hedef belli değilse söylenir', () => {
  const x = temiz('oracle', 'INSERT INTO (SELECT id, ad FROM musteri) SELECT id, ad FROM aday', ['aday'], ['musteri']);
  assert.equal(x.r.statements.length, 1);
  temiz('oracle', "INSERT INTO (SELECT id, ad FROM musteri WHERE bolge = 1 WITH CHECK OPTION) VALUES (1, 'x')", [], ['musteri']);
  const b = oku('oracle', 'INSERT INTO (SELECT m.id FROM musteri m JOIN bolge b ON b.id = m.b) SELECT id FROM aday');
  assert.deepEqual(b.oku, ['aday']); assert.equal(b.sorun.length, 1);
  const t = oku('tsql', 'INSERT INTO (SELECT id FROM musteri) SELECT id FROM aday');
  assert.deepEqual(t.oku, ['aday']); assert.equal(t.sorun.length, 1, 'başka lehçede sessiz kalmaz');
  temiz('oracle', 'INSERT INTO arsiv a SELECT * FROM fatura f', ['fatura'], ['arsiv']);
});

test('CLONE, COPY ve sütunları yazılmış INSERT ALL kaynağında SELECT * bulgusu yok; gerçek SELECT * bulgusu duruyor', () => {
  assert.ok(!temiz('snowflake', 'CREATE TABLE dev.satis CLONE prod.satis', ['prod.satis'], ['dev.satis']).bulgu.includes('selectStarInsert'));
  assert.ok(!temiz('bigquery', 'CREATE TABLE ds.k COPY ds.a', ['ds.a'], ['ds.k']).bulgu.includes('selectStarInsert'));
  temiz('bigquery', 'CREATE SNAPSHOT TABLE ds.anlik CLONE ds.asil', ['ds.asil'], ['ds.anlik']);
  assert.ok(!temiz('snowflake', 'INSERT FIRST WHEN tutar > 100 THEN INTO b ELSE INTO k SELECT id, tutar FROM s', ['s'], ['b', 'k']).bulgu.includes('selectStarInsert'));
  assert.ok(oku('snowflake', 'INSERT ALL INTO a INTO b SELECT * FROM s').bulgu.includes('selectStarInsert'));
  assert.ok(oku('snowflake', 'INSERT INTO a SELECT * FROM s').bulgu.includes('selectStarInsert'));
});

test('İki sürümün de yanlış okuduğu geçerli yazımlar', () => {
  temiz('oracle', 'SELECT s.sid, s.serial#, p.spid FROM v$session s JOIN v$process p ON p.addr = s.paddr WHERE s.sid = &sid AND s.k = &&yil', ['v$process', 'v$session']);
  temiz('bigquery', 'SELECT a.id, # kimlik\n b.ad FROM ds.a a JOIN ds.b b ON b.id = a.id', ['ds.a', 'ds.b']);
  temiz('tsql', "SELECT m.Id, STUFF((SELECT ', ' + e.Ad FROM dbo.Etiket e WHERE e.MId = m.Id FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 2, '') AS E FROM dbo.Musteri m", ['dbo.etiket', 'dbo.musteri']);
  temiz('tsql', "WITH XMLNAMESPACES ('urn:x' AS n) SELECT b.Id FROM dbo.Belge b", ['dbo.belge']);
  temiz('tsql', "WITH XMLNAMESPACES ('urn:x' AS n), c AS (SELECT Id FROM dbo.Belge) INSERT INTO dbo.H (Id) SELECT Id FROM c", ['dbo.belge'], ['dbo.h']);
  temiz('postgres', 'SELECT * FROM a WHERE id IN (TABLE ids)', ['a', 'ids']);
  temiz('postgres', 'SELECT * FROM a u TABLESAMPLE BERNOULLI (10) JOIN b ON b.id = u.id', ['a', 'b']);
  temiz('postgres', 'EXPLAIN (ANALYZE) SELECT a.id FROM a JOIN b ON b.id = a.id', ['a', 'b']);
  temiz('mysql', "SELECT p.ad FROM urun p JOIN stok s ON s.pid = p.id AND BINARY s.lot = p.lot", ['stok', 'urun']);
  temiz('databricks', 'MERGE WITH SCHEMA EVOLUTION INTO h USING k ON h.id = k.id WHEN MATCHED THEN UPDATE SET *', ['h', 'k'], ['h']); // MERGE hedefi eşleştirmede okunur da
  temiz('databricks', 'SELECT t.id FROM olay VERSION AS OF 3 t JOIN boyut b ON b.id = t.id', ['boyut', 'olay']);
  temiz('oracle', "INSERT INTO aciklama VALUES (2408-\n,'TR'-\n,UNISTR(-\n'a \\0131 '||-\n'b'-\n));", [], ['aciklama']);
  temiz('oracle', 'CREATE GLOBAL TEMPORARY TABLE gt (id NUMBER) ON COMMIT DELETE ROWS', [], []);
  temiz('tsql', 'SELECT Id FROM dbo.A WHERE K = 1\nREVERT', ['dbo.a']);
  assert.equal(temiz('tsql', 'SELECT Id FROM dbo.A\nREVERT', ['dbo.a']).r.statements.length, 2, 'REVERT takma ad değil');
  temiz('tsql', 'SELECT Id FROM dbo.A WHERE K = 1\nADD SIGNATURE TO dbo.P BY CERTIFICATE c', ['dbo.a']);
  temiz('mysql', 'SELECT COUNT(*) FROM siparis WHERE k = 1 INTO n', ['siparis']);
  assert.deepEqual(run('SET TIMING ON\nSELECT id FROM a', { dialect: 'oracle' }).issues, [], "SQL*Plus SET'i yordam değildir");
});

test('Güçlendirme: seçim sonu virgülü, ((SELECT …) - x), INTERVAL n + 1 DAY, COPY INTO, IN tablo, XMLTABLE COLUMNS, FROM (DELETE …)', () => {
  temiz('snowflake', 'SELECT id, SUM(x) AS t, FROM a JOIN b USING (id) GROUP BY id', ['a', 'b']);
  assert.equal(oku('postgres', 'SELECT id, FROM a').sorun.length > 0, true, 'başka lehçede hata söylenir');
  const p = temiz('postgres', 'SELECT ((SELECT max(x) FROM a) - (SELECT min(x) FROM b)) / 2 AS f, c.id AS k FROM c', ['a', 'b', 'c']);
  assert.deepEqual(outputsOf(p.r, 0).map(o => o.name), ['f', 'k']);
  temiz('postgres', 'SELECT ((SELECT x FROM a) UNION (SELECT x FROM b)) AS u FROM c', ['a', 'b', 'c']);
  temiz('bigquery', 'SELECT DATE_ADD(d, INTERVAL n + 1 DAY) AS s, x FROM ds.a JOIN ds.b USING (id)', ['ds.a', 'ds.b']);
  temiz('mysql', 'SELECT id FROM f WHERE t > NOW() - INTERVAL gun * 2 DAY AND k IN (SELECT k FROM kural)', ['f', 'kural']);
  temiz('snowflake', "COPY INTO ham.s FROM @asama/s FILE_FORMAT = (TYPE = CSV)", [], ['ham.s']);
  temiz('snowflake', "COPY INTO @cikis/s FROM gold.s FILE_FORMAT = (TYPE = CSV)", ['gold.s']);
  temiz('snowflake', "COPY INTO 's3://k/x' FROM (SELECT id FROM gold.s JOIN gold.u USING (id))", ['gold.s', 'gold.u']);
  temiz('snowflake', 'COPY INTO @cikis/s/ FROM (SELECT id FROM gold.s JOIN gold.u USING (id)) OVERWRITE = TRUE', ['gold.s', 'gold.u']);
  temiz('databricks', "COPY INTO h FROM (SELECT a FROM 's3://k/y') FILEFORMAT = CSV", ['s3://k/y'], ['h']);
  temiz('snowflake', 'CREATE OR REPLACE TABLE h COPY GRANTS AS SELECT id FROM k', ['k'], ['h']); // COPY GRANTS kopya kaynağı değildir
  temiz('oracle', 'SELECT a.id FROM &sema..fatura a JOIN cari c ON c.id = a.cid', ['&sema..fatura', 'cari']);
  temiz('sqlite', 'SELECT id FROM t WHERE id NOT IN secili AND k = 2', ['secili', 't']);
  temiz('oracle', "SELECT x.ad FROM belge b, XMLTABLE('/a/b' PASSING b.icerik COLUMNS ad VARCHAR2(20) PATH '@ad', no NUMBER PATH 'no') x JOIN cari c ON c.no = x.no", ['belge', 'cari']);
  temiz('tsql', 'INSERT INTO dbo.Arsiv SELECT * FROM (DELETE FROM dbo.Kuyruk OUTPUT deleted.*) d', ['dbo.kuyruk'], ['dbo.arsiv', 'dbo.kuyruk']);
});

test('İç içe birleşimde dış koşul düşmez: a JOIN b JOIN c ON … ON … ve a LEFT JOIN (b JOIN c ON …) ON …', () => {
  for (const [d, q] of [['tsql', 'SELECT a.x FROM t1 a LEFT JOIN t2 b JOIN t3 c ON c.id = b.id ON b.id = a.id WHERE a.k = 1'], ['postgres', 'SELECT a.x FROM t1 a LEFT JOIN (t2 b JOIN t3 c ON c.id = b.id) ON b.id = a.id WHERE a.k = 1']]) {
    const x = temiz(d, q, ['t1', 't2', 't3']);
    const kosul = x.r.edges.filter(e => (e.conds || []).length).map(e => [e.labels.join(), e.conds.join().replace(/\s+/g, ' ')]).sort();
    assert.deepEqual(kosul, [['INNER JOIN', 'c.id = b.id'], ['LEFT JOIN', 'b.id = a.id']], q);
  }
  const m = temiz('mysql', 'SELECT a.id FROM a JOIN b JOIN c ON c.id = b.id WHERE a.id = b.aid', ['a', 'b', 'c']);
  assert.equal(m.r.edges.filter(e => (e.conds || []).length).length, 1);
});

// Satis dosyası sağlam, Urun dosyasında birleştirme çakışması kalmış
const dosyalar = bozuk => [{ name: 'R.SemanticModel/definition/tables/Satis.tmdl', sql: `table Satis\n\tmeasure Magazalar = DISTINCTCOUNT(Satis[Magaza])\n\tmeasure Eski = 1\n\tcolumn Magaza\n\t\tsourceColumn: Magaza\n` },
  { name: 'R.SemanticModel/definition/tables/Urun.tmdl', sql: `table Urun\n${bozuk ? '<<<<<<< HEAD\n' : ''}\tcolumn Ad\n\t\tsourceColumn: Ad\n` },
  { name: 'R.Report/report.json', sql: JSON.stringify({ sections: [{ displayName: 'S', visualContainers: [{ config: JSON.stringify({ name: 'v', singleVisual: { visualType: 'card', prototypeQuery: { From: [{ Name: 's', Entity: 'Satis' }], Select: [{ Measure: { Expression: { SourceRef: { Source: 's' } }, Property: 'Magazalar' }, Name: 'Satis.Magazalar' }] } } }) }] }] }) }];

test('Power BI modeli tam okunamadıysa Excel ve Markdown "evet" ya da "0 ölçü" değil "hesaplanamadı" der', async () => {
  await ortakYukle();
  for (const [dil, yok, evet, hayir] of [['tr', 'hesaplanamadı', 'evet', 'hayır'], ['en', 'could not be computed', 'yes', 'no']]) {
    const metin = b => Buffer.from(projectXlsx(runProject(dosyalar(b), { dialect: 'tsql' }), dil, r => r, f => f.rule)).toString('utf8');
    const kac = (s, w) => s.split(`>${w}<`).length - 1;
    const bozuk = metin(true), saglam = metin(false);
    assert.ok(kac(bozuk, yok) >= 3, 'Satis: iki ölçü ve bir sütun'); assert.equal(kac(bozuk, evet), 0); assert.equal(kac(bozuk, hayir), 0); assert.match(bozuk, /Urun\.tmdl:2/);
    assert.equal(kac(saglam, yok), 0); assert.equal(kac(saglam, evet), 2); assert.equal(kac(saglam, hayir), 2, 'Eski ve Urun[Ad]'); assert.doesNotMatch(saglam, /okunamayan parça \(|unreadable part \(/);
  }
  const p = runProject(dosyalar(true), { dialect: 'tsql' });
  assert.doesNotMatch(projectMarkdown(p, 'tr'), /kullanılmayan: 0/); assert.match(projectMarkdown(p, 'tr'), /kullanılmayan alanlar hesaplanamadı/);
});

test('Power BI modeli tam okunamadıysa komut satırı söyler; sağlam modelde susar', () => {
  const kok = mkdtempSync(path.join(tmpdir(), 'sorgu-yaris-')), cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'mcp', 'cli.mjs');
  try {
    for (const bozuk of [true, false]) {
      const k = path.join(kok, String(bozuk)); for (const f of dosyalar(bozuk)) { mkdirSync(path.dirname(path.join(k, f.name)), { recursive: true }); writeFileSync(path.join(k, f.name), f.sql); }
      const tr = spawnSync(process.execPath, [cli, k, '--esik', 'yok'], { encoding: 'utf8' }).stdout, en = spawnSync(process.execPath, [cli, k, '--esik', 'yok', '--dil', 'en'], { encoding: 'utf8' }).stdout;
      if (bozuk) { assert.match(tr, /okunamadı \(.*Urun\.tmdl:2.*hesaplanamadı/); assert.match(en, /could not be read \(.*Urun\.tmdl:2/); } else { assert.doesNotMatch(tr, /okunamadı|hesaplanamadı/); assert.doesNotMatch(en, /could not/); }
    }
  } finally { rmSync(kok, { recursive: true, force: true }); }
});
