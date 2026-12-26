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

// 27 Aralık 2026 (zor veri turu): yazan ifadelerde (INSERT, MERGE, CREATE TABLE AS) okunan ve yazılan tablolar sqlglot ile karşılaştırıldı.
// Aşağıdaki yazımlarda hedef ya da kaynak SESSİZCE düşüyordu (K5: okunamayan parça "yok" sonucu doğurmaz).
const yazilan = (d, q) => { const r = run(q, { dialect: d }); return [...new Set([...r.nodes.values()].filter(n => n.kind === 'target').map(n => n.name))].sort(); };
const sorun = (d, q) => (run(q, { dialect: d }).issues || []).map(i => i.code);
const OKU_YAZ = [
  // D-1: Snowflake çok tablolu ekleme
  ['D-1', 'snowflake', 'INSERT ALL INTO arsiv INTO ozet (kod) VALUES (k) SELECT k FROM ham', ['ham'], ['arsiv', 'ozet']],
  ['D-1', 'snowflake', 'INSERT OVERWRITE ALL INTO arsiv INTO ozet SELECT k FROM ham', ['ham'], ['arsiv', 'ozet']],
  ['D-1', 'snowflake', 'INSERT FIRST WHEN tutar > 100 THEN INTO buyuk WHEN tutar > 10 THEN INTO orta ELSE INTO kucuk SELECT tutar FROM siparis', ['siparis'], ['buyuk', 'kucuk', 'orta']],
  ['D-1', 'databricks', 'INSERT ALL INTO arsiv INTO ozet SELECT k FROM ham', ['ham'], ['arsiv', 'ozet']],
  // D-2: Spark / Databricks
  ['D-2', 'databricks', 'INSERT INTO ogrenci TABLE misafir_ogrenci', ['misafir_ogrenci'], ['ogrenci']],
  ['D-2', 'databricks', 'INSERT OVERWRITE ogrenci TABLE okul.misafir_ogrenci', ['okul.misafir_ogrenci'], ['ogrenci']],
  ['D-2', 'databricks', 'INSERT INTO ogrenci FROM basvuru SELECT ad, adres WHERE uygun = TRUE', ['basvuru'], ['ogrenci']],
  ['D-2', 'databricks', 'INSERT INTO ogrenci (ad) FROM basvuru b JOIN okul o ON o.id = b.okul_id SELECT b.ad', ['basvuru', 'okul'], ['ogrenci']],
  ['D-2', 'databricks', 'FROM basvuru INSERT INTO ogrenci SELECT ad WHERE uygun = TRUE', ['basvuru'], ['ogrenci']],
  ['D-2', 'databricks', 'FROM basvuru INSERT INTO ogrenci SELECT ad WHERE yas < 18 INSERT OVERWRITE TABLE yetiskin SELECT ad WHERE yas >= 18', ['basvuru'], ['ogrenci', 'yetiskin']],
  ['D-2', 'databricks', 'FROM basvuru SELECT ad, adres', ['basvuru'], []],
  // D-3: TABLE komutu (SELECT * FROM kısaltması)
  ['D-3', 'postgres', 'TABLE olcum', ['olcum'], []],
  ['D-3', 'postgres', 'CREATE TABLE kopya AS TABLE olcum', ['olcum'], ['kopya']],
  ['D-3', 'mysql', 'TABLE olcum ORDER BY id LIMIT 5', ['olcum'], []],
  ['D-3', 'postgres', '(TABLE bir) UNION ALL (TABLE iki)', ['bir', 'iki'], []],
  ['D-3', 'postgres', 'SELECT * FROM (TABLE ONLY s.olcum) AS a JOIN (TABLE birim) AS b USING (id)', ['birim', 's.olcum'], []],
  ['D-3', 'postgres', 'WITH x AS (TABLE olcum) TABLE x', ['olcum'], []],
  ['D-3', 'postgres', 'CREATE VIEW g AS TABLE olcum', ['olcum'], []],
  ['D-3', 'postgres', 'INSERT INTO kopya TABLE olcum', ['olcum'], ['kopya']],
  // D-5: Snowflake IDENTIFIER('…') sabit metinse tablo adıdır
  ['D-5', 'snowflake', "SELECT * FROM IDENTIFIER('vt.sema.tablo') a JOIN b ON a.id = b.id", ['b', 'vt.sema.tablo'], []],
  ['D-5', 'snowflake', "INSERT INTO IDENTIFIER('hedef') SELECT k FROM ham", ['ham'], ['hedef']],
  ['D-5', 'databricks', "SELECT a FROM IDENTIFIER('ana') . sema . tablo", ['ana.sema.tablo'], []],
  // D-6: CLONE / COPY
  ['D-6', 'bigquery', 'CREATE TABLE d.yeni CLONE d.kaynak', ['d.kaynak'], ['d.yeni']],
  ['D-6', 'bigquery', 'CREATE OR REPLACE TABLE d.yeni COPY d.kaynak', ['d.kaynak'], ['d.yeni']],
  ['D-6', 'snowflake', 'CREATE TABLE yeni CLONE kaynak', ['kaynak'], ['yeni']],
  ['D-6', 'databricks', 'CREATE TABLE yeni SHALLOW CLONE kaynak', ['kaynak'], ['yeni']],
];
for (const [kim, d, q, oku, yaz] of OKU_YAZ) test(`${kim} ${d}: ${q.slice(0, 60)}`, () => {
  assert.deepEqual(tablolar(d, q), oku, 'okunan'); assert.deepEqual(yazilan(d, q), yaz, 'yazılan'); assert.deepEqual(sorun(d, q), [], 'bildirim');
});

test('eski anlam bozulmadı: all, first, table, clone, copy, identifier adlı tablo ve sütunlar', () => {
  assert.deepEqual(yazilan('snowflake', 'INSERT INTO "ALL" SELECT k FROM ham'), ['ALL']);
  assert.deepEqual(yazilan('tsql', 'INSERT first (a) SELECT a FROM ham'), ['first']);
  assert.deepEqual(yazilan('tsql', 'INSERT first SELECT a FROM ham'), ['first']);
  assert.deepEqual(yazilan('postgres', 'INSERT INTO first VALUES (1)'), ['first']);
  assert.deepEqual(koken('snowflake', 'SELECT t.first, t."all" AS hepsi FROM t'), { first: ['t.first'], hepsi: ['t.all'] });
  assert.deepEqual(koken('oracle', 'SELECT MAX(maas) KEEP (DENSE_RANK FIRST ORDER BY giris) AS ilk FROM emp'), { ilk: ['emp.giris', 'emp.maas'] });
  assert.deepEqual(tablolar('postgres', 'SELECT a FROM bir UNION ALL SELECT a FROM iki'), ['bir', 'iki']);
  // "table" sözcüğünün öteki kullanımları
  assert.deepEqual(yazilan('databricks', "INSERT OVERWRITE TABLE hedef PARTITION (gun = '2026-12-01') SELECT ad FROM kaynak"), ['hedef']);
  assert.deepEqual(yazilan('databricks', 'INSERT INTO TABLE hedef SELECT ad FROM kaynak'), ['hedef']);
  assert.deepEqual(tablolar('bigquery', 'SELECT * FROM ML.PREDICT(MODEL p.d.model, TABLE p.d.girdi)'), ['p.d.girdi']);
  assert.deepEqual(tablolar('postgres', 'SELECT a FROM bir UNION TABLE iki'), ['bir', 'iki']);
  assert.deepEqual(run('CREATE TABLE a (x INT);\nDROP TABLE b;\nTRUNCATE TABLE c;\nALTER TABLE a ADD y INT', { dialect: 'tsql' }).issues, []);
  assert.deepEqual(sorun('tsql', 'DECLARE @t TABLE (id INT); INSERT INTO @t SELECT id FROM kaynak'), []);
  assert.deepEqual(sorun('postgres', 'CREATE TABLE yeni (LIKE eski INCLUDING ALL)'), []);
  assert.deepEqual(koken('postgres', 'SELECT clone, copy, identifier FROM t'), { clone: ['t.clone'], copy: ['t.copy'], identifier: ['t.identifier'] });
  assert.deepEqual(tablolar('postgres', 'SELECT * FROM identifier'), ['identifier']);
  // kaynağı olmayan eklemeler bildirim üretmez
  for (const [d, q] of [['tsql', 'INSERT INTO t DEFAULT VALUES'], ['tsql', 'INSERT INTO t (a) VALUES (1)'], ['tsql', 'INSERT INTO t EXEC dbo.yordam 1'], ['mysql', 'INSERT INTO t SET a = 1'], ['mysql', 'INSERT INTO t (a) VALUES (1) ON DUPLICATE KEY UPDATE a = 2'], ['postgres', 'INSERT INTO t (a) VALUES (1) ON CONFLICT DO NOTHING RETURNING a']])
    assert.deepEqual(sorun(d, q), [], q);
});

test('genel güvence (K5): türü tanınan ifadenin kaynağı okunamazsa sessiz kalmaz', () => {
  // kaynağı tanınmayan ekleme: hedef haritada kalır, "okunamayan parça" bildirilir
  assert.ok(sorun('databricks', 'INSERT INTO hedef UNKNOWNCLAUSE kaynak').includes('unsupported'));
  assert.deepEqual(yazilan('databricks', 'INSERT INTO hedef UNKNOWNCLAUSE kaynak'), ['hedef']);
  assert.ok(sorun('databricks', 'INSERT INTO hedef FROM kaynak UNKNOWNCLAUSE x').includes('unsupported'));
  // çok tablolu ekleme tamamlanamazsa "all" adlı tablo uydurulmaz
  const r = run('INSERT ALL INTO t1 INTO t2', { dialect: 'snowflake' });
  assert.deepEqual([...r.nodes.values()].filter(n => /^(all|first)$/i.test(n.name)), []); assert.ok(r.issues.some(i => i.code === 'unsupported'));
  // CREATE TABLE … AS <okunamayan>: kaynak bilinmiyor
  assert.ok(sorun('postgres', 'CREATE TABLE yeni AS EXECUTE hazir_sorgu(1)').includes('unsupported'));
  // değişkenden gelen tablo adı: hangi tablo olduğu bilinmiyor
  assert.ok(sorun('snowflake', 'SELECT * FROM IDENTIFIER(:tablo)').includes('dynamicTable'));
  assert.ok(sorun('snowflake', "SELECT * FROM IDENTIFIER($ad || '_x')").includes('dynamicTable'));
  // tanınmayan FROM ile başlayan ifade
  assert.ok(sorun('databricks', 'FROM basvuru UNKNOWNCLAUSE x').includes('unsupported'));
});

// Ölçümde (sqlfluff, yazan ifadeler) genel güvencenin ortaya çıkardığı, önceden hedefi yanlış yazan ya da kaynağı sessizce düşüren yazımlar
const OKU_YAZ2 = [
  ['tsql', 'INSERT TOP (10) PERCENT INTO hedef SELECT * FROM kaynak', ['kaynak'], ['hedef']],
  ['mysql', 'REPLACE LOW_PRIORITY INTO hedef SELECT * FROM kaynak', ['kaynak'], ['hedef']],
  ['mysql', 'REPLACE DELAYED hedef VALUE (1, 2), (3, 4)', [], ['hedef']],
  ['mysql', 'REPLACE INTO hedef TABLE kaynak', ['kaynak'], ['hedef']],
  ['postgres', 'INSERT INTO hedef AS h (id, ad) OVERRIDING SYSTEM VALUE SELECT id, ad FROM kaynak', ['kaynak'], ['hedef']],
  ['sqlite', 'INSERT INTO sayac AS s (id, n) VALUES (1, 2)', [], ['sayac']],
  ['snowflake', 'INSERT OVERWRITE INTO hedef (a) SELECT a FROM kaynak', ['kaynak'], ['hedef']],
  ['snowflake', 'INSERT ALL INTO t1 (c1, c2) VALUES (n1, DEFAULT) SELECT n1 FROM kaynak', ['kaynak'], ['t1']],
  ['databricks', 'INSERT WITH SCHEMA EVOLUTION INTO hedef SELECT a FROM kaynak', ['kaynak'], ['hedef']],
  ['databricks', 'INSERT INTO hedef AS h REPLACE ON h.a = k.a (SELECT * FROM kaynak k)', ['kaynak'], ['hedef']],
  ['databricks', 'REPLACE TABLE yeni USING delta AS SELECT * FROM kaynak', ['kaynak'], ['yeni']],
  ['bigquery', 'FROM p.d.urun', ['p.d.urun'], []],
];
for (const [d, q, oku, yaz] of OKU_YAZ2) test(`yazan ifade · ${d}: ${q.slice(0, 60)}`, () => {
  assert.deepEqual(tablolar(d, q), oku, 'okunan'); assert.deepEqual(yazilan(d, q), yaz, 'yazılan'); assert.deepEqual(sorun(d, q), [], 'bildirim');
});
test('güvence gürültü yapmaz, okunmayanı söyler: boru yazımı, T-SQL grafik tablosu, RESTORE … WITH REPLACE', () => {
  // BigQuery / Databricks boru yazımı: FROM'daki tablo haritada, devamının okunmadığı bildirilir
  assert.deepEqual(tablolar('bigquery', 'FROM urun |> WHERE adet > 0 |> AGGREGATE SUM(adet) AS toplam'), ['urun']);
  assert.ok(sorun('bigquery', 'FROM urun |> WHERE adet > 0').includes('unsupported'));
  assert.deepEqual(sorun('tsql', 'CREATE TABLE begeni AS EDGE;'), []);
  assert.deepEqual(sorun('tsql', "RESTORE DATABASE vt FROM DISK = 'x.bak' WITH\n REPLACE,\n RECOVERY;"), []);
});
