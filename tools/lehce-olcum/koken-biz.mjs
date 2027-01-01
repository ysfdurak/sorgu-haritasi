// Sütun kökeni ve birleşim ölçümü (TPC-DS 99 + TPC-H 22 sorgu, sqlglot ile karşılaştırma). Sıra: boş klasörde sqlglot deposunu klonla,
// koken-hazirla.py → koken-biz.mjs → koken-ref.py → koken-kiyas.py. Sonuçlar docs/DESTEK_MATRISI.md'de.
import { run, outputsOf } from '../../web/js/core.js';
import fs from 'node:fs';
const S = JSON.parse(fs.readFileSync('sorgular.json', 'utf8')); const sema = { tpcds: fs.readFileSync('tpcds.sema.sql', 'utf8'), tpch: fs.readFileSync('tpch.sema.sql', 'utf8') };
const out = [];
for (const o of S) for (const mod of ['semali', 'semasiz']) {
  try { const t0 = Date.now(); const r = run(o.sql, mod === 'semali' ? { schema: sema[o.takim] } : {});
    const cik = outputsOf(r, 0).map(c => ({ ad: (c.name || '').toLowerCase(), k: [...new Set((c.sources || []).map(s => (s.table + '.' + s.column).toLowerCase()))].sort(), tahmin: (c.sources || []).some(s => s.inferred), belirsiz: (c.sources || []).some(s => s.ambiguous) }));
    const tablo = [...new Set([...r.nodes.values()].filter(n => n.kind === 'table').map(n => n.name.toLowerCase()))].sort();
    const kosullu = r.edges.filter(e => e.conds.length).length, kenar = r.edges.length, esit = r.edges.reduce((n, e) => n + e.conds.join(' AND ').split(/ AND /i).filter(x => x.includes('=')).length, 0);
    out.push({ takim: o.takim, no: o.no, mod, cik, tablo, kosullu, kenar, esit, sorun: (r.issues || []).length, bulgu: r.findings.map(f => f.rule), ms: Date.now() - t0 });
  } catch (e) { out.push({ takim: o.takim, no: o.no, mod, cok: String(e).slice(0, 100) }); }
}
fs.writeFileSync('biz.json', JSON.stringify(out));
const s = out.filter(x => !x.cok); console.log('okunan', s.length, 'çöken', out.length - s.length, 'bildirimli', s.filter(x => x.sorun).length, 'en yavaş ms', Math.max(...s.map(x => x.ms)));
