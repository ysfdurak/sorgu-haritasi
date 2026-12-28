// Anlam birimleri: neyin fark olduğu, neyin olmadığı. Koşma: node --test tests/altin/anlam.test.mjs (sürekli kontrol iş akışında)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { metinFarki, bolumler, tekBicim, temizle, alanlar, GORUNMEZ } from './anlam.mjs';

const M = `## İfade 1/1 · SQL Server
Bu sorgu 2 tablodan 2 sütun üretiyor. Risk bulunmadı.

### Harita
- **Sonuç** (sonuç, satır 1) ← satis; musteri [INNER JOIN: m.id = s.mid]
- **q** (CTE, satır 3) ← kalem

### Çıktı sütunları ve kökeni
- ad (doğrudan) ← musteri.ad
- toplam (hesap) ← satis.adet, satis.tutar

### Riskler
- **Orta** · satır 3 · tutar >= 5 hiç satır bırakmaz
- **Orta** · satır 7 · LIKE '%x'

| Dosya | Yüksek | Orta | Yazdığı |
|---|---:|---:|---|
| a.sql | 3 |  | x, y |
| b.sql | 1 | 2 |  |

\`\`\`sql
SELECT a, b
FROM t
\`\`\`
`, d = (...l) => l.reduce((s, [a, b]) => { assert.ok(s.includes(a), a); return s.replaceAll(a, b); }, M);

for (const [ad, y] of Object.entries({
  'başlık düzeyi ve ayırma çizgisi': d(['### ', '#### '], ['\n#### Riskler', '\n---\n\n#### Riskler']), 'başlık bir üst düzeyde': d(['### ', '# ']), 'boş satırlar': d(['\n', '\n\n']).replace(/```sql[^]*```/, x => x.replace(/\n\n/g, '\n')),
  'orta nokta yerine boşluk': d([' · ', ' ']), 'kalın yazı kalktı': d(['**', '']), 'madde imi': d(['\n- ', '\n* ']), 'paragraf ikiye bölündü': d(['üretiyor. Risk', 'üretiyor.\n\nRisk']), 'ok yeni satırda': d([' ← ', '\n  ← ']),
  'ok yeni satırda, girintisiz ve boş satırdan sonra': d([' ← ', '\n\n← ']), 'bulgu başlığı alt satırda': d([' · tutar', '\n  tutar'], [' · LIKE', '\n  LIKE']), 'kaynak sırası': d(['satis; musteri [INNER JOIN: m.id = s.mid]', 'musteri [INNER JOIN: m.id = s.mid]; satis'], ['satis.adet, satis.tutar', 'satis.tutar, satis.adet']),
  'maddeler yer değiştirdi': d(["- **Orta** · satır 3 · tutar >= 5 hiç satır bırakmaz\n- **Orta** · satır 7 · LIKE '%x'", "- **Orta** · satır 7 · LIKE '%x'\n- **Orta** · satır 3 · tutar >= 5 hiç satır bırakmaz"]), 'tablo satırları ve hizası': d(['| a.sql | 3 |  | x, y |\n| b.sql | 1 | 2 |  |', '|b.sql|1|2||\n|a.sql|3||y, x|'], ['---:', ':---']),
  'kod girintisi': d(['\nFROM t', '\n    FROM   t']), 'CRLF': d(['\n', '\r\n']), 'yer değiştirme ve bölme birlikte': d([" (sonuç, satır 1) ← ", " (sonuç, satır 1)\n  ← "], ["- **Orta** · satır 3 · tutar >= 5 hiç satır bırakmaz\n- **Orta** · satır 7 · LIKE '%x'", "- **Orta** · satır 7 · LIKE '%x'\n- **Orta** · satır 3 ·\n  tutar >= 5 hiç satır bırakmaz"])
})) test('Fark değil: ' + ad, () => assert.equal(metinFarki(M, y), null));

for (const [ad, y] of Object.entries({
  'bir sözcük silindi': d([' hiç satır', ' satır']), 'sayı değişti': d(['satır 7', 'satır 8']), 'iki sayı yer değiştirdi': d(['satır 3 · tutar', 'satır @ · tutar'], ['satır 7', 'satır 3'], ['satır @', 'satır 7']), '>= yerine =': d(['>=', '=']), 'yüzde kayboldu': d(["'%x'", "'x'"]), 'ok ters döndü': d(['ad (doğrudan) ← musteri.ad', 'musteri.ad ← ad (doğrudan)']),
  'düzey değişti': d(['**Orta** ·', '**Bilgi** ·']), 'hücre kaydı': d(['| a.sql | 3 |  | x', '| a.sql |  | 3 | x']), 'çıktı sütunlarının sırası': d(['- ad (doğrudan) ← musteri.ad\n- toplam (hesap) ← satis.adet, satis.tutar', '- toplam (hesap) ← satis.adet, satis.tutar\n- ad (doğrudan) ← musteri.ad']),
  'madde başka bölümde': d(['- **q** (CTE, satır 3) ← kalem\n', ''], ['### Riskler\n', '### Riskler\n- **q** (CTE, satır 3) ← kalem\n']), 'kod sırası': d(['SELECT a, b\nFROM t', 'FROM t\nSELECT a, b']), 'seçilen sütunların sırası': d(['SELECT a, b', 'SELECT b, a']), 'bölüm kayboldu': M.slice(0, M.indexOf('### Riskler')), 'aynı cümle iki kez': d(['Risk bulunmadı.', 'Risk bulunmadı. Risk bulunmadı.']),
  'başlık adı değişti': d(['### Harita', '### Şema']), 'satır bölünürken sözcük düştü': d([' hiç satır bırakmaz', '\n  satır bırakmaz']), 'alt çizgi': d(['s.mid', 's_mid'])
})) test('Fark: ' + ad, () => assert.ok(metinFarki(M, y)));

test('Bölünen satır metinde iki kez geçse de fark değildir (dördüncü ölçümün örneği)', () => {
  assert.equal(metinFarki('Risk yok.\nBu sorgu okur. Risk yok.', 'Risk yok.\nBu sorgu okur.\nRisk yok.'), null); assert.ok(metinFarki('Risk yok.\nBu sorgu okur. Risk yok.', 'Risk yok.\nBu sorgu okur.'));
  const o = metinFarki('- bir\n- iki\n- üç dört beş', '- bir\n- iki\n- üç dört altı'); assert.match(o.eski, /beş/); assert.match(o.yeni, /altı/);
});
test('Aynı adlı iki bölümün içeriği yer değiştirirse farktır', () => assert.ok(metinFarki('## 1\n### Özet\na tablosu\n## 2\n### Özet\nb tablosu', '## 1\n### Özet\nb tablosu\n## 2\n### Özet\na tablosu')));
test('Uyarlayıcı bölümü, maddeyi ve hücreyi biçimden bağımsız okur', () => {
  const o = m => bolumler(m).map(b => [b.baslik, b.maddeler, b.tablo, b.kod]), y = d(['### ', '# '], ['**', ''], [' ← ', '\n  ← '], [' · ', ' ']); assert.deepEqual(o(y), o(M)); assert.match(tekBicim(y), /^- q \(CTE, satır 3\) ← kalem$/m);
});
test('Sonuç nesnesi: alan sırası, dizi sırası ve görünmeyen alan fark değil; değer, kaybolan alan ve veri olan anahtar farktır', () => {
  const y = (a, b) => JSON.stringify(temizle(a).sort()) !== JSON.stringify(temizle(b).sort()), A = { ad: 'x', bulgu: [{ line: 3, sev: 'high', id: 'f0' }, { line: 4, sev: 'mid' }] };
  assert.equal(y(A, { bulgu: [{ sev: 'mid', line: 4, node: 's0:table:1' }, { sev: 'high', line: 3 }], ad: 'x' }), false);
  for (const b of [{ ...A, ad: 'y' }, { ad: 'x' }, { ...A, bulgu: [{ line: 4, sev: 'high' }, { line: 3, sev: 'mid' }] }]) assert.equal(y(A, b), true);
  assert.deepEqual([...alanlar({ ruleCounts: { eqNull: 1 }, a: { b: 1 }, m: new Map([['t', { c: 1 }]]) })].sort(), ['.a', '.a.b', '.m', '.m.*.c', '.ruleCounts']);
  for (const g of ['line', 'title', 'text', 'rule', 'sev', 'name', 'cond', 'from', 'to']) assert.ok(!(g in GORUNMEZ), g + ' kullanıcıya görünür');
});
test('Maddenin kod bloğu maddeyle birlikte yer değiştirir; başka maddeye geçerse farktır', () => {
  const m = (a, b) => `- bir\n\n  \`\`\`sql\n  ${a}\n  WHERE x\n  \`\`\`\n- iki\n\n  \`\`\`sql\n  ${b}\n  \`\`\``, M2 = m('SELECT 1', 'SELECT 2');
  assert.equal(metinFarki(M2, '- iki\n\n  ```sql\n  SELECT 2\n  ```\n- bir\n\n  ```sql\n  SELECT 1\n  WHERE x\n  ```'), null); assert.ok(metinFarki(M2, m('SELECT 2', 'SELECT 1')));
});
const sirali = (ad, a, b) => test('Sıra farktır: ' + ad, () => { assert.ok(metinFarki(a, b)); assert.equal(metinFarki(a, a.replace(/\n/g, '\n\n')), null); });
sirali('bulguların önemi', '## Riskler\n- **Yüksek** · satır 5 · Kartezyen\n- **Bilgi** · satır 1 · SELECT *', '## Riskler\n- **Bilgi** · satır 1 · SELECT *\n- **Yüksek** · satır 5 · Kartezyen');
sirali('ara adımlar', '## Ara adımlar\n| Adım | Besleyen |\n|---|---|\n| a | t |\n| b | a |', '## Ara adımlar\n| Adım | Besleyen |\n|---|---|\n| b | a |\n| a | t |');
sirali('en düşük puanlı dosyalar', '### En düşük puanlı dosyalar\n- a.sql: 20 (Yüksek 1)\n- b.sql: 90 (Yüksek 0)', '### En düşük puanlı dosyalar\n- b.sql: 90 (Yüksek 0)\n- a.sql: 20 (Yüksek 1)');
sirali('puana göre dosya tablosu', '## Files (by score, lowest first)\n| File | Score |\n|---|---:|\n| a | 20 |\n| b | 90 |', '## Files (by score, lowest first)\n| File | Score |\n|---|---:|\n| b | 90 |\n| a | 20 |');
sirali('en sık bulgular', '## En sık bulgular\n- A: 9\n- B: 1', '## En sık bulgular\n- B: 1\n- A: 9');
sirali('numaralı satırlar', '1. önce yedek al\n2. sonra sil', '2. sonra sil\n1. önce yedek al');
test('Sıra fark değil: eşit değerliler, bölümler (kapanış cümlesi kalırken) ve kalın satır başlık', () => {
  const es = (a, b) => assert.equal(metinFarki(a, b), null, b);
  es('## Riskler\n- **Orta** · satır 1 · a\n- **Orta** · satır 2 · b\n- **Bilgi** · satır 3 · c', '## Riskler\n- **Orta** · satır 2 · b\n- **Orta** · satır 1 · a\n- **Bilgi** · satır 3 · c');
  es('## En sık bulgular\n- A: 3\n- B: 3', '## En sık bulgular\n- B: 3\n- A: 3');
  es('## Besleme\n- a → b\n\n## Metrik\n- m: x\n\n_Araçla hazırlandı._', '## Metrik\n- m: x\n\n## Besleme\n- a → b\n\n_Araçla hazırlandı._');
  es('### Çıktı sütunları\n- a ← t.a\n\n### Riskler\n- b', '**Çıktı sütunları**\n- a ← t.a\n\n**Riskler**\n- b'); assert.equal(bolumler('x\n\n**Çıktı sütunları**\n- a')[1].baslik, 'Çıktı sütunları'); assert.equal(bolumler('**Kullanılmayan ölçüler:**\na, b').length, 1);
  assert.ok(metinFarki('## A\n- x\n\nBiter.', '## A\n- x')); assert.ok(metinFarki('## A\n- x\n\nBiter.', '## A\n- x\n\nBaşlar.'));
});
