#!/usr/bin/env node
// Sorgu Haritası MCP sunucusu (stdio, yerel). Web ile aynı çekirdeği kullanır; ağa çıkmaz,
// sorguyu çalıştırmaz, veritabanına bağlanmaz.
// Kullanım: node server.mjs <izinli klasör> [...]   (klasör verilmezse ev klasörü)
// Dosya yalnız izinli klasörlerin altından okunur; tek yazan araç (belge_kaydet) yeni bir .md dosyası yazar,
// var olanın üzerine yazmaz.
import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { run, outputsOf, mainStatement, traceUp, traceDown } from '../web/js/core.js';
import { t, findingText } from '../web/js/i18n.js';
import { summaryText, riskText, docMarkdown, issueList } from '../web/js/docgen.js';
import { DIALECTS } from '../web/js/lexer.js';

const MAX_BYTES = 2_000_000;
const ROOTS = (process.argv.slice(2).filter(a => !a.startsWith('--')).length ? process.argv.slice(2).filter(a => !a.startsWith('--')) : [os.homedir()]).map(r => path.resolve(r));
const inside = real => ROOTS.some(r => real === r || real.startsWith(r.endsWith(path.sep) ? r : r + path.sep));
async function checkPath(p) {
  let real; try { real = await fs.realpath(path.resolve(p)); } catch { throw new Error(`Yol bulunamadı / path not found: ${path.resolve(p)}`); }
  if (!inside(real)) throw new Error(`İzinli klasörlerin dışında / outside allowed folders: ${real}. İzinli / allowed: ${ROOTS.join(', ')}`);
  return real;
}
async function checkTarget(p) {
  const abs = path.resolve(p), real = await fs.realpath(path.dirname(abs));
  if (!inside(real)) throw new Error(`İzinli klasörlerin dışına yazılmaz / outside allowed folders: ${abs}`);
  try { await fs.access(abs); throw new Error(`Hedef zaten var, üzerine yazılmaz / target exists: ${abs}`); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  return abs;
}
async function readText(p) {
  if (!/\.(sql|txt)$/i.test(p)) throw new Error('Yalnız .sql ve .txt dosyaları okunur / only .sql and .txt files.');
  const real = await checkPath(p); const st = await fs.stat(real);
  if (st.size > MAX_BYTES) throw new Error('Dosya çok büyük (en çok 2 MB) / file too large.');
  const buf = await fs.readFile(real);
  let s; try { s = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { s = new TextDecoder('windows-1254').decode(buf); }
  return s.replace(/^﻿/, '');
}
const text = s => ({ content: [{ type: 'text', text: s }] });
const SRC = {
  sql: z.string().max(MAX_BYTES).optional().describe('SQL metni (ya da dosya)'),
  dosya: z.string().optional().describe('İzinli klasördeki .sql/.txt dosyasının yolu (ya da sql)'),
  diyalekt: z.enum(['auto', ...DIALECTS]).optional().describe('tsql, postgres, mysql, oracle, bigquery, sqlite; boşsa tahmin edilir'),
  sema: z.string().max(MAX_BYTES).optional().describe('İsteğe bağlı şema: CREATE TABLE betikleri ya da TABLE_NAME,COLUMN_NAME satırları'),
  sema_dosyasi: z.string().optional().describe('İsteğe bağlı şema dosyası (.sql/.txt)'),
  dil: z.enum(['tr', 'en']).optional().describe('Yanıt dili / answer language (tr varsayılan)')
};
async function analyzeArgs(a) {
  if (!a.sql && !a.dosya) throw new Error('sql ya da dosya verilmeli / give sql or dosya.');
  const sql = a.sql || await readText(a.dosya);
  const schema = a.sema || (a.sema_dosyasi ? await readText(a.sema_dosyasi) : '');
  const res = run(sql, { dialect: a.diyalekt || 'auto', schema });
  return { res, sql, name: a.dosya ? path.basename(a.dosya) : null };
}
function pickStmt(res, ifade) {
  if (ifade != null) { const i = ifade - 1; if (!res.statements[i]) throw new Error(`İfade yok / no statement ${ifade}. Toplam / total: ${res.statements.length}`); return i; }
  const m = mainStatement(res); if (m < 0) throw new Error(t('tr', 'err.nothing')); return m;
}
const nodeName = (n, lang) => n.kind === 'result' ? t(lang, 'n.result') : n.name || t(lang, 'n.sub') + (n.subRole ? ` (${n.where} · ${n.subRole})` : '');
const colText = (lang, c) => c.name === '*' ? `* (${t(lang, 'lin.rows')})` : c.name;
const srcText = (lang, s) => `${s.table}${s.rows ? ` (${t(lang, 'lin.rows')})` : '.' + s.column}${s.ambiguous ? ` [${t(lang, 'lin.ambiguous')}]` : s.inferred ? ` [${t(lang, 'lin.inferred')}]` : ''}`;
function findCol(res, i, name) {
  const outs = outputsOf(res, i);
  const o = outs.find(x => x.name.toLowerCase() === String(name).toLowerCase());
  if (!o) throw new Error(`Sütun yok / no column "${name}". Çıktılar / outputs: ${outs.map(x => x.name).join(', ')}`);
  return o;
}

const server = new McpServer({ name: 'sorgu-haritasi', version: '0.1.0' }, {
  instructions: 'Sorgu Haritası bir SQL sorgusunu (ya da .sql betiğini) çalıştırmadan okur: hangi tabloların hangi join\'lerle bağlandığını, her çıktı sütununun hangi kaynak sütunlardan geldiğini ve satır kaybettirebilecek ya da çoğaltabilecek kalıpları kural tabanlı olarak bulur. Akış: önce sorgu_haritasi ile özet ve harita; "bu sütun nereden geliyor / neyi etkiliyor" sorularına sutun_kokeni ile hesaplanmış cevap ver, tahmin etme; risk sorularına riskleri_listele. Kurallar veriyi görmez: bulguları "olabilir" diliyle aktar ve satır numarasını ver. Kullanıcı isterse belge_kaydet ile Markdown belge yaz.'
});

server.registerTool('sorgu_haritasi', {
  title: 'Sorgunun haritası',
  description: 'SQL sorgusunu okur: tek cümlelik özet, betikteki ifadeler, harita (kaynak tablolar, CTE ve alt sorgular, join türleri ve koşulları), çıktı sütunları ve kaynakları, risk sayıları. Sorgu çalıştırılmaz.',
  inputSchema: { ...SRC, ifade: z.number().int().min(1).optional().describe('Betikte kaçıncı ifade (1\'den); boşsa en büyük ifade') },
  annotations: { readOnlyHint: true, openWorldHint: false }
}, async a => {
  const lang = a.dil || 'tr'; const { res, name } = await analyzeArgs(a); const i = pickStmt(res, a.ifade);
  const out = [];
  out.push(`## ${name ? name + ' · ' : ''}${t(lang, 'st.label')} ${i + 1}/${res.statements.length} · ${t(lang, 'd.' + res.dialect)}`, '');
  out.push(summaryText(res, i, lang) + ' ' + riskText(res, i, lang));
  if (res.statements.length > 1) {
    out.push('', `### ${t(lang, 'st.label')}`);
    for (const s of res.stats) out.push(`- ${s.index + 1}. ${t(lang, 'st.kind.' + s.kind)}${s.target ? ' ' + s.target : ''} · ${t(lang, 'risk.line', { n: s.line })}${s.mappable ? ` · ${s.tables}T/${s.cols}C${s.high ? ' · ' + t(lang, 'sev.high') + ' ' + s.high : ''}` : ''}`);
  }
  const st = res.statements[i];
  out.push('', `### ${t(lang, 'tab.map')}`);
  for (const id of st.nodes) {
    const n = res.nodes.get(id); const ins = res.edges.filter(e => e.to === id);
    if (!ins.length && n.kind === 'table') continue;
    out.push(`- **${nodeName(n, lang)}** (${t(lang, 'k.' + n.kind)}, ${t(lang, 'risk.line', { n: n.line })})${ins.length ? ' ← ' + ins.map(e => { const f = res.nodes.get(e.from); const lab = e.labels.filter(x => x !== 'FROM').join(', '); return `${nodeName(f, lang)}${lab ? ` [${lab}${e.conds.length ? ': ' + e.conds.join(' / ') : ''}]` : ''}`; }).join('; ') : ''}`);
  }
  const outs = outputsOf(res, i);
  if (outs.length) { out.push('', `### ${t(lang, 'doc.h.outputs')}`); for (const o of outs) out.push(`- ${colText(lang, o)} (${t(lang, 'lin.kind.' + o.kind)}) ← ${o.sources.map(s => srcText(lang, s)).join(', ') || '—'}`); }
  const iss = issueList(res, lang);
  if (iss.length) { out.push('', `### ${t(lang, 'issues.title')}`); iss.slice(0, 15).forEach(x => out.push(`- ${t(lang, 'risk.line', { n: x.line })}: ${x.label}${x.text ? ' — ' + x.text : ''}`)); }
  return text(out.join('\n'));
});

server.registerTool('sutun_kokeni', {
  title: 'Sütun kökeni',
  description: 'yon=yukari: bir çıktı sütununun hangi tablo sütunlarından, hangi ara adımlar ve ifadelerle geldiğini adım adım verir. yon=asagi: bir kaynak sütunun (tablo.sütun) hangi çıktıları değer olarak etkilediğini ve hangi koşullarda (WHERE, JOIN, GROUP BY) kullanıldığını verir.',
  inputSchema: { ...SRC, sutun: z.string().describe('yukari: çıktı sütunu adı; asagi: kaynak sütun "tablo.sütun" (ör. dbo.siparis.tutar)'), yon: z.enum(['yukari', 'asagi']).optional().describe('varsayılan yukari'), ifade: z.number().int().min(1).optional() },
  annotations: { readOnlyHint: true, openWorldHint: false }
}, async a => {
  const lang = a.dil || 'tr'; const { res } = await analyzeArgs(a); const i = pickStmt(res, a.ifade);
  const out = [];
  if ((a.yon || 'yukari') === 'yukari') {
    const o = findCol(res, i, a.sutun); const tr = traceUp(res, o.key);
    out.push(`## ${colText(lang, o)} (${t(lang, 'lin.kind.' + o.kind)})`, o.expr ? '`' + o.expr + '`' : '', '', `**${t(lang, 'lin.leaves')}:** ${o.sources.map(s => srcText(lang, s)).join(', ') || t(lang, 'lin.none')}`, '', `### ${t(lang, 'lin.chain')}`);
    for (const s of tr.steps.slice(0, 120)) out.push(`${'  '.repeat(Math.min(s.depth, 10))}- ${nodeName(s.node, lang)}.${colText(lang, s.col)} (${t(lang, 'lin.kind.' + s.col.kind)})${s.col.expr && s.col.kind !== 'direct' ? ': `' + s.col.expr + '`' : ''}${s.via && s.via.ambiguous ? ' [' + t(lang, 'lin.ambiguous') + ']' : s.via && s.via.inferred ? ' [' + t(lang, 'lin.inferred') + ']' : ''}`);
  } else {
    const st = res.statements[i]; const want = String(a.sutun).toLowerCase();
    let key = null;
    for (const id of st.nodes) { const n = res.nodes.get(id); if (n.kind !== 'table') continue; for (const k of n.order) { const c = res.cols.get(k); const full = `${n.name}.${c.name}`.toLowerCase(); if (full === want || (want.split('.').length < 3 && full.endsWith('.' + want) && !key)) key = k; } }
    if (!key) throw new Error(`Kaynak sütun bulunamadı / source column not found: ${a.sutun}`);
    const r = traceDown(res, key);
    const finals = r.finals.map(k => res.cols.get(k)).filter(c => c.node === st.result);
    out.push(`## ${a.sutun}`, '', `### ${t(lang, 'lin.values')}`, finals.length ? finals.map(c => `- ${colText(lang, c)}`).join('\n') : t(lang, 'lin.noDown'));
    const seen = new Set(); const conds = r.conds.filter(u => u.stmt === i && !seen.has(u.role + u.node) && seen.add(u.role + u.node));
    if (conds.length) out.push('', `### ${t(lang, 'lin.conds')}`, ...conds.map(u => `- ${u.role} · ${nodeName(res.nodes.get(u.node), lang)}${u.line ? ' · ' + t(lang, 'risk.line', { n: u.line }) : ''}`));
  }
  return text(out.filter(x => x !== null).join('\n'));
});

server.registerTool('riskleri_listele', {
  title: 'Riskleri listele',
  description: 'Kural tabanlı riskler: koşulu eksik join (kartezyen), WHERE yüzünden INNER\'a dönen LEFT JOIN, NULL dönen NOT IN, = NULL, GROUP BY eksiği, kullanılmayan join/CTE, NOLOCK, YEAR() gibi indeks kullanamayan filtre, tarih BETWEEN gün sonu, sırasız TOP/LIMIT, SELECT *, WHERE\'siz UPDATE/DELETE vb. Her bulgu: önem, satır, neden, öneri.',
  inputSchema: { ...SRC, ifade: z.number().int().min(1).optional().describe('Boşsa tüm ifadeler'), en_az: z.enum(['high', 'mid', 'info']).optional().describe('En düşük önem; varsayılan info (hepsi)') },
  annotations: { readOnlyHint: true, openWorldHint: false }
}, async a => {
  const lang = a.dil || 'tr'; const { res } = await analyzeArgs(a);
  const lim = { high: 0, mid: 1, info: 2 }[a.en_az || 'info'];
  const list = res.findings.filter(f => (a.ifade == null || f.stmt === a.ifade - 1) && { high: 0, mid: 1, info: 2 }[f.sev] <= lim);
  if (!list.length) return text(t(lang, 'risk.none'));
  const out = [riskText(res, a.ifade == null ? null : a.ifade - 1, lang), ''];
  for (const f of list) { const ft = findingText(f, lang); out.push(`- **${t(lang, 'sev.' + f.sev)}** · ${res.statements.length > 1 ? t(lang, 'risk.stmt', { n: f.stmt + 1 }) + ' · ' : ''}${t(lang, 'risk.line', { n: f.line })} · ${ft.title}`, `  ${ft.why}`, `  ${t(lang, 'risk.fix')}: ${ft.fix}`); }
  return text(out.join('\n'));
});

server.registerTool('belge_kaydet', {
  title: 'Sorgu belgesini kaydet',
  description: 'Özet, kaynak tablolar, ara adımlar, çıktı sütunlarının kökeni ve risklerden oluşan Markdown belgeyi yeni bir .md dosyasına yazar. Var olan dosyanın üzerine yazmaz; yalnız izinli klasöre yazar.',
  inputSchema: { ...SRC, hedef: z.string().describe('Yazılacak yeni .md dosyasının yolu') },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
}, async a => {
  if (!/\.md$/i.test(a.hedef)) return text('Yalnız .md dosyasına yazılır / only .md files.');
  const lang = a.dil || 'tr'; const target = await checkTarget(a.hedef); const { res } = await analyzeArgs(a);
  await fs.writeFile(target, docMarkdown(res, lang), 'utf8');
  return text(`Kaydedildi / saved: ${target}\n\n${riskText(res, null, lang)}`);
});

await server.connect(new StdioServerTransport());
