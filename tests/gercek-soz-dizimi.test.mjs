// 22 Aralık 2026: başkalarının SQL'iyle sınama. sqlfluff ve sqlglot projelerinin 2.600 sorgusu (sekiz diyalekt) okundu, bulunan
// tablolar, sütunlar ve köken bağımsız bir ayrıştırıcıyla (sqlglot) karşılaştırıldı. Aşağıdakiler önce ya kaynak tabloyu
// SESSİZCE düşürüyor ya da yanlış sütuna bağlıyordu. Örnekler o kalıpların kısa yeniden yazımıdır.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, outputsOf } from '../web/js/core.js';
const tablolar = (d, q) => { const r = run(q, { dialect: d }); return [...new Set(r.statements.flatMap(s => s.nodes || []).map(i => r.nodes.get(i)).filter(n => n.kind === 'table').map(n => n.name))].sort(); };
const koken = (d, q) => Object.fromEntries(outputsOf(run(q, { dialect: d }), 0).map(o => [o.name, [...new Set((o.sources || []).map(s => s.table + '.' + s.column))].sort()]));

const TABLO = [
  ['bigquery', 'SELECT * FROM sirket-veri.satis.siparis JOIN sirket-veri.satis.musteri USING (id)', ['sirket-veri.satis.musteri', 'sirket-veri.satis.siparis']],
  ['bigquery', 'SELECT * FROM proje23-123.veri7-b1.tablo-2c', ['proje23-123.veri7-b1.tablo-2c']],
  ['bigquery', '(SELECT c FROM bir) LEFT UNION ALL BY NAME (SELECT c, d FROM iki)', ['bir', 'iki']],
  ['bigquery', '(SELECT c FROM bir) UNION ALL BY NAME ON (c) (SELECT c, d FROM iki)', ['bir', 'iki']],
  ['bigquery', 'SELECT * FROM ML.PREDICT(MODEL p.d.model, TABLE p.d.girdi)', ['p.d.girdi']],
  ['snowflake', "CREATE OR REPLACE DYNAMIC TABLE ozet TARGET_LAG = '20 minutes' WAREHOUSE = wh REFRESH_MODE = AUTO AS SELECT id FROM ham", ['ham']],
  ['snowflake', 'SELECT t.id, q.fiyat FROM islem t ASOF JOIN kotasyon q MATCH_CONDITION (t.zaman >= q.zaman) ON t.kod = q.kod', ['islem', 'kotasyon']],
  ['snowflake', 'SELECT a.id FROM kucuk a LEFT OUTER DIRECTED JOIN buyuk b ON a.id = b.id', ['buyuk', 'kucuk']],
  ['snowflake', "SELECT * FROM stok AT (OFFSET => -60) AS a JOIN stok_dun AT (OFFSET => -60) b ON a.id = b.id", ['stok', 'stok_dun']],
  ['snowflake', "SELECT * ILIKE 'net_%' RENAME (a AS b) FROM t", ['t']],
  ['snowflake', "SELECT 'it\\'s' AS x, y FROM t", ['t']],
  ['postgres', 'CREATE TABLE ara ON COMMIT PRESERVE ROWS AS SELECT x FROM kaynak', ['kaynak']],
  ['postgres', 'SELECT * FROM ONLY olcum', ['olcum']],
  ['postgres', 'SELECT id, (jsonb_each_text(veri)).*, (adres).il FROM kayit', ['kayit']],
  ['postgres', 'SELECT 1 FROM t1 LEFT JOIN ((SELECT id FROM t2) AS a LEFT JOIN (SELECT id FROM t3) AS b ON a.id = b.id) ON t1.id = a.id LEFT JOIN t4 ON t4.id = t1.id', ['t1', 't2', 't3', 't4']],
  ['mysql', 'SELECT b.x FROM bir FORCE INDEX (ix) INNER JOIN iki b ON b.id = bir.id', ['bir', 'iki']],
  ['mysql', "SELECT id, MATCH (baslik, metin) AGAINST ('depo' IN BOOLEAN MODE) AS puan FROM yazi", ['yazi']],
  ['databricks', "INSERT OVERWRITE TABLE hedef PARTITION (gun = '2026-12-01') SELECT ad FROM kaynak", ['kaynak']],
  ['databricks', 'INSERT INTO hedef BY NAME SELECT ad FROM kaynak', ['kaynak']],
  ['databricks', 'INSERT INTO hedef REPLACE WHERE gun > 5 SELECT * FROM kaynak', ['kaynak']],
  ['databricks', "INSERT OVERWRITE LOCAL DIRECTORY '/tmp/x' STORED AS ORC SELECT * FROM kaynak", ['kaynak']],
  ['databricks', 'CREATE TABLE kopya STORED AS ORC AS SELECT * FROM kaynak', ['kaynak']],
  ['databricks', 'SELECT a.id FROM a NATURAL SEMI JOIN b', ['a', 'b']],
  ['databricks', 'SELECT * FROM ${katalog}.gumus.odeme', ['${katalog}.gumus.odeme']],
  ['databricks', 'INSERT INTO ${katalog}.altin.ozet SELECT gun FROM ${katalog}.gumus.odeme', ['${katalog}.gumus.odeme']],
  ['oracle', 'CREATE PRIVATE TEMPORARY TABLE ora$ptt_x AS SELECT * FROM emp', ['emp']],
  ['oracle', 'SELECT f.ad BULK COLLECT INTO liste FROM firma f', ['firma']],
  ['oracle', 'SELECT CAST(z AS TIMESTAMP(6) WITH LOCAL TIME ZONE) FROM olay', ['olay']],
  ['tsql', 'SELECT $PARTITION.pf_siparis(tarih) AS bolum, COUNT(*) FROM dbo.siparis GROUP BY $PARTITION.pf_siparis(tarih)', ['dbo.siparis']],
  ['sqlite', 'SELECT t.a, u.b FROM t NOT INDEXED JOIN u INDEXED BY ix ON t.a = u.b', ['t', 'u']]
];
for (const [d, q, b] of TABLO) test(`tablo düşmez · ${d}: ${q.slice(0, 60)}`, () => assert.deepEqual(tablolar(d, q), b));

test('yapı (struct) alanı takma adla: köken sütunun kendisi, takma ad sütun sanılmaz', () => {
  assert.deepEqual(koken('bigquery', 'SELECT t.adres.il.kod AS x, adres.il AS y FROM p.d.musteri t'), { x: ['p.d.musteri.adres'], y: ['p.d.musteri.adres'] });
  assert.deepEqual(koken('databricks', 'SELECT t.adres.il AS x FROM s.musteri t JOIN s.siparis u ON u.id = t.id'), { x: ['s.musteri.adres'] });
});
test('DATE_PART birimi, lambda parametresi ve KEEP sırası: uydurma sütun yok, eksik köken yok', () => {
  assert.deepEqual(koken('snowflake', 'SELECT DATE_PART(YEAR, t.tarih) AS yil FROM t'), { yil: ['t.tarih'] });
  assert.deepEqual(koken('snowflake', 'SELECT REDUCE(liste, 0, (top, x) -> top + x) AS r, FILTER(liste, i -> i > esik) AS f FROM t'), { r: ['t.liste'], f: ['t.esik', 't.liste'] });
  assert.deepEqual(koken('oracle', 'SELECT MAX(maas) KEEP (DENSE_RANK FIRST ORDER BY giris) AS ilk FROM emp'), { ilk: ['emp.giris', 'emp.maas'] });
});
test('Snowflake * RENAME ve ILIKE, şema bilinince çıktı adlarına yansır', () => {
  const sema = 'CREATE TABLE t (net_a INT, net_b INT, brut INT);';
  const ad = q => outputsOf(run(q, { dialect: 'snowflake', schema: sema }), 0).map(o => o.name);
  assert.deepEqual(ad("SELECT * ILIKE 'net_%' FROM t"), ['net_a', 'net_b']);
  assert.deepEqual(ad('SELECT * EXCLUDE brut RENAME (net_a AS a) FROM t'), ['a', 'net_b']);
});
test('tireli ad yalnız tablo yerinde: ifadede çıkarma olarak kalır; iki ifade birbirine karışmaz', () => {
  assert.deepEqual(koken('bigquery', 'SELECT a-b AS fark FROM t'), { fark: ['t.a', 't.b'] });
  const r = run('CREATE TABLE a (x INT) ON [PRIMARY]\nSELECT * FROM b', { dialect: 'tsql' });
  assert.deepEqual(r.statements.map(s => s.kind), ['create_table', 'select']);
});
