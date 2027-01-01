// Çok büyük SQL: betiğin tamamı çökmemeli, süre karesel artmamalı (23 Aralık 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';

const dizi = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const adlar = r => [...r.nodes.values()].map(n => n.name).filter(Boolean);

test('aşırı uzun koşul ve UNION zinciri atlanır ve bildirilir, betiğin kalanı okunur', () => {
  for (const uzun of ['SELECT a FROM t WHERE ' + dizi(9000, i => `c${i % 50} = ${i}`).join(' OR '), dizi(11000, i => `SELECT a FROM t${i}`).join(' UNION ALL ')]) {
    const r = run(`SELECT x FROM ilk; ${uzun}; SELECT y FROM son;`, { dialect: 'tsql' });
    assert.deepEqual(r.issues.map(i => i.code), ['tooDeep']);
    assert.ok(adlar(r).includes('ilk') && adlar(r).includes('son'), adlar(r).slice(0, 5).join());
  }
});

test('1.400 halkalı zincir eksiksiz okunur', () => {
  const r = run('SELECT a FROM t WHERE ' + dizi(1400, i => `c${i % 50} = ${i}`).join(' OR '), { dialect: 'tsql' });
  assert.deepEqual(r.issues, []);
  const u = run(dizi(1400, i => `SELECT a FROM t${i}`).join(' UNION ALL '), { dialect: 'postgres' });
  assert.deepEqual(u.issues, []);
  assert.equal(adlar(u).length, 1400);
});

test('binlerce kollu UNION ALL okunur, sütun bütün kollardan gelir', () => {
  const r = run(`SELECT x.a FROM (${dizi(4000, i => `SELECT t${i}.a FROM dbo.t${i} t${i}`).join(' UNION ALL ')}) x`, { dialect: 'tsql' });
  assert.deepEqual(r.issues, []); assert.equal(adlar(r).length >= 4000, true);
});

test('T-SQL alt sorguda her kolun kendi TOP … ORDER BY sırası olabilir; en dışta bu yazım hatadır', () => {
  const q = "SELECT x.id FROM (SELECT TOP (5) a.id FROM dbo.a a ORDER BY a.p DESC UNION SELECT TOP (5) b.id FROM dbo.b b WHERE b.q > 0 ORDER BY b.q DESC, b.id UNION SELECT TOP (5) c.id FROM dbo.c c ORDER BY c.r) x;";
  const r = run(q + ' SELECT son.k FROM dbo.son son;', { dialect: 'tsql' });
  assert.deepEqual(r.issues, []); for (const t of ['a', 'b', 'c', 'son']) assert.ok(adlar(r).includes('dbo.' + t), adlar(r).join());
  assert.equal(r.findings.filter(f => f.rule === 'topNoOrder').length, 0);
  const c = run(`WITH x AS (SELECT TOP (1) id FROM dbo.a ORDER BY p UNION ALL SELECT id FROM dbo.b) SELECT id FROM x`, { dialect: 'tsql' }); assert.deepEqual(c.issues, []);
  assert.ok(run("SELECT TOP (5) id FROM dbo.a ORDER BY p UNION SELECT TOP (5) id FROM dbo.b ORDER BY p", { dialect: 'tsql' }).issues.length > 0);
});

test("T-SQL: noktalı virgülsüz imleç döngüsünde FETCH önceki sorguya yapışmaz; $.99, 1e ve GRAPH PATH okunur", () => {
  for (const q of ["WHILE @@FETCH_STATUS = 0\nBEGIN\n INSERT INTO #t SELECT id FROM dbo.a WHERE x = @m\n FETCH NEXT FROM cur INTO @m\nEND", 'SELECT id FROM dbo.a ORDER BY id OFFSET 5 ROWS FETCH NEXT 10 ROWS ONLY\nFETCH NEXT FROM cur INTO @m', 'SELECT id FROM dbo.a\nFETCH cur INTO @m, @n',
    'SELECT x FROM dbo.a WHERE b >= $.99 AND c = $5 AND d = 1e AND e = 1.5E3', "SELECT STRING_AGG(p.n, '->') WITHIN GROUP (GRAPH PATH) AS y FROM dbo.a p"]) {
    const r = run(q + '\nSELECT k FROM dbo.son', { dialect: 'tsql' });
    assert.deepEqual(r.issues.filter(i => i.code !== 'procedural'), [], q); assert.deepEqual(adlar(r).filter(x => /^dbo/.test(x)).sort(), ['dbo.a', 'dbo.son'], q);
  }
});

test('T-SQL en kısa yol: FOR PATH takma adı ve WHERE okunur, yanlış alarm çıkmaz', () => {
  const r = run("SELECT p1.ad, STRING_AGG(p2.ad, '->') WITHIN GROUP (GRAPH PATH) AS yol FROM dbo.kisi p1, dbo.bag FOR PATH b, dbo.kisi FOR PATH AS p2 WHERE MATCH(SHORTEST_PATH(p1(-(b)->p2)+)) AND p1.id = NULL", { dialect: 'tsql' });
  assert.deepEqual(r.issues, []); assert.deepEqual([...new Set(adlar(r).filter(x => /^dbo/.test(x)))].sort(), ['dbo.bag', 'dbo.kisi']);
  assert.deepEqual(r.findings.map(f => f.rule), ['eqNull']);
});

test('binlerce ifadelik betikte bulgular saniyeler içinde hesaplanır', () => {
  const t0 = performance.now(), r = run(dizi(6000, i => `SELECT a${i}.x, b.y /* ${'açıklama '.repeat(30)} */ FROM dbo.t${i} a${i} JOIN (SELECT id, MAX(y) AS y FROM dbo.u GROUP BY id) b ON b.id = a${i}.id WHERE a${i}.z = NULL`).join(';\n'), { dialect: 'tsql' });
  assert.equal(r.findings.filter(f => f.rule === 'eqNull').length, 6000); assert.ok(performance.now() - t0 < 12000, `${Math.round(performance.now() - t0)} ms`);
});

test('50 bin satırlık INSERT … VALUES saniyeler içinde okunur', () => {
  const t = performance.now();
  const r = run('INSERT INTO hedef (a, b) VALUES ' + dizi(50000, i => `(${i}, 'x${i}')`).join(','), { dialect: 'tsql' });
  assert.ok(adlar(r).includes('hedef'));
  assert.ok(performance.now() - t < 5000, `${Math.round(performance.now() - t)} ms (yerelde ~0,3 sn; eskiden 15 sn)`);
});
