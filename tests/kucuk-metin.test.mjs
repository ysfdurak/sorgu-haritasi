// 24 Aralık 2026 denetimi, SQH-07: takma ad yerine tablo adı, MERGE sütun adı, etiketsiz kutu
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { run, outputsOf } from '../web/js/core.js';
import { summaryText } from '../web/js/docgen.js';
import { DICT } from '../web/js/i18n.js';

const cal = sql => run(sql, { dialect: 'tsql', schema: '' });
const adlar = r => outputsOf(r, 0).map(c => c.name);

test('SQH-07: UPDATE/DELETE takma adla yazılsa da cümlede tablo adı geçer (TR ve EN)', () => {
  for (const [sql, tr, en] of [
    ['UPDATE s SET s.Adet = 1 FROM dbo.Satir s WHERE s.Id = 1', 'dbo.Satir tablosunu', 'updates dbo.Satir'],
    ['DELETE s FROM dbo.Satir s WHERE s.Id = 1', 'dbo.Satir tablosundan', 'deletes from dbo.Satir']
  ]) {
    const r = cal(sql);
    assert.equal(r.stats[0].target, 'dbo.Satir');
    assert.ok(summaryText(r, 0, 'tr').includes(tr), summaryText(r, 0, 'tr'));
    assert.ok(summaryText(r, 0, 'en').includes(en), summaryText(r, 0, 'en'));
  }
  assert.equal(cal('UPDATE dbo.Satir SET Adet = 1 WHERE Id = 1').stats[0].target, 'dbo.Satir');
});

test('SQH-07: MERGE aynı sütunu iki kez yazınca ikincisi "(INSERT)" diye ayrılır, "~2" görünmez', () => {
  const r = cal('MERGE dbo.Stok AS h USING dbo.Giris AS g ON h.Id = g.Id WHEN MATCHED THEN UPDATE SET h.Adet = g.Adet WHEN NOT MATCHED THEN INSERT (Id, Adet) VALUES (g.Id, g.Adet);');
  assert.deepEqual(adlar(r), ['Adet', 'Id', 'Adet (INSERT)']);
  // sütun listesi yazılmamış INSERT: ad yerine sıra, dilden bağımsız
  const y = adlar(cal('MERGE dbo.Stok AS h USING dbo.Giris AS g ON h.Id = g.Id WHEN NOT MATCHED THEN INSERT VALUES (g.Id, g.Adet);'));
  assert.deepEqual(y, ['(VALUES 1)', '(VALUES 2)']);
  // PostgreSQL: birden çok WHEN MATCHED … UPDATE
  const p = adlar(run('MERGE INTO stok h USING giris g ON h.id = g.id WHEN MATCHED AND g.adet > 0 THEN UPDATE SET adet = g.adet WHEN MATCHED THEN UPDATE SET adet = 0', { dialect: 'postgres', schema: '' }));
  assert.deepEqual(p, ['adet', 'adet (UPDATE)']);
});

test('SQH-07: sayfadaki her metin kutusunun ekran okuyucu etiketi var, metni iki dilde yazılı', () => {
  const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  const kutular = [...html.matchAll(/<(textarea|select)\b[^>]*\bid="([^"]+)"[^>]*>/g)];
  assert.ok(kutular.length >= 4);
  for (const [et, , id] of kutular) {
    const sarili = new RegExp(`<label[^>]*>(?:(?!</label>)[\\s\\S])*id="${id}"`).test(html);
    const l = new RegExp(`<label[^>]*for="${id}"[^>]*>`).exec(html);
    assert.ok(/aria-label/.test(et) || sarili || l, `${id}: etiket yok`);
    const k = l && /data-i18n="([^"]+)"/.exec(l[0]);
    if (k) for (const dil of ['tr', 'en']) assert.ok(DICT[dil][k[1]], `${id}: ${k[1]} ${dil} metni yok`);
  }
});
