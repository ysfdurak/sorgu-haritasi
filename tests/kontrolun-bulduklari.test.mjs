// 27 Aralık 2026, sürekli kontrolün ilk koşusu: yayındaki sürümün de yanlış yaptığı girdiler.
// Beklenenler yazımın anlamından elle çıkarıldı; sorguların tablo ve birleşimleri sqlglot, SQLite ve PostgreSQL ile ayrıca doğrulandı.
import './_ortak.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, outputsOf } from '../web/js/core.js';
import { runProject } from '../web/js/project.js';
import { diffQueries } from '../web/js/diff.js';
import { riskText, issueList } from '../web/js/docgen.js';
import { layoutStmt, mapSvg } from '../web/js/map.js';

const kural = r => r.findings.map(f => f.rule);
const tablo = r => [...r.nodes.values()].filter(n => n.kind === 'table').map(n => n.name).sort();

test('Özyinelemeli CTE: kendine bağın koşulu haritada, "kullanılmayan join" denmez', () => {
  const sql = 'WITH RECURSIVE agac AS (\n  SELECT k.id, k.ust_id FROM magaza k WHERE k.ust_id IS NULL\n  UNION ALL\n  SELECT c.id, c.ust_id FROM magaza c JOIN agac g ON g.id = c.ust_id\n)\nSELECT t.id FROM agac t';
  for (const dialect of ['postgres', 'mysql', 'sqlite', 'snowflake', 'bigquery', 'databricks']) {
    const r = run(sql, { dialect }), oz = r.edges.filter(e => e.from === e.to);
    assert.deepEqual(oz.map(e => [r.nodes.get(e.from).name, e.conds]), [['agac', ['g.id = c.ust_id']]], dialect);
    assert.deepEqual(kural(r), [], dialect);
    // Halka yerleşimi bozmaz: tablo solda, CTE ortada, sonuç sağda; çizimde sayı olmayan konum yok
    const L = layoutStmt(r, 0), x = k => L.box.get([...r.nodes.values()].find(n => n.kind === k).id).x;
    assert.ok(x('table') < x('cte') && x('cte') < x('result'));
    assert.doesNotMatch(mapSvg(L, { standalone: true, label: n => ({ name: n.name || '', sub: n.kind }) }), /NaN|undefined/);
  }
  // Gerçekten kullanılmayan bağ yine söylenir
  assert.deepEqual(kural(run('SELECT s.id FROM satis s LEFT JOIN urun u ON u.id = s.urun_id', { dialect: 'postgres' })), ['unusedJoin']);
});

test('SQL Server: tek satırda "<" ile ">" arasındaki virgüller şablon parametresi sanılmaz', () => {
  const r = run("SELECT s.a, s.b, s.c, SUM(s.x) AS t FROM satis s WHERE s.x < 5 GROUP BY s.a, s.b, s.c HAVING SUM(s.x) > 10", { dialect: 'tsql' });
  assert.deepEqual([tablo(r), kural(r), r.issues.length], [['satis'], [], 0]);
  assert.ok(run("SELECT s.a FROM satis s WHERE s.t < '2026' AND EXISTS (SELECT 1 FROM iade i WHERE i.k = s.k AND i.a IN (1, 2, 3) AND i.x > 1)", { dialect: 'tsql' }).findings.every(f => f.rule !== 'groupByMissing'));
  // SSMS şablonu okunmaya devam eder
  assert.deepEqual(tablo(run('SELECT * FROM <schema_name, sysname, dbo>.<table_name, sysname, Musteri> WHERE <column, sysname, id> = 1', { dialect: 'tsql' })), ['dbo.Musteri']);
  assert.deepEqual(tablo(run('CREATE PROCEDURE p\n @p1 <Datatype_For_Param1, , int> = <Default_Value_For_Param1, , 0>\nAS\nSELECT a FROM t', { dialect: 'tsql' })), ['t']);
});

test('Kapanmayan kesme işareti söylenir; içindeki tablo sessizce kaybolmaz', () => {
  const r = run("SELECT s.id\nFROM satis s\nWHERE s.durum = 'acik\n  AND 1 = 1;\nSELECT * FROM urun", { dialect: 'postgres' });
  assert.deepEqual(r.issues.map(i => [i.code, i.line]), [['expected', 3]]);
  for (const [d, q] of [['postgres', "SELECT 'it''s' AS a FROM t"], ['mysql', "SELECT 'it\\'s' AS a FROM t"], ['oracle', "SELECT q'[it's]' AS a FROM t"], ['postgres', "SELECT $$it's$$ AS a FROM t"]]) assert.deepEqual(run(q, { dialect: d }).issues, [], q);
});

test('ORDER BY çıktı adıyla: AS yazılmasa da hangi sütun olduğu bellidir', () => {
  const s = son => run(`SELECT s.id, s.tutar, u.ad FROM satis s JOIN urun u ON u.id = s.urun_id ${son}`, { dialect: 'postgres' });
  assert.deepEqual(kural(s('ORDER BY tutar')), []);
  for (const son of ['ORDER BY tutar + 1', 'ORDER BY ABS(tutar)']) assert.ok(kural(s(son)).includes('ambiguousCol'), `${son}: ifadenin içinde çıktı adı geçmez (PostgreSQL: "is ambiguous")`);
  assert.ok(kural(run('SELECT s.tutar FROM satis s JOIN urun u ON u.id = s.urun_id ORDER BY tutar', { dialect: 'sqlite' })).includes('ambiguousCol'), 'SQLite çıplak adda da "ambiguous column name" der');
  assert.ok(kural(s('WHERE tutar > 5')).includes('ambiguousCol'), 'WHERE çıktı adını görmez');
  assert.ok(kural(run('SELECT s.id, u.id FROM satis s JOIN urun u ON u.id = s.urun_id ORDER BY id', { dialect: 'postgres' })).includes('ambiguousCol'), 'aynı ad iki kez seçilmişse belirsizdir');
});

test('BigQuery: sütunu tırnağa almak değişiklik değildir; tablo adında harf farkı değişikliktir', () => {
  const ayni = (a, b) => diffQueries(a, b, { dialect: 'bigquery' }).same;
  assert.equal(ayni('SELECT u.id FROM `p.d.t` u', 'SELECT u.`id` FROM `p.d.t` u'), true);
  assert.equal(ayni('SELECT u.id FROM `p.d.T` u', 'SELECT u.id FROM `p.d.t` u'), false);
});

test('Kapanmayan parantez: "Risk bulunmadı" denmez, eksik işaret iki dilde yazılır', () => {
  const r = run('SELECT z.id FROM kalem z;\nSELECT s.id FROM satis s WHERE s.x IN (SELECT k.id FROM sevk k', { dialect: 'postgres' });
  assert.equal(issueList(r, 'tr').length, 1); assert.match(issueList(r, 'tr')[0].label, /\)/);
  assert.match(riskText(r, null, 'tr'), /1 parça okunamadı/); assert.match(riskText(r, null, 'en'), /1 parts? skipped/);
});

test('GO 5: tekrar sayısı ayrı ifade sayılmaz, "okunmadı" bildirimi çıkmaz', () => {
  const r = run('SELECT t.a FROM t\nGO 5\nSELECT u.a FROM u\nGO 2 -- iki kez\n', { dialect: 'tsql' });
  assert.deepEqual([r.statements.map(s => s.line), issueList(r, 'tr'), riskText(r, null, 'tr')], [[1, 3], [], 'Risk bulunmadı.']);
});

test('Üç yanlış uyarı: COUNT(1) ile sayılan join, COALESCE\'lu NOT IN, ROLLUP ile DISTINCT', () => {
  const k = (q, dialect = 'postgres') => kural(run(q, { dialect })).sort(), say = n => `SELECT m.id, ${n} AS n FROM musteri m LEFT JOIN satis s ON s.musteri_id = m.id GROUP BY m.id`;
  assert.deepEqual(k(say('COUNT(1)')), k(say('COUNT(*)')), 'join kaldırılırsa sayı değişir: kullanılmıyor denmez');
  assert.deepEqual(k('SELECT s.id FROM satis s WHERE s.a NOT IN (SELECT COALESCE(m.x, 0) FROM musteri m)'), []);
  assert.deepEqual(k('SELECT s.id FROM satis s WHERE s.a NOT IN (SELECT COALESCE(m.x, m.y) FROM musteri m)'), ['notInNull'], 'yedek de boş olabilir');
  for (const y of ["NVL(m.x, '')", "COALESCE(m.x, m.y, '')"]) for (const [d, b] of [['oracle', ['notInNull']], ['postgres', []]]) assert.deepEqual(k(`SELECT s.id FROM satis s WHERE s.a NOT IN (SELECT ${y} FROM musteri m)`, d), b, `${d}: ${y} (Oracle'da '' NULL'dur)`);
  assert.deepEqual(k("SELECT s.id FROM satis s WHERE s.a NOT IN (SELECT NVL(m.x, 'YOK') FROM musteri m)", 'oracle'), []);
  assert.deepEqual(k('SELECT DISTINCT s.a, SUM(s.t) AS t FROM satis s GROUP BY ROLLUP(s.a)', 'tsql'), []);
  assert.deepEqual(k('SELECT DISTINCT s.a, SUM(s.t) AS t FROM satis s GROUP BY s.a', 'tsql'), ['distinctGroupBy']);
});

test('AS yazılmadan tırnaklı takma ad (MySQL, SQLite, SQL Server): sütun ve tablo okunur', () => {
  for (const dialect of ['mysql', 'sqlite', 'tsql']) {
    const r = run("SELECT s.a AS 'Ad', s.b 'Soyad' FROM satis s WHERE s.c = 'x'", { dialect });
    assert.deepEqual([tablo(r), r.issues, outputsOf(r, 0).map(o => o.name)], [['satis'], [], ['Ad', 'Soyad']], dialect);
  }
});

test('Power BI: sabite bölen ölçü "DIVIDE kullan" uyarısı almaz, ölçüye bölen alır', () => {
  const p = runProject([{ name: 'M.SemanticModel/definition/tables/S.tmdl', sql: 'table S\n\tcolumn A\n\t\tsourceColumn: a\n\tmeasure T = SUM(S[A])\n\tmeasure Yari = [T] / 2\n\tmeasure Yuzde = [T]/100.0\n\tmeasure Oran = [T] / [Yari]\n' }]);
  assert.deepEqual(p.powerbi[0].findings.filter(f => f.rule === 'pbiDivide').map(f => f.where.measure), ['Oran']);
});
