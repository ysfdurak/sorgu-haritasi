// Fark taramasının kararı ve türevler. Koşma: node --test tests/altin/fark-karar.test.mjs (sürekli kontrol iş akışında)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { karar } from './fark.mjs';
import { turevler } from './fark-turev.mjs';

const girdi = [{ sql: 'SELECT 1', lehce: 'tsql' }, { sql: 'SELECT 2', lehce: 'postgres' }], f = (tur, i = 0) => ({ tur, i, eski: 'a', yeni: 'b' });
const k = (farklar, aciklama = [], ek = {}) => karar({ farklar, girdi, aciklama, sayi: 2, ...ek });

test('Fark yoksa yeşil; açıklanmamış fark, az girdi ve hiç koşmama kırmızı', () => {
  assert.equal(k([]).kirmizi, false);
  assert.equal(k([f('köken')]).kirmizi, true); assert.match(k([f('köken')]).metin, /köken.*1 girdide/);
  assert.equal(k([], [], { sayi: 0 }).kirmizi, true); assert.equal(k([], [], { enAz: 8000 }).kirmizi, true);
});
test('Açıklama: tür, neden ve sınır gerekir; özette görünür', () => {
  const a = { tur: 'köken', neden: 'Düzeltme', en_cok: 1 };
  assert.equal(k([f('köken')], [a]).kirmizi, false); assert.match(k([f('köken')], [a]).metin, /DAVRANIŞ DEĞİŞTİ, köken: 1 girdi\. Düzeltme/);
  for (const x of [{ ...a, neden: ' ' }, { ...a, en_cok: undefined }, { ...a, tur: 'puan' }]) assert.equal(k([f('köken')], [x]).kirmizi, true, JSON.stringify(x));
  assert.equal(k([f('köken'), f('köken', 1)], [a]).kirmizi, true, 'sınır aşıldı');
  assert.equal(k([f('köken'), f('puan')], [{ ...a, tur: '*' }]).kirmizi, true, 'tek yıldız her şeyi kapsamaz');
  assert.equal(k([f('bulgu metni TR eqNull')], [{ ...a, tur: 'bulgu metni TR*' }]).kirmizi, false);
});
test('Ana dalda duran eski açıklama yeni PR\'da geçmez; karşılığı olmayan açıklama söylenir', () => {
  const a = { tur: 'köken', neden: 'Eski PR', en_cok: 9 };
  assert.equal(k([f('köken')], [a], { eskiAciklama: [a] }).kirmizi, true); assert.match(k([], [a]).metin, /Karşılığı olmayan açıklama.*köken/);
});
test('Türevler her koşuda aynı, özgün girdi hep içinde, metin sabiti değişmez', () => {
  const l = [{ tur: 'sql', sql: "SELECT s.a FROM t s WHERE s.b = 'Ali s.b'", lehce: 'tsql', sema: '' }, { tur: 'sql', sql: 'SELECT k.x, m.y FROM k JOIN m ON m.i = k.i', lehce: 'mysql', sema: '' }];
  const t = turevler(l, 18); assert.deepEqual(t, turevler(l, 18)); assert.equal(t.filter(x => !x.turev).length, 2); assert.ok(new Set(t.map(x => x.turev)).size > 12);
  for (const x of t.filter(y => ['büyük harf', 'takma ad', 'küçük harf'].includes(y.turev) && /ali/i.test(y.sql))) assert.ok(x.sql.includes("'Ali s.b'"), x.sql);
});
