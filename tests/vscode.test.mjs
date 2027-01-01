// 0.6.0: VS Code eklentisi — uyarlayıcı (saf işlevler) ve paketlenmiş eklentinin sahte vscode API'siyle duman testi
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import Module from 'node:module';
import path from 'node:path';
import { toDiagnostics, ignoreEdit, applyOne, analyze, lineageMarkdown } from '../vscode/src/adapter.mjs';

import { fileURLToPath } from 'node:url';
const DIST = fileURLToPath(new URL('../vscode/dist/extension.cjs', import.meta.url));
const SQL = 'SELECT ad + \' \' + soyad AS tam, SUM(t) / SUM(a) AS oran\nFROM m\nWHERE tel = NULL\nGROUP BY ad, soyad';

test('Uyarlayıcı: bulgu → satır/sütun aralığı, önem, mesaj; öneri ve yoksay', () => {
  const { res, score } = analyze(SQL, { dialect: 'tsql' });
  const ds = toDiagnostics(SQL, res, 'tr');
  const eq = ds.find(d => d.rule === 'eqNull');
  assert.equal(eq.line, 2); assert.equal(eq.sev, 'high'); assert.match(eq.message, /NULL/); assert.ok(eq.fix);
  assert.ok(score < 100);
  assert.equal(applyOne(SQL, eq.finding), null, '= NULL → IS NULL sonucu değiştirir: kendiliğinden yazılmaz');
  assert.match(applyOne(SQL, ds.find(d => d.rule === 'divZero').finding), /SUM\(t\) \/ NULLIF\(SUM\(a\), 0\)/);
  assert.deepEqual(ignoreEdit('  a\n    WHERE x = NULL', 1, 'eqNull'), { line: 1, insert: '    -- sorgu-haritasi: yoksay eqNull\n' });
  const after = analyze(SQL.replace('WHERE tel = NULL', '-- sorgu-haritasi: yoksay eqNull\nWHERE tel = NULL'), { dialect: 'tsql' }).res;
  assert.ok(!after.findings.some(f => f.rule === 'eqNull'));
  assert.match(lineageMarkdown(res, 'tr'), /\| oran \| `SUM\(t\) \/ SUM\(a\)` \| m\.t, m\.a \|/);
  assert.equal(analyze(SQL, { dialect: 'tsql', config: { kurallar: { eqNull: 'kapali' } } }).res.findings.some(f => f.rule === 'eqNull'), false, 'ekip ayarı uygulanır');
});

const kod = d => (d.code && typeof d.code === 'object' ? d.code.value : d.code);
test('Paketlenmiş eklenti: etkinleşir, açık SQL belgesine tanılama yazar, hızlı düzeltme önerir', { skip: !existsSync(DIST) && 'önce: cd vscode && npm install && node build.mjs' }, async () => {
  const set = new Map(); const cmds = new Map(); let provider = null; const ayar = { language: 'auto' }; let ayarDegisti = null;
  class Range { constructor(a, b, c, d) { this.start = { line: a, character: b }; this.end = { line: c, character: d }; } }
  class Diagnostic { constructor(r, m, s) { this.range = r; this.message = m; this.severity = s; } }
  class CodeAction { constructor(t, k) { this.title = t; this.kind = k; } }
  class WorkspaceEdit { constructor() { this.ops = []; } replace(u, r, t) { this.ops.push(['replace', t]); } insert(u, p, t) { this.ops.push(['insert', p.line, t]); } }
  const doc = { uri: { toString: () => 'file:///a.sql', path: '/a.sql' }, fileName: '/a.sql', languageId: 'sql', lineCount: 4, getText: () => SQL };
  const vscode = {
    env: { language: 'tr', clipboard: { writeText: async () => {} } },
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2 }, StatusBarAlignment: { Right: 2 }, CodeActionKind: { QuickFix: 'quickfix' }, ProgressLocation: { Notification: 15 },
    Range, Diagnostic, CodeAction, WorkspaceEdit, Position: class { constructor(l, c) { this.line = l; this.character = c; } }, Uri: { joinPath: (...a) => a.join('/'), file: p => p, parse: p => p },
    languages: { createDiagnosticCollection: () => ({ set: (u, d) => set.set(u.toString(), d), delete: () => {}, dispose() {} }), registerCodeActionsProvider: (s, p) => { provider = p; return { dispose() {} }; } },
    window: { createStatusBarItem: () => ({ show() {}, hide() {}, dispose() {} }), activeTextEditor: { document: doc }, onDidChangeActiveTextEditor: () => ({ dispose() {} }), showInformationMessage() {} },
    workspace: { textDocuments: [doc], getConfiguration: () => ({ get: (k, d) => (k in ayar ? ayar[k] : d) }), onDidChangeConfiguration: f => { ayarDegisti = f; return { dispose() {} }; }, getWorkspaceFolder: () => null, onDidOpenTextDocument: () => ({ dispose() {} }), onDidChangeTextDocument: () => ({ dispose() {} }), onDidSaveTextDocument: () => ({ dispose() {} }), onDidCloseTextDocument: () => ({ dispose() {} }), fs: {} },
    commands: { registerCommand: (n, f) => { cmds.set(n, f); return { dispose() {} }; } }
  };
  const orig = Module._load; Module._load = function (req, ...rest) { return req === 'vscode' ? vscode : orig.call(this, req, ...rest); };
  try {
    const ext = createRequire(import.meta.url)(DIST);
    ext.activate({ subscriptions: [] });
    await new Promise(r => setTimeout(r, 50));
    const ds = set.get('file:///a.sql');
    assert.ok(ds && ds.length >= 3, 'tanılama yazıldı');
    const eq = ds.find(d => kod(d) === 'eqNull'); assert.equal(eq.severity, 0); assert.equal(eq.range.start.line, 2);
    const acts = provider.provideCodeActions(doc, eq.range, { diagnostics: [eq] });
    assert.ok(!acts.some(a => /Öneriyi uygula/.test(a.title))); assert.ok(acts.some(a => /Yine de uygula/.test(a.title) && a.edit?.ops[0][1].includes('tel IS NULL') && !a.isPreferred), 'sonucu değiştirebilecek öneri ayrı adla ve tercih edilmeden sunulur');
    const dz = ds.find(d => kod(d) === 'divZero'); assert.ok(provider.provideCodeActions(doc, dz.range, { diagnostics: [dz] }).some(a => /Öneriyi uygula/.test(a.title) && a.edit.ops[0][1].includes('NULLIF(SUM(a), 0)')));
    assert.ok(acts.some(a => /yoksay/.test(a.title) && a.edit.ops[0][2].includes('-- sorgu-haritasi: yoksay eqNull')));
    assert.deepEqual([...cmds.keys()].sort(), ['queryMap.copyText', 'queryMap.disableRule', 'queryMap.document', 'queryMap.lineage', 'queryMap.reportFalse', 'queryMap.rules', 'queryMap.sample', 'queryMap.scanWorkspace']);
    assert.match(eq.message, /Öneri:/, 'arayüz Türkçe: bulgu Türkçe');
    // Dil ayarı: arayüz Türkçe olsa bile 'en' seçilince bulgu İngilizceye döner, ayar değişince yeniden denetlenir
    ayar.language = 'en'; ayarDegisti({ affectsConfiguration: s => s === 'queryMap' });
    await new Promise(r => setTimeout(r, 50));
    assert.match(set.get('file:///a.sql').find(d => kod(d) === 'eqNull').message, /Suggestion:/, 'dil ayarı uygulanır');
    ext.deactivate();
  } finally { Module._load = orig; }
});
test('İngilizce yoksay yorumu "query-map: ignore": eklenti yazar, çekirdek tanır; Türkçesi de geçerli kalır', () => {
  const sql = 'SELECT a.x\nFROM a\nWHERE a.y = NULL';
  for (const [l, re] of [['en', /^-- query-map: ignore eqNull\n$/], ['tr', /^-- sorgu-haritasi: yoksay eqNull\n$/]]) {
    const ig = ignoreEdit(sql, 2, 'eqNull', l); assert.match(ig.insert, re);
    const L = sql.split('\n'); L.splice(ig.line, 0, ig.insert.trimEnd());
    assert.equal(analyze(L.join('\n'), { dialect: 'tsql' }).res.findings.some(f => f.rule === 'eqNull'), false, l);
  }
  assert.equal(analyze('-- query-map: ignore-file eqNull\n\n\n' + sql, { dialect: 'tsql' }).res.findings.some(f => f.rule === 'eqNull'), false);
});
test('Mağaza paketi: her %anahtar% iki dilde var, ayarlar kodda okunuyor, komutlar kayıtlı', () => {
  const R = p => readFileSync(new URL('../vscode/' + p, import.meta.url), 'utf8'), pkg = JSON.parse(R('package.json')), src = R('src/extension.mjs');
  const keys = [...new Set([...R('package.json').matchAll(/"%([\w.]+)%"/g)].map(m => m[1]))].sort();
  for (const f of ['package.nls.json', 'package.nls.tr.json']) assert.deepEqual(Object.keys(JSON.parse(R(f))).sort(), keys, f);
  for (const k of Object.keys(pkg.contributes.configuration.properties)) assert.ok(src.includes(`get('${k.replace('queryMap.', '')}'`), k);
  for (const c of pkg.contributes.commands) assert.ok(src.includes(`registerCommand('${c.command}'`), c.command);
  assert.ok(pkg.keywords.length <= 30); assert.ok(existsSync(new URL('../vscode/' + pkg.icon, import.meta.url)));
  assert.doesNotMatch(R('README.md'), /!\[[^\]]*\]\((?!https:)|\.svg\)/, 'mağazada görseller https ve SVG değil');
});
