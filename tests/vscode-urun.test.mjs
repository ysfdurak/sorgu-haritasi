// 0.16.0: eklentide kural bağlantısı, kuralı kapatma, yersiz uyarı bildirme, önem eşiği, ayar hatasının söylenmesi
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import Module from 'node:module';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../vscode/dist/extension.cjs', import.meta.url));
const SQL = "SELECT a.x\nFROM a\nWHERE a.y = NULL AND a.ad LIKE '%k'";
const bekle = () => new Promise(r => setTimeout(r, 30));
async function kur(ayar = {}, dosya = {}) {
  const D = new Map(Object.entries(dosya)), set = new Map(), cmds = new Map(), uyari = [], acilan = []; let provider, m = 1;
  const U = p => ({ path: p, toString: () => p }), doc = { uri: U('/w/a.sql'), fileName: '/w/a.sql', languageId: 'sql', lineCount: 3, getText: () => SQL }, d = () => ({ dispose() {} });
  class Range { constructor(a, b, c, e) { this.start = { line: a, character: b }; this.end = { line: c, character: e }; } }
  const vscode = { env: { language: 'en', clipboard: { writeText: async () => {} }, openExternal: async u => { acilan.push(String(u)); } }, DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2 }, StatusBarAlignment: { Right: 2 }, CodeActionKind: { QuickFix: 'q' }, ProgressLocation: {}, Range,
    Diagnostic: class { constructor(r, t, s) { this.range = r; this.message = t; this.severity = s; } }, CodeAction: class { constructor(t) { this.title = t; } }, WorkspaceEdit: class { replace() {} insert() {} }, Position: class {}, Uri: { joinPath: (a, b) => U(a.path + '/' + b), file: U, parse: U },
    languages: { createDiagnosticCollection: () => ({ set: (u, x) => set.set(String(u), x), delete() {}, dispose() {} }), registerCodeActionsProvider: (s, p) => { provider = p; return d(); } },
    window: { createStatusBarItem: () => ({ show() {}, hide() {}, dispose() {} }), onDidChangeActiveTextEditor: d, showInformationMessage() {}, showWarningMessage: t => uyari.push(t) },
    workspace: { textDocuments: [doc], getConfiguration: () => ({ get: (k, y) => ayar[k] ?? y }), onDidChangeConfiguration: d, getWorkspaceFolder: () => ({ uri: U('/w') }), onDidOpenTextDocument: d, onDidChangeTextDocument: d, onDidSaveTextDocument: d, onDidCloseTextDocument: d,
      fs: { stat: async u => { if (!D.has(u.path)) throw new Error('yok'); return { mtime: m }; }, readFile: async u => { if (!D.has(u.path)) throw new Error('yok'); return new TextEncoder().encode(D.get(u.path)); }, writeFile: async (u, b) => { m++; D.set(u.path, new TextDecoder().decode(b)); } } },
    commands: { registerCommand: (n, f) => { cmds.set(n, f); return d(); } } };
  const o = Module._load; Module._load = function (q, ...r) { return q === 'vscode' ? vscode : o.call(this, q, ...r); };
  const req = createRequire(import.meta.url); delete req.cache[DIST];
  try { req(DIST).activate({ subscriptions: [], extension: { packageJSON: { version: '9.9.9' } } }); } finally { Module._load = o; }
  await bekle(); return { D, doc, cmds, uyari, acilan, provider, ds: () => set.get('/w/a.sql').map(x => x.code.value), ham: () => set.get('/w/a.sql') };
}
const ATLA = { skip: !existsSync(DIST) && 'önce: cd vscode && npm install && node build.mjs' };

test('eklenti: uyarı kural sayfasına bağlanır; önem eşiği bilgi notunu gizler', ATLA, async () => {
  const a = await kur(); assert.deepEqual(a.ds().sort(), ['eqNull', 'leadingWildcard']); assert.equal(String(a.ham()[0].code.target), 'https://sorgu-haritasi.ysfdurak.com/rules#eqNull');
  assert.deepEqual((await kur({ minSeverity: 'mid' })).ds(), ['eqNull']);
});
test('eklenti: kuralı kapatma öteki ayarları korur, bozuk JSON ezilmez', ATLA, async () => {
  const a = await kur({}, { '/w/.sorgu-haritasi.json': '{"rules":{"nolock":"off"},"ignore":["eski/**"]}' });
  const acts = a.provider.provideCodeActions(a.doc, a.ham()[0].range, { diagnostics: [Object.assign(a.ham()[0], { source: 'Query Map' })] }); assert.ok(acts.some(x => /Turn this rule off/.test(x.title)) && acts.some(x => /Report a false/.test(x.title)));
  await a.cmds.get('queryMap.disableRule')(a.doc.uri, 'eqNull'); await bekle();
  assert.deepEqual(JSON.parse(a.D.get('/w/.sorgu-haritasi.json')), { rules: { nolock: 'off', eqNull: 'off' }, ignore: ['eski/**'] }); assert.deepEqual(a.ds(), ['leadingWildcard']);
  const b = await kur({}, { '/w/.sorgu-haritasi.json': '{ bozuk' }); assert.equal(b.uyari.length, 1); await b.cmds.get('queryMap.disableRule')(b.doc.uri, 'eqNull'); assert.equal(b.D.get('/w/.sorgu-haritasi.json'), '{ bozuk');
});
test('eklenti: yersiz uyarı bildirimi sorgu metnini içermez; bulunamayan şema dosyası bir kez söylenir', ATLA, async () => {
  const a = await kur({ schemaFile: 'yok.sql' }); assert.equal(a.uyari.filter(x => /yok\.sql/.test(x)).length, 1);
  await a.cmds.get('queryMap.reportFalse')('eqNull', 'tsql'); const u = decodeURIComponent(a.acilan[0]); assert.match(u, /eqNull[\s\S]*9\.9\.9/); assert.doesNotMatch(u, /FROM a\b|a\.ad/);
});
test('altı çizilen yer satırın tamamı değil, hatalı parçadır', async () => {
  const { toDiagnostics, analyze } = await import('../vscode/src/adapter.mjs');
  const q = "SELECT c.ad, SUM(o.a) / SUM(o.b) AS k\nFROM c LEFT JOIN o ON o.cid = c.id\nWHERE c.x = 1 AND o.tutar  > 5 AND c.bolge = NULL AND c.id NOT IN (\n  SELECT x.id FROM x)\nGROUP BY c.ad", L = q.split('\n'), D = toDiagnostics(q, analyze(q, { dialect: 'tsql' }).res, 'tr'), p = r => { const d = D.find(x => x.rule === r); return d.endLine === d.line ? L[d.line].slice(d.startCol, d.endCol) : `${L[d.line].slice(d.startCol)}⏎${L[d.endLine].slice(0, d.endCol)}`; };
  assert.equal(p('divZero'), 'SUM(o.a) / SUM(o.b)'); assert.equal(p('eqNull'), 'c.bolge = NULL'); assert.equal(p('leftToInner'), 'o.tutar  > 5'); assert.equal(p('notInNull'), 'c.id NOT IN (⏎  SELECT x.id FROM x)');
});
test('hızlı düzeltme menüsü: önce düzeltme, sonra yoksay ve kapat, bildirim bir kez', ATLA, async () => {
  const a = await kur(), y = a.ham().map(x => Object.assign(x, { source: 'Query Map' })), T = a.provider.provideCodeActions(a.doc, y[0].range, { diagnostics: y }).map(x => x.title);
  assert.match(T[0], /^Apply/); assert.equal(T.filter(x => /Report/.test(x)).length, 1); assert.match(T.at(-1), /Report/); assert.ok(T.findIndex(x => /^Ignore/.test(x)) < T.findIndex(x => /^Turn/.test(x)));
});
