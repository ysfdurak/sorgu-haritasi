// 19 Aralık 2026 kararı (A): ortak motor (Measure Sieve) yüklenemez ya da hata verirse "kullanılmayan" listesi basit
// hesaptan gösterilmez; ekran, Markdown, Excel ve MCP "hesaplanamadı" der. Bu dosya ortak motoru bilerek yüklemez.
// Ortak motoru yüklemeyen ayrı süreçte koşar: `npm test` onu --import _ortak.mjs olmadan ayrıca çalıştırır (mcp/package.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import { runProject, projectMarkdown } from '../web/js/project.js';
import { ortakHazir } from '../web/js/pbiusage.js';
import { projectXlsx } from '../web/js/xlsx.js';

const meas = n => ({ Measure: { Expression: { SourceRef: { Entity: 'Sales' } }, Property: n } });
const vis = (name, n) => JSON.stringify({ name, visual: { visualType: 'card', query: { queryState: { Values: { projections: [{ field: meas(n) }] } } } } });
const model = { model: { tables: [{ name: 'Sales', columns: [{ name: 'Amt', sourceColumn: 'Amt' }], measures: [{ name: 'A', expression: 'SUM(Sales[Amt])' }, { name: 'C', expression: '[A]*3' }] }] } };
const P = 'P/R.Report/definition/pages/p1/';
const files = [{ name: 'P/R.SemanticModel/model.bim', sql: JSON.stringify(model) }, { name: P + 'page.json', sql: '{"name":"p1","displayName":"Ana"}' }, { name: P + 'visuals/v1/visual.json', sql: vis('v1', 'A') }];

test('ortak motor yokken kullanılmayan listesi boş, sonuç "hesaplanamadı" diye işaretli', () => {
  assert.equal(ortakHazir(), false);
  const p = runProject(files, { dialect: 'tsql' }), g = p.powerbi[0];
  assert.equal(g.hasReport, true);
  assert.equal(g.usageUnknown, true);
  assert.deepEqual(g.unusedMeasures, []); assert.deepEqual(g.unusedColumns, []);
  assert.equal(p.totals.pbiUsageUnknown, 1);
  const md = projectMarkdown(p, 'tr');
  assert.match(md, /hesaplanamadı/); assert.doesNotMatch(md, /kullanılmayan: 0 ölçü/);
  assert.match(projectMarkdown(p, 'en'), /could not be computed/);
});

test('Excel: "Kullanılıyor mu" sütunu evet/hayır değil, hesaplanamadı', () => {
  const p = runProject(files, { dialect: 'tsql' });
  const z = new TextDecoder().decode(projectXlsx(p, 'tr'));   // depolanan (sıkıştırmasız) ZIP: XML metin olarak okunur
  assert.match(z, /hesaplanamadı/); assert.doesNotMatch(z, /<t xml:space="preserve">hayır<\/t>/);
});
