// T-SQL'e özgü altı kural (30 Aralık 2026): T-SQL Analyzer ile aynı dosyalarda karşılaştırınca eksik çıkanlar.
// Belirteçler üzerinde çalışır: DECLARE, yordam parametresi ve tetikleyici gövdesi sorgu ağacına girmez.
import { tokenize } from './lexer.js';

const AD = t => (t ? (t.t === 'word' ? t.u : t.t === 'qid' ? t.v.toUpperCase() : '') : '');
const METIN = new Set(['VARCHAR', 'NVARCHAR', 'VARBINARY']);           // CHAR/BINARY boysuz yazılınca 1'dir; bilerek yazılan bayraklarda yaygın
const KESIR = new Set(['DECIMAL', 'NUMERIC', 'DEC']);
const UZUN_ISLEV = /^(ERROR_MESSAGE|OBJECT_DEFINITION|STRING_AGG|NEWID)$/;
const METIN_ADI = /(name|desc|description|message|text|title|address|path|comment|note|email|url|adi|ad|unvan|aciklama|adres|mesaj|metin)$/i;
const TUTAR_ADI = /(amount|price|cost|rate|balance|ratio|tutar|fiyat|oran|bakiye|maliyet)$/i;
const TOPLU = new Set(['COUNT', 'COUNT_BIG', 'SUM', 'MIN', 'MAX', 'AVG', 'STRING_AGG', 'EXISTS']);

export function tsqlRules(res, add, h) {
  const { sql } = res, tk = tokenize(sql, 'tsql');
  const op = (t, v) => !!t && t.t === 'op' && t.v === v;
  const kapanis = i => { let d = 0; for (let j = i; j < tk.length; j++) { if (op(tk[j], '(')) d++; else if (op(tk[j], ')') && --d === 0) return j; } return -1; };
  let si = 0;
  const yer = t => { while (si + 1 < res.statements.length && res.statements[si + 1].s <= t.s) si++; const st = res.statements[si]; return st && st.s <= t.s && t.s < st.end ? si : Math.min(si, Math.max(0, res.statements.length - 1)); };
  // DECLARE ve yordam başlığı haritalanmaz, puana da girmez: bulgu ardından gelen ilk sorguya yazılır (yoksa öncekine)
  const okur = i => { const st = res.statements[i]; return !!st && res.nodes && [...res.nodes.values()].some(n => n.stmt === st.index); };
  const bagla = new Map();
  const ifade = t => { const i = yer(t); if (!bagla.has(i)) { let j = i; while (j < res.statements.length && !okur(j)) j++; if (j >= res.statements.length) { j = i; while (j >= 0 && !okur(j)) j--; } bagla.set(i, j < 0 ? i : j); } return bagla.get(i); };
  const at = t => ({ stmt: ifade(t), line: t.line, s: t.s, node: null });
  let tetik = false, imlec = false;
  const islenen = new Set(), degisken = new Map(); // değişken → 'metin' (30'dan uzun olabilir) | 'kisa' | 'sayi' | 'kesir'
  const tur = (i, dnm) => { // i: tür adı; boyu/ölçeği yazılmamışsa bildirir
    const u = AD(tk[i]), n = tk[i + 1];
    if (op(n, '(') || op(n, '.')) return;
    if (METIN.has(u) && dnm.n) add('typeNoLength', dnm.sev, at(tk[i]), { type: tk[i].v.toLowerCase(), n: dnm.n, what: dnm.ne });
    else if (KESIR.has(u) && dnm.kesir) add('decimalNoScale', 'mid', at(tk[i]), { type: tk[i].v.toLowerCase(), what: dnm.ne });
  };
  for (let i = 0; i < tk.length; i++) {
    const t = tk[i], u = AD(t);
    if (t.t === 'go') { tetik = imlec = false; degisken.clear(); continue; }
    if (t.t === 'param' && /^@@identity$/i.test(t.v)) { add('atIdentity', 'mid', at(t), h.fx({}, sql.slice(t.s, t.e), 'SCOPE_IDENTITY()', t)); continue; }
    if (u === 'TRIGGER' && ['CREATE', 'ALTER'].includes(AD(tk[i - 1]))) { tetik = true; continue; }
    // CAST(x AS varchar) · TRY_CAST · CONVERT(varchar, x)
    if (['CAST', 'TRY_CAST', 'CONVERT', 'TRY_CONVERT'].includes(u) && t.t === 'word' && op(tk[i + 1], '(')) {
      const k = kapanis(i + 1); if (k < 0) continue;
      const cast = u.endsWith('CAST');
      let ty = -1;
      if (!cast) ty = i + 2; else for (let j = k - 1, d = 0; j > i + 1; j--) { if (op(tk[j], ')')) d++; else if (op(tk[j], '(')) d--; else if (!d && AD(tk[j]) === 'AS') { ty = j + 1; break; } }
      if (ty < 0) continue;
      islenen.add(ty); // (@x AS nvarchar) içindeki @x parametre tanımı değildir
      if (op(tk[ty + 1], '(')) continue;
      const ic = cast ? tk.slice(i + 2, ty - 1) : tk.slice(ty + 2, k), son = ic[ic.length - 1];
      const tek = ic.length === 1 || (ic.length <= 5 && ic.every((x, j) => (j % 2 ? op(x, '.') : x.t === 'word' || x.t === 'qid')));
      if (!tek || !son) { if (ic.some(x => x.t === 'word' && UZUN_ISLEV.test(x.u)) && !ic.some(x => op(x, '(') && /^(LEN|LEFT|RIGHT|DATALENGTH|CHARINDEX)$/.test(AD(tk[tk.indexOf(x) - 1])))) tur(ty, { sev: 'mid', n: 30, ne: 'cast' }); continue; }
      // Türü bilinen değer: metinse kesilir, sayı ya da tarihse 30 karakter yeter. Bilinmiyorsa yalnız adı metin ya da tutar diyorsa söylenir.
      const deg = son.t === 'param' ? degisken.get(son.v.toLowerCase()) : son.t === 'str' ? (son.v.length > 30 ? 'metin' : 'kisa') : son.t === 'num' ? (son.v.includes('.') ? 'kesir' : 'sayi') : h.colKind(son.s);
      const ad = son.t === 'word' || son.t === 'qid' || son.t === 'param' ? son.v : '';
      if (deg === 'metin') tur(ty, { sev: 'mid', n: 30, ne: 'cast' });
      else if (deg === 'kesir') tur(ty, { sev: 'mid', ne: 'cast', kesir: true });
      else if (!deg && METIN.has(AD(tk[ty])) && METIN_ADI.test(ad)) tur(ty, { sev: 'info', n: 30, ne: 'cast' });
      else if (!deg && TUTAR_ADI.test(ad)) tur(ty, { sev: 'mid', ne: 'cast', kesir: true });
      continue;
    }
    // DECLARE @a varchar · @a varchar = '…' (parametre): boy 1
    if (t.t === 'param' && t.v[0] === '@' && t.v[1] !== '@') {
      const j = AD(tk[i + 1]) === 'AS' ? i + 2 : i + 1;
      if (islenen.has(j)) continue;
      const boy = op(tk[j + 1], '(') && tk[j + 2] ? tk[j + 2] : null, y = AD(tk[j]);
      if (/^(N?VARCHAR|N?CHAR|N?TEXT|SYSNAME|XML)$/.test(y)) degisken.set(t.v.toLowerCase(), boy && boy.t === 'num' && +boy.v <= 30 || (!boy && /CHAR$/.test(y)) ? 'kisa' : 'metin');
      else if (/^(DECIMAL|NUMERIC|DEC)$/.test(y)) degisken.set(t.v.toLowerCase(), boy && op(tk[j + 3], ',') ? 'kesir' : 'sayi');
      else if (/^(MONEY|SMALLMONEY|FLOAT|REAL)$/.test(y)) degisken.set(t.v.toLowerCase(), 'kesir');
      else if (/^(TINYINT|SMALLINT|INT|INTEGER|BIGINT|BIT|DATE|DATETIME|DATETIME2|SMALLDATETIME|TIME|DATETIMEOFFSET|UNIQUEIDENTIFIER)$/.test(y)) degisken.set(t.v.toLowerCase(), y === 'UNIQUEIDENTIFIER' ? 'metin' : 'sayi');
      if (METIN.has(y) || KESIR.has(AD(tk[j]))) tur(j, { sev: 'high', n: 1, ne: 'var', kesir: true });
    }
    // Tetikleyicide SELECT @x = sütun FROM inserted: çok satırlı güncellemede yalnız bir satır işlenir
    if (tetik && u === 'CURSOR') imlec = true;
    if (tetik && !imlec && u === 'SELECT') {
      let d = 0, atama = null, toplu = false, dal = -1, sinir = false;
      for (let j = i + 1; j < tk.length && j < i + 400; j++) {
        const x = tk[j], xu = AD(x);
        if (x.t === 'go' || op(x, ';')) break;
        if (op(x, '(')) d++; else if (op(x, ')')) { if (--d < 0) break; }
        else if (!d && x.t === 'word' && xu === 'FROM' && dal < 0) dal = j;
        else if (!d && x.t === 'word' && dal < 0 && TOPLU.has(xu) && op(tk[j + 1], '(')) toplu = true;
        else if (!d && dal < 0 && x.t === 'param' && op(tk[j + 1], '=') && !atama) atama = x;
        else if (!d && dal > 0 && x.t === 'word' && ['SELECT', 'UPDATE', 'INSERT', 'DELETE', 'IF', 'SET', 'EXEC', 'END', 'DECLARE'].includes(xu)) break;
        else if (!d && dal > 0 && x.t === 'word' && ['WHERE'].includes(xu)) sinir = true;
        else if (!d && dal > 0 && ['INSERTED', 'DELETED'].includes(xu) && ['FROM', 'JOIN'].includes(AD(tk[j - 1])) && atama && !toplu && !sinir) { add('triggerOneRow', 'mid', at(atama), { v: atama.v, table: xu.toLowerCase() }); break; }
      }
    }
  }
  // INSERT INTO t VALUES (…) / SELECT …: sütun adı yok. Geçici tablo ve tablo değişkeni aynı betikte kurulur, sırası bellidir
  for (const st of res.statements) {
    const ps = st.kind === 'insert' && res.parsed.statements[st.index];
    if (!ps || ps.columns && ps.columns.length || ps.execProc || !ps.query || !ps.query.body || st.dynamic || !st.target || /^[#@]|\.\.#/.test(String(st.target)) || !h.readOk(st)) continue;
    if (/\bDEFAULT\s+VALUES\b/i.test(sql.slice(st.s, st.end)) || (ps.query.body.items || []).some(it => it.star)) continue; // SELECT *: selectStarInsert söyler
    add('insertNoColumns', 'info', { stmt: st.index, line: st.line, s: st.s, node: st.result }, { table: st.target });
  }
}
