// Tarama 19: özet, belge ve proje taraması metinleri (TR/EN)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';
import { docMarkdown, summaryText, riskText, issueList } from '../web/js/docgen.js';
import { runProject } from '../web/js/project.js';
import { findingText, ruleLabel, checkSql } from '../web/js/i18n.js';

test('P16: TRUNCATE ve DROP TABLE sessizce atlanmaz; proje taramasında yazma sayılır', () => {
  const sql = 'TRUNCATE TABLE dbo.Ozet\nDROP TABLE IF EXISTS dbo.Eski; DROP TABLE #gecici;\nINSERT INTO dbo.Ozet SELECT s.id FROM s;';
  const r = run(sql, { dialect: 'tsql' });
  assert.equal(r.stats.filter(s => s.mappable).length, 1, 'noktalı virgülsüz TRUNCATE sonraki ifadeyi yutmaz');
  assert.deepEqual(issueList(r, 'tr').map(i => i.label.split(':')[0]), ['TRUNCATE dbo.Ozet', 'DROP dbo.Eski']);
  const p = runProject([{ name: 'a.sql', sql: 'CREATE PROCEDURE dbo.p AS TRUNCATE TABLE dbo.Ozet;' }], { dialect: 'tsql' });
  assert.deepEqual(p.files[0].writes.map(w => [w.name, w.how.join()]), [['dbo.ozet', 'TRUNCATE']]);
});
test('P22: SELECT * sütun sayısı bilinmiyorsa uydurulmaz', () => {
  const r = run('SELECT * FROM stg.f', { dialect: 'tsql' });
  assert.match(summaryText(r, 0, 'tr'), /Sütun sayısı bilinmiyor/); assert.doesNotMatch(summaryText(r, 0, 'tr'), /1 sütun/); assert.match(summaryText(r, 0, 'en'), /number of columns is unknown/);
});
test('P30: İngilizce belgede Türkçe kontrol sorgusu ve "1 columns" yok', () => {
  const r = run('SELECT m.ad, COUNT(m.tel) tel FROM musteri m LEFT JOIN siparis s ON s.mid=m.id WHERE s.tutar > 5 GROUP BY m.ad', { dialect: 'tsql' });
  const md = docMarkdown(r, 'en'); assert.match(md, /AS lost_rows/); assert.match(md, /AS total_rows, COUNT\(m\.tel\) AS filled/); assert.doesNotMatch(md, /kaybolan_satir|AS satir|AS dolu/);
  assert.match(md, /1 medium risk finding\./); assert.match(docMarkdown(r, 'tr'), /kaybolan_satir/);
  const b = run('SELECT a.x FROM a WHERE a.x = NULL', { dialect: 'tsql' }); assert.match(summaryText(b, 0, 'en'), /produces 1 column from 1 table\./);
  assert.equal(riskText(run("SELECT a.x FROM a WHERE a.x LIKE '%b'", { dialect: 'tsql' }), 0, 'en'), 'Only 1 note.');
  assert.equal(checkSql('SELECT COUNT(*) AS satir\nFROM satir', 'en'), 'SELECT COUNT(*) AS total_rows\nFROM satir', 'kullanıcının tablo adı çevrilmez');
});
test('yeni kuralların metni iki dilde eksiksiz', () => {
  for (const [sql, d, s] of [['SELECT a.x FROM a UNION SELECT b.x, b.y FROM b', 'tsql'], ['INSERT INTO f (a) SELECT 1, 2', 'tsql'], ['SELECT s.y FROM s', 'tsql', 'CREATE TABLE s (x int);'], ['SELECT m.x FROM m WHERE m.x IN (SELECT x FROM s)', 'tsql', 'CREATE TABLE s (y int); CREATE TABLE m (x int);'], ["SELECT x FROM a WHERE a.x <> ''", 'oracle'], ['SELECT x FROM a WHERE ROWNUM < 5 ORDER BY x', 'oracle'], ['SELECT a.x FROM a, b WHERE a.i = b.i(+) AND b.z = 1', 'oracle']]) {
    const fs = run(sql, { dialect: d, schema: s || '' }).findings; assert.ok(fs.length, sql);
    for (const f of fs) for (const l of ['tr', 'en']) { const t = findingText(f, l); assert.ok(t.title && t.why && t.fix); assert.doesNotMatch(t.title + t.why + t.fix, /undefined|null\b(?!')/); assert.notEqual(ruleLabel(f.rule, l), f.rule); }
  }
});
