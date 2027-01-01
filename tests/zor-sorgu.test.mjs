// 0.16.0: kısa örnekte geçen kural uzun sorguda da çalışmalı. 300+ satırlık, 20+ join'li, iç içe CTE'li sorgu her lehçede:
// temizken uyarı yok, on adım ötedeki sütunun kaynağı doğru, içine konan her hata bulunuyor, süre sınırda.
import test from 'node:test';
import assert from 'node:assert/strict';
import { run, outputsOf } from '../web/js/core.js';
import { sina, hatalar, zorlar } from '../tools/zor-sinav.mjs';

// Zincir: a0 satırdan başlar; her adım bir öncekini okur, üç sözlük tablosu ve bir toplam alt sorgusu bağlar
export function zorSorgu(adim = 10) {
  const L = ['WITH a0 AS (', '  SELECT', '    s.siparis_id,', '    s.musteri_id,', '    s.urun_id,', '    s.depo_id,', '    s.tarih,', '    s.miktar * s.birim_fiyat AS tutar', '  FROM satis.siparis_satir s', '  WHERE s.iptal_tarihi IS NULL', ')'];
  for (let i = 1; i <= adim; i++) L.push(`, a${i} AS (`, '  SELECT', '    o.siparis_id,', '    o.musteri_id,', '    o.urun_id,', '    o.depo_id,', '    o.tarih,', `    m${i}.bolge_id AS bolge${i},`, '    CASE', `      WHEN u${i}.iade_tarihi IS NULL THEN o.tutar * k${i}.oran`, '      ELSE 0', '    END AS tutar', `  FROM a${i - 1} o`, `  JOIN tanim.musteri m${i} ON m${i}.musteri_id = o.musteri_id`, `  JOIN tanim.urun u${i} ON u${i}.urun_id = o.urun_id`,
    '  LEFT JOIN (', '    SELECT', '      x.depo_id,', '      MAX(x.oran) AS oran', '    FROM tanim.depo_oran x', `    WHERE x.surum = ${i}`, '    GROUP BY x.depo_id', `  ) k${i} ON k${i}.depo_id = o.depo_id`, `  WHERE u${i}.grup_id <> ${i}`, ')');
  L.push('SELECT', '  b.bolge_ad,', '  d.depo_ad,', '  SUM(z.tutar) AS ciro', `FROM a${adim} z`, `JOIN tanim.bolge b ON b.bolge_id = z.bolge${adim}`, 'JOIN tanim.depo d ON d.depo_id = z.depo_id', 'GROUP BY b.bolge_ad, d.depo_ad', 'ORDER BY ciro DESC');
  return L.join('\n');
}
const D = ['tsql', 'postgres', 'mysql', 'oracle', 'bigquery', 'snowflake', 'databricks', 'sqlite'];
test('zor sorgu: temizken yüksek ve orta uyarı yok, kaynaklar on adım geriden doğru', () => {
  const q = zorSorgu(12), satir = q.split('\n').length; assert.ok(satir > 300, String(satir));
  for (const d of D) {
    const t = Date.now(), r = run(q, { dialect: d }), ms = Date.now() - t; assert.ok(ms < 1500, `${d}: ${ms} ms`); assert.deepEqual(r.issues, [], d);
    assert.deepEqual(r.findings.filter(f => f.sev !== 'info').map(f => `${f.rule}:${f.line}`), [], d);
    const k = [...new Set(outputsOf(r, 0).find(o => o.name === 'ciro').sources.map(s => `${s.table}.${s.column}`))].sort(); assert.deepEqual(k, ['satis.siparis_satir.birim_fiyat', 'satis.siparis_satir.miktar', 'tanim.depo_oran.oran', 'tanim.urun.iade_tarihi'], d);
  }
});
test('zor sorgu: içine konan her hata bulunur', () => {
  const q = zorSorgu(12);
  for (const d of D) { const n = hatalar(q, d).length; assert.ok(n >= 48, `${d}: ${n}`); const { T, kacan } = sina([{ ad: d, sql: q, d }], 60); assert.deepEqual(kacan, [], d); assert.equal(Object.keys(T).length, 3); }
  assert.equal(zorlar([{ ad: 'z', sql: q }]).length, 1);
});
test("join'in iki yanı aynı tablo: katalog tablosunda, başka join bağlasa da ve USING zincirinde bulunur", () => {
  const c = (q, d = 'postgres') => run(q, { dialect: d }).findings.filter(f => f.rule === 'cartesianJoin').map(f => f.sev).join();
  assert.equal(c('SELECT d.a, r.x FROM sys.indexes d JOIN sys.tables r ON r.object_id = r.object_id', 'tsql'), 'high');
  assert.equal(c('SELECT t.a, r.x FROM t JOIN r ON t.c = t.d JOIN q ON q.i = t.i AND q.r = r.r'), 'high'); assert.equal(c('SELECT t.a, r.x FROM t JOIN r ON t.c = t.d WHERE t.e = r.e'), 'mid');
  assert.equal(c('SELECT o.a FROM pg_class c JOIN pg_operator o ON o.oid = qual.opno'), ''); assert.equal(c('SELECT t.a, r.x FROM t JOIN r ON r.c = t.d'), '');
  assert.equal(c("SELECT r.a, v.g FROM sonuc r JOIN sozluk v ON v.sozluk_id = 'LOINC'"), 'info'); assert.equal(c('SELECT n.a FROM n JOIN dbo.nesne o ON o.object_id = @object_id', 'tsql'), 'info'); assert.equal(c('SELECT n.a FROM n JOIN dbo.nesne o ON o.tur = @tur', 'tsql'), 'high');
});
test('WITH … UPDATE / DELETE / INSERT … RETURNING: adımlar birbirine bağlı, dönen sütunların kaynağı doğru, uyarı iki kez çıkmaz', () => {
  const k = q => { const r = run(q, { dialect: 'postgres' }), i = r.stats.length - 1; return outputsOf(r, i).map(o => `${o.name}<${o.sources.map(s => `${s.table}.${s.column}`)}`).join(' '); };
  assert.equal(k('WITH c AS (SELECT t.id, t.ad FROM pg.t AS t), u AS (UPDATE pg.k SET x = 1 FROM c AS d WHERE k.id = d.id RETURNING k.id, d.ad AS ad2) SELECT u.id, u.ad2 FROM u'), 'id<pg.k.id ad2<pg.t.ad');
  assert.equal(k('WITH y AS (INSERT INTO kayit (a) VALUES (1) RETURNING id, a) SELECT y.id FROM y'), 'id<kayit.id');
  const r = run('WITH c AS (SELECT t.id FROM pg.t t WHERE t.x = NULL), u AS (UPDATE pg.k SET x = 1 FROM c WHERE k.id = c.id RETURNING k.id) SELECT u.id FROM u JOIN c ON c.id = u.id', { dialect: 'postgres' });
  assert.equal(r.findings.filter(f => f.rule === 'eqNull').length, 1);
});
test('Oracle: & değişkeninin ardından virgülsüz gelen sütun, sabit liste, dışa bağlı virgüllü alt sorgu, ROWNUM >= 1', () => {
  const o = q => { const r = run(q, { dialect: 'oracle' }); return [outputsOf(r, 0).map(x => x.name).join(), r.issues.length, r.findings.filter(f => f.sev !== 'info').map(f => f.rule).join()]; };
  assert.deepEqual(o('SELECT j.a,\n&ek_sutunlar\nj.miktar, j.b\nFROM job j'), ['a,(adsız 1),miktar,b', 0, '']); assert.deepEqual(o('SELECT j.a, &kol takma FROM job j'), ['a,takma', 0, '']);
  assert.equal(o('SELECT c.a, n.n FROM cc c, (SELECT 1 AS n FROM dual UNION ALL SELECT 2 FROM dual) n WHERE c.id = :p')[2], ''); assert.equal(o('SELECT h.a FROM h WHERE h.b = 1 AND ROWNUM >= 1')[2], '');
  assert.equal(o('SELECT s.id, (SELECT SUM(a.t) FROM a, b WHERE a.x = s.x AND b.y = s.y) AS t FROM s')[2], ''); assert.equal(o('SELECT s.id, (SELECT SUM(a.t) FROM a, b WHERE a.x = s.x AND b.y = 3) AS t FROM s')[2], 'cartesianComma');
});
