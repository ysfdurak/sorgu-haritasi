// Zor sorgu sınavı: bir klasördeki SQL dosyalarından yalnız en karmaşık ifadeleri (100+ satır, 8+ join, 4+ iç blok) seçer;
// süreyi, okunamayan parçayı ve uyarı sayısını yazar, sonra her sorguya bilerek hata yerleştirip kaçının yakalandığını ölçer.
// Neden: gerçek depolarda sorguların çoğu kısadır; ortalama, zor sorgudaki başarıyı göstermez (1 Ocak 2027).
// Kullanım: node tools/zor-sinav.mjs <klasör> [--ayrinti]   (dosyalar depoya konmaz)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from '../web/js/core.js';
import { tokenize } from '../web/js/lexer.js';

export const gez = (k, L = []) => { for (const a of readdirSync(k)) { if (/^(node_modules|\.git)$/.test(a)) continue; const p = path.join(k, a); let st; try { st = statSync(p); } catch { continue; } if (st.isDirectory()) gez(p, L); else if (/\.sql$/i.test(a) && st.size > 3000 && st.size < 600000) L.push(p); } return L; };
export function zorlar(dosyalar) {
  const S = [], var_ = new Set();
  for (const f of dosyalar) {
    const s = typeof f === 'string' ? readFileSync(f, 'utf8') : f.sql; if (!/\bjoin\b|,/i.test(s)) continue; const r = run(s, {});
    for (const st of r.statements) {
      const q = s.slice(st.s, st.end), satir = q.split('\n').filter(x => x.trim()).length, B = r.blocks.filter(b => b.stmt === st.index && !b.ikinci), join = B.reduce((a, b) => a + b.joins.length + Math.max(0, (b.fromGroups || []).length - 1), 0), k = q.replace(/\s+/g, '').slice(0, 400);
      if (satir < 100 || join < 8 || B.length < 4 || var_.has(k) || (r.dialect === 'tsql' && (q.match(/(?<!')''[A-Za-z%]/g) || []).length > 1)) continue; // son koşul: metin içindeki dinamik SQL ham kesilemez
      var_.add(k); S.push({ ad: f.ad || f, sql: q, d: r.dialect, satir, join, blok: B.length });
    }
  }
  return S;
}
// Bir sorguya yerleştirilebilecek hatalar: [ad, beklenen kurallar, başlangıç, bitiş, yeni metin]
export function hatalar(q, d) {
  const k = tokenize(q, d).filter(t => t.t !== 'com'), A = [], U = (j, w) => k[j] && k[j].t === 'word' && k[j].u === w, O = (j, v) => k[j] && k[j].t === 'op' && k[j].v === v, id = t => t && (t.t === 'word' || t.t === 'qid');
  for (let j = 1; j < k.length - 4; j++) {
    if (U(j, 'IS') && U(j + 1, 'NULL')) A.push(['IS NULL yerine = NULL', ['eqNull'], k[j].s, k[j + 1].e, '= NULL']);
    if (U(j, 'ON') && id(k[j + 1]) && O(j + 2, '.') && id(k[j + 3]) && O(j + 4, '=') && id(k[j + 5]) && O(j + 6, '.') && id(k[j + 7]) && k[j + 1].v.toLowerCase() !== k[j + 5].v.toLowerCase() && !['AND', 'OR'].some(w => U(j + 8, w)) && !['::', '||', '+', '-', '.', '('].some(v => O(j + 8, v))) A.push(["join'in iki yanı aynı tablo", ['cartesianJoin', 'selfCompare'], k[j + 5].s, k[j + 5].e, q.slice(k[j + 1].s, k[j + 1].e)]);
    if (U(j, 'GROUP') && U(j + 1, 'BY') && id(k[j + 2])) {
      const L = []; let z = j + 2, bas = z, p = 0;
      for (; z <= k.length; z++) { const son = !k[z] || (!p && (O(z, ')') || O(z, ';') || (k[z].t === 'word' && /^(HAVING|ORDER|UNION|LIMIT|QUALIFY|WINDOW|EXCEPT|INTERSECT|OPTION)$/.test(k[z].u)))); if (son || (!p && O(z, ','))) { L.push([bas, z - 1]); bas = z + 1; if (son) break; } else if (O(z, '(')) p++; else if (O(z, ')')) p--; }
      const [a, b] = L.at(-1); if (L.length > 1 && ((b === a && id(k[a])) || (b === a + 2 && O(a + 1, '.')))) { const ad = k[b].v.toLowerCase(), bloktaVar = new RegExp(`\\b${ad.replace(/\W/g, '.')}\\b`, 'i').test(q.slice(q.slice(0, k[j].s).search(/\bselect\b(?![\s\S]*\bselect\b)/i), k[j].s).split(/\bfrom\b/i)[0]); if (bloktaVar) A.push(['GROUP BY sütunu silindi', ['groupByMissing'], k[a - 1].s, k[b].e, '']); }
    }
  }
  return A;
}
export function sina(S, enCok = 3) {
  const T = {}, kacan = []; let tohum = 7; const R = n => { tohum = (tohum * 1103515245 + 12345) % 2147483648; return tohum % n; };
  for (const x of S) {
    if (/\{\{|\{%/.test(x.sql)) continue; const once = new Set(run(x.sql, { dialect: x.d }).findings.map(f => f.rule + f.line)), G = {}; for (const h of hatalar(x.sql, x.d)) (G[h[0]] = G[h[0]] || []).push(h);
    for (const [ad, L] of Object.entries(G)) for (let i = 0; i < enCok && L.length; i++) {
      const [, kural, s, e, yeni] = L.splice(R(L.length), 1)[0], f = run(x.sql.slice(0, s) + yeni + x.sql.slice(e), { dialect: x.d }).findings.filter(z => kural.includes(z.rule) && z.sev !== 'info' && !once.has(z.rule + z.line));
      T[ad] = T[ad] || { yerlestirilen: 0, bulunan: 0 }; T[ad].yerlestirilen++; if (f.length) T[ad].bulunan++; else kacan.push(`${x.ad}: ${ad}: ${x.sql.slice(Math.max(0, s - 60), e + 40).replace(/\s+/g, ' ')}`);
    }
  }
  return { T, kacan };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const S = zorlar(gez(process.argv[2] || '.')), ms = [], sev = { high: 0, mid: 0, info: 0 }; let okunamayan = 0;
  for (const x of S) { const t = Date.now(), r = run(x.sql, { dialect: x.d }); ms.push(Date.now() - t); if (r.issues.length) okunamayan++; for (const f of r.findings) sev[f.sev]++; }
  ms.sort((a, b) => a - b); const orta = k => S.map(x => x[k]).sort((a, b) => a - b)[S.length >> 1];
  console.log(`${S.length} zor ifade · ortanca ${orta('satir')} satır, ${orta('join')} join, ${orta('blok')} blok · süre ortanca ${ms[ms.length >> 1]} ms, en uzun ${ms.at(-1)} ms · okunamayan parçası olan ${okunamayan} · uyarı ${JSON.stringify(sev)}`);
  const { T, kacan } = sina(S); console.table(T); if (process.argv.includes('--ayrinti')) kacan.forEach(k => console.log(k));
}
