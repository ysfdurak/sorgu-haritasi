// Sorgu Haritası: üç değerli mantıkla "bu koşul, dış join'in boş (NULL) satırını geçirir mi?" sorusu.
// Dış join'in eşleşmeyen satırında N kaynaklarının bütün sütunları NULL'dur. Koşul bu satırda hiçbir zaman DOĞRU
// olamıyorsa satır elenir; dış join fiilen iç join olur. Sabitle hesaplanabilen yazımlar (COALESCE(k.durum,'YOK')='X',
// NOT (k.durum='X')) tahmin edilmez, hesaplanır. Emin olunamayan her ifade "her şey olabilir" sayılır: bulgu üretmez.
import { AGG, classify } from './analyze.js';

// Değer: { nul: NULL olabilir, any: bilinmeyen dolu değer olabilir, lits: olabilecek sabitler }
const NUL = { nul: true, any: false, lits: [] };
const ANY = { nul: true, any: true, lits: [] };
const lit = v => ({ nul: false, any: false, lits: [v] });
const join = (...vs) => ({ nul: vs.some(v => v.nul), any: vs.some(v => v.any), lits: vs.flatMap(v => v.lits) });
const onlyNull = v => v.nul && !v.any && !v.lits.length;

// NULL bağımsız değişkenle NULL dönmeyen (ya da dönüp dönmediği diyalekte göre değişen) işlevler
const LOOSE = new Set('CONCAT CONCAT_WS DECODE GREATEST LEAST ISNUMERIC ISDATE ISJSON CHOOSE GROUPING GROUPING_ID JSON_OBJECT JSON_ARRAY JSON_BUILD_OBJECT JSONB_BUILD_OBJECT TO_JSON TO_JSONB TO_JSON_STRING ROW_TO_JSON JSON_QUOTE OBJECT_CONSTRUCT ARRAY_CONSTRUCT STRUCT ROW FORMAT QUOTENAME NVL2 IS_NULL_VALUE EQUAL_NULL LNNVL SYS_CONNECT_BY_PATH HASH CHECKSUM BINARY_CHECKSUM MD5 TYPEOF PG_TYPEOF NUM_NULLS NUM_NONNULLS'.split(' '));
const FIRST = new Set(['COALESCE', 'ISNULL', 'NVL', 'IFNULL', 'VALUE']);
const IFS = new Set(['IIF', 'IFF', 'IF']);

const all3 = () => new Set(['T', 'F', 'U']);
const not3 = s => new Set([...s].map(x => x === 'T' ? 'F' : x === 'F' ? 'T' : 'U'));
const and3 = (a, b) => { const o = new Set(); for (const x of a) for (const y of b) o.add(x === 'F' || y === 'F' ? 'F' : x === 'U' || y === 'U' ? 'U' : 'T'); return o; };
const or3 = (a, b) => not3(and3(not3(a), not3(b)));

const isNum = v => typeof v === 'number';
function cmpLits(op, a, b) {
  if (isNum(a) !== isNum(b)) return ['T', 'F']; // gizli dönüşüm: bilinmez
  const t = r => [r ? 'T' : 'F'];
  if (isNum(a)) {
    switch (op) { case '=': return t(a === b); case '<>': case '!=': return t(a !== b); case '<': return t(a < b); case '>': return t(a > b); case '<=': return t(a <= b); case '>=': return t(a >= b); default: return ['T', 'F']; }
  }
  if (op !== '=' && op !== '<>' && op !== '!=') return ['T', 'F']; // metin sırası harmanlamaya bağlıdır
  const same = a === b;
  if (!same && a.trim().toLocaleLowerCase('tr') === b.trim().toLocaleLowerCase('tr') || !same && a.trim().toLowerCase() === b.trim().toLowerCase()) return ['T', 'F']; // harf ve sondaki boşluk duyarlılığı bilinmez
  return t(op === '=' ? same : !same);
}
function cmp3(op, a, b) {
  const o = new Set();
  if (a.nul || b.nul) o.add('U');
  if ((a.any && (b.any || b.lits.length)) || (b.any && a.lits.length)) { o.add('T'); o.add('F'); }
  for (const x of a.lits) for (const y of b.lits) for (const r of cmpLits(op, x, y)) o.add(r);
  return o;
}
const COMP = new Set(['=', '<>', '!=', '<', '>', '<=', '>=']);

// col(x) → değer: sütunun NULL satırdaki değeri (N'deyse NUL, değilse ANY; alt sorgudan geliyorsa içine bakılır)
export function makeEval(col, dialect, groups = false) {
  const val = (e) => {
    if (!e) return ANY;
    switch (e.k) {
      case 'col': return col(e);
      case 'lit': if (e.lt === 'null') return NUL; if (e.lt === 'num' && e.v !== undefined && !isNaN(+e.v)) return lit(+e.v); if (e.lt === 'str') return dialect === 'oracle' && e.v === '' ? NUL : lit(String(e.v)); return { nul: false, any: true, lits: [] };
      case 'param': return ANY; // isteğe bağlı süzgeç: @d IS NULL OR k.durum = @d
      case 'cast': { const v = val(e.e); return onlyNull(v) ? NUL : { nul: true, any: true, lits: [] }; }
      case 'un': { if (e.op === 'NOT') return ANY; const v = val(e.e); if (onlyNull(v)) return NUL; return e.op === '-' && !v.any && !v.nul && v.lits.every(isNum) ? { ...v, lits: v.lits.map(x => -x) } : ANY; }
      case 'row': return (e.items || []).some(x => onlyNull(val(x))) ? NUL : ANY;
      case 'case': return caseVal(e);
      case 'bin': {
        if (COMP.has(e.op) || ['AND', 'OR', 'XOR', 'LIKE', 'ILIKE', 'RLIKE', 'REGEXP', 'SIMILAR', 'GLOB', 'MATCH', ':='].includes(e.op) || /DISTINCT FROM/.test(e.op)) return ANY;
        if (e.op === '||' && dialect === 'oracle') return ANY; // Oracle: 'a' || NULL = 'a'
        return onlyNull(val(e.l)) || onlyNull(val(e.r)) ? NUL : ANY;
      }
      case 'fn': return fnVal(e);
      default: return ANY;
    }
  };
  const caseVal = (e) => {
    const outs = [];
    const op = e.operand ? val(e.operand) : null;
    for (const w of e.whens || []) {
      const t = op ? cmp3('=', op, val(w.when)) : truth(w.when);
      if (t.has('T')) outs.push(val(w.then));
      if (t.size === 1 && t.has('T')) return join(...outs);
    }
    outs.push(e.else ? val(e.else) : NUL);
    return join(...outs);
  };
  // COUNT'un boş grubu 0, öteki toplamaların boş grubu NULL'dur (yalnız HAVING çözümünde: groups)
  const fnVal = (e) => {
    if (groups && !e.over && AGG.has(e.u)) {
      const x = e.args && e.args[0]; if (!x || x.k === 'star' || !onlyNull(val(x))) return ANY;
      return e.u === 'COUNT' || e.u === 'COUNT_BIG' ? lit(0) : /^(SUM|AVG|MIN|MAX)$/.test(e.u) ? NUL : ANY;
    }
    if (e.over || AGG.has(e.u)) return ANY;
    const a = e.args || [];
    if (FIRST.has(e.u) && a.length >= 2) {
      const outs = [];
      for (const x of a) { const v = val(x); outs.push({ ...v, nul: false }); if (!v.nul) return join(...outs); }
      return { ...join(...outs), nul: true };
    }
    // Tek argümanlı ISNULL (MySQL, Databricks) sorudur: "boş mu?"
    if ((e.u === 'ISNULL' || e.u === 'ISNOTNULL') && a.length === 1) { const v = val(a[0]), evet = e.u === 'ISNULL' ? 1 : 0; return { nul: false, any: false, lits: [...(v.nul ? [evet] : []), ...(v.any || v.lits.length ? [1 - evet] : [])] }; }
    if (IFS.has(e.u) && a.length >= 2) { const t = truth(a[0]); const o = []; if (t.has('T')) o.push(val(a[1])); if (t.has('F') || t.has('U')) o.push(a[2] ? val(a[2]) : NUL); return join(...o); }
    if (e.u === 'NVL2' && a.length === 3) { const v = val(a[0]); const o = []; if (v.any || v.lits.length) o.push(val(a[1])); if (v.nul) o.push(val(a[2])); return join(...o); }
    if (e.u === 'ZEROIFNULL' && a.length === 1) { const v = val(a[0]); return onlyNull(v) ? lit(0) : { nul: false, any: true, lits: [0] }; }
    if (e.u === 'NULLIF' && a.length === 2) return onlyNull(val(a[0])) ? NUL : ANY;
    if (LOOSE.has(e.u)) return ANY;
    return a.some(x => onlyNull(val(x))) ? NUL : ANY; // sıradan işlev: NULL girerse NULL çıkar
  };
  const truth = (e) => {
    if (!e) return all3();
    switch (e.k) {
      case 'bin': {
        if (e.op === 'AND') return and3(truth(e.l), truth(e.r));
        if (e.op === 'OR') return or3(truth(e.l), truth(e.r));
        if (COMP.has(e.op)) return cmp3(e.op, val(e.l), val(e.r));
        if (e.op === 'IS DISTINCT FROM' || e.op === 'IS NOT DISTINCT FROM' || e.op === '<=>') {
          const a = val(e.l), b = val(e.r); const d = new Set();
          if (a.nul && b.nul) d.add('F');
          if ((a.nul && (b.any || b.lits.length)) || (b.nul && (a.any || a.lits.length))) d.add('T');
          for (const x of cmp3('<>', { ...a, nul: false }, { ...b, nul: false })) d.add(x);
          return e.op === 'IS DISTINCT FROM' ? d : not3(d);
        }
        return onlyNull(val(e.l)) || onlyNull(val(e.r)) ? new Set(['U']) : all3(); // LIKE, JSON işleçleri…
      }
      case 'un': return e.op === 'NOT' || e.op === '!' ? not3(truth(e.e)) : all3();
      case 'is': {
        const v = val(e.e); const o = new Set();
        if (e.what === 'TRUE' || e.what === 'FALSE' || e.what === 'UNKNOWN') { // (k.n = 1) IS TRUE
          for (const x of truth(e.e)) o.add(x === (e.what === 'UNKNOWN' ? 'U' : e.what[0]) ? 'T' : 'F');
          return e.not ? not3(o) : o;
        }
        if (e.what === 'NULL') { if (v.nul) o.add('T'); if (v.any || v.lits.length) o.add('F'); }
        else if (onlyNull(v)) o.add('F'); else return all3();
        return e.not ? not3(o) : o;
      }
      case 'in': {
        const v = val(e.e);
        if (e.query) return onlyNull(v) ? new Set(['U']) : all3(); // NULL [NOT] IN (dolu liste): bilinmeyen
        let o = new Set(['F']); for (const x of e.list || []) o = or3(o, cmp3('=', v, val(x)));
        return e.not ? not3(o) : o;
      }
      case 'between': { const v = val(e.e); const o = and3(cmp3('>=', v, val(e.lo)), cmp3('<=', v, val(e.hi))); return e.not ? not3(o) : o; }
      case 'col': { const v = val(e); return onlyNull(v) ? new Set(['U']) : all3(); }
      case 'lit': if (e.lt === 'bool') return new Set([e.v === 'TRUE' ? 'T' : 'F']); if (e.lt === 'null') return new Set(['U']); return all3();
      case 'fn': case 'cast': case 'case': { const v = val(e); if (onlyNull(v)) return new Set(['U']); if (v.any || !v.lits.every(isNum)) return all3(); const o = new Set(v.lits.map(x => x ? 'T' : 'F')); if (v.nul) o.add('U'); return o; }
      case 'exists': { // EXISTS (… WHERE b.id = k.bolge_id): iç koşul doğru olamıyorsa satır gelmez
        const b = e.query && e.query.body; if (!b || b.type !== 'select' || !b.where || (b.items || []).some(it => classify(it.expr) === 'agg') || b.having) return new Set(['T', 'F']);
        return truth(b.where).has('T') ? new Set(['T', 'F']) : new Set(['F']);
      }
      default: return all3();
    }
  };
  return { val, truth };
}

// Koşul, N kaynaklarının NULL satırlarını eliyor mu? through: alt sorgu/CTE düğümü → sütununun iç ifadesini veren işlev
export function rejectsNulls(cond, N, opts = {}) {
  let touches = false;
  const inner = opts.through;
  const col = (x) => {
    const r = x.ref;
    if (!r || !r.src || r.srcs) return ANY;
    if (N.has(r.src)) { touches = true; return NUL; }
    if (inner) { const e = inner(x); if (e === NUL) { touches = true; return NUL; } if (e) return ev.val(e); }
    return ANY;
  };
  const ev = makeEval(col, opts.dialect, opts.groups);
  const t = ev.truth(cond);
  return touches && !t.has('T');
}
export { NUL };
