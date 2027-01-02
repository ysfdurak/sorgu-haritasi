// Yordam koşulundaki = NULL (2 Ocak 2027). IF @a = NULL, IF v <> NULL THEN, WHILE x != NULL: sorgu ağacına girmeyen koşul hiç doğru olmaz, dal hiç çalışmaz.
// Belirteçlerle çalışır. Yalnız IF / ELSIF / ELSEIF / WHILE ile koşulun bittiği yer arasına bakar: atama (SET @a = NULL), parametre varsayılanı
// (@a int = NULL) ve UPDATE … SET a = NULL koşul değildir.
import { tokenize } from './lexer.js';

const BAS = /^(IF|ELSIF|ELSEIF|WHILE)$/;
const SON = /^(THEN|LOOP|DO|BEGIN|SELECT|WITH|SET|PRINT|RETURN|EXEC|EXECUTE|RAISERROR|THROW|RAISE|DECLARE|INSERT|UPDATE|DELETE|MERGE|TRUNCATE|CREATE|ALTER|DROP|GOTO|BREAK|CONTINUE|WAITFOR|OPEN|CLOSE|FETCH|COMMIT|ROLLBACK|ELSE|END|GO|USE|CALL|REPEAT)$/;

export function kosulNull(res, add, { at, fx }) {
  const { sql, dialect } = res;
  if (dialect === 'sqlite' || res.jinja || /^\s*[{[]\s*"/.test(sql) /* JSON */ || !/\b(?:IF|ELSIF|ELSEIF|WHILE)\b/i.test(sql) || !/(?:=|<>)\s*(?:NULL\b|''(?!'))|\bNULL\s*(?:=|<>|!=)/i.test(sql)) return;
  const oku = (metin, kay) => {
    const tk = tokenize(metin, dialect), op = (t, v) => !!t && t.t === 'op' && t.v === v, W = t => (t && t.t === 'word' ? t.u : '');
    for (let i = 0; i < tk.length; i++) {
      const t = tk[i];
      if (t.t === 'str' && t.dollar && !t.open) { oku(t.v, kay + t.s + Math.round((t.e - t.s - t.v.length) / 2)); continue; }
      if (!BAS.test(W(t)) || /^(END|DROP|CREATE|TABLE|VIEW|SCHEMA|INDEX|COLUMN|PROCEDURE|FUNCTION|ADD)$/.test(W(tk[i - 1])) || op(tk[i - 1], '.')) continue;
      let d = 0, j = i + 1; const bulunan = []; let bosSorulu = false;
      for (; j < tk.length; j++) {
        const x = tk[j], u = W(x);
        if (op(x, ';') || x.t === 'go') break;
        if (op(x, '(')) { // alt sorgu kendi kurallarından geçer
          if (/^(SELECT|WITH)$/.test(W(tk[j + 1]))) { let k = 0; for (; j < tk.length; j++) { if (op(tk[j], '(')) k++; else if (op(tk[j], ')') && --k === 0) break; } continue; }
          d++; continue;
        }
        if (op(x, ')')) { if (--d < 0) break; continue; }
        if (!d && SON.test(u)) break;
        if (u === 'IS') bosSorulu = true;
        if (x.t === 'op' && /^(=|<>|!=)$/.test(x.v) && !/[=~!<>:]/.test(metin[x.s - 1] || '') && metin[x.e] !== '=') { // a == null, a ~= null: SQL değil, gömülü başka dil
          const sag = tk[j + 1], sol = tk[j - 1], bos = y => dialect === 'oracle' && y && y.t === 'str' && !y.dollar && y.v === '' && y.e - y.s === 2;
          if (W(sag) === 'NULL' || bos(sag)) bulunan.push({ x, tek: sol, ote: sag, empty: bos(sag), sonra: tk[j + 2] });
          else if (W(sol) === 'NULL' && sag) bulunan.push({ x, tek: sag, ote: sol, empty: false, ters: true });
        }
      }
      // MySQL'in IF(koşul, a, b) işlevi bir sorgunun içindeyse orada zaten söylenir; burada yalnız deyim olan IF sayılır
      if (dialect === 'mysql' && op(tk[i + 1], '(') && d < 1 && !/^(THEN|DO)$/.test(W(tk[j]))) continue;
      for (const b of bulunan) {
        if (b.empty && bosSorulu) continue; // v IS NULL OR v = '': gereksiz ama sonucu bozmaz
        const ilk = b.ters ? b.ote : b.tek, sonu = b.ters ? b.tek : b.ote; if (!ilk) continue;
        const not = b.x.v !== '=', s = kay + ilk.s, e = kay + sonu.e, p = { cond: sql.slice(s, e).replace(/\s+/g, ' '), not, dal: true, ...(b.empty ? { empty: true } : {}) };
        const yalin = /^(param|word|qid)$/.test(b.tek.t) && !op(b.ters ? tk[tk.indexOf(b.tek) + 1] : tk[tk.indexOf(b.tek) - 1], '.') && !op(tk[tk.indexOf(b.tek) + 1], '(');
        const satir = sql.slice(0, s).split('\n').length;
        add('eqNull', 'high', at({ s, e, line: satir }), yalin ? fx(p, sql.slice(s, e), `${sql.slice(kay + b.tek.s, kay + b.tek.e)} IS ${not ? 'NOT ' : ''}NULL`, { s, end: e }) : p);
      }
      i = j - 1;
    }
  };
  oku(sql, 0);
}
