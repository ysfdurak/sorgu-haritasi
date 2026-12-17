// 0.4.0: düzeltme önerileri. Her öneri sorguya uygulanınca (1) sorgu yine hatasız okunur, (2) aynı bulgu o satırda kalkar.
// Hangi önerinin sonucu değiştirmeden uygulanabileceğini tests/sonuc.test.mjs SQLite'ta çalıştırarak sınar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';

const SEMA = `CREATE TABLE dbo.Satis (SatisId int NOT NULL PRIMARY KEY, MusteriId int NOT NULL, Kod varchar(20) NOT NULL, Adet int NOT NULL, Tarih datetime2 NOT NULL);`;
const ORNEK = [
  ['tsql', 'SELECT Id FROM M WHERE Tel = NULL', 'eqNull'],
  ['tsql', 'SELECT Id FROM M WHERE Tel <> NULL', 'eqNull'],
  ['tsql', 'SELECT x FROM S WHERE YEAR(S.Tarih) = 2026', 'nonSargable'],
  ['tsql', "SELECT x FROM S WHERE S.KayitZamani BETWEEN '2026-01-01' AND '2026-01-31'", 'betweenDate'],
  ['tsql', 'SELECT b, SUM(t) / SUM(a) AS birim FROM s GROUP BY b', 'divZero'],
  ['postgres', 'SELECT b, sum(t) / sum(a) AS birim FROM s GROUP BY b', 'divZero'],
  ['tsql', 'SELECT 100 * SUM(CASE WHEN iade = 1 THEN 1 ELSE 0 END) / COUNT(*) AS yuzde FROM s', 'intDivision'],
  ['tsql', "SELECT ad + ' ' + ikinci_ad + ' ' + soyad AS tam FROM m", 'nullConcat'],
  ['postgres', "SELECT ad || ' ' || soyad AS tam FROM m", 'nullConcat'],
  ['mysql', "SELECT CONCAT(ad, ' ', soyad) AS tam FROM m", 'nullConcat'],
  ['tsql', 'SELECT LAST_VALUE(t) OVER (PARTITION BY b ORDER BY d) son FROM s', 'lastValueFrame'],
  ['tsql', "SELECT x FROM s WHERE durum = 1 OR durum = 2 AND bolge = 'Ege'", 'andOrPrecedence'],
  ['tsql', 'SELECT COUNT(tel) AS musteri_sayisi FROM m', 'countColumn'],
  ['tsql', 'SELECT ad, tutar FROM s ORDER BY 2 DESC, 1', 'orderByOrdinal'],
  ['tsql', 'SELECT AVG(Adet) AS ort FROM dbo.Satis', 'avgInt', SEMA],
  ['tsql', 'SELECT SatisId FROM dbo.Satis WHERE Kod = 12345', 'implicitConv', SEMA],
  ['tsql', "SELECT SatisId FROM dbo.Satis WHERE Kod = N'ABC'", 'implicitConv', SEMA],
  ['tsql', 'SELECT SatisId, ROW_NUMBER() OVER (PARTITION BY s.MusteriId ORDER BY s.Tarih DESC) rn FROM dbo.Satis s', 'rowNumberTie', SEMA],
];
const HATA = ['unexpected', 'expected', 'unsupported', 'unresolved'];

test('her düzeltme önerisi uygulanınca sorgu okunur ve bulgu kalkar', () => {
  for (const [d, sql, kural, schema] of ORNEK) {
    const r = run(sql, { dialect: d, schema: schema || '' });
    const f = r.findings.find((x) => x.rule === kural);
    assert.ok(f, `${kural} bulunmalı: ${sql}`);
    assert.ok(f.params.fix, `${kural} için öneri yok`);
    assert.ok(sql.includes(f.params.fix.from), `öneri kaynağı sorguda geçmeli: ${f.params.fix.from}`);
    const yeni = sql.replace(f.params.fix.from, f.params.fix.to);
    const r2 = run(yeni, { dialect: d, schema: schema || '' });
    assert.deepEqual(r2.issues.filter((i) => HATA.includes(i.code)), [], `düzeltilmiş sorgu okunmalı: ${yeni}`);
    assert.ok(!r2.findings.some((x) => x.rule === kural), `${kural} düzeltmeden sonra kalkmalı: ${yeni}`);
  }
});

test('öneri yalnız güvenli durumda verilir', () => {
  // YEAR(x) > 2026 gibi eşitlik dışı karşılaştırmada otomatik yazım yok (anlam karışır), açıklama yeter
  const r = run('SELECT x FROM s WHERE YEAR(s.t) > 2026', { dialect: 'tsql' });
  const f = r.findings.find((x) => x.rule === 'nonSargable');
  assert.ok(f && !f.params.fix);
});
