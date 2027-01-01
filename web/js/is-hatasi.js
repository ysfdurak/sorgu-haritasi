// Sorgu Haritası: iş hayatında sık yapılan, sorgunun hata vermeden yanlış sonuç döndürdüğü yazımlar (0.17.0).
// Kopyala-yapıştır, kolların sütun sırası ve yarım kalan numaralandırma.
// Kanıt sorgunun kendisinden gelir (aynı ad, aynı ifade); şema gerekmez.
import { walk } from './analyze.js';
import { duz } from './logic.js';

const NUMARA = /^(ROW_NUMBER|RANK|DENSE_RANK)$/;
// stok ve stok_adet, cnt ve tansiyon_cnt: bir adın parçaları ötekinin içinde, aynı ölçüye bilerek iki ad verilmiş
const ayniOlcu = (a, b) => { const [x, y] = [a, b].map(z => z.split(/[^a-z0-9ğüşıöç]+/).filter(Boolean)).sort((m, n) => m.length - n.length); return x.every(p => y.includes(p)); };
// Ters kayıt: borç alacağa, kimden kime geçer; yer değişimi bilerek yapılır
const ZIT = /(debit|borc|borç).*(credit|alacak)|(credit|alacak).*(debit|borc|borç)|\b(from|source|src|kaynak|old|eski)\w*.*\b(to|target|dest|dst|hedef|new|yeni)|\b(to|target|dest|dst|hedef|new|yeni)\w*.*\b(from|source|src|kaynak|old|eski)|(_from\b.*_to\b|_to\b.*_from\b)/i;
// rn, row_num, sira: tekilleştirme için verilen numara
const SIRA = /^(rn|rno?|rnk|row_?(num|number|no|id)|rownum\w*|seq(num|no)?|sira(_?no)?|ordinal|rank|rk)$|(^|_)(rn|rownum|row_num|sira)(_|$)/i;
const sonAd = e => e.parts[e.parts.length - 1];

/** h: { sql, src, snip, add, conjuncts, name, low, readOk, dialect, sablonlu, sistem } */
export function isHatalari(res, h) {
  const { sql, src, snip, add, conjuncts, low, readOk } = h, B = res.blocks.filter(b => b.sel && !h.atlanan(b));
  const yer = (b, e) => ({ stmt: b.stmt, line: (e && e.line) || b.line, s: (e && e.s) ?? b.s, node: b.consumer });
  const adi = it => (it.alias ? { ad: low(it.alias), as: true } : it.expr && it.expr.k === 'col' ? { ad: low(sonAd(it.expr)), as: false } : null);
  const gruplu = new Map(); for (const b of B) { if (!gruplu.has(b.consumer)) gruplu.set(b.consumer, []); gruplu.get(b.consumer).push(b); }
  const okur = new Map(); for (const b of res.blocks) for (const s of b.scope.sources) if (s.node) { if (!okur.has(s.node.id)) okur.set(s.node.id, []); okur.get(s.node.id).push([b, s]); }
  const tablolar = b => b.scope.sources.map(s => low(s.name)).sort().join();

  // Yeri karışan sütunlar: hedefte p. sırada a, kolda p. sırada b ve tersi. Ad iki listede de bir kez geçmeli
  const karisan = (A, K) => {
    if (A.length !== K.length || A.length < 2) return null;
    const say = (L, ad) => L.filter(x => x && x.ad === ad).length, P = [];
    for (let p = 0; p < A.length; p++) {
      const a = A[p], k = K[p]; if (!a || !k || a.ad === k.ad || say(A, a.ad) !== 1 || say(K, k.ad) !== 1 || say(A, k.ad) !== 1 || say(K, a.ad) !== 1) continue;
      P.push(p);
    }
    return P.length >= 2 ? P : null;
  };
  for (const L of gruplu.values()) { // UNION kolları sırayla eşlenir, adla değil
    if (L.length < 2 || !L[0].sel.items.length || L[0].sel.items.some(i => i.star)) continue;
    const A = L[0].sel.items.map(adi);
    for (const b of L.slice(1)) {
      if (b.sel.items.some(i => i.star) || !readOk(res.statements[b.stmt]) || h.sablonlu(b.sel)) continue;
      if (/\bBY\s+NAME\b(?:\s*ON\s*\([^)]*\))?[\s(]*$|\bCORRESPONDING\b(?:\s*BY\s*\([^)]*\))?[\s(]*$/i.test(sql.slice(Math.max(0, b.s - 60), b.s))) continue; // UNION BY NAME: kollar adla eşlenir
      const K = b.sel.items.map(adi), P = karisan(A, K); if (!P) continue;
      if (L.length === 2 && tablolar(b) === tablolar(L[0]) && P.every(p => !K[p].as)) continue; // SELECT kimden, kime … UNION SELECT kime, kimden: iki yön bilerek toplanır
      const e = b.sel.items[P[0]].expr;
      add('unionOrder', 'high', yer(b, e), { a: A[P[0]].ad, b: K[P[0]].ad, n: P[0] + 1, c: P.length });
    }
  }
  for (const st of res.statements) { // INSERT INTO t (a, b) SELECT b, a
    const ps = st.kind === 'insert' && res.parsed.statements[st.index]; if (!ps || !ps.columns || ps.columns.length < 2 || !readOk(st)) continue;
    const A = ps.columns.map(c => ({ ad: low(typeof c === 'string' ? c : c.name || (c.parts && sonAd(c)) || '') }));
    for (const b of B) { if (b.stmt !== st.index || !['top', 'insert'].includes(b.role) || b.sel.items.some(i => i.star) || h.sablonlu(b.sel)) continue; const K = b.sel.items.map(adi), P = karisan(A, K); if (P && !(P.length === 2 && (ZIT.test(P.map(p => A[p].ad).join(' ')) || b.scope.sources.some(s => low(s.name) === low(st.target))))) { const e = b.sel.items[P[0]].expr; add('insertSwap', 'high', yer(b, e), { a: A[P[0]].ad, b: K[P[0]].ad, n: P[0] + 1, table: st.target }); } }
  }

  // rn bir kez a.rn diye geçiyorsa b.rn'nin okunduğunu göstermez: ad başka kaynağın önekiyle yazılmışsa sayılmaz
  const gecer = (ad, s, o, metin) => { const g = new RegExp('(?:([\\w$#@]+|"[^"]+"|\\[[^\\]]+\\])\\s*\\.\\s*)?' + ad.source, 'gi'), ben = low(s.alias || String(s.name).split('.').pop()), oteki = new Set(o.scope.sources.filter(x => x !== s).map(x => low(x.alias || String(x.name).split('.').pop()))); return [...metin.matchAll(g)].some(m => !m[1] || low(m[1].replace(/["[\]]/g, '')) === ben || !oteki.has(low(m[1].replace(/["[\]]/g, '')))); };
  for (const b of B) {
    // Aynı ifade iki ayrı adla: SUM(CASE WHEN ay = 1 …) AS ocak, SUM(CASE WHEN ay = 1 …) AS subat
    const gor = new Map();
    for (const it of b.sel.items) {
      if (!it.expr || !it.alias || it.expr.k !== 'fn' || it.expr.over || h.sablonlu(it.expr)) continue;
      let kosul = false; walk(it.expr, x => { if (x.k === 'case') kosul = true; }); if (!kosul) continue;
      const t = duz(src(it.expr), true); if (t.length < 25) continue;
      const o = gor.get(t); if (o && low(o.alias) !== low(it.alias)) add('copyPaste', h.toplam.test(it.expr.u) && !ayniOlcu(low(o.alias), low(it.alias)) ? 'mid' : 'info', yer(b, it.expr), { a: o.alias, b: it.alias, expr: snip(it.expr, 90), line: o.expr.line }); else if (!o) gor.set(t, it);
    }
    // Numara verilmiş ama hiç kullanılmamış: … ROW_NUMBER() … AS rn yazılmış, rn = 1 unutulmuş
    const st = res.statements[b.stmt], ham = res.jinja && res.raw ? res.raw : sql, okuyan = (okur.get(b.consumer) || []).filter(([o]) => o !== b);
    for (const it of b.sel.items) {
      const e = it.expr; if (!e || e.k !== 'fn' || !e.over || !NUMARA.test(e.u) || !it.alias) continue;
      if (!['cte', 'sub', 'derived'].includes(b.role) || !okuyan.length || gruplu.get(b.consumer).length > 1 || !readOk(st)) continue;
      const yildiz = okuyan.some(([o]) => !o.sel || o.sel.items.some(i => i.star || (i.expr && i.expr.k === 'star')));
      // Okuyan sorguların metninde (bu adımın kendisi dışında) ad hiç geçmiyor
      const ad = new RegExp('(?<![\\w$#@])' + String(it.alias).replace(/[^\w]/g, '\\$&') + '(?![\\w$#@])', 'i'), gecen = okuyan.some(([o, s]) => gecer(ad, s, o, o.s <= b.s && o.end >= b.end ? ham.slice(o.s, b.s) + ' ' + ham.slice(b.end, o.end) : ham.slice(o.s, o.end))) || (e.over.named && !e.over.partition.length) || ad.test(ham.slice(b.s, e.s)) || (b.end > e.end && (ham.slice(e.end, b.end).match(new RegExp(ad.source, 'gi')) || []).length > 1); // Snowflake: takma ad aynı SELECT'te de okunabilir
      if (!yildiz && !gecen) { add('rowNumberUnused', e.over.partition.length && SIRA.test(it.alias) ? 'mid' : 'info', yer(b, e), { col: it.alias, expr: snip(e, 90) }); continue; }
      // Grup yazılmamış: rn = 1 bütün sonuçtan tek satır bırakır, oysa başka tabloya satır satır bağlanıyor
      if (e.u === 'ROW_NUMBER' && !e.over.partition.length && !e.over.named && e.over.order.length) for (const [o, s] of okuyan) {
        if (o.scope.sources.length < 2) continue;
        const K = [o.sel && o.sel.where, o.dml && o.dml.where, ...o.joins.map(j => j.on)].filter(Boolean).flatMap(conjuncts), benim = x => x && x.k === 'col' && x.ref && x.ref.src === s;
        const bir = K.some(c => c.k === 'bin' && c.op === '=' && [[c.l, c.r], [c.r, c.l]].some(([x, y]) => benim(x) && low(sonAd(x)) === low(it.alias) && y.k === 'lit' && String(y.v) === '1'));
        const bag = K.some(c => c.k === 'bin' && c.op === '=' && [[c.l, c.r], [c.r, c.l]].some(([x, y]) => benim(x) && y.k === 'col' && y.ref && y.ref.src && y.ref.src !== s));
        if (bir && bag) { add('rowNumberAll', 'mid', yer(b, e), { col: it.alias, expr: snip(e, 90) }); break; }
      }
    }
  }

  // d.no IN (SELECT d.no FROM emp e …): alt sorgu kendi tablosundan değil dıştakinden seçiyor; her satır kendisiyle karşılaştırılır
  for (const b of B) {
    if (!/\bIN\s*\(\s*$/i.test(sql.slice(Math.max(0, b.s - 40), b.s)) || b.sel.items.length !== 1 || (gruplu.get(b.consumer) || []).length > 1 || !b.scope.sources.length || !b.scope.sources.every(s => s.kind === 'table' || s.kind === 'cte') || b.scope.sources.some(s => /^(dual|sysibm)/i.test(s.name))) continue;
    const e = b.sel.items[0].expr; if (e && e.k === 'col' && e.parts.length > 1 && e.ref && e.ref.outer && e.ref.src && !h.sablonlu(e)) add('subOuterColumn', 'high', yer(b, e), { col: src(e), table: b.scope.sources.map(h.name).join(', ') });
  }
  // = (SELECT sütun FROM t …): aynı alt sorgu bu metinde IN ile de okunuyor ya da DISTINCT yazılmış; birden çok satır beklendiği belli
  const tekil = b => { const g = b.sel; if (!g || g.items.length !== 1 || !g.items[0].expr || g.items[0].expr.k !== 'col' || g.groupBy.length || g.top || b.limit || b.joins.length || b.scope.sources.length !== 1) return null; return low(b.scope.sources[0].name) + '.' + low(sonAd(g.items[0].expr)); };
  const once = b => sql.slice(Math.max(0, b.s - 40), b.s), IN = new Set();
  for (const b of B) if (/\bIN\s*\(\s*$/i.test(once(b))) { const t = tekil(b); if (t) IN.add(t); }
  for (const b of B) {
    if (!/(?:[^<>!:]=|<>|!=)\s*\(\s*$/.test(once(b)) || /\b(?:SET|DEFAULT)\b[^=]*=\s*\(\s*$/i.test(once(b)) || /\bROWNUM\b/i.test(sql.slice(b.s, b.end))) continue;
    const t = tekil(b), s = b.scope.sources[0]; if (!t || h.sistem(s) || h.tekSatir(s) || h.tekAnahtar(b)) continue;
    const birlikte = IN.has(t); if (!birlikte && !b.sel.distinct) continue; // yalnız süzgece bakıp söylemek, tek kaydın arandığı yüzlerce yerde boşuna uyarıyordu
    add('scalarManyRows', b.sel.distinct && s.kind === 'table' ? 'mid' : 'info', yer(b), { table: s.name, expr: snip(b.sel.items[0].expr, 60), cok: b.sel.distinct ? 'distinct' : 'in' });
  }
}
