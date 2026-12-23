// 0.6.0: Power BI anlam katmanı — TMDL / model.bim / PBIR / eski düzen, DAX başvuruları, model kuralları,
// kullanılmayan alanlar, SQL sütunundan görsele etki ve akış haritası
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTmdl, parseBimModel, daxRefs, parseLegacyLayout, parsePbir, analyzeGroup } from '../web/js/powerbi.js';
import { runProject, columnImpact, impactOf, powerbiItemImpact, projectMarkdown } from '../web/js/project.js';
import { flowLayers, flowSvg } from '../web/js/flowmap.js';
import { projectXlsx } from '../web/js/xlsx.js';

const TMDL = `table Siparis
\tlineageTag: x

\tmeasure Ciro = SUM(Siparis[Tutar])
\t\tformatString: 0

\tmeasure 'Ortalama Sepet' = [Ciro] / COUNTROWS(Siparis)

\tmeasure Bozuk = SUM(Siparis[EskiTutar])

\tmeasure Kullanilmayan = MAX(Siparis[Tarih])

\tmeasure Cok = \`\`\`
\t\t\tVAR x = [Ciro]
\t\t\t// yorum: Siparis[Yok] sayılmaz
\t\t\tRETURN DIVIDE(x, 2)
\t\t\t\`\`\`
\t\tformatString: 0

\tcolumn Tutar
\t\tdataType: decimal
\t\tsourceColumn: Tutar

\tcolumn Tarih
\t\tdataType: dateTime
\t\tisHidden
\t\tsourceColumn: SiparisTarihi

\tcolumn Brut = Siparis[Tutar] * 1.2
\t\tdataType: decimal

\tpartition Siparis = m
\t\tmode: import
\t\tsource =
\t\t\t\tlet
\t\t\t\t    Kaynak = Sql.Database("srv", "dwh", [Query="SELECT s.Tutar, s.SiparisTarihi FROM dbo.Siparis s"])
\t\t\t\tin
\t\t\t\t    Kaynak
`;
const REL = `relationship r1
\tfromColumn: Siparis.Tarih
\ttoColumn: Takvim.Tarih
\tcrossFilteringBehavior: bothDirections
`;
const visual = (id, kind, table, prop) => JSON.stringify({ name: id, visual: { visualType: 'card', query: { queryState: { Values: { projections: [{ field: { [kind]: { Expression: { SourceRef: { Entity: table } }, Property: prop } } }] } } } } });
const pbip = () => [
  { name: 'P/Satis.SemanticModel/definition/tables/Siparis.tmdl', sql: TMDL },
  { name: 'P/Satis.SemanticModel/definition/relationships.tmdl', sql: REL },
  { name: 'P/Satis.Report/definition/pages/p1/page.json', sql: '{"displayName":"Özet"}' },
  { name: 'P/Satis.Report/definition/pages/p1/visuals/v1/visual.json', sql: visual('v1', 'Measure', 'Siparis', 'Ortalama Sepet') },
  { name: 'P/Satis.Report/definition/pages/p1/visuals/v2/visual.json', sql: visual('v2', 'Column', 'Siparis', 'Silinen') },
  { name: 'P/Satis.Report/definition/pages/p1/visuals/v3/visual.json', sql: visual('v3', 'Column', 'Siparis', 'Brut') },
  { name: 'P/sql/yukle.sql', sql: 'INSERT INTO dbo.Siparis (Tutar, SiparisTarihi) SELECT Net + Kdv, Tarih FROM stg.Siparis;' }
];

test('TMDL: ölçü (tek satır, çok satırlı ```), sütun özellikleri, hesaplanmış sütun, ilişki', () => {
  const m = parseTmdl(TMDL, 'x.tmdl');
  const t = m.tables[0];
  assert.equal(t.name, 'Siparis');
  assert.deepEqual(t.measures.map(x => x.name), ['Ciro', 'Ortalama Sepet', 'Bozuk', 'Kullanilmayan', 'Cok']);
  assert.match(t.measures[4].expr, /RETURN DIVIDE\(x, 2\)/);
  const tarih = t.columns.find(c => c.name === 'Tarih');
  assert.equal(tarih.sourceColumn, 'SiparisTarihi'); assert.equal(tarih.hidden, true);
  assert.equal(t.columns.find(c => c.name === 'Brut').calculated, true);
  const r = parseTmdl(REL, 'r.tmdl').relationships[0];
  assert.deepEqual(r.from, { table: 'Siparis', column: 'Tarih' }); assert.equal(r.crossFilteringBehavior, 'bothDirections');
  assert.deepEqual(parseTmdl("relationship a\n\tfromColumn: 'Satış Detay'.'Ürün Kodu'\n\ttoColumn: Ürün.Kod\n", 'r').relationships[0].from, { table: 'Satış Detay', column: 'Ürün Kodu' });
});

test('DAX başvuruları: tırnaklı tablo, metin ve yorum içi sayılmaz, fonksiyon adı tablo sanılmaz', () => {
  const r = daxRefs(`CALCULATE([Ciro], 'Satış Detay'[Bölge] = "Ege [x]", Siparis[Tutar] > 0) // Siparis[Yok]\n RETURN [Sepet]`);
  assert.deepEqual(r.map(x => `${x.table || ''}[${x.name}]`), ['[Ciro]', 'Satış Detay[Bölge]', 'Siparis[Tutar]', '[Sepet]']);
});

test('model.bim ve eski rapor düzeni (Report/Layout): takma adlı alanlar, filtreler', () => {
  const m = parseBimModel(JSON.stringify({ model: { tables: [{ name: 'S', columns: [{ name: 'A', sourceColumn: 'A' }, { name: 'K', type: 'calculated', expression: 'S[A]*2' }], measures: [{ name: 'T', expression: ['SUM(', 'S[A])'] }] }], relationships: [{ fromTable: 'S', fromColumn: 'A', toTable: 'D', toColumn: 'A', fromCardinality: 'many', toCardinality: 'many' }] } }), 'm.bim');
  assert.equal(m.tables[0].measures[0].expr, 'SUM(\nS[A])'); assert.equal(m.tables[0].columns[1].calculated, true);
  const cfg = { name: 'v', singleVisual: { visualType: 'barChart', prototypeQuery: { From: [{ Name: 's', Entity: 'S' }], Select: [{ Measure: { Expression: { SourceRef: { Source: 's' } }, Property: 'T' } }] }, vcObjects: { title: [{ properties: { text: { expr: { Literal: { Value: "'Satış'" } } } } }] } } };
  const lay = parseLegacyLayout(JSON.stringify({ sections: [{ displayName: 'Sayfa 1', visualContainers: [{ config: JSON.stringify(cfg), filters: '[]' }], filters: JSON.stringify([{ expression: { Column: { Expression: { SourceRef: { Entity: 'S' } }, Property: 'K' } } }]) }] }), 'Layout');
  assert.equal(lay.visuals[0].title, 'Satış'); assert.deepEqual(lay.visuals[0].fields, [{ kind: 'measure', table: 'S', name: 'T' }]);
  assert.deepEqual(lay.filters.map(f => f.name), ['K']);
  const pb = parsePbir([{ name: 'r/pages/a/page.json', sql: '{"displayName":"Ana"}' }, { name: 'r/pages/a/visuals/b/visual.json', sql: visual('b', 'Column', 'S', 'A') }]);
  assert.equal(pb.visuals[0].page, 'Ana');
});

test('PBIP proje: SQL sütunu → Power BI sütunu → ölçü → görsel; bulgular; kullanılmayanlar', () => {
  const p = runProject(pbip(), { dialect: 'tsql' });
  assert.equal(p.powerbi.length, 1);
  const g = p.powerbi[0];
  assert.equal(g.name, 'P/Satis');
  assert.deepEqual(g.columns.find(c => c.name === 'Tutar').sql, ['dbo.siparis.tutar']);
  assert.deepEqual(g.columns.find(c => c.name === 'Tarih').sql, ['dbo.siparis.siparistarihi'], 'sourceColumn adıyla eşlenir');
  const rules = g.findings.map(x => `${x.rule}:${x.params.ref || x.params.where}`).sort();
  assert.deepEqual(rules, ['pbiBidirectional:ilişki r1', 'pbiBrokenRef:Siparis[EskiTutar]', 'pbiBrokenRef:Takvim[Tarih]', 'pbiBrokenVisual:Siparis[Silinen]', 'pbiDivide:[Ortalama Sepet]']);
  assert.deepEqual(g.unusedMeasures.map(u => u.name).sort(), ['Bozuk', 'Cok', 'Kullanilmayan']);
  assert.ok(!g.unusedColumns.some(c => c.name === 'Tarih'), 'ilişkide kullanılan sütun kullanılmış sayılır');
  assert.ok(!g.unusedColumns.some(c => c.name === 'Tutar'), 'görseldeki hesaplanmış sütunun kaynağı kullanılmış sayılır');
  // stg.siparis.net → dbo.siparis.tutar → Siparis[Tutar] → Ciro → Ortalama Sepet → Özet sayfasındaki kart
  const ci = columnImpact(p, 'stg.siparis.net');
  const pb = ci.powerbi[0];
  assert.deepEqual(pb.measures.sort(), ['Siparis[Ciro]', 'Siparis[Cok]', 'Siparis[Ortalama Sepet]']);
  assert.deepEqual(pb.pages, ['Özet']); assert.equal(pb.visuals.length, 2, 'ölçü kartı ve hesaplanmış sütun kartı');
  const it = powerbiItemImpact(p, 'Siparis[Ciro]');
  assert.equal(it.kind, 'measure'); assert.deepEqual(it.measures.sort(), ['Siparis[Ciro]', 'Siparis[Cok]', 'Siparis[Ortalama Sepet]']);
  assert.ok(impactOf(p, 'dbo.siparis').powerbi[0].visuals.length >= 1);
  assert.equal(p.totals.pbiHigh, 3);
  assert.match(projectMarkdown(p, 'tr'), /## Power BI · P\/Satis[\s\S]*Kullanılmayan ölçüler/);
  assert.ok(Buffer.from(projectXlsx(p, 'tr')).includes(Buffer.from('Power BI')));
});

test('Akış haritası: kaynak → yazan → tablo → okuyan → Power BI sayfası; tıklanabilir, kaçışlı', () => {
  const p = runProject(pbip(), { dialect: 'tsql' });
  const fl = flowLayers(p, 'dbo.siparis', ['Özet']);
  assert.deepEqual(fl.layers[0].map(n => n.id), ['stg.siparis']);
  assert.equal(fl.layers[1].length, 1); assert.equal(fl.layers[3][0].origin, 'powerbi');
  assert.deepEqual(fl.layers[4].map(n => n.id), ['Özet']);
  const svg = flowSvg(p, 'dbo.siparis', { pages: ['<img src=x onerror=1>'] });
  assert.match(svg, /data-prtable="stg\.siparis"/); assert.match(svg, /data-propen="\d+"/);
  assert.doesNotMatch(svg, /<img/);
});

test('0.7.2: ölçüde tablo adsız sütun kendi tablosunda çözülür (Store Sales yanlış alarmı)', () => {
  // Microsoft'un Store Sales örneği: Store tablosundaki ölçü AVERAGE([SellingAreaSize]) ile kendi sütununu kullanır.
  const m = parseBimModel(JSON.stringify({ model: { tables: [
    { name: 'Store', columns: [{ name: 'SellingAreaSize', sourceColumn: 'SellingAreaSize' }], measures: [{ name: 'Average Selling Area Size', expression: 'AVERAGE([SellingAreaSize])' }, { name: 'Bozuk', expression: 'SUM([Yok])' }] },
    { name: 'Sales', columns: [{ name: 'Tutar', sourceColumn: 'Tutar' }], measures: [{ name: 'Baska', expression: 'SUM([SellingAreaSize])' }] }] } }), 'm.bim');
  const g = analyzeGroup({ name: 'S', models: [m], layouts: [], sqlCols: new Map() });
  const f = g.findings.map(x => `${x.rule}:${x.where.measure}`).sort();
  assert.ok(!f.includes('pbiBrokenRef:Average Selling Area Size'), 'kendi tablosundaki sütun hata değil');
  assert.ok(f.includes('pbiUnqualifiedCol:Average Selling Area Size'), 'tablo adı önerisi (bilgi)');
  assert.ok(f.includes('pbiBrokenRef:Bozuk'), 'gerçekten olmayan alan yine yüksek');
  assert.ok(f.includes('pbiBrokenRef:Baska'), 'başka tablonun sütunu tablo adsız yazılırsa yine hata');
});

test('yer imi olan PBIR raporu okunur; rapor düzeyi ölçü "modelde yok" sayılmaz (23 Aralık 2026)', () => {
  const ek = [
    { name: 'P/Satis.Report/definition/bookmarks/b1.bookmark.json', sql: JSON.stringify({ name: 'b1', displayName: 'b', explorationState: { sections: { p1: { visualContainers: {} } } } }) },
    { name: 'P/Satis.Report/definition/reportExtensions.json', sql: JSON.stringify({ name: 'extension', entities: [{ name: 'Siparis', measures: [{ name: 'Rap', dataType: 'Double', expression: '[Kullanilmayan]*2' }] }] }) },
    { name: 'P/Satis.Report/definition/pages/p1/visuals/v9/visual.json', sql: visual('v9', 'Measure', 'Siparis', 'Rap') },
  ];
  const once = runProject(pbip()), sonra = runProject([...pbip(), ...ek]);
  const g = r => r.powerbi.groups ? r.powerbi.groups[0] : r.powerbi[0];
  assert.ok(g(once).hasReport && g(sonra).hasReport);
  assert.ok(g(sonra).unusedMeasures.length > 0, 'kullanılmayan listesi kapanmaz');
  assert.ok(!g(sonra).unusedMeasures.some(m => m.name === 'Kullanilmayan'), 'rapor ölçüsünün kullandığı ölçü aday değildir');
  assert.ok(!JSON.stringify(g(sonra).findings).includes('[Rap]'));
  assert.ok(JSON.stringify(g(sonra).findings).includes('Silinen'), 'gerçekten olmayan alan yine bildirilir');
});
