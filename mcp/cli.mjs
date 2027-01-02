#!/usr/bin/env node
// Sorgu Haritası komut satırı: CI'da kalite kapısı ve rapor. Web ve MCP ile aynı çekirdek; ağa çıkmaz, sorgu çalıştırmaz.
//
//   node cli.mjs <klasör ya da dosya>... [seçenekler]
//     --diyalekt tsql|postgres|mysql|oracle|bigquery|sqlite|snowflake|databricks   (boşsa tahmin)
//     --sema <dosya>        CREATE TABLE betiği ya da INFORMATION_SCHEMA çıktısı
//     --esik yuksek|orta|bilgi|yok   bu önemde (ve üstünde) bulgu varsa çıkış kodu 1 (varsayılan: yuksek)
//     --temel <önceki.json> yalnız temelde olmayan YENİ bulgular kapıya takılır; eğilim yazdırılır
//     --json <dosya>        makinece okunur sonuç (sonraki çalıştırmada --temel olarak verilir)
//     --sarif <dosya>       GitHub "Code scanning" biçimi
//     --md <dosya> --xlsx <dosya>   Markdown / Excel rapor
//     --ayar <dosya>        ekip kural ayarı (yoksa klasör kökündeki .sorgu-haritasi.json)
//     --ek <hepsi|hiz,tasarim,ad,bicim>   ekip kuralları da (hata değildir, puana girmez; ayar dosyasında "ek" ile aynı)
//     --degisen a.sql,b.sql değişen dosyaların aşağı akış etkisi (PR yorumu için); @liste.txt de olur
//     --pr-yorum <dosya>    yalnız etki bölümünü Markdown olarak yazar (gh pr comment --body-file)
//     --dil tr|en
// Çıkış kodu: 0 geçti, 1 kapıya takıldı, 2 kullanım hatası.
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { ortakYukle } from '../web/js/pbiusage.js';
await ortakYukle();
import { runProject, projectMarkdown, DESKTOP_MAX_FILES, DESKTOP_MAX_CHARS, changeImpact, changeImpactMarkdown } from '../web/js/project.js';
import { parseConfig } from '../web/js/config.js';
import { yerEki } from '../web/js/tekrar.js';
import { readProjectFile, PROJECT_EXT, BINARY_EXT, cozMetin } from '../web/js/readers.js';
import { projectXlsx } from '../web/js/xlsx.js';
import { t, findingText, ruleLabel, ruleUrl, SITE } from '../web/js/i18n.js';

process.stdout.on('error', e => { if (e.code === 'EPIPE') process.exit(process.exitCode || 0); throw e; }); // | head ile kesilirse sessiz çık
const args = process.argv.slice(2);
const opt = {}; const inputs = [];
for (let i = 0; i < args.length; i++) { const a = args[i]; if (a.startsWith('--')) { opt[a.slice(2)] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; } else inputs.push(a); }
const lang = opt.dil === 'en' ? 'en' : 'tr';
const say = (tr, en) => console.log(lang === 'tr' ? tr : en);
if (!inputs.length || opt.yardim || opt.help) { say('Kullanım: node cli.mjs <klasör|dosya>... [--esik yuksek|orta|bilgi|yok] [--temel onceki.json] [--json sonuc.json] [--md rapor.md] [--xlsx rapor.xlsx] [--sema sema.sql] [--ayar .sorgu-haritasi.json] [--ek hepsi|hiz,tasarim,ad,bicim] [--degisen a.sql,b.sql] [--diyalekt tsql] [--dil tr|en]', 'Usage: node cli.mjs <folder|file>... [--esik yuksek|orta|bilgi|yok] [--temel previous.json] [--json result.json] [--md report.md] [--xlsx report.xlsx] [--sema schema.sql] [--ayar .sorgu-haritasi.json] [--ek hepsi|hiz,tasarim,ad,bicim] [--degisen a.sql,b.sql] [--diyalekt tsql] [--dil tr|en]'); process.exit(inputs.length ? 0 : 2); }

async function readSql(p) {
  return cozMetin(await fs.readFile(p));
}
// Web ve MCP ile aynı okuma kuralı: .sql, Power BI (.tmdl/.bim/.pbit/.pbix), SSIS, SSRS, dbt .yml/.md
const yollar = new Map(); // klasör içindeki ad → çalışma klasörüne göre yol (GitHub satır notunu depo köküne göre arar)
async function collect(p, base, out) {
  const st = await fs.stat(p);
  if (st.isDirectory()) { for (const e of await fs.readdir(p, { withFileTypes: true })) if (!e.name.startsWith('.') && e.name !== 'node_modules' && e.name !== 'target' && e.name !== 'dbt_packages') await collect(path.join(p, e.name), base, out); }
  else if (PROJECT_EXT.test(p) && st.size <= (BINARY_EXT.test(p) ? 300_000_000 : 10_000_000)) { const r = await readProjectFile(path.relative(base, p).split(path.sep).join('/') || path.basename(p), await fs.readFile(p)); if (r) { out.push(r); const y = path.relative(process.cwd(), p).split(path.sep).join('/'); if (!/^(\.\.|[a-z]:)/i.test(y)) yollar.set(r.name, y); } }
}
const files = [];
for (const inp of inputs) { const abs = path.resolve(inp); const st = await fs.stat(abs).catch(() => null); if (!st) { say(`Bulunamadı: ${inp}`, `Not found: ${inp}`); process.exit(2); } await collect(abs, st.isDirectory() ? abs : path.dirname(abs), files); }
if (!files.length) { say('SQL dosyası bulunamadı.', 'No SQL files found.'); process.exit(2); }
const schema = opt.sema ? await readSql(opt.sema) : '';
// Ekip kural ayarı: --ayar dosya, yoksa ilk klasörün kökündeki .sorgu-haritasi.json
let config = null, cfgPath = opt.ayar || null;
if (!cfgPath) for (const inp of inputs) { const c = path.join(path.resolve(inp), '.sorgu-haritasi.json'); if (await fs.stat(c).then(s => s.isFile(), () => false)) { cfgPath = c; break; } }
if (cfgPath) { try { config = await fs.readFile(cfgPath, 'utf8'); const pc = parseConfig(config); if (pc.error) { say(`Ayar dosyası okunamadı (geçersiz JSON): ${cfgPath}`, `Settings file is not valid JSON: ${cfgPath}`); process.exit(2); } if (!opt.esik && pc.threshold) opt.esik = pc.threshold; } catch { say(`Ayar dosyası bulunamadı: ${cfgPath}`, `Settings file not found: ${cfgPath}`); process.exit(2); } }
if (opt.ek) { const j = config ? JSON.parse(config.replace(/^\uFEFF/, '')) : {}; j.ek = opt.ek === true ? true : String(opt.ek).split(','); config = JSON.stringify(j); }
let P; try { P = runProject(files, { dialect: opt.diyalekt || 'auto', schema, config, maxFiles: DESKTOP_MAX_FILES, maxChars: DESKTOP_MAX_CHARS }); }
catch (e) { if (!/^(tooManyFiles|tooLarge)$/.test(e.code)) throw e; say(`Klasör tek tarama için çok büyük (${files.length} dosya; en çok ${DESKTOP_MAX_FILES} dosya ve ${DESKTOP_MAX_CHARS / 1e6} MB). Alt klasörleri ayrı ayrı ver.`, `The folder is too large for one scan (${files.length} files; at most ${DESKTOP_MAX_FILES} files and ${DESKTOP_MAX_CHARS / 1e6} MB). Scan its subfolders separately.`); process.exit(2); }
const T = P.totals;

// Bulgu anahtarı satır numarasından bağımsızdır: dosyaya satır eklemek eski bulguyu "yeni" yapmasın
const key = (file, f) => f.ek ? `${file}|${f.rule}` : `${file}|${f.rule}|${JSON.stringify(Object.fromEntries(Object.entries(f.params || {}).filter(([k]) => !['fix', 'check'].includes(k))))}`;
const all = []; P.files.forEach(f => (f.findings || []).forEach(x => all.push({ file: f.name, line: x.line, sev: x.sev, ...(x.ek ? { ek: x.ek } : {}), rule: x.rule, title: findingText(x, lang).title + yerEki(x, lang), key: key(f.name, x) })));
// Power BI modeli ve rapor bulguları (kırık başvuru, görselde olmayan alan, "/" ile bölme…)
for (const g of P.powerbi || []) for (const x of g.findings) { const file = (x.where.file || g.name).replace(/ › .*$/, ''); all.push({ file, line: x.where.line || 1, sev: x.sev, rule: x.rule, title: findingText(x, lang).title, key: key(file, x) }); }
const result = { tool: 'sorgu-haritasi', date: new Date().toISOString(), dialect: P.dialect, totals: T, score: P.score, metrics: (P.metrics || []).filter(m => m.type === 'formula').map(m => ({ name: m.name, variants: m.variants.map(v => v.expr) })), findings: all };

let base = null;
if (opt.temel) { try { base = JSON.parse(await fs.readFile(opt.temel, 'utf8')); } catch { say(`Temel okunamadı, bütün bulgular yeni sayılıyor: ${opt.temel}`, `Baseline could not be read; all findings count as new: ${opt.temel}`); } }
const baseKeys = new Set((base && base.findings || []).map(f => f.key));
const fresh = base ? all.filter(f => !baseKeys.has(f.key)) : all;
const gone = base ? (base.findings || []).filter(f => !all.some(x => x.key === f.key)) : [];

const sevName = { high: t(lang, 'sev.high'), mid: t(lang, 'sev.mid'), info: t(lang, 'sev.info') };
say(`Sorgu Haritası · ${T.files} dosya · ${T.statements} ifade · ${T.tables} tablo · ${P.ms} ms`, `Query Map · ${T.files} files · ${T.statements} statements · ${T.tables} tables · ${P.ms} ms`);
say(`${T.filesHigh} dosyada yüksek, ${T.filesMid} dosyada orta risk; ${T.filesClean} dosya temiz. Bulgular: ${T.high} yüksek, ${T.mid} orta, ${T.info} bilgi. Farklı formüllü metrik: ${T.metricsInconsistent || 0}.`,
  `${T.filesHigh} files with high, ${T.filesMid} with medium risk; ${T.filesClean} clean. Findings: ${T.high} high, ${T.mid} medium, ${T.info} info. Metrics with differing formulas: ${T.metricsInconsistent || 0}.`);
if (T.pbixCompressed) say(`${T.pbixCompressed} .pbix dosyasının modeli Power BI'ın kendi sıkıştırmasıyla saklanıyor, açılamadı. Power BI Desktop'ta Dosya → Dışarı aktar → Power BI şablonu (.pbit) ya da Farklı kaydet → .pbip ile kaydedip onu verin.`, `The model of ${T.pbixCompressed} .pbix files uses Power BI's own compression and could not be opened. Export a Power BI template (.pbit) or save as .pbip in Power BI Desktop and pass that instead.`);
if (cfgPath) say(`Ayar: ${path.relative(process.cwd(), cfgPath) || cfgPath} (${T.configRules} kural değiştirildi${T.ignoredFiles ? `, ${T.ignoredFiles} dosya yok sayıldı` : ''})`, `Settings: ${path.relative(process.cwd(), cfgPath) || cfgPath} (${T.configRules} rules changed${T.ignoredFiles ? `, ${T.ignoredFiles} files ignored` : ''})`);
if ((P.powerbi || []).length) say(`Power BI: ${T.pbiMeasures} ölçü, ${T.pbiVisuals} görsel; ${T.pbiFindings} bulgu (${T.pbiHigh} yüksek); kullanılmayan ${T.pbiUnusedMeasures} ölçü, ${T.pbiUnusedColumns} sütun${T.pbiUsageUnknown ? ` (${T.pbiUsageUnknown} modelde hesaplanamadı)` : ''}.`, `Power BI: ${T.pbiMeasures} measures, ${T.pbiVisuals} visuals; ${T.pbiFindings} findings (${T.pbiHigh} high); unused ${T.pbiUnusedMeasures} measures, ${T.pbiUnusedColumns} columns${T.pbiUsageUnknown ? ` (could not be computed in ${T.pbiUsageUnknown} model(s))` : ''}.`);
for (const g of P.powerbi || []) if ((g.unreadParts || []).length) say(`  ${g.name}: modelin ya da raporun bir parçası okunamadı (${g.unreadParts.join(', ')}); kullanılmayan alanlar hesaplanamadı, hiçbir ölçü ya da sütun "kullanılmıyor" sayılmadı.`, `  ${g.name}: part of the model or report could not be read (${g.unreadParts.join(', ')}); unused fields could not be computed and nothing was marked unused.`);
if (T.dbtModels) say(`dbt: ${T.dbtModels} model, schema.yml'den ${T.dbtTests || 0} test ve ${T.described || 0} sütun açıklaması.`, `dbt: ${T.dbtModels} models, ${T.dbtTests || 0} tests and ${T.described || 0} column descriptions from schema.yml.`);
if (base && base.totals) {
  const d = (a, b) => (b - a > 0 ? '+' : '') + (b - a);
  say(`Eğilim (temel ${String(base.date || '').slice(0, 10)}): yüksek ${base.totals.high} → ${T.high} (${d(base.totals.high, T.high)}), orta ${base.totals.mid} → ${T.mid} (${d(base.totals.mid, T.mid)}), ortalama puan ${base.score ?? '—'} → ${P.score ?? '—'}. Yeni bulgu: ${fresh.length}, giderilen: ${gone.length}.`,
    `Trend (baseline ${String(base.date || '').slice(0, 10)}): high ${base.totals.high} → ${T.high} (${d(base.totals.high, T.high)}), medium ${base.totals.mid} → ${T.mid} (${d(base.totals.mid, T.mid)}), average score ${base.score ?? '—'} → ${P.score ?? '—'}. New findings: ${fresh.length}, resolved: ${gone.length}.`);
}
const RANK = { high: 0, mid: 1, info: 2 };
const yolu = f => yollar.get(f) || yollar.get(String(f).replace(/ › .*$/, '')) || f, kacis = s => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A'), kacisO = s => kacis(s).replace(/:/g, '%3A').replace(/,/g, '%2C');
const lim = { yuksek: 0, high: 0, orta: 1, mid: 1, medium: 1, bilgi: 2, info: 2, yok: -1, none: -1 }[String(opt.esik || 'yuksek').toLowerCase()] ?? 0;
const durdurur = f => RANK[f.sev] <= lim && !(f.ek && f.sev === 'info'); // ekip kuralı hata değildir: önemi ayarda yükseltilmedikçe kapıya takılmaz
const blocking = lim < 0 ? [] : fresh.filter(f => durdurur(f));
for (const f of fresh.sort((a, b) => RANK[a.sev] - RANK[b.sev]).slice(0, 60)) {
  const tag = durdurur(f) ? (lang === 'tr' ? '✗' : '✗') : '·';
  console.log(`${tag} ${f.file}:${f.line} [${sevName[f.sev]}] ${f.title}`);
  // GitHub Actions açıklaması: PR'da ilgili satırın yanında görünür
  if (process.env.GITHUB_ACTIONS && RANK[f.sev] <= 1) console.log(`::${f.sev === 'high' ? 'error' : 'warning'} file=${kacisO(yolu(f.file))},line=${f.line},title=${kacisO(ruleLabel(f.rule, lang))}::${kacis(f.title.replace(/[\r\n]+/g, ' '))}`);
}
if (fresh.length > 60) say(`… ve ${fresh.length - 60} bulgu daha`, `… and ${fresh.length - 60} more`);

// --degisen: PR'da değişen dosyaların aşağı akış etkisi. "a.sql,b.sql" ya da @liste.txt (git diff --name-only çıktısı)
let impactMd = '';
if (opt.degisen) {
  let list = String(opt.degisen === true ? '' : opt.degisen);
  if (list.startsWith('@')) { try { list = await fs.readFile(list.slice(1), 'utf8'); } catch { say(`Liste okunamadı: ${list.slice(1)}`, `List could not be read: ${list.slice(1)}`); process.exit(2); } }
  const names = list.split(/[,\r\n]+/).map(s => s.trim()).filter(s => s && /\.(sql|tmdl|bim|pbit|pbix|dtsx|rdlc?|json)$/i.test(s));
  impactMd = changeImpactMarkdown(P, changeImpact(P, names), lang);
  console.log('\n' + impactMd + '\n');
  if (opt['pr-yorum']) await fs.writeFile(opt['pr-yorum'], impactMd + '\n');
}
if (opt.json) await fs.writeFile(opt.json, JSON.stringify(result, null, 1));
if (opt.sarif) {
  const LV = { high: 'error', mid: 'warning', info: 'note' }, kurallar = [...new Map(all.map(f => [f.rule, f])).values()];
  await fs.writeFile(opt.sarif, JSON.stringify({ $schema: 'https://json.schemastore.org/sarif-2.1.0.json', version: '2.1.0', runs: [{ tool: { driver: { name: 'Query Map', informationUri: 'https://sorgu-haritasi.ysfdurak.com', rules: kurallar.map(f => ({ id: f.rule, shortDescription: { text: ruleLabel(f.rule, lang) }, ...(ruleUrl(f.rule, lang) ? { helpUri: ruleUrl(f.rule, lang, SITE) } : {}), defaultConfiguration: { level: LV[f.sev] } })) } },
    results: all.map(f => ({ ruleId: f.rule, level: LV[f.sev], message: { text: f.title }, partialFingerprints: { queryMap: f.key }, locations: [{ physicalLocation: { artifactLocation: { uri: encodeURI(yolu(f.file)) }, region: { startLine: Math.max(1, f.line || 1) } } }] })) }] }, null, 1));
}
if (opt.md) await fs.writeFile(opt.md, (impactMd ? impactMd + '\n\n' : '') + projectMarkdown(P, lang, r => ruleLabel(r, lang)));
if (opt.xlsx) await fs.writeFile(opt.xlsx, projectXlsx(P, lang, r => ruleLabel(r, lang), f => findingText(f, lang).title));

if (blocking.length) { say(`Kalite kapısı: ${blocking.length} ${base ? 'yeni ' : ''}bulgu eşiği aşıyor (--esik ${opt.esik || 'yuksek'}).`, `Quality gate: ${blocking.length} ${base ? 'new ' : ''}findings at or above the threshold (--esik ${opt.esik || 'yuksek'}).`); process.exit(1); }
say('Kalite kapısı geçti.', 'Quality gate passed.');
