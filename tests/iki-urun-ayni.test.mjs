// Query Map ile Measure Sieve aynı klasöre aynı cevabı verir (2 Ocak 2027). Okuyucu dosyaları zaten kopyaydı (tools/ortak-esitle.mjs --denetle); ayrışan yer,
// dosyaların hangi modele ve rapora ait sayıldığıydı: 132 gerçek projede karşılaştırınca çıktı. Burada aynı dosyalar iki yoldan okunur:
// Query Map'in klasör taraması (runProject) ve Measure Sieve'in kendi okuması (ortak/core.js: extractGroup → buildProjects → analyze).
import './_ortak.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runProject } from '../web/js/project.js';
import { readProjectFile } from '../web/js/readers.js';
import { extractGroup, buildProjects, analyze, CANDIDATE } from '../web/js/ortak/core.js';

const enc = s => new TextEncoder().encode(s);
const tablo = (ad, olculer) => [`table ${ad}`, '', ...olculer.flatMap(o => [`\tmeasure ${o} = SUM(${ad}[Tutar])`, '']), '\tcolumn Tutar', '\t\tdataType: double', '\t\tsourceColumn: Tutar', '', '\tcolumn Durum', '\t\tdataType: string', '\t\tsourceColumn: Durum', '', `\tpartition ${ad} = m`, '\t\tmode: import', '\t\tsource =', '\t\t\tlet', `\t\t\t\tK = Sql.Database("s", "d"){[Schema="dbo",Item="${ad}"]}[Data]`, '\t\t\tin', '\t\t\t\tK', ''].join('\n');
const alan = (t, o, tur = 'Measure') => ({ [tur]: { Expression: { SourceRef: { Entity: t } }, Property: o } });
const gorsel = (id, t, o) => JSON.stringify({ name: id, visual: { visualType: 'card', query: { queryState: { Values: { projections: [{ field: alan(t, o) }] } } } } });
const pbir = yol => JSON.stringify({ version: '4.0', datasetReference: yol ? { byPath: { path: yol } } : { byConnection: { connectionString: 'x' } } });
const suzgec = (t, s) => JSON.stringify({ filterConfig: { filters: [{ name: 'f', field: alan(t, s, 'Column') }] } });
const KLASOR = {
  'Satis.SemanticModel/definition/tables/Satis.tmdl': tablo('Satis', ['Ciro', 'YalnizYonetim', 'YalnizSayfaDisi', 'CopilotOlcusu', 'Bos']),
  'Satis.SemanticModel/definition/model.tmdl': 'model Model\n\tculture: tr-TR\n',
  'Satis.SemanticModel/Copilot/VerifiedAnswers/definitions/a1/visual.json': gorsel('c', 'Satis', 'CopilotOlcusu'),
  'Stok.SemanticModel/definition/tables/Stok.tmdl': tablo('Stok', ['Miktar', 'Atil']),
  'Satis.Report/definition.pbir': pbir('../Satis.SemanticModel'),
  'Satis.Report/definition/report.json': '{}',
  'Satis.Report/definition/pages/p1/page.json': '{"name":"p1","displayName":"Ana"}',
  'Satis.Report/definition/pages/p1/visuals/v1/visual.json': gorsel('v1', 'Satis', 'Ciro'),
  // adı modelden başka olan ikinci ve üçüncü rapor; ikisinin de rapor düzeyi süzgeci var
  'Yonetim.Report/definition.pbir': pbir('../SATIS.SemanticModel'),
  'Yonetim.Report/definition/report.json': suzgec('Satis', 'Durum'),
  'Yonetim.Report/definition/pages/p2/page.json': '{"name":"p2","displayName":"Yönetim"}',
  'Yonetim.Report/definition/pages/p2/visuals/v2/visual.json': gorsel('v2', 'Satis', 'YalnizYonetim'),
  'alt/Saha.Report/definition.pbir': pbir('../../Satis.SemanticModel'),
  'alt/Saha.Report/definition/report.json': '{}',
  'alt/Saha.Report/definition/reportExtensions.json': '{"entities":[]}',
  'alt/Saha.Report/definition/pages/p3/page.json': '{"name":"p3","displayName":"Saha"}',
  'alt/Saha.Report/definition/pages/p3/visuals/v3/visual.json': gorsel('v3', 'Satis', 'YalnizSayfaDisi'),
  'Stok.Report/definition.pbir': pbir('../Stok.SemanticModel'),
  'Stok.Report/definition/pages/p4/page.json': '{"name":"p4","displayName":"Stok"}',
  'Stok.Report/definition/pages/p4/visuals/v4/visual.json': gorsel('v4', 'Stok', 'Miktar')
};
const ayikla = L => L.map(x => `${x.table}[${x.name}]`).sort();
async function qm(k) { const fs = []; for (const [n, s] of Object.entries(k)) { const r = await readProjectFile(n, enc(s)); if (r) fs.push(r); } return Object.fromEntries(runProject(fs, { dialect: 'tsql' }).powerbi.map(g => [g.name, { olcu: ayikla(g.unusedMeasures), sutun: ayikla(g.unusedColumns), rapor: g.hasReport, belirsiz: !!g.noUsage }])); }
async function ms(k) {
  const g = await extractGroup({ label: 'k', kind: 'folder', entries: Object.entries(k).map(([path, s]) => ({ path, read: async () => enc(s) })) });
  return Object.fromEntries(buildProjects([g]).projects.filter(p => p.model).map(p => { const r = analyze(p), al = tur => ayikla(r.items.filter(n => n.kind === tur && CANDIDATE(n.status))); return [p.label, { olcu: al('measure'), sutun: al('column'), rapor: p.reports.length > 0, belirsiz: p.reports.length > 0 && r.items.some(n => n.status === 'unknown' || n.status === 'review') }]; }));
}

test('bir modele bağlı, adı başka üç rapor: kullanılan ölçü ve rapor süzgeci iki üründe de sayılır', async () => {
  const q = await qm(KLASOR), m = await ms(KLASOR);
  assert.deepEqual(q.Satis, { olcu: ['Satis[Bos]'], sutun: [], rapor: true, belirsiz: false });
  assert.deepEqual(q.Stok, { olcu: ['Stok[Atil]'], sutun: ['Stok[Durum]'], rapor: true, belirsiz: false });
  assert.deepEqual(q, m);
});

test('uzaktaki ya da başka modele bağlı rapor, adı tutuyor diye modele yazılmaz', async () => {
  for (const yol of [null, '../Stok.SemanticModel']) {
    const k = { ...KLASOR, 'Satis.Report/definition.pbir': pbir(yol) }; for (const n of Object.keys(k)) if (/^(Yonetim|alt|Stok)\b.*\.Report|^alt\//.test(n) || /Copilot/.test(n)) delete k[n];
    const q = await qm(k), m = await ms(k);
    assert.equal(q.Satis.rapor, false, String(yol)); assert.deepEqual([q.Satis.olcu, m.Satis.olcu], [[], []]);
    if (yol) assert.deepEqual(q.Stok.olcu, m.Stok.olcu);
  }
});

test('bağlantı dosyası bozuk rapor: iki model varken hiçbir öğeye "kullanılmıyor" denmez', async () => {
  const k = { ...KLASOR, 'Yonetim.Report/definition.pbir': '{ "version": ' }, q = await qm(k), m = await ms(k);
  for (const ad of ['Satis', 'Stok']) { assert.deepEqual([q[ad].olcu, q[ad].sutun], [[], []], ad); assert.deepEqual(m[ad].olcu, [], ad); assert.ok(q[ad].belirsiz && m[ad].belirsiz, ad); }
});

test('aynı klasörde Satis.bim ve Satis.SemanticModel: iki ayrı model', async () => {
  const bim = JSON.stringify({ model: { tables: [{ name: 'Eski', columns: [{ name: 'A', dataType: 'string', sourceColumn: 'A' }], measures: [{ name: 'EskiOlcu', expression: 'COUNTROWS(Eski)' }], partitions: [] }] } });
  const q = await qm({ ...KLASOR, 'Satis.bim': bim });
  assert.deepEqual(q.Satis.olcu, ['Satis[Bos]']); assert.ok(q['Satis.bim'], Object.keys(q).join()); assert.deepEqual(q['Satis.bim'].olcu, []);
});
