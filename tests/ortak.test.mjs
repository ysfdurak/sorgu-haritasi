// Ortak Power BI okuyucu (Measure Sieve'den): kopya bütünlüğü ve .pbix modelinin Sorgu Haritası'na bağlanması
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { unpackPowerBI, msModelToBim } from '../web/js/pbix.js';
import { runProject } from '../web/js/project.js';

const P = p => fileURLToPath(new URL('../' + p, import.meta.url));

test('ORT-01 Ortak okuyucu elle değiştirilmemiş: dosyalar KAYNAK.json parmak iziyle aynı', () => {
  const k = JSON.parse(readFileSync(P('web/js/ortak/KAYNAK.json'), 'utf8'));
  assert.match(k.kaynak, /measure-sieve/);
  for (const [f, h] of Object.entries(k.dosyalar)) assert.equal(createHash('sha256').update(readFileSync(P('web/js/ortak/' + f))).digest('hex'), h, f + ' Measure Sieve kopyasından farklı');
});

// Measure Sieve'in modelFromMetadata çıktısı biçiminde küçük bir model
const MS_MODEL = {
  tables: [
    { name: 'Satış', hidden: false, calculated: false, expr: '', columns: [
      { name: 'Tutar', hidden: false, calculated: false, expr: '', sortBy: null, source: 'Tutar' },
      { name: 'ÜrünKodu', hidden: true, calculated: false, expr: '', sortBy: null, source: 'UrunKodu' },
      { name: 'Kâr', hidden: false, calculated: true, expr: "[Tutar] * 0.2", sortBy: null, source: '' }],
      measures: [{ name: 'Toplam', expr: 'SUM(Satış[Tutar])', extras: '' }, { name: 'Eski', expr: '[Toplam] * 2', extras: '' }, { name: 'Biçimli', expr: '1', extras: 'IF([Toplam] > 0, "#,0")' }],
      queries: [{ name: 'Satış', expr: 'let K = Sql.Database("s", "d", [Query="SELECT Tutar, UrunKodu FROM dbo.Satis"]) in K', mode: 'import' }], hierarchies: [] },
    { name: 'Ürün', hidden: false, calculated: false, expr: '', columns: [
      { name: 'ÜrünKodu', hidden: false, calculated: false, expr: '', sortBy: null, source: 'Kod' },
      { name: 'Ad', hidden: false, calculated: false, expr: '', sortBy: 'Sıra', source: 'Ad' },
      { name: 'Sıra', hidden: true, calculated: false, expr: '', sortBy: null, source: 'Sira' }], measures: [], queries: [], hierarchies: [] }],
  relationships: [{ fromTable: 'Satış', fromColumn: 'ÜrünKodu', toTable: 'Ürün', toColumn: 'ÜrünKodu', active: true, crossFilter: 'both', fromCard: 'many', toCard: 'one' }],
  expressions: [], roles: [], roleDefs: [], functions: []
};

test('ORT-02 Measure Sieve modeli Sorgu Haritası model.bim biçimine eksiksiz çevrilir', () => {
  const bim = msModelToBim(MS_MODEL);
  const s = bim.model.tables[0];
  assert.equal(s.columns.find(c => c.name === 'Kâr').type, 'calculated');
  assert.equal(s.columns.find(c => c.name === 'ÜrünKodu').sourceColumn, 'UrunKodu');
  assert.match(s.measures.find(m => m.name === 'Biçimli').expression, /\[Toplam\]/, 'biçim dizesindeki başvuru da sayılır');
  assert.equal(s.partitions[0].source.type, 'm');
  assert.equal(bim.model.tables[1].columns.find(c => c.name === 'Ad').sortByColumn, 'Sıra');
  assert.deepEqual(bim.model.relationships[0], { name: 'r1', fromTable: 'Satış', fromColumn: 'ÜrünKodu', toTable: 'Ürün', toColumn: 'ÜrünKodu', crossFilteringBehavior: 'bothDirections', fromCardinality: 'many', toCardinality: 'one', isActive: true });
});

function zip(entries) {
  const loc = [], cen = []; let off = 0;
  for (const [name, data] of entries) {
    const raw = Buffer.from(data); const comp = zlib.deflateRawSync(raw); const nm = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nm.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    loc.push(lh, nm, comp); cen.push(ch, nm); off += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(cen); const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...loc, cd, end]));
}

test('ORT-03 Sıkıştırılmış modelli .pbix: model okunur, ölçüler, kullanılmayanlar ve SQL kaynağı bağlanır', async () => {
  const layout = JSON.stringify({ sections: [{ displayName: 'Sayfa 1', visualContainers: [{ config: JSON.stringify({ name: 'v1', singleVisual: { visualType: 'card', prototypeQuery: { From: [{ Name: 's', Entity: 'Satış' }], Select: [{ Measure: { Expression: { SourceRef: { Source: 's' } }, Property: 'Toplam' }, Name: 'Satış.Toplam' }, { Column: { Expression: { SourceRef: { Source: 's' } }, Property: 'Kâr' }, Name: 'Satış.Kâr' }] } } }) }] }] });
  const lay16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(layout, 'utf16le')]);
  const pbix = zip([['DataModel', Buffer.from('XPress9 yerine sahte')], ['Report/Layout', lay16]]);
  const r = await unpackPowerBI('Satış.pbix', pbix, { modelReader: () => MS_MODEL });
  assert.ok(r.text, 'model metni döner'); assert.ok(!r.partial);
  const p = runProject([{ name: 'Satış.pbix', sql: r.text, layout: r.layout, pbir: r.pbir }, { name: 'yukle.sql', sql: 'INSERT INTO dbo.Satis (Tutar, UrunKodu) SELECT Tutar, Kod FROM stg.Satis;' }], { dialect: 'tsql' });
  const g = p.powerbi[0];
  assert.equal(g.hasModel, true); assert.equal(g.measures.length, 3);
  assert.deepEqual(g.unusedMeasures.map(m => m.name).sort(), ['Biçimli', 'Eski']);
  assert.ok(g.columns.find(c => c.name === 'Tutar').sql.length > 0, 'Power BI sütunu SQL kaynağına bağlanır');
  // Okuyucu hata verirse (korumalı dosya vb.) eski davranış: not döner, çökme yok
  const r2 = await unpackPowerBI('k.pbix', pbix, { modelReader: () => { throw new Error('protected'); } });
  assert.equal(r2.note, 'pbixCompressed'); assert.ok(r2.layout);
});

test('ORT-04 Kullanılmayan kararı Measure Sieve motorundan: hiyerarşi düzeyi, tablo anahtarı, sıralama sütunu ve tablosuz sütun başvurusu "kullanılıyor"', async () => {
  const { ortakYukle } = await import('../web/js/pbiusage.js'); await ortakYukle();
  const tm = `table Tarih
	column Tarih
		dataType: dateTime
		isKey
		sourceColumn: Tarih
	column Ceyrek
		sourceColumn: Ceyrek
		sortByColumn: CeyrekNo
	column CeyrekNo
		sourceColumn: CeyrekNo
	column Gereksiz
		sourceColumn: Gereksiz
	hierarchy Mali
		level Ceyrek
			column: Ceyrek
`;
  const tm2 = `table Satis
	measure Magazalar = DISTINCTCOUNT([Magaza])
	measure Eski = SUM(Satis[Tutar])
	column Magaza
		sourceColumn: Magaza
	column Tutar
		sourceColumn: Tutar
`;
  const sel = [
    { Measure: { Expression: { SourceRef: { Source: 's' } }, Property: 'Magazalar' }, Name: 'Satis.Magazalar' },
    { HierarchyLevel: { Expression: { Hierarchy: { Expression: { SourceRef: { Source: 't' } }, Hierarchy: 'Mali' } }, Level: 'Ceyrek' }, Name: 'Tarih.Mali.Ceyrek' }];
  const layout = JSON.stringify({ sections: [{ displayName: 'S', visualContainers: [{ config: JSON.stringify({ name: 'v', singleVisual: { visualType: 'columnChart', prototypeQuery: { From: [{ Name: 's', Entity: 'Satis' }, { Name: 't', Entity: 'Tarih' }], Select: sel } } }) }] }] });
  const p = runProject([{ name: 'R.SemanticModel/definition/tables/Tarih.tmdl', sql: tm }, { name: 'R.SemanticModel/definition/tables/Satis.tmdl', sql: tm2 }, { name: 'R.Report/report.json', sql: layout }], { dialect: 'tsql' });
  const g = p.powerbi[0];
  assert.equal(g.usageEngine, 'measure-sieve');
  assert.deepEqual(g.unusedMeasures.map(m => m.name), ['Eski']);
  assert.deepEqual(g.unusedColumns.map(c => c.name).sort(), ['Gereksiz', 'Tutar']);
  assert.ok(g.unusedMeasures[0].file, 'dosya ve satır bilgisi korunur');
});

test('ORT-05 Model tam okunamadıysa (birleştirme çakışması) boş liste "temiz" gibi görünmez: okunamayan yer yazılır', async () => {
  const { ortakYukle } = await import('../web/js/pbiusage.js'); await ortakYukle();
  const tablo = bozuk => `table Satis\n\tmeasure Magazalar = DISTINCTCOUNT(Satis[Magaza])\n${bozuk ? '<<<<<<< HEAD\n' : ''}\tmeasure Eski = 1\n\tcolumn Magaza\n\t\tsourceColumn: Magaza\n`;
  const layout = JSON.stringify({ sections: [{ displayName: 'S', visualContainers: [{ config: JSON.stringify({ name: 'v', singleVisual: { visualType: 'card', prototypeQuery: { From: [{ Name: 's', Entity: 'Satis' }], Select: [{ Measure: { Expression: { SourceRef: { Source: 's' } }, Property: 'Magazalar' }, Name: 'Satis.Magazalar' }] } } }) }] }] });
  const kos = bozuk => runProject([{ name: 'R.SemanticModel/definition/tables/Satis.tmdl', sql: tablo(bozuk) }, { name: 'R.Report/report.json', sql: layout }], { dialect: 'tsql' }).powerbi[0];
  const saglam = kos(false), cakisma = kos(true);
  assert.deepEqual(saglam.unusedMeasures.map(m => m.name), ['Eski']);
  assert.deepEqual(saglam.unreadParts, []);
  assert.deepEqual(cakisma.unusedMeasures, []);
  assert.match(cakisma.unreadParts.join(' '), /Satis\.tmdl:3/);
});
