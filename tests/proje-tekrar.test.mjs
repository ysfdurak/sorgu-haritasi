// 0.15.0: proje taramasında tekrarlanan uyarı, geçiş ve test dosyaları, sonradan eklenen sütun, tablo matrisi; canlı tabloyu etkileyen kurallar
import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';
import { runProject } from '../web/js/project.js';
import { semaOkuma } from '../web/js/analyze.js';
import { matris } from '../web/js/matris.js';
import { tekrarsiz, yerEki } from '../web/js/tekrar.js';

const kural = (q, d = 'postgres') => run(q, { dialect: d }).findings.map(f => f.rule + (f.params.tur ? '/' + f.params.tur : ''));
const B = (P, i = 0) => P.files[i].findings.map(f => `${f.rule}:${f.sev}`);

test('aynı sütundaki aynı uyarı bir kez sayılır, yerleri yazar; yüksek bulgu birleşmez', () => {
  const sql = ['AD', 'KOD', 'AD', 'AD'].map((c, i) => `SELECT t.id FROM dbo.t${i} t WHERE UPPER(t.${c}) = 'X';`).join('\n');
  const P = runProject([{ name: 'a.sql', sql: sql + [0, 1, 2, 3].map(i => `\nCREATE INDEX x${i} ON dbo.t${i} (ad);\nCREATE INDEX y${i} ON dbo.t${i} (kod);`).join('') }], { dialect: 'tsql' }), F = P.files[0].findings.filter(f => f.rule === 'nonSargable');
  assert.equal(F.length, 2); assert.deepEqual(F[0].yer.map(y => y.line), [3, 4]); assert.equal(P.files[0].mid, 2);
  assert.match(yerEki(F[0], 'tr'), /\+2 yer: satır 3, 4/); assert.match(yerEki(F[0], 'en'), /\+2 places: line 3, 4/);
  const y = run("DELETE FROM dbo.a;\nDELETE FROM dbo.a;", { dialect: 'tsql' }).findings; assert.equal(tekrarsiz(y).length, y.length);
});
test('geçiş dosyasında eski sütun ve yavaşlık bilgi notudur; başka klasörde uyarıdır', () => {
  const sema = { name: 'tablo.sql', sql: 'CREATE TABLE dbo.t (id int, eskiler int, ad varchar(20) UNIQUE);' }, sql = "SELECT t.eskilr FROM dbo.t t WHERE UPPER(t.ad) = 'X'";
  assert.deepEqual(B(runProject([sema, { name: 'db/migrations/012.sql', sql }], { dialect: 'tsql' }), 1).sort(), ['nonSargable:info', 'unknownColumn:info']);
  assert.deepEqual(B(runProject([sema, { name: 'rapor/012.sql', sql }], { dialect: 'tsql' }), 1).sort(), ['nonSargable:mid', 'unknownColumn:mid']);
});
test('başka dosyada ALTER TABLE ile eklenen sütun şemadadır', () => {
  const P = ek => runProject([{ name: 'a.sql', sql: 'CREATE TABLE dbo.t (id int, ad varchar(20));' }, { name: 'b.sql', sql: ek }, { name: 'c.sql', sql: 'SELECT t.tarih, t.adet FROM dbo.t t' }], { dialect: 'tsql' });
  assert.deepEqual(B(P('ALTER TABLE dbo.t ADD tarih date NULL, adet decimal(9, 2);'), 2), []);
  assert.deepEqual(B(P('ALTER TABLE [dbo].[t] ADD [tarih] date;\nGO\nALTER TABLE dbo.t ADD adet int'), 2), []);
  assert.deepEqual(B(P('ALTER TABLE dbo.t ADD CONSTRAINT ck CHECK (id > 0);'), 2), ['unknownColumn:info', 'unknownColumn:info'], 'dosyalardan toplanan şema eksik olabilir');
});
test("test klasöründe WHERE'siz silme bilgi notudur; ayarda önemi yazılmışsa değişmez", () => {
  const f = n => [{ name: n, sql: 'DELETE FROM dbo.siparis;' }];
  assert.deepEqual(B(runProject(f('tests/temizle.sql'), { dialect: 'tsql' })), ['dmlNoWhere:info']); assert.equal(runProject(f('tests/temizle.sql'), { dialect: 'tsql' }).totals.high, 0);
  assert.deepEqual(B(runProject(f('is/temizle.sql'), { dialect: 'tsql' })), ['dmlNoWhere:high']);
  assert.deepEqual(B(runProject(f('tests/temizle.sql'), { dialect: 'tsql', config: '{"kurallar":{"dmlNoWhere":"yuksek"}}' })), ['dmlNoWhere:high']);
});
test('matris: bağ ifade düzeyinde, geçici tablo aradan çıkar, süzgeç ve sınır', () => {
  const P = runProject([{ name: 'a/x.sql', sql: 'SELECT h.x INTO #t FROM ham h;\nINSERT INTO b (x) SELECT k.x FROM #t k JOIN m ON m.id = k.x;\nINSERT INTO c (x) SELECT d.x FROM d;' }, { name: 'r/v.sql', sql: 'CREATE VIEW v AS SELECT x FROM b;' }], { dialect: 'tsql' });
  const L = (M) => [...M.cells.values()].map(c => `${c.from}>${c.to}`).sort();
  assert.deepEqual(L(matris(P)), ['b>v', 'd>c', 'ham>b', 'm>b']);
  assert.deepEqual(L(matris(P, { ara: 'ham' })), ['ham>b']); assert.deepEqual(L(matris(P, { klasor: 'r' })), ['b>v']);
  const k = matris(P, { satir: 1, sutun: 1 }); assert.equal(k.links, 4); assert.equal(k.hidden, 4 - k.cells.size); assert.equal(k.rowTotal, 4);
});
test('PostgreSQL: kapanmayan ve iç içe işlem, silinen sütun, kapalı kalan tetikleyici, tür kısıtı', () => {
  for (const [q, b] of [['BEGIN;\nALTER TABLE a ADD COLUMN x int;', ['tranNoCommit']], ['BEGIN;\nALTER TABLE a ADD COLUMN x int;\nCOMMIT;', []], ['BEGIN;\nSELECT 1;\nBEGIN;\nSELECT 2;\nCOMMIT;', ['nestedTran']], ['CREATE FUNCTION f() RETURNS int BEGIN ATOMIC SELECT 1; END;', []],
    ['ALTER TABLE a DROP COLUMN b;', ['dropColumn']], ['ALTER TABLE a ADD COLUMN b int;\nALTER TABLE a DROP COLUMN b;', []], ['ALTER TABLE a DROP CONSTRAINT b;', []], ['ALTER TABLE a ALTER COLUMN b DROP NOT NULL;', []],
    ['ALTER TABLE a DISABLE TRIGGER ALL;', ['triggerOff']], ['ALTER TABLE a DISABLE TRIGGER ALL;\nALTER TABLE a ENABLE TRIGGER ALL;', []], ['ALTER DOMAIN poz ADD CONSTRAINT p CHECK (VALUE > 0);', ['tableLock/domain']], ['ALTER DOMAIN poz ADD CONSTRAINT p CHECK (VALUE > 0) NOT VALID;', []],
    ['ALTER TABLE f ADD CONSTRAINT z CHECK (baz IS NOT NULL) NOT VALID;\nALTER TABLE f VALIDATE CONSTRAINT z;\nALTER TABLE f ALTER COLUMN bar SET NOT NULL;', ['tableLock/validate', 'tableLock/notNull']]])
    assert.deepEqual(kural(q).filter(x => x !== 'tableLock/validate'), b.filter(x => x !== 'tableLock/validate'), q);
  assert.deepEqual(kural('ALTER TABLE dbo.satis DISABLE TRIGGER trg;\nSELECT s.id FROM dbo.satis s', 'tsql'), ['triggerOff']);
  assert.deepEqual(kural('DISABLE TRIGGER trg ON dbo.satis;\nSELECT s.id FROM dbo.satis s;\nENABLE TRIGGER trg ON dbo.satis;', 'tsql'), []);
});
test('klasör taramasında aynı şema bir kez okunur', () => {
  const F = [{ name: 'tablo.sql', sql: 'CREATE TABLE dbo.t (id int, ad varchar(20));' }, ...Array.from({ length: 30 }, (_, i) => ({ name: `r${i}.sql`, sql: `SELECT t.id FROM dbo.t t WHERE t.id = ${i}` }))], once = semaOkuma.n;
  runProject(F, { dialect: 'tsql' }); assert.ok(semaOkuma.n - once <= 2, `${semaOkuma.n - once} kez okundu`);
});
