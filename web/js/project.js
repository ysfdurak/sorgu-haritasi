// Sorgu Haritası: proje taraması. Bir klasördeki (ya da seçilen) bütün .sql dosyaları birlikte okunur.
// 1) Her dosyadaki CREATE TABLE / DECLARE @t TABLE tanımları toplanır ve şema olarak bütün dosyalara verilir:
//    böylece bir yordamdaki sütunun türü, tablosu başka bir dosyada tanımlı olsa da bilinir.
// 2) Her dosya ayrı çözümlenir; hangi kalıcı tabloyu okuduğu, hangisine yazdığı, hangi nesneyi tanımladığı
//    ve hangi yordamı çağırdığı çıkarılır.
// 3) Tablo → yazan dosyalar / okuyan dosyalar dizini ve dosyalar arası "besleme" ilişkisi kurulur:
//    "bu tabloyu değiştirirsem ne etkilenir?" sorusunun cevabı.
// Web arayüzü, Web Worker ve MCP sunucusu bu modülü kullanır. Hiçbir şey çalıştırılmaz, ağa çıkılmaz.
import { run } from './core.js';
import { parse } from './parser.js';
import { tokenize, detectDialect } from './lexer.js';

export const PROJECT_MAX_FILES = 2000;
export const PROJECT_MAX_CHARS = 30_000_000;

const low = s => String(s || '').toLowerCase();
// [Sales].[Orders] / "sales"."orders" / `p.d.t` → sales.orders
export const normName = s => low(String(s || '').replace(/[\[\]"`]/g, '')).replace(/\s*\.\s*/g, '.');
const isTemp = n => /^[#@]/.test(n) || /^tempdb\./.test(n);
const WRITE_OPS = new Set(['INSERT', 'UPDATE', 'DELETE', 'MERGE', 'SELECT INTO', 'CREATE TABLE AS', 'OUTPUT INTO']);

import { stmtScore, fileScore, COUNTED_ISSUES } from './score.js';
export { stmtScore, fileScore };

// Dosyanın tanımladığı nesneler ve çağırdığı yordamlar (belirteçlerden; yorumlar ve metinler zaten ayıklanmış olur)
function objectsAndCalls(sql, dialect) {
  const toks = tokenize(sql, dialect).filter(t => t.t !== 'go');
  const defines = [], calls = [];
  const nameAt = (i) => {
    const parts = []; let j = i;
    while (toks[j] && (toks[j].t === 'word' || toks[j].t === 'qid')) { parts.push(toks[j].v); if (toks[j + 1] && toks[j + 1].t === 'op' && toks[j + 1].v === '.') j += 2; else { j++; break; } }
    return { name: parts.join('.'), next: j };
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.t !== 'word') continue;
    if (t.u === 'CREATE' || (t.u === 'ALTER' && toks[i + 1] && /^(PROC|PROCEDURE|FUNCTION|VIEW|TRIGGER)$/i.test(toks[i + 1].v))) {
      let j = i + 1;
      while (toks[j] && toks[j].t === 'word' && /^(OR|ALTER|REPLACE|TEMP|TEMPORARY|MATERIALIZED|DEFINER|SECURE)$/i.test(toks[j].v)) j++;
      const kind = toks[j] && toks[j].t === 'word' ? toks[j].u : null;
      if (kind && /^(PROC|PROCEDURE|FUNCTION|VIEW|TRIGGER|PACKAGE)$/.test(kind)) {
        j++; if (toks[j] && toks[j].u === 'BODY') j++;
        const { name } = nameAt(j);
        if (name) defines.push({ kind: kind === 'PROC' ? 'PROCEDURE' : kind, name: normName(name), line: t.line });
      }
    }
    if ((t.u === 'EXEC' || t.u === 'EXECUTE' || t.u === 'CALL') && toks[i + 1]) {
      let j = i + 1;
      if (toks[j].t === 'param' && toks[j + 1] && toks[j + 1].t === 'op' && toks[j + 1].v === '=') j += 2; // EXEC @rc = yordam
      if (toks[j] && toks[j].t === 'word' && /^(IMMEDIATE|AS)$/i.test(toks[j].v)) continue;
      const { name } = nameAt(j);
      if (name && !/^sp_executesql$/i.test(name)) calls.push({ name: normName(name), line: t.line });
    }
  }
  return { defines, calls };
}

// Tek bir dosyanın sonucundan okunan / yazılan kalıcı tablolar
function readsWrites(res) {
  const reads = new Map(), writes = new Map();
  const put = (m, name, line, how) => { const k = normName(name); if (!k || isTemp(k)) return; if (!m.has(k)) m.set(k, { name: k, lines: new Set(), how: new Set() }); const e = m.get(k); if (line) e.lines.add(line); if (how) e.how.add(how); };
  for (const n of res.nodes.values()) {
    if (n.kind === 'table' && n.fromStmt == null) put(reads, n.name, n.line, null);
    if (n.kind === 'target' && WRITE_OPS.has(n.op)) put(writes, n.name, n.line, n.op);
    if (n.kind === 'view') put(writes, n.name, n.line, 'VIEW');
  }
  // UPDATE/DELETE/MERGE hedefi aynı zamanda okunur; tablo düğümü olarak da göründüğü için okuma listesinde kalır
  return { reads, writes };
}

// files: [{ name, sql }]. opts: { dialect, schema, onProgress(i, n) }
export function runProject(files, opts = {}) {
  const t0 = Date.now();
  if (files.length > PROJECT_MAX_FILES) { const e = new Error('tooManyFiles'); e.code = 'tooManyFiles'; throw e; }
  const total = files.reduce((a, f) => a + f.sql.length, 0);
  if (total > PROJECT_MAX_CHARS) { const e = new Error('tooLarge'); e.code = 'tooLarge'; throw e; }
  const dialectOf = f => opts.dialect && opts.dialect !== 'auto' ? opts.dialect : detectDialect(f.sql).dialect;
  // Proje genelinde tek diyalekt: dosyaların çoğunluğu (tek dosyada tahmin zayıf olabilir)
  const votes = {}; for (const f of files) { const d = dialectOf(f); votes[d] = (votes[d] || 0) + f.sql.length; }
  const projDialect = opts.dialect && opts.dialect !== 'auto' ? opts.dialect : Object.entries(votes).sort((a, b) => b[1] - a[1])[0]?.[0] || 'tsql';

  // 1) şema: bütün CREATE TABLE / tablo değişkeni tanımları (türleriyle)
  const schemaParts = [];
  let schemaTables = 0;
  for (const f of files) {
    if (!/\bCREATE\s+(OR\s+REPLACE\s+)?(GLOBAL\s+)?(TEMP\w*\s+)?TABLE\b/i.test(f.sql)) continue;
    let p; try { p = parse(f.sql, projDialect); } catch { continue; }
    for (const st of p.statements) if (st.kind === 'create_table' && st.defs && st.target && !st.target.tableVar && !isTemp(normName(st.target.name))) { schemaParts.push(f.sql.slice(st.s, st.end).replace(/;?\s*$/, ';')); schemaTables++; }
  }
  const schema = [opts.schema || '', schemaParts.join('\n')].filter(Boolean).join('\n');

  // 2) dosyalar
  const out = [];
  const ruleCounts = {}; const sev = { high: 0, mid: 0, info: 0 };
  let stmtTotal = 0, mappableTotal = 0, issueTotal = 0, ms = 0;
  files.forEach((f, idx) => {
    if (opts.onProgress) opts.onProgress(idx, files.length, f.name);
    let res;
    try { res = run(f.sql, { dialect: projDialect, schema }); }
    catch (e) { out.push({ name: f.name, error: String(e && e.code || e && e.message || e), lines: f.sql.split('\n').length }); return; }
    const { reads, writes } = readsWrites(res);
    const { defines, calls } = objectsAndCalls(f.sql, projDialect);
    const m = res.stats.filter(s => s.mappable);
    const fsev = { high: 0, mid: 0, info: 0 };
    for (const x of res.findings) { fsev[x.sev]++; sev[x.sev]++; ruleCounts[x.rule] = (ruleCounts[x.rule] || 0) + 1; }
    const issues = res.issues.filter(i => COUNTED_ISSUES.has(i.code));
    stmtTotal += res.statements.length; mappableTotal += m.length; issueTotal += issues.length; ms += res.ms;
    out.push({
      name: f.name, lines: f.sql.split('\n').length, statements: res.statements.length, mapped: m.length,
      ...fsev, issues: issues.length, issueCodes: [...new Set(issues.map(i => i.code))],
      score: fileScore(res),
      reads: [...reads.values()].map(e => ({ name: e.name, lines: [...e.lines].sort((a, b) => a - b) })),
      writes: [...writes.values()].map(e => ({ name: e.name, lines: [...e.lines].sort((a, b) => a - b), how: [...e.how] })),
      defines, calls,
      findings: res.findings.map(x => ({ rule: x.rule, sev: x.sev, line: x.line, stmt: x.stmt, params: x.params })),
      dynamic: res.stats.some(s => s.dynamic)
    });
  });

  // 3) nitelemesiz adları (Orders) tek eşleşen nitelemeli adla (sales.orders) birleştir
  const all = new Set(); for (const f of out) for (const k of ['reads', 'writes']) for (const e of f[k] || []) all.add(e.name);
  for (const f of out) for (const d of f.defines || []) all.add(d.name);
  const qualified = [...all].filter(n => n.includes('.'));
  const canon = new Map();
  for (const n of all) {
    if (n.includes('.')) { canon.set(n, n); continue; }
    const m = qualified.filter(q => q.endsWith('.' + n));
    canon.set(n, m.length === 1 ? m[0] : n);
  }
  // dbo.x ile x aynı kabul edilir (SQL Server varsayılan şeması)
  const C = n => { const c = canon.get(n) || n; return c; };
  for (const f of out) {
    for (const k of ['reads', 'writes']) if (f[k]) { const merged = new Map(); for (const e of f[k]) { const c = C(e.name); if (!merged.has(c)) merged.set(c, { ...e, name: c, lines: [] }); merged.get(c).lines.push(...e.lines); } f[k] = [...merged.values()].map(e => ({ ...e, lines: [...new Set(e.lines)].sort((a, b) => a - b) })); }
    if (f.defines) f.defines = f.defines.map(d => ({ ...d, name: C(d.name) }));
    if (f.calls) f.calls = f.calls.map(c => ({ ...c, name: C(c.name) }));
  }

  // 4) tablo dizini ve dosyalar arası besleme
  const tables = new Map();
  const T = n => { if (!tables.has(n)) tables.set(n, { name: n, writers: [], readers: [], definedIn: [] }); return tables.get(n); };
  out.forEach((f, i) => {
    for (const w of f.writes || []) T(w.name).writers.push({ file: i, lines: w.lines, how: w.how });
    for (const r of f.reads || []) T(r.name).readers.push({ file: i, lines: r.lines });
    for (const d of f.defines || []) if (d.kind === 'VIEW') T(d.name).definedIn.push({ file: i, line: d.line, kind: d.kind });
  });
  const objects = new Map();
  out.forEach((f, i) => { for (const d of f.defines || []) objects.set(d.name, { ...d, file: i }); });
  const feeds = []; // A dosyası B'yi besler: A'nın yazdığı tabloyu B okur; ya da B, A'da tanımlı yordamı çağırır
  const seen = new Set();
  for (const t of tables.values()) for (const w of t.writers) for (const r of t.readers) {
    if (w.file === r.file) continue; const k = `${w.file}>${r.file}>${t.name}`; if (seen.has(k)) continue; seen.add(k);
    feeds.push({ from: w.file, to: r.file, via: t.name, kind: 'table' });
  }
  out.forEach((f, i) => {
    for (const c of f.calls || []) {
      const o = objects.get(c.name);
      if (!o || o.file === i) continue;
      const k = `${i}>${o.file}>${c.name}`;
      if (!seen.has(k)) { seen.add(k); feeds.push({ from: i, to: o.file, via: c.name, kind: 'call' }); }
    }
  });

  const scored = out.filter(f => f.score != null);
  return {
    dialect: projDialect, ms: Date.now() - t0, analyzeMs: ms,
    files: out,
    tables: [...tables.values()].sort((a, b) => (b.writers.length + b.readers.length) - (a.writers.length + a.readers.length) || a.name.localeCompare(b.name)),
    objects: [...objects.values()],
    feeds,
    totals: { files: out.length, lines: out.reduce((a, f) => a + (f.lines || 0), 0), statements: stmtTotal, mapped: mappableTotal, issues: issueTotal, tables: tables.size, schemaTables, errors: out.filter(f => f.error).length, ...sev },
    ruleCounts,
    score: scored.length ? Math.round(scored.reduce((a, f) => a + f.score, 0) / scored.length) : null,
    schema
  };
}

// "Bu tabloyu değiştirirsem ne etkilenir?" Tablodan başlayıp yazan → okuyan zincirini izler (dolaylı etki dahil).
export function impactOf(proj, tableName) {
  const key = normName(tableName);
  const t = proj.tables.find(x => x.name === key) || proj.tables.find(x => x.name.endsWith('.' + key));
  if (!t) return null;
  const direct = [...new Set(t.readers.map(r => r.file))];
  const seenF = new Set(direct), seenT = new Set([t.name]);
  const chain = [];
  let frontier = direct.map(f => ({ file: f, depth: 1, via: t.name }));
  while (frontier.length) {
    const next = [];
    for (const { file, depth, via } of frontier) {
      chain.push({ file, depth, via });
      for (const w of proj.files[file].writes || []) {
        if (seenT.has(w.name)) continue; seenT.add(w.name);
        const tt = proj.tables.find(x => x.name === w.name);
        for (const r of tt ? tt.readers : []) if (!seenF.has(r.file)) { seenF.add(r.file); next.push({ file: r.file, depth: depth + 1, via: w.name }); }
      }
    }
    frontier = next;
    if (chain.length > 5000) break;
  }
  return { table: t.name, writers: t.writers, readers: t.readers, chain };
}

// Proje raporu (Markdown): ekip içi paylaşım ve denetim kaydı için
export function projectMarkdown(proj, lang = 'tr', label = (k, p) => k) {
  const tr = lang === 'tr';
  const L = [];
  const T = proj.totals;
  L.push(tr ? '# SQL proje taraması' : '# SQL project scan', '');
  L.push(tr ? `${T.files} dosya · ${T.lines.toLocaleString('tr-TR')} satır · ${T.statements} ifade (${T.mapped} haritalandı) · ${T.tables} kalıcı tablo · diyalekt: ${proj.dialect}`
    : `${T.files} files · ${T.lines.toLocaleString('en-GB')} lines · ${T.statements} statements (${T.mapped} mapped) · ${T.tables} persistent tables · dialect: ${proj.dialect}`, '');
  L.push(tr ? `**Kalite puanı:** ${proj.score ?? '—'}/100 · **Bulgular:** ${T.high} yüksek, ${T.mid} orta, ${T.info} bilgi · **Okunamayan parça:** ${T.issues}`
    : `**Quality score:** ${proj.score ?? '—'}/100 · **Findings:** ${T.high} high, ${T.mid} medium, ${T.info} info · **Unreadable parts:** ${T.issues}`, '');
  L.push(tr ? '## Dosyalar (puana göre, en düşük önce)' : '## Files (by score, lowest first)', '');
  L.push(tr ? '| Dosya | Puan | Yüksek | Orta | Bilgi | Okunamayan | Yazdığı tablolar |' : '| File | Score | High | Medium | Info | Unreadable | Writes |', '|---|---:|---:|---:|---:|---:|---|');
  for (const f of [...proj.files].sort((a, b) => (a.score ?? 101) - (b.score ?? 101))) {
    L.push(`| ${md(f.name)} | ${f.error ? '!' : f.score ?? '—'} | ${f.high || 0} | ${f.mid || 0} | ${f.info || 0} | ${f.issues || 0} | ${(f.writes || []).map(w => '`' + md(w.name) + '`').join(', ')} |`);
  }
  L.push('', tr ? '## Tablolar: kim yazıyor, kim okuyor' : '## Tables: who writes, who reads', '');
  L.push(tr ? '| Tablo | Yazan dosyalar | Okuyan dosyalar |' : '| Table | Written by | Read by |', '|---|---|---|');
  for (const t of proj.tables.slice(0, 500)) L.push(`| \`${md(t.name)}\` | ${uniqFiles(proj, t.writers)} | ${uniqFiles(proj, t.readers)} |`);
  if (proj.feeds.length) {
    L.push('', tr ? '## Dosyalar arası besleme' : '## Feeds between files', '');
    for (const f of proj.feeds.slice(0, 500)) L.push(`- ${md(proj.files[f.from].name)} → ${md(proj.files[f.to].name)} (${f.kind === 'call' ? (tr ? 'yordam çağrısı' : 'procedure call') : (tr ? 'tablo' : 'table')}: \`${md(f.via)}\`)`);
  }
  const rc = Object.entries(proj.ruleCounts).sort((a, b) => b[1] - a[1]);
  if (rc.length) {
    L.push('', tr ? '## En sık bulgular' : '## Most frequent findings', '');
    for (const [r, n] of rc) L.push(`- ${label(r)}: ${n}`);
  }
  L.push('', tr ? '_Sorgu Haritası ile hazırlandı. Kurallar veriyi görmez; bulgular "olabilir" diye okunmalı._' : '_Made with Query Map. Rules do not see data; read findings as "may"._');
  return L.join('\n');
}
const md = s => String(s).replace(/\|/g, '\\|');
const uniqFiles = (proj, list) => [...new Set(list.map(x => x.file))].map(i => md(proj.files[i].name)).join(', ') || '—';
