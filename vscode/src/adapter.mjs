// VS Code eklentisinin vscode API'sinden bağımsız kısmı: çekirdek sonucunu tanılamaya, hızlı düzeltmeye
// ve yoksay yorumuna çevirir. vscode nesnesi parametre olarak gelir; testte sahte nesneyle sınanır.
import { run, applyFixes, applyRisky, outputsOf, traceUp } from '../../web/js/core.js';
import { findingText, ruleLabel, checkSql } from '../../web/js/i18n.js';
import { fileScore } from '../../web/js/score.js';
import { tekrarsiz, yerEki } from '../../web/js/tekrar.js';

export const SQL_LANGS = ['sql', 'tsql', 'mssql', 'postgres', 'pgsql', 'plsql', 'oraclesql', 'mysql', 'bigquery', 'snowflake-sql', 'databricks', 'sparksql', 'jinja-sql'];

// Altı çizilecek yer: önerinin yerini aldığı metin, yoksa mesajdaki koşul ya da ifade; ikisi de bulunamazsa satır. Hep bulgunun satırından başlar
export function aralik(text, lines, line, f) {
  const raw = lines[line] || '', bas = raw.length - raw.trimStart().length, butun = { startCol: bas, endLine: line, endCol: Math.max(bas + 1, raw.trimEnd().length) };
  const p = f.params || {}, fx = p.fix;
  if (fx && fx.from && Array.isArray(fx.at)) for (const a of fx.at) { if (text.slice(a, a + fx.from.length) !== fx.from) continue; const on = text.slice(0, a), l0 = on.split('\n').length - 1; if (l0 !== line) continue; const c0 = a - (on.lastIndexOf('\n') + 1), P = fx.from.trimEnd().split('\n'); return { startCol: c0, endLine: l0 + P.length - 1, endCol: P.length === 1 ? c0 + P[0].length : P[P.length - 1].length }; }
  const parca = String(p.cond || p.expr || '').split('…')[0].trim(); if (parca.length < 3) return butun;
  const m = new RegExp(parca.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')).exec(raw); return m ? { startCol: m.index, endLine: line, endCol: m.index + m[0].length } : butun;
}
// VS Code dosya başına 1.000 bulgu gösterir. Aynı tabloya sütun adı yazılmamış INSERT'ler tek bulguda toplanır (veri yükleme betiğinde
// binlerce satır aynı nottur); yine sınırı aşıyorsa öteki tekrarlar da toplanır. Yüksek önemdeki bulgu hiç toplanmaz
export const EN_COK = 1000;
export function toplu(findings) {
  const ilk = new Map(), out = [];
  for (const f of findings) { const k = f.rule === 'insertNoColumns' && f.sev !== 'high' ? String(f.params && f.params.table).toLowerCase() : null; if (k == null) { out.push(f); continue; } if (!ilk.has(k)) { ilk.set(k, out.length); out.push(f); continue; } const i = ilk.get(k); if (!out[i].yer) out[i] = { ...out[i], yer: [], asil: out[i] }; out[i].yer.push({ line: f.line, stmt: f.stmt }); }
  return out.length > EN_COK ? tekrarsiz(out) : out;
}
// Bulgu → { line (0 tabanlı), startCol, endCol, severity, message, code, fix? }
export function toDiagnostics(text, res, lang = 'tr', { topla = false } = {}) {
  const lines = text.split('\n');
  return (topla ? toplu(res.findings) : res.findings).map(f => {
    const ft = findingText(f, lang); ft.title += yerEki(f, lang);
    const line = Math.max(0, Math.min(lines.length - 1, (f.line || 1) - 1));
    return { line, ...aralik(text, lines, line, f), sev: f.sev, rule: f.rule, message: `${ft.title}\n${ft.why}\n${lang === 'tr' ? 'Öneri' : 'Suggestion'}: ${ft.fix}`, short: ft.title, fix: f.params && f.params.fix ? f.params.fix : null, check: f.params && f.params.check ? checkSql(f.params.check, lang) : null, finding: f.asil || f };
  });
}

// Satırın üstüne yoksay yorumu (web'deki "Yoksay" ile aynı biçim)
export function ignoreEdit(text, line0, rule, lang = 'tr') {
  const raw = text.split('\n')[line0] || ''; const indent = raw.match(/^\s*/)[0];
  return { line: line0, insert: `${indent}-- ${lang === 'tr' ? 'sorgu-haritasi: yoksay' : 'query-map: ignore'} ${rule}\n` };
}

// Tek önerinin uygulanmış metni. Çekirdek yalnız sonucu değiştirmeyen öneriyi uygular; ötekinde null döner
export const applyAnyway = (text, finding, opts) => applyRisky(text, finding, opts || {});
export function applyOne(text, finding, opts = null) { const r = applyFixes(text, [finding], opts); return r.applied ? r.sql : null; }

export function analyze(text, opts = {}) {
  const res = run(text, { dialect: opts.dialect && opts.dialect !== 'auto' ? opts.dialect : undefined, schema: opts.schema || '', config: opts.config || null });
  return { res, score: fileScore(res) };
}

// Komut: çıktı sütunlarının kökeni (Markdown)
export function lineageMarkdown(res, lang = 'tr') {
  const tr = lang === 'tr'; const out = [tr ? '# Sütun kökeni' : '# Column lineage', ''];
  for (const st of res.stats.filter(s => s.mappable)) {
    out.push(`## ${tr ? 'İfade' : 'Statement'} ${st.index + 1}${st.target ? ' · ' + st.target : ''} (${tr ? 'satır' : 'line'} ${st.line})`, '');
    out.push(tr ? '| Sütun | İfade | Kaynağı |' : '| Column | Expression | Source |', '|---|---|---|');
    for (const o of outputsOf(res, st.index)) out.push(`| ${o.name} | ${o.expr ? '`' + String(o.expr).replace(/\|/g, '\\|').replace(/`/g, "'") + '`' : ''} | ${o.sources.map(s => s.rows ? `${s.table} (${tr ? 'satır sayımı' : 'row count'})` : `${s.table}.${s.column}`).join(', ') || '—'} |`);
    out.push('');
  }
  return out.join('\n');
}
export { ruleLabel, traceUp };
