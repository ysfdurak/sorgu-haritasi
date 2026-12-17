// Yeniden denetim (17 Aralık 2026): düzeltmelerin kendisini kırmaya çalışan ikinci bakışın bulduğu N1–N11.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { run, applyFixes } from '../web/js/core.js';
import { diffQueries } from '../web/js/diff.js';
import { findingText } from '../web/js/i18n.js';
import { riskText, docMarkdown } from '../web/js/docgen.js';
import { pgAc } from './pg.mjs';

const kurallar = (sql, dialect = 'postgres', schema = '') => run(sql, { dialect, schema }).findings.map(f => f.rule);
const L = 'SELECT s.id, k.durum FROM siparis s LEFT JOIN kargo k ON k.id = s.kargo_id WHERE ';

test('N1: isteğe bağlı parametre kalıbı LEFT JOIN\'i INNER yapmaz (SQLite ile, parametre NULL ve dolu)', () => {
  const db = new DatabaseSync(':memory:'); db.exec("CREATE TABLE s (id int); CREATE TABLE k (id int, durum text, n int); INSERT INTO s VALUES (1);");
  for (const w of ['@d IS NULL OR k.durum = @d', 'k.durum = @d', 'CASE WHEN @d IS NULL THEN 1 WHEN k.durum = @d THEN 1 ELSE 0 END = 1', '@d IS NULL AND k.durum IS NULL', 'k.durum IS NOT DISTINCT FROM @d', "COALESCE(@d, 'X') = k.durum", 'k.durum = COALESCE(@d, k.durum)', '@d IS NOT NULL AND k.durum = @d']) {
    const kalir = [null, 'X'].some(d => db.prepare(`SELECT COUNT(*) n FROM s LEFT JOIN k ON k.id = s.id WHERE ${w}`).get({ d }).n > 0);
    for (const [dil, p] of [['tsql', '@d'], ['postgres', '$1'], ['oracle', ':d'], ['sqlite', '?']]) assert.equal(kurallar(L + w.replaceAll('@d', p), dil).includes('leftToInner'), !kalir, dil + ': ' + w);
  }
});
test('N2: tek argümanlı ISNULL "boş mu" sorusudur', () => {
  for (const [w, eler] of [['ISNULL(k.id)', false], ['ISNULL(k.id) = 1', false], ['ISNULL(k.id) = 0', true], ['NOT ISNULL(k.id)', true]]) for (const d of ['mysql', 'databricks']) assert.equal(kurallar(L + w, d).includes('leftToInner'), eler, d + ' ' + w);
  assert.ok(!kurallar(L + "TO_JSON_STRING(k.id) = 'null'", 'bigquery').includes('leftToInner'));
});

const TABLO = 'CREATE TABLE a (x int, y int, g int, k int); INSERT INTO a VALUES (10,2,1,1),(9,3,1,2),(8,0,2,NULL),(8,4,2,3);';
const UYGULA = ['SELECT DISTINCT a.x / a.y FROM a ORDER BY 1', 'SELECT a.x / a.y, COUNT(*) AS n FROM a GROUP BY 1 ORDER BY 1', 'SELECT a.x / a.y, COUNT(*) AS n FROM a GROUP BY ROLLUP (1) ORDER BY 1', 'SELECT DISTINCT ON (a.x / a.y) a.x / a.y AS o FROM a ORDER BY 1', 'SELECT DISTINCT ON (a.x / a.y) a.x / a.y FROM a ORDER BY a.x / a.y',
  'SELECT a.x / a.y, COUNT(*) AS n FROM a GROUP BY a.x / a.y ORDER BY a.x / a.y', 'SELECT a.x / a.y, COUNT(*) AS n FROM a GROUP BY 1 ORDER BY a.x / a.y', 'SELECT a.x / a.y AS o, a.g / a.k FROM a ORDER BY 1, 2 DESC', 'SELECT a.g, SUM(a.x) / SUM(a.y) AS o FROM a GROUP BY 1 ORDER BY 2', 'SELECT DISTINCT a.x / a.y AS o FROM a ORDER BY 1', 'SELECT a.x / a.y / a.g FROM a ORDER BY 1', 'SELECT a.x / a.y FROM a UNION SELECT a.g / a.k FROM a ORDER BY 1',
  'SELECT a.g FROM a GROUP BY a.g HAVING SUM(a.x) / SUM(a.y) > 1 ORDER BY SUM(a.x) / SUM(a.y)'];
test('N3: "güvenli öneriler" birlikte uygulanınca sorgu PostgreSQL\'de de çalışır ve aynı sonucu verir', async (t) => {
  const pg = pgAc(); if (!pg) { assert.ok(!process.env.CI, 'CI\'da PostgreSQL bulunmalı'); t.skip('PostgreSQL yok'); return; }
  try {
    pg.sor(TABLO); let n = 0;
    for (const sql of UYGULA) {
      // Sıfır payda özgün sorguyu zaten durdurur; eşitlik için sıfır olmayan satırlar bırakılır, sonra sıfırla yalnız "hata yok" aranır
      const once = `BEGIN; DELETE FROM a WHERE y = 0 OR k IS NULL; ${sql}; ROLLBACK;`, r = applyFixes(sql, run(sql, { dialect: 'postgres' }).findings, { dialect: 'postgres' });
      assert.ok(!pg.sor(once).hata, 'özgün sorgu geçerli: ' + sql + JSON.stringify(pg.sor(once))); n += r.applied;
      assert.deepEqual(pg.sor(once.replace(sql, () => r.sql)), pg.sor(once), `${sql}\n→ ${r.sql}`);
    }
    assert.ok(n >= 8, 'öneriler uygulanmalı: ' + n);
  } finally { pg.kapat(); }
});
test('N3: bozuk hâli elle yazan da 100/100 görmez', () => {
  assert.ok(kurallar('SELECT DISTINCT a.x / NULLIF(a.y, 0) FROM a ORDER BY a.x / a.y').includes('groupByMissing'));
  assert.ok(kurallar('SELECT a.x / NULLIF(a.y, 0), COUNT(*) n FROM a GROUP BY 1 ORDER BY a.x / a.y').includes('groupByMissing'));
  for (const ok of ['SELECT DISTINCT a.x, a.y FROM a ORDER BY a.x', 'SELECT DISTINCT a.x AS z FROM a ORDER BY z', 'SELECT DISTINCT a.x FROM a ORDER BY x', 'SELECT a.g, COUNT(*) n FROM a GROUP BY a.g ORDER BY COUNT(*) DESC, a.g', 'SELECT a.g AS z, SUM(a.x) t FROM a GROUP BY a.g ORDER BY t, z']) assert.ok(!kurallar(ok).includes('groupByMissing'), ok);
});

test('N4: Jinja ve çalışan yorum içindeki değişikliğe "anlam farkı yok" denmez', () => {
  const q = (cfg, v, i, e) => `{{ config(materialized='${cfg}') }}\nSELECT a.x FROM {{ ref('m') }} a WHERE a.g > {{ var('gun', ${v}) }}\n{% if ${i} %} AND a.z = 1 {% else %} AND a.z = ${e} {% endif %}`;
  const T = ['table', 7, 'is_incremental()', 2], fark = b => diffQueries(q(...T), b, { dialect: 'postgres' });
  for (const b of [['incremental', 7, 'is_incremental()', 2], ['table', 30, 'is_incremental()', 2], ['table', 7, "target.name == 'dev'", 2], ['table', 7, 'is_incremental()', 3]]) { const D = fark(q(...b)); assert.equal(D.same, false, b.join()); assert.ok(D.totals.unsure >= 1); assert.ok(D.statements.at(-1).changes[0].to); }
  assert.equal(fark(q(...T).replace("{{ ref('m') }}", "{{ref( 'm' )}}").replace('{% if', '{# not #}{%  if')).same, true, 'yalnız boşluk ve yorum');
  assert.equal(diffQueries('SELECT a.x /*!80000 , a.y */ FROM a', 'SELECT a.x /*!80000 , a.z */ FROM a', { dialect: 'mysql' }).same, false);
});

// N5–N7: toplamın gerçekten şişip şişmediğini SQLite söyler
const DB = `CREATE TABLE customers (id int primary key, name text); CREATE TABLE orders (id int primary key, customer_id int, total int); CREATE TABLE payments (id int primary key, customer_id int, amount int); CREATE TABLE order_items (id int primary key, order_id int, qty int);
CREATE TABLE siparisler (id int primary key, musteri_id int, tutar int); CREATE TABLE siparis_kalemleri (id int primary key, siparis_id int, adet int); CREATE TABLE urun (id int primary key);`;
const db = new DatabaseSync(':memory:');
db.exec(DB + `INSERT INTO customers VALUES (1,'a'),(2,'b'); INSERT INTO orders VALUES (1,1,100),(2,1,50),(3,2,7); INSERT INTO payments VALUES (1,1,10),(2,1,20),(3,1,30),(4,2,5); INSERT INTO order_items VALUES (1,1,2),(2,1,3),(3,2,1),(4,3,1);
INSERT INTO siparisler VALUES (1,1,100),(2,1,50); INSERT INTO siparis_kalemleri VALUES (1,1,2),(2,1,3),(3,2,1); INSERT INTO urun VALUES (1),(2);`);
const DOGRU = { total: 157, amount: 65, qty: 7, tutar: 150, adet: 6, osay: 3, psay: 4, csay: 2 };
const TOPLAM = [
  ['SELECT SUM(o.total) total, SUM(p.amount) amount FROM customers c LEFT JOIN orders o ON o.customer_id=c.id LEFT JOIN payments p ON p.customer_id=c.id', 'iki'],
  ['SELECT SUM(o.total) total, SUM(i.qty) qty FROM orders o JOIN order_items i ON i.order_id = o.id', 'iki'],
  ['SELECT SUM(s.tutar) tutar, SUM(k.adet) adet FROM siparisler s JOIN siparis_kalemleri k ON k.siparis_id = s.id', 'iki'],
  ['SELECT SUM(o.total) total FROM orders o JOIN customers c ON c.id = o.customer_id', 'iki'],
  ['SELECT SUM(i.qty) qty FROM order_items i JOIN orders o ON o.id = i.order_id JOIN customers c ON c.id = o.customer_id', 'iki'],
  ['SELECT SUM(o.total) total, SUM(p.amount) amount FROM orders o JOIN payments p USING (customer_id)', 'sema'],
  ['WITH x AS (SELECT o.customer_id, o.total, i.qty FROM orders o JOIN order_items i ON i.order_id = o.id) SELECT SUM(x.total) total, SUM(x.qty) qty FROM x', 'iki'],
  ['SELECT SUM(x.total) total FROM (SELECT o.id, o.total, c.name FROM orders o JOIN customers c ON c.id = o.customer_id) x', 'iki'],
  ['SELECT COUNT(o.id) osay, COUNT(p.id) psay FROM customers c LEFT JOIN orders o ON o.customer_id=c.id LEFT JOIN payments p ON p.customer_id=c.id', 'iki'],
  ['SELECT COUNT(o.id) osay FROM customers c LEFT JOIN orders o ON o.customer_id=c.id', 'iki'],
  ['SELECT SUM(o.total) total FROM orders o CROSS JOIN urun u', 'iki'],
  ['SELECT SUM(o.total) total FROM orders o CROSS JOIN (SELECT MAX(id) m FROM urun) u', 'iki'],
];
test('N5, N6, N7: çift sayım bulgusu toplamın SQLite\'ta şiştiği yerde ve yalnız orada çıkar (şemasız çoğul adlar, USING, ara adım, COUNT, CROSS JOIN)', () => {
  for (const [sql, nerede] of TOPLAM) {
    const satir = db.prepare(sql).get();
    for (const schema of nerede === 'iki' ? ['', DB] : [DB]) {
      const r = run(sql, { dialect: 'postgres', schema }), metin = r.findings.filter(f => f.rule === 'fanOut').map(f => f.params.sums).join();
      for (const [ad, v] of Object.entries(satir)) { const ifade = new RegExp(`(\\w+\\([\\w.]+\\)) ${ad}\\b`).exec(sql.slice(sql.lastIndexOf(sql.includes('WITH') ? ') SELECT' : 'SELECT ' + sql.slice(7, 12))))[1]; assert.equal(metin.includes(ifade), v !== DOGRU[ad], `${schema ? 'şemalı' : 'şemasız'} ${ifade} = ${v}: ${sql}`); }
    }
  }
  for (const l of ['tr', 'en']) for (const [sql] of TOPLAM) for (const f of run(sql, { dialect: 'postgres' }).findings) { const t = findingText(f, l); assert.doesNotMatch(t.title + t.why + t.fix, /undefined/); }
});
test('N5: şema yokken anlaşılamayan join\'de "risk bulunmadı" denmez, denetlenemediği söylenir', () => {
  const q = 'SELECT e.grup, SUM(t.tutar) x FROM hareket t JOIN esleme e ON e.kod = t.kod GROUP BY e.grup', r = run(q, { dialect: 'tsql' });
  assert.equal(r.stats[0].fanUnknown, true); assert.doesNotMatch(riskText(r, 0, 'tr'), /Risk bulunmadı/); assert.match(riskText(r, 0, 'tr'), /Şema verilmediği için.*denetlenemedi/); assert.match(riskText(r, 0, 'en'), /could not be checked/); assert.match(docMarkdown(r, 'tr'), /denetlenemedi/);
  const s = run(q, { dialect: 'tsql', schema: 'CREATE TABLE esleme (kod int primary key, grup int); CREATE TABLE hareket (ay int, kod int, tutar int);' }); assert.ok(!s.stats[0].fanUnknown); assert.equal(riskText(s, 0, 'tr'), 'Risk bulunmadı.');
  assert.ok(!run('SELECT m.ad, SUM(s.tutar) t FROM siparis s JOIN musteri m ON m.id = s.musteri_id GROUP BY m.ad', { dialect: 'tsql' }).stats[0].fanUnknown, 'kimlikle bağlanan boyut tablosu bellidir');
});

test('N8: EXISTS, HAVING ve her kullanımda süzülen CTE de boş satırı eler', () => {
  const F = 'FROM siparis s LEFT JOIN kargo k ON k.id = s.kargo_id ', C = `WITH x AS (SELECT s.id, k.durum ${F}) `;
  const via = q => (run(q, { dialect: 'postgres' }).findings.find(f => f.rule === 'leftToInner') || { params: {} }).params.via;
  assert.ok(kurallar(`SELECT s.id, k.durum ${F}WHERE EXISTS (SELECT 1 FROM bolge b WHERE b.id = k.bolge_id)`).includes('leftToInner'));
  assert.ok(!kurallar(`SELECT s.id, k.durum ${F}WHERE NOT EXISTS (SELECT 1 FROM bolge b WHERE b.id = k.bolge_id)`).includes('leftToInner'));
  assert.ok(!kurallar(`SELECT s.id, k.durum ${F}WHERE EXISTS (SELECT 1 FROM bolge b WHERE b.id = s.bolge_id)`).includes('leftToInner'));
  assert.equal(via(`SELECT s.id, MAX(k.agirlik) m ${F}GROUP BY s.id HAVING MAX(k.agirlik) > 5`), 'having'); assert.equal(via(`SELECT s.id ${F}GROUP BY s.id HAVING COUNT(k.id) > 0`), 'having');
  assert.equal(via(`SELECT s.id ${F}GROUP BY s.id HAVING COUNT(k.id) = 0`), undefined); assert.equal(via(`SELECT s.id ${F}GROUP BY s.id HAVING COUNT(*) > 1`), undefined);
  assert.equal(via(C + "SELECT a.id FROM x a WHERE a.durum = 'T' UNION ALL SELECT b.id FROM x b WHERE b.durum = 'Y'"), 'outer');
  assert.equal(via(C + "SELECT a.id FROM x a WHERE a.durum = 'T' UNION ALL SELECT b.id FROM x b"), undefined);
  assert.ok(kurallar(L + 'NOT (k.id IN (SELECT b.id FROM b))').includes('leftToInner'));
  assert.ok(!kurallar(L + '(k.id = 1) IS NOT TRUE').includes('leftToInner')); assert.ok(kurallar(L + '(k.id = 1) IS TRUE').includes('leftToInner'));
});
test('N9: OR\'lu koşul ON\'a parantezle taşınır', () => {
  const f = run(L + "k.durum = 'X' OR k.t = 2", { dialect: 'postgres' }).findings.find(x => x.rule === 'leftToInner');
  for (const l of ['tr', 'en']) assert.match(findingText(f, l).fix, /AND \(k\.durum = 'X' OR k\.t = 2\)/); assert.match(f.params.check, /AND \(k\.durum = 'X' OR k\.t = 2\)\)/);
});
test('N11: ı/i ile ayrılan ad, BigQuery tablo adının harfi ve FOR JSON çıktısındaki ad fark sayılır', () => {
  for (const [a, b, d] of [['SELECT a.tutari FROM a', 'SELECT a.tutarı FROM a', 'tsql'], ['SELECT a.x FROM `p.d.Orders` a', 'SELECT a.x FROM `p.d.orders` a', 'bigquery'], ['SELECT a.x FROM t a FOR JSON AUTO', 'SELECT b.x FROM t b FOR JSON AUTO', 'tsql'], ['SELECT a.X FROM t a FOR JSON PATH', 'SELECT a.x FROM t a FOR JSON PATH', 'tsql']]) assert.equal(diffQueries(a, b, { dialect: d }).same, false, b);
});
test('N10: çok join ve çok koşulda süre sınırlı', () => {
  const j = Array.from({ length: 200 }, (_, i) => `LEFT JOIN t${i + 1} ON t${i + 1}.id = t${i}.k`).join('\n'), w = Array.from({ length: 1600 }, (_, i) => `(t0.c${i} = ${i} OR t0.d IS NULL)`).join('\nAND ');
  const t = Date.now(); run(`SELECT t0.x FROM t0 ${j} WHERE ${w}`, { dialect: 'tsql' }); assert.ok(Date.now() - t < 1500, `${Date.now() - t} ms`);
});
