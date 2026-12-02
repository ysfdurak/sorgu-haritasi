// 0.5.0: sürüm karşılaştırma (anlam farkı)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffQueries } from '../web/js/diff.js';

const ESKI = `SELECT d.Ad, SUM(s.Tutar) AS Ciro, COUNT(*) AS Adet
FROM satis.Siparis s
LEFT JOIN depo.Depo d ON d.Id = s.DepoId
WHERE s.Tarih >= '2026-01-01'
GROUP BY d.Ad`;
const YENI = `-- yorum eklendi, biçim değişti
SELECT d.Ad,
       SUM(s.Tutar - s.Iade) AS Ciro, COUNT(*) AS Adet, MAX(s.Tarih) AS Son
FROM satis.Siparis s
JOIN depo.Depo d ON d.Id = s.DepoId AND d.Aktif = 1
JOIN satis.Musteri m ON m.Id = s.MusteriId
WHERE s.Tarih >= '2026-01-01' AND s.Durum <> 'IPTAL'
GROUP BY d.Ad`;

test('anlam farkı: join türü/koşulu, yeni join ve filtre satırı; formül değeri etkiler', () => {
  const D = diffQueries(ESKI, YENI, { dialect: 'tsql' });
  const k = D.statements[0].changes.map((c) => `${c.impact}:${c.kind}`).sort();
  assert.deepEqual(k, ['rows:filterAdded', 'rows:joinAdded', 'rows:joinCond', 'rows:joinKind', 'rows:tableAdded', 'values:colAdded', 'values:colExpr'].sort());
  const ex = D.statements[0].changes.find((c) => c.kind === 'colExpr');
  assert.equal(ex.from, 'SUM(s.Tutar)'); assert.equal(ex.to, 'SUM(s.Tutar - s.Iade)');
  assert.equal(D.statements[0].changes.find((c) => c.kind === 'joinKind').to, 'INNER');
});

test('biçim ve yorum farkı anlam farkı sayılmaz; bulgu değişimi izlenir', () => {
  assert.ok(diffQueries(ESKI, '/* x */ ' + ESKI.replace(/\n/g, '\n   ').toLowerCase().replace('sum', 'SUM'), { dialect: 'tsql' }).same);
  const D = diffQueries('SELECT x FROM t WHERE y = NULL', 'SELECT x FROM t WHERE y IS NULL', { dialect: 'tsql' });
  assert.equal(D.totals.resolved, 1); assert.equal(D.totals.newFindings, 0);
});

test('betikte ifadeler hedefe göre eşlenir; eklenen ifade bildirilir', () => {
  const a = 'INSERT INTO r.A (x) SELECT x FROM t; INSERT INTO r.B (y) SELECT y FROM u;';
  const b = 'INSERT INTO r.B (y) SELECT y FROM u WHERE z = 1; INSERT INTO r.A (x) SELECT x FROM t; INSERT INTO r.C (q) SELECT q FROM v;';
  const D = diffQueries(a, b, { dialect: 'tsql' });
  const byLabel = Object.fromEntries(D.statements.map((s) => [s.label, s.changes.map((c) => c.kind)]));
  assert.deepEqual(byLabel['insert r.A'], []); assert.deepEqual(byLabel['insert r.B'], ['filterAdded']); assert.deepEqual(byLabel['insert r.C'], ['stmtAdded']);
});
