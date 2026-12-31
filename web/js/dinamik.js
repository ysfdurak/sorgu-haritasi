// T-SQL'de parça parça kurulan dinamik SQL: SET @sql = N'SELECT … ' + QUOTENAME(@t); IF @x = 1 SET @sql += N' AND …'; EXEC sp_executesql @sql.
// Hiçbir şey çalıştırılmaz: belirteçlerden değişkenin aldığı metin parçaları toplanır, EXEC anındaki metin yeniden kurulur.
// Bilinmeyen parça uydurulmaz. Ad yerindeyse ADYER işaretli bir ad konur (ekranda {@tablo}), değer yerindeyse değişkenin kendisi,
// tümce yerindeyse (… + @kosul) boş bırakılır ve "eksik" sayılır.
import { TR_FOLD, trFold } from './fold.js';
const low = s => String(s || '').toLowerCase().replace(TR_FOLD, trFold);
export const ADYER = 'ǂ'; // harf sayılan ama gerçek adlarda geçmeyen bir işaret; ayrıştırıcı onu adın parçası olarak okur
const STOP = new Set(['SET', 'SELECT', 'IF', 'EXEC', 'EXECUTE', 'BEGIN', 'END', 'ELSE', 'DECLARE', 'PRINT', 'WHILE', 'INSERT', 'UPDATE', 'DELETE', 'MERGE', 'RETURN', 'FROM', 'WHERE', 'CREATE', 'ALTER', 'DROP', 'TRUNCATE', 'RAISERROR', 'THROW', 'OPEN', 'CLOSE', 'FETCH', 'DEALLOCATE', 'GOTO', 'BREAK', 'CONTINUE', 'COMMIT', 'ROLLBACK', 'SAVE', 'WITH', 'GROUP', 'ORDER', 'OPTION', 'USE', 'GRANT', 'WAITFOR', 'UNION']);
const BASLAR = new Set(['SET', 'SELECT', 'EXEC', 'EXECUTE', 'DECLARE', 'PRINT', 'INSERT', 'UPDATE', 'DELETE', 'MERGE', 'RETURN', 'CREATE', 'ALTER', 'DROP', 'TRUNCATE', 'RAISERROR', 'THROW', 'OPEN', 'CLOSE', 'FETCH', 'GOTO', 'BREAK', 'CONTINUE', 'COMMIT', 'ROLLBACK', 'WITH', 'USE', 'WAITFOR', 'DEALLOCATE']);
const MAX = 400000;

export function dynamicModel(k) {
  const W = (i, ...w) => !!k[i] && k[i].t === 'word' && (!w.length || w.includes(k[i].u)), O = (i, v) => !!k[i] && k[i].t === 'op' && k[i].v === v, P = i => !!k[i] && k[i].t === 'param';
  const kapa = i => { let n = 0; for (; i < k.length; i++) { if (O(i, '(')) n++; else if (O(i, ')') && --n === 0) return i; } return k.length; };

  // ---------- İfade → parçalar: { lit } sabit metin · { ref } başka değişken · { hole, name } bilinmeyen · { sel } CASE dalı ----------
  const hole = (i, name) => ({ hole: P(i) ? k[i].v.replace(/^@+/, '') : '', tok: k[i], name: !!name });
  const args = (a, b) => { const L = []; let n = 0, s = a; for (let i = a; i < b; i++) { if (O(i, '(')) n++; else if (O(i, ')')) n--; else if (!n && O(i, ',')) { L.push([s, i]); s = i + 1; } } if (s < b) L.push([s, b]); return L; };
  function expr(a, b, d = 0) {
    const out = []; if (d > 12) return [hole(a)]; let n = 0, s = a, cs = 0;
    const push = (x, y) => { if (x < y) out.push(...term(x, y, d)); };
    for (let i = a; i < b; i++) { if (O(i, '(')) n++; else if (O(i, ')')) n--; else if (W(i, 'CASE')) cs++; else if (cs && W(i, 'END')) cs--; else if (!n && !cs && O(i, '+')) { push(s, i); s = i + 1; } }
    push(s, b); return out;
  }
  function term(a, b, d) {
    const t = k[a];
    if (b - a === 1) return t.t === 'str' ? [{ lit: t.v, tok: t }] : t.t === 'param' ? [{ ref: low(t.v), i: a, tok: t }] : t.t === 'num' ? [{ lit: t.v, tok: t }] : W(a, 'NULL') ? [] : [hole(a)];
    if (O(a, '(') && kapa(a) === b - 1) return expr(a + 1, b - 1, d + 1);
    if (W(a, 'CASE')) { // ilk dolu dal alınır, ötekiler "koşullu"
      let n = 0, best = null; for (let i = a + 1; i < b; i++) { if (O(i, '(') || W(i, 'CASE')) n++; else if (O(i, ')') || (n && W(i, 'END'))) n--; else if (!n && W(i, 'THEN', 'ELSE')) { let j = i + 1, m = 0; for (; j < b; j++) { if (O(j, '(') || W(j, 'CASE')) m++; else if (O(j, ')') || (m && W(j, 'END'))) m--; else if (!m && W(j, 'WHEN', 'ELSE', 'END')) break; } const p = expr(i + 1, j, d + 1); const g = p.some(x => (x.lit || '').trim()) ? 2 : p.some(x => x.ref || x.hole) ? 1 : 0; if (g > (best ? best.g : 0)) { best = p; best.g = g; } i = j - 1; } }
      return best ? [{ cond: true, tok: t }, ...best] : [hole(a)];
    }
    if (t.t === 'word' && O(a + 1, '(')) {
      const e = kapa(a + 1), A = args(a + 2, e); if (e !== b - 1 || !A.length) return [hole(a)];
      const first = () => expr(A[0][0], A[0][1], d + 1), inner = [a + 2, a + 3].find(P);
      switch (t.u) {
        case 'QUOTENAME': { const p = first(); return p.length === 1 && p[0].lit != null ? [{ lit: `[${p[0].lit}]`, tok: p[0].tok }] : p.length === 1 && p[0].ref ? [{ ...p[0], name: true }] : [{ ...hole(inner ?? a, true) }]; }
        case 'CHAR': case 'NCHAR': { const v = k[a + 2] && +k[a + 2].v; return [{ lit: v === 39 ? "'" : v === 13 ? '' : v === 10 ? '\n' : ' ', tok: t }]; }
        case 'CAST': { let j = a + 2, n = 0; for (; j < e; j++) { if (O(j, '(')) n++; else if (O(j, ')')) n--; else if (!n && W(j, 'AS')) break; } return expr(a + 2, j, d + 1); }
        case 'CONVERT': case 'TRY_CONVERT': return A[1] ? expr(A[1][0], A[1][1], d + 1) : [hole(a)];
        case 'LTRIM': case 'RTRIM': case 'TRIM': case 'UPPER': case 'LOWER': case 'STR': return first();
        case 'ISNULL': case 'COALESCE': return first();
        case 'CONCAT': return A.flatMap(x => expr(x[0], x[1], d + 1));
        case 'REPLICATE': case 'SPACE': return [{ lit: ' ', tok: t }];
        case 'REPLACE': { if (A.length !== 3) return [hole(a)]; const p = first(), f = expr(A[1][0], A[1][1], d + 1), r = expr(A[2][0], A[2][1], d + 1); return f.length === 1 && f[0].lit ? [{ rep: { in: p, from: f[0].lit, to: r }, tok: t }] : p; }
        default: return [hole(inner ?? a)];
      }
    }
    return [hole(a)];
  }

  // ---------- Atamalar ve hangi IF dalında durdukları ----------
  const yerel = new Set(), ev = [], yol = new Map(); // ev: { v, i, op, p, path }; yol: EXEC'in dalı
  let kapsam = 0, no = 0; const yigin = []; let bekle = null, sonIf = null;
  const path = () => [...yigin.filter(x => x.c).map(x => x.c), ...(bekle ? [bekle] : [])];
  const son = i => { let n = 0, cs = 0; for (; i < k.length; i++) { const t = k[i]; if (t.t === 'go') return i; if (O(i, '(')) n++; else if (O(i, ')')) { if (!n) return i; n--; } if (n) continue; if (W(i, 'CASE')) cs++; else if (cs && W(i, 'END')) { cs--; continue; } if (cs) continue; if (O(i, ';') || O(i, ',')) return i; if (t.t === 'word' && STOP.has(t.u) && !O(i - 1, '+') && !O(i - 1, '=') && !O(i - 1, '+=')) return i; } return i; };
  let der = 0;
  for (let i = 0; i < k.length; i++) {
    const t = k[i]; if (t.t === 'go') { kapsam = i; yigin.length = 0; bekle = sonIf = null; der = 0; continue; }
    if (t.t === 'op') { if (t.v === '(') der++; else if (t.v === ')') der = Math.max(0, der - 1); else if (t.v === ';' && !der) bekle = null; continue; }
    if (der || t.t !== 'word') continue;
    if (W(i, 'CREATE', 'ALTER') && [1, 2, 3].some(o => W(i + o, 'PROCEDURE', 'PROC', 'FUNCTION', 'TRIGGER'))) { kapsam = i; yigin.length = 0; bekle = null; continue; }
    if (W(i, 'IF') && !W(i - 1, 'DROP', 'TABLE', 'PROCEDURE', 'VIEW')) { const c = { id: ++no, kol: 'if' }; if (bekle && bekle.kol === 'else') c.ust = bekle; bekle = c.ust ? { id: c.id, kol: 'if', ust: c.ust } : c; continue; }
    if (W(i, 'WHILE')) { bekle = { id: ++no, kol: 'loop' }; continue; }
    if (W(i, 'ELSE')) { bekle = sonIf ? { ...sonIf, kol: 'else' } : null; continue; }
    if (W(i, 'BEGIN')) { if (W(i + 1, 'TRAN', 'TRANSACTION')) continue; yigin.push({ c: bekle }); bekle = null; continue; }
    if (W(i, 'CASE')) { yigin.push({ c: null, cs: true }); continue; }
    if (W(i, 'END')) { const x = yigin.pop(); if (x && x.c && x.c.kol === 'if') sonIf = { id: x.c.id, ust: x.c.ust }; continue; }
    if (!BASLAR.has(t.u)) continue;
    const yer = path().flatMap(function f(c) { return [...(c.ust ? f(c.ust) : []), { id: c.id, kol: c.kol }]; });
    if (bekle) { if (bekle.kol === 'if') sonIf = { id: bekle.id, ust: bekle.ust }; bekle = null; }
    if (W(i, 'EXEC', 'EXECUTE', 'INSERT')) yol.set(i, { path: yer, kapsam });
    if (W(i, 'FETCH')) { let j = i + 1; while (k[j] && j < i + 12 && !W(j, 'INTO') && !O(j, ';')) j++; if (W(j, 'INTO')) for (j++; P(j); j += 2) { ev.push({ v: low(k[j].v), i: j, op: '=', p: [hole(j)], path: yer, kapsam }); if (!O(j + 1, ',')) break; } }
    if (W(i, 'DECLARE', 'SET', 'SELECT') && P(i + 1)) {
      for (let j = i + 1; P(j);) {
        const v = low(k[j].v); let e = j + 1; if (W(i, 'DECLARE')) yerel.add(v + '|' + kapsam); if (W(i, 'DECLARE')) while (k[e] && !O(e, '=') && !O(e, ',') && !O(e, ';') && k[e].t !== 'go' && !(k[e].t === 'word' && STOP.has(k[e].u))) { if (O(e, '(')) e = kapa(e); e++; }
        if (O(e, '=') || O(e, '+=')) { const z = son(e + 1); ev.push({ v, i: j, op: k[e].v, p: expr(e + 1, z), path: yer, kapsam }); e = z; }
        if (O(e, ',') && P(e + 1)) j = e + 1; else break;
      }
    }
  }

  // ---------- EXEC anındaki metin ----------
  // secim: IF numarası → alınan kol. Verilmeyen IF'te 'if' kolu; o kolda değişkene atama yoksa 'else'.
  // kendi: { v, out } — değişkenin kendisi üstünde yapılan işlemde (SET @s = REPLACE(@s, …)) o ana kadarki değeri; geriye doğru yeniden hesaplanmaz
  function parcalar(p, i, y, secim, d, D, kendi) {
    const out = [];
    for (const x of p) {
      if (x.cond) { out.push({ lit: '', tok: x.tok, kos: true }); continue; }
      if (x.rep) { const m = metin(parcalar(x.rep.in, i, y, secim, d + 1, D, kendi), null), r = parcalar(x.rep.to, i, y, secim, d + 1, D, kendi); m.p.forEach(q => { if (q.lit == null || !q.lit.includes(x.rep.from)) { out.push(q); return; } let at = 0; q.lit.split(x.rep.from).forEach((s, n) => { if (n) out.push(...r); out.push({ lit: s, tok: q.tok, at: (q.at || 0) + at }); at += s.length + x.rep.from.length; }); }); continue; }
      if (!x.ref) { out.push(x); continue; }
      const alt = kendi && kendi.v === x.ref ? kendi.out : d < 12 ? degerAl(x.ref, x.i ?? i, y, secim, d + 1, D) : null;
      const oz = alt ? alt.filter(q => !(q.kos && q.lit === '')) : []; // koşul işaretleri dışındaki parçalar
      if (alt && alt.length && !oz.length) out.push(...alt);
      else if (oz.length === 1 && oz[0].lit == null) out.push({ ...oz[0], tok: x.tok, name: oz[0].name || !!x.name }, ...alt.filter(q => q !== oz[0])); // bilinmeyen, kullanıldığı yerde gösterilir
      else if (alt && alt.length) out.push(...(x.name && oz.length === 1 ? alt.map(a => a === oz[0] ? { ...a, lit: `[${a.lit}]` } : a) : x.name ? alt.map(a => ({ ...a, name: true })) : alt)); else if (!alt) out.push({ hole: (x.tok ? x.tok.v : x.ref).replace(/^@+/, ''), tok: x.tok, name: !!x.name });
    }
    return out;
  }
  function degerAl(v, i, y, secim, d, D) { // aynı değer bir kurulumda bir kez hesaplanır
    const key = v + '|' + i; if (D.bellek.has(key)) return D.bellek.get(key);
    D.bellek.set(key, null); const r = deger(v, i, y, secim, d, D); D.bellek.set(key, r); return r;
  }
  function deger(v, i, y, secim, d, D) {
    const L = ev.filter(e => e.v === v && e.i < i && e.kapsam === y.kapsam); if (!L.length) return null;
    const kol = id => { const mine = y.path.find(c => c.id === id); if (mine) return mine.kol; if (secim.has(id)) return secim.get(id); return L.some(e => e.path.some(c => c.id === id && c.kol === 'if')) ? 'if' : 'else'; };
    // kos: parça yalnız bir koşulda ekleniyor (IF … SET @s += …). Koşulsuz yeni atama önceki parçaları da işaretlerini de siler.
    let out = null, ifler = new Map(); // öteki dallara götüren seçimler
    for (const e of L) {
      let al = true, kos = false; const ekle = e.op === '+=' || e.p.some(x => x.ref === v || x.rep);
      for (const c of e.path) {
        if (y.path.some(x => x.id === c.id && x.kol === c.kol)) continue; // EXEC de aynı dalda
        if (c.kol === 'loop') { kos = true; continue; }
        if (kol(c.id) !== c.kol) { al = false; if (!y.path.some(x => x.id === c.id)) { const sec = e.path.filter(c => c.kol !== 'loop' && !y.path.some(x => x.id === c.id)); ifler.set(sec.map(c => c.id + c.kol).join(), sec); } break; }
        kos = true;
      }
      const bas = out || (yerel.has(v + '|' + y.kapsam) ? [] : [{ hole: k[e.i].v.replace(/^@+/, ''), tok: k[e.i] }]);
      if (!al) { if (ekle) out = [...bas, { lit: '', tok: k[e.i], kos: true }]; continue; }
      const p = parcalar(e.p, e.i, y, secim, d + 1, D, { v, out: bas });
      out = e.op === '+=' ? [...bas, ...p] : p; if (kos && ekle) for (const c of e.path) if (c.kol === 'if' && !y.path.some(x => x.id === c.id)) ifler.set(c.id + 'else', [{ id: c.id, kol: 'else' }]);
      if (kos && ekle) out = [...out, { lit: '', tok: k[e.i], kos: true }];
      if (!kos && !ekle) ifler = new Map();
      if (out.length > 4000) break;
    }
    for (const [a, sec] of ifler) { D.ifler.delete(a); D.ifler.set(a, sec); }
    return out && out.length ? out : null; // yalnız NULL atanmış değişkenin değeri bilinmiyor sayılır (çoğu zaman imleç ya da döngü doldurur)
  }
  // Parçalar → metin ve her parçanın dış metindeki yeri
  function metin(p, D) {
    let s = '', tek = false, kose = false; const harita = [];
    const say = x => { for (const c of x) { if (kose) { if (c === ']') kose = false; } else if (c === "'") tek = !tek; else if (c === '[' && !tek) kose = true; } };
    p.forEach((x, n) => {
      if (x.kos && D) D.kosul = true;
      let y = x.lit;
      if (y == null) {
        const ad = ADYER + (String(x.hole).replace(/[^\p{L}\p{N}_]/gu, '')), once = s.replace(/(--[^\n]*|\/\*[\s\S]*?\*\/)\s*$/, '').trimEnd(), bit = s.length && !/\s$/.test(s), sonra = (p.slice(n + 1, n + 9).find(q => q.lit !== '') || {}).lit || '';
        const kw = /([A-Za-z_]+)$/.exec(once), k1 = kw && kw[1].toUpperCase();
        if (tek) y = ad; // tırnak içi: iç içe EXEC(N'…') metninde ad yeri olabilir, işaret korunur
        else if (kose) { y = ad; D && (D.ad = true); }
        else if (x.name || (bit && /[\p{L}\p{N}_\].]$/u.test(s)) || /^[\p{L}_.\[]/u.test(sonra) || /^(FROM|JOIN|INTO|UPDATE|TABLE|APPLY|USE|DATABASE|VIEW|EXEC|EXECUTE|INSERT)$/.test(k1 || '')) { y = ad; D && (D.ad = true); }
        else if (/[=<>+\-*\/%,(]$/.test(once) || /^(SELECT|TOP|AND|OR|WHERE|ON|BY|IN|LIKE|BETWEEN|THEN|WHEN|ELSE|VALUES|HAVING|DISTINCT|SET|NOT|RETURN|OFFSET|NEXT)$/.test(k1 || '')) { y = '@' + (ad.slice(1) || 'x'); if (/^(WHERE|ON|BY|HAVING|SELECT|AND|OR)$/.test(k1 || '') || /[,(]$/.test(once)) D && (D.eksik = true); }
        else if (/^\s*(INTO|FROM)\b/i.test(sonra)) { y = '@' + (ad.slice(1) || 'x'); D && (D.eksik = true); }
        else { y = ' '; D && (D.eksik = true); }
      }
      if (y !== x.lit && D && !tek && (y.startsWith(ADYER) || D.eksik)) { D.adlar.add(x.hole); }
      if (D && x.lit != null && y.includes(ADYER)) { const m = tek ? '' : y.replace(/N?'(?:[^']|'')*'/g, ''); if (m.includes(ADYER)) { D.ad = true; for (const q of m.matchAll(new RegExp(ADYER + '([\\p{L}\\p{N}_]*)', 'gu'))) D.adlar.add(q[1]); } }
      if (D) { if (D.eksik) D.varEksik = true; D.eksik = false; }
      harita.push({ bas: s.length, tok: x.tok, at: x.at || 0, lit: x.lit != null }); s += y; say(y);
    });
    if (D) D.eksik = !!D.varEksik;
    return { s, p, harita };
  }
  const execMetni = (i, y) => { // EXEC (…) · EXEC sp_executesql @stmt = … · EXEC db.sys.sp_executesql … · EXEC @proc @sql (@proc = N'db.sys.sp_executesql')
    let j = i + 1; if (P(j) && O(j + 1, '=')) j += 2;
    if (P(j) && k[j + 1] && y) { // yordam adı değişkende: yalnız değeri sp_executesql ile bitiyorsa dinamik SQL'dir
      const L = ev.filter(e => e.v === low(k[j].v) && e.i < i && e.kapsam === y.kapsam), z = L.length && L[L.length - 1].p, u = z && z[z.length - 1];
      if (!u || !/sp_executesql\s*$/i.test(u.lit || '')) return null; j++;
      if (P(j) && O(j + 1, '=')) { if (!/^@stmt|^@statement/i.test(k[j].v)) return null; j += 2; } return [j, son(j)];
    }
    if (O(j, '(')) { const e = kapa(j); return [j + 1, e]; }
    while ((W(j) || (k[j] && k[j].t === 'qid')) && O(j + 1, '.')) { j += 2; while (O(j, '.')) j++; }
    if (!k[j] || !/^sp_executesql$/i.test(k[j].v)) return null; j++;
    if (P(j) && O(j + 1, '=')) { if (!/^@stmt|^@statement/i.test(k[j].v)) return null; j += 2; }
    return [j, son(j)];
  };
  /** EXEC belirtecinin sırası (ve INSERT … EXEC'te INSERT'in sırası) → [{ s, harita, ad, kosul, eksik }], en çok yedi dal; okunacak metin yoksa boş */
  const kurucu = (i, dis = i) => {
    const y = yol.get(dis) || yol.get(i), r = execMetni(i, y); if (!r || !y || r[0] >= r[1]) return [];
    const p = expr(r[0], r[1]), out = [], bak = secim => { const D = { ad: false, kosul: false, eksik: false, ifler: new Map(), adlar: new Set(), bellek: new Map() }, m = metin(parcalar(p, i, y, secim, 0, D), D); if (m.s.trim() && m.s.length < MAX && m.p.some(x => (x.lit || '').trim()) && !out.some(o => o.s === m.s)) out.push({ s: m.s, harita: m.harita, holes: [...D.adlar], ad: D.ad, eksik: D.eksik, kosul: D.kosul }); return D; };
    const D = bak(new Map()); for (const sec of [...D.ifler.values()].reverse().slice(0, 12)) if (out.length < 7) bak(new Map(sec.map(c => [c.id, c.kol])));
    return out;
  };
  kurucu.dinamik = (i, dis = i) => !!execMetni(i, yol.get(dis) || yol.get(i)); // bu EXEC metin çalıştırıyor mu
  return kurucu;
}
/** Kurulan metindeki yerin dış metindeki yeri. ham(tok): değerdeki sıra → dış metindeki sıra (kesme işareti çiftleri için). */
export function dynamicPos(harita, yer, ham) {
  let a = 0, b = harita.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (harita[m].bas <= yer) a = m; else b = m - 1; }
  const h = harita[a]; if (!h || !h.tok) return { s: 0, line: 1 };
  if (!h.lit) return { s: h.tok.s, line: h.tok.line };
  const n = Math.max(0, h.at + yer - h.bas), L = ham(h.tok), v = String(h.tok.v); let line = h.tok.line;
  for (let j = v.indexOf('\n'); j !== -1 && j < n; j = v.indexOf('\n', j + 1)) line++;
  return { s: L[Math.min(n, L.length - 1)], line };
}
