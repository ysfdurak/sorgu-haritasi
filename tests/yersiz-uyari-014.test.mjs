// 0.14.0: 159 bakılmamış depodaki sorgular okunarak bulunan yersiz uyarılar.
// Her satırda iki sorgu var: ilkinde uyarı çıkmaz (ya da bilgi notudur), benzeri olan ikincide hâlâ çıkar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { YAVAS, dizinler } from './dizinli.mjs';
import { run } from '../web/js/core.js';

const sev = (q, kural, dialect) => { const f = run(q, YAVAS.test(kural) ? { dialect, schema: 'CREATE TABLE dbo.zz (a int);\n' + dizinler(q) } : { dialect }).findings.find(x => x.rule === kural); return f ? f.sev : ''; };
const CIFT = [
  // [lehçe, kural, yersiz sorgu, beklenen, gerçek sorgu, beklenen]
  ['mysql', 'cartesianJoin', 'DELETE t1, t2 FROM t1 INNER JOIN t2 ON t1.id = t2.id WHERE t1.x = 0', '', 'SELECT t1.a, t2.b FROM t1 INNER JOIN t2 ON t1.id = t1.ust WHERE t1.x = 0', 'high'],
  ['mysql', 'unusedJoin', 'DELETE t1, t2 FROM t1 INNER JOIN t2 ON t1.id = t2.id WHERE t1.x = 0', '', 'SELECT t1.a FROM t1 INNER JOIN t2 ON t1.id = t2.id', 'info'],
  ['tsql', 'fanOut', 'SELECT S.StudentID, SUM(C.Ucret) AS t FROM STUDENT S JOIN ENROLLMENT E ON S.StudentID = E.StudentID JOIN COURSE C ON C.CourseID = E.CourseID GROUP BY S.StudentID', '', 'SELECT E.Term, SUM(C.Ucret) AS t FROM ENROLLMENT E JOIN COURSE C ON C.CourseID = E.CourseID GROUP BY E.Term', 'mid'],
  ['postgres', 'fanOut', 'WITH a AS (SELECT gun, tur, SUM(x) AS c FROM t GROUP BY 1, 2), b AS (SELECT gun, COUNT(*) AS n FROM t GROUP BY 1) SELECT a.gun, SUM(a.c) / NULLIF(b.n, 0) FROM a JOIN b ON b.gun = a.gun GROUP BY a.gun, b.n', '', 'WITH a AS (SELECT gun, SUM(x) AS c FROM t GROUP BY 1), b AS (SELECT gun, tur, COUNT(*) AS n FROM t GROUP BY 1, 2) SELECT a.gun, SUM(a.c) FROM a JOIN b ON b.gun = a.gun GROUP BY a.gun', 'mid'],
  ['bigquery', 'fanOut', 'SELECT e.esik, SUM(k.adet) AS t FROM esikler e CROSS JOIN kirilim k GROUP BY e.esik', '', 'SELECT SUM(k.adet) AS t FROM kirilim k CROSS JOIN esikler e', 'mid'],
  ['snowflake', 'fanOut', 'SELECT SUM(o.tutar) AS t FROM siparis o JOIN dim_eyalet e ON e.eyalet_code = o.eyalet_code', '', 'SELECT SUM(o.tutar) AS t FROM siparis o JOIN siparis_detay d ON d.siparis_id = o.id', 'mid'],
  ['postgres', 'cartesianComma', "SELECT p.id, u.id FROM products p, users u WHERE p.sku = 'S1' AND u.email = 'a@b.c'", 'info', "SELECT p.id, u.id FROM products p, users u WHERE p.sku = 'S1'", 'high'],
  ['postgres', 'cartesianJoin', 'SELECT c.relname, o.oprname FROM pg_catalog.pg_class c JOIN pg_catalog.pg_operator o ON o.oid = qual.opno WHERE c.oid = qual.relid', '', 'SELECT m.ad, s.no FROM musteri m JOIN siparis s ON s.tur = 3 AND s.no = s.ust', 'high'],
  ['tsql', 'andOrPrecedence', 'SELECT a FROM t WHERE x = 1 AND y = 2 OR x = 3 AND y = 4', '', 'SELECT a FROM t WHERE x = 1 OR x = 3 AND y = 4', 'mid'],
  ['tsql', 'existsUncorrelated', 'WITH s AS (SELECT id FROM t WHERE z = 1) SELECT a FROM u WHERE EXISTS (SELECT 1 FROM s)', '', 'SELECT a FROM u WHERE EXISTS (SELECT 1 FROM s WHERE s.b = 3)', 'mid'],
  ['oracle', 'divZero', 'SELECT SUM(a) / SUM(b) AS o FROM t WHERE b > 0', '', 'SELECT SUM(a) / SUM(b) AS o FROM t WHERE b <> 0', 'mid'],
  ['postgres', 'intDivision', "SELECT 1/count(*) FROM pg_proc WHERE proname = 'x'", 'info', 'SELECT 5/count(*) AS a, b FROM k GROUP BY b', 'mid'],
  ['postgres', 'topNoOrder', 'SELECT (SELECT j FROM generate_series(10, 1, -1) j WHERE j % 3 = 0 LIMIT 1) AS x', 'info', 'SELECT ad, tutar FROM satis s JOIN urun u ON u.id = s.urun_id LIMIT 10', 'mid'],
  ['postgres', 'dmlNoWhere', "UPDATE ash.config SET aralik = '1 second'", 'info', "UPDATE musteri SET durum = 'pasif'", 'high'],
  // 0.15.0
  ['mysql', 'fanOut', 'SELECT v.mid, COUNT(v.id) AS n FROM ziyaret v LEFT JOIN ziyaret_islem t ON t.ziyaret_id = v.id WHERE t.id IS NULL GROUP BY v.mid', '', 'SELECT v.mid, COUNT(v.id) AS n FROM ziyaret v LEFT JOIN ziyaret_islem t ON t.ziyaret_id = v.id GROUP BY v.mid', 'mid'],
  ['mysql', 'fanOut', 'SELECT a.artist_id, COUNT(a.artist_id) AS n FROM track t JOIN album b ON b.album_id = t.album_id JOIN artist a ON a.artist_id = b.artist_id GROUP BY a.artist_id', '', 'SELECT a.ulke, COUNT(a.artist_id) AS n FROM track t JOIN album b ON b.album_id = t.album_id JOIN artist a ON a.artist_id = b.artist_id GROUP BY a.ulke', 'mid'],
  ['bigquery', 'cartesianComma', "SELECT i.x = u.x AS e FROM v i, v u WHERE i.ulke = 'IND' AND u.ulke = 'ULK'", 'info', "SELECT i.x = u.x AS e FROM v i, w u WHERE i.ulke = 'IND'", 'high'],
  ['postgres', 'eqNull', 'SELECT p.a FROM p WHERE p.barkod = {{barkod}}', '', 'SELECT p.a FROM p WHERE p.barkod = NULL', 'high'],
  ['postgres', 'unusedCte', 'WITH a AS (SELECT id, x FROM t), b AS (UPDATE p SET x = a.x FROM a WHERE p.id = a.id RETURNING p.id) UPDATE q SET y = 1 FROM b WHERE q.id = b.id;', '', 'WITH a AS (SELECT id FROM t) SELECT k.id FROM k', 'info'],
  ['snowflake', 'groupByMissing', 'CREATE OR REPLACE PROCEDURE p(gun DATE)\nRETURNS STRING\nLANGUAGE SQL\nAS\n$$\nBEGIN\n INSERT INTO d SELECT gun, COUNT(*) AS v FROM q;\n RETURN 1;\nEND;\n$$;', '', 'CREATE OR REPLACE PROCEDURE p(x DATE)\nRETURNS STRING\nLANGUAGE SQL\nAS\n$$\nBEGIN\n INSERT INTO d SELECT gun, COUNT(*) AS v FROM q;\n RETURN 1;\nEND;\n$$;', 'high'],
  ['tsql', 'nonSargable', 'SELECT a FROM dbo.t WHERE ABS(v) = 6', 'info', "SELECT a FROM dbo.t WHERE UPPER(ad) = 'X'", 'mid'],
];
for (const [d, kural, a, sa, b, sb] of CIFT) test(`yersiz uyarı · ${kural} (${d}) · ${a.slice(0, 60)}`, () => {
  assert.equal(sev(a, kural, d), sa, a);
  assert.equal(sev(b, kural, d), sb, b);
});
test('lehçe tahmini: Snowflake işareti PostgreSQL izlerine üstün gelir, e-posta T-SQL izi değildir', () => {
  const d = q => run(q, { dialect: 'auto' }).dialect;
  assert.equal(d("SELECT x::int, y::date FROM SNOWFLAKE.ACCOUNT_USAGE.QUERY_HISTORY"), 'snowflake'); assert.equal(d('SELECT x::int, y::date FROM t'), 'postgres');
  assert.equal(d("INSERT INTO k (e) VALUES ('a@b.c'), ('d@e.f');\nSELECT IFNULL(a, 0), NOW() FROM k"), 'mysql');
});
test('yersiz uyarı · MySQL WHILE … DO bloğu BEGIN istemez', () => {
  const q = 'CREATE PROCEDURE p()\nBEGIN\n  WHILE @i >= 1 DO\n    SET @v = 1;\n    SET @m = 0;\n  END WHILE;\nEND';
  assert.equal(sev(q, 'ifNoBegin', 'tsql'), '');
  assert.equal(run(q.replace(/SET @v = 1/, 'SET @v := 1'), { dialect: 'auto' }).dialect, 'mysql');
  assert.equal(sev('IF @a = 1\n  SET @v = 1;\n  SET @m = 0;\nSELECT @v;', 'ifNoBegin', 'tsql'), 'mid');
});
