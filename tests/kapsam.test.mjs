// Ayrıştırıcı kapsamı (denetim GH-020): desteklenmeyen yapı sessiz kalmaz; eksik analiz başarı gibi görünmez.
// Her satır: diyalekt, sorgu, beklenen "issues" kodu. Matris docs/DESTEK_MATRISI.md ile aynı tutulur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';
import { CORPUS } from './corpus.mjs';

const BILDIRILMELI = [
  ['tsql', "DECLARE @s nvarchar(max) = 'SELECT 1'; EXEC(@s);", 'dynamicSql'],
  ['tsql', 'SELECT * FROM (SELECT a, b FROM t) s PIVOT (SUM(b) FOR a IN ([x])) p', 'pivot'],
  ['tsql', 'IF 1 = 1 BEGIN SELECT a FROM t END', 'procedural'],
  ['postgres', 'CREATE FUNCTION f() RETURNS int AS $$ SELECT count(*) FROM t $$ LANGUAGE sql;', 'dollarBody'],
  ['tsql', 'SELECT x.a FROM t', 'unresolved'], // önceden BigQuery yapı alanı sanılıp sessiz kalıyordu
  ['tsql', 'SELECT x.* FROM t', 'unknownAlias'],
  ['tsql', 'SELECT a FROM t WHERE (', null], // bozuk: en az bir issue
];

test('GH-020 desteklenmeyen her yapı issues listesine düşer', () => {
  for (const [d, sql, kod] of BILDIRILMELI) {
    const r = run(sql, { dialect: d });
    assert.ok(r.issues.length > 0, `bildirilmedi: ${sql}`);
    if (kod) assert.ok(r.issues.some((i) => i.code === kod), `${kod} bekleniyordu: ${JSON.stringify(r.issues)}`);
    for (const i of r.issues) assert.ok(Number.isInteger(i.line) && i.line >= 1, 'her bildirim satır numarası taşır');
  }
});

test('GH-020 desteklenen 43 gerçekçi sorguda gereksiz uyarı yok (yanlış alarm, eksik analizden ayrı)', () => {
  const gurultu = CORPUS.filter((c) => !c.issuesOk).map((c) => ({ c, r: run(c.sql, { dialect: c.d }) }))
    .filter(({ r }) => r.issues.some((i) => ['unexpected', 'expected', 'unsupported', 'tooDeep'].includes(i.code)));
  assert.deepEqual(gurultu.map(({ c }) => c.sql.slice(0, 60)), [], 'okunabilir sorguda ayrıştırma hatası çıktı');
});
