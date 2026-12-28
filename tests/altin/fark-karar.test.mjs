// Fark taramasının kararı ve türevler. Koşma: node --test tests/altin/fark-karar.test.mjs (sürekli kontrol iş akışında)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { karar, fark, satirlar, temizle, GORUNMEZ } from './fark.mjs';
import { turevler } from './fark-turev.mjs';

const girdi = [{ sql: 'SELECT 1', lehce: 'tsql' }, { sql: 'SELECT 2', lehce: 'postgres' }], f = (tur, i = 0) => ({ tur, i, eski: 'a', yeni: 'b' });
const k = (farklar, aciklama = [], ek = {}) => karar({ farklar, girdi, aciklama, sayi: 2, ...ek });

test('Fark yoksa yeşil; açıklanmamış fark, az girdi ve hiç koşmama kırmızı', () => {
  assert.equal(k([]).kirmizi, false);
  assert.equal(k([f('köken')]).kirmizi, true); assert.match(k([f('köken')]).metin, /köken.*1 girdide/);
  assert.equal(k([], [], { sayi: 0 }).kirmizi, true); assert.equal(k([], [], { enAz: 8000 }).kirmizi, true);
});
const bagla = (farklar, neden = 'Uyarı artık yalnız SQL Server için') => k(farklar).turler.map(x => ({ tur: x.t, sayi: x.n, ozet: x.oz, neden }));
test('Açıklama farka bağlıdır: tür, sayı, özet ve gerçek bir neden gerekir; özette örneğiyle görünür', () => {
  const F = [f('köken')], [a] = bagla(F);
  assert.equal(k(F, [a]).kirmizi, false); assert.match(k(F, [a]).metin, /DAVRANIŞ DEĞİŞTİ, köken: 1 girdi\. Uyarı[^\n]*\n {2}- `SELECT 1`.*eski a → \*\*yeni b/);
  for (const x of [{ ...a, neden: ' ' }, { ...a, neden: '.' }, { ...a, neden: 'tamam' }, { ...a, sayi: 9 }, { ...a, ozet: undefined }, { ...a, tur: 'puan' }, { ...a, tur: 'kök*' }, { ...a, tur: '*' }]) assert.equal(k(F, [x]).kirmizi, true, JSON.stringify(x));
});
test('Açıklamadan sonra değişen fark yeniden açıklama ister: sayı artarsa, başka girdiye geçerse, sonucu değişirse', () => {
  const A = bagla([f('köken')]);
  assert.match(k([f('köken'), f('köken', 1)], A).metin, /açıklama yazıldığında 1 girdiydi/);
  for (const y of [f('köken', 1), { ...f('köken'), yeni: 'c' }, { ...f('köken'), h: 'tam metnin karması' }]) { const r = k([y], A); assert.equal(r.kirmizi, true); assert.match(r.metin, /içeriği açıklamadan sonra değişti/); }
  assert.equal(k([f('puan', 1), f('köken')], bagla([f('köken'), f('puan', 1)])).kirmizi, false, 'farkların sırası önemsiz');
});
test('Ana dalda duran eski açıklama yeni PR\'da geçmez; karşılığı olmayan açıklama söylenir', () => {
  const [a] = bagla([f('köken')]);
  assert.equal(k([f('köken')], [a], { eskiAciklama: [a] }).kirmizi, true); assert.match(k([], [a]).metin, /Karşılığı olmayan açıklama.*köken/);
});
test('Girdi kümesi ana dala göre %2den çok azalırsa kırmızı; kanca giriş noktasını bulamazsa kırmızı; değişen denetim dosyası büyük yazılır', () => {
  const s = (ana, pr) => k([], [], { kume: { ana: { testlerden: ana }, pr: { testlerden: pr } } });
  assert.equal(s(3104, 3042).kirmizi, false); assert.equal(s(3104, 3041).kirmizi, true); assert.match(s(3104, 89).metin, /GİRDİ AZALDI, testlerden: ana dalda 3104, bu PR'da 89/); assert.equal(s(100, 500).kirmizi, false);
  assert.equal(k([], [], { uyari: ['core.js içinde giriş noktası bulunamadı'] }).kirmizi, true);
  const d = k([], [], { degisen: ['fark-turev.mjs'] }); assert.equal(d.kirmizi, false); assert.match(d.metin, /## ⚠️ DENETİMİN KENDİSİ DEĞİŞTİ: fark-turev\.mjs/);
});
test('Satırı bölmek ve görünmeyen alan fark değildir; sözcük, sayı ve yer değişikliği farktır', () => {
  const y = (a, b) => fark(satirlar(a), satirlar(b)).flat().length > 0, M = '- Yüksek 3, orta 1\n- Tablo satis okunur';
  assert.equal(y(M, '- Yüksek 3,\n  orta 1\n\n- Tablo satis\nokunur'), false); assert.equal(y(M, '- Tablo satis okunur\n- Yüksek 3, orta 1'), false);
  for (const b of ['- Yüksek 1,\norta 3\n- Tablo satis okunur', '- Yüksek 3,\norta 1\n- Tablo satis', '- Yüksek 3, orta 1\n- Tablo musteri\nokunur']) assert.equal(y(M, b), true, b);
  assert.deepEqual(temizle({ nodes: ['s0:table:2'], id: 'f0', line: 3, title: 'x' }), ['line=3', 'title=x']);
  for (const g of ['line', 'title', 'text', 'rule', 'sev', 'name', 'cond', 'from', 'to']) assert.ok(!(g in GORUNMEZ), g + ' kullanıcıya görünür');
});
test('Türevler her koşuda aynı, özgün girdi hep içinde, metin sabiti değişmez', () => {
  const l = [{ tur: 'sql', sql: "SELECT s.a FROM t s WHERE s.b = 'Ali s.b'", lehce: 'tsql', sema: '' }, { tur: 'sql', sql: 'SELECT k.x, m.y FROM k JOIN m ON m.i = k.i', lehce: 'mysql', sema: '' }];
  const t = turevler(l, 18); assert.deepEqual(t, turevler(l, 18)); assert.equal(t.filter(x => !x.turev).length, 2); assert.ok(new Set(t.map(x => x.turev)).size > 12);
  for (const x of t.filter(y => ['büyük harf', 'takma ad', 'küçük harf'].includes(y.turev) && /ali/i.test(y.sql))) assert.ok(x.sql.includes("'Ali s.b'"), x.sql);
});
