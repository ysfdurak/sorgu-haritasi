// Tarama 19 (17 Aralık 2026): araç emin olmadığı yerde "anlam farkı yok", "güvenli öneri" ya da 100/100 demez.
// Mümkün olan her yerde beklenti elle yazılmaz: sorgu SQLite'ta gerçekten çalıştırılır ve sonuçla karşılaştırılır.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { run, applyFixes, outputsOf } from '../web/js/core.js';
import { diffQueries } from '../web/js/diff.js';
import { findingText } from '../web/js/i18n.js';

const SEMA = `CREATE TABLE musteri (id int primary key, ad text, soyad text, telefon text);
CREATE TABLE siparis (id int primary key, musteri_id int, kargo_id int, tutar int, iade int, durum text, tarih date);
CREATE TABLE odeme (id int primary key, musteri_id int, tutar int);
CREATE TABLE kargo (id int primary key, bolge_id int, durum text);
CREATE TABLE bolge (id int primary key, ad text);
CREATE TABLE detay (id int primary key, siparis_id int, adet int);`;
const VERI = `INSERT INTO musteri VALUES (1,'Ada',NULL,'555'),(2,'Can','Er',NULL),(3,NULL,'Su',NULL);
INSERT INTO siparis VALUES (1,1,10,100,0,'A','2025-12-31'),(2,1,NULL,50,1,'a','2026-01-31'),(3,2,11,70,0,'B','2026-03-01'),(4,2,12,0,0,NULL,'2027-01-01');
INSERT INTO odeme VALUES (1,1,10),(2,1,20),(3,1,30),(4,2,5);
INSERT INTO kargo VALUES (10,1,'TESLIM'),(11,NULL,'YOLDA'),(12,2,NULL);
INSERT INTO bolge VALUES (1,'Ege'),(2,'Marmara');
INSERT INTO detay VALUES (1,1,2),(2,1,3),(3,3,1);`;
const db = new DatabaseSync(':memory:');
db.exec(SEMA + VERI);
db.function('YEAR', { deterministic: true }, x => (x == null ? null : +String(x).slice(0, 4)));
const sonuc = sql => db.prepare(sql).all().map(r => Object.values(r));
const kurallar = (sql, dialect = 'postgres', schema = '') => run(sql, { dialect, schema }).findings.map(f => f.rule);
const bul = (sql, rule, dialect = 'postgres', schema = '') => run(sql, { dialect, schema }).findings.find(f => f.rule === rule);

// --- P2, P3: "Önerileri SQL'e uygula" ---
const UYGULA = [
  'SELECT COUNT(m.telefon) AS telefonu_dolu, COUNT(*) AS musteri FROM musteri m',
  "SELECT s.id FROM siparis s WHERE s.durum = 'A' OR s.durum = 'B' AND s.tutar = 0",
  "SELECT s.id FROM siparis s WHERE s.tarih BETWEEN '2026-01-01' AND '2026-01-31'",
  "SELECT m.id, m.ad || ' ' || m.soyad AS tam FROM musteri m",
  'SELECT s.id FROM siparis s WHERE s.kargo_id = NULL',
  'SELECT s.musteri_id, SUM(s.iade) / COUNT(*) AS oran FROM siparis s GROUP BY s.musteri_id ORDER BY 1',
  'SELECT s.musteri_id, AVG(s.iade) AS ort FROM siparis s GROUP BY s.musteri_id ORDER BY s.musteri_id',
  'SELECT s.id, LAST_VALUE(s.id) OVER (PARTITION BY s.musteri_id ORDER BY s.id) AS son FROM siparis s ORDER BY s.id',
  'SELECT s.id, 10 * (s.tutar / s.iade) AS x FROM siparis s ORDER BY s.id',
  'SELECT s.id, 3 * (7 / s.kargo_id) AS x, 100 * (s.tutar / s.kargo_id) AS y FROM siparis s ORDER BY 3 DESC, 1',
  'SELECT s.tutar AS id, s.id AS tutar FROM siparis s ORDER BY 2 DESC',
  'SELECT s.id, o.id FROM siparis s JOIN odeme o ON o.musteri_id = s.musteri_id ORDER BY 2, 1',
  'SELECT s.*, s.id AS son FROM siparis s ORDER BY 4, 2',
  'SELECT s.id AS "Sipariş No", s.tutar FROM siparis s ORDER BY 1 DESC',
  'SELECT s.id FROM siparis s WHERE YEAR(s.tarih) = 2026',
  'SELECT s.tutar / s.iade AS o, COUNT(*) AS n FROM siparis s GROUP BY s.tutar / s.iade',
  "SELECT s.id, ROW_NUMBER() OVER (PARTITION BY s.musteri_id ORDER BY s.tutar) AS rn FROM siparis s ORDER BY s.id",
];
test('güvenli öneri sonucu değiştirmez: uygulamadan önce ve sonra SQLite aynı satırları verir', () => {
  let uygulanan = 0;
  for (const sql of UYGULA) for (const dialect of ['tsql', 'postgres', 'mysql', 'sqlite']) for (const schema of ['', SEMA]) {
    const r = applyFixes(sql, run(sql, { dialect, schema }).findings);
    uygulanan += r.applied;
    assert.deepEqual(sonuc(r.sql), sonuc(sql), `${dialect}: ${sql}\n→ ${r.sql}`);
  }
  assert.ok(uygulanan >= 20, 'öneriler gerçekten uygulanmalı: ' + uygulanan);
});
test('P2: sonucu değiştirebilen öneri uygulanmaz, sayısı söylenir', () => {
  for (const sql of UYGULA.slice(0, 5)) { const f = run(sql, { dialect: 'postgres' }).findings; const r = applyFixes(sql, f); assert.equal(r.applied, 0, sql); assert.equal(r.sql, sql); assert.ok(r.manual >= 1, sql); }
});
test('P3: GROUP BY\'da aynen geçen ifade için yarım öneri çıkmaz; bozuk hâli GROUP BY kuralına takılır', () => {
  const sql = "SELECT a.ad + ' ' + a.soyad AS tam, COUNT(*) n FROM a GROUP BY a.ad + ' ' + a.soyad";
  assert.ok(!bul(sql, 'nullConcat', 'tsql').params.fix);
  assert.ok(!kurallar(sql, 'tsql').includes('groupByMissing'));
  assert.equal(bul("SELECT ISNULL(a.ad, '') + ' ' + ISNULL(a.soyad, '') AS tam, COUNT(*) n FROM a GROUP BY a.ad + ' ' + a.soyad", 'groupByMissing', 'tsql').params.cols, 'a.ad, a.soyad');
  // GROUP BY'daki ifadenin kendisi, içine alındığı ifade ve farklı yazımı geçerlidir
  for (const ok of ["SELECT YEAR(a.t) * 100 + MONTH(a.t) x FROM a GROUP BY YEAR(a.t), MONTH(a.t)", 'SELECT CAST(t AS date) g, COUNT(*) n FROM a GROUP BY CAST(a.t AS DATE)', 'SELECT a.x, a.y, SUM(a.z) z FROM a GROUP BY GROUPING SETS ((a.x, a.y), (a.x))', 'SELECT a.x, a.y, SUM(a.z) z FROM a GROUP BY ROLLUP (a.x, a.y)']) assert.ok(!kurallar(ok, 'tsql').includes('groupByMissing'), ok);
});
test('P4: Oracle\'da BETWEEN önerisi DATE önekini korur', () => {
  const f = bul("SELECT a.id FROM a WHERE a.kayit_zamani BETWEEN DATE '2026-01-01' AND DATE '2026-01-31'", 'betweenDate', 'oracle');
  assert.equal(f.params.fix.to, "a.kayit_zamani >= DATE '2026-01-01' AND a.kayit_zamani < DATE '2026-02-01'");
  assert.match(f.params.check, /< DATE '2026-02-01'/);
});
test('dinamik SQL metninin içine ve Jinja şablonuna öneri yazılmaz', () => {
  const s = "EXEC('SELECT a.x / a.y AS o FROM a')"; assert.equal(applyFixes(s, run(s, { dialect: 'tsql' }).findings).sql, s);
  const j = "SELECT a.x / a.y AS o FROM {{ ref('m') }} a"; const f = run(j, { dialect: 'postgres' }).findings;
  assert.ok(f.some(x => x.rule === 'divZero')); assert.ok(f.every(x => !x.params.fix));
});

// --- P1, P24: sürüm karşılaştırma ---
const TEMEL = `WITH c AS (SELECT s.id, s.musteri_id, s.tutar FROM siparis s WHERE s.durum = 'A' OR s.tutar > 60)
SELECT m.ad, c.tutar FROM musteri m JOIN c ON c.musteri_id = m.id WHERE m.id < 9
UNION ALL SELECT o.id, o.tutar FROM odeme o ORDER BY 2 LIMIT 5`;
const MUTANT = [
  ["s.musteri_id, s.tutar FROM", 's.musteri_id, s.tutar * 0.8 AS tutar FROM'], ['LIMIT 5', 'LIMIT 4'], ['ORDER BY 2', 'ORDER BY 2 DESC'], ['UNION ALL', 'EXCEPT'], ['UNION ALL', 'UNION'],
  ['o.id, o.tutar', 'o.id, -o.tutar'], ["'A'", "'a'"], ['> 60', '>= 70'], ['m.id < 9', 'm.id < 2'], ['JOIN c', 'LEFT JOIN c'], ["s.durum = 'A' OR s.tutar > 60", "(s.durum = 'A' OR s.tutar > 60) AND s.iade = 0"],
  ['c.tutar FROM', 'c.id FROM'], ['FROM odeme o', 'FROM (SELECT * FROM odeme WHERE id > 1) o'], ['SELECT m.ad', 'SELECT m.soyad'], ['ORDER BY 2 LIMIT 5', 'ORDER BY 2 LIMIT 5 OFFSET 1'], ['c.musteri_id = m.id', 'c.musteri_id = m.id + 1'],
];
const AYNI = [['siparis s', 'siparis AS s'], ['WHERE m.id', '/* açıklama */\n  where m.id'], ['JOIN c', 'INNER JOIN c'], ['musteri m', 'MUSTERI m'], ['ORDER BY 2', 'ORDER BY 2 ASC']];
test('P1: sonucu değişen hiçbir sürüm çiftine "anlam farkı yok" denmez (SQLite ile)', () => {
  const eski = JSON.stringify(sonuc(TEMEL)); let degisen = 0;
  for (const [a, b] of MUTANT) {
    const yeni = TEMEL.replace(a, b); assert.notEqual(yeni, TEMEL, a);
    const D = diffQueries(TEMEL, yeni, { dialect: 'postgres' });
    if (JSON.stringify(sonuc(yeni)) !== eski) degisen++;
    assert.equal(D.same, false, `${a} → ${b}`); assert.ok(D.totals.rows + D.totals.values >= 1, `sınıflanmalı: ${a} → ${b}`);
  }
  assert.ok(degisen >= 12, 'mutantların çoğu sonucu gerçekten değiştirmeli: ' + degisen);
  for (const [a, b] of AYNI) { const yeni = TEMEL.replace(a, b); assert.deepEqual(sonuc(yeni), sonuc(TEMEL)); assert.equal(diffQueries(TEMEL, yeni, { dialect: 'postgres' }).same, true, `${a} → ${b}`); }
});
test('P1: raporlanan altı çift doğru sınıfta', () => {
  const d = (a, b) => diffQueries(a, b, { dialect: 'tsql' }).statements.flatMap(s => s.changes.map(c => `${c.impact}:${c.kind}`));
  const u = 'SELECT a.x FROM a UNION ALL SELECT b.x FROM b', t = 'SELECT TOP 10 a.x FROM a ORDER BY a.x';
  assert.deepEqual(d('WITH c AS (SELECT s.id, s.t FROM s) SELECT c.id, c.t FROM c', 'WITH c AS (SELECT s.id, s.t*0.8 AS t FROM s) SELECT c.id, c.t FROM c'), ['values:colExpr']);
  assert.deepEqual(d(t, t.replace('10', '5')), ['rows:limit']);
  assert.deepEqual(d(t, t + ' DESC'), ['rows:orderBy']);
  assert.ok(d(u, u.replace('UNION ALL', 'EXCEPT')).includes('rows:setOp'));
  assert.ok(d(u, u.replace('UNION ALL', 'UNION')).includes('rows:setOp'));
  assert.deepEqual(d(u, u.replace('b.x', '-b.x')), ['values:colExpr']);
  assert.deepEqual(d("SELECT a.x FROM a WHERE a.d='A'", "SELECT a.x FROM a WHERE a.d='a'").sort(), ['rows:filterAdded', 'rows:filterRemoved']);
});
test('P1: sınıflanamayan fark da söylenir; haritalanmayan bölüm atlanmaz', () => {
  const d = (a, b, dialect = 'tsql') => { const D = diffQueries(a, b, { dialect }); assert.equal(D.same, false, b); return D.statements.flatMap(s => s.changes); };
  assert.ok(d('SELECT a.x FROM a TABLESAMPLE (10 PERCENT)', 'SELECT a.x FROM a TABLESAMPLE (20 PERCENT)').some(c => c.kind === 'unsure' && c.from === '10' && c.to === '20'));
  assert.ok(d('SET ROWCOUNT 5; SELECT a.x FROM a', 'SET ROWCOUNT 50; SELECT a.x FROM a').some(c => c.kind === 'unsure'));
  assert.ok(d('SELECT a FROM t a, u b', 'SELECT a FROM t b, u a').some(c => c.kind === 'unsure'), 'takma ad çıplak da geçiyorsa yer değiştirme fark sayılır');
  assert.ok(d('SELECT a."Ad" FROM a', 'SELECT a.ad FROM a', 'postgres').length, 'PostgreSQL\'de tırnaklı ad harf duyarlıdır');
  assert.ok(d('INSERT INTO r.A (x) SELECT x FROM t; INSERT INTO r.B (y) SELECT y FROM u;', 'INSERT INTO r.B (y) SELECT y FROM u; INSERT INTO r.A (x) SELECT x FROM t;').some(c => c.kind === 'stmtOrder'));
});
test('P24: yalnız takma ad değişirse fark yoktur; başka fark varken takma ad gürültü üretmez', () => {
  const a = 'SELECT a.x FROM t a JOIN u b ON b.i = a.i WHERE a.y=1';
  assert.equal(diffQueries(a, 'SELECT z.x FROM t AS z JOIN u k ON k.i = z.i WHERE z.y=1', { dialect: 'tsql' }).same, true);
  assert.equal(diffQueries(a, 'SELECT z.x FROM t AS z JOIN u k ON k.i = z.i WHERE z.y=2', { dialect: 'tsql' }).totals.rows, 2);
});

// --- P6, P7: dış join'in eşleşmeyen satırları ---
const KOSUL = ["k.durum = 'X'", "NOT (k.durum = 'X')", "COALESCE(k.durum, 'YOK') = 'TESLIM'", "COALESCE(k.durum, 'YOK') = 'YOK'", "COALESCE(k.durum, 'YOK') <> 'TESLIM'", 'k.id IS NULL', 'k.id IS NOT NULL', 'NOT (k.id IS NULL)', 'NOT (k.id IS NOT NULL)',
  "k.durum = 'X' OR k.id IS NULL", "k.durum = 'X' OR s.tutar >= 0", "k.durum IN ('A', 'B')", "k.durum NOT IN ('A', 'B')", "COALESCE(k.durum, 'B') IN ('A', 'B')", 'k.id BETWEEN 1 AND 5', 'NOT (k.id BETWEEN 1 AND 5)', 'COALESCE(k.id, 3) BETWEEN 1 AND 5', 'COALESCE(k.id, 0) > 0', 'COALESCE(k.id, 0) >= 0',
  "CASE WHEN k.id IS NULL THEN 'yok' ELSE 'var' END = 'var'", "CASE WHEN k.id IS NULL THEN 'yok' ELSE 'var' END = 'yok'", "CASE k.durum WHEN 'X' THEN 1 ELSE 0 END = 1", "CASE k.durum WHEN 'X' THEN 1 ELSE 0 END = 0", "UPPER(k.durum) = 'X'", 'k.id + 1 > 0', 'COALESCE(k.id, s.id) > 0', "k.durum LIKE 'T%'", "NOT (k.durum LIKE 'T%')", 'k.id IS DISTINCT FROM 5', 'k.id IS NOT DISTINCT FROM 5', 'NULLIF(k.id, 0) > 0', "(k.durum = 'X' AND s.id = 1) OR (k.id > 3 AND s.id = 2)", "IIF(k.id IS NULL, 1, 0) = 1", "IIF(k.id IS NULL, 1, 0) = 0"];
test('P6: "LEFT JOIN fiilen INNER" kararı SQLite\'ın eşleşmeyen satıra verdiği cevapla aynı', () => {
  for (const c of KOSUL) {
    const sql = `SELECT s.id, k.durum FROM siparis s LEFT JOIN kargo k ON k.id = s.kargo_id WHERE ${c}`;
    const kalan = sonuc(`SELECT COUNT(*) FROM siparis s LEFT JOIN kargo k ON k.id = -1 WHERE ${c}`)[0][0];
    assert.equal(kurallar(sql, 'sqlite').includes('leftToInner'), kalan === 0, c);
  }
});
test('P6: sonraki INNER JOIN ve dıştaki sorgu da boş satırı eler', () => {
  const L = 'siparis s LEFT JOIN kargo k ON k.id = s.kargo_id';
  const eler = [`SELECT s.id, b.ad, k.durum FROM ${L} JOIN bolge b ON b.id = k.bolge_id`, `SELECT x.id FROM (SELECT s.id, k.durum FROM ${L}) x WHERE x.durum = 'TESLIM'`, `WITH x AS (SELECT s.id, k.durum AS d FROM ${L}) SELECT x.id FROM x WHERE UPPER(x.d) = 'TESLIM'`, `SELECT y.id FROM (SELECT x.id, x.d FROM (SELECT s.id, COALESCE(k.durum, 'YOK') AS d FROM ${L}) x) y WHERE y.d = 'TESLIM'`];
  const elemez = [`SELECT s.id, b.ad, k.durum FROM ${L} LEFT JOIN bolge b ON b.id = k.bolge_id`, `SELECT x.id FROM (SELECT s.id, k.durum FROM ${L}) x WHERE x.durum IS NULL`, `SELECT x.id FROM (SELECT s.id, k.durum FROM ${L}) x WHERE x.id > 0`, `SELECT s.id, k.durum, m.ad FROM ${L} JOIN musteri m ON m.id = s.musteri_id`];
  for (const q of eler) { assert.ok(kurallar(q).includes('leftToInner'), q); assert.ok(!sonuc(q).some(r => r[0] === 2), 'kargosuz 2 nolu sipariş düşer: ' + q); }
  for (const q of elemez) assert.ok(!kurallar(q).includes('leftToInner'), q);
});
test('P7: FULL JOIN\'de kalan taraf doğru söylenir; INNER JOIN önerilmez', () => {
  const q = (j, w) => `SELECT m.id, o.id FROM musteri m ${j} JOIN (SELECT * FROM odeme UNION ALL SELECT 9, 99, 1) o ON o.musteri_id = m.id WHERE ${w} ORDER BY 1, 2`;
  const n = (j, w) => sonuc(q(j, w)).length;
  for (const [w, etki] of [['m.id < 9', 'LEFT'], ['o.id > 0', 'RIGHT'], ['m.id < 9 AND o.id > 0', 'INNER']]) {
    const f = bul(`SELECT m.id, o.id FROM musteri m FULL JOIN odeme o ON o.musteri_id = m.id WHERE ${w}`, 'leftToInner');
    assert.equal(f.params.effect || 'INNER', etki, w); assert.equal(n('FULL', w), n(etki, w), w);
    if (etki !== 'INNER') for (const d of ['tr', 'en']) { const t = findingText(f, d); assert.match(t.title, new RegExp(etki + ' JOIN')); assert.match(t.fix, d === 'tr' ? /INNER JOIN yazma/ : /Do not write INNER JOIN/); assert.notEqual(n('FULL', w), n('INNER', w)); }
  }
});

// --- P5: çift sayım ---
const TEK = { 's.tutar': 'SELECT SUM(tutar) FROM siparis', 'o.tutar': 'SELECT SUM(tutar) FROM odeme', 'd.adet': 'SELECT SUM(adet) FROM detay' };
const CIFT = [
  'SELECT SUM(s.tutar) AS ciro, SUM(o.tutar) AS odeme FROM musteri m LEFT JOIN siparis s ON s.musteri_id = m.id LEFT JOIN odeme o ON o.musteri_id = m.id',
  'SELECT SUM(s.tutar) AS ciro FROM siparis s LEFT JOIN detay d ON d.siparis_id = s.id',
  'SELECT SUM(s.tutar) AS ciro FROM detay d RIGHT JOIN siparis s ON s.id = d.siparis_id',
  'WITH d AS (SELECT siparis_id, adet FROM detay) SELECT SUM(s.tutar) AS ciro, SUM(d.adet) AS adet FROM siparis s LEFT JOIN d ON d.siparis_id = s.id',
  'SELECT SUM(s.tutar) AS ciro, SUM(o.t) AS odeme FROM musteri m LEFT JOIN siparis s ON s.musteri_id = m.id LEFT JOIN (SELECT musteri_id, SUM(tutar) AS t FROM odeme GROUP BY musteri_id) o ON o.musteri_id = m.id',
  'SELECT SUM(d.adet) AS adet FROM detay d JOIN siparis s ON s.id = d.siparis_id JOIN musteri m ON m.id = s.musteri_id',
  'SELECT SUM(s.tutar) AS ciro FROM siparis s LEFT JOIN musteri m ON m.id = s.musteri_id LEFT JOIN kargo k ON k.id = s.kargo_id',
];
test('P5: çift sayım bulgusu, toplamın SQLite\'ta gerçekten şiştiği yerde ve yalnız orada çıkar', () => {
  for (const sql of CIFT) {
    const fs = run(sql, { dialect: 'postgres', schema: SEMA }).findings.filter(f => f.rule === 'fanOut'); const satir = db.prepare(sql).get();
    for (const m of sql.split(' FROM ' + (sql.includes('WITH') ? 'siparis s' : '')).slice(0, 1)[0].matchAll(/SUM\((\w\.\w+)\) AS (\w+)/g)) {
      const dogru = TEK[m[1]]; if (!dogru) continue;
      const sisti = satir[m[2]] !== sonuc(dogru)[0][0];
      assert.equal(fs.some(f => f.params.sums.includes(m[0].split(' AS')[0]) && f.params.sure), sisti, `${m[1]}: ${sql}`);
    }
  }
  const adla = run(CIFT[0].replace('SELECT', 'SELECT m.id,') + ' GROUP BY m.id', { dialect: 'postgres' });
  assert.equal(adla.findings.filter(f => f.rule === 'fanOut').length, 2, 'şemasız da ad kalıbından bulunur'); assert.ok(adla.stats[0].score < 100);
  assert.ok(!kurallar('SELECT d.id, SUM(s.tutar) t FROM siparis s JOIN detay d ON d.siparis_id = s.id GROUP BY d.id', 'postgres', SEMA).includes('fanOut'), 'detay anahtarına göre gruplanınca her grup tek satırdır');
});

test('P5, P17: gerçek projede çıkan iki yanlış alarm (koşullu sayım, aynı son adlı başka nesne)', () => {
  assert.ok(!kurallar('SELECT SUM(CASE WHEN m.ad IS NULL THEN 1 ELSE 0 END) n FROM siparis s JOIN musteri m ON m.id = s.musteri_id', 'tsql', SEMA).includes('fanOut'));
  assert.ok(!kurallar('SELECT u.renk FROM web.Urun u', 'tsql', 'CREATE TABLE depo.Urun (id int)').includes('unknownColumn'));
});

// --- P8 ve P19, P21, P28: köken ---
const koken = (sql, dialect, ad) => { const o = outputsOf(run(sql, { dialect }), 0).find(x => x.name === ad); return [...new Set(o.sources.filter(s => !s.rows).map(s => `${s.table}.${s.column}`))].sort(); };
test('P8: APPLY / LATERAL (VALUES …) ve UNNEST(ARRAY[…]) sütunlarının kökeni kopmaz', () => {
  const bek = ['siparis.kdv', 'siparis.tutar'];
  assert.deepEqual(koken("SELECT x.k, x.v FROM siparis s CROSS APPLY (VALUES ('a', s.tutar), ('b', s.kdv)) x(k, v)", 'tsql', 'v'), bek);
  assert.deepEqual(koken("SELECT x.k, x.v FROM siparis s CROSS JOIN LATERAL (VALUES ('a', s.tutar), ('b', s.kdv)) x(k, v)", 'postgres', 'v'), bek);
  assert.deepEqual(koken('SELECT u.v FROM siparis s CROSS JOIN LATERAL unnest(ARRAY[s.tutar, s.kdv]) AS u(v)', 'postgres', 'v'), bek);
  assert.deepEqual(koken("SELECT x.k, x.v FROM siparis s CROSS APPLY (VALUES ('a', s.tutar), ('b', s.kdv)) x(k, v)", 'tsql', 'k'), []);
  const r = run('INSERT INTO h (a, b) VALUES (1, (SELECT MAX(t.x) FROM t))', { dialect: 'tsql' }); assert.equal(r.stats[0].tables, 1, 'VALUES içindeki alt sorgu haritada');
});
test('P19: isimli pencere içeride yazılmış gibi okunur', () => {
  const w = koken('SELECT AVG(s.t) OVER w ort FROM s WINDOW w AS (PARTITION BY s.m ORDER BY s.g)', 'postgres', 'ort');
  assert.deepEqual(w, ['s.g', 's.m', 's.t']); assert.deepEqual(w, koken('SELECT AVG(s.t) OVER (PARTITION BY s.m ORDER BY s.g) ort FROM s', 'postgres', 'ort'));
  assert.ok(kurallar('SELECT LAST_VALUE(s.t) OVER w son FROM s WINDOW w AS (ORDER BY s.g)').includes('lastValueFrame'));
});
test('P21: EXCEPT / MINUS ikinci kolu değer kaynağı değil, süzgeçtir; kenarda adı yazar', () => {
  const r = run('WITH a AS (SELECT musteri_id FROM siparis EXCEPT SELECT id FROM musteri) SELECT a.musteri_id FROM a', { dialect: 'tsql' });
  assert.deepEqual(outputsOf(r, 0)[0].sources.map(s => s.table), ['siparis']);
  assert.ok(r.edges.some(e => e.labels.join().includes('EXCEPT'))); assert.ok(r.condUses.some(u => u.role === 'EXCEPT'));
});
test('P28: Snowflake aşama dosyasının $1, $2 sütunları takma adla da okunur', () => {
  assert.deepEqual(koken('SELECT d.$1 a, d.$2 b FROM @stage/x.csv d', 'snowflake', 'b'), ['@stage/x.csv.$2']);
  assert.deepEqual(koken('SELECT $1 a, $2 b FROM @stage/x.csv', 'snowflake', 'a'), ['@stage/x.csv.$1']);
});

// --- P9-P18, P23: kurallar ---
test('P9, P10: NOT IN — listede yazılı NULL bulunur, NOT NULL olduğu bilinen sütunda susar', () => {
  assert.ok(kurallar('SELECT a.id FROM a WHERE a.k NOT IN (1,2,NULL)').includes('notInNull')); assert.equal(sonuc('SELECT id FROM siparis WHERE id NOT IN (1, 2, NULL)').length, 0);
  const s = 'CREATE TABLE a(id int primary key, k int); CREATE TABLE p(id int primary key);', q = x => `SELECT p.id FROM p WHERE p.id NOT IN (SELECT ${x})`;
  assert.ok(!kurallar(q('a.id FROM a'), 'tsql', s).includes('notInNull'));
  assert.ok(kurallar(q('a.k FROM a'), 'tsql', s).includes('notInNull'));
  assert.ok(kurallar(q('a.id FROM p p2 LEFT JOIN a ON a.id = p2.id'), 'tsql', s).includes('notInNull'), 'dış join NULL getirir');
});
test('P11: şemada DATE olan sütunda ve _TABLE_SUFFIX\'te gün sonu uyarısı yok; Oracle DATE saat tutar', () => {
  const q = "SELECT a.id FROM a WHERE a.kayit BETWEEN '2026-01-01' AND '2026-01-31'", s = 'CREATE TABLE a(id int, kayit date);';
  assert.deepEqual(kurallar(q, 'tsql', s), []); assert.ok(kurallar(q, 'tsql', s.replace('date', 'datetime')).includes('betweenDate')); assert.ok(kurallar(q, 'oracle', s).includes('betweenDate'));
  assert.deepEqual(kurallar("SELECT id FROM t WHERE _TABLE_SUFFIX BETWEEN '20260101' AND '20260131'", 'bigquery'), []);
});
test('P12: PostgreSQL\'de birincil anahtara göre gruplama geçerlidir; SQL Server\'da değildir', () => {
  const q = 'SELECT s.id, s.ad, SUM(d.adet) a FROM s JOIN d ON d.s_id=s.id GROUP BY s.id', s = 'CREATE TABLE s(id int primary key, ad text not null); CREATE TABLE d(id int primary key, s_id int, adet int);';
  assert.ok(!kurallar(q, 'postgres', s).includes('groupByMissing')); assert.ok(kurallar(q, 'tsql', s).includes('groupByMissing')); assert.ok(kurallar(q, 'postgres').includes('groupByMissing'));
});
test('P13: Oracle (+) haritada LEFT JOIN; unutulan (+) bulunur; tablo başına tek sözdizimi bulgusu', () => {
  const r = run('SELECT e.ad, p.prim FROM emp e, prim p WHERE p.sicil(+) = e.sicil AND p.ay(+) = e.ay AND p.yil = 2026', { dialect: 'oracle' });
  assert.ok(r.edges.some(e => e.labels.includes('LEFT JOIN (+)')));
  assert.deepEqual(r.findings.map(f => f.rule).sort(), ['leftToInner', 'oldOuterJoin']); assert.equal(r.findings[0].params.cond, 'p.yil = 2026');
  assert.ok(!kurallar('SELECT e.ad, p.prim FROM emp e, prim p WHERE p.sicil(+) = e.sicil AND p.yil(+) = 2026', 'oracle').includes('leftToInner'));
});
test('P14, P15: Oracle ROWNUM sıralamadan önce; boş metin NULL sayılır', () => {
  const f = bul('SELECT e.ad, e.maas FROM emp e WHERE ROWNUM <= 5 ORDER BY e.maas DESC', 'topNoOrder', 'oracle'); assert.equal(f.params.before, true);
  assert.deepEqual(kurallar('SELECT ad FROM (SELECT e.ad FROM emp e ORDER BY e.maas DESC) WHERE ROWNUM <= 5', 'oracle'), [], 'doğru kalıp temizdir');
  assert.ok(kurallar("SELECT a.id FROM a WHERE a.ad = ''", 'oracle').includes('eqNull')); assert.ok(!kurallar("SELECT a.id FROM a WHERE a.ad = ''", 'tsql').includes('eqNull'));
});
test('P17: şemada olmayan sütun ve dıştaki tabloya kayan alt sorgu sütunu', () => {
  const s = 'CREATE TABLE siparis(id int primary key, tutar int); CREATE TABLE musteri(id int primary key, ad text);';
  assert.equal(bul('SELECT s.id, s.tutarr FROM siparis s', 'unknownColumn', 'tsql', s).params.col, 'siparis.tutarr');
  assert.equal(bul('SELECT id, tutarr FROM siparis', 'unknownColumn', 'tsql', s).params.col, 'tutarr');
  assert.equal(bul('SELECT m.ad FROM musteri m WHERE m.id IN (SELECT ad FROM siparis)', 'unknownColumn', 'tsql', s).params.outer, 'm.ad');
  assert.deepEqual(kurallar('SELECT s.id, s.tutar FROM siparis s ORDER BY s.tutar', 'tsql', s), []);
  assert.ok(!kurallar('SELECT s.id, s.tutarr FROM siparis s', 'tsql').includes('unknownColumn'), 'şema yoksa susar');
});
test('P18: INSERT ve UNION sütun sayısı', () => {
  assert.deepEqual([bul('INSERT INTO dw.f (id, ad, tutar) SELECT s.id, s.ad FROM s', 'colCount', 'tsql').params].map(p => [p.a, p.b])[0], [3, 2]);
  assert.ok(kurallar('SELECT a.id, a.ad FROM a UNION ALL SELECT b.id FROM b').includes('colCount')); assert.throws(() => sonuc('SELECT id, ad FROM musteri UNION ALL SELECT id FROM odeme'));
  for (const ok of ['INSERT INTO f (a, b) VALUES (1, 2), (3, 4)', 'INSERT INTO f (a, b) SELECT * FROM s', 'SELECT a.x FROM a UNION ALL SELECT b.x FROM b UNION ALL SELECT 1']) assert.ok(!kurallar(ok, 'tsql').includes('colCount'), ok);
});
test('P23: UNION sonucuna sırasız LIMIT uyarılır; tek satırlık toplamada uyarılmaz', () => {
  assert.ok(kurallar('SELECT a.x FROM a UNION ALL SELECT b.x FROM b LIMIT 10').includes('topNoOrder')); assert.ok(!kurallar('SELECT a.x FROM a UNION ALL SELECT b.x FROM b ORDER BY 1 LIMIT 10').includes('topNoOrder'));
  assert.deepEqual(kurallar('SELECT COUNT(*) n FROM a LIMIT 1'), []); assert.deepEqual(kurallar('SELECT TOP 1 MAX(a.x) m FROM a', 'tsql'), []);
});
