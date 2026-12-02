// Sorgu Haritası çekirdek testleri: okuma, köken, kurallar, dayanıklılık, hız ve kaçışlama.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, outputsOf, mainStatement, serialize, hydrate, traceDown } from '../web/js/core.js';
import { detectDialect } from '../web/js/lexer.js';
import { docMarkdown } from '../web/js/docgen.js';
import { sqlHtml } from '../web/js/sqlview.js';
import { layoutStmt, mapSvg } from '../web/js/map.js';
import { sampleSql } from '../web/js/sample.js';
import { findingText } from '../web/js/i18n.js';
import { CORPUS } from './corpus.mjs';

const rules = r => r.findings.map(f => f.rule).sort();

test('altı diyalektte 43 sorgu: tablolar, çıktı sütunları ve köken beklentiyle tutar', () => {
  assert.ok(CORPUS.length >= 40);
  for (const d of ['tsql', 'postgres', 'mysql', 'oracle', 'bigquery', 'sqlite']) assert.ok(CORPUS.some(c => c.d === d), d);
  let linCount = 0;
  CORPUS.forEach((c, i) => {
    const r = run(c.sql, { dialect: c.d });
    const si = c.stmt ?? mainStatement(r);
    const st = r.statements[si];
    const tables = st.nodes.map(id => r.nodes.get(id)).filter(n => n.kind === 'table').map(n => n.name.toLowerCase()).sort();
    assert.deepEqual(tables, c.tables, `#${i} tablolar`);
    const outs = outputsOf(r, si);
    assert.deepEqual(outs.map(o => o.name), c.cols, `#${i} sütunlar`);
    for (const [k, v] of Object.entries(c.lin || {})) {
      linCount++;
      const o = outs.find(x => x.name === k);
      const got = [...new Set(o.sources.filter(s => !s.rows).map(s => `${s.table}.${s.column}`.toLowerCase()))].sort();
      assert.deepEqual(got, v, `#${i} köken ${k}`);
    }
  });
  assert.ok(linCount >= 20, 'en az 20 köken beklentisi');
});

const CASES = [
  // [ad, sql, beklenen kurallar, diyalekt]
  ['koşulsuz join', 'SELECT a.x, b.y FROM a JOIN b ON a.id = 5', ['cartesianJoin']],
  ['virgüllü FROM bağlanmamış', 'SELECT a.x, b.y FROM a, b WHERE a.k = 1', ['cartesianComma']],
  ['virgüllü FROM bağlı', 'SELECT a.x, b.y FROM a, b WHERE a.k = b.k', []],
  ['tek satırlık alt sorgu bilerek çarpılır', 'SELECT a.x, m.mx FROM a, (SELECT MAX(t) mx FROM b) m', []],
  ['LEFT JOIN WHERE ile INNER olur', "SELECT a.x, b.y FROM a LEFT JOIN b ON b.id = a.id WHERE b.seg = 'K'", ['leftToInner']],
  ['LEFT JOIN anti-join kalıbı', 'SELECT a.x FROM a LEFT JOIN b ON b.id = a.id WHERE b.id IS NULL', []],
  ['LEFT JOIN koşulu ON içinde', "SELECT a.x, b.y FROM a LEFT JOIN b ON b.id = a.id AND b.seg = 'K'", []],
  ['LEFT JOIN OR ... IS NULL korur', "SELECT a.x, b.y FROM a LEFT JOIN b ON b.id = a.id WHERE (b.seg = 'K' OR b.seg IS NULL)", []],
  ['NOT IN alt sorgu', 'SELECT x FROM a WHERE id NOT IN (SELECT aid FROM b)', ['notInNull']],
  ['NOT IN alt sorgu NULL süzülmüş', 'SELECT x FROM a WHERE id NOT IN (SELECT aid FROM b WHERE aid IS NOT NULL)', []],
  ['NOT IN sabit liste', 'SELECT x FROM a WHERE id NOT IN (1, 2)', []],
  ['= NULL', 'SELECT x FROM a WHERE y = NULL', ['eqNull']],
  ['GROUP BY eksik', 'SELECT a.k, a.ad, SUM(a.t) FROM a GROUP BY a.k', ['groupByMissing']],
  ['GROUP BY tam', 'SELECT a.k, UPPER(a.k) u, SUM(a.t) FROM a GROUP BY a.k', []],
  ['GROUP BY sıra numarası', 'SELECT a.k, SUM(a.t) FROM a GROUP BY 1', []],
  ['GROUP BY takma ad', 'SELECT YEAR(a.t) yil, COUNT(*) FROM a GROUP BY yil', [], 'mysql'],
  ['join koşulunda dönüşüm', 'SELECT a.x, b.y FROM a JOIN b ON CAST(a.id AS varchar(10)) = b.code', ['joinFunc']],
  ['join koşulunda OR', 'SELECT a.x, b.y FROM a JOIN b ON a.id = b.id OR a.kod = b.kod', ['joinOr']],
  ['WHERE YEAR()', 'SELECT x FROM s WHERE YEAR(s.tarih) = 2024', ['nonSargable']],
  ['WHERE aralık koşulu', "SELECT x FROM s WHERE s.tarih >= '2024-01-01' AND s.tarih < '2025-01-01'", []],
  ['baştan % LIKE', "SELECT x FROM s WHERE s.ad LIKE '%masa'", ['leadingWildcard']],
  ['BETWEEN saatli sütun', "SELECT x FROM s WHERE s.kayit_zamani BETWEEN '2024-01-01' AND '2024-01-31'", ['betweenDate']],
  ['BETWEEN yalnız gün sütunu', "SELECT x FROM s WHERE s.gun BETWEEN '2024-01-01' AND '2024-01-31'", []],
  ['DISTINCT + join', 'SELECT DISTINCT a.x, b.y FROM a JOIN b ON a.id = b.id', ['distinctJoin']],
  ['DISTINCT ON + join', 'SELECT DISTINCT ON (a.id) a.id, b.y FROM a JOIN b ON a.id = b.aid ORDER BY a.id, b.t', [], 'postgres'],
  ['kullanılmayan LEFT JOIN', 'SELECT a.x FROM a LEFT JOIN b ON a.id = b.id', ['unusedJoin']],
  ['kullanılan LEFT JOIN', 'SELECT a.x, b.y FROM a LEFT JOIN b ON a.id = b.id', []],
  ['NOLOCK', 'SELECT a.x FROM a WITH (NOLOCK)', ['nolock']],
  ['READ UNCOMMITTED', 'SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;\nSELECT a.x FROM a', ['nolock']],
  ['TOP sırasız', 'SELECT TOP 10 x FROM a', ['topNoOrder']],
  ['TOP sıralı', 'SELECT TOP 10 x FROM a ORDER BY x', []],
  ['EXISTS içinde TOP', 'SELECT x FROM a WHERE EXISTS (SELECT TOP 1 * FROM b WHERE b.id = a.id)', []],
  ['view içinde SELECT *', 'CREATE VIEW v AS SELECT * FROM a', ['selectStar']],
  ['INSERT SELECT *', 'INSERT INTO t SELECT * FROM a', ['selectStarInsert']],
  ['CTE içinde etkisiz ORDER BY', 'WITH c AS (SELECT TOP 100 PERCENT x FROM a ORDER BY x) SELECT x FROM c', ['orderInSub']],
  ['WHERE siz DELETE', 'DELETE FROM a', ['dmlNoWhere']],
  ['WHERE li DELETE', 'DELETE FROM a WHERE id = 1', []],
  ['WHERE siz UPDATE', "UPDATE a SET durum = 'X'", ['dmlNoWhere']],
  ['kullanılmayan CTE', 'WITH c AS (SELECT 1 x) SELECT y FROM a', ['unusedCte']],
  ['UNION ALL değil', 'SELECT x FROM a UNION SELECT x FROM b', ['unionDistinct']],
  ['belirsiz sütun', 'SELECT x, y FROM a JOIN b ON a.id = b.id', ['ambiguousCol']],
  ['Oracle (+)', 'SELECT a.x FROM a, b WHERE a.id = b.id(+)', ['oldOuterJoin'], 'oracle'],
  ['LATERAL ON true', 'SELECT u.id, l.t FROM users u LEFT JOIN LATERAL (SELECT max(e.ts) t FROM events e WHERE e.uid = u.id) l ON true', [], 'postgres'],
  ['BigQuery virgüllü UNNEST', 'SELECT u.id, i.sku FROM `p.d.users` u, UNNEST(u.cart) AS i', [], 'bigquery'],
  // 0.4.0: 9 yeni kural
  ['sıfıra bölme (toplam)', 'SELECT b, SUM(t) / SUM(a) AS birim FROM s GROUP BY b', ['divZero']],
  ['sıfıra bölme NULLIF ile', 'SELECT b, SUM(t) / NULLIF(SUM(a), 0) AS birim FROM s GROUP BY b', []],
  ['sıfıra bölme CASE ile', 'SELECT CASE WHEN SUM(a) = 0 THEN 0 ELSE SUM(t) / SUM(a) END x FROM s', []],
  ['sıfıra bölme BigQuery IF ile', 'SELECT IF(SUM(a) = 0, 0, SUM(t) / SUM(a)) x FROM `p.d.s`', [], 'bigquery'],
  ['sıfıra bölme MySQL hata vermez', 'SELECT SUM(t) / SUM(a) x FROM s', [], 'mysql'],
  ['gruplu COUNT(*) payda (sıfır değil; t tamsayıysa kesilir: bilgi)', 'SELECT b, SUM(t) / COUNT(*) ort FROM s GROUP BY b', ['intDivision']],
  ['tamsayı bölmesi oran', 'SELECT 100 * SUM(CASE WHEN iade = 1 THEN 1 ELSE 0 END) / COUNT(*) AS yuzde FROM s', ['intDivision']],
  ['tamsayı bölmesi 1.0 ile', 'SELECT 1.0 * SUM(CASE WHEN iade = 1 THEN 1 ELSE 0 END) / COUNT(*) AS oran FROM s', []],
  ['tamsayı bölmesi Oracle gerçek bölme', 'SELECT COUNT(a) / COUNT(*) FROM s', [], 'oracle'],
  ['NULL birleştirme +', "SELECT ad + ' ' + ikinci_ad + ' ' + soyad AS tam FROM m", ['nullConcat']],
  ['NULL birleştirme korunmuş', "SELECT ISNULL(ad, '') + ' ' + ISNULL(soyad, '') AS tam FROM m", []],
  ['sayı toplama birleştirme değil', 'SELECT tutar + kdv AS toplam FROM m', []],
  ['NULL birleştirme ||', "SELECT ad || ' ' || soyad AS tam FROM m", ['nullConcat'], 'postgres'],
  ['LAST_VALUE çerçevesiz', 'SELECT LAST_VALUE(t) OVER (PARTITION BY b ORDER BY d) son FROM s', ['lastValueFrame']],
  ['LAST_VALUE çerçeveli', 'SELECT LAST_VALUE(t) OVER (PARTITION BY b ORDER BY d ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) son FROM s', []],
  ['AND/OR önceliği', "SELECT x FROM s WHERE durum = 1 OR durum = 2 AND bolge = 'Ege'", ['andOrPrecedence']],
  ['AND/OR parantezli', "SELECT x FROM s WHERE (durum = 1 OR durum = 2) AND bolge = 'Ege'", []],
  ['AND/OR bilinçli iki grup', 'SELECT x FROM s WHERE a = 1 AND b = 2 OR c = 3 AND d = 4', []],
  ['COUNT(sütun)', 'SELECT COUNT(tel) AS musteri_sayisi FROM m', ['countColumn']],
  ['COUNT(anahtar)', 'SELECT COUNT(MusteriId) FROM m', []],
  ['COUNT dış join tarafı', 'SELECT m.id, COUNT(s.tutar) FROM m LEFT JOIN s ON s.mid = m.id GROUP BY m.id', []],
  ['DISTINCT + GROUP BY', 'SELECT DISTINCT bolge, SUM(t) t FROM s GROUP BY bolge', ['distinctGroupBy']],
  ['ORDER BY sıra no', 'SELECT ad, tutar FROM s ORDER BY 2 DESC', ['orderByOrdinal']],
  ['ORDER BY ad', 'SELECT ad, tutar FROM s ORDER BY tutar DESC', []],
  ['FORMAT GROUP BY', "SELECT FORMAT(t, 'yyyy-MM') ay, SUM(x) x FROM s GROUP BY FORMAT(t, 'yyyy-MM')", ['formatSlow']],
  ['FORMAT WHERE', "SELECT x FROM s WHERE FORMAT(t, 'yyyy') = '2026'", ['formatSlow', 'nonSargable']],
  ['FORMAT seçimde', "SELECT FORMAT(x, 'N2') f FROM s", []]
];
test('her kural için bulmalı ve bulmamalı örnekleri', () => {
  for (const [name, sql, want, d] of CASES) {
    const r = run(sql, { dialect: d || 'tsql' });
    assert.deepEqual(rules(r), [...want].sort(), name);
    for (const f of r.findings) { const tx = findingText(f, 'tr'); assert.ok(tx.title && tx.why && tx.fix, name + ' metin'); const en = findingText(f, 'en'); assert.ok(en.title && en.why && en.fix); }
  }
  const all = new Set(CASES.flatMap(c => c[2]));
  for (const rule of ['cartesianJoin', 'cartesianComma', 'leftToInner', 'notInNull', 'eqNull', 'groupByMissing', 'joinFunc', 'joinOr', 'nonSargable', 'betweenDate', 'distinctJoin', 'unusedJoin', 'nolock', 'topNoOrder', 'selectStar', 'selectStarInsert', 'orderInSub', 'dmlNoWhere', 'unusedCte', 'unionDistinct', 'ambiguousCol', 'oldOuterJoin', 'leadingWildcard', 'divZero', 'intDivision', 'nullConcat', 'lastValueFrame', 'andOrPrecedence', 'countColumn', 'distinctGroupBy', 'orderByOrdinal', 'formatSlow']) assert.ok(all.has(rule), 'örneği olmayan kural: ' + rule);
});

test('örnek sorgu: özet ve bilerek konan tuzaklar', () => {
  for (const lang of ['tr', 'en']) {
    const r = run(sampleSql(lang));
    assert.equal(r.dialect, 'tsql');
    const s = r.stats[0];
    assert.deepEqual([s.tables, s.ctes, s.cols], [6, 4, 8]);
    assert.deepEqual(rules(r), ['betweenDate', 'leftToInner', 'nolock', 'nonSargable', 'orderInSub', 'unusedCte', 'unusedJoin']);
    assert.equal(r.findings[0].rule, 'leftToInner', 'yüksek bulgu önce');
  }
});

test('şema verilince SELECT * ve tablo adı yazılmamış sütun çözülür', () => {
  const schema = 'CREATE TABLE siparis (id INT, musteri_id INT, tutar DECIMAL(12,2));\nCREATE TABLE musteri (id INT, ad NVARCHAR(50));';
  const r = run('SELECT ad, tutar FROM siparis s JOIN musteri m ON m.id = s.musteri_id', { schema });
  const outs = outputsOf(r, 0);
  assert.deepEqual(outs.map(o => o.sources.map(x => x.table + '.' + x.column)), [['musteri.ad'], ['siparis.tutar']]);
  assert.deepEqual(rules(r), []);
  const r2 = run('SELECT * FROM siparis', { schema: 'TABLE_NAME,COLUMN_NAME\nsiparis,id\nsiparis,tutar' });
  assert.deepEqual(outputsOf(r2, 0).map(o => o.name), ['id', 'tutar']);
});

test('etki: kaynak sütunun değer ve koşul olarak kullanıldığı yerler', () => {
  const r = run(sampleSql());
  const t = r.statements[0].nodes.map(id => r.nodes.get(id)).find(n => n.name === 'wms.toplama_gorevi');
  const key = t.cols.get('bitis_zamani');
  const down = traceDown(r, key);
  const names = down.finals.map(k => r.cols.get(k).name).sort();
  assert.deepEqual(names, ['gun', 'gunluk_sira', 'saatlik_verim']);
  assert.ok(down.conds.some(u => u.role === 'WHERE'));
});

test('serileştir ve geri yükle: köken aynı kalır', () => {
  const r = run(sampleSql());
  const h = hydrate(JSON.parse(JSON.stringify(serialize(r))));
  assert.deepEqual(outputsOf(h, 0), outputsOf(r, 0));
});

test('diyalekt tahmini', () => {
  assert.equal(detectDialect('SELECT TOP 5 [Ad] FROM dbo.t WITH (NOLOCK)').dialect, 'tsql');
  assert.equal(detectDialect("SELECT x::date, y ILIKE '%a%' FROM t").dialect, 'postgres');
  assert.equal(detectDialect('SELECT `a` FROM `t` WHERE IFNULL(b, 0) > 0 LIMIT 5, 10').dialect, 'mysql');
  assert.equal(detectDialect('SELECT NVL(a, 0) FROM dual WHERE ROWNUM < 5').dialect, 'oracle');
  assert.equal(detectDialect('SELECT SAFE_CAST(a AS INT64) FROM `p.d.t`, UNNEST(x)').dialect, 'bigquery');
  assert.equal(detectDialect("SELECT strftime('%Y', t) FROM x").dialect, 'sqlite');
});

// Tohumlu rastgele sayı: her çalıştırmada aynı bozulmalar
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
test('dayanıklılık: bozulmuş 1000 sorguda çökme yok', () => {
  const R = rng(2026);
  const bases = [sampleSql(), ...CORPUS.map(c => c.sql)];
  const junk = ['(', ')', ',', "'", '"', '`', '[', ']', '--', '/*', 'SELECT', 'FROM', 'JOIN', 'ON', 'CASE', 'END', 'WITH', '.', '*', ';', 'OVER (', 'IN (', '$$', 'GO\n'];
  const dialects = ['tsql', 'postgres', 'mysql', 'oracle', 'bigquery', 'sqlite', 'auto'];
  for (let i = 0; i < 1000; i++) {
    let s = bases[Math.floor(R() * bases.length)];
    const ops = 1 + Math.floor(R() * 4);
    for (let k = 0; k < ops; k++) {
      const p = Math.floor(R() * s.length), q = Math.min(s.length, p + Math.floor(R() * 40));
      const m = R();
      if (m < .3) s = s.slice(0, p);
      else if (m < .6) s = s.slice(0, p) + s.slice(q);
      else s = s.slice(0, p) + junk[Math.floor(R() * junk.length)] + s.slice(p);
    }
    const d = dialects[i % dialects.length];
    try { const r = run(s, { dialect: d }); docMarkdown(serialize(r) && hydrate(JSON.parse(JSON.stringify(serialize(r)))), 'tr'); }
    catch (e) { assert.fail(`#${i} (${d}) çöktü: ${e.stack}\n---\n${s.slice(0, 400)}`); }
  }
});

test('hız: 2.000 satırlık betik 1 saniyenin altında', () => {
  const parts = []; let lines = 0, i = 0;
  const tsql = [sampleSql(), ...CORPUS.filter(c => c.d === 'tsql').map(c => c.sql)];
  while (lines < 2000) { const q = tsql[i++ % tsql.length]; parts.push(q + ';\nGO'); lines += q.split('\n').length + 1; }
  const sql = parts.join('\n');
  const t0 = performance.now(); const r = run(sql, { dialect: 'tsql' }); const ms = performance.now() - t0;
  assert.ok(r.statements.length > 50);
  assert.ok(ms < 1000, `süre ${Math.round(ms)} ms`);
});

test('kaçışlama: adlara yerleştirilmiş HTML hiçbir çıktıda çalışmaz', () => {
  const evil = 'SELECT [<img src=x onerror=alert(1)>].[a"b<script>] AS [</td><svg onload=alert(2)>], \'<b>x</b>\' AS t FROM [<iframe>] [<img src=x onerror=alert(1)>] LEFT JOIN [x|y`z] q ON q.[id<] = 1 WHERE q.k = \'<script>\'';
  const r = run(evil, { dialect: 'tsql' });
  const data = hydrate(JSON.parse(JSON.stringify(serialize(r))));
  const md = docMarkdown(data, 'tr');
  assert.ok(!/<(img|script|svg|iframe|b|\/td)/i.test(md), 'Markdown içinde ham etiket var');
  const html = sqlHtml(evil, 'tsql');
  assert.ok(!/<(img|script|svg|iframe|b)[\s>]/i.test(html), 'SQL görünümünde ham etiket var');
  const L = layoutStmt(data, 0);
  const svg = mapSvg(L, { label: n => ({ name: n.name || 'x', sub: n.kind }), standalone: true, title: '<script>' });
  assert.ok(!/<(img|script|iframe)[\s>]/i.test(svg.replace(/<style>[\s\S]*?<\/style>/, '')), 'SVG içinde ham etiket var');
  for (const f of r.findings) for (const lang of ['tr', 'en']) assert.equal(typeof findingText(f, lang).title, 'string');
});
