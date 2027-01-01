// PostgreSQL yapı değişikliği (geçiş betiği) denetimleri, 0.14.0. Yalnız belirteçlere bakar: ALTER TABLE ve CREATE INDEX sorgu ağacına girmez.
// Dosyanın kendisinin kurduğu tablo boştur, kilit sürmez: söylenmez. Aynı türden on ifade tek bulguda sayılır.
import { tokenize } from './lexer.js';
const AD = t => (t ? (t.t === 'word' ? t.u : t.t === 'qid' ? '"' + t.v : '') : '');
const op = (t, v) => !!t && t.t === 'op' && t.v === v;
// İşlem boyunca tek değer veren işlevler: tablo yeniden yazılmaz. Ötekiler (RANDOM, NEXTVAL, kullanıcı işlevi) her satırda çalışır
const DURAGAN = /^(NOW|STATEMENT_TIMESTAMP|TRANSACTION_TIMESTAMP|CURRENT_\w+|LOCALTIME\w*|TIMEZONE|DATE_TRUNC|TO_\w+|MAKE_\w+|JSONB?_(?:BUILD_)?(?:OBJECT|ARRAY)|COALESCE|NULLIF|LOWER|UPPER|CONCAT|MD5|ARRAY|CAST|EXTRACT|DATE|ROW|VARCHAR|CHAR|CHARACTER|VARYING|NUMERIC|DECIMAL|BIT|TIME|TIMESTAMP|TIMESTAMPTZ|INTERVAL|CHECK|REFERENCES|CURRENT_SETTING|HSTORE|FLOAT|IN|ANY|AND|OR|NOT|DEFAULT)$/;
const KISIT = new Set(['CONSTRAINT', 'CHECK', 'FOREIGN', 'UNIQUE', 'PRIMARY', 'EXCLUDE']);
const bayt = s => new TextEncoder().encode(s).length;

export function gocKurallari(res, add, h) {
  const { sql } = res, tk = tokenize(sql, 'postgres'), at = h.at, ilk = h.ilk;
  const ifadeler = []; let p = [], d = 0;
  for (const t of tk) { if (op(t, '(')) d++; else if (op(t, ')')) d = Math.max(0, d - 1); if (op(t, ';') && !d) { if (p.length) ifadeler.push(p); p = []; } else p.push(t); }
  if (p.length) ifadeler.push(p);
  // a.b."c" → { ad, son }: karşılaştırma küçük harfle, tırnaklı ad olduğu gibi
  const adOku = (x, i) => { const y = []; for (;;) { const t = x[i]; if (!t || !(t.t === 'word' || t.t === 'qid')) break; y.push(t.t === 'qid' ? t.v : t.v.toLowerCase()); i++; if (!op(x[i], '.')) break; i++; } return y.length ? { ad: y.join('.'), kisa: y.slice(-2).join('.').replace(/^public\./, ''), i } : null; };
  const gec = (x, i, ...w) => { while (x[i] && w.includes(AD(x[i]))) i++; return i; };
  const eklenen = new Set(), yeni = new Set(), kilit = new Map(); const bekleyen = new Set(), dogrulanan = new Map(), denetim = new Map(), kapali = new Map(); let islem = false, acilan = null, islemNo = 0; // NOT VALID ile eklenmiş, aynı işlemde henüz doğrulanmamış kısıtlar
  const kurulu = a => a && yeni.has(a.kisa), kaydet = a => { if (a) yeni.add(a.kisa); };
  const yaz = (tur, t, a, ek = {}) => { const k = kilit.get(tur); if (k) { k.n++; return; } kilit.set(tur, { t, n: 1, p: { tur, table: a ? a.ad : '', ...ek } }); };
  // Ekleme önerisi: ifadenin içindeki bir yere sözcük koyar
  const ekle = (i0, i1, metin, son = i1) => { const z = son.e - i0.s < 500 ? son : i1; return { from: sql.slice(i0.s, z.e), to: `${sql.slice(i0.s, i1.e)} ${metin}${sql.slice(i1.e, z.e)}`, node: i0 }; };

  for (const x of ifadeler) {
    const a = AD(x[0]), b = AD(x[1]), t0 = x[0];
    if (a === 'BEGIN' || (a === 'START' && b === 'TRANSACTION')) {
      // BEGIN … BEGIN: PostgreSQL'de iç içe işlem yoktur; ikinci BEGIN yok sayılır, ilk COMMIT hepsini kapatır. BEGIN ATOMIC işlev gövdesidir
      if (x.length > 1 && !/^(TRANSACTION|WORK|ISOLATION|READ|DEFERRABLE|NOT)$/.test(b)) { islemNo = -1; continue; }
      if (islem && islemNo >= 0 && ilk('icIslem')) add('nestedTran', 'mid', at(t0), {});
      if (!islem) { acilan = t0; } islem = true; continue;
    }
    if (/^(COMMIT|ROLLBACK|END|ABORT)$/.test(a)) { if (!(a === 'ROLLBACK' && x.some(t => /^(TO|SAVEPOINT)$/.test(AD(t)))) && !x.some(t => AD(t) === 'CHAIN')) { islem = false; acilan = null; bekleyen.clear(); } continue; }
    if (a === 'PREPARE' && b === 'TRANSACTION') { islem = false; acilan = null; continue; }
    if (a === 'CREATE') {
      let i = gec(x, 1, 'GLOBAL', 'LOCAL', 'TEMP', 'TEMPORARY', 'UNLOGGED', 'FOREIGN', 'MATERIALIZED', 'OR', 'REPLACE');
      if (/^(TABLE|VIEW)$/.test(AD(x[i]))) { kaydet(adOku(x, gec(x, i + 1, 'IF', 'NOT', 'EXISTS'))); continue; }
      if (b === 'DOMAIN') { kaydet(adOku(x, 2)); continue; }
      const u = AD(x[1]) === 'UNIQUE' ? 2 : 1;
      if (AD(x[u]) === 'INDEX') {
        const es = AD(x[u + 1]) === 'CONCURRENTLY', on = x.findIndex(t => AD(t) === 'ON'), T = on > 0 ? adOku(x, gec(x, on + 1, 'ONLY')) : null;
        if (es && islem) { if (ilk('esIslem')) add('concurrentInTran', 'high', at(t0), { cmd: 'CREATE INDEX CONCURRENTLY' }); }
        else if (!es && !kurulu(T)) yaz('index', t0, T, islem ? { islem: true } : { duzelt: ekle(t0, x[u], 'CONCURRENTLY', x[x.length - 1]) });
      }
      continue;
    }
    if (a === 'SELECT') { const k = x.findIndex(t => AD(t) === 'INTO'); if (k > 0) kaydet(adOku(x, gec(x, k + 1, 'TEMP', 'TEMPORARY', 'UNLOGGED', 'TABLE'))); continue; }
    // ALTER DOMAIN … ADD CHECK: türü kullanan bütün tablolar taranır
    if (a === 'ALTER' && b === 'DOMAIN' && x.some((t, i) => AD(t) === 'ADD') && !x.some((t, i) => AD(t) === 'NOT' && AD(x[i + 1]) === 'VALID')) { const D = adOku(x, 2); if (!kurulu(D)) yaz('domain', t0, D); continue; }
    if (a === 'DROP' && b === 'INDEX') {
      const es = AD(x[2]) === 'CONCURRENTLY';
      if (es && islem) { if (ilk('esIslem')) add('concurrentInTran', 'high', at(t0), { cmd: 'DROP INDEX CONCURRENTLY' }); }
      else if (!es) yaz('dropIndex', t0, adOku(x, gec(x, 2, 'IF', 'EXISTS')), islem ? { islem: true } : { duzelt: ekle(t0, x[1], 'CONCURRENTLY', x[x.length - 1]) });
      continue;
    }
    if (a === 'REINDEX') {
      const es = x.some((t, i) => i < 9 && AD(t) === 'CONCURRENTLY'), i = x.findIndex(t => /^(INDEX|TABLE|SCHEMA|DATABASE|SYSTEM)$/.test(AD(t)));
      if (es && islem) { if (ilk('esIslem')) add('concurrentInTran', 'high', at(t0), { cmd: 'REINDEX CONCURRENTLY' }); }
      else if (!es && i > 0 && AD(x[i]) !== 'SYSTEM') yaz('reindex', t0, adOku(x, i + 1), islem ? { islem: true } : { duzelt: ekle(t0, x[i], 'CONCURRENTLY', x[x.length - 1]) });
      continue;
    }
    if (a === 'VACUUM') { if (x.slice(1, 8).some((t, i, L) => AD(t) === 'FULL' && !/^(FALSE|OFF|0)$/.test(AD(L[i + 1]) || (L[i + 1] || {}).v || ''))) yaz('rewrite', t0, null, { cmd: 'VACUUM FULL' }); continue; }
    if (a === 'CLUSTER') { yaz('rewrite', t0, adOku(x, gec(x, 1, 'VERBOSE')), { cmd: 'CLUSTER' }); continue; }
    if (a === 'TRUNCATE' && x.some(t => AD(t) === 'CASCADE')) { const T = adOku(x, gec(x, 1, 'TABLE', 'ONLY')); if (!kurulu(T)) add('dropCascade', 'mid', at(t0), { cmd: 'TRUNCATE', table: T ? T.ad : '', bosalt: true }); continue; }
    if (a === 'DROP' && /^(TABLE|SCHEMA|VIEW|MATERIALIZED|TYPE|DOMAIN|SEQUENCE|FUNCTION|EXTENSION)$/.test(b) && AD(x[x.length - 1]) === 'CASCADE') {
      const T = adOku(x, gec(x, 2, 'VIEW', 'IF', 'EXISTS')); // aynı dosya ardından yeniden kuruyorsa sıfırdan kurulum betiğidir
      const yenidenKurulur = T && ifadeler.some(y => AD(y[0]) === 'CREATE' && y.slice(1, 12).some((t, i) => { const q = adOku(y.slice(1), i); return q && q.kisa === T.kisa; }));
      if (T && !kurulu(T) && !yenidenKurulur && ilk('cascade')) add('dropCascade', x.some((t, i) => AD(t) === 'IF' && AD(x[i + 1]) === 'EXISTS') ? 'info' : 'mid', at(t0), { cmd: `DROP ${b === 'MATERIALIZED' ? 'MATERIALIZED VIEW' : b}`, table: T.ad });
      continue;
    }
    if (a !== 'ALTER' || !/^(TABLE|VIEW|MATERIALIZED|FOREIGN)$/.test(b)) continue;
    const T = adOku(x, gec(x, 2, 'VIEW', 'TABLE', 'IF', 'EXISTS', 'ONLY')); if (!T || kurulu(T)) continue;
    // ALTER TABLE t eylem, eylem, …
    const eylem = []; let e = [], dd = 0;
    for (const t of x.slice(T.i)) { if (op(t, '(')) dd++; else if (op(t, ')')) dd--; if (op(t, ',') && !dd) { eylem.push(e); e = []; } else e.push(t); } if (e.length) eylem.push(e);
    const ekli = new Set(eylem.filter(y => AD(y[0]) === 'ADD' && y.some((t, i) => AD(t) === 'NOT' && AD(y[i + 1]) === 'VALID')).map(y => AD(y[1]) === 'CONSTRAINT' && y[2] ? y[2].v.toLowerCase() : ''));
    for (const y of eylem) {
      if (b !== 'TABLE' && AD(y[0]) !== 'RENAME') continue; // dış tablo ve görünümde satır taranmaz
      const k0 = AD(y[0]), W = y.map(AD), var_ = (...w) => W.some((_, k) => w.every((z, m) => W[k + m] === z)); // ardışık sözcükler: CHECK (x IS NOT NULL) NOT VALID'de ikinci NOT
      if (k0 === 'DETACH' && W.includes('PARTITION')) { if (W.includes('CONCURRENTLY') && islem && ilk('esIslem')) add('concurrentInTran', 'high', at(y[0]), { cmd: 'DETACH PARTITION … CONCURRENTLY' }); continue; }
      if (k0 === 'VALIDATE') { const c = y[2] ? y[2].v.toLowerCase() : ''; if (ekli.has(c) || (islem && bekleyen.has(T.kisa + '|' + c))) yaz('validate', y[0], T); if (!dogrulanan.has(T.kisa)) dogrulanan.set(T.kisa, []); dogrulanan.get(T.kisa).push(denetim.has(T.kisa + '|' + c) ? { sutunlar: denetim.get(T.kisa + '|' + c) } : { ad: c }); continue; }
      if (k0 === 'RENAME') {
        const sutun = W[1] !== 'TO' && W[1] !== 'CONSTRAINT'; if (W[1] === 'CONSTRAINT') continue;
        if (ilk('ren' + (sutun ? 's' : 't'))) { const to = y[y.length - 1], esk = sutun ? y[gec(y, 1, 'COLUMN')] : null; add('renameBreaks', 'info', at(y[0]), { table: T.ad, col: esk ? esk.v : null, to: to ? to.v : '' }); }
        continue;
      }
      // Silinen sütunu hâlâ okuyan uygulama aynı anda hata verir. Aynı dosyada eklenen sütun ve yedek sütun sayılmaz
      if (k0 === 'DROP' && W[1] !== 'CONSTRAINT') { const c = y[gec(y, 1, 'COLUMN', 'IF', 'EXISTS')]; if (c && !/^(EXPRESSION|IDENTITY|DEFAULT|NOT)$/.test(W[1]) && !/(_old|_eski|_tmp|_bak|_yedek)$/i.test(c.v) && !eklenen.has(T.kisa + '|' + c.v.toLowerCase()) && ilk('dropCol')) add('dropColumn', 'info', at(y[0]), { table: T.ad, col: c.v }); continue; }
      if ((k0 === 'DISABLE' || k0 === 'ENABLE') && W.includes('TRIGGER')) { const k = T.kisa; if (k0 === 'DISABLE') { if (!kapali.has(k)) kapali.set(k, { t: y[0], ad: T.ad }); } else kapali.delete(k); continue; }
      if (k0 === 'ALTER') {
        const i = gec(y, 1, 'COLUMN'), col = y[i]; if (!col) continue;
        if (var_('SET', 'NOT', 'NULL')) { if ((dogrulanan.get(T.kisa) || []).some(z => z.sutunlar ? z.sutunlar.has(col.v.toLowerCase()) : !/(^|_)(fk|fkey|foreign|uq|uniq\w*|pk|pkey)(_|$)/.test(z.ad) /* kısıt bu dosyada yazılmamış: adı yabancı anahtar demiyorsa bu sütunundur sayılır */)) continue; /* bu sütun için doğrulanmış CHECK varsa PostgreSQL 12 ve sonrası taramaz */ yaz('notNull', y[0], T, { col: col.v }); }
        else if (AD(y[i + 1]) === 'TYPE' || (AD(y[i + 1]) === 'SET' && AD(y[i + 2]) === 'DATA')) yaz('type', y[0], T, { col: col.v });
        continue;
      }
      if (k0 !== 'ADD') continue;
      const i = gec(y, 1, 'COLUMN', 'IF', 'NOT', 'EXISTS'), ilkSoz = AD(y[i]);
      if (KISIT.has(ilkSoz) && W[1] !== 'COLUMN') {
        if (W[1] === 'CONSTRAINT' && y[2] && W.includes('CHECK')) denetim.set(T.kisa + '|' + y[2].v.toLowerCase(), new Set(y.slice(4).filter((t, j, L) => (t.t === 'word' || t.t === 'qid') && AD(L[j + 1]) === 'IS' && AD(L[j + 2]) === 'NOT').map(t => t.v.toLowerCase())));
        if (var_('NOT', 'VALID')) { if (W[1] === 'CONSTRAINT' && y[2]) bekleyen.add(T.kisa + '|' + y[2].v.toLowerCase()); continue; }
        if ((W.includes('USING') && var_('USING', 'INDEX'))) continue;
        const son = y[y.length - 1], tur = W.includes('FOREIGN') ? 'fk' : W.includes('CHECK') ? 'check' : W.includes('PRIMARY') ? 'pk' : W.includes('UNIQUE') ? 'unique' : null;
        if (tur) yaz(tur, y[0], T, tur === 'fk' || tur === 'check' ? { duzelt: ekle(y[0], son, 'NOT VALID') } : {});
        continue;
      }
      const ad = y[i]; if (ad) eklenen.add(T.kisa + '|' + ad.v.toLowerCase()); if (!ad || W[1] === 'NOT') continue; // ADD NOT NULL sütun: PostgreSQL 18 kısıtı
      const vars = W.indexOf('DEFAULT'), uretilen = W.includes('STORED') || W.includes('IDENTITY') || /SERIAL\d?$/.test(AD(y[i + 1]));
      if (uretilen || (vars > 0 && y.slice(vars + 1, W.includes('CHECK') ? W.indexOf('CHECK') : undefined).some((t, j) => (t.t === 'word' || t.t === 'qid') && !DURAGAN.test(AD(t)) && op(y[vars + 2 + j], '(')))) yaz('newCol', y[0], T, { col: ad.v });
      else if (var_('NOT', 'NULL') && vars < 0) { if (ilk('nn' + T.ad + ad.v)) add('addNotNull', 'mid', at(ad), { table: T.ad, col: ad.v }); }
      if (W.includes('UNIQUE') || W.includes('PRIMARY')) yaz(W.includes('PRIMARY') ? 'pk' : 'unique', y[0], T, {});
    }
  }
  // BEGIN var, COMMIT yok: bağlantı kapanınca bütün değişiklik geri alınır. Tek başına BEGIN parçası (ifade yoksa) söylenmez
  if (acilan && islemNo >= 0 && ifadeler.length > 1 && ifadeler[ifadeler.length - 1][0] !== acilan && ilk('commit')) add('tranNoCommit', 'mid', at(acilan), { pg: true });
  for (const k of kapali.values()) add('triggerOff', 'mid', at(k.t), { table: k.ad });
  for (const { t, n, p: q } of kilit.values()) { const { duzelt, ...r } = q; add('tableLock', q.tur === 'dropIndex' ? 'info' : 'mid', at(t), duzelt ? h.fx({ ...r, n }, duzelt.from, duzelt.to, duzelt.node) : { ...r, n }); }
  // 63 baytı aşan ad sessizce kesilir: iki uzun ad aynı ada düşebilir
  const uzun = tk.find(t => (t.t === 'word' || (t.t === 'qid' && sql[t.s] === '"' && !/[\n.]/.test(t.v))) && t.v.length > 31 && bayt(t.v) > 63 && !/\{\{|\{%/.test(t.v));
  if (uzun) { let k = uzun.v; while (bayt(k) > 63) k = k.slice(0, -1); add('nameTooLong', 'mid', at(uzun), { name: uzun.v, n: bayt(uzun.v), cut: k }); }
}
