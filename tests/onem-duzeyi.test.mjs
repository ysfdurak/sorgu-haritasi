// 30 Aralık 2026 ölçümü: 0.10.2'nin 240 önemli uyarısı kaynak kodda tek tek okundu. %14'ü yanlış alarm, %81'i doğru ama zararsız, %5'i gerçek hataydı.
// Bu dosyada (1) o yanlış alarmların küçültülmüş hâlleri, (2) "önemli" düzeyinin yeni ölçütü var: hata olduğu sorgudan anlaşılıyorsa önemli,
// anlaşılmıyorsa orta. Susan her kalıbın yanında susmaması gereken en yakın komşusu da sorulur.
import './_ortak.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';

const SORU = [
  ['tsql', 'groupByMissing', "SELECT i.ad, COUNT(*) AS n FROM #a i JOIN #b p ON i.id=p.id GROUP BY ad ORDER BY i.ad", null],
  ['tsql', 'groupByMissing', "SELECT s + '.' + o AS o, AVG(f) AS f FROM w GROUP BY s + '.' + o ORDER BY AVG(f) DESC, s + '.' + o", null],
  ['bigquery', 'groupByMissing', "SELECT * EXCEPT (h), IF(h IS NOT NULL, moz.glam.percentile(0.1, h, t), e) AS p FROM base", null],
  ['postgres', 'groupByMissing', "SELECT sb.a, filter(array_agg(distinct x1), x->x is not null) as n FROM s sb GROUP BY 1", null],
  ['bigquery', 'groupByMissing', "CREATE OR REPLACE FUNCTION glam.p(pct FLOAT64, h ARRAY<STRUCT<key STRING, value FLOAT64>>) AS ((WITH c AS (SELECT IF(pct >= 0, TRUE, ERROR('x')) ok, SUM(value) AS t FROM UNNEST(h)) SELECT t FROM c))", null],
  ['snowflake', 'groupByMissing', "SELECT r.m, COUNT(*) AS runs, COUNT_IF(r.x) AS ov, ROUND(ov / runs, 4) AS oran FROM r GROUP BY r.m", null],
  ['snowflake', 'groupByMissing', "SELECT i.cat, SUM(f.t) AS t FROM f JOIN i ON f.i = i.i\n{WHERE_CLAUSE}\nGROUP BY i.cat", null],
  ['tsql', 'groupByMissing', "SELECT City, geography::EnvelopeAggregate(Yer) AS y FROM Adres GROUP BY City", null],
  ['snowflake', 'groupByMissing', "SELECT b.u, ST_CENTROID(ST_COLLECT(a.geog)) AS g FROM b JOIN a ON a.u=b.u GROUP BY b.u", null],
  ['mysql', 'groupByMissing', "SELECT p.gid, ps.pid, SUM(ps.s) AS s FROM oyuncu p JOIN skor ps ON p.oyuncu_id = ps.pid GROUP BY ps.pid", 'mid'],
  ['snowflake', 'groupByMissing', "SELECT ad AS user, COUNT(a.r) AS n FROM k u JOIN a ON a.r=u.r GROUP BY user", null],
  ['bigquery', 'cartesianComma', "SELECT c, r, COUNT(DISTINCT p) AS n FROM base, UNNEST([1,10]) AS r JOIN yesil USING (c, p) WHERE rk <= r GROUP BY c, r", null],
  ['tsql', 'cartesianComma', "SELECT D6.i*10 + D5.i AS s FROM Digits AS D5, Digits AS D6", 'mid'],
  ['snowflake', 'cartesianComma', "SELECT o.n + 10*t.n AS n FROM (VALUES (0),(1)) o(n), (VALUES (0),(1)) t(n)", 'mid'],
  ['tsql', 'cartesianComma', "SELECT S.n, C.n FROM Supplier S, City C WHERE S.SupplierID = 2 AND C.CityID = 30", 'info'], // 31 Aralık 2026: iki kayıt da kimliğiyle seçilmiş, sonuç tek satır; 110 gerçek dosyada 8 kez boşuna çıktı
  ['bigquery', 'fanOut', "WITH w AS (SELECT DATE(ts) AS d, ci.client_id AS client_id, wd AS ad, TRUE AS acik, ANY_VALUE(v) AS v FROM t, UNNEST(l) AS wd GROUP BY d, client_id, ad, acik) SELECT x.d, x.client_id, SUM(x.n) AS n FROM visits AS x FULL JOIN w USING (d, client_id, ad) GROUP BY d, client_id", null],
  ['bigquery', 'fanOut', "WITH nb AS (SELECT n.nid, ARRAY_AGG(STRUCT(p) ORDER BY s LIMIT 1)[OFFSET(0)].*, FROM w GROUP BY n.nid) SELECT runs.a, AVG(runs.x) AS x FROM runs LEFT JOIN nb USING (nid) GROUP BY a", null],
  ['databricks', 'fanOut', "WITH r AS (SELECT email, v, count(*) AS n FROM z GROUP BY email, v) SELECT a.p, sum(a.sure) AS s FROM q a LEFT JOIN r ON r.email = coalesce(a.e1, a.e2) AND r.v = a.v GROUP BY a.p", null],
  ['bigquery', 'fanOut', "WITH s AS (SELECT DISTINCT date, url FROM g), f AS (SELECT url, d1, d2, SUM(x) AS n FROM h GROUP BY 1, 2, 3) SELECT s.date, s.url, SUM(n) AS n FROM s LEFT JOIN f ON s.url = f.url AND s.date BETWEEN f.d1 AND f.d2 GROUP BY 1, 2", null],
  ['postgres', 'cartesianJoin', "SELECT DATE_TRUNC('day', minute) AS t, r.x FROM fiyat p LEFT JOIN oran r ON DATE_TRUNC('day', minute) >= r.t AND DATE_TRUNC('day', minute) < r.t2", null],
  ['tsql', 'dmlNoWhere', "UPDATE q SET a = 1 FROM (SELECT TOP 1 a FROM dbo.q WHERE id = 5 ORDER BY a) q", null],
  ['tsql', 'cartesianJoin', "SELECT s.id, m.ad FROM satis s LEFT JOIN musteri m ON 1 = 1", 'mid'],
  ['tsql', 'cartesianJoin', "SELECT r.x FROM r LEFT JOIN q ON q.Pass = 0", 'mid'],
  ['tsql', 'cartesianJoin', "SELECT r.x FROM r JOIN q ON q.durum = 'A'", 'high'],
  ['postgres', 'cartesianJoin', "SELECT p.id FROM olusan p LEFT JOIN biten x ON x.id = p.id LEFT JOIN bekleyen q ON x.id = p.id", 'high'],
  ['tsql', 'leftToInner', "SELECT s.id FROM satis s LEFT JOIN musteri m ON m.id = s.mid WHERE m.bolge = 'EGE'", 'mid'],
  ['tsql', 'leftToInner', "SELECT s.id FROM satis s LEFT JOIN musteri m ON m.id = s.mid WHERE m.id IS NOT NULL", 'info'],
  ['tsql', 'leftToInner', "SELECT n.w, n.ms - COALESCE(b.ms, 0) AS fark FROM ws n LEFT JOIN ws b ON n.w = b.w WHERE n.ms > b.ms + 5", 'high'],
  ['tsql', 'leftToInner', "SELECT m.ad, COUNT(s.id) AS n FROM musteri m LEFT JOIN satis s ON s.mid = m.id WHERE s.tarih >= '2026-01-01' GROUP BY m.ad", 'high'],
  ['postgres', 'leftToInner', "WITH f AS (SELECT p.id, p.c AS pc, d.c AS dc FROM p FULL JOIN d ON d.id = p.id) SELECT * FROM f WHERE abs(pc - dc) >= .01", 'high'],
  ['tsql', 'notInNull', "SELECT s.id FROM satis s WHERE s.mid NOT IN (SELECT m.id FROM musteri m)", 'info'],
  ['tsql', 'notInNull', "SELECT s.id FROM satis s WHERE s.mid NOT IN (SELECT o.mid FROM m LEFT JOIN o ON o.mid = m.id)", 'high'],
  ['postgres', 'eqNull', "SELECT NULL = NULL", 'info'],
  ['bigquery', 'groupByMissing', "select e.q, {{ g.m('a') }} {% if x %} {{ g.stage(var('x')) }} {% endif %} from t", null],
  // İkinci okumada (0.10.3 adayı) çıkanlar
  ['mysql', 'groupByMissing', 'SELECT p.ilce, SUM(p.n) AS e, k.n AS kadin FROM (SELECT ilce, SUM(n) AS n FROM nufus GROUP BY ilce) k JOIN nufus p ON p.ilce = k.ilce GROUP BY p.ilce', 'mid'],
  ['mysql', 'groupByMissing', "SELECT tur, SUM(m) AS t FROM stok WHERE tur = 'A'", null],
  ['bigquery', 'groupByMissing', 'SELECT url, tech.ad AS ad FROM site, UNNEST(tekler) AS tech GROUP BY url, tech', null],
  ['tsql', 'groupByMissing', 'SELECT PRODUCT(Fiyat) AS c FROM Satir GROUP BY UrunId', null],
  ['oracle', 'groupByMissing', "SELECT d, RANK(DATE '1981-10-01') WITHIN GROUP (ORDER BY g) AS r FROM emp GROUP BY d", null],
  ['tsql', 'groupByMissing', 'SELECT DISTINCT t.a*8 AS kb, t.b FROM x t JOIN y ON y.i = t.i ORDER BY a*8 DESC', null],
  ['snowflake', 'groupByMissing', 'SELECT f.g, {OLCU} AS deger, SUM(f.n) AS n FROM f GROUP BY f.g', null],
  ['oracle', 'cartesianComma', 'SELECT e.ad FROM empdept, ed b WHERE empdept.empno = b.metadata."KEY"."EMPNO"', null],
  ['tsql', 'cartesianJoin', 'SELECT a.s FROM p a CROSS APPLY f(a.h) x JOIN p b CROSS APPLY f(b.h) y ON a.k = b.s', null],
  ['tsql', 'cartesianJoin', 'SELECT p, zaman FROM log JOIN sicrama s ON ABS(DATEDIFF(second, Time, s.d)) < 3000', null],
  ['postgres', 'leftToInner', 'WITH u AS (SELECT abs(a - b) AS f FROM (SELECT count(*) AS a FROM x) p FULL JOIN (SELECT count(*) AS b FROM y) q ON 1=1) SELECT * FROM u WHERE f > 0', null],
  // Ayrı kümede (hiç kullanılmamış 40 depo) çıkanlar
  ['tsql', 'cartesianJoin', 'SELECT TOP(0) A.* INTO #E FROM #A A RIGHT JOIN #A X ON 1=0', null],
  ['tsql', 'cartesianComma', 'SELECT a.x, b.y FROM a, (SELECT TOP 1 y FROM q ORDER BY y) b WHERE a.z > 1', null],
  ['oracle', 'cartesianComma', 'SELECT v.version, s.x FROM s, v$instance v WHERE s.x > 0', null],
  ['tsql', 'cartesianComma', 'SELECT a.x, d.n FROM a, (SELECT n FROM r WHERE analiz_id = 1) d WHERE a.z > 1', 'info'],
  ['oracle', 'groupByMissing', "SELECT to_char(a.st,'Mon') m, c.p, sum(a.t) AS t FROM c, h a WHERE c.h = a.p1 GROUP BY to_char(st,'Mon'), c.p", null],
  ['oracle', 'groupByMissing', 'SELECT DISTINCT a, b FROM t ORDER BY 1, 2\n/\n--\nCL BRE\n', null],
  ['postgres', 'groupByMissing', 'SELECT k, ST_Union(geom) AS g FROM n GROUP BY k', null],
  // Üçüncü küme
  ['oracle', 'groupByMissing', 'SELECT DISTINCT ad FROM t ORDER BY LOWER(ad)', null], // ORA-01791 belgesi: seçilen ifadelerden kurulan ifade geçerli
  ['oracle', 'groupByMissing', 'SELECT COUNT(*) FROM t ORDER BY ad', null],
  ['oracle', 'groupByMissing', 'SELECT XMLELEMENT("ROWSET", XMLAGG(XMLELEMENT("ROW", XMLELEMENT(OLAY_NO, e.id)))) x FROM v e', null],
  ['oracle', 'groupByMissing', `SELECT XMLQUERY('string-join(.,",")' PASSING XMLAGG(XMLELEMENT(COL, cc.c)) RETURNING CONTENT) xx FROM cc`, null],
  ['postgres', 'eqNull', 'UPDATE t SET b[2] = NULL WHERE a = 1', null],
  ['redshift', 'cartesianComma', "SELECT 1, g.a FROM dil c, yetkili g WHERE EXISTS (SELECT 1 WHERE aclcontains(c.yetki, g.a))", null],
  ['postgres', 'cartesianJoin', "SELECT u.a FROM k u JOIN k l ON l.v = 'A' WHERE u.v = 'A' AND ((u.n = 1 AND l.c = u.c) OR (u.n = 2 AND l.c = u.d))", null],
  ['postgres', 'cartesianJoin', "SELECT a.x, v.g FROM stok a JOIN sozluk v ON v.sozluk_id = 'L'", 'info'],
  ['postgres', 'cartesianComma', "SELECT a.x, v.g FROM stok a, sozluk v WHERE v.sozluk_id = 'L' AND a.z > 3", 'mid'],
  ['oracle', 'cartesianJoin', 'SELECT e.a, d.b FROM calisan e JOIN TO ONE (birim d, yer l) WHERE e.maas > 15000', null],
  ['postgres', 'cartesianJoin', 'CREATE TABLE d1 (LIKE d0 INCLUDING ALL);\nUPDATE d1 SET a = 1 WHERE k IN (SELECT k FROM d1 JOIN f ON kod = k WHERE b IN (1))', null],
  // Susmaması gerekenler
  ['oracle', 'groupByMissing', 'SELECT DISTINCT ad FROM t ORDER BY LOWER(soyad)', 'high'],
  ['postgres', 'leftToInner', 'SELECT o.k FROM o LEFT JOIN n ON o.k = n.k WHERE (o.ad = n.ad AND o.dil <> n.dil) OR ((o.ad <> n.ad OR n.ad IS NULL) AND o.dil = n.dil)', 'high'],
  ['postgres', 'leftToInner', 'SELECT o.k FROM o LEFT JOIN n ON o.k = n.k WHERE n.silindi IS NULL AND n.durum = 1', 'mid'],
  ['postgres', 'groupByMissing', 'SELECT DISTINCT ad FROM t ORDER BY LOWER(ad)', 'high'],
  ['postgres', 'groupByMissing', 'SELECT COUNT(*) FROM t ORDER BY ad', 'high'],
  ['postgres', 'eqNull', 'UPDATE t SET b = 1 WHERE a = NULL', 'high'],
  ['redshift', 'cartesianComma', 'SELECT 1, g.a FROM dil c, yetkili g WHERE EXISTS (SELECT 1 FROM h WHERE h.x = c.yetki)', 'high'],
  ['postgres', 'cartesianJoin', 'SELECT a.x, v.g FROM stok a JOIN sozluk v ON v.sirket_id = 1', 'high'],
  ['tsql', 'cartesianComma', 'SELECT s.x, m.g FROM siparis s, musteri m WHERE s.sirket_id = 1', 'high'],
  ['postgres', 'cartesianComma', 'SELECT a.x, b.y FROM a, (SELECT y FROM q LIMIT 10) b WHERE a.z > 1', 'high'],
  ['oracle', 'groupByMissing', "SELECT to_char(a.st,'Mon') m, sum(a.t) AS t FROM c, h a WHERE c.h = a.p1 GROUP BY to_char(st,'YYYY')", 'high'],
  ['mysql', 'groupByMissing', 'SELECT ad, tur, SUM(m) AS t FROM stok WHERE tur > 5 GROUP BY ad', 'high'],
  ['bigquery', 'groupByMissing', 'SELECT url, tech.ad AS ad, x.k FROM site, UNNEST(tekler) AS tech, UNNEST(l) AS x GROUP BY url, tech', 'high'],
  ['tsql', 'groupByMissing', 'SELECT DISTINCT t.a FROM x t ORDER BY t.b', 'high'],
  ['tsql', 'groupByMissing', "SELECT a + ' -' + b AS k, COUNT(*) AS n FROM t GROUP BY a + '-' + b", 'high'],
  ['tsql', 'groupByMissing', 'SELECT i.ad, p.kod, COUNT(*) AS n FROM #a i JOIN #b p ON i.id=p.id GROUP BY ad', 'high'],
  ['snowflake', 'groupByMissing', 'SELECT r.m, r.z, COUNT(*) AS n, n / 2 AS y FROM r GROUP BY r.m', 'high'],
  ['bigquery', 'groupByMissing', 'SELECT a, b, SUM(c) AS t FROM x GROUP BY a', 'high'],
  ['postgres', 'cartesianComma', 'SELECT a.x, b.y FROM a, UNNEST(a.d) AS r(v), b WHERE a.z > 1', 'high'],
  ['tsql', 'dmlNoWhere', 'UPDATE s SET a = 1 FROM dbo.satis s', 'high'],
  ['tsql', 'fanOut', 'SELECT s.durum, SUM(s.tutar) AS t FROM satis s JOIN kalem k ON k.satis_id = s.id GROUP BY s.durum', 'high', 'CREATE TABLE satis (id int NOT NULL PRIMARY KEY, durum int, tutar int); CREATE TABLE kalem (id int NOT NULL PRIMARY KEY, satis_id int);'],
];
for (const [d, kural, q, onem, schema = ''] of SORU) test(`${kural} ${onem || 'yok'} (${d}): ${q.replace(/\s+/g, ' ').slice(0, 80)}`, () => {
  assert.deepEqual([...new Set(run(q, { dialect: d, schema }).findings.filter(f => f.rule === kural).map(f => f.sev))], onem ? [onem] : []);
});
test('caseUnreachable: ikinci dal aynı sonucu veriyorsa yalnız not', () => {
  const s = (q) => run(q, { dialect: 'postgres' }).findings.filter(f => f.rule === 'caseUnreachable').map(f => f.sev);
  assert.deepEqual(s("SELECT CASE s WHEN 'a' THEN 'x' WHEN 'a' THEN 'x' END AS k FROM t"), ['info']);
  assert.deepEqual(s("SELECT CASE s WHEN 'a' THEN 'x' WHEN 'a' THEN 'y' END AS k FROM t"), ['high']);
});

test('CREATE TABLE … (LIKE …): tablo ifadesi kalır, sütunları bilinmiyor sayılır', () => {
  const r = run('CREATE TABLE d1 (LIKE d0 INCLUDING ALL);\nSELECT 1 FROM d1', { dialect: 'postgres' });
  assert.deepEqual(r.statements.map(s => s.kind), ['create_table', 'select']);
});
