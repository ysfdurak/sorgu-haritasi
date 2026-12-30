// 30 Aralık 2026, geniş sınama: GitHub'daki 50 açık kaynak projeden, Kaggle'ın resmi SQL derslerinden ve ayrıştırıcı örneklerinden
// 38.841 SQL örneği (8 lehçe, başlangıçtan ileri düzeye) tarandı. Aşağıdakiler orada bulunan hataların küçültülmüş hâlidir;
// adlar değiştirildi. Tarama yeniden koşulur: tools/genis-tarama/BENI-OKU.md
import './_ortak.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';

// [lehçe, sorgu, okunması gereken tablolar]
const OKUNUR = [
['bigquery',"SELECT a FROM t WHERE m NOT LIKE r\"%search\\_counts%\" AND x = 1",'t'],
['bigquery',"SELECT a FROM t WHERE REGEXP_CONTAINS(a || '-' || b, r\"^[0-9]+\\.{1}$\")",'t'],
['bigquery',"CREATE TEMP FUNCTION f(j STRING) RETURNS STRING LANGUAGE js AS '''\n try { var a = \"it's\"; } catch (e) { return ''; } // don't\n''';\nSELECT f(p) FROM t WHERE date = '2020-08-01'",'t'],
['bigquery',"CREATE TEMP FUNCTION f(j STRING) RETURNS STRING LANGUAGE js AS r\"\"\"\n return j.replace(/\"/g, '\\'');\n\"\"\";\nSELECT f(p) FROM t WHERE date = '2020-08-01'",'t'],
['bigquery',"SELECT ARRAY_AGG(STRUCT<key STRING, value FLOAT64>(k, 1.0 * v)) AS r FROM t",'t'],
['bigquery',"SELECT [STRUCT<key STRING, v ARRAY<INT64>>(k, [1])] AS r FROM t",'t'],
['bigquery',"SELECT STRUCT <region STRING,amount FLOAT64>(a, b) AS r FROM t",'t'],
['postgres',"SELECT * FROM t WHERE ay = :'target_month'::date AND x = :\"kol\"",'t'],
['postgres',"CREATE POLICY p ON t FOR INSERT WITH CHECK (user_id = auth.uid()); SELECT a FROM u",'u'],
['postgres',"CREATE POLICY p ON t USING (a = 1) WITH CHECK (true);",''],
['postgres',"SELECT count(*) FROM l FULL JOIN (d1 LEFT JOIN d2 USING (id)) q USING (id)",'d1,d2,l'],
['postgres',"SELECT is('a',\n 'uzun '\n 'metin') FROM t",'t'],
['tsql',"SELECT geometry::UnionAggregate(shape).ToString() AS s FROM t",'t'],
['tsql',"SELECT geography::Point(lat, lon, 4326).Lat AS s FROM t",'t'],
['tsql',"INSERT INTO f VALUES (GETDATE(), $123.45); SELECT n FROM (VALUES ($),($)) x(n)",''],
['tsql',"SELECT AI_GENERATE_EMBEDDINGS(c.chunk USE MODEL MyModel) AS e FROM t c",'t'],
['tsql',"SELECT JSON_OBJECT('name':a, 'type':NULL ABSENT ON NULL) AS j, JSON_QUERY(d, '$.c' WITH ARRAY WRAPPER) AS k FROM t",'t'],
['tsql',"ALTER PARTITION FUNCTION pf () MERGE RANGE (100); SELECT a FROM t",'t'],
['oracle',"ALTER TABLE s MERGE PARTITIONS p1, p2 INTO PARTITION p3; SELECT a FROM t",'t'],
['tsql',"SELECT * FROM OPENROWSET(BULK 'https://x/y.parquet', FORMAT = 'PARQUET') AS r JOIN t ON t.id = r.id",'t'],
['oracle',"SELECT c.id, CLUSTER_DETAILS(m, c.id, 5 USING t.*) d FROM t, c WHERE PREDICTION(dt COST MODEL USING *) = 1",'c,t'],
['oracle',"SELECT id, FEATURE_SET(INTO 6 USING *) OVER () f, PREDICTION(FOR TO_CHAR(x) USING yas, cins) OVER () p FROM t",'t'],
['oracle',"SELECT APPROX_RANK(PARTITION BY d ORDER BY APPROX_SUM(s) DESC) rk FROM t GROUP BY d",'t'],
['oracle',"SELECT JSON_OBJECT('id' VALUE id, KEY 'ad' VALUE ad) FROM t",'t'],
['oracle',"SELECT JSON_QUERY(c, '$[*].n' WITH ARRAY WRAPPER) FROM t",'t'],
['snowflake',"SELECT SNOWFLAKE.CORE.NULL_PERCENT(SELECT temp FROM r) AS p FROM d",'d,r'],
['databricks',"SELECT CAST(a AS VARCHAR(2) COLLATE UTF8_LCASE), TIMESTAMP_NTZ '2026-01-01', UUID '0011' FROM t",'t'],
['mysql',"SELECT CONCAT('a', 'b' 'c', x) FROM t",'t'],
['postgres',"{{ config(\n schema='x'\n , post_hook='{{ hide_spells() }}'\n) }}\nSELECT a, b FROM {{ ref('t') }} WHERE c = 'z'",'t'],
['bigquery',"SELECT {{ safe_cast('amount', type_numeric()) }} AS a, {{ try_cast('fp.x', 'decimal(38, 2)') }} < 10 AS b FROM {{ ref('t') }} fp",'t'],
['bigquery',"SELECT CASE WHEN l THEN {{ make_end('CAST(\"2099-01-01\" AS TIMESTAMP)') }} ELSE b END AS k FROM t",'t'],
['databricks',"SELECT {{ cast_ts(date_parse(\"created\", \"'%Y-%m-%d %H:%i'\")) }} AS a, {{ array_sort(json_x('p', \"'$'\")) }} AS b FROM t",'t'],
['postgres',"SELECT sum(x) OVER ({{ partition_string }}) AS a FROM t",'t'],
['snowflake',"WITH a AS (SELECT 1 AS x FROM t)\n\n{{ smart_union([ref('p'), ref('q')]) }}",'t'],
['databricks',"WITH a AS (SELECT * FROM t)\n{{ dedup(cte_name='a', partition='id') }}\n, b AS (SELECT x FROM most_recent) SELECT x FROM b",'t'],
['databricks',"WITH a AS (SELECT * FROM t)\n{{ dedup('a') }}\nSELECT x FROM most_recent",'t'],
['postgres',"SELECT a FROM {{ ref('t') }}\n{% if is_incremental() %}\nWHERE a > 1\n{% endif %}\n{% if not is_incremental() %}\nWHERE a > 2\n{% endif %}",'t'],
['bigquery',"WITH u AS (\n{% for d in ds %}{% if not loop.first %} UNION ALL {% endif %} SELECT a FROM `{{ d }}.t` {% endfor %})\nSELECT a FROM u",'t'],
['postgres',"SELECT a FROM {{ source('gmx-io', 'v') }} JOIN {{ source('oneinch_' + ag, 'w') }} USING (a)",'v,w'],
['postgres',"CREATE POLICY p ON t\nfor all\nusing (a = 1)\nwith check (b = auth.uid());\nSELECT a FROM u",'u'],
['tsql',"ALTER PARTITION FUNCTION pf ()\nMERGE RANGE (100);\nSELECT a FROM t",'t'],
['tsql',"DECLARE @p geometry; SELECT @p.HasM FROM t",'t'],
];
const son = n => n.toLowerCase().split('.').pop();
for (const [d, q, beklenen] of OKUNUR) test(`okunur (${d}): ${q.replace(/\s+/g, ' ').slice(0, 80)}`, () => {
  const r = run(q, { dialect: d }), tablo = [...r.nodes.values()].filter(n => n.kind === 'table').map(n => son(n.name));
  assert.deepEqual(r.issues.filter(x => ['expected', 'unexpected', 'unsupported'].includes(x.code)).map(x => `${x.code}:${x.line}:${x.text}`), []);
  for (const t of beklenen.split(',').filter(Boolean)) assert.ok(tablo.includes(t), `${t} tablosu yok: ${tablo}`);
});

// [lehçe, kural, sorgu, beklenen önem; null: bulgu olmamalı]
const BULGU = [
  // Tablolar bağlı ya da öteki taraf tek satır: Kartezyen değil
  ['mysql', 'cartesianComma', 'UPDATE l t1 JOIN l t2 ON t1.c = t2.c SET t1.i = t2.i WHERE t1.i IS NULL', null],
  ['bigquery', 'cartesianComma', 'SELECT p.a FROM t p, UNNEST(p.x) AS k LEFT JOIN r ON p.d = r.d', null],
  ['bigquery', 'cartesianJoin', 'merge t dest using s source on false when not matched then insert (a) values (a)', null],
  ['bigquery', 'cartesianJoin', 'SELECT i.t FROM `p.d.ana` x JOIN `p.d.bilgi` AS cpu ON cpu.ad = ortam.sistem.cpu.ad', null],
  ['tsql', 'cartesianComma', 'WITH E1(N) AS (SELECT 1 UNION ALL SELECT 1), E2(N) AS (SELECT 1 FROM E1 a, E1 b) SELECT N FROM E2', 'info'],
  ['tsql', 'cartesianJoin', 'SELECT f.a, s.b FROM Fatura f JOIN Satir s ON f.FaturaID = f.FaturaID', 'high'],
  ['mysql', 'cartesianComma', 'SELECT a.x, b.y FROM a, b', 'high'],
  // Unutulmuş birleştirme: durum, yıl, tür süzgeci tabloyu tek satıra indirmez
  ['tsql', 'cartesianComma', "SELECT s.id, m.ad FROM siparis s, musteri m WHERE s.durum = 'A'", 'high'],
  ['postgres', 'cartesianComma', 'SELECT s.id, m.ad FROM siparis s, musteri m WHERE s.yil = 2025 AND m.aktif = 1', 'high'],
  ['tsql', 'cartesianJoin', 'SELECT s.id, m.ad FROM siparis s JOIN musteri m ON m.aktif = 1', 'high'],
  ['tsql', 'cartesianComma', "SELECT s.id, p.v FROM siparis s, ayar p WHERE p.ad = 'KDV'", 'info'],
  ['databricks', 'unusedCte', "WITH a AS (SELECT * FROM t)\n{{ tekille('a') }}\nSELECT x FROM son", null],
  ['bigquery', 'cartesianJoin', "WITH m AS (SELECT c, COUNT(*) AS n FROM s GROUP BY c) SELECT d.a, x.n FROM d LEFT JOIN m x ON x.c = 'mobil'", 'info'],
  ['mysql', 'cartesianJoin', 'SELECT a.ad FROM a JOIN (SELECT b.k FROM b GROUP BY b.k) w WHERE a.id = w.k', null],
  ['postgres', 'cartesianJoin', 'SELECT c.ad FROM tampon b JOIN sinif c ON c.oid = (SELECT f(b.alan, b.dosya))', null],
  ['postgres', 'cartesianJoin', 'SELECT r.oid FROM generate_series(1, 5) s(i) LEFT JOIN rol r ON r.ad = $2[i]', null],
  ['postgres', 'cartesianJoin', 'SELECT p.id FROM olusan p LEFT JOIN biten x ON x.id = p.id LEFT JOIN bekleyen q ON x.id = p.id', 'high'],
  ['tsql', 'cartesianComma', 'SELECT k.Ad, s.Ad FROM Kisi k, oturur o, Sehir s WHERE MATCH(k-(o)->s)', null],
  // Gruplanan ifade, takma adı içindeki sütunla aynı adı taşıyor
  ['databricks', 'groupByMissing', 'SELECT lower(e) AS e, sum(x) AS t FROM o GROUP BY lower(e)', null],
  ['tsql', 'groupByMissing', "SELECT s + '.' + o AS o, AVG(f) AS f FROM w GROUP BY s + '.' + o", null],
  ['mysql', 'groupByMissing', "SELECT IF(h IS NULL, 'b', h) AS h, SUM(c) AS t FROM e GROUP BY IF(h IS NULL, 'b', h)", null],
  ['bigquery', 'groupByMissing', 'SELECT _TABLE_SUFFIX AS c, COUNT(0) AS f, t FROM `a.b.c_*` JOIN (SELECT _TABLE_SUFFIX AS c, COUNT(0) AS t FROM `a.b.c_*` GROUP BY c) USING (c) GROUP BY c, t', null],
  ['postgres', 'groupByMissing', 'CREATE TABLE k (key text primary key, ad text);\nSELECT a.key, a.ad, count(*) FROM k a GROUP BY a.key', null],
  ['mysql', 'groupByMissing', 'SELECT urun_id, urun_ad FROM Satis JOIN Urun USING (urun_id) GROUP BY 1 HAVING COUNT(1) = 2', 'mid'],
  ['mysql', 'groupByMissing', 'SELECT s.durum, s.bolge, SUM(s.t) AS t FROM satis s GROUP BY s.durum', 'high'],
  ['tsql', 'cartesianJoin', 'SELECT s.id, m.ad FROM satis s LEFT JOIN musteri m ON m.id = 5', 'high'],
  ['tsql', 'groupByMissing', 'SELECT a, b, SUM(c) AS t FROM x GROUP BY a', 'high'],
  ['oracle', 'groupByMissing', "SELECT a||' -> '||b AS k, count(*) AS n FROM t GROUP BY a||'->'||b", 'high'],
  // USING sütunu soldaki tablodan gelir, eşi olmayan satırda da doludur
  ['postgres', 'leftToInner', 'WITH c AS (SELECT d, count(*) AS n FROM z GROUP BY d) SELECT x, n FROM a LEFT JOIN c USING (d) WHERE d = 1', null],
  ['postgres', 'leftToInner', 'WITH c AS (SELECT d, count(*) AS n FROM z GROUP BY d) SELECT x, n FROM a LEFT JOIN c USING (d) WHERE n > 1', 'high'],
  ['databricks', 'leftToInner', "SELECT a.x, k.ad FROM {{ ref('a') }} a LEFT JOIN {{ ref('k') }} k ON a.id = k.id WHERE {{ yalniz_arama('k.ad', 'a.tur') }}", null],
  // Sütun adları CTE başlığında verilen ara adım tek satır verir
  ['tsql', 'fanOut', 'WITH c1 (db, t) AS (SELECT ad, COUNT(*) FROM w GROUP BY ad), c2 (db, u) AS (SELECT ad, COUNT(*) FROM z GROUP BY ad) SELECT c1.db, SUM(c1.t) AS t, SUM(c2.u) AS u FROM c1 JOIN c2 ON c1.db = c2.db GROUP BY c1.db', null],
  ['tsql', 'fanOut', 'WITH c1 AS (SELECT a, COUNT(*) AS t FROM w GROUP BY a), c2 AS (SELECT a, b, COUNT(*) AS u FROM z GROUP BY a, b) SELECT c1.a, SUM(c1.t) AS t FROM c1 JOIN c2 ON c1.a = c2.a GROUP BY c1.a', 'high'],
  // WHERE yazılı ama ifade yarım okunduysa "WHERE yok" denmez; WHERE hiç yazılmamışsa denir
  ['databricks', 'dmlNoWhere', 'UPDATE hedef SET id = diger? WHERE id = 1', null],
  ['databricks', 'dmlNoWhere', 'DELETE FROM hedef', 'high'],
  ['databricks', 'dmlNoWhere', 'DELETE FROM hedef bilinmeyen? parca', 'high'],
];
for (const [d, kural, q, onem] of BULGU) test(`${kural} ${onem || 'yok'} (${d}): ${q.replace(/\s+/g, ' ').slice(0, 70)}`, () => {
  assert.deepEqual([...new Set(run(q, { dialect: d }).findings.filter(f => f.rule === kural).map(f => f.sev))], onem ? [onem] : []);
});
