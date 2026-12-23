// Çok büyük SQL: betiğin tamamı çökmemeli, süre karesel artmamalı (23 Aralık 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';

const dizi = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const adlar = r => [...r.nodes.values()].map(n => n.name).filter(Boolean);

test('aşırı uzun koşul ve UNION zinciri atlanır ve bildirilir, betiğin kalanı okunur', () => {
  for (const uzun of ['SELECT a FROM t WHERE ' + dizi(9000, i => `c${i % 50} = ${i}`).join(' OR '), dizi(5000, i => `SELECT a FROM t${i}`).join(' UNION ALL ')]) {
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

test('50 bin satırlık INSERT … VALUES saniyeler içinde okunur', () => {
  const t = performance.now();
  const r = run('INSERT INTO hedef (a, b) VALUES ' + dizi(50000, i => `(${i}, 'x${i}')`).join(','), { dialect: 'tsql' });
  assert.ok(adlar(r).includes('hedef'));
  assert.ok(performance.now() - t < 5000, `${Math.round(performance.now() - t)} ms (yerelde ~0,3 sn; eskiden 15 sn)`);
});
