// Sorgu Haritası: hataya dayanıklı SQL ayrıştırıcı (özyinelemeli iniş).
// Amaç bir derleyici değil, haritalama: ifadelerin tamamı yerine kaynaklar, join'ler,
// seçilen sütunlar ve ifadelerdeki sütun başvuruları tutulur. Tanınmayan bir parça
// ayrıştırmayı durdurmaz: atlanır, "issues" listesine yazılır ve kalan okunur.
import { TR_FOLD, trFold } from './fold.js';
import { tokenize, SLASH_CMD } from './lexer.js';
import { dynamicModel, dynamicPos, ADYER } from './dinamik.js';

const RESERVED = new Set(('SELECT FROM WHERE GROUP HAVING ORDER BY LIMIT OFFSET FETCH UNION INTERSECT EXCEPT MINUS JOIN INNER LEFT RIGHT FULL CROSS OUTER ON USING NATURAL APPLY WINDOW QUALIFY INTO AS AND OR NOT IN IS NULL LIKE ILIKE RLIKE REGEXP BETWEEN CASE WHEN THEN ELSE END WITH VALUES SET UPDATE DELETE INSERT CREATE ALTER DROP OPTION FOR CONNECT START PIVOT UNPIVOT RETURNING TOP DISTINCT ALL EXISTS LATERAL STRAIGHT_JOIN OVER DECLARE BEGIN IF WHILE EXEC EXECUTE MERGE TRUNCATE USE PRINT RETURN GRANT REVOKE COMMIT ROLLBACK TABLESAMPLE GO OUTPUT MATCH_RECOGNIZE').split(' '));
const STMT_START = new Set('SELECT WITH INSERT UPDATE DELETE MERGE CREATE ALTER DROP DECLARE SET IF WHILE BEGIN END EXEC EXECUTE TRUNCATE USE PRINT RETURN GRANT REVOKE COMMIT ROLLBACK ELSE RAISERROR THROW OPEN CLOSE DEALLOCATE CALL EXPLAIN PRAGMA VACUUM ANALYZE COMMENT REPLACE'.split(' '));
const CLAUSE_STOP = new Set('FROM WHERE GROUP HAVING ORDER LIMIT OFFSET FETCH UNION INTERSECT EXCEPT MINUS WINDOW QUALIFY INTO JOIN INNER LEFT RIGHT FULL CROSS OUTER ON USING NATURAL WHEN THEN ELSE END SELECT FOR OPTION CONNECT START PIVOT UNPIVOT RETURNING GO STRAIGHT_JOIN OUTPUT'.split(' '));
const NILADIC = new Set('CURRENT_DATE CURRENT_TIME CURRENT_TIMESTAMP CURRENT_USER SESSION_USER SYSTEM_USER SYSDATE SYSTIMESTAMP LOCALTIME LOCALTIMESTAMP ROWNUM USER'.split(' '));
// Oracle sözde sütunları: tablo sütunu sanılmasın (yalnız Oracle; başka diyalektte "level" sıradan bir sütun adıdır)
const ORACLE_PSEUDO = new Set('LEVEL ROWID ORA_ROWSCN CONNECT_BY_ISLEAF CONNECT_BY_ISCYCLE UID'.split(' '));
const DIZI_ISLEVI = /^(TRANSFORM|FILTER|REDUCE|ZIP_WITH|(ANY|ALL|NONE)_MATCH|MAP_FILTER|MAP_ZIP_WITH|TRANSFORM_(KEYS|VALUES)|(LIST|ARRAY)_(TRANSFORM|FILTER|REDUCE|APPLY|SORT)|APPLY|ARRAY(MAP|FILTER|EXISTS|ALL|SUM|COUNT|SORT|FIRST|LAST))$/; // x -> … alan işlevler
const DATEPART_FNS = new Set('DATEADD DATEDIFF DATEDIFF_BIG DATEPART DATENAME DATETRUNC DATE_TRUNC DATE_DIFF DATE_ADD DATE_SUB DATETIME_DIFF DATETIME_TRUNC TIMESTAMP_DIFF TIMESTAMP_TRUNC TIMESTAMPDIFF TIMESTAMPADD LAST_DAY EXTRACT DATE_BUCKET DATE_PART TIME_DIFF TIME_TRUNC TIMESTAMP_ADD TIMESTAMP_SUB TIMEADD TIMEDIFF TIME_SLICE NEXT_DAY PREVIOUS_DAY'.split(' '));
const DATE_UNIT = /^(year|yy|yyyy|quarter|qq|q|month|mm|m|dayofyear|dy|y|day|dd|d|week|wk|ww|isowk|isoww|iso_week|isoweek|isoyear|weekday|dw|w|weekiso|week_iso|weekofyear|weekofyeariso|yearofweek|yearofweekiso|dayofweek|dayofweek_iso|dayofweekiso|dow|doy|yearday|dayofmonth|decade|century|millennium|epoch\w*|hour|hh|minute|mi|n|second|ss|s|milliseconds?|ms|microseconds?|mcs|nanoseconds?|ns|timezone_hour|timezone_minute|timezone|date|time|datetime|tzoffset|tz)$/i;
const DUALITY = ['INSERT', 'UPDATE', 'DELETE', 'CHECK', 'NOINSERT', 'NOUPDATE', 'NODELETE', 'NOCHECK'];
const SOFT = new Set('OFFSET OPTION OUTPUT WINDOW QUALIFY PIVOT UNPIVOT'.split(' '));
const CREATE_KIND = new Set('VIEW TABLE PROCEDURE PROC FUNCTION TRIGGER PACKAGE'.split(' '));
const CREATE_OTHER = new Set('INDEX SEQUENCE SYNONYM TYPE USER LOGIN ROLE SCHEMA DATABASE STATISTICS EVENT TASK STAGE STREAM PIPE WAREHOUSE SHARE CATALOG VOLUME POLICY RULE EXTENSION OPERATOR CAST COLLATION DOMAIN SERVER PUBLICATION SUBSCRIPTION TABLESPACE DIRECTORY PROFILE LIBRARY CONTEXT CLUSTER DIMENSION ASSEMBLY CERTIFICATE QUEUE SERVICE ROUTE CONTRACT MESSAGE CREDENTIAL ENDPOINT PARTITION MODEL RESERVATION ALERT SECRET CONNECTION INTEGRATION NETWORK TAG FILE KEY AS ON FOR FROM TO WITH IN BY IS USING SET LINK JAVA OUTLINE ACCESS LANGUAGE CONVERSION TEXT GROUP'.split(' '));
const JOIN_HINT = new Set(['HASH', 'LOOP', 'MERGE', 'REMOTE', 'DIRECTED']);
const COMP_OPS = new Set(['=', '<>', '!=', '<', '>', '<=', '>=', '<=>', '~', '!~', '~*', '!~*', '*=', '=*', '@>', '<@', '&&', '?', '?|', '?&', '@@', '!>', '!<']);
const TABLE_HINTS = new Set('NOLOCK READUNCOMMITTED UPDLOCK HOLDLOCK ROWLOCK PAGLOCK TABLOCK TABLOCKX READPAST XLOCK NOWAIT INDEX FORCESEEK FORCESCAN SERIALIZABLE READCOMMITTED REPEATABLEREAD SNAPSHOT NOEXPAND'.split(' '));

// Haritaya giren ifade bittikten sonra noktalı virgülsüz başlayabilen, STMT_START'ta olmayan sözcükler (akış, sunucu komutu)
const NEXT_OK = new Set('GOTO WAITFOR BREAK CONTINUE FETCH SAVE DENY KILL CHECKPOINT RECONFIGURE DBCC BACKUP RESTORE BULK UPDATETEXT WRITETEXT READTEXT ENABLE DISABLE LOOP ELSIF ELSEIF WHEN EXCEPTION UNTIL REPEAT DO LEAVE ITERATE REVERT RECEIVE'.split(' '));
// T-SQL'de ayrılmış, noktalı virgülsüz yazılabilen ifade başları: AS'siz takma ad olamazlar (SELECT a FROM t ⏎ OPEN c). Yalnız takma ad
// yerinde bakılır; "open", "close" sütun adı olarak okunmaya devam eder (diyalekti yanlış seçilmiş borsa tabloları).
const TSQL_NO_ALIAS = new Set('OPEN CLOSE DEALLOCATE WAITFOR RAISERROR GOTO BREAK CONTINUE SAVE KILL DENY DBCC CHECKPOINT RECONFIGURE BACKUP RESTORE BULK UPDATETEXT WRITETEXT READTEXT REVERT'.split(' '));
// Gövdede bunlardan biri varsa ve ifade çıkmadıysa okunamayan bir sorgu olabilir
const BODY_SQL = new Set('SELECT INSERT UPDATE DELETE MERGE EXECUTE PERFORM CALL COPY TRUNCATE TABLE FROM INTO WITH'.split(' '));
const SONEK = new Set(['::', '(', '[', '.', '!']), ONEK = new Set(['APPROXIMATE', 'NOT', 'BINARY', 'PRIOR', 'CONNECT_BY_ROOT', 'DISTINCT']);
const ASSIGN_OPS = new Set(['=', ':=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=']);
const READ_KINDS = new Set(['select', 'select_into', 'insert', 'update', 'delete', 'merge', 'ctas', 'view']);

/** Ad olarak yalın yazılamayan sözcük mü? (öneri metni yazılırken) */
export const adSaklimi = ad => RESERVED.has(ad.toUpperCase()) || STMT_START.has(ad.toUpperCase()) || /^(USER|TYPE|DATE|TIME|TIMESTAMP|INDEX|KEY|COLUMN|DEFAULT|CHECK|PRIMARY|FOREIGN|REFERENCES|TRAN|PLAN|RULE|FILE|OPEN|CLOSE|PUBLIC|PROC|FUNCTION|VIEW|TRIGGER|SCHEMA|DATABASE|ANY|SOME|ALL|RANGE|ROWS|ROW|NUMBER|LEVEL|COMMENT|SIZE|MODE|SESSION|CURRENT|END|CASE|PERCENT|EXTERNAL|GROUPS|RANK|SYSTEM|WINDOW|LATERAL|ARRAY|INTERVAL|LEADING|TRAILING|BOTH|ANALYSE|ANALYZE|COLLATE|CAST|CREATE|DO|ELSE|FALSE|TRUE|NULL|NOT|GRANT|INITIALLY|OFFSET|PLACING|TABLE|THEN|TO|UNIQUE|USING|VARIADIC|WHEN)$/i.test(ad);
export const LIMITS = { chars: 10_000_000, chain: 1500, kol: 10_000 };

export function parse(sql, dialect = 'tsql') {
  if (sql.length > LIMITS.chars) throw Object.assign(new Error('tooLarge'), { code: 'tooLarge' });
  const p = new Parser(tokenize(sql, dialect), dialect, sql);
  return p.script();
}

// Yordam parametreleri, yerel değişkenler, imleç parametreleri ve döngü sayaçları: hangi ad, belirteç dizisinin neresinde değişkendir.
// Ad yalnız kendi yordamında (bloğunda) değişkendir; aynı betikteki sonraki sorguda sütun olabilir. T-SQL ve bağlama değişkeni (@p, :p, $1) kendi yazılışından bellidir, burada aranmaz.
// Dönen: [{ adlar: Set, bas, son, dolu, yerel, par }], belirteç sırası; par: yordamın parametreleri (değeri çağıran verir). $$ gövdesi ayrı ayrıştırılır; dıştaki adlar oraya "miras" ile geçer.
// dolu: bildiriminde değer verilen adlar (true: hepsi, imleç parametresi; 'dongu': döngü sayacı ya da kaydı). Gövdede değer atananları atananlar() bulur.
const NESNE = new Set(['PROCEDURE', 'FUNCTION', 'PACKAGE', 'TRIGGER']);
function degiskenAlanlari(k, d) {
  const out = []; if (d === 'tsql' || d === 'sqlite') return out;
  const W = (i, ...w) => !!k[i] && k[i].t === 'word' && (!w.length || w.includes(k[i].u)), O = (i, v) => !!k[i] && k[i].t === 'op' && k[i].v === v, N = i => !!k[i] && (k[i].t === 'word' || k[i].t === 'qid');
  const ad = i => k[i].v.toLowerCase().replace(TR_FOLD, trFold), basta = i => i < 0 || O(i, ';') || k[i].t === 'go' || W(i, 'BEGIN', 'THEN', 'ELSE', 'LOOP', 'DO');
  const blok = d === 'postgres' || d === 'oracle', yapi = d === 'bigquery' || d === 'databricks';
  const kapanan = i => { let n = 0; for (; i < k.length; i++) { if (O(i, '(')) n++; else if (O(i, ')') && --n === 0) return i; } return k.length - 1; };
  const yeniNesne = i => W(i, 'CREATE') && basta(i - 1) && [1, 2, 3, 4].some(o => k[i + o] && k[i + o].t === 'word' && NESNE.has(k[i + o].u));
  const ac = i => W(i, 'BEGIN') && !W(i + 1, 'TRAN', 'TRANSACTION', 'WORK') && !(d === 'bigquery' && O(i + 1, ';')), kapa = i => W(i, 'END', 'END$$', 'END$') && /* END$$: MySQL betiği başka lehçeyle okunuyorsa */ !W(i + 1, 'IF', 'LOOP', 'WHILE', 'REPEAT', 'FOR');
  // Oracle: IS … BEGIN gövdeli iç yordam mı (yalnız başlık ya da dış dildeki gövde BEGIN taşımaz)
  const icYordam = i => {
    if (d !== 'oracle' || !W(i, 'PROCEDURE', 'FUNCTION') || !N(i + 1) || !(basta(i - 1) || W(i - 1, 'IS', 'AS'))) return false;
    for (let j = i + 1; j < k.length; j++) { if (O(j, '(')) j = kapanan(j); else if (O(j, ';') || k[j].t === 'go') return false; else if (W(j, 'IS', 'AS')) return !W(j + 1, 'LANGUAGE', 'EXTERNAL'); }
    return false;
  };
  // Yordamın sonu: kendi BEGIN'inin END'i (iç yordamların BEGIN'leri önce sayılır). Paket de böyledir: başlatma bölümü (BEGIN) varsa onun END'i, yoksa BEGIN'siz gelen END.
  // Gövdesiz (RETURN, AS SELECT) yazımda ilk ';'. Yeni CREATE PROCEDURE ya da GO her durumda bitirir.
  const bitis = (i, bildirim) => {
    let n = 0, bekleyen = 1, basladi = false;
    for (; i < k.length; i++) {
      if (k[i].t === 'go' || yeniNesne(i)) return i - 1;
      if (k[i].t === 'word') {
        if (ac(i)) { if (!n) bekleyen--; n++; basladi = true; }
        else if (W(i, 'CASE') && !W(i - 1, 'END')) n++;
        else if (kapa(i)) { if (--n < 0 || (!n && bekleyen <= 0)) return i; }
        else if (!n && icYordam(i)) bekleyen++;
      } else if (O(i, ';') && !basladi && !bildirim && n <= 0) return i;
    }
    return k.length - 1;
  };
  // MySQL, BigQuery, Databricks: DECLARE yalnız içinde durduğu BEGIN … END bloğunda geçerlidir. Her belirtecin en içteki bloğunun sonu tek geçişte bulunur.
  let blokSonu = null;
  const bloklar = () => {
    blokSonu = new Map(); const yigin = []; // yığın: BEGIN ya da CASE; DECLARE'lar içinde durduğu BEGIN'e yazılır
    const kapat = s => { const b = yigin.pop(); if (b) for (const x of b) blokSonu.set(x, s); };
    for (let i = 0; i < k.length; i++) {
      if (k[i].t === 'go' || (k[i].t === 'word' && k[i].u === 'CREATE' && yeniNesne(i))) { while (yigin.length) kapat(i - 1); continue; }
      if (k[i].t !== 'word') continue;
      if (ac(i)) yigin.push([]); else if (W(i, 'CASE') && !W(i - 1, 'END')) yigin.push([]); else if (kapa(i)) kapat(i); else if (k[i].u === 'DECLARE' && yigin.length) yigin[yigin.length - 1].push(i);
    }
    while (yigin.length) kapat(k.length - 1);
  };
  // ( ad TÜR, IN ad TÜR … ): PostgreSQL'de OUT, SQL işlevinin gövdesinde ad değildir
  const parametreler = (i, son) => {
    const l = new Set(); let n = 0, tur = 0;
    for (; i <= son; i++) {
      if (O(i, '(')) n++; else if (O(i, ')')) n--;
      if (yapi && k[i].t === 'op') tur = Math.max(0, tur + (/^<+$/.test(k[i].v) ? k[i].v.length : /^>+$/.test(k[i].v) ? -k[i].v.length : 0)); // STRUCT<a INT64, b INT64>: b parametre değildir
      if (n !== 1 || tur || !(O(i, '(') || O(i, ','))) continue;
      let j = i + 1; const out_ = W(j, 'OUT'); while (W(j, 'IN', 'OUT', 'INOUT', 'VARIADIC') && N(j + 1)) j++;
      if (N(j) && (N(j + 1) || (O(j + 1, '%'))) && !(out_ && d === 'postgres')) l.add(ad(j));
    }
    return l;
  };
  // Bildirim bölümü (DECLARE … BEGIN, IS … BEGIN): her satırın başındaki ad; imlecin parametreleri kendi sorgusunda geçer
  const bildirimler = (i, son) => {
    const l = new Set(); l.dolu = new Set(); let yeni = true, sonAd = null;
    for (; i <= son && !W(i, 'BEGIN'); i++) {
      if (yeni && W(i, 'PROCEDURE', 'FUNCTION')) break; // paket gövdesi: iç yordamlar kendi başına okunur
      if (yeni) {
        const c = W(i, 'CURSOR') && N(i + 1) ? i + 2 : W(i + 1, 'CURSOR') || (W(i + 1, 'SCROLL', 'NO') && W(i + 2, 'CURSOR', 'SCROLL')) ? i + 2 : 0;
        if (c) { let p = c; while (p < son && !O(p, '(') && !W(p, 'IS', 'FOR') && !O(p, ';')) p++; if (O(p, '(')) { let s = p; while (s < son && !O(s, ';')) s++; { const pr = parametreler(p, kapanan(p)); ekle(pr, p, s, true, false, pr); } } sonAd = null; }
        else if (N(i) && !W(i, 'PRAGMA', 'TYPE', 'SUBTYPE', 'END', 'DECLARE') && N(i + 1)) l.add(sonAd = ad(i));
      } else if (sonAd && (O(i, ':=') || O(i, '=') || W(i, 'DEFAULT'))) l.dolu.add(sonAd);
      yeni = O(i, ';') || W(i, 'DECLARE'); if (yeni) sonAd = null;
    }
    return l;
  };
  const ekle = (adlar, bas, son, dolu = null, yerel = false, par = null) => { if (adlar.size) out.push({ adlar, bas, son, dolu, yerel, par }); };
  for (let i = 0; i < k.length; i++) {
    if (k[i].t !== 'word') continue;
    if (W(i, 'PROCEDURE', 'FUNCTION', 'PACKAGE') && N(i + 1)) {
      let c = i - 1; while (c > 0 && !basta(c) && !W(c, 'CREATE', 'IS', 'AS', 'DROP', 'EXECUTE') && i - c < 14) c--; // CREATE DEFINER = `a`@`%` PROCEDURE
      const ic = d === 'oracle' && (basta(i - 1) || W(i - 1, 'IS', 'AS')); if (!ic && !W(c, 'CREATE')) continue;
      const paket = W(i, 'PACKAGE'), yordam = W(i, 'PROCEDURE'); let j = i + 1; if (paket && W(j, 'BODY')) j++;
      while (j < k.length && !O(j, '(') && !O(j, ';') && k[j].t !== 'go' && !W(j, 'IS', 'AS', 'BEGIN', 'RETURNS', 'RETURN', 'LANGUAGE')) j++;
      const p = O(j, '(') ? kapanan(j) : j; let b = O(j, '(') ? p + 1 : j;
      // Snowflake yordamında gövde değişkeni ":ad" diye yazılır; çıplak ad sütundur
      const adlar = paket || !O(j, '(') || (d === 'snowflake' && yordam) ? new Set() : parametreler(j, p);
      if (d !== 'oracle') { ekle(adlar, b, bitis(b, false), null, false, adlar); continue; }
      while (b < k.length && !W(b, 'IS', 'AS') && !O(b, ';')) b++;
      if (O(b, ';') || W(b + 1, 'LANGUAGE', 'EXTERNAL')) continue; // yalnız başlık ya da dış dildeki gövde
      const y = bildirimler(b + 1, k.length - 1); ekle(new Set([...adlar, ...y]), b, bitis(b + 1, true), y.dolu, false, adlar);
    } else if (W(i, 'DECLARE') && blok) { const y = bildirimler(i, k.length - 1); ekle(y, i, bitis(i + 1, true), y.dolu); }
    else if (W(i, 'DECLARE') && d !== 'snowflake') { // MySQL, BigQuery, Databricks: DECLARE a, b TÜR
      let j = i + 1; if (d === 'databricks') { if (W(j, 'OR')) j += 2; if (W(j, 'VARIABLE') && N(j + 1)) j++; }
      if (W(j, 'CONTINUE', 'EXIT', 'UNDO') || W(j + 1, 'CURSOR', 'CONDITION')) continue;
      const l = new Set(); for (; N(j); j += 2) { l.add(ad(j)); if (!O(j + 1, ',')) break; }
      if (!blokSonu) bloklar();
      let s = j; while (s < k.length && !O(s, ';') && !O(s, '=') && !W(s, 'DEFAULT')) s++;
      ekle(l, i, blokSonu.has(i) ? blokSonu.get(i) : k.length - 1, s < k.length && !O(s, ';'), true);
    } else if (W(i, 'FOR') && blok && N(i + 1) && W(i + 2, 'IN')) { // FOR i IN [REVERSE] 1..10 LOOP … END LOOP
      const j = W(i + 3, 'REVERSE') ? i + 4 : i + 3; if (!(k[j] && k[j].t === 'num')) continue;
      let n = 0, s = j; for (; s < k.length; s++) { if (W(s, 'LOOP')) { if (W(s - 1, 'END')) { if (--n <= 0) break; } else n++; } }
      ekle(new Set([ad(i + 1)]), i, s, 'dongu');
    } else if (W(i, 'FOR') && yapi && N(i + 1) && W(i + 2, 'IN', 'AS') && (basta(i - 1) || O(i - 1, ':'))) { // FOR r IN (SELECT …) DO … r.id … END FOR
      let n = 1, s = i + 3; for (; s < k.length; s++) if (W(s, 'FOR')) { if (W(s - 1, 'END')) { if (!--n) break; } else if (basta(s - 1) || O(s - 1, ':')) n++; }
      ekle(new Set([ad(i + 1)]), i, Math.min(s, k.length - 1), 'dongu');
    }
  }
  return out;
}
// Betikte değer atanan adlar: ad := …, SELECT/FETCH/RETURNING … INTO ad, SET ad = … ve SET (a, b) = … (Databricks, BigQuery), PL/pgSQL'de ad = … Dönen: ad → belirteç sıraları.
// cagri: CALL yordam(…, ad) içinde yalın yazılan adlar; bildirimi DECLARE ise çıkış değeridir (değer atanır).
// fetch: FETCH … INTO ile doldurulan adlar (imlecin seçtiği sütunla aynı adı taşıyabilir)
function atananlar(k, d) {
  const m = new Map(), cagri = new Map(), fetch = new Set(), W = (i, ...w) => !!k[i] && k[i].t === 'word' && w.includes(k[i].u), O = (i, v) => !!k[i] && k[i].t === 'op' && k[i].v === v, N = i => !!k[i] && (k[i].t === 'word' || k[i].t === 'qid');
  const koy = (i, f, h = m) => { const a = k[i].v.toLowerCase().replace(TR_FOLD, trFold); if (!h.has(a)) h.set(a, []); h.get(a).push(i); if (f) fetch.add(a); };
  let fetchte = false;
  for (let i = 0; i < k.length; i++) {
    if (O(i, ';')) { fetchte = false; continue; }
    if (O(i, ':=')) { if (N(i - 1)) koy(i - 1); continue; }
    if (k[i].t !== 'word') continue;
    if (k[i].u === 'FETCH') fetchte = true;
    else if (k[i].u === 'INTO' && !W(i - 1, 'INSERT', 'MERGE', 'OVERWRITE', 'REPLACE', 'IGNORE', 'COPY', 'ALL', 'FIRST', 'THEN', 'ELSE')) { let j = W(i + 1, 'STRICT') ? i + 2 : i + 1; for (; N(j); j += 2) { koy(j, fetchte); if (!O(j + 1, ',')) break; } }
    else if ((d === 'databricks' || d === 'bigquery') && k[i].u === 'SET' && (i === 0 || O(i - 1, ';') || W(i - 1, 'BEGIN', 'THEN', 'ELSE', 'DO', 'LOOP', 'REPEAT'))) { let j = W(i + 1, 'VAR', 'VARIABLE') && (N(i + 2) || O(i + 2, '(')) ? i + 2 : i + 1; if (O(j, '(')) j++; for (; N(j); j += 2) { koy(j); if (!O(j + 1, ',')) break; } }
    else if ((d === 'databricks' || d === 'bigquery') && k[i].u === 'CALL') { for (let j = i + 1, n = 0; k[j] && !O(j, ';'); j++) { if (O(j, '(')) n++; else if (O(j, ')')) n--; else if (n === 1 && N(j) && (O(j - 1, '(') || O(j - 1, ',')) && (O(j + 1, ',') || O(j + 1, ')'))) koy(j, false, cagri); } }
    else if (d === 'postgres' && O(i + 1, '=') && (O(i - 1, ';') || W(i - 1, 'BEGIN', 'THEN', 'ELSE', 'LOOP'))) koy(i);
  }
  return { m, cagri, fetch };
}
// Yordam değişkeni ile sütun aynı adı taşıyınca veritabanının seçtiği (dayanak: docs/PROJE.md, "Yordam değişkeni mi, sütun mu").
// Snowflake yazılmaz: belgelerinde aynı ad kuralı yok; sütun kanıtı yoksa değişken sayılır.
const AYNI_AD = { mysql: 'degisken', oracle: 'sutun', databricks: 'sutun', bigquery: 'sutun' };

// Bir ifade ağacındaki tablo adları (dalları karşılaştırmak için)
function tabloAdlari(o, ad, gor = new WeakSet()) {
  if (!o || typeof o !== 'object' || gor.has(o)) return; gor.add(o);
  if (Array.isArray(o)) { for (const x of o) tabloAdlari(x, ad, gor); return; }
  if (o.type === 'table' && o.name) ad.add(String(o.name.name || o.name).toLowerCase()); if (o.target && o.target.name) ad.add(String(o.target.name).toLowerCase()); if (Array.isArray(o.objects)) for (const x of o.objects) ad.add(String(x).toLowerCase());
  for (const k in o) tabloAdlari(o[k], ad, gor);
}

class Parser {
  constructor(toks, dialect, sql, miras) {
    this.k = toks; for (let i = 0; i < toks.length; i++) toks[i].i = i; this.i = 0; this.d = dialect; this.sql = sql; this.issues = []; this.lastEnd = 0; this.ids = 0; this.guard = 0; this.pre = []; this.post = []; this.namedOvers = []; this.subDepth = 0; this.plVars = new Set(); this.scriptVars = new Set(); this.fetchler = new Set();
    if (dialect === 'mysql' || dialect === 'tsql') for (const t of toks) if (t.t === 'word' && RESERVED.has(t.u) && this.noktali(t)) { t.t = 'qid'; t.noktali = true; }
    this.alanlar = degiskenAlanlari(toks, dialect); this.miras = miras || null; if (this.alanlar.length || this.miras) { this.atanan = atananlar(toks, dialect); this.fetchler = this.atanan.fetch; }
  }
  // Aynı adda hangisi kazanır. PostgreSQL: SQL işlevinde sütun; PL/pgSQL'de #variable_conflict ne diyorsa o, yoksa sorgu "belirsiz" hatası verir (çalışan yordamda ad çakışmıyordur)
  ayniAd() {
    if (this.d !== 'postgres') return AYNI_AD[this.d];
    if (!this.plpgsql) return this.alanlar.some(x => this.k[x.bas] && this.k[x.bas].u === 'DECLARE') ? undefined : 'sutun'; // gövdesi $$ dışında yapıştırılmış blok PL/pgSQL'dir
    const m = /^[ \t]*#variable_conflict[ \t]+use_(variable|column)\b/im.exec(this.sql); return m ? (m[1].toLowerCase() === 'column' ? 'sutun' : 'degisken') : undefined;
  }
  // Bu belirtecin yerinde ad değişken mi (binlerce yordamlı betikte de hızlı: ad başına sıralı aralıklar)
  degisken(i, ad) {
    if (!this.alanlar.length && !this.miras) return false;
    const a = ad.toLowerCase().replace(TR_FOLD, trFold), at = this.atanan.m.get(a); if (this.miras && this.miras.has(a)) return { atanan: !!at, par: true };
    if (!this.adAlan) { this.adAlan = new Map(); for (const x of this.alanlar) for (const y of x.adlar) { if (!this.adAlan.has(y)) this.adAlan.set(y, []); this.adAlan.get(y).push(x); } for (const l of this.adAlan.values()) l.sort((x, y) => x.bas - y.bas); }
    const l = this.adAlan.get(a); if (!l) return false;
    let u = 0, v = l.length; while (u < v) { const m = (u + v) >> 1; if (l[m].bas <= i) u = m + 1; else v = m; }
    for (let k = u - 1; k >= 0 && k >= u - 20; k--) if (i <= l[k].son) { const x = l[k]; return { atanan: x.dolu === 'dongu' ? x.dolu : x.dolu === true || !!(x.dolu && x.dolu.has(a)) || [at, x.yerel && this.atanan.cagri.get(a)].some(z => z && z.some(y => y >= x.bas && y <= x.son)), par: !!(x.par && x.par.has(a)) }; } // iç içe bloklar
    return false;
  }
  // --- belirteç yardımcıları ---
  peek(o = 0) { return this.k[this.i + o]; }
  next() { const t = this.k[this.i++]; if (t) this.lastEnd = t.e; return t; }
  eof() { return this.i >= this.k.length; }
  // Bu üçü en çok çağrılan işlevler: arguments, her çağrıda dizi oluşturan ...ws yerine (sonuç aynı)
  isW(t) { if (!t || t.t !== 'word') return false; const n = arguments.length; if (n === 1) return true; const u = t.u; for (let k = 1; k < n; k++) if (arguments[k] === u) return true; return false; }
  atW() { const t = this.k[this.i]; if (!t || t.t !== 'word') return false; const n = arguments.length; if (n === 0) return true; const u = t.u; for (let k = 0; k < n; k++) if (arguments[k] === u) return true; return false; }
  atOp(v, o = 0) { const t = this.k[this.i + o]; return !!t && t.t === 'op' && t.v === v; }
  eatW() { const t = this.k[this.i]; if (!t || t.t !== 'word') return null; const n = arguments.length, u = t.u; for (let k = 0; k < n; k++) if (arguments[k] === u) return this.next(); return n ? null : this.next(); }
  eatOp(v) { if (this.atOp(v)) return this.next(); return null; }
  expectOp(v) { if (this.eatOp(v)) return true; this.issue('expected', this.peek(), v); return false; }
  issue(code, tok, extra) { if (this.issues.length < 500) this.issues.push({ code, line: tok ? tok.line : this.lineEnd(), text: tok ? this.sql.slice(tok.s, Math.min(tok.e, tok.s + 40)) : '', extra }); this.issueAt = { s: tok ? tok.s : -1, n: this.issues.length }; }
  lineEnd() { const t = this.k[this.k.length - 1]; return t ? t.line : 1; }
  span(node, st) { node.s = st ? st.s : this.lastEnd; node.end = Math.max(this.lastEnd, node.s); node.line = st ? st.line : this.lineEnd(); return node; }
  // Yan tümce başlatan ama sütun adı da olabilen sözcükler (Kafka'nın offset'i, pg_options'ın option'ı): ardından virgül, kapanan parantez,
  // nokta, işleç, FROM ya da AS geliyorsa ad'dır. OFFSET 10, WINDOW w AS (…), OPTION (…) bu biçimde değildir.
  softName(t) {
    if (!SOFT.has(t.u)) return false;
    const n = this.k[t.i + 1]; if (!n || n.t === 'go') return t.u === 'OFFSET' || t.u === 'OPTION';
    if (n.t === 'op') return n.v !== '(' && n.v !== '[' && n.v !== '{' && n.v !== ':';
    return n.t === 'word' && ['FROM', 'AS', 'IS', 'IN', 'LIKE', 'BETWEEN', 'AND', 'OR', 'NOT', 'ASC', 'DESC', 'THEN', 'ELSE', 'END'].includes(n.u);
  }
  /** MySQL: FROM `order` … ON order.id = …: ayrılmış sözcüğe bitişik nokta ve ad gelirse sözcük addır */
  noktali(t) { const o = this.k[t.i + 1], n = this.k[t.i + 2]; return !!o && !!n && o.t === 'op' && o.v === '.' && o.s === t.e && n.s === o.e && (n.t === 'word' || n.t === 'qid'); }
  isIdent(t) { return !!t && (t.t === 'qid' || (t.t === 'word' && (!RESERVED.has(t.u) || this.softName(t) || (t.u === 'TOP' && this.topAd(t)) || (t.u === 'START' && !this.isW(this.k[t.i + 1], 'WITH'))))); }
  // "top" yalnız SQL Server'da ayrılmıştır; başka lehçede SELECT TOP 10 biçiminde değilse sıradan addır: FROM (…) top WHERE top.id = 1
  topAd(t) { if (this.d === 'tsql') return false; const n = this.k[t.i + 1]; return !n || !(n.t === 'num' || n.t === 'param' || (n.t === 'op' && n.v === '(')); }
  // Bir sonraki belirteç bir ifade başlatabilir mi? (GROUP BY ALL / ORDER BY ALL ayrımı)
  exprStart(t) { if (!t) return false; if (t.t === 'op') return t.v === '(' || t.v === '-' || t.v === '+'; if (t.t === 'word') return !RESERVED.has(t.u) && !/^(SELECT|FROM|WHERE|HAVING|ORDER|LIMIT|QUALIFY|WINDOW|UNION|EXCEPT|INTERSECT|INSERT|UPDATE|DELETE|MERGE|CREATE|WITH|ASC|DESC|NULLS|CLUSTER|DISTRIBUTE|SORT)$/.test(t.u); return true; }
  isNameTok(t) { return !!t && (t.t === 'qid' || t.t === 'word'); }
  skipBalanced() {
    // ( ile başlayan bloğu eşleşen ) dahil atlar
    if (!this.atOp('(') && !this.atOp('[')) return;
    const open = this.peek().v, close = open === '(' ? ')' : ']';
    let depth = 0;
    while (!this.eof()) {
      const t = this.next();
      if (t.t === 'op' && t.v === open) depth++;
      else if (t.t === 'op' && t.v === close) { depth--; if (depth === 0) return; }
    }
    this.issue('expected', null, close); // kapanmayan parantez metnin sonuna kadar yuttu
  }
  skipAngle() { let depth = 0; while (!this.eof()) { const t = this.next(); if (t.v === '<') depth++; else if (t.v === '>') { depth--; if (depth <= 0) return; } else if (t.v === '>>') { depth -= 2; if (depth <= 0) return; } } }

  // --- betik ---
  script() {
    const stmts = [];
    // Kapanmayan kesme işareti sonrasını yutar; içindeki tablolar görünmez, bu yüzden söylenir
    if (!this.subDepth) for (const t of this.k) if (t.open) this.issue('expected', { ...t, e: Math.min(t.e, t.s + 30) }, "'");
    while (!this.eof()) {
      const t = this.peek();
      if ((t.t === 'op' && t.v === ';') || t.t === 'go') { this.next(); continue; }
      const before = this.i;
      let st = null;
      try { st = this.statement(); } catch (e) { if (e && e.code === 'tooDeep') { this.issue('tooDeep', t); this.skipStatement(); } else throw e; }
      const pre = this.pre.splice(0), post = this.post.splice(0);
      // Yordam/blok içinde değişken bildirimi, EXCEPTION, FETCH gibi "okunmadı" gürültüsü düşürülür (tablo okumazlar).
      if (st && st.kind === 'other' && this.procNoted && st.keyword && !STMT_START.has(st.keyword) && !st.header) st = null;
      for (const x of [...pre, st, ...post]) if (x) { x.index = stmts.length; stmts.push(x); }
      if (this.i === before) this.next();
      if (st && READ_KINDS.has(st.kind) && !st.cursor && !st.cond) this.leftover();
    }
    return { statements: stmts, issues: this.issues, dialect: this.d, plVars: this.plVars, scriptVars: this.scriptVars, fetchler: this.fetchler };
  }

  // İfade okundu ama ardından ne ayraç ne yeni bir ifade geliyor: ayrıştırıcı ortada durmuştur, kalan parçadaki tablolar haritaya girmez.
  // Sessizce atılmaz, bildirilir (27 Aralık 2026, sorgu-haritasi-2-01: a !> 3 AND id IN (SELECT …) yazımında ikinci tablo bildirimsiz düşüyordu).
  // Tablo okumayan, bilinen ifade sonları: bildirim gerekmez, atlanır
  tail(t) {
    if (this.d === 'postgres' && this.isW(t, 'DISTRIBUTED', 'DISTSTYLE', 'DISTKEY', 'SORTKEY') && this.isW(this.peek(1), 'RANDOMLY', 'REPLICATED', 'BY')) { this.skipStatement(); return true; } // Greenplum: … DISTRIBUTED BY (a)
    if (t.t === 'op') return (t.v === '\\' && (this.d === 'postgres' || this.d === 'mysql')) || (t.v === '$' && this.d === 'mysql'); // psql ve mysql komutu (\\gset, \\G), DELIMITER $$
    const a = this.peek(1), b = this.peek(2), W = (x, ...w) => this.isW(x, ...w);
    const hit = (this.d === 'oracle' && t.u === 'LOG' && W(a, 'ERRORS')) || // LOG ERRORS INTO err$_t REJECT LIMIT …
      (t.u === 'WITH' && ((W(a, 'READ') && W(b, 'ONLY')) || (W(a, 'CHECK') && W(b, 'OPTION')) || (W(a, 'NO') && W(b, 'SCHEMA')))) || // görünüm kısıtları (Oracle, Redshift)
      (this.plpgsql && t.u === 'INTO') || // PL/pgSQL: SELECT … WHERE … INTO [STRICT] degisken
      (this.d === 'mysql' && ((t.u === 'LOCK' && W(a, 'IN') && W(b, 'SHARE')) || (t.u === 'INTO' && (W(a, 'OUTFILE', 'DUMPFILE') || this.isIdent(a) || (a && a.t === 'param')))));
    if (!hit) return false;
    this.skipStatement(); return true;
  }
  leftover() {
    const t = this.peek();
    if (t && this.d === 'oracle' && t.t === 'param' && t.v[0] === '@' && this.k[t.i - 1] && this.k[t.i - 1].line < t.line) return; // SQL*Plus: @betik
    if (!t || t.t === 'go' || (t.t === 'op' && t.v === ';')) return;
    if (t.t === 'word' && !(t.u === 'WITH' && !this.cteAhead()) && (STMT_START.has(t.u) || NEXT_OK.has(t.u) || (this.d === 'tsql' && (this.atOp(':', 1) || (t.u === 'ADD' && this.isW(this.peek(1), 'SIGNATURE')))))) return;
    if (this.d === 'oracle' && t.t === 'word' && SLASH_CMD.has(t.u) && this.k[t.i - 1] && this.k[t.i - 1].line < t.line) return; // satır başındaki SQL*Plus komutu (COL, PROMPT …)
    if (t.t === 'op' && t.v === '/' && this.d === 'oracle') return; // SQL*Plus: tek başına / çalıştırır
    if (t.t === 'op' && t.v === '(' && this.looksQuery(1)) return; // noktalı virgülsüz ardışık parantezli sorgu ayrıca okunur
    if (this.tail(t)) return;
    // aynı yer az önce bildirildiyse (ör. "beklenen )") ikinci kez yazılmaz
    if (!(this.issueAt && this.issueAt.s === t.s && this.issueAt.n === this.issues.length)) this.issue('unexpected', t);
    if (t.u === 'WITH') this.skipStatement(); // CTE değil; WITH'ten sonraki sözcük CTE adı sanılmasın
  }

  deep() { if (++this.guard > 400) { this.guard = 0; throw Object.assign(new Error('tooDeep'), { code: 'tooDeep' }); } }
  undeep() { this.guard--; }
  // a OR b OR c… ve UNION ALL zinciri soldan iç içe ağaçtır; ağacı gezen kurallar 2.400 halkadan sonra yığını taşırıyor,
  // bütün betik okunamıyordu (23 Aralık 2026). Bu deyim atlanır ve "çok derin" diye bildirilir, ötekiler okunur.
  chain(n, en = LIMITS.chain) { if (n > en) { this.guard = 0; throw Object.assign(new Error('tooDeep'), { code: 'tooDeep' }); } }

  statement() {
    const st = this.peek();
    if (this.atW('WITH', 'SELECT') || (this.atOp('(') && this.looksQuery(1))) {
      const q = this.query();
      if (!q.body && (q.ctes.length || q.xmlns)) {
        // T-SQL: WITH ... INSERT/UPDATE/DELETE/MERGE — CTE'ler bu ifadeye aittir
        // Spark / Hive: WITH … FROM kaynak INSERT … [INSERT …]: ardışık eklemelerin hepsi aynı CTE'leri görür (yoksa CTE adı tablo sanılır)
        const p0 = this.post.length;
        const inner = this.atW('INSERT', 'UPDATE', 'DELETE', 'MERGE', 'FROM') ? this.statement() : null;
        if (inner) {
          for (const x of this.post.slice(p0)) if (x && x.kind === 'insert') { x.withCtes = q.ctes; x.sharedCtes = true; inner.sharedCtes = true; }
          inner.withCtes = q.ctes; inner.s = st.s; inner.line = st.line; return inner; }
        return this.span({ kind: 'select', query: q, target: null }, st);
      }
      const kind = q.into ? 'select_into' : 'select';
      return this.span({ kind, query: q, target: q.into || null }, st);
    }
    // PL/SQL / PL/pgSQL: FOR r IN (SELECT …) LOOP   ·   LOOP   ·   CURSOR c IS SELECT …
    // Denetim 2026-12-02: BigQuery / Snowflake / Databricks betikleri de: FOR r IN (SELECT …) DO · FOR r AS SELECT … DO … END FOR
    const SCRIPT_FOR = this.d === 'bigquery' || this.d === 'snowflake' || this.d === 'databricks';
    if (this.atW('FOR') && (this.d === 'oracle' || this.d === 'postgres' || SCRIPT_FOR) && this.isIdent(this.peek(1)) && (this.isW(this.peek(2), 'IN') || (SCRIPT_FOR && this.isW(this.peek(2), 'AS')))) {
      this.next(); this.plVars.add(this.next().v.toLowerCase().replace(TR_FOLD, trFold)); this.next(); this.eatW('REVERSE'); this.procNote(st);
      if (this.atOp('(') && this.looksQuery(1)) { this.next(); const q = this.query(); this.expectOp(')'); this.eatW('LOOP', 'DO'); return this.span({ kind: 'select', query: q, target: null, cursor: true }, st); }
      if (this.atW('SELECT', 'WITH')) { const q = this.query(); this.eatW('LOOP', 'DO'); return this.span({ kind: 'select', query: q, target: null, cursor: true }, st); }
      while (!this.eof() && !this.atW('LOOP', 'DO') && !this.atOp(';')) this.next(); this.eatW('LOOP', 'DO'); return null;
    }
    if (this.atW('LOOP') && this.d !== 'tsql') { this.next(); return null; }
    // PL/SQL: FORALL i IN 1..n <DML>  → ardından gelen DML ayrı ifade olarak okunur
    if (this.atW('FORALL') && this.d === 'oracle') { this.procNote(st); while (!this.eof() && !this.atW('INSERT', 'UPDATE', 'DELETE', 'MERGE') && !this.atOp(';')) this.next(); return null; }
    // PostgreSQL: DO $$ … $$  (anonim PL/pgSQL bloğu)
    if (this.atW('DO') && this.d === 'postgres' && this.peek(1) && this.peek(1).t === 'str' && this.peek(1).dollar) { this.next(); this.procNote(st); this.dollarBody(this.next()); this.skipStatement(); return null; }
    // Snowflake / Databricks: COPY INTO tablo FROM @asama | (SELECT … FROM @asama) → tabloya yazar; COPY INTO @asama | 'yol' FROM tablo | (sorgu) → tablodan okur
    if (this.atW('COPY') && this.isW(this.peek(1), 'INTO') && (this.d === 'snowflake' || this.d === 'databricks')) return this.copyInto(st);
    // PostgreSQL: COPY (SELECT …) TO …
    if (this.atW('COPY') && this.d === 'postgres' && this.atOp('(', 1) && this.looksQuery(2)) { this.next(); this.next(); const q = this.query(); this.expectOp(')'); this.skipStatement(); return this.span({ kind: 'select', query: q, target: null }, st); }
    if (this.atW('CURSOR') && (this.d === 'oracle' || this.d === 'postgres' || this.d === 'mysql')) {
      this.next(); this.ident(); if (this.atOp('(')) this.skipBalanced(); this.procNote(st);
      while (!this.eof() && !this.atW('IS', 'FOR') && !this.atOp(';')) this.next();
      this.eatW('IS', 'FOR');
      if (this.atW('SELECT', 'WITH') || (this.atOp('(') && this.looksQuery(1))) { const q = this.query(); return this.span({ kind: 'select', query: q, target: null, cursor: true }, st); }
      return this.skipStatement(st);
    }
    // T-SQL: DECLARE ad CURSOR [seçenekler] FOR SELECT …   ·   MySQL/PG: DECLARE ad CURSOR FOR …
    if (this.atW('DECLARE') && this.isIdent(this.peek(1)) && [2, 3, 4, 5].some(k => this.isW(this.peek(k), 'CURSOR'))) {
      while (!this.eof() && !this.atW('FOR') && !this.atOp(';')) this.next();
      if (this.eatW('FOR') && (this.atW('SELECT', 'WITH') || (this.atOp('(') && this.looksQuery(1)))) {
        const q = this.query();
        if (this.atW('FOR')) { while (!this.eof() && !this.atOp(';') && !(this.peek().t === 'word' && STMT_START.has(this.peek().u) && this.peek().u !== 'UPDATE')) this.next(); }
        return this.span({ kind: 'select', query: q, target: null, cursor: true }, st);
      }
      return this.skipStatement(st);
    }
    // BigQuery betiği: DECLARE a, b INT64 DEFAULT … — adlar betik değişkenidir, sütun değil
    // MySQL yordam değişkeni: DECLARE ay_basi, ay_sonu DATE — (CURSOR/HANDLER/CONDITION hariç)
    if (this.atW('DECLARE') && this.d === 'mysql' && !this.isW(this.peek(1), 'CONTINUE', 'EXIT', 'UNDO') && ![2, 3].some(k => this.isW(this.peek(k), 'CURSOR', 'CONDITION', 'HANDLER'))) {
      this.next();
      do { const t = this.peek(); if (t && t.t === 'word') { this.scriptVars.add(t.v.toLowerCase().replace(TR_FOLD, trFold)); this.next(); } } while (this.eatOp(','));
      return this.assigned(st, true);
    }
    if (this.atW('DECLARE') && (this.d === 'bigquery' || this.d === 'databricks')) {
      this.next(); this.procNote(st); if (this.d === 'databricks') { this.eatW('OR'); this.eatW('REPLACE'); this.eatW('VARIABLE'); }
      do { const t = this.peek(); if (t && t.t === 'word') { this.scriptVars.add(t.v.toLowerCase().replace(TR_FOLD, trFold)); this.next(); } } while (this.eatOp(','));
      return this.assigned(st, true);
    }
    // Oracle/PG blok başı: DECLARE (bildirimler ayrı ifadeler olarak okunup düşürülür)
    if (this.atW('DECLARE') && (this.d === 'oracle' || this.d === 'postgres') && !this.isW(this.peek(2), 'CURSOR')) { this.next(); this.procNote(st); return null; }
    if (this.atW('INSERT') && this.isW(this.peek(1), 'ALL', 'FIRST') && this.d === 'oracle') return this.insertMulti(st);
    // Snowflake / Databricks: INSERT [OVERWRITE] ALL|FIRST INTO … | WHEN … (27 Aralık 2026: hedef "all" diye yazılıyor, gerçek hedefler ve kaynak düşüyordu).
    // ALL ya da FIRST'ün ardından INTO ya da WHEN gelmiyorsa tablo adıdır (T-SQL: INSERT first SELECT …).
    { const o = this.atW('INSERT') && this.isW(this.peek(1), 'OVERWRITE') ? 2 : 1;
      if (this.atW('INSERT') && this.isW(this.peek(o), 'ALL', 'FIRST') && this.isW(this.peek(o + 1), 'INTO', 'WHEN')) { if (o === 2) this.next(); return this.insertMulti(st); } }
    // EXPLAIN [ANALYZE | (seçenek) | PLAN FOR …] SELECT …: planı istenen sorgu okunur
    if (this.atW('EXPLAIN')) {
      const save = this.i, last = this.lastEnd; this.next();
      for (let g = 0; g < 8 && !this.eof() && !this.atOp(';') && !this.atW('SELECT', 'INSERT', 'UPDATE', 'DELETE', 'MERGE', 'CREATE') && !(this.atW('WITH') && this.cteAhead()); g++) { if (this.atOp('(')) this.skipBalanced(); else this.next(); }
      if (this.atW('SELECT', 'WITH')) return null;
      this.i = save; this.lastEnd = last;
    }
    // GRANT ⏎ SELECT (a, b) ON t TO rol: yetki adları satır başında da yazılsa yeni ifade değildir
    if (this.atW('GRANT', 'REVOKE', 'DENY')) {
      let o = 1, d = 0;
      for (let t; o < 400 && (t = this.peek(o)); o++) { if (t.t === 'go' || (t.t === 'op' && t.v === ';')) { o = 400; break; } if (t.t === 'op') { if (t.v === '(') d++; else if (t.v === ')') d--; } else if (d === 0 && this.isW(t, 'ON', 'TO', 'FROM')) break; }
      if (o < 400 && this.isW(this.peek(o), 'ON', 'TO')) { this.i += o; this.skipStatement(); return this.span({ kind: 'other', keyword: st.u }, st); }
    }
    // TABLE ad: SELECT * FROM ad kısaltması (PostgreSQL, MySQL 8)
    if (this.atW('TABLE') && (this.isNameTok(this.peek(1)) || this.isW(this.peek(1), 'ONLY')) && !this.atOp('(', 2)) { const q = this.query(); return this.span({ kind: 'select', query: q, target: null }, st); }
    // Spark / Hive / DuckDB: FROM kaynak SELECT …  ·  FROM kaynak INSERT INTO h1 SELECT … [INSERT INTO h2 SELECT …]
    if (this.atW('FROM') && (this.isNameTok(this.peek(1)) || this.atOp('(', 1))) return this.fromFirst(st);
    if (this.atW('REPLACE') && this.isW(this.peek(1), 'TABLE') && this.d === 'databricks') return this.create(st); // Spark: REPLACE TABLE … = CREATE OR REPLACE TABLE …
    if (this.atW('INSERT', 'REPLACE') && !(this.peek(1) && this.peek(1).v === '(')) return this.insert(st);
    // UPDATE STATISTICS tablo: istatistik bakımı; yazan bir UPDATE değil (hedef "STATISTICS" adlı tablo sanılıyordu)
    if (this.d === 'tsql' && this.atW('UPDATE') && this.isW(this.peek(1), 'STATISTICS') && this.isNameTok(this.peek(2)) && !this.isW(this.peek(2), 'SET', 'WITH')) return this.skipStatement(st);
    if (this.atW('UPDATE')) return this.update(st);
    if (this.atW('DELETE')) return this.del(st);
    if (this.atW('MERGE') && this.d !== 'mysql' && this.d !== 'sqlite') return this.merge(st);
    if ((this.atW('ALTER') && this.isW(this.peek(1), 'TABLE')) || (this.atW('RENAME') && this.isW(this.peek(1), 'TABLE'))) { const x = this.tabloTasi(st); if (x) return x; }
    if (this.d === 'tsql' && this.atW('BULK') && this.isW(this.peek(1), 'INSERT')) { const x = this.dosyadan(st, 2); if (x) return x; }
    if (this.atW('COPY') && (this.d === 'postgres' || (this.d === 'tsql' && this.isW(this.peek(1), 'INTO')))) { const x = this.dosyadan(st, this.d === 'tsql' ? 2 : 1); if (x) return x; }
    if (this.d === 'postgres' && this.atW('UNLOAD') && this.atOp('(', 1) && this.peek(2) && this.peek(2).t === 'str') { // Redshift: UNLOAD ('SELECT …') TO 's3://…'
      this.next(); this.next(); const ic = (this.subScript(this.next(), { strict: true }) || []).filter(x => x.kind === 'select' && x.query); this.eatOp(')');
      const f = this.eatW('TO') ? this.peek() : null; this.skipStatement();
      if (ic.length) for (const it of ic[0].query.body.items || []) if (it.star) it.star.whole = true; // dosyaya dökülür: sütun sırası bir tabloyla eşleşmez
      if (ic.length && f && f.t === 'str') return this.span({ kind: 'insert', target: { name: f.v, parts: [f.v], s: f.s, end: f.e, line: f.line }, columns: null, query: ic[0].query, execProc: null, outputInto: null, islem: 'COPY' }, st);
      return this.span({ kind: 'other', keyword: 'UNLOAD' }, st);
    }
    if (this.atW('CREATE', 'ALTER')) return this.create(st);
    if (this.atW('IF', 'WHILE', 'ELSIF')) {
      // Koşuldaki alt sorgu da tablo okur: IF EXISTS (SELECT … FROM t) → t haritaya girer (27 Aralık 2026, t4-sorgu-03: sessizce düşüyordu)
      this.next(); this.procNote(st); const e = this.expr(), q = hasQuery(e) ? this.synth(st, [], e) : null; this.eatW('THEN', 'LOOP'); return q;
    }
    // T-SQL satır içi işlev: RETURNS TABLE AS RETURN (SELECT …) · skaler: RETURN (SELECT …) · PL/pgSQL: RETURN QUERY SELECT …
    if (this.atW('RETURN')) {
      const o = this.isW(this.peek(1), 'QUERY') ? 2 : 1;
      if (this.isW(this.peek(o), 'SELECT', 'WITH')) { this.next(); if (o === 2) this.next(); return null; }
      if (this.atOp('(', 1) && this.d !== 'oracle') { this.next(); this.procNote(st); const e = this.expr(); return hasQuery(e) ? (e.k === 'subq' ? this.span({ kind: 'select', query: e.query, target: null }, st) : this.synth(st, [e], null)) : null; }
    }
    if (this.plpgsql && this.atW('PERFORM')) { this.k[this.i] = { ...st, u: 'SELECT' }; return this.span({ kind: 'select', query: this.query(), target: null }, st); } // PERFORM … = sonucu atılan SELECT
    // Oracle: paket gövdesindeki ya da bildirimdeki PROCEDURE a (…) IS … BEGIN: başlık atlanır, gövdedeki ifadeler sırayla okunur
    if (this.d === 'oracle' && this.atW('PROCEDURE', 'FUNCTION') && this.isNameTok(this.peek(1))) {
      this.next(); this.objectName(); this.procNote(st);
      let depth = 0;
      while (!this.eof()) {
        const t = this.peek(), p = this.k[this.i - 1];
        if (depth <= 0 && ((t.t === 'op' && t.v === ';') || t.t === 'go')) break;
        if (depth === 1 && t.t === 'word' && p.t === 'op' && (p.v === '(' || p.v === ',')) this.scriptVars.add(t.v.toLowerCase().replace(TR_FOLD, trFold));
        if (t.t === 'op' && t.v === '(') depth++; else if (t.t === 'op' && t.v === ')') depth--;
        this.next();
        if (depth <= 0 && this.isW(t, 'IS', 'AS')) break;
      }
      return null;
    }
    // BigQuery: ASSERT koşul AS 'ileti' · EXPORT DATA OPTIONS (…) AS SELECT …
    if (this.d === 'bigquery' && this.atW('ASSERT')) { this.next(); const e = this.expr(); const q = hasQuery(e) ? this.synth(st, [], e) : null; this.skipStatement(); return q; }
    if (this.d === 'bigquery' && this.atW('EXPORT') && this.isW(this.peek(1), 'DATA')) { while (!this.eof() && !this.atW('AS') && !this.atOp(';')) { if (this.atOp('(')) this.skipBalanced(); else this.next(); } this.eatW('AS'); return null; }
    // Spark: CACHE [LAZY] TABLE ad [OPTIONS (…)] [AS] SELECT …
    if (this.d === 'databricks' && this.atW('CACHE') && this.isW(this.peek(1), 'TABLE', 'LAZY')) {
      const s0 = this.i; while (!this.eof() && !this.atOp(';') && !this.atW('SELECT', 'WITH')) this.next();
      if (this.atW('SELECT') || (this.atW('WITH') && this.cteAhead())) return null;
      this.i = s0;
    }
    if (this.atW('BEGIN')) { this.next(); const atomic = this.eatW('ATOMIC'); this.eatW('TRAN', 'TRANSACTION', 'TRY', 'CATCH', 'DISTRIBUTED', 'WORK'); this.eatW('TRANSACTION'); if (atomic && this.atW('WITH') && this.atOp('(', 1)) { this.next(); this.skipBalanced(); } return null; }
    // T-SQL'de END IF / END WHILE yoktur: END'den sonraki IF EXISTS (…) ya da WHILE (…) yeni bir koşuldur, sıradaki ifade olarak okunur
    if (this.d === 'tsql' && this.atW('END') && this.isW(this.peek(1), 'IF', 'WHILE') && this.peek(2) && !this.atOp(';', 2)) { this.next(); return null; }
    if (this.atW('END')) { this.next(); this.eatW('TRY', 'CATCH', 'IF', 'LOOP', 'WHILE', 'FOR', 'TRAN', 'TRANSACTION'); return null; }
    if (this.atW('ELSE')) { this.next(); return null; }
    if (this.atW('EXEC', 'EXECUTE')) {
      const t = this.peek(1);
      // Sabit metinli dinamik SQL içi okunur: EXEC('…') · EXEC sp_executesql N'…' · EXECUTE IMMEDIATE '…' · EXECUTE '…'
      let k = 1; if (this.isW(this.peek(1), 'IMMEDIATE')) k = 2;
      if (this.atOp('(', k)) k++;
      if (this.peek(k) && this.peek(k).t === 'word' && /^sp_executesql$/i.test(this.peek(k).v)) k++;
      const lit = this.peek(k), after = this.peek(k + 1);
      const constant = lit && lit.t === 'str' && !(after && after.t === 'op' && ['+', '||'].includes(after.v)) && this.subDepth < 3 && !lit.v.includes(ADYER);
      if (constant) {
        const inner = this.subScript(lit, { strict: true });
        // Metin hatasız okunduysa (yalnız DDL de olsa) bildirim gerekmez; tablo okuyan ifadeler haritaya eklenir
        if (inner) { this.skipStatement(st); this.post.push(...inner.map(x => Object.assign(x, { dynamic: true }))); return null; }
      }
      // EXEC @sonuc = dbo.yordam …: dönüş değeri alınan sıradan yordam çağrısıdır, dinamik SQL değildir (yordam adı değişkendeyse bilinmez, bildirilir)
      if (this.d === 'tsql' && t && t.t === 'param' && this.atOp('=', 2) && this.isNameTok(this.peek(3)) && !this.k.slice(this.i + 3, this.i + 10).some((x, n, L) => /^sp_executesql$/i.test(x.v) && !L.slice(0, n).some(q => q.t !== 'word' && q.t !== 'qid' && !(q.t === 'op' && q.v === '.')))) return this.skipStatement(st);
      const kur = this.assembled(this.i); // parça parça kurulan metin
      if (kur) { this.skipStatement(st); this.post.push(...kur.map(x => Object.assign(x, { dynamic: true }))); return null; }
      if (t && (t.t === 'str' || t.t === 'param' || (t.t === 'op' && t.v === '(') || (t.t === 'word' && /^(sp_executesql|IMMEDIATE)$/i.test(t.v))) || (this.dyn && this.dyn.dinamik(this.i))) this.issue('dynamicSql', st);
    }
    // T-SQL tablo değişkeni: DECLARE @t TABLE (sütun tür, …) → şemaya girer, sonraki SELECT'ler sütunlarını bilir
    if (this.atW('DECLARE') && this.d === 'tsql' && this.peek(1) && this.peek(1).t === 'param' && (this.isW(this.peek(2), 'TABLE') || (this.isW(this.peek(2), 'AS') && this.isW(this.peek(3), 'TABLE')))) {
      this.next(); const v = this.next().v; this.eatW('AS'); this.next();
      if (this.atOp('(')) { const defs = this.columnDefs(); return this.span({ kind: 'create_table', target: { name: v, parts: [v], tableVar: true }, defs, meta: defs.meta, keys: defs.keys, query: null }, st); }
      return this.skipStatement(st);
    }
    if (this.atW('DECLARE', 'SET') && this.d !== 'tsql' && this.d !== 'mysql' && !(this.d === 'oracle' && this.atW('SET'))) this.procNote(st); // Oracle'da SET, SQL*Plus ayarıdır
    if (this.atW('TRUNCATE') || (this.atW('DROP') && this.isW(this.peek(1), 'TABLE'))) {
      const kw = this.next().u; this.eatW('TABLE'); if (this.isW(this.peek(), 'IF')) { this.next(); this.eatW('EXISTS'); } this.eatW('ONLY');
      const objects = [];
      do { const o = this.objectName(); if (o) objects.push(o.name); } while (this.eatOp(','));
      // Noktalı virgülsüz betikte bir sonraki ifadeyi yutma: yalnız bu ifadenin devamı (CASCADE, WITH (PARTITIONS …)) atlanır
      const nx = this.peek();
      if (nx && nx.t !== 'go' && !(nx.t === 'op' && (nx.v === ';' || nx.v === ')')) && !(nx.t === 'word' && STMT_START.has(nx.u) && !(nx.u === 'WITH' && !this.cteAhead()))) this.skipStatement();
      return this.span({ kind: 'other', keyword: kw, objects }, st);
    }
    if (this.atW('DECLARE', 'SET')) return this.assigned(st);
    return this.skipStatement(st);
  }
  // Sorgu ifadesi olmayan yerdeki alt sorgular (IF / WHILE koşulu, SET / DECLARE ataması): SELECT @x = (…) ya da WHERE (…) gibi haritalanır
  synth(st, exprs, where) {
    const s = st.s, line = st.line, end = this.lastEnd;
    const items = exprs.map(e => ({ expr: e, alias: null, assignVar: true, s: e.s, end: e.end, line: e.line }));
    const body = { type: 'select', id: ++this.ids, items, from: [], where, groupBy: [], having: null, synth: true, s, end, line };
    return { kind: 'select', query: { type: 'query', ctes: [], body, orderBy: [], limit: null, s, end, line }, target: null, ...(where ? { cond: true } : {}), s, end, line };
  }
  // SET @x = (SELECT …) · DECLARE @x tür = (SELECT …), @y tür = … · DEFAULT (SELECT …). İçinde alt sorgu yoksa ifade eskisi gibi atlanır.
  // 27 Aralık 2026: alt sorgunun okuduğu tablo haritaya girmiyor, bildirilmiyordu. named: adlar okundu, imleç türde.
  assigned(st, named) {
    const at = this.i, last = this.lastEnd, n = this.issues.length, issueAt = this.issueAt;
    const skipped = this.skipStatement(st), end = this.i, stop = this.lastEnd;
    let sub = false; for (let j = at; j < end - 1 && !sub; j++) sub = this.k[j].t === 'op' && this.k[j].v === '(' && this.isW(this.k[j + 1], 'SELECT', 'WITH');
    if (!sub) return skipped;
    this.i = at; this.lastEnd = last;
    const decl = named || this.atW('DECLARE'), exprs = []; if (!named) this.next();
    do {
      for (let depth = 0; this.i < end; this.next()) {
        const t = this.peek(), op = t.t === 'op' ? t.v : '';
        if (depth === 0 && (op === ',' || ASSIGN_OPS.has(op) || (decl && this.isW(t, 'DEFAULT')))) break;
        if (op === '(') depth++; else if (op === ')') depth--;
      }
      if (this.i < end && !this.atOp(',')) { this.next(); exprs.push(this.expr()); }
    } while (this.eatOp(','));
    const kept = exprs.filter(hasQuery);
    if (kept.length) return this.synth(st, kept, null);
    this.i = end; this.lastEnd = stop; this.issues.length = n; this.issueAt = issueAt; return skipped;
  }
  procNote(tok) { if (!this.procNoted) { this.procNoted = true; this.issue('procedural', tok); } }

  // ((SELECT …) - x): dış parantez sorguyu değil ifadeyi sarar. İç parantezin ardından ifade işleci ya da virgül geliyorsa böyledir.
  wrapsExpr() {
    let j = 0, d = 0;
    for (; j < 200000; j++) { const t = this.peek(j); if (!t) return false; if (t.t !== 'op') continue; if (t.v === '(') d++; else if (t.v === ')' && --d === 0) break; }
    const t = this.peek(j + 1);
    return !!t && (t.t === 'op' ? ![')', ';', '('].includes(t.v) : this.isW(t, 'IS', 'IN', 'NOT', 'BETWEEN', 'LIKE', 'AND', 'OR', 'DIV', 'MOD', 'COLLATE', 'AT'));
  }
  wrapsJoin() {
    let j = 1, d = 0;
    for (; j < 200000; j++) { const t = this.peek(j); if (!t) return false; if (t.t !== 'op') continue; if (t.v === '(') d++; else if (t.v === ')' && --d === 0) break; }
    const t = this.peek(j + 1);
    return this.isIdent(t) || this.isW(t, 'AS', 'JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'CROSS', 'NATURAL', 'OUTER');
  }
  looksQuery(o) { let j = o; while (this.atOp('(', j)) j++; return this.isW(this.peek(j), 'SELECT', 'WITH', 'VALUES') || this.fromCmd(j) || this.tableCmd(j); }
  fromCmd(j) { return (this.d === 'bigquery' || this.d === 'databricks') && this.isW(this.peek(j), 'FROM') && (this.isNameTok(this.peek(j + 1)) || this.atOp('(', j + 1)); } // (FROM t |> …)
  // PostgreSQL / MySQL 8: TABLE ad, SELECT * FROM ad kısaltmasıdır ve sorgu yazılabilen her yerde geçer
  tableCmd(j) { return (this.d === 'postgres' || this.d === 'mysql') && this.isW(this.peek(j), 'TABLE') && (this.isNameTok(this.peek(j + 1)) || this.isW(this.peek(j + 1), 'ONLY')) && !this.atOp('(', j + 2); }

  // WITH bir CTE başlatıyor mu? (WITH ad AS ( / WITH ad (sütunlar) AS / WITH RECURSIVE) — WITH (seçenek), WITH CHANGE_TRACKING… değil
  cteAhead() {
    const a = this.peek(1), b = this.peek(2);
    if (this.isW(a, 'RECURSIVE')) return true;
    if (!a || !(a.t === 'word' || a.t === 'qid')) return false;
    if (this.isW(b, 'AS')) return true;
    if (!b || b.t !== 'op' || b.v !== '(') return false;
    let d = 0, j = 2; for (; ; j++) { const t = this.peek(j); if (!t) return true; if (t.t === 'op' && t.v === '(') d++; else if (t.t === 'op' && t.v === ')' && --d === 0) break; } // WITH CHECK (…), WITH SERDEPROPERTIES (…): ardından AS gelmiyorsa CTE değildir
    return this.isW(this.peek(j + 1), 'AS');
  }
  // upsert: INSERT'in çakışma yan tümcesi atlanıyor; satır başına düşen UPDATE, SET, REPLACE( ve CASE'in ELSE / END'i yeni ifade değildir
  skipStatement(st, upsert) {
    st = st || this.peek();
    let kase = 0;
    const inUpsert = t => { const p = this.k[this.i - 1];
      return (t.u === 'UPDATE' && this.isW(p, 'DO', 'KEY')) || (t.u === 'SET' && this.isW(p, 'UPDATE')) || (t.u === 'REPLACE' && this.atOp('(', 1)) || (kase > 0 && (t.u === 'ELSE' || t.u === 'END')); };
    const first = this.peek();
    let depth = 0, prevLine = first ? first.line : 0, n = 0;
    while (!this.eof()) {
      const t = this.peek();
      if (t.t === 'op' && t.v === '(') depth++;
      else if (t.t === 'op' && t.v === ')') { if (depth === 0 && n > 0) break; depth = Math.max(0, depth - 1); }
      if (depth === 0 && ((t.t === 'op' && t.v === ';') || t.t === 'go')) break;
      if (depth === 0 && n > 0 && t.t === 'word' && STMT_START.has(t.u) && t.line > prevLine && !(t.u === 'UPDATE' && this.isW(this.peek(1), 'INDEXES', 'GLOBAL')) && !(this.k[t.i - 1].t === 'op' && this.k[t.i - 1].v === ',') && !(t.u === 'WITH' && !this.cteAhead()) && !(t.u === 'MERGE' && this.isW(this.peek(1), 'RANGE', 'PARTITIONS', 'SUBPARTITIONS')) && !(upsert && inUpsert(t)) && !(kase > 0 && (t.u === 'ELSE' || t.u === 'END'))) break;
      if (t.t === 'word') { if (t.u === 'CASE') kase++; else if (t.u === 'END' && kase) kase--; }
      prevLine = t.line; this.next(); n++;
    }
    const keyword = first && first.t === 'word' ? first.u : (first ? first.v : '');
    return this.span({ kind: 'other', keyword }, st);
  }

  // --- ad ---
  // Databricks işlem hattı / iş parametresi: ${katalog}.satis.siparis ve {{sema}}.tablo
  tplParam(t) { return this.d === 'databricks' && !!t && t.t === 'param' && /^(\$\{|\{\{)/.test(t.v); }
  // BigQuery: tırnaksız tireli proje adı (sirket-veri.satis.siparis). Yalnız tablo adı beklenen yerde ve arada boşluk yoksa; ifadede "-" çıkarmadır.
  dashName(parts) {
    if (this.d !== 'bigquery') return;
    for (;;) {
      const a = this.peek(), b = this.peek(1);
      if (!(a && b && a.t === 'op' && a.v === '-' && a.s === this.lastEnd && b.s === a.e && (b.t === 'word' || b.t === 'num'))) return;
      this.next(); this.next();
      const p = b.v.split('.'); parts[parts.length - 1] += '-' + p[0]; for (const x of p.slice(1)) if (x) parts.push(x);
      // "12.veri" tek belirteç (sayı) okunduysa noktanın ardındaki sözcük bitişik gelir
      const c = this.peek(); if (b.t === 'num' && /\.$/.test(b.v) && c && c.t === 'word' && c.s === this.lastEnd) { this.next(); parts.push(c.v); }
    }
  }
  objectName(table) {
    const st = this.peek(); const parts = [];
    const take = () => {
      const t = this.peek();
      if (this.isNameTok(t)) { this.next(); if (t.t === 'qid' && t.bq && t.v.includes('.')) parts.push(...t.v.split('.').map(x => x.trim())); else parts.push(t.v); return true; }
      if (t && t.t === 'param' && this.d === 'oracle' && t.v[0] === '&') { // &sema..tablo, &on_ek._tablo
        this.next(); let v = t.v; const y = this.peek(); if (y && y.t === 'word' && y.s === t.e) { this.next(); v += y.v; } parts.push(v); return true;
      }
      if (t && t.t === 'param' && this.d === 'postgres' && t.v[0] === ':' && table) { this.next(); parts.push(t.v); return true; } // psql: FROM :sema.tablo
      if (t && t.t === 'param' && (this.d === 'tsql' || this.tplParam(t) || (table && (this.d === 'snowflake' ? /^\$[A-Za-z_]/.test(t.v) : t.v[0] === '@') && this.atOp('.', 1)))) { this.next(); parts.push(t.v); return true; }
      return false;
    };
    let sabit = false;
    // Snowflake / Databricks: IDENTIFIER('vt.sema.tablo') sabit metinse tablo adıdır; değişken ya da ifadeyse hangi tablo olduğu bilinmez
    if (table && (this.d === 'snowflake' || this.d === 'databricks') && this.isW(st, 'IDENTIFIER') && this.atOp('(', 1)) {
      const lit = this.peek(2);
      if (lit && lit.t === 'str' && this.atOp(')', 3)) { this.next(); this.next(); this.next(); this.next(); parts.push(...String(lit.v).split('.').map(x => x.replace(/^"|"$/g, ''))); sabit = true; }
      else {
      this.next(); const p0 = this.peek(); this.skipBalanced();
      const text = this.sql.slice(st.s, this.lastEnd).replace(/\s+/g, ' ');
      this.issue('dynamicTable', p0, text); parts.push(text);
      return this.span({ parts, name: text, dynamicName: true }, st); }
    }
    if (!sabit && !take()) return null;
    if (table) this.dashName(parts);
    while (this.atOp('.') && (this.isNameTok(this.peek(1)) || this.atOp('.', 1) || this.tplParam(this.peek(1)))) {
      this.next();
      if (this.atOp('.')) { parts.push(''); continue; }
      if (!take()) break;
      if (table) this.dashName(parts);
    }
    // Oracle veritabanı bağı: tablo@bag
    const t = this.peek();
    if (t && t.t === 'param' && t.v.startsWith('@') && t.s === this.lastEnd) this.next();
    return this.span({ parts, name: parts.filter(Boolean).join('.') }, st);
  }
  ident() { const t = this.peek(); if (this.isNameTok(t)) { this.next(); return t.v; } return null; }
  // Takma ad gibi duran ama ardından geleni başlatan sözcükler: stok ASOF JOIN …, a DIRECTED JOIN b, t FORCE INDEX (…), x BULK COLLECT INTO …
  notAlias(t) {
    if (t.t !== 'word') return false;
    const n = this.k[t.i + 1], n2 = this.k[t.i + 2];
    if (t.u === 'ARRAY' || t.u === 'ASOF' || t.u === 'DIRECTED' || t.u === 'SEMI' || t.u === 'ANTI') return this.isW(n, 'JOIN');
    if (t.u === 'FORCE' || t.u === 'IGNORE') return this.isW(n, 'INDEX', 'KEY') && !!n2 && (n2.v === '(' || n2.u === 'FOR');
    if (t.u === 'INDEXED') return this.d === 'sqlite' && this.isW(n, 'BY');
    if (t.u === 'AT' || t.u === 'BEFORE' || t.u === 'CHANGES') return this.d === 'snowflake' && !!n && n.v === '(';
    if (this.d === 'tsql' && TSQL_NO_ALIAS.has(t.u)) return true;
    if (t.u === 'MODEL') return this.modelAhead(t);
    if (t.u === 'BULK') return this.isW(n, 'COLLECT');
    if (t.u === 'BIN') return this.d === 'databricks' && this.isW(n, 'BY');
    if (t.u === 'WATERMARK') return this.d === 'databricks' && !!n2 && this.isW(n2, 'DELAY');
    if (this.d === 'oracle' && SLASH_CMD.has(t.u) && this.k[t.i - 1] && this.k[t.i - 1].line < t.line && n && n.line === t.line && ['word', 'num', 'param', 'str'].includes(n.t) && !(n.t === 'word' && (CLAUSE_STOP.has(n.u) || n.u === 'WHERE' || n.u === 'PARTITION'))) return true; // FROM dual ⏎ SPOOL dosya
    if (this.d === 'oracle' && t.u === 'PARTITION') return this.isW(n, 'BY');
    if (this.d === 'oracle' && t.u === 'LOG') return this.isW(n, 'ERRORS');
    if (t.u === 'DISTRIBUTE' || t.u === 'CLUSTER' || t.u === 'SORT') return this.d === 'databricks' && this.isW(n, 'BY'); // Spark: FROM t CLUSTER BY x
    if (t.u === 'LOCK') return this.d === 'mysql' && this.isW(n, 'IN') && this.isW(n2, 'SHARE');
    if (t.u === 'MATCH_CONDITION') return !!n && n.v === '(';
    return false;
  }
  aliasOpt(allowStr) {
    this.aliasAt = null; // son okunan takma adın metindeki yeri
    const take = t => { this.next(); this.aliasAt = { s: t.s, end: t.e }; return t.v; };
    if (this.eatW('AS')) { const t = this.peek(); if (this.isNameTok(t) || (t && t.t === 'str') || (t && t.t === 'param' && /^:[A-Za-z_]/.test(t.v))) return take(t); return null; } // AS :ad: okunamayan ad FROM'u düşürmesin
    const t = this.peek();
    if (this.isIdent(t) && !this.notAlias(t)) return take(t);
    if (allowStr && t && t.t === 'str' && ['tsql', 'mysql', 'sqlite'].includes(this.d)) return take(t); // SELECT s.b 'Soyad'
    return null;
  }
  // AS x(a, b) ya da türleriyle AS x("a" integer, b DECIMAL(12,4))
  colDefNames() { const out = []; if (!this.eatOp('(')) return out; while (!this.eof() && !this.atOp(')') && !this.atOp(';')) { const n = this.ident(); if (n) out.push(n); else this.next(); while (!this.eof() && !this.atOp(',') && !this.atOp(')') && !this.atOp(';')) { if (this.atOp('(') || this.atOp('[')) this.skipBalanced(); else this.next(); } this.eatOp(','); } this.expectOp(')'); return out; }
  // SET a = DEFAULT: sütunun varsayılan değeri; DEFAULT adlı bir sütun değildir. DEFAULT(a) (MySQL) ve t.default ifade olarak okunur
  varsayilan() { return this.atW('DEFAULT') && !this.atOp('(', 1) && !this.atOp('.', 1) ? this.span({ k: 'lit', lt: 'null' }, this.next()) : null; }
  nameList() { const out = []; if (!this.eatOp('(')) return out; while (!this.eof() && !this.atOp(')')) { const n = this.ident(); if (n) out.push(n); else this.next(); this.eatOp(','); } this.expectOp(')'); return out; }

  // --- INSERT / UPDATE / DELETE / CREATE ---
  // Spark / Hive: FROM kaynak ardından bir ya da çok INSERT … SELECT, ya da doğrudan SELECT. Kaynak her SELECT'in FROM'u olur.
  fromFirst(st) {
    this.next(); const from = this.fromList(); const out = [];
    if (this.atBoru()) { const q = { type: 'query', ctes: [], body: this.span({ type: 'select', id: ++this.ids, items: [{ star: { q: null, whole: true }, expr: { k: 'star', q: null } }], from, where: null, groupBy: [], having: null, boruAcik: true }, st), orderBy: [], limit: null, recursive: false, s: st.s, line: st.line }; this.boru(q); return this.span({ kind: 'select', query: this.span(q, st), target: null }, st); }
    if (this.atW('SELECT')) { this.pendingFrom = from; const q = this.query(); this.pendingFrom = null; return this.span({ kind: q.into ? 'select_into' : 'select', query: q, target: q.into || null }, st); }
    while (this.atW('INSERT')) { const s0 = this.peek(); const x = this.insert(s0, from); if (!x) break; out.push(x); }
    if (!out.length) {
      // Tek başına FROM kaynak (BigQuery, Databricks: SELECT * FROM kaynak) ya da ardından okunmayan bir yazım (boru işleci |> …):
      // kaynak tablolar haritaya girer; devamı okunamadıysa ya da lehçede böyle bir yazım yoksa bildirilir.
      const t = this.peek(), bitti = !t || t.t === 'go' || (t.t === 'op' && (t.v === ';' || t.v === ')')) || (t.t === 'word' && STMT_START.has(t.u) && t.line > st.line);
      if (!bitti) { this.issue('unsupported', t, t.t === 'op' && t.v.startsWith('|') ? '|>' : 'FROM'); this.skipStatement(); }
      else if (this.d !== 'bigquery' && this.d !== 'databricks') this.issue('unsupported', st, 'FROM');
      const body = this.span({ type: 'select', id: ++this.ids, items: [{ star: { q: null }, expr: { k: 'star' } }], from, where: null, groupBy: [], having: null }, st);
      return this.span({ kind: 'select', query: this.span({ type: 'query', ctes: [], body, orderBy: [], limit: null }, st), target: null }, st);
    }
    this.post.push(...out.slice(1)); out[0].s = st.s; out[0].line = st.line;
    return out[0];
  }
  copyInto(st) {
    this.next(); this.next();
    const t = this.peek(), yol = !!t && (t.t === 'param' || t.t === 'str');
    let target = null, columns = null, query = null;
    if (yol) this.next(); else target = this.objectName(true);
    const yer = yol ? this.span({ name: t.v, parts: [t.v] }, t) : null; // dosya ya da aşama: verinin gittiği yer haritada hedef olarak görünür
    if (!yol && !target) return this.skipStatement(st);
    if (this.atOp('(') && !this.looksQuery(1)) columns = this.nameList();
    if (this.eatW('FROM')) {
      if (this.atOp('(') && this.looksQuery(1)) { this.next(); this.inCopy = true; query = this.query(); this.inCopy = false; this.expectOp(')'); }
      else if (yol || this.isNameTok(this.peek()) ? this.isNameTok(this.peek()) : this.peek() && (this.peek().t === 'str' || this.peek().t === 'param')) { // tablo · dosya ya da aşama
        const f0 = this.peek(), src = this.isNameTok(f0) ? this.objectName(true) : (this.next(), { name: f0.v, parts: [f0.v], tableVar: true });
        const body = this.span({ type: 'select', id: ++this.ids, items: [{ star: { q: null, whole: true }, expr: { k: 'star' } }], from: [{ type: 'table', ...src, alias: null }], where: null, groupBy: [], having: null }, f0);
        query = this.span({ type: 'query', ctes: [], body, orderBy: [], limit: null }, f0);
      }
    }
    this.skipStatement();
    if (yol) return query ? this.span({ kind: 'insert', target: yer, columns: null, query, execProc: null, outputInto: null, islem: 'COPY' }, st) : this.span({ kind: 'other', keyword: 'COPY' }, st);
    return this.span({ kind: 'insert', target, columns, query, execProc: null, outputInto: null, islem: 'COPY' }, st);
  }
  // Satırları olduğu gibi taşıyan komut (dosyadan yükleme, yeniden adlandırma, bölüm takası): hedef ← kaynak.*
  tasi(st, hedef, kaynak, islem, columns = null) {
    const body = this.span({ type: 'select', id: ++this.ids, items: [{ star: { q: null, whole: true }, expr: { k: 'star', q: null } }], from: [{ type: 'table', ...kaynak, alias: null }], where: null, groupBy: [], having: null }, st);
    return this.span({ kind: 'insert', target: hedef, columns, query: this.span({ type: 'query', ctes: [], body, orderBy: [], limit: null }, st), execProc: null, outputInto: null, islem }, st);
  }
  // Redshift / PostgreSQL: COPY t [(a, b)] FROM 'yol' · Synapse: COPY INTO t [(…)] FROM 'adres' · SQL Server: BULK INSERT t FROM 'dosya'
  dosyadan(st, n) {
    const i0 = this.i, e0 = this.lastEnd; for (let k = 0; k < n; k++) this.next();
    const hedef = this.objectName(true), cols = hedef && this.atOp('(') ? this.nameList() : null, f = hedef && this.eatW('FROM') ? this.peek() : null;
    if (hedef && !f && this.d === 'postgres' && this.eatW('TO') && this.peek() && this.peek().t === 'str') { // PostgreSQL: COPY t TO 'dosya'
      const y = this.next(); this.skipStatement(); return this.tasi(st, { name: y.v, parts: [y.v], s: y.s, end: y.e, line: y.line }, hedef, 'COPY');
    }
    if (!f || f.t !== 'str') { this.i = i0; this.lastEnd = e0; return null; }
    this.next(); this.skipStatement(); return this.tasi(st, hedef, { name: f.v, parts: [f.v], tableVar: true, s: f.s, end: f.e, line: f.line }, 'COPY', cols);
  }
  // ALTER TABLE a RENAME TO b · a SWAP WITH b · a EXCHANGE PARTITION (…) WITH TABLE b · a SWITCH [PARTITION n] TO b · RENAME TABLE a TO b, c TO d
  tabloTasi(st) {
    const i0 = this.i, e0 = this.lastEnd, geri = () => { this.i = i0; this.lastEnd = e0; return null; }, son = x => { this.skipStatement(); return x; };
    if (this.atW('RENAME')) {
      this.next(); if (!this.eatW('TABLE')) return geri(); const out = [];
      do { const a = this.objectName(true); if (!a || !this.eatW('TO')) return geri(); const b = this.objectName(true); if (!b) return geri(); out.push(this.tasi(st, b, a, 'RENAME')); } while (this.eatOp(','));
      this.post.push(...out.slice(1)); return son(out[0]);
    }
    this.next(); this.next(); if (this.atW('IF')) { this.next(); this.eatW('EXISTS'); } this.eatW('ONLY');
    const a = this.objectName(true); if (!a || this.atOp('(')) return geri(); // IDENTIFIER('a' || 'b'): ad çalışırken kurulur
    if (this.atW('RENAME')) { // sütun ya da kısıt adı değişiyorsa tablo taşınmaz
      this.next(); if (!this.eatW('TO', 'AS')) { if (this.d !== 'mysql' || !this.isNameTok(this.peek()) || this.atW('COLUMN', 'INDEX', 'KEY', 'CONSTRAINT')) return geri(); }
      const b = this.objectName(true); if (!b || this.atOp('(')) return geri();
      if (b.parts.length === 1 && a.parts.length > 1) { b.parts = [...a.parts.slice(0, -1), b.parts[0]]; b.name = b.parts.join('.'); } // ALTER TABLE s.a RENAME TO b: yeni ad aynı şemadadır
      return son(this.tasi(st, b, a, 'RENAME'));
    }
    if (this.atW('SWAP') && this.isW(this.peek(1), 'WITH')) { this.next(); this.next(); const b = this.objectName(true); if (!b) return geri(); this.post.push(this.tasi(st, b, { ...a, eskiHal: true }, 'SWAP')); return son(this.tasi(st, a, b, 'SWAP')); } // ikisi aynı anda yer değiştirir: ikinci yön ilkinin sonucunu okumaz
    if (this.atW('EXCHANGE')) { while (!this.eof() && !this.atOp(';') && !this.atW('WITH')) { if (this.atOp('(')) this.skipBalanced(); else this.next(); } if (!this.eatW('WITH') || !this.eatW('TABLE')) return geri(); const b = this.objectName(true); return b ? son(this.tasi(st, a, b, 'SWITCH')) : geri(); }
    if (this.atW('SWITCH')) { while (!this.eof() && !this.atOp(';') && !this.atW('TO') && this.peek().t !== 'go') { if (this.atOp('(')) this.skipBalanced(); else this.next(); } if (!this.eatW('TO')) return geri(); const b = this.objectName(true); return b ? son(this.tasi(st, b, a, 'SWITCH')) : geri(); }
    return geri();
  }
  insert(st, from) {
    this.next();
    if (this.atW('ALL', 'FIRST') && this.d === 'oracle') { this.issue('unsupported', st, 'INSERT ALL'); return this.skipStatement(st); }
    const kw0 = st.u;
    if (this.atW('TOP') && this.atOp('(', 1)) { this.next(); this.skipBalanced(); this.eatW('PERCENT'); } // T-SQL: INSERT TOP (10) [PERCENT] INTO …
    if (this.d === 'mysql') this.eatW('LOW_PRIORITY', 'DELAYED', 'HIGH_PRIORITY');
    if (this.atW('WITH') && this.isW(this.peek(1), 'SCHEMA') && this.isW(this.peek(2), 'EVOLUTION')) { this.next(); this.next(); this.next(); } // Databricks
    this.eatW('IGNORE', 'OR'); this.eatW('REPLACE', 'IGNORE', 'ROLLBACK', 'ABORT', 'FAIL'); const over = this.eatW('INTO', 'OVERWRITE');
    if (over && over.u === 'OVERWRITE') this.eatW('INTO'); // Snowflake: INSERT OVERWRITE INTO hedef
    let target;
    if (over && over.u === 'OVERWRITE' && (this.atW('DIRECTORY') || (this.atW('LOCAL') && this.isW(this.peek(1), 'DIRECTORY')))) {
      // Spark: INSERT OVERWRITE [LOCAL] DIRECTORY 'yol' [USING|STORED AS|ROW FORMAT …] SELECT … → hedef bir klasördür
      this.eatW('LOCAL'); const d0 = this.next(), p = this.peek();
      const path = p && p.t === 'str' ? this.next().v : 'directory'; target = this.span({ parts: [path], name: path }, d0);
      while (!this.eof() && !this.atW('SELECT', 'WITH', 'VALUES') && !this.atOp(';')) { if (this.atOp('(')) this.skipBalanced(); else this.next(); }
    } else { this.eatW('TABLE'); target = this.objectName(true); }
    // Ad okunamadıysa bu bir ekleme değildir (RESTORE … WITH REPLACE, MERGE içinden kalan INSERT *): eskisi gibi atlanır
    let viewCols = null;
    if (!target && over && this.atOp('(')) {
      // Oracle: INSERT INTO (SELECT id, ad FROM musteri) SELECT … : satırlar alt sorgunun tablosuna yazılır (27 Aralık 2026: kaynak tablo sessizce düşüyordu).
      // Alt sorgu birden çok tablo okuyorsa ya da lehçede bu yazım yoksa hangi tabloya yazıldığı bilinmez: söylenir, okunan tablolar yine haritaya girer.
      const p0 = this.peek(); let v = null;
      if (this.looksQuery(1)) {
        const save = this.i, last = this.lastEnd, n = this.issues.length, at = this.issueAt;
        this.next(); const q = this.query(); if (this.atW('WITH')) while (!this.eof() && !this.atOp(')') && !this.atOp(';')) this.next(); // WITH CHECK OPTION
        const b = q.body, f = b && b.type === 'select' && b.from.length === 1 && b.from[0].type === 'table' ? b.from[0] : null;
        if (this.d === 'oracle' && this.eatOp(')') && f && !q.ctes.length && this.issues.length === n) { v = { f, b }; if (b.where && hasQuery(b.where)) this.post.push(this.synth(p0, [], b.where)); }
        else { this.i = save; this.lastEnd = last; this.issues.length = n; this.issueAt = at; }
      }
      if (v) {
        target = { parts: v.f.parts, name: v.f.name, s: v.f.s, end: v.f.end, line: v.f.line };
        if (v.b.items.every(x => x.expr && x.expr.k === 'col')) viewCols = v.b.items.map(x => x.expr.parts[x.expr.parts.length - 1]);
      } else {
        this.issue('unsupported', p0, 'INSERT INTO ('); this.skipBalanced();
        if (this.atW('SELECT', 'WITH') || (this.atOp('(') && this.looksQuery(1))) return this.span({ kind: 'select', query: this.query(), target: null }, st);
      }
    }
    if (!target) return this.skipStatement(st);
    if (this.atW('AS') && this.isNameTok(this.peek(1)) && this.d !== 'tsql') { this.next(); this.next(); } // PostgreSQL, SQLite, Databricks: INSERT INTO hedef AS takma_ad
    if (this.d === 'oracle' && !this.atW('PARTITION', 'SUBPARTITION') && this.isIdent(this.peek()) && (this.isW(this.peek(1), 'SELECT', 'WITH', 'VALUES') || this.atOp('(', 1))) this.next(); // Oracle: INSERT INTO hedef t1 SELECT …
    if (this.d === 'tsql' && this.atW('WITH') && this.atOp('(', 1)) { this.next(); this.skipBalanced(); } // T-SQL: INSERT INTO hedef WITH (TABLOCK) (sütunlar) SELECT …
    let columns = viewCols;
    // Hedefin ardından gelen seçenekler (Spark, MySQL): PARTITION (gun = '…'), IF NOT EXISTS, BY NAME, REPLACE WHERE koşul, REPLACE USING (…)
    const opts = () => { for (let g = 0; g < 6; g++) {
      if (this.atW('PARTITION') && this.atOp('(', 1)) { this.next(); this.skipBalanced(); }
      else if (this.atW('IF') && this.isW(this.peek(1), 'NOT')) { this.next(); this.next(); this.eatW('EXISTS'); }
      else if (this.atW('BY') && this.isW(this.peek(1), 'NAME')) { this.next(); this.next(); }
      else if (this.atW('REPLACE') && this.isW(this.peek(1), 'WHERE')) { this.next(); this.next(); this.expr(); }
      else if (this.atW('REPLACE') && this.isW(this.peek(1), 'USING')) { this.next(); this.next(); this.skipBalanced(); }
      else if (this.atW('REPLACE') && this.isW(this.peek(1), 'ON')) { this.next(); this.next(); while (!this.eof() && !this.atW('SELECT', 'WITH', 'VALUES', 'TABLE') && !(this.atOp('(') && this.looksQuery(1)) && !this.atOp(';')) { if (this.atOp('(')) this.skipBalanced(); else this.next(); } } // Databricks: REPLACE ON koşul (koşulun ardından parantezli sorgu gelebilir)
      else if (this.atW('OVERRIDING') && this.isW(this.peek(1), 'SYSTEM', 'USER')) { this.next(); this.next(); this.eatW('VALUE'); } // PostgreSQL
      else break;
    } };
    opts();
    if (this.atOp('(') && !this.looksQuery(1)) { columns = this.nameList(); opts(); }
    const outputInto = this.outputClause();
    let query = null, execProc = null, dynamicSource = false, kurulu = null;
    let noSource = false;
    if (from && this.atW('SELECT')) { this.pendingFrom = from; query = this.query(); this.pendingFrom = null; }
    else if (this.atW('WITH', 'SELECT') || (this.atOp('(') && this.looksQuery(1))) query = this.query();
    else if (this.atW('VALUES') || (this.atW('VALUE') && this.atOp('(', 1) && this.d === 'mysql')) query = { type: 'query', ctes: [], body: this.values(), orderBy: [], limit: null };
    // Spark: INSERT INTO hedef TABLE kaynak  ·  INSERT INTO hedef FROM kaynak SELECT …
    else if (this.atW('TABLE') && this.isNameTok(this.peek(1))) query = this.query();
    else if (this.atW('FROM') && (this.isNameTok(this.peek(1)) || this.atOp('(', 1))) {
      const f0 = this.next(); const fl = this.fromList();
      if (this.atW('SELECT')) { this.pendingFrom = fl; query = this.query(); this.pendingFrom = null; } else { this.issue('unsupported', f0, 'INSERT … FROM'); this.skipStatement(); }
    }
    else if (this.atW('EXEC', 'EXECUTE')) {
      const execAt = this.i; this.next();
      if (this.peek() && this.peek().t === 'param' && this.atOp('=', 1)) { this.next(); this.next(); }
      // INSERT … EXEC('…') / EXEC sp_executesql N'…': metin okunabiliyorsa satırların kaynağı odur
      let k = 0;
      if (this.atOp('(')) k = 1;
      else if (this.peek() && this.peek().t === 'word' && /^sp_executesql$/i.test(this.peek().v)) k = 1;
      const lit = k ? this.peek(k) : null;
      const after = k ? this.peek(k + 1) : null;
      if (lit && lit.t === 'str' && !(after && after.t === 'op' && ['+', '||'].includes(after.v)) && this.subDepth < 3 && !lit.v.includes(ADYER)) {
        const inner = this.subScript(lit, { strict: true });
        const q = inner && inner.filter(x => x.kind !== 'other');
        if (q && q.length === 1 && q[0].kind === 'select' && q[0].query && !q[0].query.into) { query = q[0].query; dynamicSource = true; }
      }
      if (!query) {
        const q = (this.assembled(execAt, st.i, true) || []).filter(x => x.kind !== 'other');
        if (q.length) { query = q[0].query; dynamicSource = true; kurulu = q[0].assembled; }
        // Öteki IF dallarındaki metinler: aynı hedefe ayrı bir ekleme olarak haritaya girer
        for (const x of q.slice(1)) this.post.push({ kind: 'insert', target: { ...target }, columns, query: x.query, dynamic: true, assembled: x.assembled, s: st.s, end: x.query.end, line: st.line });
      }
      if (!query) {
        if (this.peek() && this.peek().t === 'word' && /^sp_executesql$/i.test(this.peek().v) || this.atOp('(')) this.issue('dynamicSql', st);
        else if (this.isNameTok(this.peek())) execProc = this.objectName();
      }
      this.skipStatement();
    }
    else if (this.atW('DEFAULT')) { this.next(); this.eatW('VALUES'); }
    else if (this.atW('SET') && this.d === 'mysql') { // INSERT … SET a = 1, b = (SELECT …)
      const s0 = this.next(), items = []; columns = [];
      do { const c = this.objectName(); if (!c || !(this.eatOp('=') || this.eatOp(':='))) break; columns.push(c.parts[c.parts.length - 1]); const e = this.expr(); items.push({ expr: e, alias: null, s: e.s, end: e.end, line: e.line }); } while (this.eatOp(','));
      const body = this.span({ type: 'select', id: ++this.ids, items, from: [], where: null, groupBy: [], having: null }, s0);
      query = this.span({ type: 'query', ctes: [], body, orderBy: [], limit: null }, s0);
    }
    else noSource = true;
    // Genel güvence (K5): INSERT tanındı ama satırların kaynağı okunamadı. Hedef haritada kalır, kaynağın okunamadığı söylenir; kalan parça atlanır.
    if (noSource && (kw0 === 'INSERT' || this.d === 'mysql' || this.d === 'sqlite')) { // REPLACE başka lehçelerde ekleme olmayabilir (REPLACE USING …)
      const t = this.peek();
      if (t && t.t !== 'go' && !(t.t === 'op' && (t.v === ';' || t.v === ')')) && !(t.t === 'word' && STMT_START.has(t.u) && t.line > st.line)) { this.issue('unsupported', t, 'INSERT'); this.skipStatement(); }
    }
    if (this.d === 'tsql' && this.atW('OPTION') && this.atOp('(', 1)) { this.next(); this.skipBalanced(); }
    if (this.d === 'mysql' && this.atW('AS')) { this.next(); this.ident(); if (this.atOp('(')) this.nameList(); } // VALUES (…) AS yeni(a, b) ON DUPLICATE KEY UPDATE …
    if (this.atW('ON')) this.skipStatement(null, true); // ON CONFLICT … DO UPDATE SET · ON DUPLICATE KEY UPDATE: ayrı bir UPDATE değil
    const donen = this.donenSutunlar(); if (this.atW('RETURNING')) this.skipStatement();
    return this.span({ kind: 'insert', target, columns, query, execProc, outputInto, ...(donen ? { donen } : {}), ...(over && over.u === 'OVERWRITE' ? { overwrite: true } : {}), ...(dynamicSource ? { dynamic: true } : {}), ...(kurulu ? { assembled: kurulu } : {}) }, st);
  }
  // Oracle: UPDATE (SELECT s.adet, h.fark FROM stok s JOIN …) SET … · DELETE FROM (SELECT * FROM log_t WHERE …): yazılan, alt sorgunun tablosudur.
  // Okunamayacak kadar karmaşıksa konum geri alınır ve null döner.
  inlineTarget() {
    if (this.d !== 'oracle' || !this.atOp('(') || !this.isW(this.peek(1), 'SELECT')) return null;
    const save = this.i, last = this.lastEnd, n = this.issues.length, at = this.issueAt;
    this.next(); const q = this.query(), b = q.body; if (this.atW('WITH')) while (!this.eof() && !this.atOp(')') && !this.atOp(';')) this.next();
    const ok = b && b.type === 'select' && !b.groupBy.length && !b.having && !q.ctes.length && b.from.length && this.eatOp(')') && this.issues.length === n;
    const leaves = [], walkL = x => { if (x.type === 'join') { walkL(x.left); walkL(x.right); } else leaves.push(x); };
    if (ok) b.from.forEach(walkL);
    const tables = leaves.filter(x => x.type === 'table');
    if (!ok || !tables.length) { this.i = save; this.lastEnd = last; this.issues.length = n; this.issueAt = at; return null; }
    this.aliasOpt(false);
    const ref = x => ({ type: 'table', parts: x.alias ? [x.alias] : x.parts, name: x.alias || x.name, alias: null, s: x.s, end: x.end, line: x.line });
    return { target: ref(tables[0]), from: b.from, where: b.where, items: b.items, tables, ref };
  }
  // SET'teki sütun alt sorgunun hangi tablosundan geliyorsa yazılan odur
  inlineSets(inl, sets, target) {
    for (const x of sets) {
      const c = x.col && x.col.k === 'col' ? x.col.parts[x.col.parts.length - 1].toLowerCase() : null;
      const it = inl.items.find(i => i.expr && i.expr.k === 'col' && i.expr.parts.length > 1 && (i.alias || i.expr.parts[i.expr.parts.length - 1]).toLowerCase() === c);
      const t = it && inl.tables.find(y => (y.alias || y.parts[y.parts.length - 1]).toLowerCase() === it.expr.parts[it.expr.parts.length - 2].toLowerCase());
      if (t) { Object.assign(target, inl.ref(t)); return; }
    }
  }
  // WITH x AS (UPDATE … RETURNING a, b AS c): dönen sütunlar. Yalnız CTE içinde okunur; ötekilerde RETURNING istemciye döner
  donenSutunlar() {
    if (!this.cteDml || !this.atW('RETURNING')) return null;
    this.next(); const L = []; do L.push(this.selectItem()); while (this.eatOp(',')); return L;
  }
  update(st) {
    this.next();
    this.topClause();
    if (this.d === 'mysql' || this.d === 'sqlite') this.eatW('LOW_PRIORITY', 'IGNORE');
    if (this.d === 'sqlite' && this.atW('OR') && this.isW(this.peek(1), 'REPLACE', 'IGNORE', 'ABORT', 'FAIL', 'ROLLBACK')) { this.next(); this.next(); } // SQLite: UPDATE OR REPLACE t
    const save = this.i, inl = this.inlineTarget();
    let target = inl ? inl.target : this.tablePrimary(), joined = null;
    // MySQL: UPDATE a JOIN b ON … SET …  /  UPDATE a, b SET …
    if (this.d !== 'tsql' && (this.atOp(',') || this.atW('JOIN', 'INNER', 'LEFT', 'RIGHT', 'CROSS', 'STRAIGHT_JOIN', 'NATURAL'))) {
      this.i = save; joined = this.fromList(); target = this.firstLeaf(joined[0]);
    }
    const sets = [];
    if (this.eatW('SET')) {
      do {
        const s0 = this.peek();
        let col;
        if (this.atOp('(')) { col = { k: 'row', items: this.nameList().map(n => ({ k: 'col', parts: [n] })) }; }
        else { col = this.primary(); if (this.atOp('[')) this.skipBalanced(); } // PostgreSQL: SET dizi[2] = NULL
        // T-SQL XML/CLR yöntemi: SET Kolon.modify('…') — atama değil, yerinde değişiklik
        if (col && col.k === 'fn' && !this.atOp('=') && !this.atOp('+=') && !this.atOp('-=')) { sets.push(this.span({ col: { k: 'col', parts: col.name.split('.').slice(0, -1) }, e: col }, s0)); continue; }
        if (this.atOp('=') || this.atOp('+=') || this.atOp('-=') || this.atOp('*=')) this.next(); else this.issue('expected', this.peek(), '=');
        const e = this.varsayilan() || this.expr();
        sets.push(this.span({ col, e }, s0));
      } while (this.eatOp(','));
    }
    if (inl) this.inlineSets(inl, sets, target);
    const outputInto = this.outputClause();
    const from = inl ? inl.from : this.atW('FROM') ? (this.next(), this.fromList()) : (joined || []);
    const where = this.eatW('WHERE') ? this.expr() : inl ? inl.where : null;
    const donen = this.donenSutunlar(); if (this.atW('RETURNING', 'OPTION', 'ORDER', 'LIMIT')) this.skipStatement();
    return this.span({ kind: 'update', target, sets, from, where, outputInto, ...(donen ? { donen } : {}) }, st);
  }
  del(st) {
    this.next();
    this.topClause(); if (this.d === 'mysql') { while (this.atW('LOW_PRIORITY', 'QUICK', 'IGNORE') && (this.isNameTok(this.peek(1)) || this.isW(this.peek(1), 'FROM'))) this.next(); if (this.atW('HISTORY') && this.isW(this.peek(1), 'FROM')) this.next(); }
    // DELETE [FROM] hedef [FROM ...] | DELETE FROM t USING ... | MySQL: DELETE t1 FROM t1 JOIN ...
    this.eatW('FROM');
    const inl = this.inlineTarget(), target = inl ? inl.target : this.tablePrimary();
    let from = inl ? inl.from : [];
    const baska = []; while (this.d === 'mysql' && !inl && this.atOp(',')) { this.next(); baska.push(this.tablePrimary()); } // DELETE t1, t2 FROM t1 JOIN t2: iki tablodan da silinir
    const outputInto = this.outputClause();
    if (this.atW('FROM', 'USING')) { this.next(); from = this.fromList(); }
    if (this.d === 'mysql' && this.atW('BEFORE') && this.isW(this.peek(1), 'SYSTEM_TIME')) { this.next(); this.next(); this.eatW('TIMESTAMP'); this.expr(); }
    const where = this.eatW('WHERE') ? this.expr() : inl ? inl.where : null;
    const donen = this.donenSutunlar(); if (this.atW('RETURNING', 'OPTION', 'LIMIT', 'ORDER')) this.skipStatement();
    for (const t of baska) this.post.push(this.span({ kind: 'delete', target: t, from: structuredClone(from), where: null, outputInto: null, ortak: true }, st));
    return this.span({ kind: 'delete', target, from, where, outputInto, ...(donen ? { donen } : {}), ...(baska.length ? { ortak: true } : {}) }, st);
  }
  // MERGE hedef USING kaynak ON koşul WHEN [NOT] MATCHED [BY TARGET|SOURCE] [AND k] THEN UPDATE SET … | INSERT (…) VALUES (…) | DELETE
  // T-SQL, Oracle, PostgreSQL 15+, BigQuery, Snowflake. Haritada UPDATE gibi gösterilir: hedef, kaynak, SET/INSERT sütunları.
  merge(st) {
    this.next();
    this.topClause();
    if (this.d === 'databricks' && this.atW('WITH') && this.isW(this.peek(1), 'SCHEMA') && this.isW(this.peek(2), 'EVOLUTION')) { this.next(); this.next(); this.next(); }
    this.eatW('INTO');
    const target = this.tablePrimary();
    if (!this.eatW('USING')) { this.issue('expected', this.peek(), 'USING'); return this.skipStatement(st); }
    const source = this.tablePrimary();
    const on = this.eatW('ON') ? this.expr() : null;
    const sets = [], conds = [], actions = [];
    let deleteBySource = false;
    while (this.atW('WHEN')) {
      this.next();
      const not = !!this.eatW('NOT');
      if (!this.eatW('MATCHED')) { this.issue('expected', this.peek(), 'MATCHED'); break; }
      let by = null;
      if (this.eatW('BY')) { by = this.peek() ? this.peek().u : null; this.next(); }
      let guarded = false;
      if (this.eatW('AND')) { conds.push(this.expr()); guarded = true; }
      if (!this.eatW('THEN')) { this.issue('expected', this.peek(), 'THEN'); break; }
      if (this.atW('UPDATE')) {
        this.next(); this.eatW('SET'); actions.push('UPDATE');
        // Databricks: UPDATE SET * / INSERT * (kaynaktaki bütün sütunlar)
        if (this.atW('ALL') && this.isW(this.peek(1), 'BY')) { this.next(); this.next(); this.eatW('NAME'); sets.push({ star: true }); } else if (this.atOp('*')) { this.next(); sets.push({ star: true }); if (this.atW('EXCEPT', 'EXCLUDE') && this.atOp('(', 1)) { this.next(); this.skipBalanced(); } } else do {
          const s0 = this.peek();
          const col = this.primary();
          if (this.atOp('=') || this.atOp('+=') || this.atOp('-=') || this.atOp('*=')) this.next(); else this.issue('expected', this.peek(), '=');
          sets.push(this.span({ col, e: this.varsayilan() || this.expr(), act: 'UPDATE' }, s0));
        } while (this.eatOp(','));
        if (this.eatW('WHERE')) conds.push(this.expr()); // Oracle
        if (this.atW('DELETE')) { this.next(); if (this.eatW('WHERE')) conds.push(this.expr()); actions.push('DELETE'); } // Oracle
      } else if (this.atW('INSERT')) {
        this.next(); actions.push('INSERT');
        if (this.atW('ALL') && this.isW(this.peek(1), 'BY')) { this.next(); this.next(); this.eatW('NAME'); sets.push({ star: true }); continue; }
        if (this.atOp('*')) { this.next(); sets.push({ star: true }); if (this.atW('EXCEPT', 'EXCLUDE') && this.atOp('(', 1)) { this.next(); this.skipBalanced(); } continue; }
        const cols = this.atOp('(') ? this.nameList() : null;
        if (this.atW('OVERRIDING')) { this.next(); this.eatW('SYSTEM', 'USER'); this.eatW('VALUE'); }
        if (this.eatW('VALUES')) {
          const s0 = this.peek();
          this.expectOp('(');
          const vals = [];
          if (!this.atOp(')')) do { vals.push(this.varsayilan() || this.expr()); } while (this.eatOp(','));
          this.expectOp(')');
          vals.forEach((e, k) => sets.push(this.span({ col: { k: 'col', parts: [cols && cols[k] ? cols[k] : `(VALUES ${k + 1})`] }, e, act: 'INSERT' }, s0)));
          if (this.eatW('WHERE')) conds.push(this.expr()); // Oracle
        } else if (this.atW('ROW')) { this.next(); } // BigQuery: INSERT ROW
        else this.eatW('DEFAULT') && this.eatW('VALUES');
      } else if (this.atW('DELETE')) { this.next(); actions.push('DELETE'); if (not && by === 'SOURCE' && !guarded) deleteBySource = true; }
      else if (this.atW('DO')) { this.next(); this.eatW('NOTHING'); actions.push('NOTHING'); } // PostgreSQL
      else { this.issue('unexpected', this.peek()); break; }
      void not; void by;
    }
    const outputInto = this.outputClause();
    if (this.atW('RETURNING', 'OPTION', 'LOG')) this.skipStatement();
    return this.span({ kind: 'merge', target, sets, from: [source], where: on, conds, actions: [...new Set(actions)], outputInto, deleteBySource, sourceFiltered: !!(source && source.type === 'subquery' && source.query && source.query.body && (source.query.body.where || source.query.body.having)) }, st);
  }
  // Metin içindeki SQL'i (sabit dinamik SQL, $$ gövde) ayrı bir ayrıştırıcıyla okur; konum ve satırları dış metne kaydırır.
  subScript(tok, opts = {}) {
    const raw = this.sql.slice(tok.s, tok.e);
    const prefix = tok.dollar ? raw.indexOf('$', 1) + 1 : (/^[Nn]'/.test(raw) ? 2 : 1);
    const base = tok.s + prefix, lineBase = tok.line - 1;
    // Metnin içinde ''a'' iki harf yer tutar, okunan metinde bir: konum, önündeki çift tırnak sayısı kadar ileridedir
    const cift = []; if (!tok.dollar && tok.v.includes("'")) for (let n = 0, j = prefix; n < tok.v.length; n++) { if (tok.v[n] === "'" && raw[j + 1] === "'") { cift.push(n); j += 2; } else j++; }
    const yer = n => { let a = 0, b = cift.length; while (a < b) { const m = (a + b) >> 1; if (cift[m] < n) a = m + 1; else b = m; } return base + n + a; };
    // Çalışırken kurulan metin (EXECUTE '…') yordamın adlarını görmez; oradaki çıplak ad sütundur
    const acik = opts.strict ? [] : this.alanlar.filter(x => x.bas <= tok.i && tok.i <= x.son), miras = opts.strict ? null : this.miras;
    const sub = new Parser(tokenize(tok.v, this.d), this.d, tok.v, acik.length || miras ? new Set([...(miras || []), ...acik.flatMap(x => [...x.adlar])]) : null);
    sub.subDepth = this.subDepth + 1; sub.procNoted = this.procNoted; sub.plVars = this.plVars; sub.plpgsql = !!opts.plpgsql || this.plpgsql; sub.scriptVars = this.scriptVars;
    let r;
    try { r = sub.script(); } catch { return []; }
    const seen = new WeakSet();
    const shift = (o) => {
      if (!o || typeof o !== 'object' || seen.has(o)) return; seen.add(o);
      if (Array.isArray(o)) { o.forEach(shift); return; }
      if (typeof o.s === 'number') o.s = yer(o.s);
      if (typeof o.end === 'number') o.end = yer(o.end);
      if (typeof o.line === 'number') o.line += lineBase;
      for (const k in o) if (k !== 's' && k !== 'end' && k !== 'line') shift(o[k]);
    };
    // Dinamik SQL metni yarım/şablon olabilir: okunamadıysa içini kısmen göstermek yerine "dinamik SQL" bildirimi kalır
    if (opts.strict && r.issues.some(i => ['unexpected', 'expected', 'unsupported'].includes(i.code))) return null;
    shift(r.statements);
    for (const i of r.issues) if (this.issues.length < 500) this.issues.push({ ...i, line: i.line + lineBase });
    if (sub.procNoted) this.procNoted = true; if (sub.atanan) for (const x of sub.atanan.fetch) this.fetchler.add(x);
    return r.statements.filter(x => x.kind !== 'other' || STMT_START.has(x.keyword));
  }
  // T-SQL: parçalardan kurulan metni okur (dinamik.js). Dönen ifadelerde assembled: { full, holes, cond } bulunur; okunamadıysa null.
  // full: metnin tamamı biliniyor (değer yerindeki değişken dışında bilinmeyen yok). Değilse "bilinmeyen kısmı var" bildirimi yazılır ve kural çalıştırılmaz.
  assembled(i, dis = i, tek = false) {
    if (this.d !== 'tsql' || this.subDepth >= 2) return null;
    if (!this.dyn) this.dyn = dynamicModel(this.k);
    const out = [], ad = new Set(), gorulen = new Set(); let ilk = null;
    for (const v of this.dyn(i, dis)) {
      const L = this.subAssembled(v); if (!L || (tek && L.filter(x => x.kind !== 'other').length !== 1) || (tek && !L.some(x => x.kind === 'select' && x.query && !x.query.into))) continue;
      const adlar = new Set(); tabloAdlari(L, adlar);
      const yazi = v.harita.filter(h => h.lit && h.tok.t === 'str' && h.tok.v.trim()).map(h => h.tok);
      if (ilk && yazi.some(t => gorulen.has(t)) && ![...adlar].some(a => !ad.has(a))) continue; // öteki IF dalı aynı metne dayanıyor ve yeni tablo getirmiyorsa yinelenmez
      for (const t of yazi) gorulen.add(t);
      for (const a of adlar) ad.add(a); if (!ilk) ilk = v; out.push(...L);
    }
    if (!ilk) return null;
    if (out.some(x => x.assembled && !x.assembled.full) || !out.length && (ilk.ad || ilk.eksik || ilk.kosul)) this.issue('dynamicBuilt', this.k[i], ilk.holes.map(h => h ? '@' + h : '…').join(', ') || 'IF');
    return out;
  }
  subAssembled(v) {
    const ham = new Map(), yer = n => dynamicPos(v.harita, n, tok => { let a = ham.get(tok); if (!a) { a = []; let j = tok.s + (/^[Nn]'/.test(this.sql.slice(tok.s, tok.s + 2)) ? 2 : tok.t === 'str' ? 1 : 0); for (let n = 0; n <= tok.v.length; n++) { a.push(j); j += tok.t === 'str' && tok.v[n] === "'" && this.sql[j + 1] === "'" ? 2 : 1; } ham.set(tok, a); } return a; });
    const toks = tokenize(v.s, this.d), re = new RegExp(ADYER + '([\\p{L}\\p{N}_]*)', 'gu');
    for (const t of toks) if (t.t !== 'str' && typeof t.v === 'string' && t.v.includes(ADYER)) { t.v = t.v.replace(re, (m, a) => a ? `{@${a}}` : '{…}'); if (t.u) t.u = t.v; t.t = t.t === 'word' ? 'qid' : t.t; }
    const sub = new Parser(toks, this.d, v.s, null); sub.subDepth = this.subDepth + 1; sub.scriptVars = this.scriptVars;
    let r; try { r = sub.script(); } catch { return null; }
    if (r.issues.some(i => ['unexpected', 'expected', 'unsupported', 'tooDeep'].includes(i.code))) return null;
    const satir = []; let n = 0; for (const x of v.s.split('\n')) { satir.push(n); n += x.length + 1; }
    const satirNo = p => { let a = 0, b = satir.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (satir[m] <= p) a = m; else b = m - 1; } return a + 1; };
    const seen = new WeakSet(), kaydir = o => {
      if (!o || typeof o !== 'object' || seen.has(o)) return; seen.add(o);
      if (Array.isArray(o)) { o.forEach(kaydir); return; }
      if (typeof o.s === 'number') { const b = yer(o.s), ayni = o.line === satirNo(o.s); o.s = b.s; if (typeof o.line === 'number') o.line = ayni ? b.line : yer(satir[o.line - 1] ?? 0).line; } else if (typeof o.line === 'number') o.line = yer(satir[o.line - 1] ?? 0).line;
      if (typeof o.end === 'number') o.end = Math.max(yer(Math.max(0, o.end - 1)).s + 1, typeof o.s === 'number' ? o.s : 0);
      for (const k in o) if (k !== 's' && k !== 'end' && k !== 'line') kaydir(o[k]);
    };
    kaydir(r.statements);
    for (const i of r.issues) if (this.issues.length < 500 && i.code !== 'procedural') this.issues.push({ ...i, line: yer(satir[i.line - 1] ?? 0).line });
    const full = !v.ad && !v.eksik && !v.kosul;
    return r.statements.filter(x => x.kind !== 'other' || STMT_START.has(x.keyword)).map(x => Object.assign(x, { assembled: { full, holes: v.holes, cond: v.kosul } }));
  }
  // PostgreSQL $$ gövdesi: SQL / PL/pgSQL ise içi okunur; başka dil (plpython…) ise bildirilir
  dollarBody(tok) {
    let j = 0, lang = null;
    while (this.peek(j) && !(this.peek(j).t === 'op' && this.peek(j).v === ';') && j < 12) { if (this.isW(this.peek(j), 'LANGUAGE')) { const l = this.peek(j + 1); lang = l ? String(l.v).toLowerCase().replace(TR_FOLD, trFold) : null; break; } j++; }
    // LANGUAGE gövdeden önce de yazılabilir: CREATE FUNCTION f() RETURNS int LANGUAGE sql AS $$ … $$
    for (let b = this.i - 2; !lang && b >= 0 && b > this.i - 40; b--) { const t = this.k[b]; if (t.t === 'op' && t.v === ';') break; if (t.t === 'word' && t.u === 'LANGUAGE' && this.k[b + 1]) lang = String(this.k[b + 1].v).toLowerCase().replace(TR_FOLD, trFold); }
    if (this.d === 'databricks' && lang && lang !== 'sql') return; // Unity Catalog Python işlevi yalıtılmıştır, tablo okuyamaz: söylenecek eksik yok
    if (lang && lang !== 'sql' && lang !== 'plpgsql') { this.issue('dollarBody', tok); return; }
    const hata = this.issues.length;
    const inner = this.subScript(tok, { plpgsql: lang !== 'sql' });
    if (inner.length) this.post.push(...inner); else if (!/^\s*$/.test(tok.v) && !(lang && this.issues.length === hata && !tokenize(tok.v, this.d).some(t => t.t === 'word' && BODY_SQL.has(t.u)))) this.issue('dollarBody', tok); // yalnız hesap yapan gövde (IF, RETURN, atama) okunmuştur, içinde sorgu yoktur
  }
  // T-SQL OUTPUT … [INTO hedef [(sütunlar)]] : hedef döner (yoksa null)
  outputClause() {
    if (!this.atW('OUTPUT')) return null;
    this.next();
    let depth = 0, into = null;
    while (!this.eof()) {
      const t = this.peek();
      if (t.t === 'op' && t.v === '(') depth++;
      else if (t.t === 'op' && t.v === ')') { if (depth === 0) break; depth--; }
      if (depth === 0 && t.t === 'op' && t.v === ';') break;
      if (depth === 0 && t.t === 'word' && ['FROM', 'WHERE', 'SELECT', 'VALUES', 'WITH', 'OPTION', 'EXEC', 'EXECUTE', 'DEFAULT'].includes(t.u)) break;
      if (depth === 0 && t.t === 'word' && t.u === 'INTO') {
        this.next();
        if (this.peek() && this.peek().t === 'param') { const v = this.next().v; into = { name: v, parts: [v], tableVar: true }; }
        else into = this.objectName();
        if (this.atOp('(')) this.nameList();
        if (this.atW('OUTPUT')) { this.next(); continue; }
        break;
      }
      this.next();
    }
    return into;
  }
  firstLeaf(it) { while (it && it.type === 'join') it = it.left; return it; }
  // Oracle INSERT ALL|FIRST [WHEN k THEN] INTO t1 (…) VALUES (…) INTO t2 … SELECT … : her INTO ayrı INSERT ifadesi olur
  insertMulti(st) {
    this.next(); this.next();
    const intos = [], kosul = [];
    while (!this.eof()) {
      if (this.atW('WHEN')) { const w0 = this.next(), e = this.expr(); if (hasQuery(e)) kosul.push([w0, e]); this.eatW('THEN'); continue; } // koşuldaki alt sorgu da tablo okur
      if (this.eatW('ELSE')) continue;
      if (!this.atW('INTO')) break;
      const s0 = this.next();
      const target = this.objectName(true);
      const columns = this.atOp('(') && !this.looksQuery(1) ? this.nameList() : null;
      let vals = null;
      if (this.eatW('VALUES')) { this.expectOp('('); vals = []; if (!this.atOp(')')) do { if (this.atW('DEFAULT', 'NULL') && (this.atOp(',', 1) || this.atOp(')', 1))) { const d0 = this.next(); vals.push(this.span({ k: 'lit', lt: 'null' }, d0)); } else vals.push(this.expr()); } while (this.eatOp(',')); this.expectOp(')'); }
      intos.push({ s0, target, columns, vals });
    }
    if (!intos.length || !(this.atW('SELECT', 'WITH') || this.atOp('('))) { this.issue('unsupported', st, 'INSERT ALL'); return this.skipStatement(st); }
    const q = this.query();
    const out = intos.map(({ s0, target, columns, vals }, sira) => {
      const kay = sira ? structuredClone(q) : q; // her hedef kendi kopyasını çözer: ortak ağaçta join koşulu son kopyaya bağlanıp "koşulsuz" görünüyordu
      const items = vals ? vals.map((e, k) => ({ expr: e, alias: columns && columns[k] ? columns[k] : null, s: e.s, end: e.end, line: e.line })) : [{ star: { q: null, whole: !starIn(q.body) }, expr: { k: 'star', q: null } }];
      const body = { type: 'select', id: ++this.ids, items, from: [{ type: 'subquery', query: kay, alias: 'kaynak', s: q.s, end: q.end, line: q.line }], where: null, groupBy: [], having: null, s: s0.s, end: this.lastEnd, line: s0.line };
      return this.span({ kind: 'insert', target, columns, query: { type: 'query', ctes: [], body, orderBy: [], limit: null, s: q.s, end: q.end, line: q.line }, multi: true }, s0);
    });
    this.post.push(...out.slice(1), ...kosul.map(([w0, e]) => this.synth(w0, [], e)));
    out[0].s = st.s; out[0].line = st.line;
    return out[0];
  }
  // Oracle MODEL yan tümcesi (hesap tablosu): kurallar okunmaz, içindeki alt sorgular (REFERENCE … ON (SELECT …), FOR x IN (SELECT …)) okunur
  modelAhead(t) { return this.d === 'oracle' && this.isW(this.k[t.i + 1], 'PARTITION', 'DIMENSION', 'IGNORE', 'KEEP', 'UNIQUE', 'RETURN', 'REFERENCE', 'MAIN'); }
  modelClause(sel) {
    let depth = 0; this.next();
    while (!this.eof() && !this.atOp(';') && this.peek().t !== 'go') {
      if (this.atOp('(') && this.isW(this.peek(1), 'SELECT', 'WITH')) { const s0 = this.next(), q = this.query(); this.expectOp(')'); (sel.hier = sel.hier || []).push(this.span({ k: 'subq', query: q }, s0)); continue; }
      if (this.atOp('(')) depth++; else if (this.atOp(')') && --depth < 0) break;
      if (depth === 0 && (this.atW('UNION', 'INTERSECT', 'MINUS', 'EXCEPT', 'FETCH', 'OFFSET') || (this.atW('ORDER') && this.k[this.i - 1].v === ')'))) break;
      this.next();
    }
  }
  topClause() {
    if (this.atW('TOP')) { this.next(); if (this.atOp('(')) this.skipBalanced(); else this.next(); this.eatW('PERCENT'); }
  }
  // CREATE TABLE | MATERIALIZED VIEW … AS sorgu WITH [NO] DATA (PostgreSQL, standart SQL)
  withData() { if (this.atW('WITH') && (this.isW(this.peek(1), 'DATA') || (this.isW(this.peek(1), 'NO') && this.isW(this.peek(2), 'DATA')))) { this.next(); this.eatW('NO'); this.next(); } }
  // CREATE ile VIEW / TABLE / PROCEDURE … arasındaki önekler tek tek sayılmaz: nesne türüne kadar atlanır (ALGORITHM = MERGE, DEFINER = `a`@`%`,
  // SQL SECURITY INVOKER, EDITIONABLE, NO FORCE, GLOBAL TEMPORARY …). 27 Aralık 2026: bilinmeyen tek önek görünümün adını sessizce düşürüyordu.
  // Başka bir nesne türü (INDEX, TYPE, USER …) ya da bir yan tümce önce gelirse dokunulmaz.
  starOf(from, at) {
    const body = this.span({ type: 'select', id: ++this.ids, items: [{ star: { q: null, whole: true }, expr: { k: 'star' } }], from, where: null, groupBy: [], having: null }, at);
    return this.span({ type: 'query', ctes: [], body, orderBy: [], limit: null }, at);
  }
  // Databricks ölçü görünümü (YAML): source: ve joins altındaki source: bir tablo adı ya da SELECT'tir; tek satır, tırnaklı ya da blok (|, >) yazılabilir.
  // Okunamayan kaynak bildirilir; sessizce düşmez (27 Aralık 2026: source: | altındaki SELECT'in tabloları haritada yoktu).
  metricSources(tok) {
    const raw = this.sql.slice(tok.s, tok.e), base = raw.startsWith('$$') ? 2 : 1, L = [];
    raw.slice(0, raw.length - base).split('\n').reduce((at, metin, no) => { L.push({ metin: no ? metin : ' '.repeat(base) + metin.slice(base), at, no }); return at + metin.length + 1; }, 0);
    const girinti = x => /^[ \t]*/.exec(x)[0].length, bos = x => /^\s*(#.*)?$/.test(x);
    let from = null, birlesim = null, ust = null, kosul = null; // en dıştaki source: ölçü görünümünün kaynağı; joins: altındakiler birleşim
    for (let k = 0; k < L.length; k++) {
      const m = /^([ \t]*(?:-[ \t]+)?)(["']?)(source|name|on|using)\2[ \t]*:(?=\s|$)[ \t]*(.*?)[ \t\r]*$/.exec(L[k].metin); if (!m) continue;
      if (m[1].includes('-')) birlesim = ust = kosul = null; // yeni birleşim ögesi
      const kol = m[1].length, blok = /^[|>][-+0-9]*(\s+#.*)?$/.test(m[4]);
      let son = k; while (son + 1 < L.length && (/^\s*$/.test(L[son + 1].metin) || girinti(L[son + 1].metin) > kol)) son++;
      while (son > k && /^\s*$/.test(L[son].metin)) son--;
      let ilk = k, bas = L[k].at + L[k].metin.lastIndexOf(m[4]), metin;
      if (blok) { ilk = k + 1; bas = ilk < L.length ? L[ilk].at : 0; }
      const bitis = L[son].at + L[son].metin.length; k = son;
      metin = blok && ilk > son ? '' : raw.slice(bas, bitis).replace(/\s+$/, '');
      if (!blok) { const q = /^(["'])([^]*)\1(\s+#.*)?$/.exec(metin); if (q) { metin = q[2]; bas++; } else metin = metin.replace(/[ \t]#[^\n]*/g, x => ' '.repeat(x.length)); }
      const at = { s: tok.s + bas, end: tok.s + bas + metin.length, line: tok.line + ilk }, ad = metin.trim();
      if (m[3] === 'name') { ust = ad; continue; }
      if (m[3] !== 'source') {
        let j = {};
        if (m[3] === 'using') { const a = ad.match(/[\w]+/g); if (a) j = { using: a }; }
        else if (ad) { const r = this.subScript({ s: at.s - 8, e: at.end, line: at.line, v: 'SELECT ' + metin }); if (r[0] && r[0].query && r[0].query.body) j = { on: r[0].query.body.items[0].expr, using: null }; }
        if (birlesim) Object.assign(birlesim, j); else kosul = j;
        continue;
      }
      let src = null;
      if (/^(?:`[^`]+`|[\w${}-]+)(?:\s*\.\s*(?:`[^`]+`|[\w${}-]+))*$/.test(ad)) { const parts = ad.match(/`[^`]+`|[^.`\s]+/g).map(x => x.replace(/`/g, '')); src = { type: 'table', parts, name: parts.join('.'), alias: from ? ust : 'source', ...at }; }
      else if (ad) {
        const n0 = this.issues.length, r = this.subScript({ s: at.s - 1, e: at.end, line: at.line, v: metin }).filter(x => x.kind === 'select' && x.query);
        if (r.length) src = { type: 'subquery', query: r[0].query, alias: from ? ust : 'source', ...at }; else if (this.issues.length === n0) this.issue('unsupported', tok, 'source:');
      }
      if (src) from = from ? birlesim = { type: 'join', kind: 'LEFT', natural: false, left: from, right: src, on: null, using: [], ...at, s: from.s, ...kosul } : src;
      ust = kosul = null;
    }
    if (!from && !this.issues.some(i => i.line >= tok.line)) this.issue('unsupported', tok, 'METRICS');
    return from;
  }
  // Snowflake: CREATE SEMANTIC VIEW ad TABLES ([takma AS] tablo [PRIMARY KEY (…)] …, …) RELATIONSHIPS (…) …: okunan tablolar TABLES içindedir
  semanticView(st) {
    this.next(); this.ifNotExists();
    const target = this.objectName(true), from = []; let at = this.peek();
    if (this.atW('TABLES') && this.atOp('(', 1)) {
      at = this.next(); this.next();
      while (!this.eof() && !this.atOp(')')) {
        let alias = null; if (this.isW(this.peek(1), 'AS')) { alias = this.ident(); this.next(); }
        const o = this.objectName(true); if (!o) break;
        from.push({ type: 'table', ...o, alias });
        while (!this.eof() && !this.atOp(',') && !this.atOp(')')) { if (this.atOp('(')) this.skipBalanced(); else this.next(); }
        if (!this.eatOp(',')) break;
      }
      this.eatOp(')');
    }
    const query = from.length ? this.starOf(from, at) : null;
    this.skipStatement();
    return this.span({ kind: 'view', target, columns: null, query, semantic: true }, st);
  }
  createPrefix() {
    for (let j = 0; j < 16; j++) {
      const t = this.peek(j); if (!t) return;
      if (t.t === 'word' && CREATE_KIND.has(t.u) && !this.atOp('=', j + 1) && !(j && this.k[t.i - 1].t === 'op' && this.k[t.i - 1].v !== ')')) { this.i += j; return; }
      if (t.t === 'word' ? CREATE_OTHER.has(t.u) || (STMT_START.has(t.u) && t.u !== 'REPLACE' && !this.atOp('=', j - 1)) : t.t === 'op' ? !['=', '@', '.'].includes(t.v) && !(t.v === '(' && this.atOp(')', j + 1)) && !(t.v === ')' && this.atOp('(', j - 1)) : t.t === 'go') return;
    }
  }
  create(st) {
    this.next();
    if (this.eatW('OR')) this.eatW('REPLACE', 'ALTER', 'REFRESH'); // OR REFRESH: Databricks Lakeflow (DLT)
    this.createPrefix();
    while (this.atW('TEMP', 'TEMPORARY', 'MATERIALIZED', 'STREAMING', 'LIVE', 'SECURE', 'RECURSIVE', 'GLOBAL', 'LOCAL', 'UNLOGGED', 'TRANSIENT', 'VOLATILE', 'EXTERNAL', 'FORCE', 'NOFORCE', 'DEFINER', 'ALGORITHM', 'SQL', 'SECURITY', 'EDITIONABLE', 'NONEDITIONABLE', 'DYNAMIC', 'ICEBERG', 'INTERACTIVE', 'HYBRID', 'PRIVATE') || (this.atW('SNAPSHOT') && this.isW(this.peek(1), 'TABLE'))) {
      const t = this.next();
      if ((t.u === 'DEFINER' || t.u === 'ALGORITHM') && this.eatOp('=')) { this.next(); if (this.atOp('@')) { this.next(); this.next(); } }
      if (t.u === 'SQL' || t.u === 'SECURITY') this.next();
    }
    // Snowflake: CREATE TASK ad … AS ifade · MySQL: CREATE EVENT ad ON SCHEDULE … DO ifade. Zamanlanan ifade sıradaki ifade olarak okunur.
    if ((this.d === 'snowflake' && this.atW('TASK')) || (this.d === 'mysql' && this.atW('EVENT'))) {
      const son = this.next().u === 'TASK' ? 'AS' : 'DO';
      while (!this.eof() && !this.atW(son) && !this.atOp(';')) { if (this.atOp('(')) this.skipBalanced(); else this.next(); }
      this.eatW(son); return this.span({ kind: 'other', keyword: son === 'AS' ? 'CREATE TASK' : 'CREATE EVENT', header: true }, st);
    }
    if (this.atW('VIEW') && this.isW(this.k[this.i - 1], 'SEMANTIC')) return this.semanticView(st);
    if (this.atW('VIEW') && this.isW(this.peek(1), 'LOG') && this.isW(this.peek(2), 'ON')) return this.skipStatement(st); // Oracle: MATERIALIZED VIEW LOG ON t
    if (this.atW('VIEW')) {
      this.next(); this.ifNotExists();
      const target = this.objectName(true);
      let columns = null;
      if (this.atOp('(')) {
        // Sütun listesi; Databricks'te CONSTRAINT … EXPECT ve sütun COMMENT'i de olabilir: her ögenin ilk adı alınır
        this.next(); columns = []; let dep = 0, first = true;
        while (!this.eof()) {
          if (this.atOp('(')) dep++; else if (this.atOp(')')) { if (dep === 0) { this.next(); break; } dep--; }
          else if (this.atOp(',') && dep === 0) { first = true; this.next(); continue; }
          else if (first && dep === 0 && this.isNameTok(this.peek())) { if (!this.atW('CONSTRAINT')) columns.push(this.peek().v); first = false; this.next(); continue; }
          first = false; this.next();
        }
        if (!columns.length) columns = null;
      }
      while (!this.eof() && !this.atW('AS') && !this.atOp(';')) this.next();
      this.eatW('AS');
      if (this.d === 'databricks' && this.peek() && this.peek().t === 'str') { // WITH METRICS LANGUAGE YAML AS $$ source: katalog.sema.tablo … $$
        const y = this.next(), from = this.metricSources(y);
        return this.span({ kind: 'view', target, columns, query: from ? this.starOf([from], y) : null }, st);
      }
      const query = (this.atW('WITH', 'SELECT', 'VALUES') || this.fromCmd(0) || this.atOp('(') || this.tableCmd(0)) ? this.query() : null;
      this.withData();
      if (this.atW('WITH') && this.isW(this.peek(1), 'CHECK', 'CASCADED', 'LOCAL')) { this.next(); this.eatW('CASCADED', 'LOCAL'); this.eatW('CHECK'); this.eatW('OPTION'); if (this.eatW('CONSTRAINT')) this.ident(); }
      return this.span({ kind: 'view', target, columns, query }, st);
    }
    if (this.atW('TABLE') && st.u === 'ALTER') return this.skipStatement(st); // ALTER TABLE … WITH CHECK ADD … : tablo okumaz
    if (this.atW('TABLE')) {
      this.next(); this.ifNotExists();
      const target = this.objectName(true);
      let defs = null, query = null;
      if (this.atOp('(') && !this.looksQuery(1)) { const benzer = this.isW(this.peek(1), 'LIKE'); defs = this.columnDefs(); if (benzer) defs.benzer = true; } // CREATE TABLE a (LIKE b): sütunları yazılı değil, bilinmiyor
      // Databricks/Spark: USING DELTA, PARTITIONED BY, CLUSTER BY, LOCATION, TBLPROPERTIES, OPTIONS, SCHEDULE …
      while (this.atW('WITH', 'ON', 'TEXTIMAGE_ON', 'ENGINE', 'DEFAULT', 'CHARSET', 'COLLATE', 'TABLESPACE', 'PARTITION', 'PARTITIONED', 'CLUSTER', 'OPTIONS', 'DISTRIBUTED', 'COMMENT', 'USING', 'LOCATION', 'TBLPROPERTIES', 'SCHEDULE', 'ROW', 'STORED', 'MASK', 'TRIGGER') && !this.looksQuery(1) && !(this.atW('WITH') && this.isW(this.peek(1), 'RECURSIVE'))) {
        if (this.atW('ON') && this.isW(this.peek(1), 'COMMIT')) { this.next(); this.next(); this.eatW('DELETE', 'PRESERVE', 'DROP'); this.eatW('ROWS', 'DEFINITION'); continue; } // DELETE ROWS yeni bir DELETE ifadesi değildir
        if (this.atW('WITH', 'WITHOUT') && this.isW(this.peek(1), 'SYSTEM') && this.isW(this.peek(2), 'VERSIONING')) { this.next(); this.next(); this.next(); continue; } // MariaDB
        if (this.d === 'snowflake' && this.atW('WITH') && this.isW(this.peek(1), 'ROW', 'AGGREGATION', 'PROJECTION', 'MASKING', 'JOIN', 'STORAGE', 'CONTACT')) { this.next(); while (!this.eof() && !this.atOp(';') && !this.atW('AS', 'WITH')) { if (this.atOp('(')) this.skipBalanced(); else this.next(); } continue; }
        if (this.d === 'bigquery' && this.atW('WITH') && this.isW(this.peek(1), 'CONNECTION')) { this.next(); this.next(); this.objectName(true); continue; }
        if (this.atW('WITH') && this.isW(this.peek(1), 'TAG') && this.atOp('(', 2)) { this.next(); this.next(); this.skipBalanced(); continue; } // Snowflake
        if (this.atW('STORED') && this.isW(this.peek(1), 'AS')) { this.next(); this.next(); if (this.eatW('INPUTFORMAT')) { this.next(); this.eatW('OUTPUTFORMAT'); } this.next(); continue; } // Hive, Spark: STORED AS ORC sorgu değildir
        if (this.atW('PARTITIONED') && this.isW(this.peek(1), 'BY')) { this.next(); this.next(); if (this.atOp('(')) this.skipBalanced(); continue; }
        if (this.atW('USING') && this.d === 'databricks') { this.next(); this.next(); continue; }
        if (this.atW('SCHEDULE', 'TRIGGER') && this.d === 'databricks') { while (!this.eof() && !this.atW('AS', 'COMMENT', 'TBLPROPERTIES') && !this.atOp(';')) this.next(); continue; }
        if (this.atW('WITH') && this.atOp('(', 1)) { this.next(); this.skipBalanced(); continue; }
        if (this.atW('WITH')) break;
        if (this.atW('PARTITION', 'CLUSTER') && this.isW(this.peek(1), 'BY')) { this.next(); this.next(); do { this.expr(); } while (this.eatOp(',')); continue; }
        this.next(); this.eatOp('='); if (this.atOp('(')) this.skipBalanced(); else if (!this.atW('AS')) this.next();
      }
      // BigQuery / Snowflake / Databricks: CREATE TABLE yeni [SHALLOW|DEEP] CLONE kaynak  ·  BigQuery: COPY kaynak → satırlar kaynaktan gelir
      if (!defs && !(this.atW('COPY') && this.isW(this.peek(1), 'GRANTS', 'TAGS')) && (this.atW('CLONE', 'COPY') || (this.atW('SHALLOW', 'DEEP') && this.isW(this.peek(1), 'CLONE'))) && this.isNameTok(this.peek(this.atW('SHALLOW', 'DEEP') ? 2 : 1))) {
        this.eatW('SHALLOW', 'DEEP'); const c0 = this.next(); const src = this.objectName(true);
        const body = this.span({ type: 'select', id: ++this.ids, items: [{ star: { q: null, whole: true }, expr: { k: 'star' } }], from: [{ type: 'table', ...src, alias: null }], where: null, groupBy: [], having: null }, c0);
        query = this.span({ type: 'query', ctes: [], body, orderBy: [], limit: null }, c0);
        const nx = this.peek(); if (nx && nx.t !== 'go' && !(nx.t === 'op' && nx.v === ';') && !(nx.t === 'word' && STMT_START.has(nx.u) && nx.line > c0.line)) this.skipStatement(); // AT (…), OPTIONS (…), TBLPROPERTIES
        return this.span({ kind: 'ctas', target, defs, query }, st);
      }
      this.jumpToQuery();
      if (this.eatW('AS')) {
        if (this.atW('WITH', 'SELECT', 'VALUES') || this.fromCmd(0) || this.atOp('(') || (this.atW('TABLE') && this.isNameTok(this.peek(1)))) query = this.query(); // AS TABLE t: PostgreSQL
        // Genel güvence (K5): CREATE TABLE … AS tanındı ama kaynağı okunamadı (AS EXECUTE hazır_sorgu …)
        else if (!defs && this.peek() && !this.atOp(';') && !(this.d === 'tsql' && this.atW('NODE', 'EDGE', 'FILETABLE'))) { this.issue('unsupported', this.peek(), 'CREATE TABLE AS'); this.skipStatement(); return this.span({ kind: 'create_table', target, defs: null, query: null }, st); }
      }
      else if (this.atW('SELECT', 'WITH') && (this.d === 'mysql' || this.d === 'databricks')) query = this.query(); // AS'siz CTAS yalnız MySQL ve Spark'ta; başkasında yeni ifadedir
      if (query) this.withData();
      if (!defs && !query) return this.skipStatement(st);
      return this.span({ kind: query ? 'ctas' : 'create_table', target, defs, meta: defs && defs.meta, keys: defs && defs.keys, query }, st);
    }
    if (this.atW('PROCEDURE', 'PROC', 'FUNCTION', 'TRIGGER', 'PACKAGE')) {
      // Başlığı atla; gövdedeki ifadeler sırayla okunur.
      this.procNote(st);
      const kind = this.next().u;
      this.objectName();
      if (kind === 'TRIGGER') { this.plVars.add('new'); this.plVars.add('old'); this.plVars.add(':new'); this.plVars.add(':old'); } // tetikleyici satır kayıtları
      let depth = 0;
      while (!this.eof()) {
        const t = this.peek();
        // parametre adları (BigQuery/PG/Oracle/MySQL): f(p1 TYPE, p2 TYPE) — gövdede sütun sanılmasın
        if (this.d !== 'tsql' && depth === 1 && t.t === 'word' && this.k[this.i - 1] && this.k[this.i - 1].t === 'op' && ['(', ','].includes(this.k[this.i - 1].v) && !this.isW(t, 'IN', 'OUT', 'INOUT')) this.scriptVars.add(t.v.toLowerCase().replace(TR_FOLD, trFold));
        if (this.d !== 'tsql' && depth === 1 && this.isW(t, 'IN', 'OUT', 'INOUT') && this.peek(1) && this.peek(1).t === 'word') this.scriptVars.add(this.peek(1).v.toLowerCase().replace(TR_FOLD, trFold));
        if (t.t === 'op' && t.v === '(') depth++; else if (t.t === 'op' && t.v === ')') depth--;
        // T-SQL başlık seçeneği: WITH EXECUTE AS OWNER|CALLER|SELF|'kullanıcı' — buradaki AS gövdeyi başlatmaz
        if (depth <= 0 && t.t === 'word' && t.u === 'EXECUTE' && this.isW(this.peek(1), 'AS')) { this.next(); this.next(); this.next(); continue; }
        // parantezsiz parametre: @Tarih AS date — bu AS gövdeyi başlatmaz
        if (depth <= 0 && t.t === 'word' && t.u === 'AS' && this.k[this.i - 1] && this.k[this.i - 1].t === 'param') { this.next(); continue; }
        if (depth <= 0 && t.t === 'word' && (t.u === 'AS' || t.u === 'IS' || t.u === 'BEGIN' || t.u === 'RETURN')) {
          if (t.u === 'AS' || t.u === 'IS') { this.next(); if (this.peek() && this.peek().t === 'str' && this.peek().dollar) this.dollarBody(this.next()); }
          break;
        }
        if (depth <= 0 && t.t === 'str' && t.dollar) { this.dollarBody(this.next()); break; }
        if (depth <= 0 && (t.v === ';' || t.t === 'go')) break;
        this.next();
      }
      return this.span({ kind: 'other', keyword: 'CREATE ' + kind, header: true }, st);
    }
    return this.skipStatement(st);
  }
  // Tanınmayan tablo seçenekleri (TARGET_LAG = …, ON COMMIT PRESERVE ROWS, STORED AS ORC, COPY GRANTS, LIKE …) AS SELECT'e kadar atlanır.
  // Atlanmazsa sorgu sessizce okunmamış, kaynak tablolar haritadan düşmüş oluyordu. Yeni satırda başlayan ifadenin sınırı geçilmez.
  jumpToQuery() {
    const query = o => this.isW(this.peek(o), 'SELECT', 'WITH') || this.fromCmd(o) || (this.atOp('(', o) && this.looksQuery(o + 1));
    if (this.atW('SELECT', 'WITH') || (this.atW('AS') && query(1))) return;
    let depth = 0, line = this.peek() ? this.peek().line : 0;
    for (let o = 0; o < 4000; o++) {
      const t = this.peek(o); if (!t || t.t === 'go') return;
      if (t.t === 'op') { if (t.v === '(') depth++; else if (t.v === ')') { if (--depth < 0) return; } else if (t.v === ';' && depth === 0) return; }
      else if (depth === 0 && t.t === 'word') {
        if (t.u === 'AS' && query(o + 1)) { this.i += o; this.lastEnd = this.k[this.i - 1].e; return; }
        if (o > 0 && t.line > line && STMT_START.has(t.u) && !this.isW(this.peek(o - 1), 'COMMIT', 'ON') && t.u !== 'COMMENT') return;
      }
      line = t.line;
    }
  }
  ifNotExists() { if (this.atW('IF') && this.isW(this.peek(1), 'NOT')) { this.next(); this.next(); this.eatW('EXISTS'); } }
  columnDefs() {
    // CREATE TABLE t ( ad tür [NOT NULL] [PRIMARY KEY] …, CONSTRAINT … PRIMARY KEY (a, b) ) → sütun adları
    // 0.4.0: adların yanında tür, NULL olabilirlik ve anahtarlar da toplanır (cols.meta, cols.keys)
    const cols = []; const meta = []; const keys = []; this.next();
    let depth = 0, atStart = true, cur = null, constraint = null, typeDone = false;
    const listAfter = () => { // ( a, b ) içindeki adlar
      const names = []; if (!this.atOp('(')) return names; this.next(); let d = 0;
      while (!this.eof()) { const t = this.peek(); if (t.t === 'op' && t.v === '(') d++; else if (t.t === 'op' && t.v === ')') { if (d === 0) { this.next(); break; } d--; } else if (d === 0 && this.isNameTok(t) && !this.isW(t, 'ASC', 'DESC')) names.push(t.v); this.next(); }
      return names;
    };
    while (!this.eof()) {
      const t = this.peek();
      if (t.t === 'op' && t.v === '(') {
        if (cur && !typeDone && cur.type) { const a = this.i; this.skipBalanced(); cur.type += this.sql.slice(this.k[a].s, this.lastEnd).replace(/\s+/g, ''); continue; }
        depth++; this.next(); atStart = false; continue;
      }
      if (t.t === 'op' && t.v === ')') { if (depth === 0) { this.next(); break; } depth--; this.next(); continue; }
      if (depth === 0 && t.t === 'op' && t.v === ',') { this.next(); atStart = true; cur = null; constraint = null; typeDone = false; continue; }
      if (atStart && depth === 0) {
        atStart = false;
        if (t.t === 'word' && ['CONSTRAINT', 'PRIMARY', 'FOREIGN', 'UNIQUE', 'CHECK', 'INDEX', 'KEY', 'PERIOD', 'FULLTEXT', 'SPATIAL', 'EXCLUDE', 'LIKE'].includes(t.u) && !(['KEY', 'INDEX', 'PERIOD'].includes(t.u) && this.d !== 'mysql' && this.d !== 'tsql' && this.isNameTok(this.peek(1)))) { constraint = true; } // "key text primary key": MySQL ve SQL Server dışında KEY sütun adı olabilir
        else if (this.isNameTok(t)) { cols.push(t.v); cur = { name: t.v, type: '', notNull: false, pk: false }; meta.push(cur); this.next(); if (this.isNameTok(this.peek()) && !this.isW(this.peek(), 'NOT', 'NULL', 'PRIMARY', 'IDENTITY', 'DEFAULT', 'CONSTRAINT', 'AS', 'GENERATED')) { cur.type = this.next().v.toLowerCase().replace(TR_FOLD, trFold); while (this.isW(this.peek(), 'VARYING', 'PRECISION', 'UNSIGNED')) cur.type += ' ' + this.next().v.toLowerCase().replace(TR_FOLD, trFold); } typeDone = false; continue; }
      }
      if (depth === 0 && t.t === 'word') {
        if (t.u === 'NOT' && this.isW(this.peek(1), 'NULL')) { if (cur && !constraint) cur.notNull = true; this.next(); this.next(); typeDone = true; continue; }
        if (t.u === 'PRIMARY' && this.isW(this.peek(1), 'KEY')) {
          this.next(); this.next(); this.eatW('CLUSTERED', 'NONCLUSTERED');
          if (constraint || !cur) { const k = listAfter(); if (k.length) keys.push({ cols: k, pk: true }); }
          else { cur.pk = true; cur.notNull = true; keys.push({ cols: [cur.name], pk: true }); }
          typeDone = true; continue;
        }
        if (t.u === 'UNIQUE') {
          this.next(); this.eatW('KEY', 'INDEX'); this.eatW('CLUSTERED', 'NONCLUSTERED');
          if (constraint || !cur) { const k = listAfter(); if (k.length) keys.push({ cols: k }); } else keys.push({ cols: [cur.name] });
          typeDone = true; continue;
        }
        if (t.u === 'IDENTITY' || t.u === 'SERIAL' || t.u === 'BIGSERIAL' || t.u === 'AUTO_INCREMENT') { if (cur && !constraint) { cur.notNull = true; if (t.u !== 'IDENTITY' || true) keys.push({ cols: [cur.name], identity: true }); } }
        if (cur && !constraint) typeDone = true;
      }
      this.next();
    }
    // PostgreSQL serial / bigserial türü
    for (const m of meta) if (/^(big|small)?serial$/.test(m.type)) { m.notNull = true; if (!keys.some(k => k.cols.length === 1 && k.cols[0] === m.name)) keys.push({ cols: [m.name], identity: true }); }
    cols.meta = meta; cols.keys = keys;
    return cols;
  }

  // --- sorgu ---
  query() {
    this.deep();
    const st = this.peek(), w0 = this.namedOvers.length, icte = this.d === 'tsql' && this.i > 0 && this.k[this.i - 1].v === '(';
    const q = { type: 'query', ctes: [], body: null, orderBy: [], limit: null, recursive: false };
    if (this.atW('WITH')) {
      const w0 = this.next();
      if (this.eatW('RECURSIVE')) q.recursive = true;
      // T-SQL: WITH XMLNAMESPACES ('…' AS n) [, cte AS (…)] SELECT …
      if (this.d === 'tsql' && this.atW('XMLNAMESPACES') && this.atOp('(', 1)) { this.next(); this.skipBalanced(); q.xmlns = true; }
      if (!q.xmlns || this.eatOp(',')) do {
        const c0 = this.peek();
        const name = this.ident();
        if (!name) { this.issue('expected', this.peek(), 'CTE'); break; }
        let columns = null;
        if (this.atOp('(') && !this.looksQuery(1)) columns = this.nameList(); // Spark'ta AS yazılmayabilir: WITH w (SELECT …)
        this.eatW('AS');
        if (this.eatW('NOT')) this.eatW('MATERIALIZED'); else this.eatW('MATERIALIZED');
        let cq = null;
        if (this.eatOp('(')) {
          if (this.atW('INSERT', 'UPDATE', 'DELETE', 'MERGE')) {
            // PostgreSQL: WITH x AS (DELETE … RETURNING *) — DML ayrı ifade, CTE onun hedef tablosundan okur
            const d0 = this.cteDml; this.cteDml = true; const dml = this.statement(); this.cteDml = d0;
            this.expectOp(')');
            if (dml && dml.target) {
              if (q.ctes.length) { dml.withCtes = q.ctes.slice(); dml.onCtes = true; } // UPDATE … FROM aday: önceki adımları okur
              this.pre.push(dml);
              const tg = dml.target;
              const body = { type: 'select', id: ++this.ids, items: [{ star: { q: null }, expr: { k: 'star', q: null } }], from: [{ type: 'table', name: tg.name, parts: tg.parts || [tg.name], alias: null, s: dml.s, end: dml.end, line: dml.line }], where: null, groupBy: [], having: null, s: dml.s, end: dml.end, line: dml.line };
              // RETURNING listesi: adımın sütunları bunlardır (RETURNING t.id, aday.sira AS s); öteki adımın sütunu da dönebilir
              if (dml.donen && dml.donen.length) { body.items = dml.donen; body.from[0].alias = tg.alias || null; const ek = dml.kind === 'insert' ? [] : (dml.from || []).filter(f => f.type !== 'table' || f.name !== tg.name || (f.alias || null) !== (tg.alias || null)); if (ek.length) { body.from.push(...ek); body.sentetik = true; } }
              cq = { type: 'query', ctes: [], body, orderBy: [], limit: null, s: dml.s, end: dml.end, line: dml.line, returning: dml.kind };
            }
          } else { cq = this.query(); this.expectOp(')'); }
        }
        else this.issue('expected', this.peek(), '(');
        // PostgreSQL SEARCH / CYCLE
        while (this.atW('SEARCH', 'CYCLE')) { while (!this.eof() && !this.atW('SET', 'SELECT', 'INSERT', 'UPDATE', 'DELETE')) this.next(); while (this.atW('SET', 'USING', 'TO', 'DEFAULT')) this.next(), this.next(); }
        q.ctes.push(this.span({ name, columns, query: cq, recursive: q.recursive }, c0));
      } while (this.eatOp(','));
      // Kullanılmayan CTE silinirse hangi parça çıkar: tekse WITH ile birlikte, ilkse sonrakine kadar, değilse önceki virgülden
      if (!q.xmlns && !q.recursive && this.peek() && q.ctes.every(c => c.query && !c.query.returning)) q.ctes.forEach((c, i) => { c.kes = q.ctes.length === 1 ? { s: w0.s, end: this.peek().s } : i ? { s: q.ctes[i - 1].end, end: c.end } : { s: c.s, end: q.ctes[1].s }; });
      if (!this.atW('SELECT') && !this.atOp('(') && !this.atW('VALUES') && !this.tableCmd(0)) {
        // CTE'den sonra INSERT/UPDATE/DELETE gelebilir (T-SQL); çağıran ele alır
        q.body = null; q.trailing = this.peek() ? this.peek().u : null;
        this.undeep();
        return this.span(q, st);
      }
    }
    q.body = this.setExpr();
    // Spark / Databricks: DISTRIBUTE BY, CLUSTER BY, SORT BY (satırların bölümlere dağıtımı ve bölüm içi sıra; tablo ve sütun kökenini değiştirmez)
    for (let g = 0; g < 4 && this.d === 'databricks' && this.atW('DISTRIBUTE', 'CLUSTER', 'SORT') && this.isW(this.peek(1), 'BY'); g++) { const kw = this.next().u; this.next(); const l = this.orderList(); if (kw === 'SORT') q.orderBy = l; }
    if (this.atW('ORDER') && this.isW(this.peek(1), 'SIBLINGS') && this.isW(this.peek(2), 'BY')) { this.next(); this.next(); this.next(); q.orderBy = this.orderList(); } // Oracle hiyerarşi
    if (this.atW('ORDER') && this.isW(this.peek(1), 'BY')) { this.next(); this.next(); if (this.atW('ALL') && !this.exprStart(this.peek(1))) { this.next(); q.orderBy = []; q.orderAll = true; this.eatW('ASC', 'DESC'); if (this.eatW('NULLS')) this.eatW('FIRST', 'LAST'); } else q.orderBy = this.orderList(); }
    if (this.namedOvers.length > w0 && q.body && q.body.windows) this.bindWindows(q.body, w0);
    this.limitClause(q);
    if (this.d === 'bigquery' || this.d === 'databricks') { // (SELECT …) AS t |> …
      const tk = this.atW('AS') && this.isNameTok(this.peek(1)) ? this.peek(1) : null; if (tk && this.atOp('|', 2) && this.atOp('>', 3)) { this.next(); this.next(); }
      if (this.atBoru()) this.boru(q, tk && tk.v);
    }
    // T-SQL: alt sorguda her kolun kendi TOP … ORDER BY'ı olabilir: (SELECT TOP (5) … ORDER BY x UNION SELECT TOP (5) … ORDER BY y).
    // En dış sorguda bu yazım hatadır (Microsoft, ORDER BY belgesi: kısıtlama yalnız en dış sorguda), orada okunmaz.
    for (let kol = 0; icte && (q.orderBy.length || q.limit); kol++) {
      const devam = this.atW('UNION', 'INTERSECT', 'EXCEPT'); if (!devam && !kol) break;
      const set = q.body && q.body.type === 'set' ? q.body : null, son = set ? set.right : q.body;
      if (!son || son.type !== 'select' || !(son.top || q.limit)) break;
      const dal = { type: 'query', ctes: [], body: son, orderBy: q.orderBy, limit: q.limit, recursive: false, s: son.s, end: this.lastEnd, line: son.line };
      q.orderBy = []; q.limit = null;
      if (set) { set.right = dal; set.end = dal.end; } else q.body = dal;
      if (!devam) break;
      q.body = this.setExpr(q.body);
      if (this.atW('ORDER') && this.isW(this.peek(1), 'BY')) { this.next(); this.next(); q.orderBy = this.orderList(); }
      this.limitClause(q);
    }
    if (this.atW('FOR')) {
      // FOR XML / FOR JSON / FOR UPDATE
      this.next(); while (!this.eof() && !this.atOp(';') && !this.atOp(')') && !(this.peek().t === 'word' && STMT_START.has(this.peek().u) && this.peek().u !== 'UPDATE')) { if (this.atOp('(')) this.skipBalanced(); else this.next(); }
    }
    if (this.atW('OPTION') && this.atOp('(', 1)) { this.next(); this.skipBalanced(); }
    let ilk = q.body; while (ilk && ilk.type === 'set') ilk = ilk.left; // SELECT … INTO yeni FROM a UNION ALL SELECT … FROM b: hedef ilk koldadır
    const into = ilk && ilk.into; if (into) q.into = into;
    this.undeep();
    return this.span(q, st);
  }
  limitClause(q) {
    const s0 = this.peek();
    for (let guard = 0; guard < 4; guard++) {
      if (this.atW('LIMIT')) { this.next(); const a = this.expr(); let b = null; if (this.eatOp(',')) b = this.expr(); else if (this.eatW('OFFSET')) { b = this.expr(); this.eatW('ROW', 'ROWS'); } q.limit = { kind: 'LIMIT', a, b }; continue; }
      if (this.atW('OFFSET')) { this.next(); this.expr(); this.eatW('ROW', 'ROWS'); q.limit = q.limit || { kind: 'OFFSET' }; continue; }
      // T-SQL: FETCH sayfalamada yalnız OFFSET'ten sonra gelir; noktalı virgülsüz betikte SELECT'ten sonraki FETCH NEXT FROM imleç ayrı ifadedir
      if (this.atW('FETCH') && this.d === 'tsql' && (!q.limit || !this.isW(this.peek(1), 'FIRST', 'NEXT') || this.isW(this.peek(2), 'FROM'))) break;
      if (this.atW('FETCH')) { this.next(); this.eatW('FIRST', 'NEXT'); if (!this.atW('ROW', 'ROWS')) this.expr(); this.eatW('PERCENT'); this.eatW('ROW', 'ROWS'); this.eatW('ONLY'); if (this.eatW('WITH')) this.eatW('TIES'); q.limit = { kind: 'FETCH' }; continue; }
      break;
    }
    if (q.limit) { q.limit.s = s0.s; q.limit.end = this.lastEnd; q.limit.line = s0.line; }
  }
  setExpr(ilk) {
    let left = ilk || this.setTerm();
    // BigQuery: LEFT|FULL|INNER [OUTER] UNION ALL BY NAME … (eşleşmeyen sütunları ne yapacağını söyler; birleşen kaynaklar aynıdır)
    const outerSet = () => { if (this.d !== 'bigquery' || !this.atW('LEFT', 'FULL', 'INNER', 'OUTER')) return 0; const o = this.isW(this.peek(1), 'OUTER') ? 2 : 1; return this.isW(this.peek(o), 'UNION', 'INTERSECT', 'EXCEPT') ? o : 0; };
    let links = 0;
    while (this.atW('UNION', 'INTERSECT', 'EXCEPT', 'MINUS') || outerSet()) {
      this.chain(++links, LIMITS.kol);
      let yan = outerSet() ? this.peek().u : null; for (let o = outerSet(); o > 0; o--) this.next();
      const st = this.peek(); const op = this.next().u;
      let all = false;
      if (this.eatW('ALL')) all = true; else this.eatW('DISTINCT');
      const opEnd = this.lastEnd;
      // BigQuery: UNION ALL BY NAME vb.
      let byName = false, liste = null; if (this.atW('BY') && this.isW(this.peek(1), 'NAME')) { this.next(); this.next(); byName = true; if (this.atW('ON') && this.atOp('(', 1)) { this.next(); liste = this.nameList(); } }
      if (this.d === 'bigquery' && this.atW('STRICT', 'CORRESPONDING')) { if (this.next().u === 'STRICT') this.eatW('CORRESPONDING'); else yan = yan || 'INNER'; if (this.eatW('BY')) liste = this.nameList(); byName = true; }
      const right = this.setTerm();
      left = this.span({ type: 'set', op, all, left, right, byName, yan, liste, opAt: { s: st.s, end: opEnd } }, st);
      left.s = left.left.s;
    }
    return left;
  }
  setTerm() {
    if (this.atOp('(') && this.looksQuery(1)) {
      this.next(); const q = this.query(); this.expectOp(')');
      return q;
    }
    if (this.atW('SELECT')) return this.select();
    if (this.atW('FROM') && (this.d === 'bigquery' || this.d === 'databricks')) return this.fromTek();
    if (this.atW('VALUES')) { const v = this.values(); if (this.d === 'databricks' && (this.atW('AS') || (this.isIdent(this.peek()) && this.atOp('(', 1)))) { this.aliasOpt(false); if (this.atOp('(')) v.names = this.nameList(); } return v; } // Spark: VALUES (1, 2) AS t(a, b)
    if (this.atW('TABLE')) { const st = this.next(); this.eatW('ONLY'); const name = this.objectName(); if (this.d === 'postgres') this.eatOp('*'); return this.span({ type: 'select', id: ++this.ids, items: [{ star: { q: null }, expr: { k: 'star' } }], from: [{ type: 'table', ...name, alias: null }], where: null, groupBy: [], having: null }, st); }
    this.issue('expected', this.peek(), 'SELECT');
    return { type: 'select', id: ++this.ids, items: [], from: [], where: null, groupBy: [], having: null, empty: true, s: this.lastEnd, end: this.lastEnd, line: this.peek() ? this.peek().line : 1 };
  }
  values() {
    const st = this.next(); const rows = [];
    do {
      if (this.atW('ROW')) this.next();
      if (this.eatOp('(')) { rows.push(this.exprList()); this.expectOp(')'); }
      else { rows.push([this.expr()]); }
    } while (!(this.atOp(',') && (this.isW(this.peek(1), 'VALUES') || (this.isNameTok(this.peek(1)) && !this.atOp('(', 1) && this.d === 'databricks'))) && this.eatOp(','));
    return this.span({ type: 'values', rows }, st);
  }
  select() {
    const st = this.next(), w0 = this.namedOvers.length, pf = this.pendingFrom; this.pendingFrom = null;
    const sel = { type: 'select', id: ++this.ids, distinct: false, distinctOn: null, top: null, items: [], from: [], where: null, groupBy: [], having: null, qualify: null, hier: null, into: null };
    for (let g = 0; g < 6; g++) {
      if (this.eatW('ALL')) continue;
      if (this.atW('DISTINCT', 'DISTINCTROW', 'UNIQUE')) { const d0 = this.next(); sel.distinct = true; sel.distinctAt = { s: d0.s, end: this.peek() ? this.peek().s : d0.e }; if (this.atW('ON') && this.atOp('(', 1)) { this.next(); this.next(); sel.distinctOn = this.exprList(); this.expectOp(')'); } continue; }
      if (this.atW('TOP') && !this.topAd(this.peek())) {
        const t0 = this.next();
        if (this.atOp('(') && this.isW(this.peek(1), 'SELECT', 'WITH')) { const s0 = this.next(), q = this.query(); this.expectOp(')'); (sel.hier = sel.hier || []).push(this.span({ k: 'subq', query: q }, s0)); } // TOP (SELECT sayi FROM #ayar)
        else if (this.atOp('(')) { this.next(); this.expr(); this.expectOp(')'); } else this.next();
        const pct = !!this.eatW('PERCENT'); if (this.atW('WITH') && this.isW(this.peek(1), 'TIES', 'APPROXIMATE')) { this.next(); this.next(); }
        sel.top = { percent: pct, line: t0.line, s: t0.s, end: this.lastEnd }; continue;
      }
      if (this.atW('SQL_CALC_FOUND_ROWS', 'STRAIGHT_JOIN', 'HIGH_PRIORITY', 'SQL_NO_CACHE', 'SQL_CACHE', 'SQL_BIG_RESULT', 'SQL_SMALL_RESULT', 'SQL_BUFFER_RESULT')) { this.next(); continue; }
      if (this.atW('AS') && this.isW(this.peek(1), 'STRUCT', 'VALUE')) { this.next(); this.next(); continue; }
      break;
    }
    if (!this.atW('FROM')) {
      do {
        // BigQuery ve Snowflake seçim listesinin sonundaki virgüle izin verir: SELECT a, b, FROM t
        if ((this.d === 'bigquery' || this.d === 'snowflake') && sel.items.length && (this.atW('FROM', 'WHERE', 'GROUP', 'ORDER', 'LIMIT', 'WINDOW', 'QUALIFY', 'HAVING', 'UNION', 'EXCEPT', 'INTERSECT') || this.atOp(')') || this.atOp(';') || this.eof())) break;
        const it = this.selectItem(); sel.items.push(it);
        // SQL*Plus: &ek_sutunlar satırı sonundaki virgülü kendi getirir; ardından j.miktar ya da nvl(… gelirse yeni sütundur, takma ad değil
        if (this.d === 'oracle' && it.expr && it.expr.k === 'param' && this.sql[it.s] === '&' && !this.atOp(',') && !this.atW('FROM')) { if (it.alias && (this.atOp('.') || this.atOp('('))) { this.i--; it.alias = null; this.ekSutun = true; } else if (!it.alias && this.peek() && (this.peek().t !== 'op' || this.atOp('(')) && !this.atW('INTO', 'BULK', 'WHERE', 'UNION')) this.ekSutun = true; }
        // Spark: posexplode(x) AS (sira, deger): aynı ifadeden birden çok sütun
        if (this.d === 'databricks' && !it.star && !it.alias && this.k[this.i - 1] && this.isW(this.k[this.i - 1], 'AS') && this.atOp('(')) { const ns = this.nameList(); it.alias = ns[0] || null; for (const n of ns.slice(1)) sel.items.push({ ...it, alias: n }); }
      } while (this.eatOp(',') || (this.ekSutun && !(this.ekSutun = false)));
    }
    if (this.atW('BULK') && this.isW(this.peek(1), 'COLLECT')) { this.next(); this.next(); sel.plInto = true; } // PL/SQL
    if (this.atW('INTO') && !this.isW(this.peek(1), 'OUTFILE', 'DUMPFILE')) {
      this.next(); this.eatW('TEMP', 'TEMPORARY', 'UNLOGGED'); this.eatW('TABLE');
      if (this.plpgsql) this.eatW('STRICT');
      const t = this.peek();
      if (t && (t.t !== 'param' || (this.d === 'tsql' && this.atOp('.', 1))) && !sel.plInto && (this.d === 'tsql' || (this.d === 'postgres' && !this.plpgsql) || this.d === 'sqlite')) sel.into = this.objectName();
      else { sel.intoAd = []; while (!this.eof() && !this.atW('FROM', 'WHERE', 'GROUP', 'ORDER', 'UNION') && !this.atOp(';') && !this.atOp(')')) { const x = this.next(); if (x.t === 'word' || x.t === 'qid') sel.intoAd.push(x.v); } }
    }
    // Spark: FROM kaynak SELECT … (FROM önde yazılmış). Hive'da her INSERT'in SELECT'i kendi FROM'unu da yazabilir; o zaman geçerli olan odur,
    // öndeki kaynak ondan farklıysa hiçbir SELECT'e bağlanamadığı bildirilir.
    const f0 = this.peek();
    if (this.eatW('FROM')) {
      sel.from = this.fromList();
      const ad = l => l.map(x => x.name || '').join(',').toLowerCase();
      if (pf && ad(pf) !== ad(sel.from)) this.issue('unsupported', f0, 'FROM … INSERT … FROM');
    } else if (pf) sel.from = pf;
    if (this.eatW('WHERE')) sel.where = this.expr();
    // Oracle hiyerarşik sorgu
    for (let g = 0; g < 2; g++) {
      if (this.atW('START') && this.isW(this.peek(1), 'WITH')) { this.next(); this.next(); (sel.hier = sel.hier || []).push(this.expr()); continue; }
      if (this.atW('CONNECT') && this.isW(this.peek(1), 'BY')) { this.next(); this.next(); this.eatW('NOCYCLE'); (sel.hier = sel.hier || []).push(this.expr()); continue; }
    }
    if (this.atW('GROUP') && this.isW(this.peek(1), 'BY')) {
      this.next(); this.next();
      // GROUP BY ALL (Databricks, Snowflake, DuckDB): seçilen toplama olmayan bütün sütunlar
      if (this.atW('ALL') && !this.atOp('(', 1) && !this.exprStart(this.peek(1))) { this.next(); sel.groupByAll = true; }
      else this.eatW('ALL', 'DISTINCT');
      if (!sel.groupByAll) do {
        if (this.atW('GROUPING') && this.isW(this.peek(1), 'SETS')) { this.next(); this.next(); const g = this.primary(); sel.groupBy.push(g); continue; }
        if (this.atW('ROLLUP', 'CUBE') && this.atOp('(', 1)) { const g = this.primary(); sel.groupBy.push(...(g.args || [g])); sel.rollup = true; continue; }
        if (this.atOp('(') && this.atOp(')', 1)) { this.next(); this.next(); continue; }
        sel.groupBy.push(this.expr()); if (this.d === 'mysql' || this.d === 'sqlite') this.eatW('ASC', 'DESC');
      } while (this.eatOp(','));
      if (this.atW('WITH') && this.isW(this.peek(1), 'ROLLUP', 'CUBE')) { this.next(); this.next(); sel.rollup = true; }
      if (this.atW('GROUPING') && this.isW(this.peek(1), 'SETS') && this.atOp('(', 2)) { this.next(); this.next(); this.primary(); } // Spark, Hive: GROUP BY a, b GROUPING SETS ((a, b), a)
    }
    if (this.eatW('HAVING')) sel.having = this.expr();
    if (this.atW('MODEL') && this.modelAhead(this.peek())) this.modelClause(sel);
    if (this.d === 'bigquery' && this.eatW('QUALIFY')) sel.qualify = this.expr(); // BigQuery: QUALIFY, WINDOW'dan önce yazılır
    if (this.atW('WINDOW')) { this.next(); sel.windows = new Map(); do { const w0 = this.peek(); const nm = this.ident(); this.eatW('AS'); if (this.atOp('(')) { const ov = this.overSpec(); if (nm) sel.windows.set(nm.toLowerCase().replace(TR_FOLD, trFold), this.span(ov, w0)); } } while (this.eatOp(',')); }
    if (this.eatW('QUALIFY')) sel.qualify = this.expr();
    if (this.namedOvers.length > w0) this.bindWindows(sel, w0);
    return this.span(sel, st);
  }
  selectItem() {
    const st = this.peek();
    if (this.atOp('*')) {
      this.next(); const it = { star: { q: null }, expr: { k: 'star', q: null } };
      this.starModifiers(it); return this.span(it, st);
    }
    let e = this.expr();
    const it = { expr: e, alias: null };
    if (e.k === 'star') { it.star = { q: e.q }; this.starModifiers(it); return this.span(it, st); }
    // T-SQL: Ad = ifade ; @degisken = ifade
    if (e.k === 'bin' && e.op === '=' && this.d === 'tsql') {
      if (e.l.k === 'col' && e.l.parts.length === 1 && !this.atW('AS')) { it.alias = e.l.parts[0]; it.aliasAt = { s: e.l.s, end: e.l.end }; it.expr = e.r; it.assignAlias = true; }
      else if (e.l.k === 'param') { it.assignVar = true; it.expr = e.r; }
    }
    if (!it.alias) { it.alias = this.aliasOpt(true); it.aliasAt = this.aliasAt; }
    return this.span(it, st);
  }
  starModifiers(it) {
    // BigQuery: * EXCEPT (a, b)   * REPLACE (x AS y)   Snowflake: * EXCLUDE (...)
    //            * ILIKE 'net_%'   * RENAME (a AS b) — parantezsiz tek sütun da olur
    if (this.d === 'snowflake' && this.atW('ILIKE') && this.peek(1) && this.peek(1).t === 'str') { this.next(); it.star.ilike = this.next().v; }
    if (this.atW('EXCEPT', 'EXCLUDE') && this.atOp('(', 1)) { this.next(); it.star.except = this.disAdlar(); }
    else if ((this.d === 'snowflake' || this.d === 'postgres') && this.atW('EXCLUDE') && this.isIdent(this.peek(1))) { this.next(); it.star.except = [this.ident()]; }
    if (this.atW('REPLACE') && this.atOp('(', 1)) { this.next(); this.skipBalanced(); }
    if (this.d === 'snowflake' && this.atW('RENAME') && (this.atOp('(', 1) || this.isIdent(this.peek(1)))) {
      this.next(); const par = this.eatOp('('); it.star.rename = [];
      do { const a = this.ident(); this.eatW('AS'); const b = this.ident(); if (a && b) it.star.rename.push([a, b]); else break; } while (par && this.eatOp(','));
      if (par) this.expectOp(')');
    }
  }
  // EXCEPT (a, b.alan): yapı sütununun bir alanı çıkarılırsa sütunun kendisi kalır
  disAdlar() {
    const out = []; if (!this.eatOp('(')) return out;
    while (!this.eof() && !this.atOp(')')) { const n = this.ident(); if (!n) { this.next(); continue; } if (this.atOp('.')) while (this.eatOp('.')) this.ident(); else out.push(n); this.eatOp(','); }
    this.expectOp(')'); return out;
  }
  fromList() {
    const out = [];
    do { out.push(this.joinTree()); } while (this.eatOp(','));
    return out;
  }
  joinKind() {
    // Join anahtar sözcüklerini okur; join değilse null döner (konum değişmez)
    const save = this.i;
    let natural = false;
    if (this.eatW('NATURAL')) natural = true;
    let kind = null, yari = null;
    // Snowflake ASOF JOIN soldaki her satırı tutar (LEFT gibi). Spark SEMI/ANTI JOIN, LEFT SEMI/ANTI ile aynıdır. DIRECTED yalnız işlem sırasını belirler.
    if (this.atW('ASOF', 'SEMI', 'ANTI') && this.isW(this.peek(1), 'JOIN')) { const y = this.next().u; this.next(); return { kind: 'LEFT', natural, yari: y === 'ASOF' ? null : y }; }
    if (this.atW('DIRECTED') && this.isW(this.peek(1), 'JOIN')) this.next();
    if (this.d === 'databricks' && this.atW('LEFT', 'INNER') && this.isW(this.peek(1), 'ASOF') && this.isW(this.peek(2), 'JOIN')) { const k = this.next().u; this.next(); this.next(); return { kind: k, natural }; }
    if (this.d === 'oracle' && this.atW('JOIN') && this.isW(this.peek(1), 'TO') && this.isW(this.peek(2), 'ONE') && this.atOp('(', 3)) { this.next(); this.next(); this.next(); return { kind: 'CROSS', natural }; } // Oracle 23ai: JOIN TO ONE (d, l) — bağ yabancı anahtardan kurulur, ON yazılmaz
    if (this.atW('JOIN')) { this.next(); kind = 'INNER'; }
    else if (this.atW('STRAIGHT_JOIN')) { this.next(); kind = 'INNER'; }
    else if (this.atW('INNER')) { this.next(); while (this.atW(...JOIN_HINT)) this.next(); if (this.eatW('JOIN')) kind = 'INNER'; }
    else if (this.atW('LEFT', 'RIGHT', 'FULL')) {
      const k = this.next().u; this.eatW('OUTER');
      if (this.atW('SEMI', 'ANTI')) yari = this.next().u; // yalnız soldaki satırlar kalır: sağın sütunu sonuca girmez, satır çoğalmaz
      while (this.atW(...JOIN_HINT)) this.next();
      if (this.eatW('JOIN')) kind = k;
    }
    else if (this.atW('CROSS')) { this.next(); if (this.eatW('JOIN')) kind = 'CROSS'; else if (this.eatW('APPLY')) kind = 'CROSS APPLY'; }
    else if (this.atW('OUTER') && this.isW(this.peek(1), 'APPLY')) { this.next(); this.next(); kind = 'OUTER APPLY'; }
    if (!kind) { this.i = save; return null; }
    return { kind, natural, yari };
  }
  joinTree(ilk) {
    this.deep();
    let left = ilk || this.tablePrimary();
    for (;;) {
      const st = this.peek();
      // Spark / Hive: FROM t LATERAL VIEW [OUTER] explode(dizi) ad [AS s1, s2] = CROSS JOIN LATERAL explode(dizi) AS ad (s1, s2)
      if (this.d === 'databricks' && this.atW('LATERAL') && this.isW(this.peek(1), 'VIEW')) {
        this.next(); this.next(); this.eatW('OUTER'); const f0 = this.peek(), name = this.objectName();
        if (!name || !this.atOp('(')) { this.issue('unexpected', this.peek()); break; }
        const src = { type: 'func', name: name.name, parts: name.parts, fn: this.call(name.parts.join('.'), name), lateral: true };
        src.alias = this.isIdent(this.peek()) && !this.notAlias(this.peek()) ? this.next().v : null;
        if (this.eatW('AS') || (src.alias && this.isIdent(this.peek()) && !this.notAlias(this.peek()) && !this.atW('LATERAL'))) { src.colAliases = []; do { const c = this.ident(); if (c) src.colAliases.push(c); } while (this.eatOp(',')); }
        left = this.span({ type: 'join', kind: 'CROSS', natural: false, left, right: this.span(src, f0), on: null, using: null }, st);
        left.s = left.left.s; left.line = st.line; continue;
      }
      // ClickHouse: FROM t [LEFT] ARRAY JOIN dizi AS x, dizi2 AS y — aynı satırın dizisi açılır, başka tablo değildir
      if ((this.atW('ARRAY') && this.isW(this.peek(1), 'JOIN')) || (this.atW('LEFT') && this.isW(this.peek(1), 'ARRAY') && this.isW(this.peek(2), 'JOIN'))) {
        this.eatW('LEFT'); this.next(); this.next(); do { this.expr(); if (this.eatW('AS')) this.ident(); } while (this.eatOp(',')); continue;
      }
      const jk = this.joinKind();
      if (!jk) {
        // a JOIN b JOIN c ON k1 ON k2 = a JOIN (b JOIN c ON k1) ON k2: ikinci ON, koşulu henüz yazılmamış en yakın birleşimindir
        if (!this.atW('ON') && !this.atW('USING')) break;
        let up = null, p = left; const open = x => x.type === 'join' && !x.on && !x.using && !x.natural && !/CROSS|APPLY/.test(x.kind);
        while (p.type === 'join' && !open(p)) { up = p; p = p.left; }
        if (!up || p.type !== 'join') break;
        const us = this.next().u === 'USING'; up.left = p.right; for (let q = left; ; q = q.left) { q.s = p.right.s; if (q === up) break; }
        const s0 = p.left.s, line = p.line;
        left = this.span({ type: 'join', kind: p.kind, natural: false, left: p.left, right: left, on: us ? null : this.expr(), using: us ? this.nameList() : null }, st); left.s = s0; left.line = line;
        continue;
      }
      const right = this.tablePrimary();
      const j = { type: 'join', kind: jk.kind, natural: jk.natural, left, right, on: null, using: null, ...(jk.yari ? { yari: jk.yari } : {}) };
      let near = null;
      if (this.atW('MATCH_CONDITION') && this.atOp('(', 1)) { this.next(); near = this.primary(); } // ASOF JOIN: en yakın zaman koşulu
      if (this.eatW('ON')) j.on = this.expr();
      else if (this.atW('USING')) { this.next(); j.using = this.nameList(); if (this.d === 'postgres' && this.atW('AS') && this.isNameTok(this.peek(1))) { this.next(); j.usingAd = this.next().v; } }
      if (near) j.on = j.on ? this.span({ k: 'bin', op: 'AND', l: near, r: j.on }, near) : near;
      left = this.span(j, st);
      left.s = left.left.s; left.line = st.line;
    }
    this.undeep();
    return left;
  }
  tablePrimary() {
    const st = this.peek();
    let src;
    if (this.d === 'tsql') this.eatOp('::'); // FROM ::fn_trace_gettable(…)
    let lateral = !!this.eatW('LATERAL');
    if (this.d === 'postgres' && this.atW('ONLY') && ((this.peek(1) && this.peek(1).t === 'param') || (this.isNameTok(this.peek(1)) && !this.isW(this.peek(1), 'AS') && !(this.peek(1).t === 'word' && CLAUSE_STOP.has(this.peek(1).u))))) this.next(); // PostgreSQL: FROM ONLY tablo (miras alan tablolar hariç)
    const yalniz = this.d === 'postgres' && this.atW('ONLY') && this.atOp('(', 1) && this.isNameTok(this.peek(2)); if (yalniz) { this.next(); this.next(); } // FROM ONLY (tablo)
    const rows0 = this.d === 'postgres' && this.atW('ROWS') && this.isW(this.peek(1), 'FROM') && this.atOp('(', 2) ? this.next() : null; // PostgreSQL: ROWS FROM (f(…), g(…))
    if (this.d === 'databricks' && this.atW('STREAM') && this.isNameTok(this.peek(1)) && this.atOp('(', 2)) this.next(); // FROM STREAM read_files(…)
    // Snowflake / Databricks / PostgreSQL: FROM VALUES (…), (…) — parantezsiz satır listesi (sütunlar column1, column2…)
    if (rows0) { this.next(); this.next(); const args = []; do { args.push(this.expr()); if (this.atW('AS') && this.atOp('(', 1)) { this.next(); this.skipBalanced(); } } while (this.eatOp(',')); this.expectOp(')'); src = { type: 'func', name: 'ROWS FROM', parts: ['ROWS FROM'], fn: this.span({ k: 'fn', name: 'ROWS FROM', u: 'ROWS FROM', args }, rows0), lateral }; if (this.atW('WITH') && this.isW(this.peek(1), 'ORDINALITY')) { this.next(); this.next(); src.ordinality = true; } }
    else if (this.atW('VALUES') && (this.atOp('(', 1) || (this.d === 'databricks' && this.peek(1) && ['num', 'str'].includes(this.peek(1).t)))) { const v = this.values(); src = { type: 'values', values: v, implicitNames: true }; }
    else if (this.atOp('(')) {
      // ((SELECT …) AS x LEFT JOIN …): ilk parantez sorguyu değil join'i sarar; iç parantezin ardından takma ad ya da JOIN geliyorsa böyledir
      if (this.isW(this.peek(1), 'SELECT', 'WITH') || this.fromCmd(1) || this.tableCmd(1) || (this.atOp('(', 1) && this.looksQuery(1) && !this.wrapsJoin())) {
        this.next(); const q = this.query(); this.expectOp(')');
        src = { type: 'subquery', query: q, lateral };
      } else if (this.d === 'tsql' && this.isW(this.peek(1), 'INSERT', 'UPDATE', 'DELETE', 'MERGE')) {
        // T-SQL: INSERT INTO arsiv SELECT … FROM (DELETE FROM kuyruk OUTPUT deleted.*) d: iç ifade ayrı bir yazmadır, dıştaki onun hedefinden okur
        this.next(); const s0 = this.peek(), dml = this.statement(); this.expectOp(')');
        if (!dml || !dml.target) return this.span({ type: 'unknown' }, st);
        this.pre.push(dml);
        const tg = dml.target, at = { s: s0.s, end: this.lastEnd, line: s0.line };
        const body = { type: 'select', id: ++this.ids, items: [{ star: { q: null, whole: true }, expr: { k: 'star', q: null } }], from: [{ type: 'table', name: tg.name, parts: tg.parts || [tg.name], alias: null, ...at }], where: null, groupBy: [], having: null, ...at };
        src = { type: 'subquery', query: { type: 'query', ctes: [], body, orderBy: [], limit: null, ...at, returning: dml.kind }, lateral };
      } else if (this.isW(this.peek(1), 'VALUES')) {
        this.next(); const v = this.values(); this.expectOp(')');
        src = { type: 'values', values: v };
      } else {
        this.next(); let inner = this.joinTree();
        // MySQL: a LEFT JOIN (b, c) ON …: parantez içindeki virgül çapraz birleşimdir
        while (this.atOp(',')) { const c0 = this.next(), right = this.joinTree(), s0 = inner.s; inner = this.span({ type: 'join', kind: 'CROSS', natural: false, left: inner, right, on: null, using: null }, c0); inner.s = s0; }
        this.expectOp(')');
        src = inner; if (src.type === 'join') { this.span(src, st); if (this.d !== 'tsql' && (this.atW('AS') || (this.d === 'postgres' && this.isIdent(this.peek()) && !this.notAlias(this.peek())))) { this.aliasOpt(false); if (this.atOp('(')) this.colDefNames(); } return src; } // (a CROSS JOIN b) AS x (s1, s2)
      }
    } else if (this.tplParam(this.peek()) || (this.isNameTok(this.peek()) && !(this.peek().t === 'word' && CLAUSE_STOP.has(this.peek().u) && !this.atOp('(', 1)))) {
      const name = this.objectName(true);
      // Snowflake anlamsal görünüm sorgusu: SEMANTIC_VIEW(db.sema.gorunum DIMENSIONS … METRICS … WHERE …) → görünüm okunur
      if (this.d === 'snowflake' && /^SEMANTIC_VIEW$/i.test(name.parts[name.parts.length - 1]) && this.atOp('(')) {
        this.next(); const sv = this.objectName() || { name: 'SEMANTIC_VIEW', parts: ['SEMANTIC_VIEW'] }; let dep = 0;
        while (!this.eof()) { if (this.atOp('(')) dep++; else if (this.atOp(')')) { if (dep === 0) break; dep--; } this.next(); }
        this.expectOp(')'); src = { type: 'table', name: sv.name, parts: sv.parts, semanticView: true };
      } else if (this.d === 'databricks' && /^STREAM$/i.test(name.name) && (this.atOp('(') || (this.isNameTok(this.peek()) && !this.isW(this.peek(), 'AS')))) {
        // Lakeflow / DLT: STREAM(live.kaynak) ya da STREAM kaynak — akış olarak okunan tablo
        const par = this.eatOp('('); const inner = this.objectName();
        if (par && this.atOp('(')) { const fn = this.call(inner.parts.join('.'), inner); this.expectOp(')'); src = { type: 'func', name: inner.name, parts: inner.parts, fn, lateral, stream: true }; } else {
        if (par) this.expectOp(')');
        const pp = inner.parts.length === 2 && /^live$/i.test(inner.parts[0]) ? inner.parts.slice(1) : inner.parts;
        src = { type: 'table', name: pp.join('.'), parts: pp, stream: true }; }
      } else if (this.atOp('(') && !this.isTableHintParen()) {
        const fn = this.call(name.parts.join('.'), name);
        src = { type: 'func', name: name.name, parts: name.parts, fn, lateral };
        // T-SQL: OPENDATASOURCE('…', '…').vt.sema.tablo — okunan, uzak sunucudaki tablodur
        if (this.d === 'tsql' && fn.u === 'OPENDATASOURCE' && this.atOp('.') && (this.isNameTok(this.peek(1)) || this.atOp('.', 1))) { while (this.atOp('.')) this.next(); const o = this.objectName(); src = { type: 'table', name: o.name, parts: o.parts }; }
        if (this.atW('WITH') && this.isW(this.peek(1), 'ORDINALITY')) { this.next(); this.next(); src.ordinality = true; } // PostgreSQL
      } else { const pp = this.d === 'databricks' && name.parts.length === 2 && /^live$/i.test(name.parts[0]) ? name.parts.slice(1) : name.parts; src = { type: 'table', name: pp.join('.'), parts: pp }; } // live.tablo = aynı hattaki tablo
      if (this.atW('PARTITION', 'SUBPARTITION') && (this.atOp('(', 1) || (this.isW(this.peek(1), 'FOR') && this.atOp('(', 2)))) { this.next(); this.eatW('FOR'); this.skipBalanced(); } // Oracle, MySQL: FROM satis PARTITION (p1) s
      if (yalniz) this.expectOp(')');
      if (this.d === 'postgres') this.eatOp('*'); // FROM ust*: miras alanlar dahil
      // zaman yolculuğu / örnekleme
      if (this.d === 'tsql' && this.atW('FOR') && this.isW(this.peek(1), 'PATH')) { this.next(); this.next(); } // en kısa yol: FROM kisi FOR PATH AS p2 (FOR XML gibi okunup WHERE'i düşürüyordu)
      if (this.atW('FOR') && this.isW(this.peek(1), 'SYSTEM_TIME', 'SYSTEM_VERSIONING')) {
        this.next(); this.next();
        if (this.atW('AS') && this.isW(this.peek(1), 'OF')) { this.next(); this.next(); this.expr(); }
        else if (this.eatW('FROM')) { this.expr(); this.eatW('TO'); this.expr(); }
        else if (this.eatW('BETWEEN')) { this.primary(); this.eatW('AND'); this.expr(); }
        else if (this.eatW('CONTAINED')) { this.eatW('IN'); this.skipBalanced(); }
        else this.eatW('ALL');
      }
      if (this.d === 'databricks' && this.atW('VERSION', 'TIMESTAMP') && this.isW(this.peek(1), 'AS') && this.isW(this.peek(2), 'OF')) { this.next(); this.next(); this.next(); this.expr(); }
      // Oracle / BigQuery / Snowflake: AS OF TIMESTAMP|SCN ifade, VERSIONS BETWEEN …, AT(…)/BEFORE(…)
      if (this.atW('AS') && this.isW(this.peek(1), 'OF') && this.d !== 'tsql') { this.next(); this.next(); this.eatW('TIMESTAMP', 'SCN', 'SYSTEM'); this.eatW('TIME'); this.expr(); }
      if (this.atW('VERSIONS') && this.isW(this.peek(1), 'BETWEEN')) { this.next(); this.next(); this.eatW('TIMESTAMP', 'SCN'); this.primary(); this.eatW('AND'); this.expr(); }
      if (this.atW('FOR') && this.isW(this.peek(1), 'SYSTEM_TIME') === false && this.isW(this.peek(1), 'SYSTEM') && this.d === 'bigquery') { this.next(); this.next(); this.eatW('TIME'); this.eatW('AS'); this.eatW('OF'); this.expr(); }
    } else if (this.inCopy && this.peek() && this.peek().t === 'str') { // Databricks: COPY INTO t FROM (SELECT … FROM 's3://…')
      const t = this.next(); src = { type: 'table', name: t.v, parts: [t.v], tableVar: true };
    } else if (this.peek() && this.peek().t === 'param' && ((this.d === 'oracle' && this.peek().v[0] === '&') || (this.d === 'postgres' && this.atOp('.', 1)) || ((this.d === 'snowflake' ? /^\$[A-Za-z_]/.test(this.peek().v) : this.peek().v[0] === '@') && this.atOp('.', 1) && this.isNameTok(this.peek(2)) && !this.atOp('(', 3)))) { // OHDSI SqlRender: FROM @sema.tablo // SQL*Plus: FROM &sema..tablo
      const t = this.peek(), o = this.objectName(true) || (this.next(), { name: t.v, parts: [t.v] }); src = { type: 'table', name: o.name, parts: o.parts };
    } else if (this.d === 'tsql' && this.peek() && this.peek().t === 'param' && this.atOp('.', 1) && this.isNameTok(this.peek(2)) && this.atOp('(', 3)) { // T-SQL: FROM @xml.nodes('/a/b') AS x(n)
      const t = this.next(); this.next(); const m = this.next(), nm = t.v + '.' + m.v;
      src = { type: 'func', name: nm, parts: [t.v, m.v], fn: this.call(nm, null, t), lateral };
    } else if (this.peek() && this.peek().t === 'param') {
      const t = this.next(); src = { type: 'table', name: t.v, parts: [t.v], tableVar: true };
      if (this.d === 'snowflake' && t.v[0] === '@' && this.atOp('(')) this.skipBalanced(); // @asama/x.csv (FILE_FORMAT => bicim)
    } else {
      this.issue('unexpected', this.peek());
      if (this.peek() && !(this.peek().t === 'op' && [')', ',', ';'].includes(this.peek().v)) && !(this.peek().t === 'word' && CLAUSE_STOP.has(this.peek().u))) this.next();
      return this.span({ type: 'unknown' }, st);
    }
    if (this.d === 'snowflake' && this.atW('CHANGES') && this.atOp('(', 1)) { this.next(); this.skipBalanced(); } // CHANGES (INFORMATION => DEFAULT) AT (…) [END (…)]
    for (let g = 0; g < 2 && this.d === 'snowflake' && this.atW('AT', 'BEFORE', 'END') && this.atOp('(', 1); g++) { this.next(); this.skipBalanced(); } // zaman yolculuğu: tablo AT (TIMESTAMP => …) AS t
    if (this.atW('TABLESAMPLE', 'SAMPLE')) { this.next(); this.eatW('SYSTEM', 'BERNOULLI', 'BLOCK'); this.skipBalanced(); if (this.eatW('REPEATABLE')) this.skipBalanced(); }
    src.alias = this.aliasOpt(false); src.aliasAt = this.aliasAt;
    if (src.type === 'func' && this.d === 'oracle' && this.atOp('(') && this.atOp('+', 1) && this.atOp(')', 2)) { this.next(); this.next(); this.next(); if (!src.alias) { src.alias = this.aliasOpt(false); src.aliasAt = this.aliasAt; } } // XMLTABLE(…) (+) x
    if (!src.alias && this.d === 'databricks' && this.k[this.i - 1] && this.isW(this.k[this.i - 1], 'AS') && this.atOp('(')) src.colAliases = this.colDefNames(); // FROM t AS (a, b)
    if (src.alias && this.atOp('(') && !this.isTableHintParen()) src.colAliases = this.colDefNames();
    else if (!src.alias && src.type === 'func' && this.d === 'postgres' && this.k[this.i - 1] && this.isW(this.k[this.i - 1], 'AS') && this.atOp('(')) src.colAliases = this.colDefNames(); // FROM f() AS (a int, b text)
    // BigQuery: UNNEST(dizi) AS k WITH OFFSET [AS] sira
    if (this.atW('WITH') && this.isW(this.peek(1), 'OFFSET')) { this.next(); this.next(); src.offsetAlias = this.aliasOpt(false) || 'offset'; }
    if (this.d === 'oracle' && this.atW('PARTITION') && this.isW(this.peek(1), 'BY') && this.atOp('(', 2)) { this.next(); this.next(); this.skipBalanced(); } // bölümlü dış birleşim: t PARTITION BY (x) RIGHT OUTER JOIN …
    this.dualityOpts();
    if (this.d === 'databricks' && this.atW('BIN') && this.isW(this.peek(1), 'BY') && this.atOp('(', 2)) { this.next(); this.next(); this.skipBalanced(); if (!src.alias) { src.alias = this.aliasOpt(false); src.aliasAt = this.aliasAt; } }
    if (this.d === 'databricks' && this.atW('WATERMARK') && this.isW(this.peek(2), 'DELAY')) { this.next(); this.next(); this.next(); this.eatW('OF'); this.expr(); if (!src.alias) { src.alias = this.aliasOpt(false); src.aliasAt = this.aliasAt; } } // akış: t WATERMARK zaman DELAY OF INTERVAL 10 SECONDS
    if (this.d === 'snowflake' && src.alias && this.atW('SAMPLE', 'TABLESAMPLE')) { this.next(); this.eatW('SYSTEM', 'BERNOULLI', 'BLOCK', 'ROW'); if (this.atOp('(')) this.skipBalanced(); if (this.eatW('REPEATABLE', 'SEED')) this.skipBalanced(); }
    if (this.d === 'postgres' && src.alias && this.atW('TABLESAMPLE')) { this.next(); this.eatW('SYSTEM', 'BERNOULLI'); this.skipBalanced(); if (this.eatW('REPEATABLE')) this.skipBalanced(); } // PostgreSQL: örnekleme takma addan sonra yazılır
    this.hints(src);
    if (!src.alias) { src.alias = this.aliasOpt(false); src.aliasAt = this.aliasAt; this.hints(src); }
    while (this.atW('PIVOT', 'UNPIVOT', 'MATCH_RECOGNIZE')) {
      const kw = this.next().u;
      this.eatW('INCLUDE', 'EXCLUDE'); this.eatW('NULLS');
      const spec = kw === 'MATCH_RECOGNIZE' ? null : this.pivotSpec(kw);
      let dyn = null;
      if (!spec) { this.issue('pivot', st, kw); if (kw === 'PIVOT') dyn = this.pivotInQuery(); this.skipBalanced(); }
      const alias = this.aliasOpt(false), aliasAt = this.aliasAt;
      this.span(src, st);
      src = { type: 'pivot', op: kw, source: src, alias, aliasAt, spec, dyn };
    }
    return this.span(src, st);
  }
  // Oracle JSON ilişkisel görünümü: FROM t WITH INSERT NOUPDATE DELETE · 'ad' : t.ad WITH NOUPDATE
  dualityOpts() {
    if (this.d !== 'oracle' || !this.atW('WITH') || !this.isW(this.peek(1), ...DUALITY) || this.isW(this.peek(2), 'OPTION')) return; // WITH CHECK OPTION görünüm kısıtıdır
    this.next(); while (this.atW(...DUALITY)) this.next();
  }
  // Dinamik PIVOT: … FOR sütun IN (SELECT …). Sütunlar çalışmadan bilinemez (bildirilir), ama alt sorgunun okuduğu tablo
  // haritada görünmeli. Konum geri alınır; çağıran parantezi eskisi gibi atlar.
  pivotInQuery() {
    const save = this.i, issues0 = this.issues.length; let q = null;
    if (this.atOp('(')) {
      let depth = 0;
      for (let g = 0; g < 5000 && !this.eof(); g++) {
        const t = this.peek();
        if (t.t === 'op' && t.v === '(') depth++;
        else if (t.t === 'op' && t.v === ')') { if (--depth <= 0) break; }
        else if (depth === 1 && t.t === 'word' && t.u === 'IN' && this.atOp('(', 1) && this.isW(this.peek(2), 'SELECT', 'WITH')) { this.next(); this.next(); try { q = this.query(); } catch { q = null; } break; }
        this.next();
      }
    }
    this.i = save; this.issues.length = issues0;
    return q;
  }
  // PIVOT ( agg(ifade) [AS ad], … FOR sütun IN (değer [AS ad], …) )   UNPIVOT ( değer FOR ad IN (s1 [AS x], …) )
  // Okunamazsa konum geri alınır ve null döner (çağıran eskisi gibi atlar ve bildirir).
  pivotSpec(kw) {
    const save = this.i, issues0 = this.issues.length;
    const fail = () => { this.i = save; this.issues.length = issues0; return null; };
    if (!this.eatOp('(')) return fail();
    const aggs = [];
    let valueCol = null;
    if (kw === 'PIVOT') {
      do { const e = this.expr(); aggs.push({ e, alias: this.aliasOpt(false) }); } while (this.eatOp(','));
    } else {
      if (this.atOp('(')) { valueCol = this.nameList(); } else valueCol = [this.ident()];
    }
    if (!this.eatW('FOR')) return fail();
    let forCols;
    if (this.atOp('(')) forCols = this.nameList(); else { const e = this.primary(); forCols = e.k === 'col' ? [e.parts[e.parts.length - 1]] : null; if (!forCols) return fail(); }
    if (!this.eatW('IN')) return fail();
    if (!this.eatOp('(')) return fail();
    const vals = [];
    if (this.atW('ANY') || this.atW('SELECT')) return fail(); // dinamik PIVOT (Snowflake/Oracle XML)
    do {
      const s0 = this.peek();
      const e = this.atOp('(') && kw === 'UNPIVOT' ? { k: 'row', items: this.nameList().map(n => ({ k: 'col', parts: [n] })) } : this.expr();
      const alias = this.aliasOpt(false);
      vals.push(this.span({ e, alias }, s0));
    } while (this.eatOp(','));
    if (!this.eatOp(')') || !this.eatOp(')')) return fail();
    if (this.issues.length > issues0) return fail();
    return { aggs, valueCol, forCols, vals };
  }
  isTableHintParen() {
    if (!this.atOp('(')) return false;
    const t = this.peek(1);
    return this.d === 'tsql' && !!t && t.t === 'word' && TABLE_HINTS.has(t.u);
  }
  hints(src) {
    for (let g = 0; g < 3; g++) {
      if (this.atW('WITH') && this.atOp('(', 1)) {
        this.next(); const s0 = this.peek(); this.next();
        while (!this.eof() && !this.atOp(')')) { const t = this.next(); if (t.t === 'word') (src.hints = src.hints || []).push(t.u); if (t.v === '(') { this.i--; this.skipBalanced(); } }
        this.eatOp(')'); src.hintLine = s0.line; continue;
      }
      if (this.isTableHintParen()) { this.next(); while (!this.eof() && !this.atOp(')')) { const t = this.next(); if (t.t === 'word') (src.hints = src.hints || []).push(t.u); } this.eatOp(')'); continue; }
      if (this.d === 'sqlite' && this.atW('INDEXED') && this.isW(this.peek(1), 'BY')) { this.next(); this.next(); this.ident(); continue; }
      if (this.d === 'sqlite' && this.atW('NOT') && this.isW(this.peek(1), 'INDEXED')) { this.next(); this.next(); continue; }
      if (this.atW('USE', 'FORCE', 'IGNORE') && this.isW(this.peek(1), 'INDEX', 'KEY')) { this.next(); this.next(); if (this.eatW('FOR')) { this.next(); this.eatW('BY'); } this.skipBalanced(); continue; }
      break;
    }
  }

  // --- ifadeler ---
  exprList() { const out = []; if (this.atOp(')')) return out; do { out.push(this.expr()); } while (this.eatOp(',')); return out; }
  orderList() {
    const out = [];
    do {
      const o0 = this.peek(); const e = this.expr(); let desc = false;
      if (this.eatW('DESC')) desc = true; else this.eatW('ASC');
      if (this.eatW('NULLS')) this.eatW('FIRST', 'LAST');
      if (this.eatW('USING')) { desc = this.atOp('>'); this.next(); if (this.atOp('(')) this.skipBalanced(); if (this.eatW('NULLS')) this.eatW('FIRST', 'LAST'); }
      out.push(this.span({ e, desc }, o0));
    } while (this.eatOp(','));
    return out;
  }
  expr() { this.deep(); const e = this.binary(0); this.undeep(); return e; }
  // Boru sözdizimi (BigQuery, Databricks): FROM t |> WHERE … |> AGGREGATE …
  atBoru() { return (this.d === 'bigquery' || this.d === 'databricks') && this.atOp('|') && this.atOp('>', 1) && this.peek().e === this.peek(1).s; }
  // Her boru adımı bilinen SQL'e çevrilir; köken, harita ve kurallar sorguyu iç içe SELECT yazılmış gibi görür
  boru(q, disAd = null) {
    const at0 = { s: q.s != null ? q.s : q.body && q.body.s, line: q.line != null ? q.line : q.body && q.body.line };
    const yildiz = () => ({ star: { q: null, whole: true }, expr: { k: 'star', q: null } });
    const adi = b => { const f = b && b.type === 'select' && b.boruAcik && b.from.length === 1 ? b.from[0] : null; return f && (f.alias || (f.type === 'table' ? f.parts[f.parts.length - 1] : null)) || null; };
    let ad = disAd || adi(q.body), acik = !!(q.body && q.body.boruAcik);
    const sar = (takma = ad) => { // önceki adımın tamamı bir ara tablo olur
      const ic = { type: 'query', ctes: [], body: q.body, orderBy: q.orderBy, limit: q.limit, recursive: false, ...at0, end: this.lastEnd };
      q.body = { type: 'select', id: ++this.ids, items: [yildiz()], from: [{ type: 'subquery', query: ic, lateral: false, alias: takma, ...at0, end: this.lastEnd }], where: null, groupBy: [], having: null, boruAcik: true, ...at0, end: this.lastEnd };
      q.orderBy = []; q.limit = null; ad = takma; acik = true;
    };
    const hazir = () => { if (!acik || q.limit) sar(); return q.body; };
    const ogeler = () => { const l = []; do { if (l.length && (this.atBoru() || this.atOp(')') || this.atOp(';') || this.eof())) break; l.push(this.selectItem()); } while (this.eatOp(',')); return l; };
    for (let g = 0; g < 500 && this.atBoru(); g++) {
      const p0 = this.next(); this.next(); const kw = this.peek(); if (!kw) break;
      if (this.atW('SELECT', 'EXTEND', 'WINDOW')) {
        const u = this.next().u, tek = u === 'SELECT' && !!this.eatW('DISTINCT'); if (u === 'SELECT') { this.eatW('ALL'); if (this.atW('AS') && this.isW(this.peek(1), 'STRUCT', 'VALUE')) { this.next(); this.next(); } }
        const b = hazir(), l = ogeler();
        if (u === 'SELECT') { b.items = l; b.distinct = tek; b.boruAcik = acik = false; b.end = this.lastEnd; }
        else { // EXTEND: eski adlar görünür kalır, yanına yeni sütunlar gelir
          const ic = this.span({ type: 'select', id: ++this.ids, items: l, from: [], where: null, groupBy: [], having: null }, kw);
          const sag = this.span({ type: 'subquery', query: this.span({ type: 'query', ctes: [], body: ic, orderBy: [], limit: null }, kw), lateral: true, alias: null }, kw);
          const sol = b.from.reduce((l0, r0) => ({ type: 'join', kind: 'CROSS', natural: false, left: l0, right: r0, on: null, using: null, s: l0.s, end: r0.end, line: l0.line }));
          b.from = [{ type: 'join', kind: 'CROSS', natural: false, left: sol, right: sag, on: null, using: null, s: sol.s, end: this.lastEnd, line: sol.line }]; b.end = this.lastEnd;
        }
      } else if (this.atW('SET', 'DROP', 'RENAME')) {
        const u = this.next().u, b = hazir(), y = yildiz(), ek = [];
        if (u === 'SET') { y.star.except = []; do { const c0 = this.peek(), c = this.ident(); if (!c || !this.eatOp('=')) break; const e = this.expr(); y.star.except.push(c); ek.push(this.span({ expr: e, alias: c }, c0)); } while (this.eatOp(',')); }
        else if (u === 'DROP') { y.star.except = []; do { const c = this.ident(); if (c) y.star.except.push(c); } while (this.eatOp(',')); }
        else { y.star.rename = []; do { const a = this.ident(); this.eatW('AS'); const c = this.ident(); if (a && c) y.star.rename.push([a, c]); } while (this.eatOp(',')); }
        b.items = [y, ...ek]; b.boruAcik = acik = false; b.end = this.lastEnd;
      } else if (this.atW('WHERE')) { this.next(); let b = hazir(); if (b.where) { sar(); b = q.body; } b.where = this.expr(); b.end = this.lastEnd; }
      else if (this.atW('AS')) { this.next(); const a = this.ident(); if (acik && !q.limit && !q.orderBy.length && !q.body.where && q.body.from.length === 1 && q.body.from[0].type !== 'join') { q.body.from[0].alias = a; ad = a; } else sar(a); }
      else if (this.atW('ORDER') && this.isW(this.peek(1), 'BY')) { this.next(); this.next(); if (q.limit) sar(); q.orderBy = this.orderList(); }
      else if (this.atW('LIMIT', 'OFFSET')) { if (q.limit) sar(); this.limitClause(q); }
      else if (this.atW('DISTINCT')) { this.next(); const b = hazir(); b.distinct = true; b.boruAcik = acik = false; }
      else if (this.atW('AGGREGATE')) {
        this.next(); const b = hazir(), sira = [], oku = () => { const l = []; do { if (this.atW('GROUP') || this.atBoru() || this.atOp(')') || this.atOp(';') || this.eof()) break; const it = this.selectItem(); l.push(it); if (this.eatW('ASC')) sira.push({ e: it.expr, desc: false }); else if (this.eatW('DESC')) sira.push({ e: it.expr, desc: true }); if (this.eatW('NULLS')) this.eatW('FIRST', 'LAST'); } while (this.eatOp(',')); return l; };
        const top = oku(); let gr = []; if (this.eatW('GROUP')) { if (this.eatW('AND')) this.eatW('ORDER'); this.eatW('BY'); gr = oku(); }
        b.items = [...gr, ...top]; b.groupBy = gr.map(x => x.expr); b.boruAcik = acik = false; b.end = this.lastEnd; if (sira.length) q.orderBy = sira; ad = null;
      } else if (this.atW('UNION', 'INTERSECT', 'EXCEPT')) {
        const u = this.next(), all = !!this.eatW('ALL'); if (!all) this.eatW('DISTINCT'); const son = this.lastEnd; let byName = false; if (this.atW('BY') && this.isW(this.peek(1), 'NAME')) { this.next(); this.next(); byName = true; }
        if (this.atW('STRICT', 'CORRESPONDING')) { this.next(); this.eatW('CORRESPONDING'); byName = true; }
        if (q.limit || q.orderBy.length) sar();
        do { const right = this.setTerm(); q.body = this.span({ type: 'set', op: u.u, all, left: q.body, right, byName, yan: null, liste: null, opAt: { s: u.s, end: son } }, u); q.body.s = at0.s; } while (this.eatOp(','));
        acik = false; ad = null;
      } else if (this.atW('PIVOT', 'UNPIVOT')) {
        const u = this.next().u; this.eatW('INCLUDE', 'EXCLUDE'); this.eatW('NULLS'); const spec = this.pivotSpec(u); if (!spec) { this.issue('pivot', kw, u); this.skipBalanced(); } const takma = this.aliasOpt(false);
        sar(); q.body.from = [{ type: 'pivot', op: u, source: q.body.from[0], alias: takma, spec, dyn: null, ...at0, end: this.lastEnd }]; ad = takma;
      } else if (this.atW('CALL')) {
        this.next(); const nm = this.objectName(); if (!nm || !this.atOp('(')) { this.issue('unexpected', this.peek()); break; } const fn = this.call(nm.parts.join('.'), nm); sar();
        const ic = q.body.from[0].query; fn.args = [{ k: 'subq', query: ic, s: at0.s, end: ic.end, line: at0.line }, ...fn.args]; const takma = this.aliasOpt(false);
        q.body.from = [{ type: 'func', name: nm.name, parts: nm.parts, fn, lateral: false, alias: takma, ...at0, end: this.lastEnd }]; ad = takma;
      } else if (this.atW('TABLESAMPLE')) { this.next(); this.eatW('SYSTEM', 'BERNOULLI'); this.skipBalanced(); if (this.eatW('REPEATABLE')) this.skipBalanced(); }
      else if (this.atW('WITH')) { this.next(); do { const c0 = this.peek(), name = this.ident(); this.eatW('AS'); if (!name || !this.eatOp('(')) break; const cq = this.query(); this.expectOp(')'); q.ctes.push(this.span({ name, columns: null, query: cq, recursive: false }, c0)); } while (this.eatOp(',')); }
      else if (this.atW('JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'CROSS', 'SEMI', 'ANTI', 'NATURAL')) {
        const b = hazir(); if (b.where || q.orderBy.length) sar(); const b2 = q.body;
        const sol = b2.from.reduce((l0, r0) => ({ type: 'join', kind: 'CROSS', natural: false, left: l0, right: r0, on: null, using: null, s: l0.s, end: r0.end, line: l0.line }));
        b2.from = [this.joinTree(sol)]; b2.end = this.lastEnd; ad = null;
      } else { this.issue('unsupported', p0, '|>'); while (!this.eof() && !this.atOp(';') && !this.atOp(')') && !this.atBoru()) { if (this.atOp('(')) this.skipBalanced(); else this.next(); } }
    }
    if (q.body) { q.body.end = Math.max(q.body.end || 0, this.lastEnd); q.body.boruAcik = false; }
  }
  fromTek() { const st = this.next(); return this.span({ type: 'select', id: ++this.ids, items: [{ star: { q: null, whole: true }, expr: { k: 'star', q: null } }], from: this.fromList(), where: null, groupBy: [], having: null, boruAcik: true }, st); }
  binPrec(t) {
    if (!t) return null;
    if (t.t === 'op' && t.v === '|' && this.atBoru()) return null;
    if (t.t === 'word') {
      switch (t.u) {
        case 'OR': return 1; case 'XOR': return 1; case 'AND': return 2;
        case 'IS': case 'IN': case 'LIKE': case 'ILIKE': case 'RLIKE': case 'REGEXP': case 'BETWEEN': case 'SIMILAR': case 'GLOB': case 'MATCH': return 4;
        case 'NOT': { const n = this.peek(1); return this.isW(n, 'IN', 'LIKE', 'ILIKE', 'BETWEEN', 'RLIKE', 'REGEXP', 'SIMILAR', 'GLOB', 'MATCH') || (this.d === 'oracle' && this.isW(n, 'LIKEC', 'LIKE2', 'LIKE4', 'MEMBER')) ? 4 : null; }
        case 'LIKEC': case 'LIKE2': case 'LIKE4': return this.d === 'oracle' ? 4 : null;
        case 'OVERLAPS': return this.atOp('(', 1) || this.isIdent(this.peek(1)) ? 4 : null; // standart SQL: (b1, s1) OVERLAPS (b2, s2)
        case 'SOUNDS': return this.d === 'mysql' && this.isW(this.peek(1), 'LIKE') ? 4 : null;
        case 'MEMBER': return (this.d === 'mysql' || this.d === 'oracle') && this.isW(this.peek(1), 'OF') ? 4 : null; // MySQL JSON dizisi, Oracle iç içe tablo
        case 'MULTISET': return this.d === 'oracle' && this.isW(this.peek(1), 'EXCEPT', 'INTERSECT', 'UNION') ? 6 : null;
        case 'DIV': case 'MOD': return 7;
        case 'AT': return this.isW(this.peek(1), 'TIME') ? 9 : null;
        case 'COLLATE': return 10;
        case 'OPERATOR': return this.d === 'postgres' && this.atOp('(', 1) ? 5 : null;
        default: return null;
      }
    }
    if (t.t === 'op') {
      if (this.d === 'tsql' && t.v !== '=' && ASSIGN_OPS.has(t.v) && t.v !== ':=' && !(t.v === '*=' && !(this.k[this.i - 1] && this.k[this.i - 1].t === 'param'))) return 1; // T-SQL: SELECT @toplam += tutar
      if (t.v === ':=') return 1; // MySQL kullanıcı değişkenine atama: @rn := @rn + 1
      if (t.v === ':' && (this.d === 'snowflake' || this.d === 'databricks')) return 11; // Snowflake yol işleci: v:a.b
      if (t.ozel || ((t.v === '#' || t.v === '@') && this.d === 'postgres')) return 5; // PostgreSQL'in kullanıcı tanımlı işleçleri
      if (COMP_OPS.has(t.v)) return 4;
      if (t.v === '||' || t.v === '|' || t.v === '&' || t.v === '^' || t.v === '<<' || t.v === '>>') return 5;
      if (t.v === '+' || t.v === '-') return 6;
      if (t.v === '*' || t.v === '/' || t.v === '%') return 7;
      if (t.v === '->' || t.v === '->>' || t.v === '#>' || t.v === '#>>') return 9;
    }
    return null;
  }
  binary(minPrec) {
    const st = this.peek();
    let left = this.unary();
    let links = 0;
    for (let guard = 0; guard < 10000; guard++) {
      const t = this.peek();
      // PostgreSQL / SQLite sonek yazımı: x ISNULL, x NOTNULL (IS NULL / IS NOT NULL ile aynı). T-SQL'de ISNULL(…) işlevdir.
      if (t && t.t === 'word' && (t.u === 'ISNULL' || t.u === 'NOTNULL') && (this.d === 'postgres' || this.d === 'sqlite') && !this.atOp('(', 1)) {
        this.next(); left = this.span({ k: 'is', e: left, not: t.u === 'NOTNULL', what: 'NULL' }, st); continue;
      }
      if (this.d === 'sqlite' && t && t.u === 'NOT' && t.t === 'word' && this.isW(this.peek(1), 'NULL')) { this.next(); this.next(); left = this.span({ k: 'is', e: left, not: true, what: 'NULL' }, st); continue; }
      const prec = this.binPrec(t);
      if (prec == null || prec <= minPrec) break;
      this.chain(++links);
      if (left.k === 'star' && !left.paren && t.t === 'word') break; // t.* ILIKE 'ad%' (Snowflake) sütun süzgecidir, karşılaştırma değil
      if (t.t === 'word' && t.u === 'COLLATE') { this.next(); this.next(); continue; }
      // Snowflake yarı yapılandırılmış yol: sütun:alan.alt[0] — yol parçaları sütun değil sabittir
      if (t.t === 'op' && t.v === ':' && (this.d === 'snowflake' || this.d === 'databricks')) {
        this.next(); const p0 = this.peek(); let path = '';
        for (let g = 0; g < 50 && !this.eof(); g++) {
          const q = this.peek();
          if (q.t === 'word' || q.t === 'qid' || q.t === 'str' || q.t === 'num') { path += q.v; this.next(); }
          else if (q.t === 'op' && q.v === '[') { this.skipBalanced(); path += '[]'; }
          else break;
          if (this.atOp('.') && this.peek(1) && ['word', 'qid'].includes(this.peek(1).t)) { this.next(); path += '.'; continue; }
          if (!this.atOp('[')) break;
        }
        left = this.span({ k: 'fn', name: 'GET_PATH', u: 'GET_PATH', args: [left, { k: 'lit', lt: 'str', v: path, s: p0 && p0.s, end: this.lastEnd }] }, st);
        for (let g = 0; g < 50 && (this.atOp('::') || this.atOp('[')); g++) {
          if (this.atOp('[')) { this.skipBalanced(); left = this.span({ k: 'other', items: [left] }, st); continue; }
          this.next(); const ty = this.type(); left = this.span({ k: 'cast', fn: '::', e: left, type: ty }, st);
        }
        continue;
      }
      if (t.t === 'word' && t.u === 'OPERATOR') { this.next(); this.skipBalanced(); const r = this.binary(prec); left = this.span({ k: 'bin', op: 'OPERATOR', l: left, r }, st); continue; } // PostgreSQL: a OPERATOR(pg_catalog.||) b
      if (t.t === 'word' && t.u === 'AT') { this.next(); this.next(); this.eatW('ZONE'); const r = this.unary(); left = this.span({ k: 'bin', op: 'AT TIME ZONE', l: left, r }, st); continue; }
      if (t.t === 'word' && t.u === 'IS') {
        this.next(); const not = !!this.eatW('NOT');
        if (this.eatW('NULL')) { left = this.span({ k: 'is', e: left, not, what: 'NULL' }, st); continue; }
        if (this.eatW('DISTINCT')) { this.eatW('FROM'); const r = this.binary(4); left = this.span({ k: 'bin', op: not ? 'IS NOT DISTINCT FROM' : 'IS DISTINCT FROM', l: left, r }, st); continue; }
        if (this.d === 'oracle' && this.atW('A') && this.isW(this.peek(1), 'SET')) { this.next(); this.next(); left = this.span({ k: 'is', e: left, not, what: 'A SET' }, st); continue; }
        if (this.atW('JSON')) { this.next(); this.eatW('OBJECT', 'ARRAY', 'SCALAR', 'VALUE'); if (this.atW('FORMAT') && this.isW(this.peek(1), 'JSON')) { this.next(); this.next(); } this.eatW('STRICT', 'LAX'); if (this.atW('WITH', 'WITHOUT') && this.isW(this.peek(1), 'UNIQUE')) { this.next(); this.next(); this.eatW('KEYS'); } left = this.span({ k: 'is', e: left, not, what: 'JSON' }, st); continue; } // PostgreSQL 16, Oracle
        if (this.d === 'sqlite' && !this.atW('TRUE', 'FALSE')) { const r = this.binary(4); left = this.span({ k: 'bin', op: not ? 'IS DISTINCT FROM' : 'IS NOT DISTINCT FROM', l: left, r }, st); continue; } // SQLite: a IS b, NULL'ı eşit sayan karşılaştırmadır
        if (this.atW('NFC', 'NFD', 'NFKC', 'NFKD') && this.isW(this.peek(1), 'NORMALIZED')) this.next();
        const w = this.next(); left = this.span({ k: 'is', e: left, not, what: w ? (w.u || w.v) : '' }, st); continue;
      }
      let not = false;
      if (t.t === 'word' && t.u === 'NOT') { this.next(); not = true; }
      const op = this.peek();
      if (op.t === 'word' && op.u === 'IN') {
        this.next();
        if (this.eatOp('(')) {
          if (this.atW('SELECT', 'WITH') || (this.atOp('(') && this.looksQuery(1)) || this.tableCmd(0)) { const q = this.query(); this.expectOp(')'); left = this.span({ k: 'in', e: left, not, query: q }, st); }
          else { const list = this.exprList(); this.expectOp(')'); left = this.span({ k: 'in', e: left, not, list }, st); }
        } else if (this.d === 'sqlite' && this.isIdent(this.peek()) && !this.atOp('(', 1) && !(this.atOp('.', 1) && this.atOp('(', 3))) { // SQLite: x IN tablo_adı = x IN (SELECT * FROM tablo_adı)
          const t0 = this.peek(), o = this.objectName();
          const body = this.span({ type: 'select', id: ++this.ids, items: [{ star: { q: null }, expr: { k: 'star' } }], from: [{ type: 'table', ...o, alias: null }], where: null, groupBy: [], having: null }, t0);
          left = this.span({ k: 'in', e: left, not, query: this.span({ type: 'query', ctes: [], body, orderBy: [], limit: null }, t0) }, st);
        } else { const r = this.unary(); left = this.span({ k: 'in', e: left, not, list: [r] }, st); }
        continue;
      }
      if (op.t === 'word' && op.u === 'BETWEEN') {
        this.next(); this.eatW('SYMMETRIC', 'ASYMMETRIC');
        const lo = this.binary(4); this.eatW('AND'); const hi = this.binary(4);
        left = this.span({ k: 'between', e: left, not, lo, hi }, st); continue;
      }
      if (op.t === 'word' && ['LIKE', 'ILIKE', 'RLIKE', 'REGEXP', 'SIMILAR', 'GLOB', 'MATCH', 'LIKEC', 'LIKE2', 'LIKE4'].includes(op.u)) {
        this.next(); if (op.u === 'SIMILAR') this.eatW('TO');
        this.eatW('ANY', 'ALL');
        const r = this.binary(4); if (this.eatW('ESCAPE')) this.unary();
        left = this.span({ k: 'bin', op: op.u, not, l: left, r }, st); continue;
      }
      this.next(); if (op.u === 'SOUNDS' || op.u === 'MEMBER') this.next(); // SOUNDS LIKE, MEMBER OF
      if (op.u === 'MULTISET') { this.next(); this.eatW('ALL', 'DISTINCT'); }
      if (op.v === '*' && this.atOp('*') && this.peek().s === op.e) this.next(); // a ** 2: üs
      const opv = op.t === 'word' ? op.u : op.v;
      if (prec === 4 && this.atW('ANY', 'ALL', 'SOME') && this.atOp('(', 1)) {
        const quant = this.next().u; this.next();
        let r;
        if (this.atW('SELECT', 'WITH')) { r = { k: 'subq', query: this.query(), quant }; } else { r = { k: 'other', items: this.exprList() }; }
        this.expectOp(')');
        left = this.span({ k: 'bin', op: opv, l: left, r }, st); continue;
      }
      const r = this.binary(prec);
      left = this.span({ k: 'bin', op: opv, l: left, r }, st);
    }
    return left;
  }
  unary() {
    const st = this.peek();
    if (st && (st.t === 'op' || (st.t === 'word' && ONEK.has(st.u)))) { // sıradan ad ve değerlerde önek işleci aranmaz
    if (this.peek() && (this.peek().ozel || (this.d === 'postgres' && (this.atOp('#') || this.atOp('@'))))) { const op = this.next().v; const e = this.unary(); return this.span({ k: 'un', op, e }, st); } // PostgreSQL önek işleçleri: !! |/ # @
    if (this.atW('NOT')) { this.next(); const e = this.binary(3); return this.span({ k: 'un', op: 'NOT', e }, st); }
    if (this.atOp('-') || this.atOp('+') || this.atOp('~') || this.atOp('!')) { const op = this.next().v; const e = this.unary(); return this.span({ k: 'un', op, e }, st); }
    // MySQL: BINARY ifade (LIKE BINARY 'A%', WHERE BINARY ad = 'x'): karşılaştırmayı bayt bayt yapan önek
    if (this.d === 'mysql' && this.atW('BINARY') && this.peek(1) && (this.isIdent(this.peek(1)) || ['str', 'num', 'param'].includes(this.peek(1).t))) { this.next(); return this.unary(); }
    if (this.d === 'postgres' && this.atW('APPROXIMATE') && this.isNameTok(this.peek(1)) && this.atOp('(', 2)) this.next(); // Redshift
    if (this.atW('PRIOR', 'CONNECT_BY_ROOT', 'DISTINCT') && !this.atOp('.', 1)) { this.next(); return this.unary(); }
    }
    let e = this.primary();
    for (let guard = 0; guard < 100; guard++) {
      const son = this.k[this.i]; if (!son || son.t !== 'op' || !SONEK.has(son.v)) break; // değerlerin çoğunun ardında bunlardan biri yoktur
      // T-SQL türün kendi yöntemi: geometry::Point(x, y, 0), hierarchyid::GetRoot(); bağımsız değişkenleri okunur
      if (this.d === 'tsql' && this.atOp('::') && this.isNameTok(this.peek(1)) && this.atOp('(', 2)) { this.next(); const m = this.next(); e = this.span(this.call(m.v, null, st), st); continue; }
      if (this.atOp('::')) { this.next(); const type = this.type(); e = this.span({ k: 'cast', fn: '::', e, type }, st); continue; }
      if (this.atOp('(') && this.atOp('+', 1) && this.atOp(')', 2)) { this.next(); this.next(); this.next(); e.outerPlus = true; e.end = this.lastEnd; continue; }
      if (this.atOp('[') && this.d !== 'tsql') { this.skipBalanced(); e = this.span({ k: 'other', items: [e] }, st); continue; }
      // (adres).il, (jsonb_each(veri)).*, liste[0].* : bileşik değerin alanı ya da bütün alanları
      if (this.atOp('.') && this.atOp('*', 1) && (e.paren || e.k === 'fn' || e.k === 'other' || e.k === 'subq')) {
        this.next(); this.next(); if (this.atW('EXCEPT', 'REPLACE') && this.atOp('(', 1) && !this.looksQuery(2)) { this.next(); this.skipBalanced(); }
        e = this.span({ k: 'other', items: [e] }, st); continue;
      }
      if (this.d === 'snowflake' && this.atOp('!') && this.isNameTok(this.peek(1)) && this.atOp('(', 2)) { this.next(); const m = this.next(); const f = this.call(m.v, null, st); e = this.span(f, st); continue; } // model!PREDICT(…)
      // BigQuery zincirleme çağrı: (ad).UPPER().SUBSTR(1, 3)
      if (this.atOp('.') && (e.paren || e.k === 'fn' || (this.d === 'bigquery' && e.k === 'lit')) && this.isNameTok(this.peek(1)) && this.atOp('(', 2)) { this.next(); const m = this.next(); const f = this.call(m.v, null, st); f.args = [e, ...f.args]; e = this.span(f, st); continue; }
      if (this.atOp('.') && (e.paren || e.k === 'fn' || e.k === 'other' || e.k === 'subq' || (e.k === 'cast' && e.fn !== '::')) && this.isNameTok(this.peek(1))) {
        this.next(); this.next();
        if ((e.k === 'subq' || e.k === 'cast') && this.atOp('(')) this.skipBalanced(); // T-SQL: (SELECT … FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)')
        continue;
      }
      break;
    }
    return e;
  }
  type() {
    const st = this.peek(); let name = '';
    const t = this.peek();
    if (this.isNameTok(t)) { this.next(); name = t.v; while (this.atOp('.') && this.isNameTok(this.peek(1))) { this.next(); name += '.' + this.next().v; } }
    if (/^interval$/i.test(name) && this.atW('YEAR', 'MONTH', 'DAY', 'HOUR', 'MINUTE', 'SECOND')) { this.next(); if (this.atOp('(')) this.skipBalanced(); if (this.eatW('TO')) { this.next(); if (this.atOp('(')) this.skipBalanced(); } }
    while (this.atW('PRECISION', 'VARYING', 'UNSIGNED', 'SIGNED', 'INTEGER', 'INT', 'CHAR', 'CHARACTER', 'LARGE', 'OBJECT', 'BYTE')) name += ' ' + this.next().v;
    if (this.atW('WITH', 'WITHOUT') && this.isW(this.peek(1), 'TIME', 'LOCAL')) { while (this.atW('WITH', 'WITHOUT', 'TIME', 'LOCAL', 'ZONE')) this.next(); }
    // Genel tür parametresi yalnız kapsayıcı türlerde: ARRAY<INT>, STRUCT<…>, MAP<…>; 'x::DATE < tarih' karşılaştırmasını yutmasın
    if (this.atOp('<') && /^(ARRAY|STRUCT|MAP|OBJECT|VECTOR|LIST|RANGE|TABLE|ROW|NESTED|TUPLE|NULLABLE|LOWCARDINALITY)$/i.test(name.split(/[ .]/).pop())) this.skipAngle();
    if (this.atOp('(')) this.skipBalanced();
    if (this.atW('WITH', 'WITHOUT') && this.isW(this.peek(1), 'TIME', 'LOCAL')) { while (this.atW('WITH', 'WITHOUT', 'TIME', 'LOCAL', 'ZONE')) this.next(); } // TIMESTAMP(6) WITH LOCAL TIME ZONE
    while (this.atOp('[') && this.atOp(']', 1)) { this.next(); this.next(); }
    return name || this.sql.slice(st ? st.s : 0, this.lastEnd);
  }
  primary() {
    if (this.d === 'tsql' && this.atW('DEFAULT') && (this.atOp(')', 1) || this.atOp(',', 1))) return this.varsayilan(); // f(DEFAULT, 1): sütun değil
    const st = this.peek();
    if (!st) return { k: 'other', s: this.lastEnd, end: this.lastEnd, line: this.lineEnd() };
    // T-SQL grafik deseni MATCH(SHORTEST_PATH(a(-(b)->c)+)): ifade değildir; bütünüyle atlanır, WHERE'in kalanı okunur
    if (this.d === 'tsql' && this.isW(st, 'MATCH') && this.atOp('(', 1) && this.k.slice(this.i + 2, this.i + 60).some(t => t.u === 'SHORTEST_PATH')) { this.next(); this.skipBalanced(); return this.span({ k: 'other' }, st); }
    if (st.t === 'op') {
      if (st.v === '(') {
        this.next();
        if (this.atW('SELECT', 'WITH') || this.fromCmd(0) || (this.atOp('(') && this.looksQuery(1) && !this.wrapsExpr())) { const q = this.query(); this.expectOp(')'); return this.span({ k: 'subq', query: q }, st); }
        const list = this.exprList(); if (this.d === 'databricks' || this.d === 'postgres') { if (list.length === 1 && this.atW('AS') && this.isIdent(this.peek(1)) && this.atOp(')', 2)) { this.next(); this.next(); } } this.expectOp(')');
        if (list.length === 1) { const e = list[0]; e.paren = true; e.s = st.s; e.end = this.lastEnd; return e; }
        return this.span({ k: 'row', items: list }, st);
      }
      if (st.v === '*') { this.next(); return this.span({ k: 'star', q: null }, st); }
      if (st.v === '[' && this.d === 'oracle' && this.isW(this.peek(1), 'SELECT')) { this.next(); const q = this.query(); this.expectOp(']'); return this.span({ k: 'subq', query: q }, st); } // JSON { 'k' : [ SELECT JSON {…} FROM … ] }
      // Dizi sabiti: ['A', 'B'] (Snowflake, DuckDB, BigQuery) ve nesne sabiti {'a': 1} (Snowflake)
      if ((st.v === '[' || st.v === '{') && this.d !== 'tsql') { this.next(); const items = []; const close = st.v === '[' ? ']' : '}'; let anahtar = st.v === '{'; while (!this.eof() && !this.atOp(close) && !this.atOp(';')) { if (this.eatOp(',')) { anahtar = st.v === '{'; continue; } if (this.eatOp(':')) continue; if (anahtar && this.atOp(':', 1)) { this.next(); this.next(); anahtar = false; continue; } /* {'a': sutun}: iki nokta JSON yolu değil */ const p0 = this.i; items.push(this.expr()); this.dualityOpts(); if (this.i === p0) this.next(); } this.expectOp(close); return this.span({ k: 'row', items }, st); }
      if ([')', ',', ';'].includes(st.v)) { this.issue('unexpected', st); return this.span({ k: 'other', empty: true }, st); }
      if (st.v === ':' && this.d === 'databricks' && this.peek(1) && this.peek(1).t === 'qid') { this.next(); const q = this.next(); return this.span({ k: 'param', v: ':' + q.v }, st); } // :`parametre`
      if (st.v === '{') { this.skipCurly(); return this.span({ k: 'other' }, st); }
      this.issue('unexpected', st); this.next(); return this.span({ k: 'other' }, st);
    }
    if (st.t === 'num') { this.next(); return this.span({ k: 'lit', lt: 'num', v: st.v }, st); }
    if (st.t === 'str') { this.next(); if (this.d === 'postgres' && this.atW('UESCAPE') && this.peek(1) && this.peek(1).t === 'str') { this.next(); this.next(); } return this.span({ k: 'lit', lt: 'str', v: st.v }, st); }
    if (st.t === 'param') {
      this.next();
      // Snowflake aşama dosyası: $1, $2 dosyanın sütunlarıdır
      if (this.d === 'snowflake' && /^\$\d+$/.test(st.v)) return this.span({ k: 'col', parts: [st.v], pos: +st.v.slice(1) }, st);
      // T-SQL değişken üzerinde XML yöntemi: @veri.value('…', 'nvarchar(max)')
      if (this.atOp('.') && this.peek(1) && this.peek(1).t === 'word' && this.atOp('(', 2)) { this.next(); const m = this.next(); const fn = this.call(st.v + '.' + m.v, null, st); fn.args = fn.args.filter(a => a.k !== 'col'); return fn; }
      if ((this.d === 'postgres' || this.d === 'tsql' || (this.d === 'oracle' && st.v[0] === ':')) && this.atOp('.') && this.isNameTok(this.peek(1))) { this.next(); this.next(); } // :new.sutun (tetikleyici) · // $1.alan: satır türündeki parametre
      return this.span({ k: 'param', v: st.v }, st);
    }
    if (st.t === 'go') { return this.span({ k: 'other', empty: true }, st); }
    if (st.t === 'word') {
      const u = st.u; const nx = this.peek(1); const callNext = !!nx && nx.t === 'op' && nx.v === '(';
      if (CLAUSE_STOP.has(u) && !callNext && !this.softName(st) && u !== 'LEFT' && u !== 'RIGHT' && !(u === 'START' && !this.isW(this.peek(1), 'WITH'))) { this.issue('unexpected', st); return this.span({ k: 'other', empty: true }, st); }
      if (this.d === 'postgres' && u === 'U' && nx && nx.v === '&' && nx.s === st.e && this.peek(2) && this.peek(2).s === nx.e && (this.peek(2).t === 'str' || this.peek(2).t === 'qid')) { this.next(); this.next(); return this.primary(); } // U&'\0061'
      if (u === 'NULL') { this.next(); return this.span({ k: 'lit', lt: 'null' }, st); }
      if (u === 'TRUE' || u === 'FALSE') { this.next(); return this.span({ k: 'lit', lt: 'bool', v: u }, st); }
      if (u === 'CASE') return this.caseExpr();
      if (this.d === 'oracle' && u === 'JSON' && nx && nx.t === 'op' && (nx.v === '{' || nx.v === '[')) { this.next(); return this.primary(); }
      if ((u === 'CAST' || u === 'TRY_CAST' || u === 'SAFE_CAST') && callNext) {
        this.next(); this.next(); const e = this.expr(); let type = '';
        if (this.eatW('AS')) { type = this.type(); if (this.eatW('COLLATE')) this.objectName(); }
        if (this.eatW('FORMAT')) this.expr();
        this.expectOp(')');
        return this.span({ k: 'cast', fn: u, e, type }, st);
      }
      if ((u === 'CONVERT' || u === 'TRY_CONVERT') && callNext && this.d === 'tsql') {
        this.next(); this.next(); const type = this.type(); this.expectOp(','); const e = this.expr(); if (this.eatOp(',')) this.expr(); this.expectOp(')');
        return this.span({ k: 'cast', fn: u, e, type }, st);
      }
      if (u === 'CONVERT' && callNext && this.d === 'mysql' && !/^(DATE|DATETIME|DATETIME2|INT|BIGINT|N?VARCHAR|N?CHAR|DECIMAL|NUMERIC|FLOAT|MONEY|BIT|TIME)$/.test((this.peek(2) || {}).u || '')) { // CONVERT(date, x, 104) T-SQL yazımıdır, işlev çağrısı gibi okunur // CONVERT(x, UNSIGNED INTEGER) · CONVERT(x USING utf8mb4)
        this.next(); this.next(); const e = this.expr(); let type = ''; if (this.eatOp(',')) { type = this.type(); if (this.atW('CHARACTER', 'CHARSET')) { if (this.next().u === 'CHARACTER') this.eatW('SET'); this.next(); } } else if (this.eatW('USING')) this.next(); this.expectOp(')');
        return this.span({ k: 'cast', fn: u, e, type }, st);
      }
      if (this.d === 'mysql' && /^_\w+$/.test(st.v) && nx && (nx.t === 'str' || (nx.t === 'num' && /^0[xb]/i.test(nx.v)) || (nx.t === 'word' && /^(X|B|N)$/.test(nx.u) && this.peek(2) && this.peek(2).t === 'str'))) { this.next(); return this.primary(); } // _utf8mb4'x', _latin1 0x41
      if (this.d === 'bigquery' && u === 'WITH' && callNext && this.isIdent(this.peek(2)) && this.isW(this.peek(3), 'AS')) { // WITH(a AS x + 1, a * 2): yerel adlar sütun değil, tanımlarıdır
        this.next(); this.next(); const yerel = new Map(), coz = e => { const w = y => { if (!y || typeof y !== 'object') return; for (const c of children(y)) w(c); if (y.k === 'col' && y.parts.length === 1 && yerel.has(y.parts[0].toLowerCase())) { const t = yerel.get(y.parts[0].toLowerCase()); for (const k of Object.keys(y)) delete y[k]; Object.assign(y, { k: 'other', items: [t], s: t.s, end: t.end, line: t.line }); } }; w(e); return e; };
        let son = null; do { if (this.isIdent(this.peek()) && this.isW(this.peek(1), 'AS')) { const a = this.next().v; this.next(); yerel.set(a.toLowerCase(), coz(this.expr())); } else son = coz(this.expr()); } while (this.eatOp(',')); this.expectOp(')');
        return this.span({ k: 'other', items: son ? [son] : [] }, st);
      }
      if (u === 'EXISTS' && callNext) { this.next(); this.next(); const q = this.query(); this.expectOp(')'); return this.span({ k: 'exists', query: q }, st); }
      if (u === 'INTERVAL') {
        this.next(); let inner = null;
        if (this.peek() && this.peek().t === 'str') this.next();
        else {
          inner = this.unary();
          // BigQuery, MySQL: INTERVAL n + 1 DAY. Birimden önceki toplam da aralığın parçasıdır; birim gelmiyorsa okuma geri alınır.
          if ((this.d === 'bigquery' || this.d === 'mysql') && this.peek() && this.peek().t === 'op' && ['+', '-', '*', '/', '%'].includes(this.peek().v)) {
            const at = this.i, last = this.lastEnd, n = this.issues.length, ia = this.issueAt; let r = inner;
            while (this.peek() && this.peek().t === 'op' && ['+', '-', '*', '/', '%'].includes(this.peek().v)) { const op = this.next().v; r = this.span({ k: 'bin', op, l: r, r: this.binary((op === '+' || op === '-') ? 6 : 7) }, st); }
            if (this.issues.length === n && this.isW(this.peek()) && DATE_UNIT.test(this.peek().v)) inner = r;
            else { this.i = at; this.lastEnd = last; this.issues.length = n; this.issueAt = ia; }
          }
        }
        if (this.d === 'mysql' && this.isW(this.peek()) && /^(SECOND|MINUTE|HOUR|DAY|YEAR)_(MICROSECOND|SECOND|MINUTE|HOUR|MONTH)$/.test(this.peek().u)) this.next();
        while (this.isW(this.peek()) && DATE_UNIT.test(this.peek().v.replace(/S$/i, '')) || this.atW('TO', 'YEARS', 'MONTHS', 'DAYS', 'HOURS', 'MINUTES', 'SECONDS')) this.next();
        if (this.d === 'postgres' && this.k[this.i - 1] && /^SECOND$/.test(this.k[this.i - 1].u || '') && this.atOp('(')) this.skipBalanced(); // DAY TO SECOND(1)
        while (this.d === 'databricks' && this.peek() && ((this.peek().t === 'str' || this.peek().t === 'num') && this.isW(this.peek(1)) && DATE_UNIT.test(this.peek(1).v.replace(/S$/i, '')))) { this.next(); this.next(); } // INTERVAL 2 HOUR '3' MINUTE
        return this.span({ k: 'lit', lt: 'interval', inner }, st);
      }
      // Türü önde yazılmış sabit: JSON '1' (BigQuery), jsonb '{}' (PostgreSQL)
      if ((this.d === 'bigquery' || this.d === 'postgres') && ['JSON', 'JSONB', 'NUMERIC', 'BIGNUMERIC', 'DECIMAL', 'UUID', 'INET', 'POINT'].includes(u) && nx && nx.t === 'str') { this.next(); this.next(); return this.span({ k: 'lit', lt: 'str', v: nx.v }, st); }
      if (this.d === 'postgres' && nx && nx.t === 'str' && !nx.dollar && !RESERVED.has(u) && u !== 'INTERVAL') { this.next(); this.next(); return this.span({ k: 'lit', lt: ['DATE', 'TIMESTAMP', 'TIMESTAMPTZ', 'TIME', 'DATETIME'].includes(u) ? 'date' : 'str', v: nx.v }, st); } // tür 'metin': lseg '[(0,0),(2,0)]'
      // PostgreSQL: timestamp with time zone '…'
      if (this.d === 'postgres' && (u === 'TIMESTAMP' || u === 'TIME') && this.isW(nx, 'WITH', 'WITHOUT') && this.isW(this.peek(2), 'TIME') && this.isW(this.peek(3), 'ZONE') && this.peek(4) && this.peek(4).t === 'str') { for (let g = 0; g < 4; g++) this.next(); const v = this.next(); return this.span({ k: 'lit', lt: 'date', v: v.v }, st); }
      if (u === 'CURRENT' && this.isW(nx, 'OF')) { this.next(); this.next(); this.ident(); return this.span({ k: 'other' }, st); } // WHERE CURRENT OF imleç
      if (this.d === 'databricks' && (u === 'TIMESTAMP_NTZ' || u === 'TIMESTAMP_LTZ' || u === 'UUID') && nx && nx.t === 'str') { this.next(); this.next(); return this.span({ k: 'lit', lt: u === 'UUID' ? 'str' : 'date', v: nx.v }, st); }
      // BigQuery türü yazılmış yapı: STRUCT<ad STRING, tutar FLOAT64>(a, b)
      if (u === 'STRUCT' && nx && nx.t === 'op' && nx.v[0] === '<') { this.next(); this.skipAngle(); if (this.atOp('(')) return this.call('STRUCT', null, st); return this.span({ k: 'other' }, st); }
      if ((u === 'DATE' || u === 'TIMESTAMP' || u === 'TIME' || u === 'DATETIME' || u === 'TIMESTAMPTZ') && nx && nx.t === 'str') { this.next(); this.next(); return this.span({ k: 'lit', lt: 'date', v: nx.v }, st); }
      if (u === 'EXTRACT' && callNext && (this.isW(this.peek(3), 'FROM') || (this.d === 'bigquery' && this.atOp('(', 3)))) { // Oracle'ın EXTRACT(xml, 'yol') işlevi sıradan çağrıdır
        this.next(); this.next(); const unit = this.next(); if (this.atOp('(')) this.skipBalanced(); /* BigQuery: WEEK(SUNDAY) */ this.eatW('FROM'); const e = this.expr(); this.expectOp(')');
        return this.span({ k: 'fn', name: 'EXTRACT', u: 'EXTRACT', args: [{ k: 'lit', lt: 'unit', v: unit ? unit.v : '' }, e] }, st);
      }
      if ((NILADIC.has(u) || (this.d === 'oracle' && ORACLE_PSEUDO.has(u))) && !callNext && !(nx && nx.t === 'op' && nx.v === '.')) { this.next(); return this.span({ k: 'fn', name: u, u, args: [], niladic: true, pseudo: this.d === 'oracle' && ORACLE_PSEUDO.has(u) ? st.v : undefined }, st); }
      if (u === 'NEXT' && this.isW(nx, 'VALUE') && this.isW(this.peek(2), 'FOR')) { this.next(); this.next(); this.next(); const nm = this.objectName(); if (this.atW('OVER')) { this.next(); this.skipBalanced(); } return this.span({ k: 'fn', name: 'NEXT VALUE FOR ' + nm.name, u: 'NEXT_VALUE_FOR', args: [], niladic: true }, st); }
      if (u === 'TABLE' && callNext && this.isW(this.peek(2), 'SELECT', 'WITH')) { this.next(); this.next(); const q = this.query(); this.expectOp(')'); return this.span({ k: 'subq', query: q }, st); } // Spark: f(TABLE(SELECT …))
      // BigQuery ML: ML.PREDICT(MODEL proje.veri.model, TABLE t | (SELECT …)) — TABLE okunan bir tablodur
      if (this.d === 'databricks' && /^[XB]$/.test(u) && nx && nx.t === 'qid' && nx.s === st.e) { this.next(); this.next(); return this.span({ k: 'lit', lt: 'str', v: nx.v }, st); } // X"1A"
      if (this.d === 'bigquery' && this.isNameTok(nx) && !(nx.t === 'word' && (RESERVED.has(nx.u) || CLAUSE_STOP.has(nx.u))) && this.k[this.i - 1] && ['(', ','].includes(this.k[this.i - 1].v)) {
        if (u === 'MODEL') { this.next(); const m = this.objectName(true); return this.span({ k: 'lit', lt: 'str', v: m.name }, st); }
        if (u === 'TABLE' && this.atOp('(', 2)) { this.next(); return this.primary(); } // TABLE GAP_FILL(…): tablo işlevi
        if (u === 'TABLE') { const body = this.setTerm(); return this.span({ k: 'subq', query: this.span({ type: 'query', ctes: [], body, orderBy: [], limit: null }, st) }, st); }
      }
      if ((u === 'ARRAY' || (this.d === 'oracle' && (u === 'CURSOR' || u === 'MULTISET'))) && nx && nx.t === 'op' && nx.v === '(' && this.isW(this.peek(2), 'SELECT', 'WITH')) { this.next(); this.next(); const q = this.query(); this.expectOp(')'); return this.span({ k: 'subq', query: q }, st); }
      if (u === 'ARRAY' && nx && nx.t === 'op' && (nx.v === '[' || nx.v === '<')) { this.next(); if (this.atOp('<')) this.skipAngle(); if (this.atOp('[') && this.d !== 'tsql') return this.primary(); this.skipBalanced(); return this.span({ k: 'other' }, st); }
    }
    if (st.t === 'word' || st.t === 'qid') {
      const name = this.objectName();
      if (this.atOp('.') && this.atOp('*', 1)) { this.next(); this.next(); return this.span({ k: 'star', q: name.parts }, st); }
      if (this.d === 'snowflake' && this.atOp('.') && this.peek(1) && this.peek(1).t === 'param' && /^\$\d+$/.test(this.peek(1).v)) { this.next(); const n = this.next().v; return this.span({ k: 'col', parts: [...name.parts, n], pos: +n.slice(1) }, st); }
      if (this.atOp('(') && !(this.atOp('+', 1) && this.atOp(')', 2))) return this.call(name.parts.join('.'), name, st);
      // Oracle dizi: sira.NEXTVAL / sira.CURRVAL bir sütun değil, sayaç çağrısıdır
      if ((this.d === 'oracle' || this.d === 'snowflake') && name.parts.length > 1 && /^(NEXTVAL|CURRVAL)$/i.test(name.parts[name.parts.length - 1])) return this.span({ k: 'fn', name: name.parts.join('.'), u: 'NEXTVAL', args: [], niladic: true }, st);
      { const c = this.span({ k: 'col', parts: name.parts }, st); const v = (name.parts.length < 3 || this.d === 'bigquery' || this.d === 'databricks') && this.degisken(st.i, name.parts[0]); if (v) { c.degisken = true; c.atanan = v.atanan; c.par = v.par; c.ayniAd = this.ayniAdi === undefined ? (this.ayniAdi = this.ayniAd() || null) : this.ayniAdi; } return c; }
    }
    this.issue('unexpected', st); this.next(); return this.span({ k: 'other' }, st);
  }
  skipCurly() { let d = 0; while (!this.eof()) { const t = this.next(); if (t.v === '{') d++; else if (t.v === '}') { d--; if (d <= 0) return; } } }
  caseExpr() {
    const st = this.next();
    const node = { k: 'case', operand: null, whens: [], else: null };
    if (!this.atW('WHEN')) node.operand = this.expr();
    while (this.eatW('WHEN')) { const w = this.expr(); this.eatW('THEN'); const th = this.expr(); node.whens.push({ when: w, then: th }); }
    if (this.eatW('ELSE')) node.else = this.expr();
    if (!this.eatW('END')) this.issue('expected', this.peek(), 'END'); else if (this.d === 'oracle' && this.atW('CASE') && this.isW(this.peek(1), 'AS')) this.next(); // END CASE AS ad
    return this.span(node, st);
  }
  call(name, nameNode, st) {
    st = st || (nameNode ? { s: nameNode.s, line: nameNode.line } : this.peek());
    this.next(); // (
    const last = name.split('.').pop().toUpperCase();
    const fn = { k: 'fn', name, u: last, args: [], distinct: false, over: null };
    if (this.eatOp(')')) return this.afterCall(fn, st);
    if (this.atW('DISTINCT', 'ALL')) { if (this.next().u === 'DISTINCT') fn.distinct = true; }
    // Oracle veri madenciliği işlevleri: PREDICTION(model COST MODEL USING a, b), CLUSTER_DETAILS(m, id, 5 USING t.*). Yalnız USING'den sonrası sütundur.
    if (this.d === 'oracle' && /^(PREDICTION|CLUSTER_|FEATURE_|ORA_DM_PARTITION_NAME$)/.test(last)) {
      while (!this.eof() && !this.atOp(')') && !this.atOp(';')) {
        if (this.eatW('USING')) { do { const p0 = this.i; const a = this.expr(); if (!a.empty && a.k !== 'star') fn.args.push(a); this.eatW('AS'); if (this.isIdent(this.peek()) && !this.atOp('(', 1) && !this.atW('AND', 'OR')) this.next(); if (this.i === p0) this.next(); } while (this.eatOp(',')); while (!this.eof() && !this.atOp(')') && !this.atOp(';')) this.next(); }
        else if (this.atOp('(')) this.skipBalanced(); else this.next();
      }
      this.expectOp(')'); return this.afterCall(fn, st);
    }
    if (this.atOp('*') && this.atOp(')', 1)) { this.next(); this.next(); fn.args.push({ k: 'star', count: true }); return this.afterCall(fn, st); }
    for (let guard = 0; guard < 5000 && !this.eof(); guard++) {
      if (this.atW('LEADING', 'TRAILING', 'BOTH')) { this.next(); this.eatW('FROM'); }
      if (this.d === 'postgres' && this.atW('VARIADIC') && !this.atOp(',', 1) && !this.atOp(')', 1)) this.next();
      if (this.atOp(')')) break;
      if (this.atW('ORDER') && this.isW(this.peek(1), 'BY')) { this.next(); this.next(); fn.orderArgs = this.orderList(); continue; }
      if (this.d === 'tsql' && this.atW('BULK') && this.peek(1) && this.peek(1).t === 'str') this.next(); // OPENROWSET(BULK 'dosya', FORMAT = 'PARQUET')
      if (this.d === 'tsql' && last === 'OPENROWSET' && this.isIdent(this.peek()) && this.atOp('=', 1)) { this.next(); this.next(); if (this.atOp('(')) this.skipBalanced(); else this.unary(); this.eatOp(','); continue; } // seçenek: ad = değer
      if (this.atW('PARTITION') && this.isW(this.peek(1), 'BY')) { this.next(); this.next(); fn.args.push(...this.exprList()); continue; } // APPROX_RANK(PARTITION BY a ORDER BY …)
      if (this.d === 'oracle' && last === 'XMLELEMENT' && !fn.args.length && this.isNameTok(this.peek()) && this.peek(1) && this.peek(1).t === 'op' && (this.peek(1).v === ',' || this.peek(1).v === ')')) { this.next(); if (this.eatOp(',')) continue; break; } // XMLELEMENT("ROWSET", …): öğe adı, sütun değil
      if (this.d === 'oracle' && this.atW('KEY') && this.peek(1) && this.peek(1).t === 'str') this.next(); // JSON_OBJECT(KEY 'ad' VALUE ad)
      if (this.atW('SEPARATOR')) { this.next(); this.unary(); continue; }
      if (this.atW('LANGUAGE') && this.d === 'tsql') { this.next(); this.unary(); this.eatOp(','); continue; } // CONTAINSTABLE(…, LANGUAGE @dil)
      // adlı bağımsız değişken: f(p_tablo := 'x') / f(p => 1) — ad sütun değildir
      if (this.peek() && (this.peek().t === 'word' || this.peek().t === 'qid') && (this.atOp(':=', 1) || this.atOp('=>', 1))) { this.next(); this.next(); }
      // Oracle LISTAGG(… ON OVERFLOW TRUNCATE '…' WITH COUNT)
      if (this.atW('ON') && this.isW(this.peek(1), 'OVERFLOW')) { while (!this.eof() && !this.atOp(')')) this.next(); continue; }
      if (this.atW('SELECT')) { const q0 = this.peek(), q = this.query(); fn.args.push(this.span({ k: 'subq', query: q }, q0)); if (this.eatOp(',')) continue; break; } // UNNEST(SELECT JSON {…} FROM …)
      const lam = this.lambdaAhead(fn.u);
      const a = lam ? this.lambda(lam) : this.expr(); if (!a.empty) fn.args.push(a);
      if (last === 'XMLATTRIBUTES' || last === 'XMLFOREST') { if (this.isIdent(this.peek()) && (this.atOp(',', 1) || this.atOp(')', 1))) this.next(); }
      if (this.d === 'oracle' && last.startsWith('JSON_') && this.eatOp(':')) { const b = this.expr(); if (!b.empty) fn.args.push(b); }
      if (this.d === 'oracle' && last.startsWith('JSON_') && this.atW('VALUE')) { this.next(); const b = this.expr(); if (!b.empty) fn.args.push(b); }
      if (this.d === 'tsql' && this.atW('USE') && this.isW(this.peek(1), 'MODEL')) { this.next(); this.next(); this.objectName(); if (this.atW('PARAMETERS')) { this.next(); if (this.atOp('(')) this.skipBalanced(); else this.unary(); } } // AI_GENERATE_EMBEDDINGS(metin USE MODEL m)
      if (this.d === 'tsql' && this.atW('NULL') && this.isW(this.peek(1), 'ON') && this.isW(this.peek(2), 'ERROR')) { this.next(); this.next(); this.next(); }
      if (this.d === 'tsql' && last.startsWith('JSON_')) { // JSON_OBJECT('anahtar': değer, … NULL ON NULL)
        if (this.eatOp(':')) { const b = this.expr(); if (!b.empty) fn.args.push(b); }
        if (this.atW('NULL') && this.isW(this.peek(1), 'ON') && this.isW(this.peek(2), 'NULL')) { this.next(); this.next(); this.next(); }
      }
      // aradaki anahtar sözcükler: FROM, FOR, AS, USING, IGNORE NULLS ORDER BY … LIMIT, HAVING MAX x (BigQuery) …
      for (let g2 = 0; g2 < 20; g2++) {
      if (this.atW('ORDER') && this.isW(this.peek(1), 'BY')) { this.next(); this.next(); fn.orderArgs = this.orderList(); continue; }
      if (this.atW('SEPARATOR')) { this.next(); this.unary(); continue; }
      if (this.atW('HAVING') && this.isW(this.peek(1), 'MAX', 'MIN')) { this.next(); this.next(); const h = this.expr(); fn.args.push(h); continue; }
      if (this.atW('ON') && this.isW(this.peek(1), 'OVERFLOW')) { while (!this.eof() && !this.atOp(')')) this.next(); break; }
      if (/^JSON/.test(last) && this.atW('TRUE', 'FALSE', 'NULL', 'UNKNOWN') && this.isW(this.peek(1), 'ON')) { this.next(); continue; } // JSON_EXISTS(… TRUE ON ERROR)
      if (!(this.atW('FROM', 'FOR', 'USING', 'IGNORE', 'RESPECT', 'NULLS', 'LIMIT', 'PASSING', 'COLUMNS', 'RETURNING', 'SCALAR', 'UNCONDITIONAL', 'FORMAT', 'ON', 'ERROR', 'EMPTY', 'CONVERSION', 'DEFAULT', 'WITH', 'WITHOUT', 'WRAPPER', 'KEEP', 'OMIT', 'QUOTES', 'PRESERVE', 'ABSENT', 'STRICT', 'LAX') || this.atW('AS'))) break;
      {
        const kw = this.next().u;
        if (kw === 'AS') { this.type(); continue; }
        if (kw === 'WITH' || kw === 'WITHOUT') { this.eatW('CONDITIONAL', 'UNCONDITIONAL'); if (this.atW('ARRAY') && this.isW(this.peek(1), 'WRAPPER')) this.next(); } // JSON_QUERY(… WITH ARRAY WRAPPER)
        if (kw === 'RETURNING' && this.eatW('CONTENT')) continue; // XMLQUERY(… RETURNING CONTENT)
        if (kw === 'ON') this.eatW('NULL'); // ABSENT ON NULL
        if (kw === 'RETURNING' || kw === 'STRICT' || kw === 'LAX' || kw === 'SCALAR' || kw === 'UNCONDITIONAL' || kw === 'EMPTY') { if (kw === 'SCALAR') this.eatW('STRING'); if (kw === 'EMPTY') this.eatW('ARRAY', 'OBJECT'); if (kw === 'RETURNING' && !this.atOp(')') && !this.atOp(',')) { this.type(); if (this.atW('CHARACTER') && this.isW(this.peek(1), 'SET')) { this.next(); this.next(); this.next(); } } continue; }
        if (kw === 'USING' && this.isNameTok(this.peek())) { this.next(); continue; }
        if (kw === 'COLUMNS') {
          if (this.atOp('(')) this.skipBalanced();
          else while (!this.eof() && !this.atOp(')') && !this.atOp(';')) { if (this.atOp('(')) this.skipBalanced(); else this.next(); } // XMLTABLE('…' PASSING x COLUMNS ad VARCHAR2(20) PATH '.')
          continue;
        }
        if (this.atOp(')') || this.atOp(',')) break;
        if (kw === 'NULLS' || kw === 'IGNORE' || kw === 'RESPECT' || kw === 'ON' || kw === 'CONVERSION' || kw === 'ERROR' || kw === 'EMPTY' || kw === 'WITH' || kw === 'WITHOUT' || kw === 'WRAPPER' || kw === 'KEEP' || kw === 'OMIT' || kw === 'QUOTES' || kw === 'PRESERVE' || kw === 'ABSENT' || kw === 'STRICT' || kw === 'LAX') continue;
        const b = this.expr(); if (!b.empty) fn.args.push(b); if (kw === 'LIMIT' && this.eatW('OFFSET')) this.expr();
      }
      }
      if (this.eatOp(',')) continue;
      if (this.atOp(')')) break;
      if (this.d === 'tsql' && last === 'OPENROWSET' && this.atOp(';') && this.peek(1) && this.peek(1).t === 'str') { this.next(); continue; } // 'yol.mdb'; 'kullanıcı'; 'parola'
      if (this.atOp(';') || (this.peek() && this.peek().t === 'word' && STMT_START.has(this.peek().u) && this.peek().u !== 'SET' && this.peek().u !== 'REPLACE')) break;
      this.issue('unexpected', this.peek()); this.next();
    }
    this.expectOp(')');
    // tarih bölümü bağımsız değişkenleri (DATEADD(day, ...)) sütun değildir
    if (DATEPART_FNS.has(last)) fn.args = fn.args.map((a, i) => a.k === 'col' && !(i > 0 && ((fn.args[0].k === 'lit' && fn.args[0].lt === 'str') || (fn.args[0].k === 'col' && fn.args[0].parts.length === 1 && DATE_UNIT.test(fn.args[0].parts[0]) && !/^date$/i.test(fn.args[0].parts[0])))) && a.parts.length === 1 && DATE_UNIT.test(a.parts[0]) ? { k: 'lit', lt: 'unit', v: a.parts[0], s: a.s, end: a.end, line: a.line } : a);
    return this.afterCall(fn, st);
  }
  // Snowflake / Databricks: FILTER(dizi, x -> x > esik), REDUCE(dizi, 0, (toplam, x) -> toplam + x). Ok işaretinin solundaki adlar sütun değildir.
  lambdaAhead(ad = '') {
    if (this.d !== 'snowflake' && this.d !== 'databricks' && !(this.d === 'postgres' && DIZI_ISLEVI.test(ad))) return null; // Trino ve DuckDB betikleri PostgreSQL diye okunur; orada -> JSON işlecidir, yalnız dizi işlevlerinde oktur
    const names = []; let j = 0;
    if (this.atOp('(')) { for (j = 1; ; j++) { const t = this.peek(j); if (!t || t.t !== 'word' && !(t.t === 'op' && t.v === ',')) break; if (t.t === 'word') names.push(t.v); } if (!this.atOp(')', j)) return null; j++; }
    else if (this.isIdent(this.peek())) { names.push(this.peek().v); for (j = 1; this.isW(this.peek(j)) && j < 3 && !this.atOp('->', j); j++); }
    return names.length && this.atOp('->', j) ? { names: names.map(x => x.toLowerCase()), n: j + 1 } : null;
  }
  lambda(l) {
    const st = this.peek(); for (let k = 0; k < l.n; k++) this.next();
    const body = this.expr();
    const walk = e => { if (!e || typeof e !== 'object') return; for (const c of children(e)) walk(c); if (e.k === 'col' && l.names.includes(String(e.parts[0]).toLowerCase())) { e.k = 'lit'; e.lt = 'unit'; e.v = e.parts.join('.'); } };
    walk(body); return this.span({ k: 'other', items: [body] }, st);
  }
  afterCall(fn, st) {
    { const t = this.k[this.i]; if (!t || t.t !== 'word') return this.span(fn, st); } // aşağıdaki eklerin hepsi sözcükle başlar
    if (this.d === 'databricks' && fn.u === 'TRANSFORM' && (this.atW('USING') || (this.atW('ROW') && this.isW(this.peek(1), 'FORMAT')))) {
      // Satırları dış betikten geçirir: çıkan sütunların kökeni girdi sütunlarının hepsidir. Betik ve çıktı adları sütun değildir.
      for (let g = 0; g < 400 && !this.eof() && !this.atOp(';') && !this.atW('FROM'); g++) { if (this.atOp('(')) this.skipBalanced(); else this.next(); }
      return this.span({ k: 'other', items: fn.args }, st);
    }
    if (this.d === 'mysql' && fn.u === 'MATCH' && this.atW('AGAINST') && this.atOp('(', 1)) { this.next(); this.skipBalanced(); } // MATCH (baslik, metin) AGAINST ('…' IN BOOLEAN MODE)
    if (this.atW('WITHIN') && this.isW(this.peek(1), 'GROUP')) { this.next(); this.next(); this.expectOp('('); if (this.d === 'tsql' && this.atW('GRAPH') && this.isW(this.peek(1), 'PATH')) { this.next(); this.next(); fn.graf = true; } else { this.eatW('ORDER'); this.eatW('BY'); fn.orderArgs = this.orderList(); } this.expectOp(')'); }
    if (this.atW('FILTER') && this.atOp('(', 1)) { this.next(); this.next(); this.eatW('WHERE'); fn.filter = this.expr(); this.expectOp(')'); }
    if (this.atW('KEEP') && this.atOp('(', 1)) { // Oracle: MAX(maas) KEEP (DENSE_RANK FIRST ORDER BY giris) — hangi satırın alınacağını giriş tarihi belirler
      this.next(); this.next(); while (!this.eof() && !this.atOp(')') && !this.atW('ORDER')) this.next();
      if (this.eatW('ORDER')) { this.eatW('BY'); fn.orderArgs = this.orderList(); } this.expectOp(')');
    }
    if (this.atW('IGNORE', 'RESPECT') && this.isW(this.peek(1), 'NULLS')) { this.next(); this.next(); }
    if (this.atW('OVER')) {
      this.next();
      if (this.atOp('(')) {
        fn.over = this.overSpec();
      } else { const nm = this.ident(); fn.over = { partition: [], order: [], named: true, base: nm }; }
      if (fn.over.base) this.namedOvers.push(fn.over);
    }
    return this.span(fn, st);
  }
  // OVER ( [ad] PARTITION BY … ORDER BY … çerçeve ) — WINDOW tanımı da aynı biçimdedir
  overSpec() {
    this.next(); const over = { partition: [], order: [] };
    if (this.isIdent(this.peek()) && !this.atW('PARTITION', 'ORDER', 'ROWS', 'RANGE', 'GROUPS')) over.base = this.next().v;
    if (this.atW('PARTITION') && this.isW(this.peek(1), 'BY')) { this.next(); this.next(); over.partition = this.exprList(); }
    if (this.atW('ORDER') && this.isW(this.peek(1), 'BY')) { this.next(); this.next(); over.order = this.orderList(); }
    if (this.atW('ROWS', 'RANGE', 'GROUPS')) { over.frame = this.peek().u; const f0 = this.peek().s; while (!this.eof() && !this.atOp(')')) { if (this.atOp('(')) this.skipBalanced(); else this.next(); } over.frameText = this.sql.slice(f0, this.lastEnd); }
    this.expectOp(')');
    return over;
  }
  // İsimli pencereyi (OVER w, OVER (w ORDER BY …)) tanımıyla birleştirir: köken ve kurallar içeride yazılmış gibi görür
  bindWindows(sel, from) {
    const rest = [];
    for (const o of this.namedOvers.splice(from)) {
      let w = o, hops = 0, ok = true;
      const part = [], ord = []; let frame = o.frame, frameText = o.frameText;
      if (o.partition.length) part.push(o.partition); if (o.order.length) ord.push(o.order);
      while (w.base && hops++ < 10) {
        const d = sel.windows && sel.windows.get(w.base.toLowerCase().replace(TR_FOLD, trFold));
        if (!d) { ok = false; break; }
        if (d.partition.length) part.push(d.partition); if (d.order.length) ord.push(d.order);
        if (!frame && d.frame) { frame = d.frame; frameText = d.frameText; }
        w = d;
      }
      if (!ok) { rest.push(o); continue; }
      o.partition = part[0] || []; o.order = ord[0] || []; if (frame) { o.frame = frame; o.frameText = frameText; }
      o.named = false;
    }
    this.namedOvers.push(...rest);
  }
}

// Bir ifade ağacının çocuklarını gezer (alt sorgulara inmeden). Kurallar ve köken bunu kullanır.
export function children(e) {
  if (!e) return [];
  switch (e.k) {
    case 'bin': return [e.l, e.r];
    case 'un': return [e.e];
    case 'is': return [e.e];
    case 'in': return [e.e, ...(e.list || [])];
    case 'between': return [e.e, e.lo, e.hi];
    case 'case': return [e.operand, ...e.whens.flatMap(w => [w.when, w.then]), e.else].filter(Boolean);
    case 'cast': return [e.e];
    case 'fn': return [...e.args, ...(e.orderArgs || []).map(o => o.e), e.filter, ...(e.over ? [...e.over.partition, ...e.over.order.map(o => o.e)] : [])].filter(Boolean);
    case 'row': case 'other': return e.items || [];
    case 'lit': return e.inner ? [e.inner] : [];
    default: return [];
  }
}
// İfadenin içindeki alt sorgular (subq, exists, in (select))
const starIn = b => { while (b && b.type === 'set') { if (starIn(b.right)) return true; b = b.left; } return !b || (b.type === 'query' ? starIn(b.body) : b.type === 'select' ? b.items.some(i => i.star) : false); };
const hasQuery = e => { const y = [e]; while (y.length) { const x = y.pop(); if (!x) continue; if (subqueries(x).length) return true; y.push(...children(x)); } return false; };
export function subqueries(e) {
  if (!e) return [];
  if (e.k === 'subq' || e.k === 'exists') return [e.query];
  if (e.k === 'in' && e.query) return [e.query];
  return [];
}
