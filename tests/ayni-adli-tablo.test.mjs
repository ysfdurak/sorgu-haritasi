// İki şemada aynı adlı tablo (satis.Siparis, arsiv.Siparis) takma adsız yazıldığında sütun ve açıklama doğru tabloya gider.
import test from 'node:test';
import assert from 'node:assert/strict';
import { run, outputsOf, mainStatement } from '../web/js/core.js';
import { descriptions, describeColumn, describeTable } from '../web/js/describe.js';
import { runProject, impactOf } from '../web/js/project.js';

const TABLO = `CREATE TABLE satis.Siparis (id int PRIMARY KEY, musteri_id int, tutar decimal(10,2));
CREATE TABLE arsiv.Siparis (id int PRIMARY KEY, kapanis date, neden varchar(20));`;
const kaynak = (sql, dialect = 'tsql') => { const r = run(sql, { dialect, schema: TABLO }); return { r, k: outputsOf(r, mainStatement(r)).map(o => o.sources.map(s => `${s.table}.${s.column}`).join('+')) }; };
const onemli = r => r.findings.filter(f => f.sev !== 'info').map(f => f.rule);

test('JOIN: şema yazılı sütun kendi şemasındaki tabloya bağlanır, sağlam birleşime uyarı çıkmaz', () => {
  for (const d of ['tsql', 'postgres', 'mysql', 'oracle', 'snowflake']) for (const ters of [false, true]) {
    const [a, b] = ters ? ['arsiv', 'satis'] : ['satis', 'arsiv'];
    const { r, k } = kaynak(`SELECT satis.Siparis.tutar, arsiv.Siparis.kapanis FROM ${a}.Siparis JOIN ${b}.Siparis ON arsiv.Siparis.id = satis.Siparis.id`, d);
    assert.deepEqual(k, ['satis.Siparis.tutar', 'arsiv.Siparis.kapanis'], d); assert.deepEqual(onemli(r), [], d);
  }
});
test('yıldız yalnız yazılan şemanın sütunlarını açar', () => {
  assert.deepEqual(kaynak('SELECT arsiv.Siparis.* FROM satis.Siparis JOIN arsiv.Siparis ON arsiv.Siparis.id = satis.Siparis.id').k, ['arsiv.Siparis.id', 'arsiv.Siparis.kapanis', 'arsiv.Siparis.neden']);
});
test('EXISTS: içteki aynı adlı tablo dıştakini gölgelemez', () => {
  assert.deepEqual(onemli(kaynak('SELECT arsiv.Siparis.id FROM arsiv.Siparis WHERE EXISTS (SELECT 1 FROM satis.Siparis WHERE satis.Siparis.id = arsiv.Siparis.id)').r), []);
});
test('veritabanı adı bir yerde yazılıp ötekinde yazılmayınca da bulunur; gerçek hata söylenmeye devam eder', () => {
  assert.deepEqual(kaynak('SELECT satis.Siparis.tutar FROM Depo.arsiv.Siparis JOIN Depo.satis.Siparis ON arsiv.Siparis.id = satis.Siparis.id').k, ['Depo.satis.Siparis.tutar']);
  assert.ok(onemli(kaynak('SELECT satis.Siparis.tutar FROM satis.Siparis JOIN arsiv.Siparis ON satis.Siparis.id = satis.Siparis.musteri_id').r).length);
});

const ACIKLAMA = `COMMENT ON COLUMN satis.siparis.durum IS 'Satış durumu';
COMMENT ON COLUMN arsiv.siparis.durum IS 'Arşive alınma nedeni';
COMMENT ON TABLE satis.siparis IS 'Açık siparişler';`;
test('açıklama: her şema kendi metnini alır, bilinmeyende yanlış metin yerine boş döner', () => {
  const m = descriptions(ACIKLAMA);
  assert.equal(describeColumn(m, 'satis.siparis', 'durum'), 'Satış durumu');
  assert.equal(describeColumn(m, 'arsiv.siparis', 'durum'), 'Arşive alınma nedeni');
  assert.equal(describeColumn(m, 'depo.siparis', 'durum'), null); assert.equal(describeColumn(m, 'siparis', 'durum'), null);
  assert.equal(describeTable(m, 'satis.siparis'), 'Açık siparişler'); assert.equal(describeTable(m, 'arsiv.siparis'), null);
  assert.equal(describeColumn(descriptions(`EXEC sp_addextendedproperty N'MS_Description', N'Net', N'SCHEMA', N'arsiv', N'TABLE', N'Siparis', N'COLUMN', N'tutar'`), 'satis.Siparis', 'tutar'), null);
});
test('açıklama: projede iki dosyadan gelen aynı adlı tablolar karışmaz', () => {
  const p = runProject([{ name: 'a.sql', sql: "COMMENT ON COLUMN satis.siparis.durum IS 'Satış durumu';\nSELECT satis.siparis.durum FROM satis.siparis;" }, { name: 'b.sql', sql: "COMMENT ON COLUMN arsiv.siparis.durum IS 'Arşive alınma nedeni';\nSELECT arsiv.siparis.durum FROM arsiv.siparis;" }], { dialect: 'postgres' });
  assert.deepEqual(p.glossary.map(x => [x.table, x.text, x.used]).sort(), [['arsiv.siparis', 'Arşive alınma nedeni', 1], ['satis.siparis', 'Satış durumu', 1]]);
  assert.equal(impactOf(p, 'arsiv.siparis.durum').description, 'Arşive alınma nedeni');
});
