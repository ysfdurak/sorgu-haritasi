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
import { ruleLabel, ruleUrl, SITE } from '../../web/js/i18n.js';

// Dil: ayar 'auto' ise VS Code arayüz dili; 'tr' ya da 'en' seçilirse arayüz İngilizce olsa bile o dil.
const lang = () => { const d = settings().get('language', 'auto'); if (d === 'tr' || d === 'en') return d; return (vscode.env.language || 'tr').toLowerCase().startsWith('tr') ? 'tr' : 'en'; };
const T = (tr, en) => lang() === 'tr' ? tr : en;
const SEV = () => ({ high: vscode.DiagnosticSeverity.Error, mid: vscode.DiagnosticSeverity.Warning, info: vscode.DiagnosticSeverity.Information });

const SIRA = { high: 2, mid: 1, info: 0 };
const kuralAdi = d => d.code && typeof d.code === 'object' ? d.code.value : d.code;
const SOURCE = 'Query Map';
let collection, status, timers = new Map(), lastFindings = new Map(), configCache = new Map(), soylenen = new Set(), sure = new Map(), schemaCache = { key: null, text: '' };

function isSql(doc) { return SQL_LANGS.includes(doc.languageId) || /\.sql$/i.test(doc.fileName); }
function settings(doc) { return vscode.workspace.getConfiguration('queryMap', doc && doc.uri); }

// Çalışma alanı kökündeki .sorgu-haritasi.json (ekip kural ayarı)
async function configFor(doc) {
  const ws = vscode.workspace.getWorkspaceFolder(doc.uri); if (!ws) return null;
  const uri = vscode.Uri.joinPath(ws.uri, CONFIG_NAME); const k = uri.toString();
  try { const st = await vscode.workspace.fs.stat(uri); const c = configCache.get(k); if (c && c.mtime === st.mtime) return c.cfg; const txt = new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)); const cfg = parseConfig(txt); configCache.set(k, { mtime: st.mtime, cfg: cfg.error ? null : cfg }); if (cfg.error) vscode.window.showWarningMessage(T(`${CONFIG_NAME} okunamadı: geçerli JSON değil. Ekip ayarı uygulanmıyor.`, `${CONFIG_NAME} could not be read: it is not valid JSON. Team settings are not applied.`)); return cfg.error ? null : cfg; } catch { return null; }
}
// Kullanıcı ayarı queryMap.teamRules: çalışma alanında ayar dosyası "ek" yazmadıysa bu gruplar açılır
function ekle(cfg, doc) { const g = [].concat(settings(doc).get('teamRules', []) || []); if (!g.length || (cfg && (cfg.ek === true || (cfg.ek || []).length))) return cfg; const c = cfg || parseConfig({}); return { ...c, ek: parseConfig({ ek: g }).ek }; }
// Ayar: sorguHaritasi.semaDosyasi (çalışma alanına göre yol): CREATE TABLE ya da şema sorgusu çıktısı
async function schemaFor(doc) {
  const p = settings(doc).get('schemaFile'); if (!p) return '';
  const ws = vscode.workspace.getWorkspaceFolder(doc.uri); const uri = ws ? vscode.Uri.joinPath(ws.uri, p) : vscode.Uri.file(p);
  try { const st = await vscode.workspace.fs.stat(uri); const key = uri.toString() + st.mtime; if (schemaCache.key !== key) schemaCache = { key, text: new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)) }; return schemaCache.text; } catch { const k = uri.toString(); if (!soylenen.has(k)) { soylenen.add(k); vscode.window.showWarningMessage(T(`Şema dosyası bulunamadı: ${p}. Türe ve anahtara dayanan kurallar şemasız çalışıyor.`, `Schema file not found: ${p}. Rules that depend on types and keys run without a schema.`)); } return ''; }
}

async function lint(doc) {
  if (!isSql(doc) || !settings(doc).get('enabled', true)) return;
  const text = doc.getText(); if (text.length > 2_000_000) { collection.delete(doc.uri); lastFindings.delete(doc.uri.toString()); if (vscode.window.activeTextEditor && vscode.window.activeTextEditor.document === doc) { status.text = '$(map) –'; status.tooltip = T('Sorgu Haritası: dosya 2 MB\'tan büyük, yazarken denetlenmiyor. Web sürümü 10 MB\'a kadar okur.', 'Query Map: the file is over 2 MB, so it is not checked while typing. The web version reads up to 10 MB.'); status.show(); } return; }
  const secenek = { schema: await schemaFor(doc), config: ekle(await configFor(doc), doc) }, t0 = Date.now(), { res, score } = analyze(text, { dialect: settings(doc).get('dialect', 'auto'), ...secenek }); sure.set(doc.uri.toString(), Date.now() - t0);
  const enAz = SIRA[settings(doc).get('minSeverity', 'info')] || 0, ds = toDiagnostics(text, res, lang()).filter(d => SIRA[d.sev] >= enAz);
  const S = SEV();
  collection.set(doc.uri, ds.map(d => { const x = new vscode.Diagnostic(new vscode.Range(d.line, d.startCol, d.endLine, d.endCol), d.message, S[d.sev]); x.source = SOURCE; const u = ruleUrl(d.rule, lang(), SITE); x.code = u ? { value: d.rule, target: vscode.Uri.parse(u) } : d.rule; return x; }));
  lastFindings.set(doc.uri.toString(), { ds, res });
  if (vscode.window.activeTextEditor && vscode.window.activeTextEditor.document === doc) showStatus(score, ds.length);
}
function showStatus(score, n) {
  if (score == null) { status.hide(); return; }
  status.text = `$(map) ${score}/100${n ? ' · ' + n : ''}`; status.tooltip = T(`Sorgu Haritası kalite puanı · ${n} bulgu`, `Query Map quality score · ${n} findings`); status.show();
}
function schedule(doc) {
  const k = doc.uri.toString(); clearTimeout(timers.get(k));
  timers.set(k, setTimeout(() => { timers.delete(k); lint(doc); }, Math.max(settings(doc).get('delay', 500), Math.min(4000, 1.5 * (sure.get(k) || 0))))); // büyük dosyada denetim ne kadar sürüyorsa bekleme de o kadar uzar: yazarken takılmaz
}

// Hızlı düzeltmeler: güvenli öneri ve "bu satırda yoksay"
class Actions {
  provideCodeActions(doc, range, ctx) {
    const st = lastFindings.get(doc.uri.toString()); if (!st) return [];
    const out = [];
    for (const diag of ctx.diagnostics.filter(d => d.source === SOURCE)) {
      const d = st.ds.find(x => x.line === diag.range.start.line && x.rule === kuralAdi(diag)); if (!d) continue;
      if (d.fix) {
        const adi = d.fix.del ? T(`sil: ${d.fix.from.trim()}`, `remove: ${d.fix.from.trim()}`).replace(/\s+/g, ' ') : d.fix.to, fixed = applyOne(doc.getText(), d.finding, { dialect: st.res.dialect });
        if (fixed != null) { const a = new vscode.CodeAction(T(`Öneriyi uygula: ${adi}`, `Apply suggestion: ${adi}`).slice(0, 120), vscode.CodeActionKind.QuickFix); a.diagnostics = [diag]; a.isPreferred = true; a.edit = new vscode.WorkspaceEdit(); a.edit.replace(doc.uri, new vscode.Range(0, 0, doc.lineCount, 0), fixed); out.push(a); }
        // Sonucu değiştirebilen öneri ayrı adla sunulur ve tercih edilen işaretini almaz; kararı yazan verir
        else if (!d.fix.safe) { const y = applyAnyway(doc.getText(), d.finding, { dialect: st.res.dialect }); if (y != null) { const a = new vscode.CodeAction(T(`Yine de uygula (sonucu değiştirebilir): ${adi}`, `Apply anyway (may change the result): ${adi}`).slice(0, 140), vscode.CodeActionKind.QuickFix); a.diagnostics = [diag]; a.edit = new vscode.WorkspaceEdit(); a.edit.replace(doc.uri, new vscode.Range(0, 0, doc.lineCount, 0), y); a.qm = 'duzelt'; out.push(a); } }
      }
      const ig = ignoreEdit(doc.getText(), d.line, d.rule, lang());
      const a2 = new vscode.CodeAction(T(`Bu satırda yoksay (${ruleLabel(d.rule, lang())})`, `Ignore on this line (${ruleLabel(d.rule, lang())})`), vscode.CodeActionKind.QuickFix);
      a2.diagnostics = [diag]; a2.edit = new vscode.WorkspaceEdit(); a2.edit.insert(doc.uri, new vscode.Position(ig.line, 0), ig.insert); a2.qm = 'yoksay'; out.push(a2);
      if (d.check) { const a3 = new vscode.CodeAction(T('Kontrol sorgusunu panoya kopyala', 'Copy the check query'), vscode.CodeActionKind.QuickFix); a3.command = { command: 'queryMap.copyText', title: '', arguments: [d.check] }; a3.qm = 'kontrol'; out.push(a3); }
      if (vscode.workspace.getWorkspaceFolder(doc.uri)) { const a4 = new vscode.CodeAction(T(`Bu kuralı çalışma alanında kapat (${ruleLabel(d.rule, lang())})`, `Turn this rule off in the workspace (${ruleLabel(d.rule, lang())})`), vscode.CodeActionKind.QuickFix); a4.diagnostics = [diag]; a4.command = { command: 'queryMap.disableRule', title: '', arguments: [doc.uri, d.rule] }; a4.qm = 'kapat'; out.push(a4); }
      const a5 = new vscode.CodeAction(T('Yersiz uyarı bildir', 'Report a false warning'), vscode.CodeActionKind.QuickFix); a5.diagnostics = [diag]; a5.command = { command: 'queryMap.reportFalse', title: '', arguments: [d.rule, st.res.dialect] }; a5.qm = 'bildir'; out.push(a5);
    }
    // Önce düzeltmeler, sonra kontrol, yoksay, kapat; bildirim bir kez ve en sonda
    const sira = a => (a.isPreferred ? 0 : a.edit && a.qm === 'duzelt' ? 1 : a.qm === 'kontrol' ? 2 : a.qm === 'yoksay' ? 3 : a.qm === 'kapat' ? 4 : 5);
    const bildir = out.findIndex(a => a.qm === 'bildir'); return out.filter((a, i) => a.qm !== 'bildir' || i === bildir).map((a, i) => [a, i]).sort((x, y) => sira(x[0]) - sira(y[0]) || x[1] - y[1]).map(x => x[0]);
  }
}

async function openMarkdown(content) { const d = await vscode.workspace.openTextDocument({ language: 'markdown', content }); await vscode.window.showTextDocument(d, { preview: false }); try { await vscode.commands.executeCommand('markdown.showPreview', d.uri); } catch { /* Markdown önizlemesi kapalıysa metin açık kalır */ } }

// İlk kullanım: beş gerçek hata içeren küçük sorgu
const ORNEK = l => l === 'tr' ? `-- Ctrl+. ile önerileri aç. Sorgu çalıştırılmaz.
SELECT m.ad, COUNT(CASE WHEN s.durum = 'iptal' THEN 1 ELSE 0 END) AS iptal_sayisi,
       SUM(s.tutar) / SUM(s.adet) AS ortalama_fiyat
FROM musteri m
LEFT JOIN siparis s ON s.musteri_id = m.id
WHERE s.tarih >= '20260101' AND m.bolge = NULL
  AND m.id NOT IN (SELECT k.musteri_id FROM kara_liste k)
GROUP BY m.ad;
` : `-- Press Ctrl+. to open the suggestions. The query is never run.
SELECT c.name, COUNT(CASE WHEN o.status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_count,
       SUM(o.amount) / SUM(o.quantity) AS average_price
FROM customer c
LEFT JOIN orders o ON o.customer_id = c.id
WHERE o.order_date >= '20260101' AND c.region = NULL
  AND c.id NOT IN (SELECT b.customer_id FROM block_list b)
GROUP BY c.name;
`;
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
    // Kuralı .sorgu-haritasi.json'da kapatır: dosya yoksa kurar, varsa öteki ayarları korur
    vscode.commands.registerCommand('queryMap.disableRule', async (docUri, rule) => {
      const ws = vscode.workspace.getWorkspaceFolder(docUri); if (!ws) return;
      const uri = vscode.Uri.joinPath(ws.uri, CONFIG_NAME); let j = {};
      try { j = JSON.parse(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)).replace(/^\uFEFF/, '')); } catch (e) { if (e instanceof SyntaxError) { vscode.window.showWarningMessage(T(`${CONFIG_NAME} geçerli JSON değil; önce onu düzelt.`, `${CONFIG_NAME} is not valid JSON; fix it first.`)); return; } }
      const en = j.rules && !j.kurallar, alan = en ? 'rules' : j.kurallar || lang() === 'tr' ? 'kurallar' : 'rules'; j[alan] = { ...j[alan], [rule]: alan === 'rules' ? 'off' : 'kapali' };
      await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(JSON.stringify(j, null, 2) + '\n')); configCache.delete(uri.toString());
      for (const d of vscode.workspace.textDocuments) lint(d);
      vscode.window.showInformationMessage(T(`${ruleLabel(rule, 'tr')}: bu çalışma alanında kapatıldı (${CONFIG_NAME}).`, `${ruleLabel(rule, 'en')}: turned off in this workspace (${CONFIG_NAME}).`));
    }),
    // Yalnız kural adı, lehçe ve sürüm yazılır; sorgu metni eklenmez
    vscode.commands.registerCommand('queryMap.reportFalse', async (rule, dialect) => {
      const v = (context.extension && context.extension.packageJSON.version) || '', baslik = T(`Yersiz uyarı: ${rule}`, `False warning: ${rule}`), govde = T(`Kural: ${rule}\nLehçe: ${dialect}\nSürüm: ${v} (VS Code)\n\nUyarı neden yersiz?\n\nKüçültülmüş örnek (tablo adlarını değiştirerek):\n`, `Rule: ${rule}\nDialect: ${dialect}\nVersion: ${v} (VS Code)\n\nWhy is the warning wrong here?\n\nA reduced example (with table names changed):\n`);
      await vscode.env.openExternal(vscode.Uri.parse(`https://github.com/ysfdurak/sorgu-haritasi/issues/new?template=2-hata.yml&title=${encodeURIComponent(baslik)}&ne=${encodeURIComponent(govde)}`));
    }),
    vscode.commands.registerCommand('queryMap.sample', async () => { const d = await vscode.workspace.openTextDocument({ language: 'sql', content: ORNEK(lang()) }); await vscode.window.showTextDocument(d); }),
    vscode.commands.registerCommand('queryMap.rules', () => vscode.env.openExternal(vscode.Uri.parse(SITE + (lang() === 'tr' ? 'kurallar' : 'rules')))),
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
