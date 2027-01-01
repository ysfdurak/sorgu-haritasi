// Mantık kuralları (logic.js): hatalı yazımda bulur, doğru yazımda ve benzer görünen sağlam sorguda susar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';
import { findingText } from '../web/js/i18n.js';
import { constOf, contradiction, covers } from '../web/js/logic.js';

const YENI = ['alwaysFalse', 'alwaysTrue', 'emptyRange', 'caseUnreachable', 'countElse', 'sumDistinct', 'existsUncorrelated', 'monthNoYear'];
const say = (sql, d = 'tsql', schema = '') => run(sql, { dialect: d, schema }).findings.filter(f => YENI.includes(f.rule));
const ad = (...a) => say(...a).map(f => f.rule);
const VAR = {
  alwaysFalse: ["SELECT id FROM s WHERE durum = 'A' AND durum = 'B'", 'SELECT id FROM s WHERE t > 100 AND t < 10', 'SELECT id FROM s WHERE YEAR(gun) = 2025 AND YEAR(gun) = 2026', "SELECT id FROM s WHERE x = 1 AND (t >= 5 AND 5 > t)", "SELECT a.id FROM a JOIN b ON b.id = a.id AND b.t = 1 AND b.t = 2", "SELECT id FROM s WHERE gun >= '2026-02-01' AND gun < '2026-01-01'"],
  alwaysTrue: ["SELECT id FROM s WHERE durum <> 'A' OR durum <> 'B'", 'SELECT id FROM s WHERE x = 1 AND (t <> 1 OR t != 2)'],
  emptyRange: ['SELECT id FROM s WHERE t BETWEEN 100 AND 10', "SELECT id FROM s WHERE gun BETWEEN '2026-12-31' AND '2026-01-01'", 'SELECT CASE WHEN t BETWEEN 9 AND 1 THEN 1 END AS k FROM s'],
  caseUnreachable: ["SELECT CASE WHEN t > 0 THEN 'k' WHEN t > 100 THEN 'b' END AS x FROM s", "SELECT CASE durum WHEN 'A' THEN 1 WHEN 'a ' THEN 2 END AS x FROM s", "SELECT CASE WHEN t <= 10 THEN 1 WHEN t = 5 THEN 2 END AS x FROM s", "SELECT m, CASE WHEN SUM(t) > 0 THEN 'k' WHEN SUM(t) > 1000 THEN 'b' END AS x FROM s GROUP BY m"],
  countElse: ["SELECT COUNT(CASE WHEN durum = 'A' THEN 1 ELSE 0 END) AS n FROM s", "SELECT m, COUNT(CASE WHEN durum = 'A' THEN 'e' ELSE '' END) AS n FROM s GROUP BY m"],
  sumDistinct: ['SELECT m, SUM(DISTINCT t) AS n FROM s GROUP BY m'],
  existsUncorrelated: ["SELECT m.ad FROM musteri m WHERE EXISTS (SELECT 1 FROM siparis s WHERE s.durum = 'A')", 'SELECT m.ad FROM musteri m WHERE NOT EXISTS (SELECT 1 FROM siparis s)'],
  monthNoYear: ['SELECT MONTH(gun) AS ay, SUM(t) AS n FROM s GROUP BY MONTH(gun)', 'SELECT DATEPART(month, gun) AS ay, SUM(t) AS n FROM s GROUP BY DATEPART(month, gun)']
};
for (const [k, qs] of Object.entries(VAR)) test(`Kural ${k}: bulur, tek bulgu verir, iki dilde metni var`, () => {
  for (const q of qs) { assert.deepEqual(ad(q), [k], q); for (const l of ['tr', 'en']) { const x = findingText(say(q)[0], l); assert.ok(x.title && x.why && x.fix); assert.doesNotMatch(x.title + x.why + x.fix, /undefined/); } }
});
test('Susması gereken yazımlar', () => {
  for (const q of [
    "SELECT id FROM s WHERE durum = 'A' OR durum = 'B'", "SELECT id FROM s WHERE durum = 'A' AND durum = 'a'", 'SELECT id FROM s WHERE t > 10 AND t < 100', 'SELECT id FROM s WHERE t >= 5 AND t <= 5', "SELECT id FROM s WHERE kod > 'b' AND kod < 'a'",
    "SELECT a.id FROM ulke a JOIN ulke b ON b.id = a.kom WHERE a.ad = 'TR' AND b.ad = 'DE'", // aynı tablonun iki kopyası
    "SELECT CASE WHEN a.t = 0 THEN 1 WHEN b.t = 0 THEN 2 END AS x FROM s a JOIN s b ON b.id = a.ust",
    "SELECT id FROM s WHERE durum <> 'A' AND durum <> 'B'", 'SELECT id FROM s WHERE t <> 1 OR u <> 2', "SELECT id FROM s WHERE durum <> 'A' OR durum <> 'a'",
    'SELECT id FROM s WHERE RAND() > 5 AND RAND() < 1', 'SELECT id FROM s WHERE YEAR(gun) = 2025 AND MONTH(gun) = 1', 'SELECT CASE WHEN SUM(a.t) > 0 THEN 1 WHEN SUM(b.t) > 5 THEN 2 END AS x FROM s a JOIN s b ON b.id = a.ust',
    'SELECT id FROM s WHERE t BETWEEN 10 AND 100', 'SELECT id FROM s WHERE t BETWEEN @a AND 1', "SELECT id FROM s WHERE kod BETWEEN 'Z' AND 'A'",
    "SELECT CASE WHEN t > 100 THEN 'b' WHEN t > 0 THEN 'k' END AS x FROM s", "SELECT CASE WHEN t > 0 THEN 1 WHEN u > 100 THEN 2 END AS x FROM s", "SELECT CASE WHEN t > 0 AND u = 1 THEN 1 WHEN t > 100 THEN 2 END AS x FROM s",
    "SELECT COUNT(CASE WHEN durum = 'A' THEN 1 END) AS n FROM s", "SELECT SUM(CASE WHEN durum = 'A' THEN 1 ELSE 0 END) AS n FROM s", "SELECT COUNT(CASE WHEN durum = 'A' THEN 1 ELSE NULL END) AS n FROM s", "SELECT COUNT(DISTINCT CASE WHEN durum = 'A' THEN 1 ELSE 0 END) AS n FROM s", "SELECT COUNT(CASE WHEN durum = 'A' THEN 1 ELSE t END) AS n FROM s",
    'SELECT m.ad FROM musteri m WHERE EXISTS (SELECT 1 FROM siparis s WHERE s.musteri_id = m.id)', 'SELECT m.ad FROM musteri m WHERE EXISTS (SELECT 1 FROM siparis WHERE musteri_id = mid)', 'SELECT m.ad FROM musteri m WHERE EXISTS (SELECT 1 FROM siparis s WHERE s.id IN (SELECT k.sid FROM kalem k WHERE k.mid = m.id))', "SELECT c.n.value('@a','int') AS a FROM @x.nodes('/r') AS c(n) WHERE NOT EXISTS (SELECT 1 FROM p WHERE p.a = c.n.value('@a','int'))",
    'SELECT YEAR(gun) AS y, MONTH(gun) AS ay, SUM(t) AS n FROM s GROUP BY YEAR(gun), MONTH(gun)', "SELECT MONTH(gun) AS ay, SUM(t) AS n FROM s WHERE gun >= '2026-01-01' AND gun < '2027-01-01' GROUP BY MONTH(gun)", 'SELECT MONTH(gun) AS ay, SUM(t) AS n FROM s WHERE yil = 2026 GROUP BY MONTH(gun)'
  ]) assert.deepEqual(ad(q), [], q);
});
test('Düzeltme önerileri: COUNT → SUM ve ters uçlar; sonucu değiştirdiği için "güvenli" değil', () => {
  const a = say(VAR.countElse[0])[0].params.fix; assert.deepEqual([a.to, a.safe], ["SUM(CASE WHEN durum = 'A' THEN 1 ELSE 0 END)", false]);
  const b = say(VAR.emptyRange[0])[0].params.fix; assert.deepEqual([b.to, b.safe], ['t BETWEEN 10 AND 100', false]);
  assert.equal(say(VAR.countElse[1])[0].params.fix, undefined, 'metin sabitinde SUM önerilmez');
});
test('Mantığın kendisi bütün sayı çiftlerinde deneyle aynı', () => {
  const T = { '=': (x, c) => x === c, '<>': (x, c) => x !== c, '<': (x, c) => x < c, '<=': (x, c) => x <= c, '>': (x, c) => x > c, '>=': (x, c) => x >= c };
  const xs = Array.from({ length: 25 }, (_, i) => i / 2 - 3), mk = (op, v) => ({ op, c: constOf({ k: 'lit', lt: 'num', v: String(v) }) }); // yarımlar: sütun ondalık olabilir
  for (const o1 in T) for (const o2 in T) for (let v1 = 0; v1 < 5; v1++) for (let v2 = 0; v2 < 5; v2++) {
    const a = mk(o1, v1), b = mk(o2, v2), n = `${o1}${v1} ${o2}${v2}`;
    assert.equal(contradiction(a, b), !xs.some(x => T[o1](x, v1) && T[o2](x, v2)), 'AND ' + n);
    assert.equal(covers(a, b), xs.every(x => !T[o2](x, v2) || T[o1](x, v1)), 'CASE ' + n);
  }
});
test('TPC-DS 72: ölçütün kendi sorgusundaki COUNT(CASE … ELSE 0) bulunur', () => {
  assert.deepEqual(ad('SELECT i, count(CASE WHEN p IS NULL THEN 1 ELSE 0 END) no_promo, count(*) t FROM cs GROUP BY i', 'databricks'), ['countElse']);
});

// 30 Aralık 2026: 28 açık kaynak projenin yaklaşık 20 bin dosyasında çıkan yanlış alarmlar
const kural = (sql, d) => run(sql, { dialect: d }).findings.map(f => f.rule);
test('Yapı (STRUCT) alanları ayrı sütundur: uyg.ad = … AND uyg.kanal = … çelişki değil', () => {
  for (const [q, d] of [["SELECT id FROM t WHERE uyg.ad = 'F' AND uyg.kanal = 'r'", 'bigquery'], ["SELECT id FROM t x WHERE x.a.b.c = 1 AND x.a.b.d = 2", 'databricks'], ["SELECT CASE WHEN a.b = 1 THEN 1 WHEN a.c = 1 THEN 2 END AS k FROM t", 'bigquery']]) assert.deepEqual(ad(q, d), [], q);
  assert.deepEqual(ad("SELECT id FROM t x WHERE x.a.b = 'F' AND a.b = 'r'", 'bigquery'), ['alwaysFalse'], 'aynı alan yine bulunur');
});
test("Büyük/küçük harfi ayıran veritabanında 'i' ile 'I' ayrı daldır", () => {
  const q = "SELECT CASE k WHEN 'i' THEN 1 WHEN 'I' THEN 2 END AS z FROM t";
  assert.deepEqual(ad(q, 'postgres'), []); assert.deepEqual(ad(q, 'tsql'), ['caseUnreachable']);
  assert.deepEqual(ad(q.replace("'I'", "'i'"), 'postgres'), ['caseUnreachable']);
});
test('dbt değişkeni NULL sayılmaz; dosyada yazan NULL yine bulunur', () => {
  for (const q of ["SELECT id FROM t WHERE yil = {{ var('yil') }}", 'SELECT id FROM t WHERE yil <> {{ bu_yil }}', "SELECT id FROM t WHERE k NOT IN ({{ var('a') }}, 2)"]) assert.ok(!kural(q, 'postgres').some(r => r === 'eqNull' || r === 'notInNull'), q);
  assert.ok(kural("SELECT id FROM {{ ref('t') }} WHERE yil = NULL", 'postgres').includes('eqNull'));
  assert.ok(!kural("SELECT id FROM t WHERE EXISTS (SELECT 1 FROM b WHERE {% for k in ks %} b.{{ k }} = t.{{ k }} {% endfor %})", 'postgres').includes('existsUncorrelated'));
  assert.ok(!kural('SELECT {% for c in cs %} {{ c }}, {% endfor %} b FROM t UNION ALL SELECT a, b, c, d FROM u', 'postgres').includes('colCount'));
});
test('LAST_VALUE … IGNORE NULLS son dolu değeri taşır, uyarılmaz', () => {
  assert.ok(!kural('SELECT LAST_VALUE(a IGNORE NULLS) OVER (ORDER BY g) AS x FROM t', 'bigquery').includes('lastValueFrame'));
  assert.ok(!kural('SELECT LAST_VALUE(a) IGNORE NULLS OVER (ORDER BY g) AS x FROM t', 'snowflake').includes('lastValueFrame'));
  assert.ok(kural('SELECT LAST_VALUE(a) OVER (ORDER BY g) AS x FROM t', 'bigquery').includes('lastValueFrame'));
});
test('Uzun şablon bloğu okumayı yavaşlatmaz', () => {
  const q = '{% set liste = [' + "{'ad': 'x', 'kod': 'y'},\n".repeat(1500) + "] %}\nSELECT " + Array.from({ length: 6 }, (_, i) => `'{{ k.a${i} }}' AS a${i}`).join(', ') + ' FROM t';
  const t = Date.now(); run(q, { dialect: 'postgres' }); assert.ok(Date.now() - t < 1500, `${Date.now() - t} ms`);
});
test('Aynı tablonun içeride takma adlı kopyası: dıştaki ad dıştaki tabloyu gösterir', () => {
  assert.deepEqual(ad('SELECT l.pid FROM l WHERE NOT EXISTS (SELECT 1 FROM l i WHERE i.pid = l.pid AND i.m > l.m)', 'postgres'), []);
});
test('Değeri şablondan gelen sabit ve tablo değişkeni', () => {
  assert.deepEqual(ad("SELECT CASE WHEN u = '{{ var(\"a\") }}' THEN 1 WHEN u = '{{ var(\"b\") }}' THEN 2 END AS k FROM t", 'postgres'), []);
  assert.deepEqual(ad("SELECT id FROM t WHERE u = '{{ x }}' AND u = 'b'", 'postgres'), []);
  assert.deepEqual(ad('SELECT id FROM t WHERE NOT EXISTS (SELECT * FROM @liste) OR a = 1'), []);
});
