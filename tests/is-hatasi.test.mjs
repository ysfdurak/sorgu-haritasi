// İş hayatında yapılan hatalar (0.16.0): her kalıbın hatalı yazımı söylenir, doğru eşi söylenmez; aynı hata uzun sorguda da bulunur.
import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';
import { findingText } from '../web/js/i18n.js';
import { yerlestir, kur, say } from '../tools/hata-kaliplari.mjs';

const kur_ = (q, d = 'postgres') => run(q, { dialect: d }).findings.filter(f => f.sev !== 'info').map(f => f.rule);
const CIFT = [
  ['unionOrder', "SELECT s.sehir, s.tutar FROM satis s UNION ALL SELECT i.tutar, i.sehir FROM iade i", "SELECT s.sehir, s.tutar FROM satis s UNION ALL SELECT i.sehir, i.tutar FROM iade i"],
  ['unionOrder', "SELECT 1 AS a, t.b FROM t UNION SELECT u.b, 2 AS a FROM u", "SELECT k.a, k.b FROM k UNION SELECT k.b, k.a FROM k"], // iki yön bilerek toplanır
  ['insertSwap', "INSERT INTO ozet (sehir, kanal) SELECT s.kanal, s.sehir FROM satis s", "INSERT INTO satir (borc, alacak) SELECT s.alacak, s.borc FROM satir s"], // ters kayıt
  ['copyPaste', "SELECT SUM(CASE WHEN s.ay = 1 THEN s.tutar END) AS ocak, SUM(CASE WHEN s.ay = 1 THEN s.tutar END) AS subat FROM satis s", "SELECT SUM(CASE WHEN s.ay = 1 THEN s.tutar END) AS stok, SUM(CASE WHEN s.ay = 1 THEN s.tutar END) AS stok_adet FROM satis s"],
  ['rowNumberUnused', "SELECT x.id FROM (SELECT s.id, ROW_NUMBER() OVER (PARTITION BY s.m ORDER BY s.id) AS rn FROM s) x", "SELECT x.id FROM (SELECT s.id, ROW_NUMBER() OVER (PARTITION BY s.m ORDER BY s.id) AS rn FROM s) x WHERE x.rn = 1"],
  ['rowNumberUnused', "SELECT x.id, y.rn FROM (SELECT s.id, ROW_NUMBER() OVER (PARTITION BY s.m ORDER BY s.id) AS rn FROM s) x JOIN y ON y.id = x.id", "SELECT x.* FROM (SELECT s.id, ROW_NUMBER() OVER (PARTITION BY s.m ORDER BY s.id) AS rn FROM s) x"],
  ['rowNumberAll', "SELECT m.ad FROM m JOIN (SELECT s.mid, ROW_NUMBER() OVER (ORDER BY s.id) AS rn FROM s) x ON x.mid = m.id AND x.rn = 1", "SELECT m.ad FROM m JOIN (SELECT s.mid, ROW_NUMBER() OVER (PARTITION BY s.mid ORDER BY s.id) AS rn FROM s) x ON x.mid = m.id AND x.rn = 1"],
  ['likeEquals', "SELECT m.id FROM m WHERE m.ad = 'Ay%'", "SELECT m.id FROM m WHERE m.oran = '100%'"],
  ['subOuterColumn', "SELECT m.ad FROM m WHERE m.id IN (SELECT m.id FROM s WHERE s.t > 1)", "SELECT m.ad FROM m WHERE m.id IN (SELECT s.mid FROM s WHERE s.t > 1)"],
  ['selfCompare', "SELECT o.id FROM o WHERE EXISTS (SELECT 1 FROM i WHERE i.id = id AND i.x = 1)", "SELECT o.id FROM o WHERE EXISTS (SELECT 1 FROM i WHERE i.id = o.id AND i.x = 1)"],
  ['andOrPrecedence', "SELECT 1 FROM b WHERE b.sirket = 5 AND b.tarih > '2026-01-01' AND b.durum = 'A' OR b.durum = 'B'", "SELECT 1 FROM b WHERE b.sirket = 5 AND b.tarih > '2026-01-01' AND (b.durum = 'A' OR b.durum = 'B')"],
  ['andOrPrecedence', "SELECT 1 FROM b WHERE b.sirket = 5 AND (b.x = 1 AND b.y = 2) OR (b.x = 3 AND b.y = 4)", "SELECT 1 FROM b WHERE b.hedef = 'HEPSI' OR b.hedef = 'YONETICI' AND b.rol = 'Y' OR b.hedef = 'KISI' AND b.kim = 1"],
  ['andOrPrecedence', "SELECT 1 FROM b WHERE b.sirket = 5 AND @kisi IS NULL OR @kisi = b.kisi", "SELECT 1 FROM b WHERE @secim = 1 OR @secim <> 1 AND b.stok = 1", 'tsql'],
  ['caseUnreachable', "SELECT CASE WHEN a.x = 1 AND a.y IS NULL THEN 1 WHEN a.x = 1 AND a.y IS NULL THEN 2 END FROM a", "SELECT CASE WHEN a.t LIKE '%/*bir*/%' THEN 1 WHEN a.t LIKE '%/*iki*/%' THEN 2 END FROM a"],
  ['caseUnreachable', "SELECT CASE WHEN a.d = 'K' THEN 1 WHEN a.d = 'K' AND a.y = 2 THEN 2 END FROM a", "SELECT CASE WHEN a.d = 'K' AND a.y = 2 THEN 2 WHEN a.d = 'K' THEN 1 END FROM a"],
  ['alwaysFalse', "SELECT CASE WHEN a.g = 'Paz' AND a.g = 'Cmt' THEN 1 ELSE 0 END FROM a", "SELECT CASE WHEN a.g = 'Paz' OR a.g = 'Cmt' THEN 1 ELSE 0 END FROM a"],
  ['emptyRange', "SELECT 1 FROM a WHERE a.kod BETWEEN '20312' AND '20310'", "SELECT 1 FROM a WHERE a.kod BETWEEN 'b9' AND 'a10'"],
  ['cartesianJoin', "SELECT a.x, c.y FROM a JOIN b ON b.i = a.i JOIN c ON b.i = a.i WHERE c.k = a.k", "SELECT a.x, c.y FROM a JOIN b ON b.i = a.i JOIN c ON c.i = a.i WHERE c.k = a.k"],
  ['scalarManyRows', "SELECT 1 FROM a WHERE a.i = (SELECT DISTINCT b.i FROM b WHERE b.t = 2)", "SELECT 1 FROM a WHERE a.i = (SELECT b.i FROM b WHERE b.ad = 'Merkez')"],
];
test('her iş hatası söylenir, doğru eşi söylenmez, iki dilde metni vardır', () => {
  for (const [k, h, d, l] of CIFT) {
    assert.ok(kur_(h, l).includes(k), `${k} söylenmedi: ${h}`); assert.ok(!kur_(d, l).includes(k), `${k} boşuna söylendi: ${d}`);
    const f = run(h, { dialect: l || 'postgres' }).findings.find(x => x.rule === k); for (const dil of ['tr', 'en']) { const m = findingText(f, dil); for (const p of ['title', 'why', 'fix']) assert.ok(m[p] && !/undefined|null\b/.test(m[p]), `${k} ${dil} ${p}: ${m[p]}`); }
  }
});
test('UNION BY NAME adla eşlenir; Oracle yordamında parametreyle aynı adlı sütun için söylenmez', () => {
  assert.ok(!kur_('SELECT a, b FROM t UNION ALL BY NAME SELECT b, a FROM u', 'databricks').includes('unionOrder'));
  assert.ok(!kur_('SELECT a, b FROM t UNION ALL BY NAME ON (b) (SELECT b, a FROM u)', 'bigquery').includes('unionOrder'));
  for (const d of ['mysql', 'tsql']) assert.ok(!kur_('CREATE PROCEDURE p(IN durum INT) BEGIN INSERT INTO h(a) SELECT s.tutar FROM satis s WHERE s.durum = durum; END', d).includes('selfCompare')); // MySQL'de parametre sütundan önce gelir
  assert.ok(!run('CREATE PROCEDURE p (id IN NUMBER) IS n NUMBER; BEGIN SELECT COUNT(*) INTO n FROM o WHERE EXISTS (SELECT 1 FROM i WHERE i.id = id); END;', { dialect: 'oracle' }).findings.some(f => f.rule === 'selfCompare'));
});

// Uzun sorgu: 8 adım, 20'den çok join; 30 kalıptan uyanlar yerleştirilir. Kısa örnekte çalışıp burada kaçan kural ölçüyü düşürür.
const adim = i => `a${i} AS (
  SELECT s.siparis_id, s.musteri_id, m.sehir, u.kategori, s.tarih,
         SUM(CASE WHEN s.durum = 'ODENDI' THEN s.tutar ELSE 0 END) AS odenen_${i},
         SUM(CASE WHEN s.durum = 'IADE' THEN 1 ELSE 0 END) AS iade_${i},
         CASE WHEN m.puan > 90 AND m.aktif = 1 THEN 'A' WHEN m.puan > 50 AND m.aktif = 1 THEN 'B' WHEN m.puan > 10 THEN 'C' ELSE 'D' END AS sinif
  FROM siparis_${i} s
  JOIN musteri m ON m.musteri_id = s.musteri_id
  LEFT JOIN urun u ON u.urun_id = s.urun_id AND u.dil = 'TR'
  JOIN depo d ON d.depo_id = s.depo_id
  WHERE s.durum IN ('ODENDI', 'IADE') AND s.kanal NOT IN ('TEST', 'DENEME') AND m.ad LIKE 'A%'
    AND s.silinme IS NULL AND (d.tip = 'ANA' OR d.tip = 'BOLGE')
    AND s.urun_id IN (SELECT k.urun_id FROM kampanya k WHERE k.yil = 2026)
    AND EXISTS (SELECT 1 FROM sevk v WHERE v.siparis_id = s.siparis_id AND v.tamam = 1)
  GROUP BY s.siparis_id, s.musteri_id, m.sehir, u.kategori, s.tarih, m.puan, m.aktif)`;
const UZUN = `WITH ${[1, 2, 3, 4, 5, 6, 7, 8].map(adim).join(',\n')},
son AS (SELECT a1.musteri_id, a1.sehir, ROW_NUMBER() OVER (PARTITION BY a1.musteri_id ORDER BY a1.tarih DESC, a1.siparis_id) AS rn FROM a1)
SELECT son.musteri_id, son.sehir, a2.odenen_2 FROM son JOIN a2 ON a2.musteri_id = son.musteri_id WHERE son.rn = 1 AND a2.odenen_2 > 0
${[3, 4, 5, 6, 7, 8].map(i => `UNION ALL\nSELECT a${i}.musteri_id, a${i}.sehir, a${i}.odenen_${i} FROM a${i}`).join('\n')}`;
test('uzun sorguya yerleştirilen iş hataları bulunur (sekiz lehçe)', () => {
  assert.ok(UZUN.split('\n').length > 120);
  for (const d of ['tsql', 'postgres', 'mysql', 'oracle', 'bigquery', 'snowflake', 'databricks', 'sqlite']) {
    const S = [{ sql: UZUN, d, ad: d }], C = kur(S), { T, kacan } = say(S, C, run), turler = Object.keys(T);
    for (const t of ['solWhere', 'eqNull', 'ayniTablo', 'baskaTakma', 'andOr', 'celiski', 'hepDogru', 'countElse', 'caseKopya', 'kopyaIfade', 'unionSira', 'likeEsit', 'rnFiltre', 'korelasyon', 'notIn']) { assert.ok(turler.includes(t), `${d}: ${t} yerleştirilemedi`); assert.equal(T[t].bulunan, T[t].yerlestirilen, `${d}: ${t} kaçtı\n${kacan.join('\n')}`); }
  }
});
test('doğru uzun sorguda yüksek ve orta uyarı yok; yerleştirme satır sayısını bozmaz', () => {
  const f = run(UZUN, { dialect: 'postgres' }).findings.filter(x => x.sev !== 'info'); assert.deepEqual(f.map(x => x.rule + x.line), []);
  for (const a of yerlestir(UZUN, 'postgres')) assert.equal(a.sql.split('\n').length, UZUN.split('\n').length, a.tur);
});
