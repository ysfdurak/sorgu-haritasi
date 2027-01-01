// 0.16.0: uyarının önemi sonuca etkisine göre. Yavaşlık dizine bağlı, bilinmeyen sütun yazım hatasına benziyorsa uyarı.
import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';
import { runProject } from '../web/js/project.js';
import { dizinOku } from '../web/js/analyze.js';
import { detectDialect } from '../web/js/lexer.js';

const f = (q, o = {}) => run(q, { dialect: 'tsql', ...o }).findings.map(x => `${x.rule}:${x.sev}`), P = (fs, o = {}) => runProject(Object.entries(fs).map(([name, sql]) => ({ name, sql })), { dialect: 'auto', ...o }).files;
const Q = "SELECT m.ad FROM dbo.m m WHERE UPPER(m.kod) = 'A'", T = 'CREATE TABLE dbo.m (id int, kod varchar(9), ad varchar(9)';

test('yavaşlık uyarısı: dizin bilinmiyorsa bilgi, dizinin ilk sütunuysa uyarı', () => {
  assert.ok(f(Q).includes('nonSargable:info')); assert.ok(f(Q, { schema: T + ');' }).includes('nonSargable:info'));
  for (const s of [T + ');\nCREATE INDEX ix ON dbo.m (kod);', T + ');\nCREATE UNIQUE NONCLUSTERED INDEX [ix] ON [dbo].[m] ([kod] ASC, [ad] ASC);', T + ', INDEX ix (kod));', T + ', KEY ix (kod, ad));', T + ');\nALTER TABLE dbo.m ADD CONSTRAINT u UNIQUE (kod);', 'TABLE_SCHEMA,TABLE_NAME,COLUMN_NAME,DATA_TYPE,IS_NULLABLE,IS_KEY,IS_INDEXED\ndbo,m,kod,varchar,YES,NO,YES\ndbo,m,ad,varchar,YES,NO,NO']) assert.ok(f(Q, { schema: s }).includes('nonSargable:mid'), s);
  // ikinci sütun, ifade dizini, açıklama satırı ve başka tablo sayılmaz
  for (const s of ['CREATE INDEX ix ON dbo.m (ad, kod);', '-- CREATE INDEX ix ON dbo.m (kod);', 'CREATE INDEX ix ON dbo.n (kod);']) assert.ok(f(Q, { schema: T + ');\n' + s }).includes('nonSargable:info'), s);
  assert.deepEqual(dizinOku('CREATE INDEX CONCURRENTLY IF NOT EXISTS ix ON ONLY s.t USING btree (a text_pattern_ops);\nCREATE INDEX ON t (b DESC);\nCREATE INDEX z ON k (ad(20))'), [['s.t', 'a'], ['t', 'b'], ['k', 'ad']]);
});
test('proje: başka dosyadaki dizin bilinir; yakın adlı sütun uyarı, ötekiler bilgi notu', () => {
  const F = P({ 'a.sql': T + ');', 'b.sql': 'CREATE INDEX ix ON [dbo].[m] ([kod] ASC)', 'c.sql': "SELECT m.ad FROM dbo.m m WHERE UPPER(m.kod) = 'A' AND UPPER(m.ad) = 'B'" });
  assert.deepEqual(F[2].findings.filter(x => x.rule === 'nonSargable').map(x => x.sev).sort(), ['info', 'mid']);
  const S = 'CREATE TABLE dbo.m (id int, musteri_kod int, adres1 int);', u = (c, o) => P({ 'a.sql': S, 'c.sql': `SELECT m.${c} FROM dbo.m m` }, o)[1].findings.filter(x => x.rule === 'unknownColumn').map(x => [x.sev, x.params.yakin || '']).join();
  assert.equal(u('musteri_kdo'), 'mid,musteri_kod'); assert.equal(u('bolge'), 'info,'); assert.equal(u('adres2'), 'info,'); assert.equal(u('musteri_kod'), '');
  assert.ok(f('SELECT m.bolge FROM dbo.m m', { schema: S }).includes('unknownColumn:mid'), 'şemayı kullanıcı verdiyse uyarıdır');
});
test('PostgreSQL: SELECT u FROM users u satırın tamamıdır', () => {
  assert.ok(!f('SELECT u AS kisi FROM users u', { dialect: 'postgres', schema: 'CREATE TABLE users (id int);' }).some(x => x.startsWith('unknownColumn')));
});
test("EXISTS: süzgeçsiz iç sorgu geçici tabloda ya da OR yanında bilerek yazılmıştır, tek başına uyarıdır", () => {
  const e = q => f(q).filter(x => x.startsWith('exists')).join();
  assert.equal(e('SELECT a FROM t WHERE EXISTS (SELECT 1 FROM #secilen)'), ''); assert.equal(e('SELECT a FROM t WHERE (NOT EXISTS (SELECT 1 FROM secilen) OR EXISTS (SELECT 1 FROM secilen s WHERE s.id = t.id))'), '');
  assert.equal(e('SELECT a FROM t WHERE NOT EXISTS (SELECT 1 FROM siparis s)'), 'existsUncorrelated:mid');
});
test('test ve kıyas klasöründe orta uyarı bilgi notudur; bütün proje örnekse değişmez', () => {
  const q = 'SELECT m.a, s.b FROM dbo.m m LEFT JOIN dbo.s s ON s.id = m.id WHERE s.c = 1', o = (n, ek = {}) => P({ [n]: q, ...ek }, { dialect: 'tsql' })[0].findings.find(x => x.rule === 'leftToInner').sev;
  assert.equal(o('benchmarks/a.sql', { 'is/b.sql': 'SELECT 1 AS a' }), 'info'); assert.equal(o('ornek/a.sql'), 'mid'); assert.equal(o('is/a.sql'), 'mid');
});
test('lehçe: soru numarası geçici tablo değildir; MODIFY COLUMN MySQL, MODIFY Oracle; dbo SQL Server', () => {
  const d = q => detectDialect(q);
  assert.equal(d('#5. soru\nSELECT AVG(a) FROM t;\n#6 soru\nSELECT b FROM t').scores.tsql, 0); assert.equal(d('SELECT a FROM #gecici').dialect, 'tsql');
  assert.equal(d("ALTER TABLE m\nADD soyad VARCHAR(50) NOT NULL AFTER ad,\nMODIFY COLUMN ad VARCHAR(55) DEFAULT ''").dialect, 'mysql'); assert.equal(d('ALTER TABLE m MODIFY ad VARCHAR2(50)').dialect, 'oracle');
  assert.equal(d('SELECT a FROM dbo.t').dialect, 'tsql');
});
test('ROWNUM <= 10000000 satır üretir, FOR UPDATE SKIP LOCKED sıradaki işi alır: sıra istemez', () => {
  const s = (q, dialect) => (run(q, { dialect }).findings.find(x => x.rule === 'topNoOrder') || { sev: '' }).sev;
  assert.notEqual(s('SELECT r.a FROM r1 r CROSS JOIN r2 q WHERE ROWNUM <= 10000000 ORDER BY r.a', 'oracle'), 'mid'); assert.equal(s('SELECT r.a FROM r1 r WHERE ROWNUM <= 10 ORDER BY r.a', 'oracle'), 'mid');
  assert.notEqual(s('SELECT id FROM is_kuyrugu WHERE durum = 1 LIMIT 5 FOR UPDATE SKIP LOCKED', 'postgres'), 'mid');
});
test('bilerek yazılmış eleme bilgi notudur, farkına varılmayan eleme uyarıdır', () => {
  const s = q => (run(q, { dialect: 'postgres' }).findings.find(x => x.rule === 'leftToInner') || { sev: '' }).sev, J = 'SELECT a.ad, COUNT(b.id) AS n FROM a LEFT JOIN b ON b.a_id = a.id ';
  assert.equal(s('SELECT a.ad FROM a LEFT JOIN b ON b.a_id = a.id WHERE NOT b.id IS NULL'), 'info'); assert.equal(s('SELECT a.ad FROM a LEFT JOIN b ON b.a_id = a.id WHERE COALESCE(b.n, 0) > 1'), 'info');
  assert.equal(s(J + 'GROUP BY a.ad HAVING COUNT(b.id) >= 1'), 'info'); assert.equal(s('SELECT a.ad FROM a LEFT JOIN b ON b.a_id = a.id WHERE b.tur = 3'), 'mid');
});
test('okunmayan CTE ve LEFT JOIN sonucu değiştirmez: bilgi notu', () => {
  assert.ok(f('WITH k AS (SELECT a FROM t) SELECT b FROM u').includes('unusedCte:info')); assert.ok(f('SELECT s.id FROM dbo.siparis s LEFT JOIN dbo.m t ON t.id = s.m_id').includes('unusedJoin:info'));
});
test('metin SQL sanılmaz; şablon döngüsündeki değer NULL değildir; aralık işlevi metin işlevi değildir', () => {
  assert.ok(!f('Read → SELECT\nUpdate → UPDATE\nDelete → DELETE').some(x => x.startsWith('dmlNoWhere'))); assert.ok(f('UPDATE dbo.siparis SET durum = 0').includes('dmlNoWhere:high'));
  const j = '{% for p in range(1, 3) %}\nSELECT SUM(CASE WHEN t.sira = {{ p }} THEN 1 ELSE 0 END) AS p{{ p }} FROM t;\n{% endfor %}'; assert.ok(!f(j, { dialect: 'postgres' }).some(x => x.startsWith('eqNull')));
  assert.ok(!f('SELECT l.id FROM l WHERE lower(l.txid_range) = 5', { dialect: 'postgres', schema: 'CREATE TABLE l (id int, txid_range numrange);\nCREATE INDEX i ON l (txid_range);' }).some(x => x.startsWith('nonSargable')));
});
test('ifade dizini: LOWER(ad) dizini varsa LOWER(ad) süzgeci yavaş değildir', () => {
  const n = s => f("SELECT a FROM m WHERE LOWER(ad) = 'x'", { dialect: 'postgres', schema: 'CREATE TABLE m (a int, ad text);\nCREATE INDEX j ON m (ad);\n' + s }).filter(x => x.startsWith('nonSargable')).join();
  assert.equal(n('CREATE INDEX i ON m (LOWER(ad));'), ''); assert.equal(n(''), 'nonSargable:mid'); assert.equal(n('CREATE INDEX i ON m (UPPER(ad));'), 'nonSargable:mid');
});
test('tablonun kendi kimliğiyle gruplama bilgi notudur; COUNT(*) yanında COUNT(sütun) bilerektir; ClickHouse any() toplamadır', () => {
  const Q = (s, g) => f(`SELECT ${s}, SUM(i.t) AS n FROM customer c JOIN invoice i ON i.customer_id = c.customer_id GROUP BY ${g}`, { dialect: 'postgres' }).filter(x => x.startsWith('groupBy')).join();
  assert.equal(Q('c.customer_id, c.ad', 'c.customer_id'), 'groupByMissing:info'); assert.equal(Q('c.ad', 'i.customer_id'), 'groupByMissing:high');
  const S = { dialect: 'snowflake', schema: 'CREATE TABLE m (tip varchar(3))' }; assert.ok(!f('SELECT COUNT(*) - COUNT(tip) AS n FROM m', S).some(x => x.startsWith('countColumn'))); assert.ok(f('SELECT COUNT(tip) AS n FROM m', S).includes('countColumn:mid'));
  assert.ok(!f('SELECT s, any(p) AS p, countIf(a = 1) AS n FROM e GROUP BY s', { dialect: 'postgres' }).some(x => x.startsWith('groupBy')));
});
test('MERGE … ON m.x = (SELECT … WHERE ad = b.ad) iki tabloyu bağlar', () => {
  const M = on => f(`MERGE dbo.m m USING #b b ON ${on} WHEN MATCHED THEN UPDATE SET x = b.x;`).filter(x => x.startsWith('cartesian')).join();
  assert.equal(M('m.etki = (SELECT e.id FROM dbo.etki e WHERE e.ad = b.ad)'), ''); assert.equal(M('m.etki = (SELECT e.id FROM dbo.etki e WHERE e.ad = 1)'), M('m.etki = 3'));
});
test('bir tabloda üçten çok bilinmeyen sütun şemanın eskiliğidir; önek farkı yazım hatası değildir', () => {
  const u = c => P({ 'a.sql': 'CREATE TABLE part (partkey int, comment text, name text, brand text);', 'c.sql': `SELECT ${c} FROM part` })[1].findings.filter(x => x.rule === 'unknownColumn').map(x => x.sev).join();
  assert.equal(u('p_comment'), 'info'); assert.equal(u('coment, nmae, brnad, partky'), 'info,info,info,info'); assert.equal(u('coment'), 'mid');
});
test('yeni desenler kötü girdide kilitlenmez', () => {
  const t0 = Date.now(), c = ('--' + '-'.repeat(300) + '\n').repeat(10);
  run("SELECT c.s INTO v FROM c WHERE c.t = 1 LIMIT 1;\n" + c + 'x', { dialect: 'postgres' }); dizinOku('CREATE INDEX i ON t (' + ' '.repeat(20000) + 'x'); dizinOku('CREATE INDEX ' + 'a.'.repeat(5000)); dizinOku('CREATE INDEX i ON t ' + '('.repeat(16000));
  assert.ok(Date.now() - t0 < 3000, `${Date.now() - t0} ms`);
});
const K = (q, r, o) => f(q, o).filter(x => x.startsWith(r)).join();
test('yersiz yüksek uyarılar: kimlikle bağlanan tablo, tek satırlık geçici tablo, UPDATE … FROM adımı, ClickHouse TTL, dbt şablonu', () => {
  const c = "SELECT c.id, c.ad, SUM(o.t) AS s FROM musteri c LEFT JOIN siparis o ON o.musteri_id = c.id GROUP BY c.id, c.ad";
  assert.equal(K(c, 'fanOut', { schema: 'CREATE TABLE musteri (id int, ad text, email text UNIQUE);' }), ''); assert.equal(K(c, 'fanOut', { schema: 'CREATE TABLE musteri (id int, dil int, ad text, PRIMARY KEY (id, dil));' }), 'fanOut:high');
  const t = ic => `CREATE TEMP TABLE cc AS (SELECT ${ic} FROM sp);\nSELECT p.ad, COUNT(p.ad) AS o FROM p, cc WHERE p.rn = 2 GROUP BY p.ad;`, pg = { dialect: 'postgres' };
  assert.equal(K(t('COUNT(DISTINCT x) AS n'), 'cartesian', pg), ''); assert.equal(K(t('x AS n'), 'cartesian', pg), 'cartesianComma:high');
  const u = w => `CREATE FUNCTION pg.bitir(run_id uuid) RETURNS void LANGUAGE sql AS $$\nWITH t AS (SELECT x.a FROM x),\ns AS (UPDATE pg.st SET d = 1 FROM t WHERE ${w} RETURNING pg.st.*)\nSELECT s.d FROM s $$;`;
  assert.equal(K(u('pg.st.run_id = bitir.run_id'), 'cartesian', pg), 'cartesianComma:info'); assert.equal(K(u('pg.st.tur = 3'), 'cartesian', pg), 'cartesianComma:mid');
  assert.equal(K('CREATE TABLE t (a UInt8) ENGINE = MergeTree ORDER BY a TTL d + INTERVAL 30 DAY DELETE SETTINGS index_granularity = 8192;', 'dmlNoWhere', pg), '');
  const d = q => P({ 'models/m.sql': q })[0].findings.filter(x => x.rule === 'eqNull').length;
  assert.equal(d("SELECT a, {{ adapter.quote('m') }} = 1 AS m FROM {{ ref('t') }}"), 0); assert.equal(d("SELECT a FROM {{ ref('t') }} WHERE a = NULL"), 1);
});
