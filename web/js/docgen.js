// Sorgu Haritası: sorgu belgesi (Markdown). Web'de indirilir, MCP'de dosyaya yazılır.
// Metinlerin hepsi kullanıcının sorgusundan gelir; Markdown içinde HTML olarak çalışmasın diye
// < ve | kaçışlanır, kod parçaları ters tırnak sayısı ayarlanarak yazılır.
import { mermaidOf } from './mermaid.js';
import { TR_FOLD, trFold } from './fold.js';
import { t, findingText, checkSql } from './i18n.js';
import { traceUp, outputsOf, MAPPABLE, fixText } from './core.js';
import { yerelGun } from './ortak-zaman.js';
import { findDescription } from './describe.js';

const cell = s => String(s ?? '').replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/</g, '&lt;').replace(/\r?\n/g, ' ');
const text = s => String(s ?? '').replace(/</g, '&lt;').replace(/\r?\n/g, ' ');
const code = s => { s = String(s ?? '').replace(/\r?\n/g, ' '); if (!s) return ''; const n = Math.max(0, ...[...s.matchAll(/`+/g)].map(m => m[0].length)) + 1; const f = '`'.repeat(n); return `${f}${/^`|`$/.test(s) ? ' ' + s + ' ' : s}${f}`; };
const colName = (c) => c.name === '*' ? '*' : c.name;

export function summaryText(data, i, lang) {
  const s = data.stats[i]; if (!s) return '';
  if (s.kind === 'merge') return t(lang, 'sum.merge', { target: s.target, tables: s.tables, ops: (s.actions || []).join(' / ') || 'UPDATE' });
  if (s.kind === 'update' || s.kind === 'delete') return s.kind === 'delete' ? t(lang, 'sum.dmlDel', { target: s.target }) : t(lang, 'sum.dml', { op: 'UPDATE', target: s.target, tables: s.tables });
  let via = '';
  if (s.ctes) via = t(lang, 'sum.via', { ctes: s.ctes, subs: s.subs ? t(lang, 'sum.subs', { n: s.subs }) : '' });
  else if (s.subs) via = t(lang, 'sum.subsOnly', { n: s.subs });
  // SELECT * şemasız açılamaz: "1 sütun üretiyor" demek yanlış olurdu
  const st = data.statements[i], on = st && st.result && data.nodes.get(st.result);
  const star = on && on.order.some(k => data.cols.get(k).name === '*');
  let out = star ? t(lang, 'sum.star', { tables: s.tables, via }) : t(lang, 'sum.one', { tables: s.tables, via, cols: s.cols });
  if (s.target) out += ' ' + t(lang, 'sum.target', { target: s.target });
  return out;
}
export function riskText(data, i, lang) {
  const s = i == null ? data.findings.filter(f => !f.ek).reduce((a, f) => (a[f.sev]++, a), { high: 0, mid: 0, info: 0 }) : data.stats[i];
  const unk = i == null ? data.stats.some(x => x.fanUnknown) : s.fanUnknown;
  // Okunamayan parça varken "Risk bulunmadı" denmez: atlanan yerde DROP bile olabilir (SQH-04)
  const n = issueList(data, lang).length, clean = !s.high && !s.mid && !s.info;
  if (n) return (clean ? t(lang, 'sum.risk0Part', { n }) : riskLine(s, lang) + ' ' + t(lang, 'sum.partSkipped', { n })) + (unk ? ' ' + t(lang, 'sum.fanUnknown') : '');
  if (unk) return (clean ? t(lang, 'sum.risk0Other') : riskLine(s, lang)) + ' ' + t(lang, 'sum.fanUnknown');
  return riskLine(s, lang);
}
// Yordamda değişken mi sütun mu olduğu kesin olmayan adlar ve verilen karar (yoksa boş metin). i boşsa betiğin tamamı, satırıyla
export function assumedText(data, i, lang, sep = ' ') {
  const l = (data.assumed || []).filter(x => i == null || x.stmt === i), yaz = x => t(lang, 'assumed.' + x.karar, { x: x.names.slice(0, 8).join(', ') + (x.names.length > 8 ? ` +${x.names.length - 8}` : '') });
  return i == null ? l.slice(0, 15).map(x => `${t(lang, 'risk.line', { n: x.line })} · ${yaz(x)}`).join(sep) + (l.length > 15 ? `${sep}+${l.length - 15}` : '') : l.map(yaz).join(sep);
}
// Proje taraması: aynı adların dosya dosya özeti (yoksa boş dizi). kod: dosya ve adları Markdown'a uygun yazan işlev
export function assumedFiles(proj, lang, n = 15, kod = x => x) {
  const l = proj.files.filter(f => (f.assumed || []).length); if (!l.length) return [];
  const ad = f => f.assumed.slice(0, 8).map(x => `${x.names.slice(0, 8).map(kod).join(', ')}${x.names.length > 8 ? ` +${x.names.length - 8}` : ''} (${t(lang, 'assumed.k.' + x.karar)}, ${t(lang, 'risk.line', { n: x.line })})`).join(' · ') + (f.assumed.length > 8 ? ` +${f.assumed.length - 8}` : '');
  return [t(lang, 'assumed.lead', { n: l.length }), ...l.slice(0, n).map(f => `- ${kod(f.name)}: ${ad(f)}`), ...(l.length > n ? [`- +${l.length - n}`] : [])];
}
function riskLine(s, lang) {
  if (!s.high && !s.mid) return s.info ? t(lang, 'sum.riskInfo', { info: s.info }) : t(lang, 'sum.risk0');
  // sıfır olan önem düzeyi yazılmaz: "1 orta riskli bulgu var."
  const parts = [s.high ? t(lang, 'sum.rHigh', { n: s.high }) : null, s.mid ? t(lang, 'sum.rMid', { n: s.mid }) : null].filter(Boolean);
  return t(lang, 'sum.risk', { list: parts.join(lang === 'tr' ? ', ' : ' and '), n: s.high + s.mid });
}

export function docMarkdown(data, lang = 'tr', opts = {}) {
  const L = [];
  const date = opts.date || yerelGun();
  const mapped = data.stats.filter(s => s.mappable);
  const titleBit = mapped.length === 1 && mapped[0].target ? ` · ${mapped[0].target}` : '';
  L.push(`# ${t(lang, 'doc.title')}${text(titleBit)}`, '');
  L.push(`_${t(lang, 'doc.generated', { date })}_`, '');
  L.push(`**${t(lang, 'in.dialect')}:** ${t(lang, 'd.' + data.dialect)}  `);
  if (data.statements.length > 1) L.push(text(t(lang, 'sum.script', { n: data.statements.length, read: mapped.length })) + '  ');
  L.push(text(riskText(data, null, lang)), '');
  const bulgulariYaz = fs => {
    for (const f of fs) {
      const ft = findingText(f, lang);
      L.push(`- **${t(lang, 'sev.' + f.sev)}** · ${t(lang, 'risk.line', { n: f.line })} · ${text(ft.title)}  `, `  ${text(ft.why)}  `, `  _${t(lang, 'risk.fix')}:_ ${text(ft.fix)}`);
      // SQL kod bloğu: "<etiket" dizileri "< etiket" yapılır; SQL'de anlam aynıdır, Markdown görüntüleyicide etiket oluşmaz
      const safeSql = x => String(x).replace(/<(?=[A-Za-z\/!?])/g, '< ').replace(/```/g, "'''");
      if (f.params && f.params.fix) L.push('', '  ```sql', '  -- ' + t(lang, 'fix.title') + (f.params.fix.safe ? '' : ' (' + t(lang, 'fix.mayChange') + ')'), ...safeSql(fixText(f.params.fix, lang)).split('\n').map(x => '  ' + x), '  ```');
      if (f.params && f.params.check) L.push('', '  ```sql', '  -- ' + t(lang, 'chk.title'), ...safeSql(checkSql(f.params.check, lang)).split('\n').map(x => '  ' + x), '  ```');
    }
  };
  const multi = mapped.length > 1;
  for (const s of mapped) {
    const h = multi ? '###' : '##';
    if (multi) L.push(`## ${s.index + 1}. ${t(lang, 'st.label').toLowerCase().replace(TR_FOLD, trFold)} · ${t(lang, 'st.kind.' + (s.islem || s.kind))}${s.target ? ' ' + text(s.target) : ''} · ${t(lang, 'risk.line', { n: s.line })}`, '');
    L.push(`${h} ${t(lang, 'doc.h.summary')}`, '', text(summaryText(data, s.index, lang)) + ' ' + text(riskText(data, s.index, lang)), '');
    const st = data.statements[s.index];
    const nodes = st.nodes.map(id => data.nodes.get(id));
    const tables = nodes.filter(n => n.kind === 'table');
    const cizim = mermaidOf(data, s.index, lang);
    if (cizim) L.push(`${h} ${t(lang, 'doc.h.map')}`, '', '```mermaid', cizim, '```', '');
    if (tables.length) {
      L.push(`${h} ${t(lang, 'doc.h.sources')}`, '', `| ${t(lang, 'lin.table')} | ${t(lang, 'det.cols')} |`, '|---|---|');
      for (const n of tables) {
        const cols = n.order.map(k => data.cols.get(k)).filter(c => c.name !== '*').map(c => c.name);
        L.push(`| ${cell(n.name)}${n.fromStmt != null ? ' (' + cell(t(lang, 'n.from', { n: n.fromStmt + 1 })) + ')' : ''} | ${cell(cols.join(', ') || '—')} |`);
      }
      L.push('');
    }
    const steps = nodes.filter(n => n.kind === 'cte' || n.kind === 'derived' || n.kind === 'func' || n.kind === 'pivot');
    if (steps.length) {
      L.push(`${h} ${t(lang, 'doc.h.steps')}`, '', `| ${t(lang, 'doc.step')} | ${t(lang, 'det.fedBy')} | ${t(lang, 'det.cols')} |`, '|---|---|---|');
      for (const n of steps) {
        const ins = data.edges.filter(e => e.to === n.id).map(e => { const f = data.nodes.get(e.from); const lab = e.labels.filter(x => x !== 'FROM').join(', '); return (f.name || t(lang, 'n.sub')) + (lab ? ` (${lab})` : ''); });
        const cols = n.order.map(k => data.cols.get(k).name);
        const nm = (n.name || t(lang, 'n.sub')) + ` — ${t(lang, 'k.' + n.kind)}${n.subRole ? ' · ' + n.where + ' ' + n.subRole : ''}`;
        L.push(`| ${cell(nm)} | ${cell(ins.join('; ') || '—')} | ${cell(cols.join(', ') || '—')} |`);
      }
      L.push('');
    }
    const outs = outputsOf(data, s.index);
    if (outs.length) {
      // 0.5.0: kaynak sütunun açıklaması (MS_Description / COMMENT) varsa ayrı sütunda
      const D = data.descriptions, descOf = o => [...new Set([s.target && findDescription(D, s.target, o.name), ...o.sources.filter(x => x.column).map(x => findDescription(D, x.table, x.column))].filter(Boolean).map(e => e.text))].join(' / ');
      const withDesc = outs.some(o => descOf(o));
      L.push(`${h} ${t(lang, 'doc.h.outputs')}`, '', `| ${t(lang, 'lin.colhead')} | ${t(lang, 'lin.kindhead')} | ${t(lang, 'lin.expr')} | ${t(lang, 'lin.leaves')} |${withDesc ? ` ${t(lang, 'lin.desc')} |` : ''}`, withDesc ? '|---|---|---|---|---|' : '|---|---|---|---|');
      for (const o of outs) {
        const src = o.sources.map(x => `${x.table}${x.rows ? ' (' + t(lang, 'lin.rows') + ')' : '.' + x.column}${x.ambiguous ? ' (' + t(lang, 'lin.ambiguous') + ')' : x.inferred ? ' (' + t(lang, 'lin.inferred') + ')' : ''}`);
        L.push(`| ${cell(colName(o))} | ${cell(t(lang, 'lin.kind.' + o.kind))} | ${o.expr ? code(cell(o.expr)) : ''} | ${cell(src.join(', ') || '—')} |${withDesc ? ` ${cell(descOf(o) || '—')} |` : ''}`);
      }
      L.push('');
    }
    const fs = data.findings.filter(f => f.stmt === s.index && !f.ek);
    L.push(`${h} ${t(lang, 'doc.h.risks')}`, '');
    if (!fs.length) { const k = issueList(data, lang).length; L.push(text(k ? t(lang, 'sum.risk0Part', { n: k }) : t(lang, 'risk.none')), ''); }
    const av = assumedText(data, s.index, lang); if (av) L.push(text(av), '');
    bulgulariYaz(fs);
    L.push('');
  }
  // Haritası çıkmayan ifadelerin (CREATE INDEX, ALTER TABLE…) bulguları: başta sayılıp aşağıda hiç yazılmıyordu
  const haritali = new Set(mapped.map(s => s.index)), kalan = data.findings.filter(f => !haritali.has(f.stmt) && !f.ek);
  if (kalan.length) { L.push(`## ${t(lang, 'doc.h.risks')}`, ''); bulgulariYaz(kalan); L.push(''); }
  const issues = issueList(data, lang);
  if (issues.length) {
    L.push(`## ${t(lang, 'doc.h.issues')}`, '');
    for (const it of issues) L.push(`- ${t(lang, 'risk.line', { n: it.line })}: ${text(it.label)}${it.text ? ' — ' + code(it.text) : ''}`);
    L.push('');
  }
  return L.join('\n');
}

// Okunamayan parçalar: aynı türü tek satırda topla, en çok 40 kayıt
export function issueList(data, lang) {
  const out = []; const seen = new Set();
  // Tabloyu boşaltan ya da silen ifade sessizce atlanmaz (geçici tablolar ve tablo dışı DROP hariç)
  for (const s of data.statements) if (s.objects) for (const o of s.objects) if (!/^#/.test(o)) out.push({ line: s.line, code: 'dropped', label: t(lang, 'is.dropped', { x: `${s.keyword} ${o}` }), text: '' });
  for (const s of data.statements) if (s.kind === 'other' && s.keyword && !s.objects && s.keyword !== 'DROP' && !['SET', 'DECLARE', 'USE', 'GO', 'PRINT', 'BEGIN', 'END', 'COMMIT', 'ROLLBACK', 'RETURN', 'OPEN', 'CLOSE', 'FETCH', 'DEALLOCATE', 'THROW', 'RAISERROR', 'BREAK', 'CONTINUE', 'WAITFOR', 'EXIT', 'NULL', 'RAISE'].includes(s.keyword) && !String(s.keyword).startsWith('CREATE ')) out.push({ line: s.line, code: 'skipped', label: t(lang, 'is.skipped', { x: s.keyword }), text: '' });
  for (const i of data.issues) {
    if (i.code === 'unresolved') continue; // metnin sonunda eksik kalan parantez de söylenir (metni yoktur)
    const k = i.code + '|' + i.line; if (seen.has(k)) continue; seen.add(k);
    out.push({ line: i.line, code: i.code, label: t(lang, 'is.' + i.code, { x: i.extra || i.text }), text: i.code === 'unexpected' || i.code === 'expected' ? i.text : '' });
  }
  return out.sort((a, b) => a.line - b.line).slice(0, 40);
}
export { MAPPABLE, traceUp };
