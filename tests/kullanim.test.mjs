// Kullanım taraması: raporlama/ETL'de günlük yazılan yapılar okunur, hata ya da çözülemeyen sütun bildirmez.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';
import { KULLANIM } from './kullanim.mjs';

const HATA = ['unexpected', 'expected', 'unsupported', 'unresolved', 'unknownAlias', 'dynamicSql', 'dollarBody', 'tooDeep', 'pivot'];

test(`kullanım taraması: ${KULLANIM.length} yaygın yapı hatasız ve beklenen özetle okunur`, () => {
  assert.ok(KULLANIM.length >= 60);
  for (const c of KULLANIM) {
    const r = run(c.sql, { dialect: c.d });
    const ozet = r.stats.map((s) => `${s.kind}:t${s.tables}c${s.cols}`).join(' ');
    assert.equal(ozet, c.ozet, `${c.ad} (${c.d}) özet`);
    const kotu = r.issues.filter((i) => HATA.includes(i.code));
    assert.deepEqual(kotu, [], `${c.ad} (${c.d}) bildirim`);
  }
});
