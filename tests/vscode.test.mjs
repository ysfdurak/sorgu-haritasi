// 0.6.0: VS Code eklentisi — uyarlayıcı (saf işlevler) ve paketlenmiş eklentinin sahte vscode API'siyle duman testi
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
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

test('Paketlenmiş eklenti: etkinleşir, açık SQL belgesine tanılama yazar, hızlı düzeltme önerir', { skip: !existsSync(DIST) && 'önce: cd vscode && npm install && node build.mjs' }, async () => {
  const set = new Map(); const cmds = new Map(); let provider = null; const ayar = { dil: 'auto' }; let ayarDegisti = null;
  class Range { constructor(a, b, c, d) { this.start = { line: a, character: b }; this.end = { line: c, character: d }; } }
  class Diagnostic { constructor(r, m, s) { this.range = r; this.message = m; this.severity = s; } }
  class CodeAction { constructor(t, k) { this.title = t; this.kind = k; } }
  class WorkspaceEdit { constructor() { this.ops = []; } replace(u, r, t) { this.ops.push(['replace', t]); } insert(u, p, t) { this.ops.push(['insert', p.line, t]); } }
  const doc = { uri: { toString: () => 'file:///a.sql', path: '/a.sql' }, fileName: '/a.sql', languageId: 'sql', lineCount: 4, getText: () => SQL };
  const vscode = {
    env: { language: 'tr', clipboard: { writeText: async () => {} } },
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2 }, StatusBarAlignment: { Right: 2 }, CodeActionKind: { QuickFix: 'quickfix' }, ProgressLocation: { Notification: 15 },
    Range, Diagnostic, CodeAction, WorkspaceEdit, Position: class { constructor(l, c) { this.line = l; this.character = c; } }, Uri: { joinPath: (...a) => a.join('/'), file: p => p },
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
    const eq = ds.find(d => d.code === 'eqNull'); assert.equal(eq.severity, 0); assert.equal(eq.range.start.line, 2);
    const acts = provider.provideCodeActions(doc, eq.range, { diagnostics: [eq] });
    assert.ok(!acts.some(a => /Öneriyi uygula/.test(a.title))); assert.ok(acts.some(a => /sonucu değiştirebilir/.test(a.title) && a.command.arguments[0] === 'tel IS NULL'));
    const dz = ds.find(d => d.code === 'divZero'); assert.ok(provider.provideCodeActions(doc, dz.range, { diagnostics: [dz] }).some(a => /Öneriyi uygula/.test(a.title) && a.edit.ops[0][1].includes('NULLIF(SUM(a), 0)')));
    assert.ok(acts.some(a => /yoksay/.test(a.title) && a.edit.ops[0][2].includes('-- sorgu-haritasi: yoksay eqNull')));
    assert.deepEqual([...cmds.keys()].sort(), ['sorguHaritasi.belge', 'sorguHaritasi.koken', 'sorguHaritasi.kontrolKopyala', 'sorguHaritasi.projeTara']);
    assert.match(eq.message, /Öneri:/, 'arayüz Türkçe: bulgu Türkçe');
    // Dil ayarı: arayüz Türkçe olsa bile 'en' seçilince bulgu İngilizceye döner, ayar değişince yeniden denetlenir
    ayar.dil = 'en'; ayarDegisti({ affectsConfiguration: s => s === 'sorguHaritasi' });
    await new Promise(r => setTimeout(r, 50));
    assert.match(set.get('file:///a.sql').find(d => d.code === 'eqNull').message, /Suggestion:/, 'dil ayarı uygulanır');
    ext.deactivate();
  } finally { Module._load = orig; }
});
