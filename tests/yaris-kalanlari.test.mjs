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
  temiz('snowflake', "COPY INTO ham.s FROM @asama/s FILE_FORMAT = (TYPE = CSV)", ['@asama/s'], ['ham.s']);
  temiz('snowflake', "COPY INTO @cikis/s FROM gold.s FILE_FORMAT = (TYPE = CSV)", ['gold.s'], ['@cikis/s']);
  temiz('snowflake', "COPY INTO 's3://k/x' FROM (SELECT id FROM gold.s JOIN gold.u USING (id))", ['gold.s', 'gold.u'], ['s3://k/x']);
  temiz('snowflake', 'COPY INTO @cikis/s/ FROM (SELECT id FROM gold.s JOIN gold.u USING (id)) OVERWRITE = TRUE', ['gold.s', 'gold.u'], ['@cikis/s/']);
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

test('Rövanş: Databricks defteri hücre satırı ifade sonudur', () => {
  for (const son of ['DESCRIBE EXTENDED h.s.t2', 'DESCRIBE TABLE t2', 'SHOW TABLES IN gold', 'OPTIMIZE t2 ZORDER BY (x)', 'REFRESH TABLE t2', 'CACHE TABLE t2', 'VACUUM t2', 'USE CATALOG c', '-- MAGIC %md\n-- MAGIC ## Başlık'])
    for (const bas of ['SELECT * FROM a.b.users', 'SELECT id FROM a.b.users WHERE k = 1', 'SELECT id FROM a.b.users ORDER BY id'])
      temiz('databricks', `-- Databricks notebook source\n${bas}\n\n-- COMMAND ----------\n\n${son}\n`, ['a.b.users']);
  temiz('databricks', 'SELECT 1 FROM a -- COMMAND listesi\nJOIN b ON a.id = b.id', ['a', 'b']); // sıradan yorum
  temiz('databricks', "CREATE STREAMING TABLE h AS SELECT offset, value FROM STREAM(read_files('/v/x', format => 'json'))", [], ['h']);
});

test('Rövanş: iç içe yorum, @@global, CHANGES … AT, DISASSOCIATE', () => {
  for (const d of ['tsql', 'postgres', 'databricks']) temiz(d, 'SELECT id FROM a /* x (1 /* n */, 2 /* k */) */ JOIN b ON b.id = a.id', ['a', 'b']);
  temiz('mysql', 'SELECT id FROM a /* x /* y */ WHERE id > 1', ['a']); // MySQL ilk kapanışta biter
  temiz('tsql', 'SELECT id FROM a /* yol /* x */ JOIN b ON b.id = a.id', ['a', 'b']); // hiç kapanmayan iç içe yorum metni yutmaz
  temiz('mysql', "SELECT @@global.max_connections AS m, @`x y`, id FROM a WHERE k > @@session.x AND id IN (SELECT id FROM b)", ['a', 'b']);
  temiz('mysql', '/*!50001 CREATE VIEW v AS SELECT id FROM t */;', ['t'], ['v']);
  temiz('snowflake', 'SELECT * FROM a CHANGES (INFORMATION => DEFAULT) AT (OFFSET => -60) JOIN b USING (id)', ['a', 'b']);
  temiz('oracle', 'DELETE FROM f WHERE y < 2020\n/\nDISASSOCIATE STATISTICS FROM COLUMNS a.b\n/', ['f'], ['f']); // DELETE hedefi süzülürken okunur da
});

test('Rövanş: CREATE ile nesne türü arasındaki her önek atlanır', () => {
  const ON = { mysql: ['SQL SECURITY INVOKER', 'SQL SECURITY DEFINER', "ALGORITHM = MERGE DEFINER = 'root'@'localhost' SQL SECURITY INVOKER", 'DEFINER = `a`@`%`', 'DEFINER = CURRENT_USER()'], oracle: ['FORCE', 'NO FORCE', 'NOFORCE EDITIONABLE', 'EDITIONING', 'NONEDITIONABLE', 'FORCE EDITIONABLE EDITIONING'], snowflake: ['SECURE', 'SECURE RECURSIVE', 'LOCAL TEMPORARY SECURE', 'SECURE MATERIALIZED'], postgres: ['TEMP', 'TEMPORARY RECURSIVE', 'MATERIALIZED'], databricks: ['GLOBAL TEMPORARY', 'TEMP', 'MATERIALIZED'] };
  for (const [d, l] of Object.entries(ON)) for (const o of l) for (const r of ['', 'OR REPLACE ']) temiz(d, `CREATE ${r}${o} VIEW v AS SELECT id FROM t`, ['t'], ['v']);
  for (const [d, o] of [['oracle', 'GLOBAL TEMPORARY'], ['oracle', 'PRIVATE TEMPORARY'], ['oracle', 'IMMUTABLE BLOCKCHAIN'], ['snowflake', 'TRANSIENT'], ['snowflake', 'LOCAL TEMP'], ['postgres', 'UNLOGGED'], ['bigquery', 'EXTERNAL']]) temiz(d, `CREATE ${o} TABLE h AS SELECT id FROM t`, ['t'], ['h']);
  for (const [d, q] of [['oracle', 'CREATE UNIQUE INDEX i ON t (view_id)'], ['oracle', 'CREATE MATERIALIZED VIEW LOG ON t'], ['oracle', 'CREATE TYPE ty AS TABLE OF NUMBER'], ['mysql', "CREATE USER table_u IDENTIFIED BY 'x'"], ['postgres', 'CREATE PUBLICATION p FOR TABLE t'], ['tsql', 'CREATE STATISTICS s ON t (a)']]) temiz(d, q, []);
  const p = temiz('mysql', 'CREATE DEFINER = `a`@`%` PROCEDURE p() SQL SECURITY INVOKER BEGIN INSERT INTO h SELECT id FROM t; END', ['t'], ['h']); assert.ok(p);
});

test('Rövanş: gerçek betik biçimleri (yordam, görev, defter, dbt)', () => {
  temiz('oracle', 'CREATE OR REPLACE PACKAGE BODY pk AS\n  PROCEDURE a (p IN NUMBER) IS BEGIN INSERT INTO h1 SELECT * FROM k1; END a;\n  FUNCTION b RETURN NUMBER IS n NUMBER; BEGIN SELECT COUNT(*) INTO n FROM k2; RETURN n; END;\nEND pk;\n/', ['k1', 'k2'], ['h1']);
  temiz('tsql', 'CREATE OR ALTER FUNCTION dbo.f(@m int) RETURNS TABLE AS RETURN (SELECT SUM(s.T) AS t FROM dbo.S s WHERE s.M = @m)', ['dbo.s']);
  temiz('postgres', "CREATE FUNCTION g() RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM 1 FROM ayar WHERE k = 'x'; DELETE FROM kuyruk; END $$;", ['ayar', 'kuyruk'], ['kuyruk']);
  temiz('snowflake', "CREATE OR REPLACE TASK t WAREHOUSE = wh SCHEDULE = '5 MINUTE' AS INSERT INTO gold.o SELECT * FROM silver.a", ['silver.a'], ['gold.o']);
  temiz('bigquery', "ASSERT (SELECT COUNT(*) FROM ds.f) > 0 AS 'boş'; EXPORT DATA OPTIONS (uri = 'gs://k/*.csv') AS SELECT * FROM ds.g", ['ds.f', 'ds.g']);
  temiz('oracle', 'UPDATE (SELECT s.adet, h.fark FROM hareket h JOIN stok s ON h.uid = s.uid) SET adet = adet + fark', ['hareket', 'stok'], ['stok']);
  temiz('oracle', 'DELETE FROM (SELECT * FROM log_t WHERE tarih < SYSDATE - 30)', ['log_t'], ['log_t']);
  temiz('oracle', "SELECT * FROM a PARTITION (p1) x, b SUBPARTITION FOR (5) y, TABLE(XMLSEQUENCE(EXTRACT(XMLTYPE(x.c), '/a/b'))) t WHERE x.id = y.id", ['a', 'b']);
  temiz('oracle', 'SELECT CURSOR(SELECT id FROM b WHERE b.aid = a.id) AS c, a.k offset, a.z FROM a', ['a', 'b']);
  temiz('mysql', 'INSERT INTO t SET a = 1, b = (SELECT MAX(b) FROM u) ON DUPLICATE KEY UPDATE b = b + 1', ['u'], ['t']);
  temiz('mysql', 'SELECT a.id FROM a LEFT JOIN (b, c) ON (b.id = a.id AND c.id = a.id)', ['a', 'b', 'c']);
  temiz('postgres', 'SELECT size, option, id FROM ROWS FROM (generate_series(1, 3)) AS r(x) JOIN t ON t.id = r.x', ['t']);
  temiz('postgres', 'SELECT id FROM t ORDER BY id LIMIT 5 OFFSET 10', ['t']);
  temiz('sqlite', 'SELECT a.id FROM a LEFT JOIN b ON b.id IS a.id AND b.v IS NOT NULL', ['a', 'b']);
  temiz('tsql', "SELECT x.n.value('.', 'int') AS v FROM @b.nodes('//*') AS x(n) WHERE x.n IN (SELECT o.n FROM sys.objects o)", ['sys.objects']);
  temiz('snowflake', "with base as (select * from {{ ref('x_tmp') }}), f as (select\n {{ fivetran_utils.fill_staging_columns(source_columns=a(ref('x_tmp')), staging_columns=b()) }}\n\n {{ fivetran_utils.apply_source_relation(package_name='x') }}\n from base),\nfinal as (select id, upper(k) as k,\n source_relation\n\n {{ fivetran_utils.fill_pass_through_columns('p') }}\n from f)\nselect * from final", ['x_tmp']);
  temiz('snowflake', "select * from {{ ref('a') if var('k', True) else ref('b') }}", ['a']);
});

// 30 açık kaynak depodan 6.037 dosyada yayındaki sürümle fark taranarak bulundu: kalıplar kısa yeniden yazımdır
test('Açık kaynak taraması: SQL*Plus betikleri', () => {
  temiz('oracle', "PROMPT Don't use data in the table\nSELECT a FROM t ORDER BY a DESC\nprompt it's done\ncol a format a30\nSELECT b FROM u;", ['t', 'u']);
  temiz('oracle', "SELECT a FROM t\n/\n\nPRO ####\nPROMPT Don't stop\nBREAK ON REPORT\nSELECT b FROM u\n/", ['t', 'u']);
  temiz('oracle', 'SELECT a FROM t ORDER BY a, b\n/\nBREAK ON REPORT\n', ['t']);
  temiz('oracle', 'SELECT rem, prompt FROM t WHERE x = 1', ['t']); temiz('oracle', 'SELECT a,\nprompt\nFROM t', ['t']);
  temiz('oracle', 'SELECT a\n&_IF_ORA11 ,b\nFROM t\n&_IF_X union all\n&_IF_X select c, d from u where x in (0&liste) order by &1', ['t', 'u']);
  temiz('oracle', "SELECT a.id FROM &owner..emp a, sys.&tab b WHERE a.id = &id &kosul", ['&owner..emp', 'sys.&tab']);
  temiz('oracle', "SELECT a ||','|| b -\n||','|| c ||','|| -\nd FROM t", ['t']);
  temiz('oracle', "SELECT x.a FROM t, XMLTABLE('/a' PASSING t.x COLUMNS a NUMBER PATH 'a')(+) x JOIN u ON u.a = x.a", ['t', 'u']);
});
test('Açık kaynak taraması: T-SQL şablonu, grafik tablo, XML', () => {
  temiz('tsql', 'CREATE VIEW <sema, sysname, dbo>.<ad, sysname, vX>_ek AS <sorgu, , SELECT id, count(*) c\nFROM dbo.t GROUP BY id>\nGO', ['dbo.t'], ['dbo.vx_ek']);
  temiz('tsql', 'SELECT a.x FROM dbo.a WHERE a.x < 5 AND a.y > 3', ['dbo.a']);
  temiz('tsql', "SELECT p.$node_id, CAST(p.x AS XML).value('(/a)[1]', 'int') AS v FROM dbo.p JOIN dbo.r ON r.k = p.k", ['dbo.p', 'dbo.r']);
});
test('Açık kaynak taraması: PostgreSQL işleçleri, psql ve uzantı değişkenleri', () => {
  const x = temiz('postgres', "SELECT a.id FROM a JOIN b ON a.v <-> b.v < 5 WHERE a.x=-1 AND a.y @> b.y AND a.k ~* 'x' ORDER BY a.g <#> b.g LIMIT 5", ['a', 'b']);
  assert.equal(x.r.edges.filter(e => (e.conds || []).length).length, 1);
  temiz('postgres', "SELECT !! 'cat'::tsquery, point '(1,2)' ## lseg '[(0,0),(2,0)]', # path '((1,0),(0,1))', 5 # 3, @ -4 FROM t", ['t']);
  temiz('mysql', 'INSERT INTO t1 SET a = 1, b = 2 AS y(m, n) ON DUPLICATE KEY UPDATE b = m + n', [], ['t1']);
  temiz('oracle', 'GRANT SELECT,\nUPDATE (a, b)\nON hr.emp TO oe', []);
  temiz('postgres', 'SELECT 1-1, -x, a||-1, a<-1, a*-1, 5--yorum\n FROM t', ['t']);
  temiz('postgres', 'SELECT s.id FROM ONLY :CHUNK s JOIN :SEMA.is j ON j.id = s.id JOIN @extschema@.boyut b ON b.id = s.id', [':chunk', ':sema.is', '@extschema@.boyut']);
  temiz('postgres', 'SELECT $1.val1, x.* FROM crosstab(1) AS x ("a" integer, "b" DECIMAL(12, 4)) JOIN t ON (t.*) IS DISTINCT FROM (x.*)', ['t']);
  temiz('postgres', 'CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$ BEGIN SELECT a FROM t WHERE k = 1 INTO STRICT r; END $$;', ['t']);
});
test('Açık kaynak taraması: Oracle ve Snowflake söz dizimi', () => {
  temiz('oracle', "SELECT COUNT(*) FROM emp\n#pause\nJOIN dept ON dept.d = emp.d", ['dept', 'emp']);
  temiz('oracle', 'SELECT b.v FROM b PARTITION BY (b.p) RIGHT OUTER JOIN h ON h.x = b.x', ['b', 'h']);
  temiz('oracle', 'INSERT INTO h SELECT a FROM t LOG ERRORS INTO err$_h REJECT LIMIT UNLIMITED;\nUPDATE u SET a = 1 LOG ERRORS REJECT LIMIT 5;', ['t', 'u'], ['h', 'u']);
  temiz('oracle', "CREATE OR REPLACE JSON RELATIONAL DUALITY VIEW dv AS SELECT JSON {'_id' : t.id, 'k' : [ SELECT JSON {'a' : k.a} FROM kalem k WHERE k.tid = t.id ]} FROM t", ['kalem', 't'], ['dv']);
  temiz('oracle', "CREATE JSON RELATIONAL DUALITY VIEW dv AS SELECT JSON {'_id' : t.id, 'k' : [ SELECT JSON {'a' : k.a WITH NOUPDATE} FROM kalem k WITH INSERT UPDATE WHERE k.tid = t.id ], UNNEST (SELECT JSON {'s' : s.ad} FROM sube s WHERE s.id = t.sid)} FROM t WITH NOINSERT UPDATE DELETE", ['kalem', 'sube', 't'], ['dv']);
  temiz('oracle', 'SELECT a FROM dual\n\nspool x\nSELECT b FROM t WHERE ROWNUM < = 10\n/', ['dual', 't']);
  temiz('oracle', 'SELECT col.a FROM t\ncol WHERE col.a = 1', ['t']);
  temiz('oracle', 'CREATE OR REPLACE TRIGGER g BEFORE INSERT ON t FOR EACH ROW BEGIN SELECT MAX(x) INTO n FROM k WHERE id = :new.id AND y > 2; END;', ['k']);
  temiz('oracle', 'ALTER TABLE t MOVE ONLINE\nUPDATE INDEXES\n(i1 TABLESPACE ts);', []);
  temiz('snowflake', "CREATE TABLE h (a INT) WITH TAG (x = 'y') AS SELECT c.a, m!PREDICT(c.a, 4) AS p, :v:alan::INT FROM $sema.k AS c SAMPLE (75)", ['$sema.k'], ['h']);
  temiz('databricks', "CREATE EXTERNAL TABLE h STORED AS PARQUET LOCATION '/x'", []);
  temiz('databricks', 'CREATE EXTERNAL TABLE h STORED AS PARQUET AS SELECT a FROM k', ['k'], ['h']);
  temiz('snowflake', "select a, {{ dbt_utils.star(source('s', '0x')) }} from {{ source('s', '0x') }}", ['s.0x']);
});
test('Açık kaynak taraması: Spark, sqlite3 komutu, PostgreSQL mirası', () => {
  temiz('databricks', "CREATE TEMPORARY VIEW v AS VALUES (1, 'a'), (2, 'b') AS t(x, y);\nCREATE TABLE h USING JSON AS VALUES (0), (1) tab(c);", [], ['h', 'v']);
  temiz('databricks', 'SELECT COUNT(x) FROM VALUES 1, 2, 3 AS t(x) JOIN k ON k.x = t.x', ['k']);
  const p = temiz('databricks', 'SELECT posexplode(t.d) AS (sira, deger), t.k FROM t', ['t']);
  assert.deepEqual(outputsOf(p.r, 0).map(o => o.name), ['sira', 'deger', 'k']);
  temiz('databricks', "SELECT COUNT(*) FROM STREAM(olay) WATERMARK zaman DELAY OF INTERVAL 10 SECONDS GROUP BY window(zaman, '1 minute')", ['olay']);
  temiz('databricks', 'SELECT t.id FROM t LEFT ASOF JOIN k MATCH_CONDITION (t.z >= k.z) ON t.s = k.s', ['k', 't']);
  temiz('databricks', 'SELECT * FROM (a CROSS JOIN b) AS x (s1, s2)', ['a', 'b']);
  temiz('databricks', 'SELECT * FROM t BIN BY (RANGE a TO b BIN WIDTH INTERVAL 5 MINUTE)', ['t']);
  temiz('sqlite', "SELECT id FROM t;\n.print Don't\nSELECT id FROM u;", ['t', 'u']);
  temiz('sqlite', '.mode csv\n.headers on\nSELECT id FROM t;\n.quit', ['t']);
  temiz('postgres', 'SELECT p.ad FROM kisi* p', ['kisi']);
  temiz('postgres', 'MERGE INTO t USING s ON t.a = s.a WHEN NOT MATCHED THEN INSERT (a) OVERRIDING USER VALUE VALUES (s.a)', ['s', 't'], ['t']);
  temiz('tsql', "select id, {%- for y in yontem %}\nsum(case when k = '{{ y }}' then t end) as {{ y }}_tutar {%- if not loop.last %},{% endif -%}\n{% endfor %}\nfrom {{ ref('odeme') }}", ['odeme']);
});
test('Açık kaynak taraması: parametreli şema adı (OHDSI SqlRender), @betik çağrısı, işleç yerine değişken', () => {
  for (const d of ['tsql', 'postgres', 'oracle', 'bigquery', 'sqlite']) {
    temiz(d, 'UPDATE @sema.v SET a = 1 WHERE b = 2', ['@sema.v'], ['@sema.v']);
    temiz(d, 'INSERT INTO @sema.h (a) SELECT p.a FROM @sema.person p JOIN @sema.death o ON o.id = p.id', ['@sema.death', '@sema.person'], ['@sema.h']);
  }
  assert.doesNotThrow(() => run('UPDATE @a SET b = 1; SELECT * FROM @a.; DELETE FROM @a.b.', { dialect: 'postgres' }));
  temiz('oracle', "SELECT a FROM t WHERE x = '&1'\n@pr\n", ['t']);
  temiz('oracle', "SELECT TO_NUMBER('&1') &2 TO_NUMBER('&3') c FROM t WHERE a = 1 &k AND b = 2", ['t']);
  temiz('tsql', 'SELECT f.a FROM ::fn_trace_gettable(@p, 1) f JOIN dbo.t ON t.a = f.a; INSERT INTO dbo.h (a) VALUES (@b) OPTION (QUERYTRACEON 460)', ['dbo.t'], ['dbo.h']);
  temiz('snowflake', "{% if a() is string %}\nselect x as c from {{ ref('t') }} {{ limit_zero() }}\n{% else %}\nselect 1\n{% endif %}", ['t']);
});
test('Açık kaynak taraması: Snowflake ve Databricks görünüm türleri', () => {
  temiz('snowflake', "CREATE OR REPLACE SEMANTIC VIEW s.v TABLES (a AS db.s.t1 PRIMARY KEY (id) COMMENT = 'x', db.s.t2) RELATIONSHIPS (r AS t2 (id) REFERENCES a) METRICS (a.n AS COUNT(id))", ['db.s.t1', 'db.s.t2'], ['s.v']);
  temiz('databricks', 'CREATE VIEW v WITH METRICS LANGUAGE YAML AS $$\nversion: 1.0\nsource: k.s.t\n$$', ['k.s.t'], ['v']);
  temiz('snowflake', 'INSERT INTO h SELECT $1:log_id::VARCHAR, $1:arac.id::INT FROM (SELECT $1 FROM t)', ['t'], ['h']);
  temiz('databricks', 'SELECT a, b, SUM(c) FROM t GROUP BY a, b GROUPING SETS ((a, b), (a)) ORDER BY a', ['t']);
});
test('Açık kaynak taraması: dbt makroları bulunduğu yere uyar', () => {
  const m = (q, o) => temiz('snowflake', q, o);
  m("select id, x {{ ek_sutunlar }} from {{ ref('a') }} {{ limit_satiri }}", ['a']);
  m("select id from {{ ref('a') }} where x = 1 {{ dbt_x.union_distinct() }} select id from {{ ref('b') }}", ['a', 'b']);
  m("select cast({{ quote_column('plan') }} as {{ dbt.type_string() }}) as {{ quote_column('plan') }}, f.{{ quote_column('y') }} from {{ ref('a') }} f", ['a']);
  m("select {% for x in y %} {{ f(x['a']) }}{{ ' as ad' if loop.first else '' }} {% endfor %} from {{ ref('t') }}", ['t']);
  m("with u as ({% for x in y %} select '{{ x }}' as a from {{ ref('a') }} {% if not loop.last %} union all {% endif %} {% else %} select 1 as a {% endfor %}) select a from u", ['a']);
  m("with u as ({% for x in y %} select 1 as a from {{ ref('a') }} {% if not loop.last %} union all {% endif %} {% endfor %} {% if y | length == 0 %} select 2 as a {% endif %}) select a from u {% if not z %} where a = 1 {% endif %}", ['a']);
  m('{{ log("x") }}\nselect id from {{ eski_vt }}.{{ sema }}.siparis', ['eski_vt.sema.siparis']);
  assert.deepEqual(temiz('bigquery', 'SELECT id FROM `{{ proje }}.{{ sema }}.t1`', ['proje.sema.t1']).sorun, []);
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

// 27 Aralık 2026, üçüncü tur: şablon ifadesi bulunduğu konumda ne ise (işlenen, işleç, ad parçası) onun yerine geçer.
test('dbt: şablon ifadesi hiçbir konumda deyimi bozmaz; iki tablo ve birleşim okunur', () => {
  const F = "from {{ ref('a') }} t join {{ ref('b') }} u on t.id = u.id";
  const DEGER = ["{{ var('g') }}", '{{ g }}', '{{ m() }}', "{{ m('x') }}", '{{- g -}}', '{{ g | upper }}', "{{ cfg['k'] }}", "{{ m(\n 'x'\n) }}", "{{ '%s' % g }}"];
  const YER = [
    v => `select t.p * ${v} * 1.0 / t.q as o ${F}`, v => `select round(100.0 * ${v}, 1) as o, t.p ${F}`, v => `select count(*) * ${v} as o ${F}`, v => `select t.k ${F} where t.x * ${v} > 100 and t.y = 1`,
    v => `select cast(t.p * ${v} as int) as o ${F}`, v => `select t.k ${F} group by t.k having sum(t.p) * ${v} > 10`, v => `select t.*, ${v} as o ${F}`, v => `select t.k ${F} limit 5 offset ${v}`,
    v => `select t.p_${v} as o ${F}`, v => `select t.${v}_p as o ${F}`, v => `select t.a_${v}_b * 2 as o ${F}`, v => `select t.p as o_${v} ${F}`, v => `select ${v}(t.p) as o ${F}`, v => `select f_${v}(t.p) as o ${F}`,
  ];
  for (const y of YER) for (const v of DEGER) { const x = temiz('postgres', y(v), ['a', 'b']); assert.equal(x.r.statements.length, 1, y(v)); assert.ok(x.r.edges.some(e => e.labels.join().includes('JOIN')), y(v)); }
  // işlecin kendisi değişken
  for (const q of [`select t.p ${F} where t.x {{ islec }} t.y and t.z > 1`, `select t.p {{ islec }} t.q as o ${F}`, `select t.p ${F} where t.x > 1 {{ bag }} t.y > 2`, `select t.p ${F} where t.x {{ islec }} (select max(id) from {{ ref('b') }})`]) temiz('postgres', q, ['a', 'b']);
  // tablo adının parçası: iki tablo da görünür
  for (const v of ['{{ s }}', '{{ m() }}', "{{ m('x') }}", '{% if g %}x{% endif %}', '{# not #}x']) for (const ad of [`s_${v}`, `k_${v}.s`, `s_${v}_t`]) {
    const x = oku('postgres', `select t.p from ${ad} t join {{ ref('b') }} u on t.id = u.id`); assert.deepEqual([x.sorun, x.oku.length, x.oku.includes('b'), x.r.statements.length], [[], 2, true, 1], ad);
  }
  for (const q of [`select t.p {% if g %} * 2 {% endif %} as o ${F}`, `select t.p * {# iki # ' #} 2 as o ${F}`, `select t.p ${F} where t.x{% if g %}_y{% endif %} = 1`]) temiz('postgres', q, ['a', 'b']);
});

test('dbt: değişmemesi gerekenler: yıldızın ardındaki makro sütun listesidir; satır numaraları korunur', () => {
  temiz('snowflake', "select * {{ gunler() }} from {{ ref('a') }}", ['a']);
  temiz('snowflake', "select t.*, sum(x) {{ kosul }} as s from {{ ref('a') }} t {{ ek }} group by 1", ['a']);
  const r = run("select t.a_{{ m(\n'x'\n) }}_b\nfrom {{ ref('a') }} t\nwhere t.x = = 1", { dialect: 'postgres' });
  assert.deepEqual([...new Set(r.issues.filter(i => i.code === 'unexpected').map(i => i.line))], [5]);
});

test('Databricks ölçü görünümü: source SELECT ise tabloları okunur, joins kaynakları görünür, okunamayan söylenir', () => {
  const g = y => 'CREATE OR REPLACE VIEW k.v WITH METRICS LANGUAGE YAML AS $$\n' + y + '\n$$;\nSELECT x FROM son';
  for (const s of ['source: |\n  SELECT x\n  FROM a JOIN b ON a.i = b.i', 'source: >-\n  SELECT x FROM a\n  JOIN b ON a.i = b.i\nfilter: x > 1', 'source: SELECT x FROM a JOIN b ON a.i = b.i', 'source: "SELECT x FROM a JOIN b ON a.i = b.i"  # not', 'source: SELECT x\n  FROM a\n  JOIN b ON a.i = b.i',
    'version: 1.1\r\nsource: |\r\n  WITH c AS (SELECT * FROM a)\r\n  SELECT x FROM c JOIN b ON c.i = b.i\r\ndimensions:\r\n  - name: x\r\n    expr: x'])
    temiz('databricks', g(s), ['a', 'b', 'son'], ['k.v']);
  const x = temiz('databricks', g('source: k.a\njoins:\n  - name: m\n    source: k.m\n    on: source.i = m.i\n  - name: n\n    source: SELECT * FROM k.n\n    using: [i, j]'), ['k.a', 'k.m', 'k.n', 'son'], ['k.v']);
  assert.ok(x.r.edges.some(e => e.conds.includes('source.i = m.i')) && x.r.edges.some(e => e.conds.includes('USING (i, j)')));
  assert.equal(oku('databricks', g('source: |\n  SELECT x\n  FROM a\n  WHERE = 1')).sorun[0].split(':')[1], '5', 'satır numarası dosyadaki satırdır');
  for (const y of ['dimensions:\n  - name: a', 'source: |\n  FROMM a']) assert.equal(oku('databricks', g(y)).sorun.length, 1, y);
});

test('Snowflake: // satır yorumudur; dosya yolu ve aşama yolu yorum değildir', () => {
  for (const y of ["// Ali'nin notu", '//SELECT * FROM eski;', '// a /* b']) temiz('snowflake', `SELECT a ${y}\nFROM t ${y}\nWHERE b = 'x//y';\n${y}\nSELECT c FROM u`, ['t', 'u']);
  assert.deepEqual(oku('snowflake', 'PUT file:///tmp/a.csv @asama;\nSELECT c FROM u').oku, ['u']);
  assert.equal(temiz('snowflake', 'COPY INTO t FROM @asama//gun/a.csv;\nSELECT c FROM u', ['@asama//gun/a.csv', 'u'], ['t']).r.statements.length, 2);
  assert.ok(oku('postgres', 'SELECT a // b FROM t').r.statements.length >= 1);
});

test('Gereksiz bildirim yok: hesap yapan $$ gövdesi, sütun yetkisi, MODEL, UPDATETEXT, top adı, bitişik değişken, JSON_OBJECT', () => {
  temiz('postgres', "CREATE FUNCTION f(y text) RETURNS int LANGUAGE plpgsql AS $$ BEGIN IF y <> '$[#]' THEN RAISE EXCEPTION 'olmaz'; END IF; RETURN 1; END $$;", []);
  temiz('databricks', "CREATE FUNCTION f() RETURNS STRING LANGUAGE PYTHON AS $$\nimport x\nfrom x import y\nreturn y()\n$$;\nSELECT a FROM t", ['t']);
  assert.equal(oku('postgres', 'CREATE FUNCTION f() RETURNS int AS $$ return 1 $$ LANGUAGE plpython3u;').sorun.length, 1, 'plpython tablo okuyabilir: söylenir');
  assert.equal(oku('postgres', 'CREATE FUNCTION f() RETURNS int LANGUAGE plpgsql AS $$ SELEC INTO x $$;').sorun.length >= 1, true);
  for (const d of ['postgres', 'mysql', 'tsql']) temiz(d, 'GRANT\nSELECT\n  (a, b),\nUPDATE (c) ON t TO rol;\nSELECT a FROM k', ['k']);
  temiz('oracle', "SELECT u, y, s FROM satis MODEL PARTITION BY (u) DIMENSION BY (y) MEASURES (s) RULES (s[2001] = s[2000]) ORDER BY 1", ['satis']);
  temiz('oracle', 'SELECT * FROM satis MODEL REFERENCE r ON (SELECT k, o FROM kur) DIMENSION BY (k) MEASURES (o) MAIN a DIMENSION BY (y) MEASURES (s) (s[1] = 2)', ['kur', 'satis']);
  temiz('oracle', 'SELECT model.id FROM satis model WHERE model.id = 1', ['satis']);
  temiz('tsql', "SELECT @p = TEXTPTR(m) FROM t\nUPDATETEXT t.m @p 1 1 'b'\nSELECT a FROM k", ['k', 't']);
  for (const d of ['oracle', 'snowflake', 'postgres', 'sqlite']) temiz(d, 'SELECT top.id FROM (SELECT id FROM a) top JOIN b ON b.id = top.id', ['a', 'b']);
  temiz('tsql', 'SELECT TOP 10 id FROM a', ['a']); temiz('snowflake', 'SELECT TOP 10 id FROM a', ['a']);
  temiz('databricks', 'SELECT * FROM ${a}.${b}_${c}_x.tablo t JOIN stg_${o}.k k ON t.i = k.i', ['${a}.${b}_${c}_x.tablo', 'stg_${o}.k']);
  temiz('tsql', "SELECT JSON_OBJECT('a': x, 'b':y NULL ON NULL) AS j FROM t", ['t']);
  assert.deepEqual(oku('sqlite', 'UPDATE OR REPLACE t SET a = 1').yaz, ['t']);
});
