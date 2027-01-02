// Sorgu Haritası: SQL metnini belirteçlere (token) ayırır.
// Her belirteç: { t: tür, v: değer, u: büyük harfli değer (yalnız sözcükler), s: başlangıç, e: bitiş, line }
// Türler: word (ad ya da anahtar sözcük), qid (tırnaklı ad), str (metin), num, op, param, go
// Yorumlar atlanır. Diyalekt farkları: "..." MySQL ve BigQuery'de metindir, diğerlerinde ad.
// T-SQL'de [ad] tırnaklı addır; #gecici ve @degisken kabul edilir. PostgreSQL'de $$...$$ metindir.

export const DIALECTS = ['tsql', 'postgres', 'mysql', 'oracle', 'bigquery', 'sqlite', 'snowflake', 'databricks'];

const WORD_START = /[A-Za-z_À-￿]/;
const WORD_CHAR = /[A-Za-z0-9_$À-￿]/;

const PARAM_BEFORE = new Set(['LIMIT', 'OFFSET', 'THEN', 'ELSE', 'AND', 'OR', 'WHEN', 'SELECT', 'WHERE', 'ON', 'SET', 'VALUES', 'IN', 'IS', 'NOT', 'LIKE', 'ILIKE', 'BETWEEN', 'RETURN', 'AS', 'FROM', 'BY', 'HAVING', 'CASE', 'TOP', 'FETCH', 'INTERVAL', 'ANY', 'ALL', 'SOME', 'DEFAULT', 'USING', 'DO', 'EXECUTE', 'CALL']);
// SQL*Plus: satırda tek başına "/" ifadeyi bitirir ve çalıştırır. Aynı yazım satırlara bölünmüş bir bölme de olabilir (a ⏎ / ⏎ b),
// bu yüzden yalnız metin bittiğinde ya da ardından bir ifade / SQL*Plus komutu başladığında ifade sonu sayılır.
// 27 Aralık 2026: CREATE INDEX, DROP TABLE … önceki ifadenin devamı sanılıyordu (gereksiz bildirim, silinen tablo "okunan" görünüyordu).
const SLASH_NEXT = new Set('SELECT WITH INSERT UPDATE DELETE MERGE CREATE ALTER DROP DECLARE BEGIN EXEC EXECUTE TRUNCATE GRANT REVOKE COMMIT ROLLBACK CALL EXPLAIN ASSOCIATE DISASSOCIATE ADMINISTER'.split(' '));
// Sütun adı da olabilen komutlar: ardından işleç, virgül ya da yan tümce geliyorsa bölmenin sağ tarafıdır
export const SLASH_CMD = new Set('COMMENT ANALYZE LOCK PURGE FLASHBACK RENAME AUDIT NOAUDIT SAVEPOINT SET PROMPT SPOOL PAUSE WHENEVER DEFINE UNDEFINE UNDEF SHOW SHO HOST COLUMN COL EXIT QUIT REM REMARK ACCEPT VARIABLE VAR PRINT CONNECT CONN DISCONNECT TTITLE BTITLE BREAK COMPUTE CLEAR START DESC DESCRIBE TIMING PRO PROM TTI BTI DEF UNDEF SPO HOS CL CLE BRE ACC EXI STA COMP WHENEV PRI REPH REPF REPHEADER REPFOOTER'.split(' '));
const SLASH_EXPR = new Set('FROM AS AND OR IS IN NOT LIKE BETWEEN WHERE GROUP ORDER HAVING UNION MINUS INTERSECT THEN ELSE END WHEN ASC DESC NULLS FETCH OFFSET JOIN ON'.split(' '));
function slashEnds(a, b) {
  if (!a || a.t === 'param' && a.v[0] === '@' || a.t === 'op' && (a.v === ';' || a.slash || a.v === '@')) return true;
  if (a.t !== 'word') return false;
  if (SLASH_NEXT.has(a.u) || ((a.u === 'COMMENT' || a.u === 'BREAK') && b && b.u === 'ON')) return true;
  return SLASH_CMD.has(a.u) && (!b || b.slash || !(b.t === 'op' || b.t === 'word' && SLASH_EXPR.has(b.u)));
}
const PG_OPS = new Set(['->>', '#>>', '!~*', '<=', '>=', '<>', '!=', '||', '->', '=>', '!~', '~*', '&&', '<<', '>>', '@>', '<@', '#>', '@@', '<=>']);
const NAME_BEFORE = new Set('JOIN INTO UPDATE TABLE INDEX VIEW DISTINCT PRIOR EXISTS UNIQUE USER SCHEMA DESC DESCRIBE DEFINE SEQUENCE SYNONYM CONNECT EXEC PURGE LINK OWNER UNION MINUS INTERSECT OVER PARTITION'.split(' '));
// 1: harf, 2: rakam, _ ya da $ (sözcüğün içinde olabilir, WORD_CHAR ile aynı), 0: öteki. Yalnız ASCII; ötesi düzenli ifadeyle bakılır.
const HARF = new Uint8Array(128); for (let k = 0; k < 128; k++) { const c = String.fromCharCode(k); HARF[k] = /[A-Za-z]/.test(c) ? 1 : WORD_CHAR.test(c) ? 2 : 0; }
// Belirteç tamamlanmış bir değer mi (ardından araya boşluk girerek gelen "<" karşılaştırma işlecidir)?
const islenen = (p, s) => !!p && p.e < s && (p.t === 'num' || p.t === 'str' || p.t === 'qid' || p.t === 'param' || (p.t === 'op' && p.v === ')') || (p.t === 'word' && !PARAM_BEFORE.has(p.u) && !NAME_BEFORE.has(p.u)));
export function tokenize(sql, dialect = 'tsql') {
  const out = [];
  const n = sql.length;
  let i = 0, line = 1, exec = false, sablon = -1; // exec: MySQL /*!50001 … */ içindeyiz
  const dq = dialect === 'mysql' || dialect === 'bigquery' || dialect === 'databricks' ? 'str' : 'qid'; // Spark/Databricks: "…" metindir
  // Yan yana yazılan metinler tek metindir: PostgreSQL'de araya satır sonu girerse, MySQL'de her zaman ('uzun ' ⏎ 'metin')
  const bitisikMetin = dialect === 'postgres' || dialect === 'mysql';
  const push = (t, v, s, e, extra) => {
    if (bitisikMetin && t === 'str' && !extra) { const p = out[out.length - 1]; if (p && p.t === 'str' && !p.dollar && !p.open && p.e < s && (dialect === 'mysql' || sql.slice(p.e, s).includes('\n'))) { p.v += v; p.e = e; return; } } const k = { t, v, s, e, line: lineAt(s), u: undefined, i: 0 }; if (extra) Object.assign(k, extra); out.push(k); };
  const word = (v, s, e) => { out.push({ t: 'word', v, s, e, line: lineAt(s), u: v.toUpperCase(), i: 0 }); }; // i: ayrıştırıcının yazacağı sıra; baştan yer ayrılmazsa her belirteç yeniden boyutlanır
  // Satır numarası: başlangıç konumuna göre (her belirteçte baştan saymamak için artımlı)
  let lastPos = 0, lastLine = 1;
  function lineAt(pos) {
    if (pos < lastPos) { lastPos = 0; lastLine = 1; }
    for (let k = lastPos; k < pos; k++) if (sql.charCodeAt(k) === 10) lastLine++;
    lastPos = pos; return lastLine;
  }
  function readQuoted(q, close, start, esc) {
    // Kapanış karakteri ikilenerek kaçışlanır ('' "" ]] ``). MySQL ve BigQuery'de ters bölü de kaçış.
    let j = start + 1, val = '';
    const bs = esc || (dialect === 'snowflake' && q === "'") || dialect === 'mysql' || dialect === 'bigquery' || dialect === 'databricks';
    while (j < n) {
      let k = j, c = '';
      while (k < n && (c = sql[k]) !== close && !(bs && c === '\\' && q !== '`')) k++;
      if (k > j) { val += sql.slice(j, k); j = k; continue; }
      if (c !== close) { val += sql[j + 1] ?? ''; j += 2; continue; } // ters bölü
      if (sql[j + 1] === close) { val += close; j += 2; continue; }
      return { val, end: j + 1, closed: true };
    }
    return { val, end: n, closed: false };
  }
  // MySQL istemcisi: DELIMITER $$ satırından sonra ifadeyi "$$" bitirir. "$" adın içinde de geçebildiği için END$$ ya da satis$$ tek ad okunuyordu.
  const sinirlar = []; if (dialect === 'mysql' && sql.includes('$')) for (const m of sql.matchAll(/^[ \t]*DELIMITER[ \t]+(\S+)/gim)) sinirlar.push([m.index + m[0].length, m[1]]);
  let sinir = '', sonraki = 0;
  const sinirda = (v) => { const k = sinir ? v.indexOf(sinir) : v.search(/(?<=^END)\$\$?$/i); return k > 0 ? k : 0; }; // sözcüğün neresinde bitiyor; bildirim satırı yapıştırılmadıysa yalnız END$$ tanınır
  while (i < n) {
    const c = sql[i];
    while (sonraki < sinirlar.length && i >= sinirlar[sonraki][0]) { const v = sinirlar[sonraki++][1]; sinir = v[0] === '$' ? v : ''; }
    if (sinir && c === '$' && sql.startsWith(sinir, i)) { push('op', ';', i, i + sinir.length); i += sinir.length; continue; }
    // boşluk
    if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '\f' || c === ' ' || c === '\uFEFF' || c === '\u200B') { i++; continue; } // BOM ve sıfır genişlikli boşluk da
    // BigQuery / Databricks: r"…" ham metin, b"…" bayt; BigQuery'de """…""" ve '''…''' çok satırlı metin (içinde tek tırnak serbest)
    if ((dialect === 'bigquery' || dialect === 'databricks') && (c === '"' || c === "'" || ((c === 'r' || c === 'R' || c === 'b' || c === 'B') && !WORD_CHAR.test(sql[i - 1] || ' ')))) {
      const m = (dialect === 'bigquery' ? /^(?:[rb]|rb|br)?("""|'''|"|')/i : /^r(["'])/i).exec(sql.slice(i, i + 5));
      if (m && (m[0].length > 1 || m[1].length === 3)) {
        const q = m[1]; let j = i + m[0].length; while (j < n && !sql.startsWith(q, j)) j += sql[j] === '\\' ? 2 : 1;
        const e = Math.min(n, j + q.length); push('str', sql.slice(i + m[0].length, Math.min(j, n)), i, e, j < n ? undefined : { open: true }); i = e; continue;
      }
    }
    // psql değişkeni: :'ay' (metin) ve :"kolon" (ad)
    if (c === ':' && dialect === 'postgres' && (sql[i + 1] === "'" || sql[i + 1] === '"') && sql[i - 1] !== ':' && !WORD_CHAR.test(sql[i - 1] || ' ')) {
      const m = /^:(['"])(\w+)\1/.exec(sql.slice(i, i + 80)); if (m) { push('param', ':' + m[2], i, i + m[0].length); i += m[0].length; continue; }
    }
    // Hızlı yol: sıradan sözcük (özel öneki olmayan harfle başlar; N'…', q'[…]', GO, PROMPT gibi durumlar aşağıda okunur)
    const cc = sql.charCodeAt(i);
    if (cc === 0xFFFD && (!WORD_CHAR.test(sql[i + 1] || ' ') || sql[i + 1] === '@')) { i++; continue; } // kodlaması bozuk dosyada bölünmez boşluk: "\uFFFD@Key int"
    if (cc < 128 && HARF[cc] === 1 && sql[i + 1] !== "'" && !(dialect === 'tsql' && (cc === 71 || cc === 103)) && !(dialect === 'oracle' && (cc === 80 || cc === 112 || cc === 82 || cc === 114))) {
      let j = i + 1;
      for (let k; j < n && ((k = sql.charCodeAt(j)) < 128 ? HARF[k] !== 0 : WORD_CHAR.test(sql[j])); ) j++;
      if (dialect === 'databricks' && sql[j] === '{' && sql[j - 1] === '$' && j > i + 1) j--; // stg_${ortam}: $ değişkene aittir
      if (dialect === 'mysql') { const v = sql.slice(i, j), k = v.includes('$') ? sinirda(v) : 0; if (k) { word(v.slice(0, k), i, i + k); i += k; if (!sinir) { push('op', ';', i, j); i = j; } continue; } }
      const d = sql.charCodeAt(j); // #, @ ve & bazı lehçelerde adı sürdürür
      if (!((d === 35 || d === 64 || d === 38) && (dialect === 'oracle' || dialect === 'tsql'))) { word(sql.slice(i, j), i, j); i = j; continue; }
    }
    // Hızlı yol: tek başına okunan noktalama ( ) , ; ve ardından boşluk, harf ya da kesme işareti gelen nokta, eşittir
    if (cc === 44 || cc === 40 || cc === 41 || cc === 59) { out.push({ t: 'op', v: c, s: i, e: i + 1, line: lineAt(i), u: undefined, i: 0 }); i++; continue; }
    if ((cc === 46 && dialect !== 'oracle' && dialect !== 'sqlite') || cc === 61) {
      const d = sql.charCodeAt(i + 1);
      if ((d < 128 && HARF[d] === 1) || d === 32) { out.push({ t: 'op', v: c, s: i, e: i + 1, line: lineAt(i), u: undefined, i: 0 }); i++; continue; }
    }
    // yorumlar
    // Databricks defteri (.sql dışa aktarımı): hücreler ';' yerine bu satırla ayrılır, yani ifade sonudur
    if (c === '-' && sql[i + 1] === '-' && dialect === 'databricks' && /^--\s*COMMAND\s*-{4,}/.test(sql.slice(i, i + 40))) push('op', ';', i, i + 2);
    if (c === '-' && sql[i + 1] === '-') { while (i < n && sql[i] !== '\n') i++; continue; }
    // Snowflake: // da satır yorumudur (bölme işleci değildir). PUT file:///yol ve @asama//yol yorum açmaz.
    if (c === '/' && sql[i + 1] === '/' && dialect === 'snowflake' && sql[i - 1] !== ':') { while (i < n && sql[i] !== '\n') i++; continue; }
    if (c === '#' && (dialect === 'mysql' || dialect === 'bigquery')) { while (i < n && sql[i] !== '\n') i++; continue; }
    // MySQL sürüm yorumu: /*!50001 CREATE VIEW … */ sunucuda çalışır (mysqldump çıktısı); içi okunur
    if (c === '/' && dialect === 'mysql' && sql[i + 1] === '*' && sql[i + 2] === '!') { i += 3; while (/[0-9]/.test(sql[i] || '')) i++; exec = true; continue; }
    if (exec && c === '*' && sql[i + 1] === '/') { exec = false; i += 2; continue; }
    if (c === '/' && sql[i + 1] === '*') {
      let depth = 1, j = i + 2;
      // İç içe yorum: SQL Server, PostgreSQL ve Spark'ta geçerli. Hiç kapanmıyorsa ilk kapanışta biter (metnin kalanı sessizce yutulmaz).
      const nest = dialect === 'postgres' || dialect === 'tsql' || dialect === 'databricks';
      while (j < n && depth > 0) {
        if (sql[j] === '*' && sql[j + 1] === '/') { depth--; j += 2; }
        else if (nest && sql[j] === '/' && sql[j + 1] === '*') { depth++; j += 2; }
        else j++;
      }
      if (depth > 0 && nest) { const k = sql.indexOf('*/', i + 2); if (k >= 0) j = k + 2; }
      i = j; continue;
    }
    const s = i;
    // sqlite3 komutu (.mode csv, .testcase 1): ifade dışında, satır başında
    if (c === '.' && dialect === 'sqlite' && /[a-z]/i.test(sql[i + 1] || '') && (!out.length || out[out.length - 1].v === ';') && !sql.slice(sql.lastIndexOf('\n', i) + 1, i).trim()) { while (i < n && sql[i] !== '\n') i++; continue; }
    // SQL*Plus: satır başındaki # komutu (#pause) ifadenin ortasında da çalışır; ifadeye ait değildir
    if (c === '#' && dialect === 'oracle' && /^#[a-z]/i.test(sql.slice(i, i + 2)) && !sql.slice(sql.lastIndexOf('\n', i) + 1, i).trim()) { while (i < n && sql[i] !== '\n') i++; continue; }
    // SQL*Plus PROMPT / REM: satırın kalanı düz yazıdır (içindeki kesme işareti metin açmaz, sözcükleri tablo değildir)
    if (dialect === 'oracle' && /[PpRr]/.test(c) && (!out.length || lineAt(s) > out[out.length - 1].line)) {
      const m = /^(PROMPT|PROMP|PROM|PRO|REMARK|REM)([ \t]+(?![=.,:)]|NUMBER|VARCHAR|PLS_|INTEGER|BINARY_)[^\n]*|[ \t]*(?=\r?\n|$))/i.exec(sql.slice(i, i + 1000));
      const p = out[out.length - 1], bas = !p || (p.t === 'op' && (p.v === ';' || p.slash));
      if (m && !sql.slice(sql.lastIndexOf('\n', i - 1) + 1, i).trim() && (bas || (m[2].trim() && !(p.t === 'op' && p.v !== ')')))) { while (i < n && sql[i] !== '\n') i++; continue; }
    }
    // T-SQL GO: satırda tek başına
    if ((c === 'G' || c === 'g') && dialect === 'tsql' && /^go\b/i.test(sql.slice(i, i + 3))) {
      const before = sql.slice(sql.lastIndexOf('\n', i - 1) + 1, i);
      const lineEnd = sql.indexOf('\n', i); const after = sql.slice(i + 2, lineEnd < 0 ? n : lineEnd);
      if (!before.trim() && /^\s*(\d+)?\s*(--.*)?$/.test(after)) { const kez = /^\s*\d+/.exec(after); i += 2 + (kez ? kez[0].length : 0); push('go', 'GO', s, i); continue; } // GO 5: sayı ayrı ifade değildir
    }
    // metinler: N'..', E'..', B'..', X'..', q'[..]' (Oracle), r'..' (BigQuery)
    if (c === "'" ) { const r = readQuoted("'", "'", i); push('str', r.val, s, r.end, r.closed ? undefined : { open: true }); i = r.end; continue; }
    if (/[NnEeBbXxRr]/.test(c) && sql[i + 1] === "'" && !WORD_CHAR.test(sql[i - 1] || ' ')) {
      const r = readQuoted("'", "'", i + 1, dialect === 'postgres' && (c === 'E' || c === 'e')); push('str', r.val, s, r.end); i = r.end; continue;
    }
    // MySQL karakter kümesi öneki: _utf8'metin', _utf8mb4'metin', _latin1'…'
    if (c === '_' && dialect === 'mysql' && !WORD_CHAR.test(sql[i - 1] || ' ')) {
      const m = /^_[A-Za-z0-9]+'/.exec(sql.slice(i, i + 20));
      if (m) { const r = readQuoted("'", "'", i + m[0].length - 1); push('str', r.val, s, r.end); i = r.end; continue; }
    }
    if ((c === 'q' || c === 'Q') && sql[i + 1] === "'" && dialect === 'oracle') {
      const open = sql[i + 2]; const close = { '[': ']', '(': ')', '{': '}', '<': '>' }[open] || open;
      const end = sql.indexOf(close + "'", i + 3);
      const e = end < 0 ? n : end + 2; push('str', sql.slice(i + 3, end < 0 ? n : end), s, e); i = e; continue;
    }
    if (c === '"') {
      const r = readQuoted('"', '"', i);
      if (dq === 'qid') push('qid', r.val, s, r.end); else push('str', r.val, s, r.end);
      i = r.end; continue;
    }
    if (c === '`') { const r = readQuoted('`', '`', i); push('qid', r.val, s, r.end, { bq: true }); i = r.end; continue; }
    if (c === '[' && (dialect === 'tsql' || dialect === 'sqlite')) {
      const r = readQuoted('[', ']', i); push('qid', r.val, s, r.end); i = r.end; continue;
    }
    if (i === sablon) { sablon = -1; i++; continue; }
    // SSMS şablon değişkeni: <tablo_adi, sysname, Musteri> → doldurulduğunda varsayılan değerin (yoksa ilk adın) duracağı yer
    if (c === '<' && dialect === 'tsql') {
      let m = /^<([^<>\n,()=]+),([^<>\n,()=]*(?:\([^()\n]*\))?[^<>\n,()=]*),([^<>]*)>/.exec(sql.slice(i, i + 1500));
      // Bir değerin ardındaki "<" karşılaştırmadır: WHERE t < '2026' GROUP BY a, b HAVING x > 1 tek satırda şablona benzer. Orada yalnız açık
      // şablon biçimi (@p <tur_adi, , int>) kabul edilir: ad yalın, ikinci bölüm boş ya da tek tür adı.
      if (m && islenen(out[out.length - 1], s) && !(/^[A-Za-z_][\w ]*$/.test(m[1]) && !/\b(and|or|group|order|having|where|then|else|end|from|union|on|as)\b/i.test(m[1]) && /^\s*(\w+(\(\d+\))?)?\s*$/.test(m[2]) && /^\s*[^\s(]*\s*$/.test(m[3]))) m = null;
      if (m && /^\s*(SELECT|WITH)\s/i.test(m[3])) { sablon = i + m[0].length - 1; i = sablon - m[3].length; continue; } // <select_statement, , SELECT … FROM t>: içi okunur
      if (m) {
        let v = (/^\s*[\w.#@]+\s*$/.test(m[3]) ? m[3] : m[1]).trim().replace(/\W+/g, '_') || 'x', e = i + m[0].length;
        if (/^\d+$/.test(v)) { push('num', v, s, e); i = e; continue; }
        while (e < n && WORD_CHAR.test(sql[e])) v += sql[e++]; // <ad,sysname,x>_eki
        const p = out[out.length - 1];
        if (p && p.t === 'word' && p.e === s) { p.v += v; p.u = p.v.toUpperCase(); p.e = e; } else push('word', v, s, e, { u: v.toUpperCase() }); // on_ek_<ad,sysname,x>
        i = e; continue;
      }
    }
    // PostgreSQL uzantı betiği: @extschema@.tablo
    if (c === '@' && dialect === 'postgres') { const m = /^@[A-Za-z_]\w*@/.exec(sql.slice(i, i + 70)); if (m) { push('word', m[0], s, i + m[0].length, { u: m[0].toUpperCase() }); i += m[0].length; continue; } }
    // Spark ölçü görünümü: AS $$ yaml $$
    if (c === '$' && dialect === 'databricks' && sql[i + 1] === '$') { const e = sql.indexOf('$$', i + 2); if (e > 0) { push('str', sql.slice(i + 2, e), s, e + 2, { dollar: true }); i = e + 2; continue; } }
    // PostgreSQL dolar metni: $$...$$ ya da $etiket$...$etiket$
    if (c === '$' && (dialect === 'postgres' || dialect === 'snowflake')) {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i, i + 64));
      if (m) {
        const tag = m[0]; const end = sql.indexOf(tag, i + tag.length);
        const e = end < 0 ? n : end + tag.length; push('str', sql.slice(i + tag.length, end < 0 ? n : end), s, e, { dollar: true }); i = e; continue;
      }
      if (/\d/.test(sql[i + 1] || '')) { let j = i + 1; while (/\d/.test(sql[j] || '')) j++; push('param', sql.slice(i, j), s, j); i = j; continue; }
    }
    // sayılar
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(sql[i + 1] || ''))) {
      const m = /^(0x[0-9a-fA-F]+|(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)/.exec(sql.slice(i, sql[i + 1] === 'x' || sql[i + 1] === 'X' ? n : i + 64));
      let j = i + m[0].length;
      if (dialect === 'tsql' && /[eE]/.test(sql[j] || '') && !WORD_CHAR.test(sql[j + 1] || '')) j++; // 1e: üssü yazılmamış float sabiti
      // 1abc gibi bitişik sözcük (MySQL ad olabilir): sözcük olarak devam et
      if (WORD_CHAR.test(sql[j] || '') && !/[eE]/.test(sql[j]) && !(sinir && sql.startsWith(sinir, j))) { while (j < n && WORD_CHAR.test(sql[j])) j++; push('word', sql.slice(i, j), s, j, { u: sql.slice(i, j).toUpperCase() }); i = j; continue; }
      push('num', sql.slice(i, j), s, j); i = j; continue;
    }
    // parametreler ve değişkenler
    // T-SQL para sabiti: $123.45; tek başına $ sıfırdır
    if (c === '$' && dialect === 'sqlite' && /[A-Za-z_]/.test(sql[i + 1] || '')) { let j = i + 1; while (j < n && WORD_CHAR.test(sql[j])) j++; push('param', sql.slice(i, j), s, j); i = j; continue; }
    if (c === '$' && dialect === 'tsql') { const m = /^\$(\d+(?:\.\d+)?|\.\d+)?(?=\s*[),;+*\/-]|\s)/.exec(sql.slice(i, i + 40)); if (m) { push('num', m[1] || '0', s, i + m[0].length); i += m[0].length; continue; } }
    // T-SQL sözde adları: $PARTITION.islev(sutun), MERGE'te $action, $IDENTITY
    if (c === '$' && dialect === 'tsql') { const m = /^\$(PARTITION|ACTION|IDENTITY|ROWGUID|NODE_ID|EDGE_ID|FROM_ID|TO_ID)\b/i.exec(sql.slice(i, i + 12)); if (m) { push('word', m[0], s, i + m[0].length, { u: m[0].toUpperCase() }); i += m[0].length; continue; } }
    if (c === '@' && !(dialect === 'postgres' && sql[i + 1] === '@')) { // PostgreSQL'de @@ değişken öneki değil, metin araması işlecidir: vektor@@to_tsquery('x')
      let j = i + 1; if (sql[j] === '@') j++;
      if (dialect === 'mysql' && j === i + 1 && (sql[j] === '`' || sql[j] === "'" || sql[j] === '"') && !/[\w`'"]/.test(sql[i - 1] || ' ')) { const r = readQuoted(sql[j], sql[j], j); push('param', '@' + r.val, s, r.end); i = r.end; continue; } // MySQL: @`ad`, @'ad'
      while (j < n && (WORD_CHAR.test(sql[j]) || sql[j] === '#' || (dialect === 'mysql' && sql[j] === '.' && WORD_CHAR.test(sql[j + 1] || '')) || (dialect === 'snowflake' && (/[.\/~%-]/.test(sql[j]) && /[\w~%]/.test(sql[j + 1] || '') || (sql[j] === '/' && sql[j + 1] !== '*' && (sql[j + 1] !== '/' || /\w/.test(sql[j + 2] || ''))))))) j++; // Snowflake aşaması: @RAW.BELGELER/yol
      if (j === i + 2 && sql[i + 1] === '@') { push('op', '@@', s, j); i = j; continue; } // PostgreSQL metin araması: vektör @@ sorgu
      if (j > i + 1) { push('param', sql.slice(i, j), s, j); i = j; continue; }
    }
    // SQL*Plus yer değiştirme değişkeni: &sid, &&yil, &1 (sondaki nokta adın bitişidir). Oracle'da & işleci yoktur.
    if (c === '&' && dialect === 'oracle') { const m = /^&&?[A-Za-z0-9_$#]+\.?/.exec(sql.slice(i, i + 140));
      if (m) {
        // Satır başında, ardından bir yan tümce: satırı sürüme göre açıp kapatan anahtar (&_IF_ORA12 union all)
        if (/^[ \t]+(select|from|where|and|or|with|union|minus|order|group|having|join|left|right|full|inner|cross|when|then|case|else|end|,)(?![\w$#])/i.test(sql.slice(i + m[0].length, i + m[0].length + 80)) && !sql.slice(sql.lastIndexOf('\n', i) + 1, i).trim()) { i += m[0].length; continue; }
        const p = out[out.length - 1];
        if (p && p.t === 'op' && p.v === '.' && p.e === s) { push('word', m[0], s, i + m[0].length, { u: m[0].toUpperCase() }); i += m[0].length; continue; } // sys.&tablo
        // Tamamlanmış bir değerin ardındaki değişken (&_IF_ORA11 ,sutun · WHERE x = 1 &kosul): satırı açıp kapatan ya da koşul ekleyen metindir; geçilir
        if (p && (p.t === 'num' || p.t === 'str' || p.t === 'qid' || p.t === 'param' || (p.t === 'op' && p.v === ')') || (p.t === 'word' && !PARAM_BEFORE.has(p.u) && !NAME_BEFORE.has(p.u)))) {
          i += m[0].length;
          // İki değerin arasındaki değişken işleçtir: to_number('&1') &2 to_number('&3')
          const k = /^\s*(['(\d]|[A-Za-z_][\w$#]*\s*\()/.exec(sql.slice(i, i + 80)), ad = k && k[1].replace(/\W+$/, '').toUpperCase();
          if (k && p.t !== 'word' && !SLASH_EXPR.has(ad) && !SLASH_NEXT.has(ad) && !SLASH_CMD.has(ad)) push('op', '+', s, s + 1);
          continue;
        } push('param', m[0], s, i + m[0].length); i += m[0].length; continue; } }
    // Snowflake yarı yapılandırılmış yol: v:musteri.ad::string — bir ifadenin ardından gelen ":" parametre değil yol işlecidir
    if (c === ':' && (dialect === 'snowflake' || dialect === 'databricks') && sql[i + 1] !== ':' && sql[i - 1] !== ':') {
      const pv = out[out.length - 1];
      const yolda = out.length > 1 && out[out.length - 2].t === 'op' && out[out.length - 2].v === ':'; // v:nokta:from:enlem — yol parçası anahtar sözcük olabilir
      if (pv && ((pv.t === 'param' && pv.e === s) || (pv.t === 'word' && (!PARAM_BEFORE.has(pv.u) || yolda)) || pv.t === 'qid' || (pv.t === 'op' && (pv.v === ')' || pv.v === ']')))) { push('op', ':', s, i + 1); i++; continue; }
    }
    // Snowflake aşama (stage) başvurusu: @RAW.BELGELER/yol/dosya.csv tek belirteçtir
    if (c === '@' && dialect === 'snowflake' && /[A-Za-z_~%]/.test(sql[i + 1] || '')) { let j = i + 1; while (j < n && /[\w.$\/~%-]/.test(sql[j])) j++; push('param', sql.slice(i, j), s, j); i = j; continue; }
    // Snowflake: $1, $degisken (aşama dosyası sütunu, oturum değişkeni)
    // Databricks pencere öğesi / değişken: ${ortam} ve {{parametre}}
    if (dialect === 'databricks' && ((c === '$' && sql[i + 1] === '{') || (c === '{' && sql[i + 1] === '{'))) { const close = c === '$' ? '}' : '}}'; const j = sql.indexOf(close, i + 2);
      if (j > 0 && j - i < 200) {
        // Bitişik parçalar tek addır: ${b}_${c}_x, stg_${ortam}
        let e = j + close.length;
        for (;;) { const m = /^(?:\w+|\$\{[^{}\n]{1,200}\}|\{\{[^{}\n]{1,200}\}\})/.exec(sql.slice(e, e + 210)); if (!m) break; e += m[0].length; }
        const p = out[out.length - 1];
        if (p && p.t === 'word' && p.e === s) { p.v += sql.slice(s, e); p.u = p.v.toUpperCase(); p.e = e; } else push('param', sql.slice(i, e), s, e);
        i = e; continue;
      } }
    if (c === '$' && dialect === 'snowflake' && /[A-Za-z0-9_]/.test(sql[i + 1] || '') && sql[i + 1] !== '$') { let j = i + 1; while (j < n && /[A-Za-z0-9_]/.test(sql[j])) j++; push('param', sql.slice(i, j), s, j); i = j; continue; }
    if (c === ':' && WORD_START.test(sql[i + 1] || '') && sql[i - 1] !== ':' && !(dialect === 'tsql' && /['\w\])]/.test(sql[i - 1] || ''))) { // T-SQL JSON_OBJECT('a':x): iki nokta anahtarı değerden ayırır
      let j = i + 1; while (j < n && WORD_CHAR.test(sql[j])) j++; push('param', sql.slice(i, j), s, j); i = j; continue;
    }
    if (c === '?') {
      // PostgreSQL JSONB işleçleri: ?  ?|  ?&  (bir ifadenin ardından gelirse); aksi hâlde yer tutucu parametre
      const pv = out[out.length - 1];
      const afterExpr = pv && (pv.t === 'qid' || pv.t === 'str' || pv.t === 'num' || (pv.t === 'op' && (pv.v === ')' || pv.v === ']')) || (pv.t === 'word' && !PARAM_BEFORE.has(pv.u)));
      // Databricks: ifade?::TÜR hata vermeyen dönüşümdür (try_cast); soru işareti parametre değildir
      if (dialect === 'databricks' && afterExpr && sql[i + 1] === ':' && sql[i + 2] === ':') { i++; continue; }
      if (dialect === 'postgres' && afterExpr) { const op = (sql[i + 1] === '|' || sql[i + 1] === '&') ? sql.slice(i, i + 2) : '?'; push('op', op, s, i + op.length); i += op.length; continue; }
      if (dialect === 'sqlite') { const m = /^\?\d+/.exec(sql.slice(i, i + 12)); if (m) { push('param', m[0], s, i + m[0].length); i += m[0].length; continue; } } // SQLite: ?1
      push('param', '?', s, i + 1); i++; continue;
    }
    // sözcükler (T-SQL'de #gecici tablolar)
    // Redshift geçici tablosu (PostgreSQL diye okunur): CREATE TABLE #t, FROM #t. a # b işleci bu sözcüklerden sonra gelmez
    if (WORD_START.test(c) || (c === '#' && (dialect === 'tsql' || (dialect === 'postgres' && WORD_START.test(sql[i + 1] || '') && /\b(table|exists|from|join|into|update)\s+$/i.test(sql.slice(Math.max(0, i - 24), i)))))) {
      let j = i + 1;
      while (j < n && (WORD_CHAR.test(sql[j]) || (dialect === 'oracle' && (sql[j] === '#' || (sql[j] === '&' && WORD_START.test(sql[j + 1] || '')) || (sql[j] === '.' && /[$\w]/.test(sql[j + 1] || '') && /&\w+$/.test(sql.slice(i, j))))) || (dialect === 'tsql' && (sql[j] === '#' || sql[j] === '@')))) j++; // Oracle adında # olur: serial#, file#
      const v = sql.slice(i, j); push('word', v, s, j, { u: v.toUpperCase() }); i = j; continue;
    }
    // işleçler (uzunlar önce)
    // PostgreSQL'de işleç kümesi açıktır (pgvector <->, PostGIS <#>, ~<~ …). Birden çok imli yazım tek işleçtir; "+" ya da "-" ile bitemez (=-1).
    if (dialect === 'postgres') {
      let r = /^[+\-*\/<>=~!@#%^&|`]+/.exec(sql.slice(i, i + 12)); r = r ? r[0].replace(/(--|\/\*)[^]*$/, '').replace(/[+-]+$/, '') : '';
      // Bitişik yazılmış @parametre (Npgsql): oran=@k, oran>=-@k. Bu işleçlerin "@" ile biten hâli PostgreSQL'de yoktur; "<@" ve "^@" gerçek işleçtir
      const pr = /^(=|<=|>=|<>|!=|>|<(?=-)|\|\||[+\-*\/%])-?@$/.exec(r); if (pr && WORD_START.test(sql[i + r.length] || '')) r = pr[1];
      if (r.length > 1 && !PG_OPS.has(r)) { push('op', r, s, i + r.length, { ozel: true }); i += r.length; continue; }
    }
    const three = sql.slice(i, i + 3);
    if (three === '->>' || three === '<=>' || three === '!~*' || three === '#>>') { push('op', three, s, i + 3); i += 3; continue; }
    if (dialect === 'oracle' && (c === '<' || c === '>' || c === '!')) { const m = /^[<>!][ \t]+=/.exec(sql.slice(i, i + 8)); if (m) { push('op', c + '=', s, i + m[0].length); i += m[0].length; continue; } } // Oracle: ROWNUM < = 10
    let two = sql.slice(i, i + 2);
    // "<@" yalnız PostgreSQL'de işleçtir (içinde mi). Başka lehçede bitişik yazılmış karşılaştırmadır: oran<@k, adet<@@ROWCOUNT
    if (two === '<@' && dialect !== 'postgres' && (WORD_START.test(sql[i + 2] || '') || sql[i + 2] === '@' || (dialect === 'mysql' && /[`'"]/.test(sql[i + 2] || '')))) two = '<';
    if (two === '!~' && dialect === 'mysql') two = '!'; // MySQL'de düzenli ifade işleci değil: a=!~b
    if (two === '==' && (dialect === 'databricks' || dialect === 'sqlite')) { push('op', '=', s, i + 2); i += 2; continue; } // Spark, SQLite: == eşittir
    if (['<=', '>=', '<>', '!=', '||', '::', '->', '=>', '!~', '~*', '*=', '=*', '+=', '-=', '&&', '<<', '>>', '@>', '<@', '#>', ':=', '@@'].includes(two) && !(two === '#>' && dialect === 'tsql') || (dialect === 'tsql' && (two === '!>' || two === '!<' || ((two === '/=' || two === '%=' || two === '&=' || two === '|=' || two === '^=') && /@[\w@$#]+\s*$/.test(sql.slice(Math.max(0, i - 130), i)))))) { push('op', two, s, i + 2); i += 2; continue; }
    // SQL*Plus: satırda tek başına "." da ifade girişini bitirir
    if (c === '.' && dialect === 'oracle' && !sql.slice(sql.lastIndexOf('\n', i) + 1, i).trim() && /^[^\S\n]*(\n|$)/.test(sql.slice(i + 1, i + 200))) { push('op', ';', s, i + 1); i++; continue; }
    const slash = c === '/' && dialect === 'oracle' && !sql.slice(sql.lastIndexOf('\n', i) + 1, i).trim() && /^[^\S\n]*(\n|$)/.test(sql.slice(i + 1, i + 200));
    push('op', c, s, i + 1, slash ? { slash } : undefined); i++;
  }
  if (dialect === 'oracle') {
    out.forEach((t, k) => { if (t.slash && slashEnds(out[k + 1], out[k + 2])) t.v = ';'; });
    // SQL*Plus satır devamı: satır sonundaki "-" ardından ya da öncesinde işleç varsa çıkarma olamaz ('metin'-⏎) )
    const isl = t => t && t.t === 'op' && !['(', ')', '-', '+', '*', '[', ']'].includes(t.v);
    return out.filter((t, k) => !(t.t === 'op' && t.v === '-' && out[k + 1] && out[k + 1].line > t.line && (isl(out[k + 1]) || (out[k + 1].t === 'op' && out[k + 1].v === ')') || isl(out[k - 1]))));
  }
  return out;
}

// Diyalekt tahmini: metindeki ayırt edici izleri puanlar. Kesin değildir; kullanıcı değiştirebilir.
const HINTS = {
  tsql: [/\[[A-Za-z_][^\]\n]*\]/g, /\bTOP\s*\(?\s*\d/gi, /\bGETDATE\s*\(/gi, /\bNOLOCK\b/gi, /^\s*GO\s*$/gim, /\bISNULL\s*\(/gi, /\bDATEADD\s*\(/gi, /\bDATEDIFF\s*\(\s*(day|month|year|dd|mm|yy)/gi, /\bCROSS\s+APPLY\b/gi, /\bOUTER\s+APPLY\b/gi, /(?<![\w.+-])@\w+/g /* kim@ornek.com değişken değildir */, /\bNVARCHAR\b/gi, /\bdbo\s*\.\s*[\w\[]/gi, /\bCREATE\s+PROC(?:EDURE)?\s+[\w.]+\s+AS\s+(?:INSERT|SELECT|UPDATE|DELETE|SET|EXEC|IF|WITH)\b/gi, /\b(?:FROM|JOIN|INTO|TABLE|UPDATE)\s+#\w+/gi /* #5. Soru: açıklama satırıdır */, /\bCONVERT\s*\(\s*(n?varchar|int|date)/gi],
  postgres: [/::\s*[a-z]/gi, /\bILIKE\b/gi, /->>/g, /\bDISTINCT\s+ON\b/gi, /\$\$/g, /\bDATE_TRUNC\s*\(\s*'/gi, /\bGENERATE_SERIES\b/gi, /\bINTERVAL\s+'/gi, /\bSERIAL\b/gi, /\bLATERAL\b/gi, /\b(?:timestamp|time)\s+with(?:out)?\s+time\s+zone\b/gi, /\bcharacter\s+varying\b/gi, /\bON\s+CONFLICT\b/gi, /\bOWNER\s+TO\b/gi, /\bjsonb?_\w+\s*\(/gi, /\b(?:bytea|jsonb|bigserial)\b/gi, /\bGRANT\s+ALL\b[^;]*\bON\s+DATABASE\b/gi, /\bLANGUAGE\s+'?plpgsql/gi],
  mysql: [/`[^`.]+`/g, /\bIFNULL\s*\(/gi, /\bDATE_FORMAT\s*\(/gi, /\bNOW\s*\(\s*\)/gi, /\bGROUP_CONCAT\s*\(/gi, /\bSTRAIGHT_JOIN\b/gi, /\bLIMIT\s+\d+\s*,\s*\d+/gi, /\bDATE_SUB\s*\(/gi, /\bAUTO_INCREMENT\b/gi, /\bENGINE\s*=\s*\w+/gi, /\b_?utf8(?:mb4)?\b/gi],
  oracle: [/\bNVL2?\s*\(/gi, /\bSYSDATE\b/gi, /\bROWNUM\b/gi, /\bFROM\s+DUAL\b/gi, /\(\s*\+\s*\)/g, /\bCONNECT\s+BY\b/gi, /\bDECODE\s*\(/gi, /\bTO_CHAR\s*\(/gi, /\bVARCHAR2\b/gi, /\bMINUS\b/gi, /\bTRUNC\s*\(\s*\w+\s*\)/gi, /&&?\d\b/g, /^\s*set\s+(?:feedback|verify|pagesize|linesize|echo|heading|lines|pages)\b/gim],
  bigquery: [/`[\w-]+\.[\w-]+\.[\w-]+`/g, /\bSAFE_CAST\s*\(/gi, /\bUNNEST\s*\(/gi, /\bSAFE_DIVIDE\s*\(/gi, /\bQUALIFY\b/gi, /\bSTRUCT\s*\(/gi, /\bDATE_DIFF\s*\(/gi, /\bEXCEPT\s*\(\s*\w/gi, /\bARRAY_AGG\s*\(/gi, /\bCOUNTIF\s*\(/gi, /\bAS\s+(?:FLOAT64|INT64|BIGNUMERIC)\b/gi],
  snowflake: [/\bFLATTEN\s*\(/gi, /\bIFF\s*\(/gi, /\bTRANSIENT\b/gi, /\bVARIANT\b/gi, /\w:\w+(\.\w+)*::\w/g, /\bCOPY\s+INTO\b/gi, /\bWAREHOUSE\b/gi, /\bOBJECT_CONSTRUCT\s*\(/gi, /\bPARSE_JSON\s*\(/gi, /\bTRY_TO_\w+\s*\(/gi, /\bSNOWFLAKE\.CORTEX\b/gi, /\bQUALIFY\b/gi, /\bARRAY_CONSTRUCT\s*\(/gi, /\bTO_VARCHAR\s*\(/gi],
  databricks: [/^--\s*Databricks notebook source/gim, /^--\s*MAGIC\b/gim, /\bUSING\s+DELTA\b/gi, /\bTBLPROPERTIES\b/gi, /\bCREATE\s+(OR\s+REFRESH\s+)?(STREAMING|MATERIALIZED)\s+(LIVE\s+)?(TABLE|VIEW)\b/gi, /\bSTREAM\s*\(\s*live\./gi, /\blive\.\w/gi, /\bcloud_files\s*\(/gi, /\bread_files\s*\(/gi, /\bZORDER\s+BY\b/gi, /\bLATERAL\s+VIEW\b/gi, /\bexplode\s*\(/gi, /\bEXPECT\s*\(.+\)\s*ON\s+VIOLATION/gi, /\bOPTIMIZE\s+\w/gi, /\bsystem\.(billing|access|compute)\./gi, /\bINSERT\s+OVERWRITE\b/gi],
  sqlite: [/\bstrftime\s*\(/gi, /\bjulianday\s*\(/gi, /\bAUTOINCREMENT\b/gi, /\bdate\s*\(\s*'now'/gi, /\bPRAGMA\b/gi]
};

// Yalnız MySQL'de olan yazımlar: biri bile yeter
const KESIN_MYSQL = /^\s*DELIMITER\s+\S+\s*$|\/\*!\d{5}|\bSET\s+NAMES\s+['"]?utf8|\bSET\s+@\w+\s*:=|\bEND\s+WHILE\s*;|\bMODIFY\s+COLUMN\s+`?\w+`?\s+\w|\bADD\s+(?:COLUMN\s+)?`?\w+`?\s+\w+(?:\s*\(\d+\))?[^,;\n]*\bAFTER\s+`?\w|\bWHILE\b[^;\n]*\bDO\s*$/im;
const KESIN_SNOW = /\bSNOWFLAKE\.(?:ACCOUNT_USAGE|CORTEX|INFORMATION_SCHEMA|ML)\b|\bWAREHOUSE_SIZE\s*=|\b(?:USE|CREATE|ALTER)\s+(?:OR\s+REPLACE\s+)?WAREHOUSE\b|\bLATERAL\s+FLATTEN\s*\(|\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:DYNAMIC\s+TABLE|FILE\s+FORMAT|STREAMLIT|SNOWPIPE)\b|\bTRY_TO_(?:DATE|NUMBER|TIMESTAMP\w*)\s*\(|\bINFORMATION_SCHEMA\.(?:QUERY_HISTORY|TASK_HISTORY|COPY_HISTORY)\b|\bDATEADD\s*\(\s*'/i;
// Yalnız BigQuery'de: proje.veri_kumesi.tablo adının tamamı tek çift ters tırnakta (`benim-projem.satis.siparis_2024*`)
const KESIN_BQ = /`[\w-]+\.[\w-]+\.[\w*$-]+`|`[a-z][\w]*-[\w-]+\.[\w*$-]+(?:\.[\w*$-]+)?`|\bSAFE_(?:OFFSET|ORDINAL)\s*\(/i;
// Snowflake tam adı büyük harfle saklar: "DB"."SEMA"."TABLO" ya da DB.SEMA."Tablo". dbt'nin PostgreSQL için yazdığı ad ("db"."public"."t") küçük harflidir, sayılmaz
const SNOW_AD = /\b(?:FROM|JOIN)\s+\(?\s*(?:"[A-Z0-9_]+"\."[A-Z0-9_]+"\."[^"\n]+"|[A-Z0-9_]+\.[A-Z0-9_]+\."[^"\n]+")|\bTO_TIMESTAMP_(?:NTZ|LTZ)\b|\bTRY_TO_\w+\s*\(|\bTO_GEOGRAPHY\s*\(|\bZEROIFNULL\s*\(/;
const SNOW_ACIK = /\b(?:FROM|JOIN)\s+\(?\s*[A-Z][A-Z0-9_]*\.[A-Z][A-Z0-9_]*\.[A-Z0-9_]+\b/;
export function detectDialect(sql) {
  const text = sql.slice(0, 200000);
  const bq = /`|\bSAFE_O/i.test(text) && KESIN_BQ.test(text.replace(/--[^\n]*|\/\*[^]*?\*\//g, ' ')); // açıklamadaki `dosya.sql.gz` ad değildir
  let best = null, bestScore = 0; const scores = {};
  for (const [d, list] of Object.entries(HINTS)) {
    let sc = 0; for (const re of list) { re.lastIndex = 0; const m = text.match(re); if (m) sc += Math.min(m.length, 5); }
    if (d === 'mysql' && bq) sc = 0;
    if (d === 'mysql' && KESIN_MYSQL.test(text)) sc += 15;
    if (d === 'snowflake' && KESIN_SNOW.test(text)) sc += 15;
    if (d === 'bigquery' && bq) sc += 15;
    if (d === 'snowflake' && !/\[\w+\]\.|\bdbo\b/i.test(text)) sc += SNOW_AD.test(text) ? 10 : SNOW_ACIK.test(text) && /\w\."[^"\n]+"/.test(text) ? 6 : 0;
    scores[d] = sc; if (sc > bestScore) { bestScore = sc; best = d; }
  }
  // BigQuery ile MySQL ikisi de ters tırnak kullanır; üç parçalı ters tırnaklı ad BigQuery'yi öne alır.
  return { dialect: best || 'tsql', confident: bestScore >= 2, scores };
}
