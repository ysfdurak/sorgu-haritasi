// 0.5.0: Excel çıktısı. Geçerli ZIP (CRC dahil), beklenen sayfalar, formül enjeksiyonu yok, XML kaçışlı.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { xlsx, projectXlsx } from '../web/js/xlsx.js';
import { runProject, projectMarkdown } from '../web/js/project.js';

const dec = new TextDecoder();
function unzip(b) { // yalnız store ZIP okur; CRC'yi de doğrular
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); const out = {}; let p = 0;
  while (v.getUint32(p, true) === 0x04034b50) {
    const crc = v.getUint32(p + 14, true), size = v.getUint32(p + 18, true), nl = v.getUint16(p + 26, true), el = v.getUint16(p + 28, true);
    const name = dec.decode(b.subarray(p + 30, p + 30 + nl)); const data = b.subarray(p + 30 + nl + el, p + 30 + nl + el + size);
    let c = 0xFFFFFFFF; for (const x of data) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; }
    assert.equal((c ^ 0xFFFFFFFF) >>> 0, crc, 'CRC ' + name);
    out[name] = dec.decode(data); p += 30 + nl + el + size;
  }
  assert.equal(v.getUint32(b.length - 22, true), 0x06054b50, 'ZIP sonu');
  return out;
}

test('xlsx: geçerli ZIP, sayfalar, metin hücresi (formül değil), kaçışlama', () => {
  const z = unzip(xlsx([{ name: 'A/B:[x]', rows: [['Başlık', 'Sayı'], ['=HYPERLINK("http://kotu")', 3], ['<script>&"', 4.5]] }]));
  assert.ok(z['xl/workbook.xml'].includes('name="A B  x "'), 'sayfa adındaki yasak karakterler temizlenir');
  const s = z['xl/worksheets/sheet1.xml'];
  assert.ok(s.includes('t="inlineStr"><is><t xml:space="preserve">=HYPERLINK'), '= ile başlayan metin formül değil metin');
  assert.ok(!s.includes('<f>'), 'formül hücresi yok');
  assert.ok(s.includes('&lt;script&gt;&amp;&quot;') && s.includes('<v>4.5</v>'));
  assert.ok(s.includes('state="frozen"') && s.includes('<autoFilter ref="A1:B3"/>'));
});

test('proje Excel: 6 sayfa ve bulgu satırları', () => {
  const p = runProject([{ name: 'a.sql', sql: 'SELECT x FROM t WHERE y = NULL' }, { name: 'b.sql', sql: 'INSERT INTO r.T (x) SELECT x FROM t' }], { dialect: 'tsql' });
  const z = unzip(projectXlsx(p, 'tr'));
  assert.equal(Object.keys(z).filter((n) => n.startsWith('xl/worksheets/')).length, 6);
  assert.match(z['xl/workbook.xml'], /Özet.*Dosyalar.*Bulgular.*Tablolar.*Metrikler.*Besleme/);
  assert.match(z['xl/worksheets/sheet3.xml'], /a\.sql.*yüksek.*eqNull/s);
});

test('tabloyu okuyan 1.200 dosya: liste adın ortasından kesilmez, dışarıda kalan sayı yazar (1 Ocak 2027)', () => {
  const adlar = Array.from({ length: 1200 }, (_, i) => `raporlama/yordamlar/dbo.usp_Rapor_${i}.sql`);
  const p = runProject(adlar.map(name => ({ name, sql: 'SELECT x FROM dbo.Ortak' })), { dialect: 'tsql' });
  for (const [dil, re] of [['tr', / … ve (\d+) dosya daha<\/t>/], ['en', / … and (\d+) more files<\/t>/]]) {
    const hucre = unzip(projectXlsx(p, dil))['xl/worksheets/sheet4.xml'].match(/preserve">(raporlama[^<]*<\/t>)/)[1];
    const yazan = hucre.replace(re, '').split(', ');
    assert.ok(yazan.every(a => adlar.includes(a)), yazan.at(-1)); assert.equal(new Set(yazan).size + Number(re.exec(hucre)[1]), 1200); assert.ok(hucre.length < 32767);
  }
  const az = unzip(projectXlsx(runProject([{ name: 'a.sql', sql: 'SELECT x FROM dbo.Ortak' }], { dialect: 'tsql' }), 'tr'))['xl/worksheets/sheet4.xml'];
  assert.ok(az.includes('>a.sql<') && !az.includes('dosya daha'));
});

test('sorgusu olmayan dosya temiz sayılmaz, ayrı yazılır (1 Ocak 2027)', () => {
  const p = runProject([{ name: 'bos1.sql', sql: '' }, { name: 'bos2.sql', sql: '-- yalnız not\n' }, { name: 'iyi.sql', sql: 'SELECT a.x FROM dbo.t a' }], { dialect: 'tsql' });
  assert.deepEqual([p.totals.filesClean, p.totals.filesEmpty, p.totals.files], [1, 2, 3]);
  assert.match(projectMarkdown(p, 'tr'), /1 dosya temiz, 2 dosyada sorgu yok\./); assert.match(projectMarkdown(p, 'en'), /1 clean, 2 without a query\./);
  assert.doesNotMatch(projectMarkdown(runProject([{ name: 'iyi.sql', sql: 'SELECT a.x FROM dbo.t a' }], { dialect: 'tsql' }), 'tr'), /sorgu yok/);
});
