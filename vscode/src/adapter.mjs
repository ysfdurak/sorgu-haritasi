// VS Code eklentisinin vscode API'sinden bağımsız kısmı: çekirdek sonucunu tanılamaya, hızlı düzeltmeye
// ve yoksay yorumuna çevirir. vscode nesnesi parametre olarak gelir; testte sahte nesneyle sınanır.
import { run, applyFixes, applyRisky, outputsOf, traceUp } from '../../web/js/core.js';
import { findingText, ruleLabel, checkSql } from '../../web/js/i18n.js';
import { fileScore } from '../../web/js/score.js';

export const SQL_LANGS = ['sql', 'tsql', 'mssql', 'postgres', 'pgsql', 'plsql', 'oraclesql', 'mysql', 'bigquery', 'snowflake-sql', 'databricks', 'sparksql', 'jinja-sql'];

// Bulgu → { line (0 tabanlı), startCol, endCol, severity, message, code, fix? }
export function toDiagnostics(text, res, lang = 'tr') {
  const lines = text.split('\n');
  return res.findings.map(f => {
    const ft = findingText(f, lang);
    const line = Math.max(0, Math.min(lines.length - 1, (f.line || 1) - 1));
    const raw = lines[line] || ''; const startCol = raw.length - raw.trimStart().length;
    return { line, startCol, endCol: Math.max(startCol + 1, raw.trimEnd().length), sev: f.sev, rule: f.rule, message: `${ft.title}\n${ft.why}\n${lang === 'tr' ? 'Öneri' : 'Suggestion'}: ${ft.fix}`, short: ft.title, fix: f.params && f.params.fix ? f.params.fix : null, check: f.params && f.params.check ? checkSql(f.params.check, lang) : null, finding: f };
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
