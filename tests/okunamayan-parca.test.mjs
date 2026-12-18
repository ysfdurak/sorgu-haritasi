// Ön test (18 Aralık 2026): raporun okunamayan bir parçası (çakışma işaretli visual.json, çözümlenemeyen Report/Layout)
// sessizce atlanıyor, ölçüsü "kullanılmıyor" listesine giriyordu; kullanıcıya hiçbir şey söylenmiyordu.
import './_ortak.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { runProject, projectMarkdown } from '../web/js/project.js';
import { msUsage } from '../web/js/pbiusage.js';

const meas = n => ({ Measure: { Expression: { SourceRef: { Entity: 'Sales' } }, Property: n } });
const vis = (name, n) => JSON.stringify({ name, visual: { visualType: 'card', query: { queryState: { Values: { projections: [{ field: meas(n) }] } } } } });
const model = { model: { tables: [{ name: 'Sales', columns: [{ name: 'Amt', sourceColumn: 'Amt' }], measures: [{ name: 'A', expression: 'SUM(Sales[Amt])' }, { name: 'B', expression: '[A]*2' }, { name: 'C', expression: '[A]*3' }, { name: 'Rows', expression: "COUNTROWS('Scenario')" }] }, { name: 'Scenario', columns: [{ name: 'S', sourceColumn: 'S' }], measures: [] }] } };
const P = 'P/R.Report/definition/pages/p1/';
const files = v2 => [{ name: 'P/R.SemanticModel/model.bim', sql: JSON.stringify(model) }, { name: P + 'page.json', sql: '{"name":"p1","displayName":"Ana"}' },
  { name: P + 'visuals/v1/visual.json', sql: vis('v1', 'A') }, { name: P + 'visuals/v3/visual.json', sql: vis('v3', 'Rows') }, { name: P + 'visuals/v2/visual.json', sql: v2 }];

test('Sağlam PBIP: yalnız C kullanılmıyor; bütün olarak anılan tablonun sütunu (COUNTROWS) aday değil', () => {
  const g = runProject(files(vis('v2', 'B')), { dialect: 'tsql' }).powerbi[0];
  assert.equal(g.usageEngine, 'measure-sieve');
  assert.deepEqual(g.unusedMeasures.map(m => m.name), ['C']);
  assert.deepEqual(g.unusedColumns.map(c => `${c.table}[${c.name}]`), [], 'Scenario[S] COUNTROWS ile kullanılıyor');
  assert.deepEqual(g.unreadParts || [], []);
});

test('Çakışma işaretli visual.json: hiçbir şey "kullanılmıyor" denmez, okunamayan dosya adıyla söylenir (ekran, Markdown)', () => {
  const p = runProject(files('<<<<<<< HEAD\n' + vis('v2', 'B') + '\n=======\n{}\n>>>>>>> dal\n'), { dialect: 'tsql' }), g = p.powerbi[0];
  assert.deepEqual(g.unusedMeasures.map(m => m.name), []);
  assert.ok(g.unreadParts.some(x => /visuals\/v2\/visual\.json$/.test(x)), JSON.stringify(g.unreadParts));
  assert.match(projectMarkdown(p, 'tr'), /okunamadı/);
});

test('Eski biçim: çözümlenemeyen ikinci rapor düzeni atlanmaz, adaylar düşer', () => {
  const lay = JSON.stringify({ sections: [{ name: 's', displayName: 'Ana', visualContainers: [{ config: JSON.stringify({ name: 'v', singleVisual: { visualType: 'card', prototypeQuery: { Select: [meas('A')] } } }) }] }] });
  const raw = { ms: [], bim: [JSON.stringify(model)], tmdl: [], layouts: [lay, lay.slice(0, -5)], pbir: [], partial: false };
  const mu = msUsage(raw, 'Q');
  assert.deepEqual(mu.measures.map(m => m.name), [], 'B ve C ikinci raporda kullanılıyor olabilir');
  assert.equal(mu.unread.length, 1);
  const tek = msUsage({ ...raw, layouts: [lay] }, 'Q');
  assert.deepEqual(tek.measures.map(m => m.name).sort(), ['B', 'C', 'Rows']); assert.deepEqual(tek.unread, []);
});
