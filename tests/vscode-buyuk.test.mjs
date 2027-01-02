// 0.16.1: büyük dosya ve büyük klasörde eklenti (2 Ocak 2027 Windows denemesinin bulduğu eksikler)
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import Module from 'node:module';
import { fileURLToPath } from 'node:url';
import { analyze, toDiagnostics, toplu } from '../vscode/src/adapter.mjs';
import { runProject, DESKTOP_MAX_FILES } from '../web/js/project.js';

const DIST = fileURLToPath(new URL('../vscode/dist/extension.cjs', import.meta.url));
const ATLA = { skip: !existsSync(DIST) && 'önce: cd vscode && npm install && node build.mjs' };
const bekle = ms => new Promise(r => setTimeout(r, ms));
// Olayları VS Code'un sırasıyla yollayan sahte arayüz: önce "belge açıldı" (etkin düzenleyici henüz yok), sonra "düzenleyici değişti"
function kur(ayar = {}) {
  const ev = () => { const L = [], f = c => { L.push(c); return { dispose() {} }; }; f.at = x => L.forEach(c => c(x)); return f; };
  const E = { ac: ev(), degis: ev(), kaydet: ev(), etkin: ev(), ayar: ev() }, yazim = [], cubuk = [], uyari = [], hata = [], ilerleme = [], belge = [], cmds = new Map(), d = () => ({ dispose() {} });
  class Range { constructor(a, b, c, e) { this.start = { line: a, character: b }; this.end = { line: c, character: e }; } }
  const window = { activeTextEditor: undefined, createStatusBarItem: () => ({ show() { cubuk.push(this.text); }, hide() {}, dispose() {} }), onDidChangeActiveTextEditor: E.etkin, showInformationMessage() {}, showWarningMessage: t => { uyari.push(t); }, showErrorMessage: t => { hata.push(t); }, showTextDocument: async () => {}, iptal: null,
    withProgress: async (o, f) => { const L = []; const token = { isCancellationRequested: false, onCancellationRequested: c => { L.push(c); return { dispose() {} }; } }; window.iptal = () => { token.isCancellationRequested = true; L.forEach(c => c()); }; return f({ report: x => ilerleme.push(x.message) }, token); } };
  const vscode = { env: { language: 'tr', clipboard: {} }, window, DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2 }, StatusBarAlignment: { Right: 2 }, CodeActionKind: { QuickFix: 'q' }, ProgressLocation: { Notification: 15 }, Range, Diagnostic: class { constructor(r, m, s) { Object.assign(this, { range: r, message: m, severity: s }); } }, CodeAction: class {}, WorkspaceEdit: class {}, Position: class {}, Uri: { joinPath: (a, b) => ({ path: b, toString: () => b }), parse: x => x, file: x => x },
    languages: { createDiagnosticCollection: () => ({ set: (u, x) => yazim.push([String(u), x]), delete: u => yazim.push([String(u), null]), dispose() {} }), registerCodeActionsProvider: d },
    workspace: { textDocuments: [], getConfiguration: () => ({ get: (k, y) => ayar[k] ?? y }), onDidChangeConfiguration: E.ayar, getWorkspaceFolder: () => null, asRelativePath: u => u.path, onDidOpenTextDocument: E.ac, onDidChangeTextDocument: E.degis, onDidSaveTextDocument: E.kaydet, onDidCloseTextDocument: d, openTextDocument: async o => { belge.push(o.content); return { uri: 'u' }; }, fs: { stat: async () => { throw new Error('yok'); }, readFile: async () => { throw new Error('yok'); } } },
    commands: { registerCommand: (n, f) => { cmds.set(n, f); return d(); }, executeCommand: async () => {} } };
  const o = Module._load; Module._load = function (q, ...r) { return q === 'vscode' ? vscode : o.call(this, q, ...r); };
  const req = createRequire(import.meta.url); delete req.cache[DIST]; try { req(DIST).activate({ subscriptions: [] }); } finally { Module._load = o; }
  const doc = (ad, metin) => { const x = { uri: { path: ad, toString: () => ad }, fileName: ad, languageId: 'sql', lineCount: 1, isDirty: false, metin, getText: () => x.metin }; return x; };
  const ac = async (x, ms = 400) => { window.activeTextEditor = undefined; E.ac.at(x); await bekle(5); window.activeTextEditor = { document: x }; E.etkin.at(window.activeTextEditor); await bekle(ms); };
  return { vscode, E, yazim, cubuk, uyari, hata, ilerleme, belge, cmds, doc, ac, window };
}
const SORGU = 'SELECT a.x\nFROM a\nWHERE a.y = NULL;\n', dolgu = n => SORGU + ('-- ' + 'x'.repeat(996) + '\n').repeat(Math.ceil(n / 1000));

test('dosya açılınca bir kez denetlenir; sekmeye dönünce yeniden hesaplanmaz, yazınca ve ayar değişince hesaplanır', ATLA, async () => {
  const ayar = { delay: 10 }, k = kur(ayar);
  for (const [ad, metin] of [['kucuk.sql', SORGU], ['buyuk.sql', dolgu(400_000)]]) {
    const x = k.doc(ad, metin); k.yazim.length = 0; await k.ac(x); assert.equal(k.yazim.length, 1, ad + ': açılışta tek denetim'); assert.equal(k.yazim[0][1].length, 1); assert.match(k.cubuk.at(-1), /\/100 · 1$/);
    k.E.etkin.at({ document: x }); await bekle(150); assert.equal(k.yazim.length, 1, ad + ': sekmeye dönüş'); assert.match(k.cubuk.at(-1), /\/100 · 1$/);
    x.metin = metin.replace('= NULL', 'IS NULL'); k.E.degis.at({ document: x }); await bekle(500); assert.equal(k.yazim.length, 2, ad + ': metin değişti'); assert.equal(k.yazim[1][1].length, 0);
  }
  const x = k.doc('ayar.sql', SORGU); k.vscode.workspace.textDocuments = [x]; await k.ac(x); k.yazim.length = 0; ayar.language = 'en'; k.E.ayar.at({ affectsConfiguration: () => true }); await bekle(50); assert.equal(k.yazim.length, 1, 'dil değişti'); assert.match(k.yazim[0][1][0].message, /Suggestion:/);
});
test('büyük dosyada sonuç gelene kadar "denetleniyor" yazar', ATLA, async () => { const k = kur(); await k.ac(k.doc('b.sql', dolgu(400_000))); assert.match(k.cubuk[0], /denetleniyor/); assert.match(k.cubuk.at(-1), /\/100/); });
test('2–10 MB: açınca ve kaydedince denetlenir, yazarken denetlenmediği söylenir', ATLA, async () => {
  const k = kur({ delay: 10 }), x = k.doc('iki.sql', dolgu(2_300_000)); await k.ac(x, 1500); assert.equal(k.yazim.at(-1)[1].length, 1); assert.match(k.cubuk.at(-1), /\/100 · 1$/);
  const n = k.yazim.length; x.metin = x.metin.replace('= NULL', 'IS NULL'); x.isDirty = true; k.E.degis.at({ document: x }); await bekle(150); assert.equal(k.yazim.length, n); assert.match(k.cubuk.at(-1), /kaydedince denetlenir/);
  x.isDirty = false; k.E.kaydet.at(x); await bekle(1500); assert.equal(k.yazim.at(-1)[1].length, 0); assert.match(k.cubuk.at(-1), /\/100/);
});
test('10 MB üstü: denetlenmediği çubukta ve bir kez bildirimde yazar, temiz sanılmaz', ATLA, async () => {
  const k = kur(), x = k.doc('on.sql', dolgu(10_100_000)); await k.ac(x); k.E.etkin.at({ document: x }); await bekle(50);
  assert.match(k.cubuk.at(-1), /denetlenmedi/); assert.equal(k.uyari.length, 1); assert.match(k.uyari[0], /temiz olduğu anlamına gelmez/);
});
test('veri yükleme betiği: aynı tabloya sütunsuz INSERT tek bulguda toplanır, gerçek hata ayrı kalır', () => {
  const q = Array.from({ length: 1500 }, (_, i) => `INSERT INTO musteri VALUES (${i}, 'a');`).join('\n') + "\nINSERT INTO urun VALUES (1);\nSELECT a.x FROM a WHERE a.y = NULL;\nSELECT a.z FROM a WHERE a.y = NULL;", { res } = analyze(q, { dialect: 'tsql' });
  const D = toDiagnostics(q, res, 'tr', { topla: true }), I = D.filter(d => d.rule === 'insertNoColumns'); assert.equal(I.length, 2); assert.match(I[0].message.split('\n')[0], /\+1499 yer: satır 2, 3, 4, 5, 6 …/); assert.equal(I[0].line, 0);
  assert.equal(D.filter(d => d.rule === 'eqNull').length, 2); assert.equal(toDiagnostics(q, res, 'tr').filter(d => d.rule === 'insertNoColumns').length, 1501);
  const cok = Array.from({ length: 1200 }, (_, i) => ({ rule: 'nolock', sev: 'info', line: i + 1, params: { table: 't' } })); assert.equal(toplu(cok).length, 1, 'sınırı aşan öteki tekrarlar da toplanır'); assert.equal(toplu(cok.slice(0, 50)).length, 50); assert.equal(toplu(cok.map(f => ({ ...f, sev: 'high' }))).length, 1200, 'yüksek önem toplanmaz');
});
const klasor = (k, n) => { k.vscode.workspace.findFiles = async () => Array.from({ length: n }, (_, i) => ({ path: `m${i}.sql` })); k.vscode.workspace.fs.readFile = async u => { if (/json$/.test(u.path)) throw new Error('yok'); return new TextEncoder().encode('SELECT a.x FROM a WHERE a.y = NULL'); }; };
test('klasör taraması 2.000 dosyayı geçer, ilerleme yazar; sınırı aşınca sayıyı ve ne yapılacağını söyler', ATLA, async () => {
  const k = kur(); klasor(k, 2500); await k.cmds.get('queryMap.scanWorkspace')(); assert.deepEqual(k.hata, []); assert.match(k.belge[0], /2\.?500 dosya/); assert.ok(k.ilerleme.some(x => /okunuyor/.test(x)) && k.ilerleme.some(x => /tanınıyor/.test(x)) && k.ilerleme.some(x => /bağlar/.test(x)));
  const b = kur(); klasor(b, DESKTOP_MAX_FILES + 1); await b.cmds.get('queryMap.scanWorkspace')(); assert.equal(b.belge.length, 0); assert.match(b.uyari[0], /20\.001 dosya[\s\S]*20\.000[\s\S]*alt klasör/);
  const c = kur(); klasor(c, 0); await c.cmds.get('queryMap.scanWorkspace')(); assert.match(c.uyari[0], /bulunamadı/);
});
test('klasör taraması iptal edilir: rapor açılmaz, hata çıkmaz', ATLA, async () => {
  const k = kur(); klasor(k, 3000); const is = k.cmds.get('queryMap.scanWorkspace')(); while (!k.ilerleme.some(x => /^[\d.]+ \/ 3\.000 dosya/.test(x))) await bekle(10); k.window.iptal(); await is; assert.equal(k.belge.length, 0); assert.deepEqual(k.hata, []);
});
test('tarayıcı sınırı değişmedi: seçenek verilmezse 2.000', () => assert.throws(() => runProject(Array.from({ length: 2001 }, (_, i) => ({ name: i + '.sql', sql: 'SELECT 1' }))), /tooManyFiles/));

const onem = (q, kural) => analyze(q, { dialect: 'tsql' }).res.findings.filter(f => f.rule === kural).map(f => f.sev);
test('birleşimde sayaç satırı ve toplam satırı: yüksek değil; unutulmuş bağ yine yüksek', () => {
  assert.deepEqual(onem("SELECT a.cntr_value, b.cntr_value AS t FROM sys.dm_os_performance_counters a INNER JOIN sys.dm_os_performance_counters b ON b.counter_name LIKE 'Total%' WHERE a.counter_name LIKE 'Target%'", 'cartesianJoin'), ['info']);
  assert.deepEqual(onem('SELECT o.sure, t.sure AS toplam FROM #Olcum o INNER JOIN #Olcum t ON t.tur = 0 WHERE o.puan > 0', 'cartesianJoin'), ['mid']);
  assert.deepEqual(onem('SELECT s.tutar, m.bolge FROM siparis s INNER JOIN musteri m ON m.durum = 0', 'cartesianJoin'), ['high']);
  assert.deepEqual(onem('SELECT s.tutar, d.adet FROM siparis s INNER JOIN siparis d ON s.durum = 0', 'cartesianJoin'), ['high']);
});
test('bu betikte GROUP BY ile doldurulan tabloyla birleşim "kesin çift sayım" sayılmaz; gruplanmadan doldurulan sayılır', () => {
  const q = dolum => `CREATE TABLE #i (id INT PRIMARY KEY, okuma INT, grup INT);\nCREATE TABLE #b (b_id INT IDENTITY PRIMARY KEY, i_id INT, mb INT);\nINSERT #b (i_id, mb) ${dolum};\nSELECT i.grup, SUM(i.okuma) AS okuma FROM #i i JOIN #b b ON b.i_id = i.id GROUP BY i.grup;`;
  const grup = 'SELECT p.i_id, SUM(p.mb) FROM parca p GROUP BY p.i_id, p.db', duz = 'SELECT p.i_id, p.mb FROM parca p';
  assert.deepEqual(onem(q(grup), 'fanOut'), ['mid']); assert.deepEqual(onem(q(duz), 'fanOut'), ['high']); assert.deepEqual(onem(q(`${grup};\nINSERT #b (i_id, mb) ${duz}`), 'fanOut'), ['high'], 'bir dolum bile gruplanmamışsa');
  assert.deepEqual(onem(q('SELECT p.x, SUM(p.mb) FROM parca p GROUP BY p.i_id, p.x').replace('b.i_id = i.id', 'b.mb = i.id'), 'fanOut'), ['high'], 'bağlanan sütun toplanmış değer');
});
