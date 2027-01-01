// 0.14.0 düzeltmeleri: "güvenli" denen her yazım, önce ve sonra gerçek veritabanında (SQLite) çalıştırılır; rastgele veride aynı satırlar gelmelidir.
// Veride NULL, yinelenen satır, gün içi saat ve eşleşmeyen anahtar vardır. PostgreSQL 16 ile aynı sınav: docs/DESTEK_MATRISI.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { pgAc } from './pg.mjs';
import { run, applyFixes, applyRisky, fixText } from '../web/js/core.js';

const SEMA = `CREATE TABLE musteri (id int NOT NULL primary key, ad varchar(20), bolge_id int, puan int);
CREATE TABLE bolge (id int NOT NULL primary key, ad varchar(20));
CREATE TABLE siparis (id int NOT NULL primary key, musteri_id int, tutar int, durum varchar(5), tarih datetime);
CREATE TABLE arsiv (id int, musteri_id int, tutar int, durum varchar(5), tarih datetime);`;
let t = 7; const rnd = n => { t = (t * 48271) % 2147483647; return t % n; }, sec = (...a) => a[rnd(a.length)];
const db = new DatabaseSync(':memory:'); db.exec(SEMA);
for (let i = 1; i <= 8; i++) db.exec(`INSERT INTO bolge VALUES (${i}, ${sec("'Ege'", "'Marmara'", 'NULL')})`);
for (let i = 1; i <= 60; i++) db.exec(`INSERT INTO musteri VALUES (${i}, ${sec("'ABC'", "'abd'", "'AB'", "'ABCD'", 'NULL')}, ${sec('NULL', 1 + rnd(10))}, ${sec('NULL', 0, 1, 5)})`);
for (let i = 1; i <= 400; i++) db.exec(`INSERT INTO siparis VALUES (${i}, ${sec('NULL', 1 + rnd(70))}, ${sec('NULL', 0, rnd(5) * 10)}, ${sec("'A'", "'B'", 'NULL')}, ${sec('NULL', `'202${5 + rnd(3)}-${sec('01', '12', '06')}-${sec('01', '31', '15')}${sec('', ' 00:00:00', ' 23:59:59', ' 12:30:00')}'`.replace('06-31', '06-30'))})`);
db.exec("UPDATE siparis SET tarih = tarih || ' 00:00:00' WHERE length(tarih) = 10"); // datetime sütunu her zaman saat taşır
db.function('YEAR', x => (x == null ? null : +String(x).slice(0, 4))); db.function('NVL', (a, b) => (a ?? b));
const kos = q => db.prepare(q).all().map(r => JSON.stringify(Object.values(r))).sort();

const Q = [ // [kural, sorgu]
  ['unusedCte', 'WITH a AS (SELECT id FROM bolge) SELECT id FROM musteri'],
  ['unusedCte', 'WITH a AS (SELECT id FROM bolge), b AS (SELECT id FROM musteri) SELECT id FROM b'],
  ['unusedCte', 'WITH b AS (SELECT id FROM musteri), a AS (SELECT id FROM bolge) SELECT id FROM b'],
  ['unusedCte', 'WITH b AS (SELECT id FROM musteri), a AS (SELECT id FROM bolge), c AS (SELECT id FROM b) SELECT id FROM c'],
  ['distinctGroupBy', 'SELECT DISTINCT s.durum, COUNT(*) AS n FROM siparis s GROUP BY s.durum'],
  ['distinctGroupBy', 'SELECT DISTINCT s.durum, s.musteri_id, SUM(s.tutar) AS t FROM siparis s GROUP BY s.musteri_id, s.durum'],
  ['unusedJoin', 'SELECT s.id, s.tutar FROM siparis s LEFT JOIN musteri m ON m.id = s.musteri_id'],
  ['unusedJoin', 'SELECT s.id, m.ad FROM siparis s LEFT JOIN musteri m ON m.id = s.musteri_id LEFT JOIN bolge b ON b.id = m.bolge_id AND b.ad = \'Ege\' WHERE s.tutar > 0'],
  ['unusedJoin', 'SELECT s.durum, SUM(s.tutar) AS n FROM siparis s LEFT JOIN musteri m ON s.musteri_id = m.id GROUP BY s.durum'],
  ['selectStar', 'SELECT x.id, x.tutar FROM (SELECT * FROM siparis) x'],
  ['selectStar', 'WITH x AS (SELECT s.*, m.ad AS musteri FROM siparis s JOIN musteri m ON m.id = s.musteri_id) SELECT id, musteri FROM x'],
  ['nonSargable', 'SELECT s.id FROM siparis s WHERE YEAR(s.tarih) = 2026'],
  ['nonSargable', 'SELECT s.id FROM siparis s WHERE YEAR(s.tarih) >= 2026'],
  ['nonSargable', 'SELECT s.id FROM siparis s WHERE YEAR(s.tarih) > 2025'],
  ['nonSargable', 'SELECT s.id FROM siparis s WHERE YEAR(s.tarih) <= 2026'],
  ['nonSargable', 'SELECT s.id FROM siparis s WHERE 2026 > YEAR(s.tarih)'],
  ['nonSargable', 'SELECT s.id FROM siparis s WHERE YEAR(s.tarih) BETWEEN 2025 AND 2026'],
  ['nonSargable', "SELECT s.id FROM siparis s WHERE DATE(s.tarih) = '2026-12-31'"],
  ['nonSargable', "SELECT s.id FROM siparis s WHERE DATE(s.tarih) <= '2026-01-31'"],
  ['nonSargable', "SELECT s.id FROM siparis s WHERE DATE(s.tarih) > '2026-01-31'"],
  ['nonSargable', "SELECT s.id FROM siparis s WHERE DATE(s.tarih) BETWEEN '2026-01-15' AND '2026-01-31'"],
  ['nonSargable', 'SELECT s.id FROM siparis s WHERE COALESCE(s.tutar, 0) = 0'],
  ['nonSargable', 'SELECT s.id FROM siparis s WHERE NVL(s.tutar, 0) = 10 AND s.durum = \'A\''],
];
const LEHCE = ['tsql', 'postgres', 'mysql', 'sqlite'];
test('güvenli düzeltme rastgele veride aynı satırları verir, bulgu kalkar, sorgu okunur', () => {
  for (const [kural, q] of Q) {
    let n = 0;
    for (const dialect of LEHCE) {
      const o = { dialect, schema: SEMA }, r = run(q, o), f = r.findings.filter(x => x.rule === kural && x.params.fix && x.params.fix.safe);
      if (!f.length) continue;
      const d = applyFixes(q, f, o); assert.ok(d.applied >= 1, `${dialect} ${q}`); n++;
      assert.deepEqual(kos(d.sql), kos(q), `${dialect}\n${q}\n→ ${d.sql}`);
      const s = run(d.sql, o); assert.equal(s.issues.length, 0, d.sql); assert.equal(s.findings.filter(x => x.rule === kural).length, 0, d.sql);
    }
    assert.ok(n >= 3, `${kural} en az üç lehçede düzeltilmeli (${n}): ${q}`);
  }
});
test('INSERT sütun listesi ve yıldız: hedefe aynı satırlar yazılır', () => {
  for (const [q, liste] of [['INSERT INTO arsiv SELECT id, musteri_id, tutar, durum, tarih FROM siparis', 'INSERT INTO arsiv (id, musteri_id, tutar, durum, tarih) SELECT id'], ['INSERT INTO arsiv SELECT * FROM siparis', 'INSERT INTO arsiv (id, musteri_id, tutar, durum, tarih) SELECT id, musteri_id, tutar, durum, tarih FROM'], ["INSERT INTO bolge VALUES (100, 'X'), (101, NULL)", 'INSERT INTO bolge (id, ad) VALUES']]) {
    const o = { dialect: 'tsql', schema: SEMA }, d = applyFixes(q, run(q, o).findings, o), hedef = /INTO (\w+)/.exec(q)[1]; assert.ok(d.sql.includes(liste), d.sql);
    const dene = x => { db.exec('BEGIN'); db.exec(x); const s = kos(`SELECT * FROM ${hedef}`); db.exec('ROLLBACK'); return s; }; assert.deepEqual(dene(d.sql), dene(q));
  }
});
test('emin olunmayan yerde "güvenli" denmez ya da öneri çıkmaz', () => {
  const fix = (q, kural, dialect = 'tsql', schema = '') => { const f = run(q, { dialect, schema }).findings.find(x => x.rule === kural); return f ? (f.params.fix ? (f.params.fix.safe ? 'güvenli' : 'göster') : 'yok') : 'bulgu yok'; };
  const J = ' LEFT JOIN musteri m ON m.bolge_id = s.id';
  assert.equal(fix(`SELECT s.id FROM siparis s${J}`, 'unusedJoin', 'tsql', SEMA), 'yok', 'anahtar değil: join satır çoğaltabilir');
  assert.equal(fix('SELECT s.id FROM siparis s LEFT JOIN musteri m ON m.id = s.musteri_id', 'unusedJoin'), 'yok', 'şema yok');
  assert.equal(fix('SELECT s.id FROM siparis s JOIN musteri m ON m.id = s.musteri_id', 'unusedJoin', 'tsql', SEMA), 'yok', 'INNER satır eler');
  assert.equal(fix('SELECT s.id FROM siparis s LEFT JOIN musteri m ON m.id = s.musteri_id OR m.id = 1', 'unusedJoin', 'tsql', SEMA), 'yok');
  assert.equal(fix('SELECT s.id FROM siparis s LEFT JOIN musteri m ON m.id = m.puan', 'unusedJoin', 'tsql', SEMA), 'yok', 'anahtar kendi sütununa eşit');
  assert.equal(fix('SELECT DISTINCT s.durum FROM siparis s GROUP BY s.durum, s.musteri_id', 'distinctGroupBy'), 'bulgu yok', 'DISTINCT burada satır azaltır');
  assert.equal(fix('SELECT s.id FROM siparis s WHERE YEAR(s.tarih) = 2026', 'nonSargable'), 'göster', 'tür bilinmiyor');
  assert.equal(fix('SELECT s.id FROM s WHERE YEAR(s.g) = 2026', 'nonSargable', 'tsql', 'CREATE TABLE s (id int, g varchar(10));'), 'yok', 'tarih metin olarak tutuluyor');
  assert.equal(fix('SELECT s.id FROM siparis s WHERE ISNULL(s.tutar, 2) = 1', 'nonSargable'), 'göster', 'bit sütunda 2, 1 olur');
  assert.equal(fix('SELECT s.id FROM siparis s WHERE ISNULL(s.tutar, 0.5) = 0.5', 'nonSargable'), 'yok');
  assert.equal(fix("SELECT s.id FROM siparis s WHERE LEFT(s.durum, 2) = 'A_'", 'nonSargable'), 'yok', 'LIKE joker karakteri');
  assert.equal(fix('SELECT s.id FROM siparis s WHERE s.musteri_id NOT IN (SELECT m.id FROM musteri m)', 'notInNull'), 'göster');
  assert.equal(fix('SELECT id FROM a UNION SELECT id FROM b', 'unionDistinct'), 'göster');
  assert.equal(fix('INSERT INTO siparis SELECT id, tutar FROM arsiv', 'insertNoColumns', 'tsql', SEMA), 'yok', 'sütun sayısı tutmuyor');
  assert.equal(fix('WITH a AS (DELETE FROM t RETURNING id) SELECT 1 AS x FROM b', 'unusedCte', 'postgres') === 'güvenli', false, 'silen CTE kaldırılmaz');
  assert.equal(fix("SELECT s.id FROM s WHERE CAST(s.g AS DATE) = DATE '2026-01-01'", 'nonSargable', 'oracle') === 'güvenli', false, 'Oracle DATE saat tutar');
  assert.equal(fix("SELECT s.id FROM s WHERE DATE(s.g) = '2026-01-01'", 'nonSargable', 'postgres', 'CREATE TABLE s (id int, g timestamptz);'), 'göster', 'saat dilimi');
  assert.equal(fix("SELECT d.id FROM d WHERE CONTAINS(d.metin, 'x') > 0", 'nonSargable', 'oracle'), 'bulgu yok', 'Oracle Text dizini');
});
test('gösterilen düzeltmeler okunur ve bulguyu kaldırır', () => {
  for (const [d, q, kural, bekle] of [
    ['tsql', 'SELECT s.id FROM siparis s WHERE s.m NOT IN (SELECT m.id FROM musteri m WHERE m.a = 1 OR m.b = 2)', 'notInNull', 'WHERE (m.a = 1 OR m.b = 2) AND m.id IS NOT NULL)'],
    ['postgres', 'SELECT s.id FROM siparis s WHERE s.m NOT IN (SELECT m.id FROM musteri m)', 'notInNull', 'FROM musteri m WHERE m.id IS NOT NULL)'],
    ['tsql', 'SELECT id FROM t WHERE a NOT IN (1, 2, NULL)', 'notInNull', 'a NOT IN (1, 2)'],
    ['tsql', 'SELECT a, b, SUM(c) AS t FROM x GROUP BY a', 'groupByMissing', 'GROUP BY a, b'],
    ['tsql', 'SELECT id FROM a UNION SELECT id FROM b', 'unionDistinct', 'UNION ALL SELECT'],
    ['tsql', "SELECT id FROM t WHERE LEFT(kod, 3) = 'ABC'", 'nonSargable', "kod LIKE 'ABC%'"],
    ['postgres', 'SELECT x.id FROM (SELECT id FROM t ORDER BY id) x', 'orderInSub', '(SELECT id FROM t) x'],
  ]) {
    const f = run(q, { dialect: d }).findings.find(x => x.rule === kural), fx = f && f.params.fix; assert.ok(fx && !fx.safe, `${kural}: ${q}`);
    const y = q.slice(0, fx.at[0]) + fx.to + q.slice(fx.at[0] + fx.from.length); assert.ok(y.includes(bekle), y);
    const r = run(y, { dialect: d }); assert.equal(r.issues.length, 0, y); assert.ok(!r.findings.some(x => x.rule === kural), y);
  }
});
test('adı olmayan ya da yinelenen sütunda yıldız açılmaz; saklı ad lehçesine göre yazılır', () => {
  const f = (q, dialect) => { const x = run(q, { dialect }).findings.find(y => y.rule === 'selectStar' && y.params.fix); return x ? x.params.fix.to : null; };
  assert.equal(f('SELECT q.a FROM (SELECT * FROM (SELECT a, COUNT(*) FROM t GROUP BY a) x) q', 'postgres'), null);
  assert.equal(f('SELECT q.a FROM (SELECT * FROM (SELECT a, b + 1 FROM t) x) q', 'tsql'), null);
  assert.equal(f('SELECT q.a FROM (SELECT * FROM (SELECT a, [order], [iki ad] FROM t) x) q', 'tsql'), 'a, [order], [iki ad]');
  assert.equal(f('SELECT q.a FROM (SELECT * FROM (SELECT a, "Iki Ad" FROM t) x) q', 'postgres'), null);
});
test('"Yine de uygula": tek öneri yazılır, yeri tutmuyorsa ya da sorgu bozulacaksa yazılmaz', () => {
  const q = "SELECT id FROM t WHERE a = NULL", f = run(q, { dialect: 'tsql' }).findings.find(x => x.rule === 'eqNull');
  assert.equal(applyRisky(q, f, { dialect: 'tsql' }), 'SELECT id FROM t WHERE a IS NULL');
  assert.equal(applyRisky('-- kaymış\n' + q, f), null);
  assert.equal(applyRisky(q, { params: { fix: { from: 'a = NULL', to: '((', at: [q.indexOf('a = NULL')] } } }, { dialect: 'tsql' }), null);
  assert.match(fixText({ del: true, to: '' }, 'tr'), /silinir/); assert.equal(fixText({ to: 'x' }, 'en'), 'x');
});
test('aynı sınav PostgreSQL\'de: önceki ve sonraki sorgu aynı satırları verir', t0 => {
  const pg = pgAc(); if (!pg) { t0.skip('yerel PostgreSQL yok'); return; }
  try {
    const sema = SEMA.replaceAll('datetime', 'timestamp'), tablo = ['bolge', 'musteri', 'siparis'];
    const yaz = v => (v == null ? 'NULL' : typeof v === 'number' ? v : `'${v}'`);
    pg.sor(sema + tablo.map(a => `INSERT INTO ${a} VALUES ${db.prepare(`SELECT * FROM ${a}`).all().map(r => `(${Object.values(r).map(yaz).join(',')})`).join(',')};`).join('\n'));
    const P = [...Q.filter(([, q]) => !/YEAR\(|NVL\(/.test(q)), ['nonSargable', "SELECT s.id FROM siparis s WHERE CAST(s.tarih AS date) = '2026-12-31'"], ['nonSargable', "SELECT s.id FROM siparis s WHERE s.tarih::date > '2026-01-15'"], ['nonSargable', "SELECT s.id FROM siparis s WHERE DATE(s.tarih) < DATE '2026-12-31'"], ['nonSargable', "SELECT m.id FROM musteri m WHERE SUBSTRING(m.ad, 1, 3) = 'ABC'"], ['nonSargable', "SELECT m.id FROM musteri m WHERE LEFT(m.ad, 2) = 'AB'"]];
    const say = x => { const r = pg.sor(x); assert.equal(typeof r, 'string', `${x}: ${r.hata}`); return r.split('\n').sort().join('\n'); };
    for (const [kural, q] of P) {
      const o = { dialect: 'postgres', schema: sema }, f = run(q, o).findings.filter(x => x.rule === kural && x.params.fix && x.params.fix.safe); assert.ok(f.length, q);
      const d = applyFixes(q, f, o); assert.ok(d.applied, q); assert.equal(say(d.sql), say(q), `${q}\n→ ${d.sql}`); assert.ok(say(q).length > 5, 'boş sonuçla sınanmaz: ' + q);
    }
  } finally { pg.kapat(); }
});
