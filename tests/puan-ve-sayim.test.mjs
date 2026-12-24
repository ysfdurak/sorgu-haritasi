// 24 Aralık 2026 denetimi: SQH-04 (puan ve "risk bulunmadı" yanıltıyordu), SQH-05 (LEFT JOIN + COUNT(*) tuzağı)
import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';
import { fileScore } from '../web/js/score.js';
import { riskText, docMarkdown } from '../web/js/docgen.js';
import { runProject } from '../web/js/project.js';
import { findingText } from '../web/js/i18n.js';

const cal = (sql, d = 'tsql', schema = '') => run(sql, { dialect: d, schema });
const say = (sql, d, s) => cal(sql, d, s).findings.filter(f => f.rule === 'countStarOuter');

test('SQH-04: yüksek riskli bulgu varken puan 50\'yi geçmez', () => {
  const del = cal('DELETE FROM dbo.Siparis');
  assert.equal(del.stats[0].high, 1);
  assert.ok(del.stats[0].score <= 50, `ifade ${del.stats[0].score}`);
  assert.ok(fileScore(del) <= 50, `dosya ${fileScore(del)}`);
  // 20 temiz ifade bir yüksek riski ortalamada eritmez
  const cok = cal(Array.from({ length: 20 }, (_, i) => `SELECT a.x${i} FROM a;`).join('\n') + '\nDELETE FROM dbo.Siparis;');
  assert.ok(fileScore(cok) <= 50, `karışık dosya ${fileScore(cok)}`);
  assert.equal(fileScore(cal('SELECT a.x FROM a')), 100);
});
test('SQH-04: okunamayan parça varken "Risk bulunmadı" denmez', () => {
  const r = cal("SELECT 1 AS x; EXEC('DROP TABLE dbo.X WHERE '+@a)");
  for (const i of [0, null]) { assert.doesNotMatch(riskText(r, i, 'tr'), /Risk bulunmadı/); assert.match(riskText(r, i, 'tr'), /Okunan kısımda risk yok, \d+ parça/); }
  assert.match(riskText(r, 0, 'en'), /No risk in the part that was read; \d+ parts?/);
  assert.doesNotMatch(docMarkdown(r, 'tr'), /Risk bulunmadı/);
  assert.equal(riskText(cal('SELECT 1 AS x'), 0, 'tr'), 'Risk bulunmadı.');
  assert.match(riskText(cal("DELETE FROM a; EXEC(@s)"), 0, 'tr'), /1 yüksek riskli bulgu var\. \d+ parça/);
});
const SEMA = 'CREATE TABLE Musteri (Id int PRIMARY KEY, Ad varchar(50));CREATE TABLE Siparis (Id int PRIMARY KEY, MusteriId int, Tarih date);';
test('SQH-05: LEFT JOIN + COUNT(*) eşleşmeyeni 1 sayar', () => {
  const sql = 'SELECT m.Id, COUNT(*) AS adet FROM Musteri m LEFT JOIN Siparis s ON s.MusteriId = m.Id GROUP BY m.Id';
  const [f] = say(sql); assert.ok(f, 'bulunmalı'); assert.equal(f.sev, 'mid');
  assert.deepEqual([f.params.fix.from, f.params.fix.to, f.params.fix.safe], ['COUNT(*)', 'COUNT(s.MusteriId)', false]);
  assert.match(f.params.check, /NOT EXISTS/);
  assert.equal(say(sql, 'tsql', SEMA).length, 1, 'şemayla da');
  for (const s of [
    'SELECT m.Id, COUNT(1) c FROM Musteri m LEFT JOIN Siparis s ON s.MusteriId = m.Id GROUP BY m.Id',
    'SELECT m.Ad, COUNT(*) c FROM Musteri m LEFT JOIN Siparis s ON m.Id = s.MusteriId GROUP BY m.Ad',
    'SELECT m.Id, COUNT(*) c FROM Siparis s RIGHT JOIN Musteri m ON s.MusteriId = m.Id GROUP BY m.Id',
    'SELECT m.Id, COUNT(*) c FROM Musteri m LEFT JOIN (SELECT MusteriId, Tarih FROM Siparis WHERE Tarih > \'2026-01-01\') s ON s.MusteriId = m.Id GROUP BY m.Id'
  ]) assert.equal(say(s).length, 1, s);
  for (const l of ['tr', 'en']) { const t = findingText(f, l); assert.ok(t.title && t.why && t.fix); assert.doesNotMatch(t.title + t.why + t.fix, /undefined/); }
});
test('SQH-05: doğru sayım işaretlenmez', () => {
  for (const s of [
    'SELECT m.Id, COUNT(s.Id) c FROM Musteri m LEFT JOIN Siparis s ON s.MusteriId = m.Id GROUP BY m.Id',                       // doğrusu
    'SELECT s.Tarih, COUNT(*) c FROM Siparis s LEFT JOIN Musteri m ON m.Id = s.MusteriId GROUP BY s.Tarih',                    // sözlük join'i: sipariş sayılıyor
    'SELECT s.MusteriId, COUNT(*) c FROM Siparis s LEFT JOIN Musteri m ON m.Id = s.MusteriId GROUP BY s.MusteriId',            // aynı
    'SELECT m.Id, COUNT(*) c FROM Musteri m JOIN Siparis s ON s.MusteriId = m.Id GROUP BY m.Id',                               // INNER
    'SELECT COUNT(*) c FROM Musteri m LEFT JOIN Siparis s ON s.MusteriId = m.Id',                                              // satır sayısı
    'SELECT m.Id, COUNT(*) c FROM Musteri m LEFT JOIN Siparis s ON s.MusteriId = m.Id WHERE s.Tarih > \'2026-01-01\' GROUP BY m.Id', // zaten INNER'a dönüyor (leftToInner söyler)
    'SELECT m.Id, COUNT(*) satir, COUNT(s.Id) siparis FROM Musteri m LEFT JOIN Siparis s ON s.MusteriId = m.Id GROUP BY m.Id', // farkı biliyor
    'SELECT m.Id, COUNT(*) satir, SUM(CASE WHEN s.Id IS NULL THEN 0 ELSE 1 END) dolu FROM Musteri m LEFT JOIN Siparis s ON s.MusteriId = m.Id GROUP BY m.Id', // IS NULL ile ayırmış
    'SELECT m.Ad, COUNT(*) c FROM Musteri m LEFT JOIN (SELECT ABS(MusteriId) AS h, COUNT(*) AS n FROM Siparis GROUP BY h) x ON x.h = m.Id GROUP BY m.Ad', // alt sorgu müşteri başına tek satır
    'SELECT s.Tarih, COUNT(*) c FROM Musteri m LEFT JOIN Siparis s ON s.MusteriId = m.Id GROUP BY s.Tarih',                    // boş tarih ayrı grup
    'SELECT x.a, COUNT(*) c FROM x LEFT JOIN y ON x.k = y.k GROUP BY x.a'                                                      // hangi tarafın çoğalttığı bilinmiyor
  ]) for (const sema of ['', SEMA]) assert.equal(say(s, 'tsql', sema).length, 0, s);
});
test('SQH-04: proje taramasında okunamayan parçası olan dosya "temiz" sayılmaz', () => {
  const p = runProject([{ name: 'a.sql', sql: 'SELECT a.x FROM a' }, { name: 'b.sql', sql: 'SELECT a.x FROM a; EXEC(@s)' }], { dialect: 'tsql' });
  assert.deepEqual([p.totals.filesClean, p.totals.filesUnread], [1, 1]);
});
