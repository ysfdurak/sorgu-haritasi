// Sorgu Haritası: SQL metnini satır numaralı ve renkli gösterir. Belirteçler lexer'dan gelir;
// aradaki boşluk ve yorumlar olduğu gibi korunur. Her parça kaçışlanır (sorgu kullanıcıdan gelir).
import { tokenize } from './lexer.js';

const KW = new Set('SELECT FROM WHERE GROUP BY HAVING ORDER LIMIT OFFSET FETCH UNION ALL INTERSECT EXCEPT MINUS JOIN INNER LEFT RIGHT FULL CROSS OUTER ON USING NATURAL APPLY WINDOW QUALIFY INTO AS AND OR NOT IN IS NULL LIKE ILIKE BETWEEN CASE WHEN THEN ELSE END WITH RECURSIVE VALUES SET UPDATE DELETE INSERT CREATE ALTER DROP VIEW TABLE OVER PARTITION ROWS RANGE DISTINCT TOP EXISTS LATERAL ASC DESC NULLS FIRST LAST DECLARE BEGIN IF WHILE RETURN PROCEDURE PROC FUNCTION MERGE MATCHED TRUNCATE GO CAST CONVERT PIVOT UNPIVOT REPLACE TEMP TEMPORARY PRIMARY KEY FOREIGN REFERENCES DEFAULT CONSTRAINT INDEX TRUE FALSE INTERVAL ESCAPE ANY SOME'.split(' '));
const esc = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function sqlLines(sql, dialect) {
  const toks = tokenize(sql, dialect);
  const segs = []; let pos = 0;
  const gap = (to) => {
    if (to <= pos) return;
    const g = sql.slice(pos, to);
    // boşluk içindeki yorumları ayır
    const re = /(--[^\n]*|\/\*[\s\S]*?(\*\/|$)|#[^\n]*)/g; let last = 0, m;
    const hashOk = dialect === 'mysql';
    while ((m = re.exec(g))) { if (m[0][0] === '#' && !hashOk) continue; if (m.index > last) segs.push([g.slice(last, m.index), '']); segs.push([m[0], 'c']); last = m.index + m[0].length; }
    if (last < g.length) segs.push([g.slice(last), '']);
  };
  for (const tk of toks) {
    gap(tk.s);
    const raw = sql.slice(tk.s, tk.e);
    const cls = tk.t === 'str' ? 's' : tk.t === 'num' ? 'n' : tk.t === 'param' ? 'p' : tk.t === 'go' ? 'k' : tk.t === 'word' && KW.has(tk.u) ? 'k' : tk.t === 'qid' ? 'q' : tk.t === 'word' && sql[tk.e] === '(' ? 'f' : '';
    segs.push([raw, cls]); pos = tk.e;
  }
  gap(sql.length);
  // satırlara böl
  const lines = [[]];
  for (const [txt, cls] of segs) {
    const parts = txt.split('\n');
    parts.forEach((p, i) => { if (i > 0) lines.push([]); if (p) lines[lines.length - 1].push(cls ? `<span class="${cls}">${esc(p)}</span>` : esc(p)); });
  }
  return lines.map(l => l.join(''));
}

export function sqlHtml(sql, dialect, hi) {
  const lines = sqlLines(sql, dialect);
  const from = hi ? hi.from : -1, to = hi ? hi.to : -1;
  let out = '';
  lines.forEach((l, i) => {
    const n = i + 1; const on = n >= from && n <= to;
    out += `<div class="ln${on ? ' hi' : ''}" data-line="${n}"><span class="no" aria-hidden="true">${n}</span><code>${l || ' '}</code></div>`;
  });
  return out;
}
