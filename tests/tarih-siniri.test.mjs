// Öneri, tarih türünün sınırını aşan tarih yazmaz: YEAR(bitis) = 9999 için "< '10000-01-01'" SQL Server'da dönüştürme hatası verir (1 Ocak 2027).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { run, applyFixes } from '../web/js/core.js';
import { findingText } from '../web/js/i18n.js';

const SEMA = t => `CREATE TABLE fiyat (id int NOT NULL, bitis ${t} NULL);`;
const uygula = (kosul, tur = 'date', dialect = 'tsql') => { const sql = `SELECT id FROM fiyat WHERE ${kosul}`, r = run(sql, { dialect, schema: SEMA(tur) }); return { r, yeni: applyFixes(sql, r.findings).sql ?? applyFixes(sql, r.findings) }; };
const tarihler = s => [...String(s).matchAll(/'(\+?\d+-\d\d(?:-\d*)?)'/g)].map(m => m[1]);
/* Programdan bağımsız: her tarih dört haneli yılla geçerli bir gün mü, türün aralığında mı */
const gecerli = (d, ilk, son) => /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z')) && d >= ilk && d <= son;
const ARALIK = { date: ['0001-01-01', '9999-12-31'], datetime2: ['0001-01-01', '9999-12-31'], datetime: ['1753-01-01', '9999-12-31'], smalldatetime: ['1900-01-01', '2079-06-06'] };

test('YEAR(sütun) = yıl önerisi türün tutabildiği tarihlerde kalır ve aynı satırları verir', () => {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE fiyat (id int, bitis text); INSERT INTO fiyat VALUES (1,'9999-12-31'),(2,'9999-01-01'),(3,'9998-12-31'),(4,'2026-06-01'),(5,'2027-01-01'),(6,NULL),(7,'2079-05-01'),(8,'1753-01-01'),(9,'1752-12-31')");
  db.function('YEAR', { deterministic: true }, x => (x == null ? null : +String(x).slice(0, 4)));
  const satir = (sql, [ilk, son]) => db.prepare(`SELECT id FROM (${sql}) WHERE id IN (SELECT id FROM fiyat WHERE bitis BETWEEN '${ilk}' AND '${son}')`).all().map(r => r.id); // türün tutamayacağı tarih o sütunda olamaz
  for (const tur of Object.keys(ARALIK)) for (const yil of [9999, 9998, 2026, 2079, 1900, 1753, 1752]) {
    const { yeni } = uygula(`YEAR(bitis) = ${yil}`, tur);
    for (const d of tarihler(yeni)) assert.ok(gecerli(d, ...ARALIK[tur]), `${tur} ${yil}: ${yeni}`);
    assert.deepEqual(satir(yeni, ARALIK[tur]), satir(`SELECT id FROM fiyat WHERE YEAR(bitis) = ${yil}`, ARALIK[tur]), yeni);
  }
  assert.match(uygula('YEAR(bitis) = 9999').yeni, /bitis >= '9999-01-01'$/);
  assert.match(uygula('YEAR(bitis) = 2026').yeni, /bitis >= '2026-01-01' AND bitis < '2027-01-01'$/);
});

test('bulgunun açıklaması da 10000 yılını yazmaz; BETWEEN … 9999-12-31 için bozuk tarih önerilmez', () => {
  for (const kosul of ['YEAR(bitis) = 9999', "bitis BETWEEN '2026-01-01' AND '9999-12-31'"]) {
    const { r, yeni } = uygula(kosul, 'datetime2');
    assert.doesNotMatch(JSON.stringify(r.findings) + yeni, /10000|010000/);
    for (const f of r.findings) for (const dil of ['tr', 'en']) assert.doesNotMatch(JSON.stringify(findingText(f, dil)), /10000/);
  }
});

test('kaydedilmiş bulgu listesi: nonSargable bulgusunun kimliği değişmez (bilinen bulgu "yeni" görünmez)', () => {
  // cli.mjs key(): fix ve check dışındaki alanlar kimliğe girer. 1 Ocak 2027: "year" yerine "range" yazılınca bütün eski kayıtlar bozuluyordu.
  for (const [sql, year] of [["SELECT id FROM f WHERE YEAR(bitis) = 9999", '9999'], ["SELECT id FROM f WHERE UPPER(ad) = 'A'", null]]) {
    const b = run(sql, { dialect: 'tsql' }).findings.find(f => f.rule === 'nonSargable');
    assert.deepEqual(Object.keys(b.params).filter(k => !['fix', 'check'].includes(k)), ['cond', 'fn', 'col', 'year']);
    assert.equal(b.params.year == null ? null : String(b.params.year), year);
  }
});

test('öteki aralık önerileri de türün sınırında kalır: YEAR <=, >, BETWEEN ve gün karşılaştırmaları', () => {
  for (const tur of Object.keys(ARALIK)) for (const yil of [9999, 2079, 2026, 1752]) for (const k of [`YEAR(bitis) > ${yil}`, `YEAR(bitis) <= ${yil}`, `YEAR(bitis) < ${yil}`, `YEAR(bitis) >= ${yil}`, `YEAR(bitis) BETWEEN ${yil} AND ${yil}`]) for (const d of tarihler(uygula(k, tur).yeni)) assert.ok(gecerli(d, ...ARALIK[tur]), `${tur} ${k} → ${d}`);
  for (const k of ["DATE(bitis) = '9999-12-31'", "DATE(bitis) > '9999-12-31'", "DATE(bitis) BETWEEN '2026-01-01' AND '9999-12-31'"]) for (const d of tarihler(uygula(k, 'date', 'mysql').yeni)) assert.ok(gecerli(d, ...ARALIK.date), k + ' → ' + d);
  assert.match(uygula("DATE(bitis) BETWEEN '2026-01-01' AND '9999-12-31'", 'date', 'mysql').yeni, /bitis >= '2026-01-01'$/);
});
