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
  ['sqlite', 'SELECT t.a, u.b FROM t NOT INDEXED JOIN u INDEXED BY ix ON t.a = u.b', ['t', 'u']],
  // 27 Aralık 2026: lehçe bazında yeniden ölçüm (sqlfluff sınama dosyaları, sqlglot ile karşılaştırma). Aşağıdakilerde tablo
  // haritadan düşüyordu; BigQuery örneğinde sütun (kayit_zamani) tablo sanılıyordu.
  ['postgres', 'SELECT bitis ISNULL AS acik, bitis NOTNULL AS kapali FROM is_emri', ['is_emri']],
  ['sqlite', 'SELECT ad FROM personel WHERE cikis ISNULL', ['personel']],
  ['snowflake', 'SELECT ham:satir::array[0]::string AS ilk FROM olay', ['olay']],
  ['snowflake', 'SELECT deger FROM stok, LATERAL FLATTEN(input => stok.raflar, "outer" => TRUE)', ['stok']],
  ['databricks', 'SELECT adet?::INT AS adet FROM siparis', ['siparis']],
  ['bigquery', 'SELECT EXTRACT(WEEK(MONDAY) FROM kayit_zamani) AS hafta, EXTRACT(DAYOFWEEK FROM kayit_zamani) AS gun FROM p.d.siparis', ['p.d.siparis']],
  ['databricks', "SELECT TRANSFORM (posta_kodu, ad) USING 'cat' AS (a, b) FROM kisi WHERE posta_kodu > 34000", ['kisi']],
  ['databricks', "SELECT TRANSFORM (posta_kodu, ad) ROW FORMAT DELIMITED FIELDS TERMINATED BY ',' USING 'cat' AS a, b FROM kisi", ['kisi']],
  ['databricks', 'WITH ara AS (SELECT * FROM kaynak WHERE tur = 0 DISTRIBUTE BY tur SORT BY tur) SELECT * FROM ara', ['kaynak']],
  ['databricks', 'SELECT ad FROM kisi CLUSTER BY ad', ['kisi']],
  ['snowflake', 'SELECT kayit:nokta:from:enlem::NUMBER(10, 6) AS enlem FROM rota', ['rota']],
  ['snowflake', 'SELECT * FROM ceyrek_satis PIVOT(SUM(tutar) FOR ceyrek IN (SELECT DISTINCT ceyrek FROM kampanya_turu WHERE tv = TRUE)) ORDER BY 1', ['ceyrek_satis', 'kampanya_turu']],
  ['oracle', 'SELECT * FROM (SELECT adet, il_kodu FROM musteri) m PIVOT (COUNT(il_kodu) FOR il_kodu IN (SELECT DISTINCT il_kodu FROM il))', ['il', 'musteri']]
];
for (const [d, q, b] of TABLO) test(`tablo düşmez · ${d}: ${q.slice(0, 60)}`, () => assert.deepEqual(tablolar(d, q), b));

test('yeni yazımlar eski anlamı bozmaz: T-SQL ISNULL(…) işlev, Spark TRANSFORM(dizi, x -> …) işlev, bildirim çıkmaz', () => {
  for (const [d, q] of [['tsql', 'SELECT ISNULL(a, 0) AS x FROM t'], ['databricks', 'SELECT TRANSFORM(dizi, x -> x + 1) AS y FROM t'], ['postgres', 'SELECT a FROM t WHERE a NOTNULL ORDER BY 1'], ['bigquery', 'SELECT EXTRACT(YEAR FROM d) AS y FROM t']]) {
    const r = run(q, { dialect: d });
    assert.deepEqual(tablolar(d, q), ['t'], q); assert.equal((r.issues || []).length, 0, q);
  }
  assert.deepEqual(koken('postgres', 'SELECT bitis ISNULL AS acik FROM is_emri'), { acik: ['is_emri.bitis'] });
  // yol içindeki ':' düzeltmesi bağlama değişkenini bozmaz: FROM'dan sonraki :ad hâlâ parametredir
  assert.deepEqual(tablolar('snowflake', 'SELECT a:b AS x FROM t WHERE c = :deger'), ['t']);
  assert.equal((run('SELECT a:b AS x FROM t WHERE c = :deger', { dialect: 'snowflake' }).issues || []).length, 0);
  assert.deepEqual(koken('databricks', 'SELECT adet?::INT AS adet FROM siparis'), { adet: ['siparis.adet'] });
  assert.deepEqual(koken('bigquery', 'SELECT EXTRACT(WEEK(MONDAY) FROM kayit_zamani) AS hafta FROM p.d.siparis'), { hafta: ['p.d.siparis.kayit_zamani'] });
});

// 27 Aralık 2026: TPC-DS ve TPC-H'nin 121 sorgusundan 112'si tabloları virgülle yazıp WHERE'de bağlıyor. Haritada bağlantının
// üstünde koşul yoktu (585 bağlayan eşitlikten yalnız JOIN … ON ile yazılan 35'i görünüyordu).
test('virgüllü birleşim: WHERE\'deki bağlayan eşitlik bağlantının üstünde, süzgeç ve dış sorgu koşulu değil', () => {
  const kenar = (q, d) => { const r = run(q, { dialect: d }); return Object.fromEntries(r.edges.map(e => [r.nodes.get(e.from).name, [e.labels.join('+'), e.conds.join(' | ')]])); };
  assert.deepEqual(kenar('SELECT s.tutar FROM satis s, tarih t, urun u WHERE s.tarih_id = t.id AND u.id = s.urun_id AND t.yil = 2026'),
    { satis: ['FROM', ''], tarih: ['FROM+WHERE', 's.tarih_id = t.id'], urun: ['FROM+WHERE', 'u.id = s.urun_id'] });
  // aynı FROM grubunun içindeki eşitlik (zaten JOIN … ON ile bağlı) ikinci kez yazılmaz
  assert.deepEqual(kenar('SELECT * FROM a JOIN b ON a.id = b.id, c WHERE c.k = b.k AND a.z = b.z'),
    { a: ['FROM', ''], b: ['INNER JOIN', 'a.id = b.id'], c: ['FROM+WHERE', 'c.k = b.k'] });
  // alt sorgudaki dış sorgu bağlantısı (u.id = t.id) kenara yazılmaz; alt sorgunun kendi iki tablosu bağlanır
  const alt = kenar('SELECT * FROM t WHERE EXISTS (SELECT 1 FROM u, v WHERE u.id = t.id AND u.k = v.k)');
  assert.deepEqual([alt.u, alt.v], [['FROM', ''], ['FROM+WHERE', 'u.k = v.k']]);
  // tek tablo ve JOIN'li sorguda hiçbir şey değişmez
  assert.deepEqual(kenar('SELECT * FROM a JOIN b ON a.id = b.id WHERE a.x = b.x'), { a: ['FROM', ''], b: ['INNER JOIN', 'a.id = b.id'] });
});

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
