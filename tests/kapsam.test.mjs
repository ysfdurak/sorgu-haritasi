// Ayrıştırıcı kapsamı (denetim GH-020): desteklenmeyen yapı sessiz kalmaz; eksik analiz başarı gibi görünmez.
// Her satır: diyalekt, sorgu, beklenen "issues" kodu. Matris docs/DESTEK_MATRISI.md ile aynı tutulur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';
import { CORPUS } from './corpus.mjs';

const BILDIRILMELI = [
  ['tsql', "DECLARE @s nvarchar(max) = 'SELECT * FROM ' + @tablo; EXEC(@s);", 'dynamicBuilt'], // hangi tablo olduğu bilinmez
  ['tsql', 'EXEC(@s);', 'dynamicSql'], // metnin kendisi görünmüyor
  ['oracle', 'SELECT * FROM t PIVOT (SUM(b) FOR a IN (ANY)) p', 'pivot'], // dinamik pivot: sütunlar çalışınca belli olur
  ['tsql', 'IF 1 = 1 BEGIN SELECT a FROM t END', 'procedural'],
  ['postgres', "CREATE FUNCTION f() RETURNS int AS $$ return 1 $$ LANGUAGE plpython3u;", 'dollarBody'], // SQL dışı dil
  ['tsql', 'SELECT x.a FROM t', 'unresolved'], // önceden BigQuery yapı alanı sanılıp sessiz kalıyordu
  ['tsql', 'SELECT x.* FROM t', 'unknownAlias'],
  ['tsql', 'SELECT a FROM t WHERE (', null], // bozuk: en az bir issue
];

test('GH-020 desteklenmeyen her yapı issues listesine düşer', () => {
  for (const [d, sql, kod] of BILDIRILMELI) {
    const r = run(sql, { dialect: d });
    assert.ok(r.issues.length > 0, `bildirilmedi: ${sql}`);
    if (kod) assert.ok(r.issues.some((i) => i.code === kod), `${kod} bekleniyordu: ${JSON.stringify(r.issues)}`);
    for (const i of r.issues) assert.ok(Number.isInteger(i.line) && i.line >= 1, 'her bildirim satır numarası taşır');
  }
});

test('GH-020 desteklenen 43 gerçekçi sorguda gereksiz uyarı yok (yanlış alarm, eksik analizden ayrı)', () => {
  const gurultu = CORPUS.filter((c) => !c.issuesOk).map((c) => ({ c, r: run(c.sql, { dialect: c.d }) }))
    .filter(({ r }) => r.issues.some((i) => ['unexpected', 'expected', 'unsupported', 'tooDeep'].includes(i.code)));
  assert.deepEqual(gurultu.map(({ c }) => c.sql.slice(0, 60)), [], 'okunabilir sorguda ayrıştırma hatası çıktı');
});

// 2 Aralık 2026: MERGE önceden "okunmadı" diye atlanıyor, hedef ve kaynak haritada görünmüyordu.
test('MERGE: hedef, kaynak, ON koşulu ve UPDATE/INSERT sütunları haritada', () => {
  const sql = `MERGE INTO dbo.DimMusteri AS hedef
USING (SELECT m.MusteriId, m.Ad, m.Sehir FROM stg.Musteri m WHERE m.Aktif = 1) AS kaynak
ON hedef.MusteriId = kaynak.MusteriId
WHEN MATCHED AND hedef.Sehir <> kaynak.Sehir THEN UPDATE SET hedef.Sehir = kaynak.Sehir
WHEN NOT MATCHED BY TARGET THEN INSERT (MusteriId, Ad, Sehir) VALUES (kaynak.MusteriId, kaynak.Ad, kaynak.Sehir)
WHEN NOT MATCHED BY SOURCE THEN DELETE
OUTPUT $action, inserted.MusteriId;`;
  for (const d of ['tsql', 'oracle', 'postgres', 'bigquery']) {
    const r = run(d === 'tsql' ? sql : sql.replace(/\nOUTPUT[^;]*/, ''), { dialect: d });
    const s = r.stats[0];
    assert.equal(s.kind, 'merge', d);
    assert.equal(s.tables, 2, `${d}: hedef + stg.Musteri`);
    assert.deepEqual(s.actions, ['UPDATE', 'INSERT', 'DELETE'], d);
    assert.equal(r.issues.filter((i) => ['unexpected', 'expected'].includes(i.code)).length, 0, `${d}: ${JSON.stringify(r.issues)}`);
  }
  // Oracle: WHEN MATCHED THEN UPDATE … WHERE … DELETE WHERE …
  const o = run(`MERGE INTO bonus b USING (SELECT employee_id, salary FROM employees WHERE department_id = 80) s ON (b.employee_id = s.employee_id)
WHEN MATCHED THEN UPDATE SET b.bonus = b.bonus + s.salary * .01 DELETE WHERE (s.salary > 8000)
WHEN NOT MATCHED THEN INSERT (b.employee_id, b.bonus) VALUES (s.employee_id, s.salary * .01) WHERE (s.salary <= 8000)`, { dialect: 'oracle' });
  assert.equal(o.stats[0].kind, 'merge');
  assert.equal(o.issues.length, 0, JSON.stringify(o.issues));
});

test('Zor T-SQL yapıları sessiz kalmaz ve çökmez: OUTER APPLY, pencere, GROUPING SETS, STRING_AGG WITHIN GROUP, OPENJSON WITH, OFFSET/FETCH', () => {
  const Q = [
    `SELECT c.Id, x.Son FROM Sales.Customer c OUTER APPLY (SELECT TOP (1) o.OrderDate AS Son FROM Sales.Ord o WHERE o.CustomerID = c.Id ORDER BY o.OrderDate DESC) x`,
    `SELECT Bolge, SUM(Adet) OVER (PARTITION BY Bolge ORDER BY Tarih ROWS BETWEEN 6 PRECEDING AND CURRENT ROW) AS H7, PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY Adet) OVER (PARTITION BY Bolge) AS P90 FROM dbo.F`,
    `SELECT b.Ad, SUM(s.Tutar) AS T FROM dbo.Satis s JOIN dbo.Bolge b ON b.Id = s.BolgeId GROUP BY GROUPING SETS ((b.Ad), ())`,
    `SELECT o.No, STRING_AGG(u.Ad, ', ') WITHIN GROUP (ORDER BY u.Ad) AS U FROM dbo.Sip o JOIN dbo.Urun u ON u.Id = o.UrunId GROUP BY o.No`,
    `SELECT t.Id, j.Ad FROM dbo.Talep t CROSS APPLY OPENJSON(t.Govde) WITH (Ad nvarchar(50) '$.ad') j`,
    `SELECT a.Ad FROM dbo.M a ORDER BY a.Ad OFFSET 0 ROWS FETCH NEXT 50 ROWS ONLY`,
  ];
  for (const sql of Q) {
    const r = run(sql, { dialect: 'tsql' });
    assert.ok(r.stats[0].mappable, sql.slice(0, 50));
    assert.equal(r.issues.filter((i) => ['unexpected', 'expected', 'unsupported'].includes(i.code)).length, 0, `${sql.slice(0, 50)}: ${JSON.stringify(r.issues)}`);
  }
});

// 2 Aralık 2026 (TPC-DS q64 ile bulundu): şema yokken tablo adı yazılmamış sütun her tabloya eklenip haritayı
// şişiriyordu. Ad öneki tek tabloyu gösteriyorsa o tabloya "tahmini" bağlanır; göstermiyorsa eski davranış (tüm adaylar).
test('Ad öneki kuralı: ss_ → store_sales, d_ → date_dim, c_ → customer; uymayan sütun belirsiz kalır', () => {
  const r = run(`SELECT i_product_name, d_year, c_customer_sk, sum(ss_list_price) AS s, tutar
FROM store_sales, date_dim, customer, item WHERE ss_sold_date_sk = d_date_sk AND ss_customer_sk = c_customer_sk AND ss_item_sk = i_item_sk
GROUP BY i_product_name, d_year, c_customer_sk, tutar`, { dialect: 'tsql' });
  const sutunlar = (t) => [...r.nodes.values()].find((n) => n.kind === 'table' && n.name === t).order.map((k) => r.cols.get(k).name);
  assert.ok(sutunlar('store_sales').includes('ss_list_price'));
  assert.ok(!sutunlar('store_sales').includes('i_product_name'), 'başka tablonun sütunu store_sales altında görünmemeli');
  assert.ok(sutunlar('date_dim').includes('d_year') && sutunlar('item').includes('i_product_name'));
  assert.ok(['store_sales', 'date_dim', 'customer', 'item'].every((t) => sutunlar(t).includes('tutar')), 'öneksiz sütun tüm adaylarda kalır');
  const not = r.findings.find((f) => f.rule === 'ambiguousCol');
  assert.ok(not && not.params.guessed >= 4, 'tahmin edildiği not olarak söylenir');
});

// 2 Aralık 2026 (0.3.0): MERGE ile kaynakta olmayan satırları silmek
test('MERGE NOT MATCHED BY SOURCE DELETE: süzülmüş kaynakta yüksek risk, koşullu silmede bulgu yok', () => {
  const kural = (sql) => run(sql, { dialect: 'tsql' }).findings.filter((f) => f.rule === 'mergeDeleteBySource');
  const suzulmus = kural(`MERGE dbo.Musteri AS h USING (SELECT Id, Ad FROM stg.Musteri WHERE Aktif = 1) AS k ON h.Id = k.Id
WHEN MATCHED THEN UPDATE SET h.Ad = k.Ad WHEN NOT MATCHED BY SOURCE THEN DELETE;`);
  assert.equal(suzulmus.length, 1); assert.equal(suzulmus[0].sev, 'high'); assert.equal(suzulmus[0].params.filtered, true);
  const duz = kural(`MERGE dbo.Musteri AS h USING stg.Musteri AS k ON h.Id = k.Id WHEN NOT MATCHED BY SOURCE THEN DELETE;`);
  assert.equal(duz.length, 1); assert.equal(duz[0].sev, 'mid');
  assert.equal(kural(`MERGE dbo.Musteri AS h USING stg.Musteri AS k ON h.Id = k.Id WHEN NOT MATCHED BY SOURCE AND h.Kaynak = 'CRM' THEN DELETE;`).length, 0);
  assert.equal(kural(`MERGE dbo.Musteri AS h USING stg.Musteri AS k ON h.Id = k.Id WHEN MATCHED THEN DELETE;`).length, 0);
});

// 0.3.0: önceden okunmayan ya da sessiz kalan yapılar
const tablolar = (r) => [...new Set([...r.nodes.values()].filter((n) => n.kind === 'table' || n.kind === 'target').map((n) => n.name.toLowerCase()))].sort();
const kodlar = (r) => r.issues.map((i) => i.code);
test('0.3.0: sabit dinamik SQL, $$ gövde, imleç, PL/SQL döngüsü, INSERT ALL okunur', () => {
  const ornek = [
    ['tsql', "EXEC sp_executesql N'SELECT s.Id, s.Tutar FROM dbo.Satis s WHERE s.Tarih >= @t', N'@t date', @t = '2026-01-01';", ['dbo.satis']],
    ['tsql', "DECLARE @q nvarchar(200) = N'UPDATE dbo.Stok SET Adet = 0 WHERE Adet < 0'; EXEC(@q);", ['dbo.stok']],
    ['oracle', "BEGIN EXECUTE IMMEDIATE 'DELETE FROM gecici_siparis WHERE durum = ''X'''; END;", ['gecici_siparis']],
    ['postgres', 'CREATE FUNCTION toplam() RETURNS bigint AS $$ SELECT sum(tutar) FROM satis $$ LANGUAGE sql;', ['satis']],
    ['postgres', `CREATE OR REPLACE FUNCTION arsivle() RETURNS void AS $f$
BEGIN
  INSERT INTO siparis_arsiv SELECT * FROM siparis WHERE tarih < now() - interval '1 year';
  DELETE FROM siparis WHERE tarih < now() - interval '1 year';
END; $f$ LANGUAGE plpgsql;`, ['siparis', 'siparis_arsiv']],
    ['tsql', `DECLARE c CURSOR LOCAL FAST_FORWARD FOR SELECT Id, Ad FROM dbo.Depo WHERE Aktif = 1;
OPEN c; FETCH NEXT FROM c INTO @id, @ad; WHILE @@FETCH_STATUS = 0 BEGIN FETCH NEXT FROM c INTO @id, @ad; END; CLOSE c; DEALLOCATE c;`, ['dbo.depo']],
    ['oracle', `DECLARE v_say NUMBER; BEGIN
  FOR r IN (SELECT id, tutar FROM fatura WHERE durum = 'A') LOOP
    UPDATE hesap SET bakiye = bakiye + r.tutar WHERE hesap_id = r.id;
  END LOOP;
EXCEPTION WHEN OTHERS THEN NULL; END;`, ['fatura', 'hesap']],
    ['oracle', `INSERT ALL INTO satis_kuzey (id, tutar) VALUES (id, tutar) INTO satis_guney (id, tutar) VALUES (id, tutar)
SELECT id, tutar FROM satis`, ['satis']],
  ];
  for (const [d, sql, beklenen] of ornek) {
    const r = run(sql, { dialect: d });
    for (const t of beklenen) assert.ok(tablolar(r).includes(t), `${t} okunmadı: ${sql.slice(0, 60)} → ${tablolar(r)}`);
    assert.ok(!kodlar(r).some((k) => ['unexpected', 'expected', 'unsupported', 'dynamicSql', 'dollarBody'].includes(k)), `${sql.slice(0, 60)}: ${kodlar(r)}`);
  }
  // FOR döngüsü kayıt değişkeni (r.tutar) çözülmedi diye bildirilmez
  const pl = run(ornek[6][1], { dialect: 'oracle' });
  assert.ok(!kodlar(pl).includes('unresolved'), JSON.stringify(pl.issues));
  // INSERT ALL iki hedef üretir
  const ia = run(ornek[7][1], { dialect: 'oracle' });
  assert.deepEqual(ia.statements.filter((s) => s.kind === 'insert').map((s) => s.target.toLowerCase()).sort(), ['satis_guney', 'satis_kuzey']);
});

test('0.3.0: OUTPUT INTO, INSERT…EXEC, NEXT VALUE FOR, CTE içinde DML, MySQL UPDATE JOIN, ARRAY(SELECT)', () => {
  const out = run(`UPDATE dbo.Stok SET Adet = Adet - 1 OUTPUT deleted.Id, inserted.Adet INTO dbo.StokLog (Id, Adet) WHERE Id = 5;`, { dialect: 'tsql' });
  assert.ok([...out.nodes.values()].some((n) => n.name === 'dbo.StokLog'), 'OUTPUT INTO hedefi haritada');
  const ex = run(`INSERT INTO #sonuc (Id, Ad) EXEC dbo.usp_Liste @Depo = 3; SELECT s.Id, s.Ad FROM #sonuc s;`, { dialect: 'tsql' });
  assert.ok(!kodlar(ex).includes('unresolved'), JSON.stringify(ex.issues));
  assert.ok([...ex.nodes.values()].some((n) => n.name === 'dbo.usp_Liste'));
  const sq = run(`INSERT INTO dbo.Siparis (Id, MusteriId) SELECT NEXT VALUE FOR dbo.SiparisNo, m.Id FROM dbo.Musteri m;`, { dialect: 'tsql' });
  assert.ok(tablolar(sq).includes('dbo.musteri') && !kodlar(sq).length, JSON.stringify(sq.issues));
  const cte = run(`WITH silinen AS (DELETE FROM siparis WHERE durum = 'iptal' RETURNING *) INSERT INTO siparis_arsiv SELECT * FROM silinen;`, { dialect: 'postgres' });
  assert.deepEqual(cte.statements.map((s) => s.kind), ['delete', 'insert']);
  assert.ok(!kodlar(cte).length, JSON.stringify(cte.issues));
  const my = run(`UPDATE siparis s JOIN musteri m ON m.id = s.musteri_id SET s.bolge = m.bolge WHERE s.bolge IS NULL;`, { dialect: 'mysql' });
  assert.deepEqual(tablolar(my), ['musteri', 'siparis']);
  assert.equal(my.statements[0].target.toLowerCase(), 'siparis');
  const bq = run('SELECT s.id, ARRAY(SELECT AS STRUCT k.urun, k.adet FROM UNNEST(s.kalemler) k) AS kalemler FROM `p.d.siparis` s', { dialect: 'bigquery' });
  assert.ok(!kodlar(bq).some((k) => ['unexpected', 'expected'].includes(k)), JSON.stringify(bq.issues));
});
