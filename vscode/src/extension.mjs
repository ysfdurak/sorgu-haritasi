// Sorgu Haritası VS Code eklentisi: SQL yazarken bulgular (tanılama), hızlı düzeltme ve yoksay,
// sütun kökeni ve belge komutları, çalışma alanı taraması. Web ve MCP ile aynı çekirdek; ağa çıkmaz, sorgu çalıştırmaz.
import * as vscode from 'vscode';
import { SQL_LANGS, toDiagnostics, ignoreEdit, applyOne, applyAnyway, analyze, lineageMarkdown } from './adapter.mjs';
import { docMarkdown } from '../../web/js/docgen.js';
import { serialize, hydrate } from '../../web/js/core.js';
import { runProject, projectMarkdown } from '../../web/js/project.js';
import { ortakYukle } from '../../web/js/pbiusage.js';
import { readProjectFile, PROJECT_EXT } from '../../web/js/readers.js';
import { parseConfig, CONFIG_NAME } from '../../web/js/config.js';
import { ruleLabel } from '../../web/js/i18n.js';

// Dil: ayar 'auto' ise VS Code arayüz dili; 'tr' ya da 'en' seçilirse arayüz İngilizce olsa bile o dil.
const lang = () => { const d = settings().get('language', 'auto'); if (d === 'tr' || d === 'en') return d; return (vscode.env.language || 'tr').toLowerCase().startsWith('tr') ? 'tr' : 'en'; };
const T = (tr, en) => lang() === 'tr' ? tr : en;
const SEV = () => ({ high: vscode.DiagnosticSeverity.Error, mid: vscode.DiagnosticSeverity.Warning, info: vscode.DiagnosticSeverity.Information });

const SOURCE = 'Query Map';
let collection, status, timers = new Map(), lastFindings = new Map(), configCache = new Map(), schemaCache = { key: null, text: '' };

function isSql(doc) { return SQL_LANGS.includes(doc.languageId) || /\.sql$/i.test(doc.fileName); }
function settings(doc) { return vscode.workspace.getConfiguration('queryMap', doc && doc.uri); }

// Çalışma alanı kökündeki .sorgu-haritasi.json (ekip kural ayarı)
async function configFor(doc) {
  const ws = vscode.workspace.getWorkspaceFolder(doc.uri); if (!ws) return null;
  const uri = vscode.Uri.joinPath(ws.uri, CONFIG_NAME); const k = uri.toString();
  try { const st = await vscode.workspace.fs.stat(uri); const c = configCache.get(k); if (c && c.mtime === st.mtime) return c.cfg; const txt = new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)); const cfg = parseConfig(txt); configCache.set(k, { mtime: st.mtime, cfg: cfg.error ? null : cfg }); return cfg.error ? null : cfg; } catch { return null; }
}
// Kullanıcı ayarı queryMap.teamRules: çalışma alanında ayar dosyası "ek" yazmadıysa bu gruplar açılır
function ekle(cfg, doc) { const g = [].concat(settings(doc).get('teamRules', []) || []); if (!g.length || (cfg && (cfg.ek === true || (cfg.ek || []).length))) return cfg; const c = cfg || parseConfig({}); return { ...c, ek: parseConfig({ ek: g }).ek }; }
// Ayar: sorguHaritasi.semaDosyasi (çalışma alanına göre yol): CREATE TABLE ya da şema sorgusu çıktısı
async function schemaFor(doc) {
  const p = settings(doc).get('schemaFile'); if (!p) return '';
  const ws = vscode.workspace.getWorkspaceFolder(doc.uri); const uri = ws ? vscode.Uri.joinPath(ws.uri, p) : vscode.Uri.file(p);
  try { const st = await vscode.workspace.fs.stat(uri); const key = uri.toString() + st.mtime; if (schemaCache.key !== key) schemaCache = { key, text: new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)) }; return schemaCache.text; } catch { return ''; }
}

async function lint(doc) {
  if (!isSql(doc) || !settings(doc).get('enabled', true)) return;
  const text = doc.getText(); if (text.length > 2_000_000) { collection.delete(doc.uri); lastFindings.delete(doc.uri.toString()); if (vscode.window.activeTextEditor && vscode.window.activeTextEditor.document === doc) { status.text = '$(map) –'; status.tooltip = T('Sorgu Haritası: dosya 2 MB\'tan büyük, yazarken denetlenmiyor. Web sürümü 10 MB\'a kadar okur.', 'Query Map: the file is over 2 MB, so it is not checked while typing. The web version reads up to 10 MB.'); status.show(); } return; }
  const { res, score } = analyze(text, { dialect: settings(doc).get('dialect', 'auto'), schema: await schemaFor(doc), config: ekle(await configFor(doc), doc) });
  const ds = toDiagnostics(text, res, lang());
  const S = SEV();
  collection.set(doc.uri, ds.map(d => { const x = new vscode.Diagnostic(new vscode.Range(d.line, d.startCol, d.line, d.endCol), d.message, S[d.sev]); x.source = SOURCE; x.code = d.rule; return x; }));
  lastFindings.set(doc.uri.toString(), { ds, res });
  if (vscode.window.activeTextEditor && vscode.window.activeTextEditor.document === doc) showStatus(score, ds.length);
}
function showStatus(score, n) {
  if (score == null) { status.hide(); return; }
  status.text = `$(map) ${score}/100${n ? ' · ' + n : ''}`; status.tooltip = T(`Sorgu Haritası kalite puanı · ${n} bulgu`, `Query Map quality score · ${n} findings`); status.show();
}
function schedule(doc) {
  const k = doc.uri.toString(); clearTimeout(timers.get(k));
  timers.set(k, setTimeout(() => { timers.delete(k); lint(doc); }, settings(doc).get('delay', 500)));
}

// Hızlı düzeltmeler: güvenli öneri ve "bu satırda yoksay"
class Actions {
  provideCodeActions(doc, range, ctx) {
    const st = lastFindings.get(doc.uri.toString()); if (!st) return [];
    const out = [];
    for (const diag of ctx.diagnostics.filter(d => d.source === SOURCE)) {
      const d = st.ds.find(x => x.line === diag.range.start.line && x.rule === diag.code); if (!d) continue;
      if (d.fix) {
        const adi = d.fix.del ? T(`sil: ${d.fix.from.trim()}`, `remove: ${d.fix.from.trim()}`).replace(/\s+/g, ' ') : d.fix.to, fixed = applyOne(doc.getText(), d.finding, { dialect: st.res.dialect });
        if (fixed != null) { const a = new vscode.CodeAction(T(`Öneriyi uygula: ${adi}`, `Apply suggestion: ${adi}`).slice(0, 120), vscode.CodeActionKind.QuickFix); a.diagnostics = [diag]; a.isPreferred = true; a.edit = new vscode.WorkspaceEdit(); a.edit.replace(doc.uri, new vscode.Range(0, 0, doc.lineCount, 0), fixed); out.push(a); }
        // Sonucu değiştirebilen öneri ayrı adla sunulur ve tercih edilen işaretini almaz; kararı yazan verir
        else if (!d.fix.safe) { const y = applyAnyway(doc.getText(), d.finding, { dialect: st.res.dialect }); if (y != null) { const a = new vscode.CodeAction(T(`Yine de uygula (sonucu değiştirebilir): ${adi}`, `Apply anyway (may change the result): ${adi}`).slice(0, 140), vscode.CodeActionKind.QuickFix); a.diagnostics = [diag]; a.edit = new vscode.WorkspaceEdit(); a.edit.replace(doc.uri, new vscode.Range(0, 0, doc.lineCount, 0), y); out.push(a); } }
      }
      const ig = ignoreEdit(doc.getText(), d.line, d.rule, lang());
      const a2 = new vscode.CodeAction(T(`Bu satırda yoksay (${ruleLabel(d.rule, lang())})`, `Ignore on this line (${ruleLabel(d.rule, lang())})`), vscode.CodeActionKind.QuickFix);
      a2.diagnostics = [diag]; a2.edit = new vscode.WorkspaceEdit(); a2.edit.insert(doc.uri, new vscode.Position(ig.line, 0), ig.insert); out.push(a2);
      if (d.check) { const a3 = new vscode.CodeAction(T('Kontrol sorgusunu panoya kopyala', 'Copy the check query'), vscode.CodeActionKind.QuickFix); a3.command = { command: 'queryMap.copyText', title: '', arguments: [d.check] }; out.push(a3); }
    }
    return out;
  }
}

async function openMarkdown(content) { const d = await vscode.workspace.openTextDocument({ language: 'markdown', content }); await vscode.window.showTextDocument(d, { preview: false }); }

export function activate(context) {
  collection = vscode.languages.createDiagnosticCollection('query-map');
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90); status.command = 'queryMap.document';
  context.subscriptions.push(collection, status,
    vscode.workspace.onDidOpenTextDocument(lint),
    vscode.workspace.onDidChangeTextDocument(e => schedule(e.document)),
    vscode.workspace.onDidSaveTextDocument(lint),
    vscode.workspace.onDidCloseTextDocument(d => { collection.delete(d.uri); lastFindings.delete(d.uri.toString()); }),
    vscode.window.onDidChangeActiveTextEditor(ed => { if (!ed || !isSql(ed.document)) { status.hide(); return; } lint(ed.document); }),
    vscode.languages.registerCodeActionsProvider(SQL_LANGS.map(l => ({ language: l })).concat([{ pattern: '**/*.sql' }]), new Actions(), { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
    vscode.commands.registerCommand('queryMap.copyText', async (q, oneri) => { await vscode.env.clipboard.writeText(q); vscode.window.showInformationMessage(oneri ? T('Önerilen yazım panoya kopyalandı.', 'Suggested rewrite copied.') : T('Kontrol sorgusu panoya kopyalandı.', 'Check query copied.')); }),
    vscode.commands.registerCommand('queryMap.document', async () => {
      const ed = vscode.window.activeTextEditor; if (!ed) return;
      const { res } = analyze(ed.document.getText(), { dialect: settings(ed.document).get('dialect', 'auto'), schema: await schemaFor(ed.document), config: await configFor(ed.document) });
      await openMarkdown(docMarkdown(hydrate(JSON.parse(JSON.stringify(serialize(res)))), lang()));
    }),
    vscode.commands.registerCommand('queryMap.lineage', async () => {
      const ed = vscode.window.activeTextEditor; if (!ed) return;
      const { res } = analyze(ed.document.getText(), { dialect: settings(ed.document).get('dialect', 'auto'), schema: await schemaFor(ed.document) });
      await openMarkdown(lineageMarkdown(res, lang()));
    }),
    vscode.commands.registerCommand('queryMap.scanWorkspace', async () => {
      const uris = await vscode.workspace.findFiles('**/*.{sql,tmdl,bim,pbit,pbix,dtsx,rdl,rdlc,yml,yaml,md,json}', '**/{node_modules,.git,target,dbt_packages}/**', 5000);
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: T('Sorgu Haritası: proje taranıyor', 'Query Map: scanning the project') }, async () => {
        const files = [];
        for (const u of uris) { if (!PROJECT_EXT.test(u.path) && !u.path.endsWith(CONFIG_NAME)) continue; const r = await readProjectFile(vscode.workspace.asRelativePath(u), await vscode.workspace.fs.readFile(u)); if (r) files.push(r); }
        const ws = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
        let config = null; if (ws) { try { config = new TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(ws.uri, CONFIG_NAME))); } catch { config = null; } }
        await ortakYukle();
        const p = runProject(files, { dialect: settings().get('dialect', 'auto'), config });
        await openMarkdown(projectMarkdown(p, lang(), r => ruleLabel(r, lang())));
      });
    })
  );
  // Ayar değişince (dil, diyalekt, şema) açık dosyalar yeniden denetlenir; yeni dil hemen görünür.
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration('queryMap')) for (const d of vscode.workspace.textDocuments) lint(d); }));
  for (const d of vscode.workspace.textDocuments) lint(d);
}
export function deactivate() { for (const t of timers.values()) clearTimeout(t); }
