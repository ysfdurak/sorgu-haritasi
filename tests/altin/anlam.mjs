// Çıktıyı anlam birimlerine ayırır. Altın soruların uyarlayıcısı da fark taraması da yazılı çıktıyı ve sonuç nesnesini YALNIZ buradan geçirip karşılaştırır.
// İlke: kullanıcının okuduğu sözcük, sayı, satır numarası ve anlamı olan sıra farktır; yazılış biçimi değildir.
//   Biçim (fark değil): başlık düzeyi, başlığın tek başına kalın satır olması, kalın ve eğik yazı, "·", boş satır, ayırma çizgisi, tablo çizgisi, satırın ya da paragrafın nereden bölündüğü,
//   aynı bölümdeki maddelerin sırası, JSON alan sırası, sonuç nesnesine eklenen yeni alan.
//   Fark: eklenen, silinen, değişen sözcük ve sayı; bir satırdaki yerler; maddenin bölümü; tablo hücresinin yeri; ← ve → yönü; SIRALI bölümlerde ve numaralı maddede sıra; bulguların önem sırası, puan ve sıklık sırası (sıraDegerleri).

/** Sırası anlam taşıyan bölümler: çıktı sütunları, ara adımlar, köken adımları, betiğin ifadeleri. */
export const SIRALI = /^(çıktı sütunları|output columns|ara adımlar|intermediate steps|adım adım|step by step|ifade$|statement$)/i;
const KAL = /^\s*(?:[-*_=]\s*){3,}$/, TABLO_CIZGI = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;

/** Satır içi biçim atılır; ">", "=", "_", "*" gibi SQL'de anlamı olan imler kalır. */
export const arindir = x => String(x ?? '').normalize('NFC').replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, '$1').replace(/(^|\s)_(?=\S)([^_]*[^_\s])_(?=\s|$)/g, '$1$2').replace(/`/g, '').replace(/\\([|*_<>[\]\\])/g, '$1')
  .replace(/(^|\s)·(?=\s|$)/g, '$1').replace(/\b[\d.,]+ ms\b/g, '').replace(/\b20\d\d-\d\d-\d\dT[\d:.]+Z\b/g, '').replace(/\s+/g, ' ').trim();
/** Tek başına duran kalın satır başlıktır; iki nokta ya da cümle sonuyla biten kalın yazı değildir. */
const KALIN = /^\*\*(?=\S)((?:(?!\*\*).)*[^\s.:;,!?…])\*\*\s*$/;
const huc = x => x.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map(arindir);

/** Metin → fiziksel satırlar: { tur: baslik | madde | tablo | kod | yazi, yazi, ic (girintili), bosluk (önünde boş satır), hucre }. */
function satirlaraAyir(metin) {
  const l = []; let kod = false, bos = false, kodIc = false;
  for (const ham of String(metin ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    if (/^\s*(```|~~~)/.test(ham)) { kod = !kod; kodIc = /^\s/.test(ham); bos = true; continue; }
    if (kod) { const y = ham.normalize('NFC').replace(/\s+/g, ' ').trim(); if (y) l.push({ tur: 'kod', yazi: y, ic: kodIc, bosluk: bos }); bos = false; continue; }
    if (!ham.trim() || KAL.test(ham) || (TABLO_CIZGI.test(ham) && ham.includes('-'))) { bos = true; continue; }
    const b = /^\s{0,3}#{1,6}\s+(.*?)\s*#*$/.exec(ham) ?? ((bos || !l.length) && KALIN.exec(ham)), m = /^(\s*)[-*+•]\s+(.*)$/.exec(ham) ?? /^(\s*)(\d+[.)]\s+.*)$/.exec(ham), ic = /^\s/.test(ham);
    if (b) l.push({ tur: 'baslik', yazi: arindir(b[1]), bosluk: true });
    else if (/^\s*\|.*\|\s*$/.test(ham)) { const hucre = huc(ham); l.push({ tur: 'tablo', hucre, yazi: hucre.join(' | '), bosluk: bos }); }
    else if (m) l.push({ tur: 'madde', yazi: arindir(m[2]), ic, bosluk: bos });
    else l.push({ tur: 'yazi', yazi: arindir(ham.replace(/^\s*>\s?/, '')), ic, bosluk: bos });
    bos = false;
  }
  return l.filter(x => x.yazi);
}

/** Bölünmüş satır maddesine, bölünmüş paragraf satırı öncekine eklenir. */
const surer = (once, x) => x.tur === 'yazi' && once && ((once.tur === 'madde' && (x.ic || !x.bosluk || /^[←→[(]/.test(x.yazi))) || (once.tur === 'yazi' && !x.bosluk));
const birlestir = l => l.reduce((c, x) => { const o = c.at(-1); if (surer(o, x)) o.yazi += ' ' + x.yazi; else c.push({ ...x }); return c; }, []);
/** Maddenin girintili kod bloğu maddeyle birlikte yer değiştirir. */
const kodEkle = l => l.reduce((c, x) => { const o = c.at(-1); if (x.tur === 'kod' && x.ic && o?.tur === 'madde') o.yazi += ' ' + x.yazi; else c.push(x); return c; }, []);
/** Metin → bölümler: { baslik, maddeler: [metin], tablo: [[hücre]], kod: metin, yazi: maddesiz yazı }. Bölünmüş satırlar maddesine eklenir. */
export function bolumler(metin) {
  const B = [{ baslik: '', maddeler: [], tablo: [], kod: '', yazi: '' }];
  for (const x of birlestir(satirlaraAyir(metin))) {
    const b = B.at(-1);
    if (x.tur === 'baslik') B.push({ baslik: x.yazi, maddeler: [], tablo: [], kod: '', yazi: '' }); else if (x.tur === 'madde') b.maddeler.push(x.yazi); else if (x.tur === 'tablo') b.tablo.push(x.hucre);
    else if (x.tur === 'kod') b.kod += (b.kod ? '\n' : '') + x.yazi; else b.yazi += (b.yazi ? ' ' : '') + x.yazi;
  }
  return B;
}
/** Desen aramak için tek biçim: başlık "# …", madde "- …", tablo "| … |", kod "kod: …"; her birim bir satır. */
export const tekBicim = metin => bolumler(metin).flatMap(b => [b.baslik && '# ' + b.baslik, b.yazi, ...b.maddeler.map(x => '- ' + x), ...b.tablo.map(h => `| ${h.join(' | ')} |`), b.kod && 'kod: ' + b.kod.replace(/\n/g, ' ')]).filter(Boolean).join('\n');

// ---------------------------------------------------------------- iki metnin farkı
/** Yan yana ad listesinin ve "←"den sonraki kaynakların sırası önemsizdir: "a, b" ile "b, a" aynı. */
const adListesi = x => { const p = x.split(', '); return p.length > 1 && p.every(y => /^[^\s,]+( \([^()]*\))?$/.test(y)) ? p.sort().join(', ') : x; };
function kaynakSirasi(x) {
  const i = x.indexOf('← '); if (i < 0) return adListesi(x);
  const p = []; let d = 0, son = ''; for (const c of x.slice(i + 2)) { if ('[('.includes(c)) d++; else if ('])'.includes(c)) d--; if (!d && (c === ';' || c === ',')) { p.push(son.trim()); son = ''; } else son += c; }
  p.push(son.trim()); return x.slice(0, i + 2) + p.sort().join('; ');
}
function birimler(satirlar) {
  const gorulen = {}; let bolum = '', sirali = false;
  return satirlar.map(x => {
    if (x.kapanis) return { k: `kapanış¦${x.yazi}`, yazi: x.yazi, yer: false, bolum: 'kapanış', tur: x.tur };
    if (x.tur === 'baslik') { gorulen[x.yazi] = (gorulen[x.yazi] ?? 0) + 1; bolum = `${x.yazi} ${gorulen[x.yazi]}`; sirali = SIRALI.test(x.yazi); }
    // Kodun ve SIRALI bölümün satırı yalnız yerinde eşleşir
    const yer = sirali || x.tur === 'kod' || (x.tur === 'madde' && /^\d+[.)] /.test(x.yazi));
    return { k: `${bolum}¦${x.tur === 'tablo' ? x.hucre.map(adListesi).join(' | ') : kaynakSirasi(x.yazi)}`, yazi: x.yazi, yer, bolum, tur: x.tur, hucre: x.hucre };
  });
}
/** Kısaltılmış ("…") metin, kesildiği yer değişse de aynı başlıyorsa aynıdır. */
export function ayni(a, b) {
  if (a === b) return true; if (typeof a !== 'string' || typeof b !== 'string' || !(a.includes('…') || b.includes('…'))) return false;
  const p = [a, b].map(x => x.split('…')[0]).sort((x, y) => x.length - y.length); return p[0].length > 20 && p[1].startsWith(p[0]);
}
/** Yerinde duran birimler çıkarılır (en uzun ortak sıra). capa: sıralı bölümde, önünde yerinde duran kaç birim olduğu; kalan birim onları aşamaz. */
function ortakSira(a, b) {
  let i = 0; while (i < a.length && i < b.length && ayni(a[i].k, b[i].k)) i++;
  let j = 0; while (j < a.length - i && j < b.length - i && ayni(a[a.length - 1 - j].k, b[b.length - 1 - j].k)) j++;
  const A = a.slice(i, a.length - j), B = b.slice(i, b.length - j); if (!A.length || !B.length || A.length * B.length > 3e6) return [A, B];
  const w = B.length + 1, T = new Uint16Array((A.length + 1) * w);
  for (let x = A.length - 1; x >= 0; x--) for (let y = B.length - 1; y >= 0; y--) T[x * w + y] = A[x].k === B[y].k ? T[(x + 1) * w + y + 1] + 1 : Math.max(T[(x + 1) * w + y], T[x * w + y + 1]);
  const e = [], f = [], c = z => ({ ...z, capa }); let x = 0, y = 0, capa = 0; while (x < A.length && y < B.length) { if (A[x].k === B[y].k) { capa += A[x].yer; x++; y++; } else if (T[(x + 1) * w + y] >= T[x * w + y + 1]) e.push(c(A[x++])); else f.push(c(B[y++])); }
  return [[...e, ...A.slice(x).map(c)], [...f, ...B.slice(y).map(c)]];
}
/** Bölüm içinde yer değiştiren birimler eşlenir. son: aynı birim birden çoksa sondan başla. */
function yerDegisen(a, b, son) {
  const B = [...b], e = [], A = son ? [...a].reverse() : a;
  for (const x of A) { let i = -1; if (!x.yer) { const uy = y => !y.yer && ayni(x.k, y.k); i = son ? B.findLastIndex(uy) : B.findIndex(uy); } if (i < 0) e.push(x); else B.splice(i, 1); }
  return [son ? e.reverse() : e, B];
}
const dizi = l => l.map(x => x.yazi).join(' ').replace(/\s+/g, ' ');
/** Kalanların sözcükleri bölüm bölüm aynı sırada mı. */
const kalanAyni = (a, b) => { const g = l => { const o = {}; for (const x of l) (o[`${x.bolum}#${x.yer ? x.capa ?? '' : ''}`] ??= []).push(x); return Object.entries(o).map(([k, y]) => `${k} ${dizi(y)}`).sort().join('\n'); }; return g(a) === g(b); };
/** İlk ayrılan sözcüğün çevresi: örnek okunabilsin. */
function cevre(a, b) {
  const p = a.split(' '), q = b.split(' '); let i = 0; while (i < p.length && i < q.length && p[i] === q[i]) i++;
  const kes = l => (i > 4 ? '… ' : '') + l.slice(Math.max(0, i - 4)).join(' '); return [kes(p), kes(q)];
}
/** Metnin sonunda duran başlıksız cümleler ("kapanış"). Son bölüm boş olsa da, birden çok cümle olsa da hepsi. */
const kapanisSayisi = l => { let n = 0; while (n < l.length) { const x = l[l.length - 1 - n]; if (x.tur !== 'yazi' || !x.bosluk || x.ic) break; n++; } return n; };
/** İki metnin ortak kapanış cümleleri ayrılır: { …, kapanis: true }. Ortak olmayan cümle son bölümde kalır; boş bölümün "yok" yazısı kapanışla karışmaz. */
function kapanisAyir([a, b]) {
  const en = Math.min(kapanisSayisi(a), kapanisSayisi(b)); let n = 0; while (n < en && ayni(a[a.length - 1 - n].yazi, b[b.length - 1 - n].yazi)) n++;
  return [a, b].map(l => l.map((x, i) => (i >= l.length - n ? { ...x, kapanis: true } : x)));
}
const DUZEY = /^\[?(yüksek|orta|bilgi|high|medium|mid|info|note)\]?(?=\s|$)/i, PUANLI = /en düşük|lowest/i, SIK = /en sık|most frequent/i;
/** Sırası bir değere göre olan listeler: bölüm → değerler (önem düzeyi, puan, sayı). Eşit değerlilerin kendi arasındaki sırası anlamlı değildir. */
function siraDegerleri(l) {
  const o = {}, ek = (k, v) => { if (v !== undefined) (o[k] ??= []).push(v); };
  for (const x of l) {
    if (x.tur === 'madde') ek(`${x.bolum} önem`, DUZEY.exec(x.yazi)?.[1].toLowerCase());
    if (PUANLI.test(x.bolum)) ek(`${x.bolum} puan`, x.tur === 'tablo' ? x.hucre[1] : x.tur === 'madde' ? /: (\d+)(?= \(|$)/.exec(x.yazi)?.[1] : undefined);
    if (SIK.test(x.bolum) && x.tur === 'madde') ek(`${x.bolum} sayı`, /: (\d+)$/.exec(x.yazi)?.[1]);
  }
  return o;
}
/** İki metin aynı şeyi söylüyorsa null; değilse { eski, yeni }: farkın çevresi, tam: farkın tamamı. */
export function metinFarki(eski, yeni) {
  if (eski === yeni) return null;
  const [p, q] = [eski, yeni].map(satirlaraAyir), butun = [p, q].map(x => kodEkle(birlestir(x)));
  // Metnin sonundaki başlıksız cümleler son bölüme de metnin bütününe de ait olabilir: iki okuma da denenir
  const s = [[p, q], butun, kapanisAyir(butun)].map(([x, y]) => karsilastir(birimler(x), birimler(y)));
  if (s.includes(null)) {
    const [a, b] = butun.map(x => siraDegerleri(birimler(x))), k = Object.keys(a).find(k => b[k] && a[k].join() !== b[k].join() && [...a[k]].sort().join() === [...b[k]].sort().join());
    return k ? { eski: `sıra: ${a[k].join(', ')}`, yeni: `sıra: ${b[k].join(', ')}`, tam: [k, a[k], b[k]] } : null;
  }
  const [e, y] = s[0], [k, l] = cevre(e, y); return { eski: k || 'yok', yeni: l || 'yok', tam: [e, y] };
}
function karsilastir(A, B) {
  if (dizi(A) === dizi(B)) return null;
  // Yer değiştirme ve satır bölme birlikte olabilir. Aşağıdaki eşlemelerin hangisi tutarsa tutsun sonuç doğrudur: çıkarılanlar iki yanda aynı, kalanların sözcükleri aynı sırada
  const [a, b] = ortakSira(A, B), dene = [[a, b], yerDegisen(a, b), yerDegisen(a, b, true), ...(A.length * B.length < 1e6 ? [yerDegisen(A, B), yerDegisen(A, B, true)] : [])];
  if (dene.some(([e, y]) => kalanAyni(e, y))) return null;
  return dene[1].map(dizi);
}

// ---------------------------------------------------------------- sonuç nesnesi
/** Kullanıcının hiçbir ekranda, raporda ya da araç yanıtında görmediği alanlar. Buraya yazılmayan her alan karşılaştırılır; görünen bir alan eklenmez. */
export const GORUNMEZ = {
  ms: 'süre, her koşuda değişir', analyzeMs: 'süre', date: 'koşu zamanı',
  s: 'metindeki başlangıç konumu; satır numarası ayrı alanda karşılaştırılır', end: 'metindeki bitiş konumu', at: 'metindeki konum', src: 'metindeki konum', i: 'dizideki sıra',
  id: 'iç kimlik (f0)', node: 'iç kimlik (s0:table:2)', nodes: 'iç kimlik listesi',
  res: 'çözümleme ağacı; insanca karşılığı ayrıca karşılaştırılır', old: 'sürüm farkında eski sorgunun çözümleme ağacı; insanca karşılığı ayrıca karşılaştırılır', new: 'yeni sorgunun çözümleme ağacı; insanca karşılığı ayrıca karşılaştırılır'
};
/** Anahtarı veri olan nesneler (kural adı, tablo adı …): yeni anahtar yeni alan değil, değişen sonuçtur. Map her zaman böyledir. */
export const SOZLUK = new Set(['ruleCounts', 'colReads', 'descriptions', 'cols']);

/** Nesne → "yol=değer" satırları; dizi sırası ve alan sırası önemsiz. alan(yol): false dönerse o alan atlanır. */
export function temizle(p, alan = () => true, on = '', tip = '', yol = [], sozluk = false) {
  if (p === null || typeof p !== 'object') return typeof p === 'function' || p === undefined ? [] : [`${on}=${typeof p === 'string' ? p.normalize('NFC') : p}`];
  if (yol.includes(p) || yol.length > 9) return [`${on}=…`];
  const y2 = [...yol, p], harita = p instanceof Map; if (harita) p = Object.fromEntries(p); else if (p instanceof Set) p = [...p];
  if (Array.isArray(p)) return p.map(y => `${on}[${temizle(y, alan, '', tip + '[]', y2).sort().join('&')}]`);
  return Object.entries(p).filter(([k, y]) => y !== undefined && typeof y !== 'function' && (harita || sozluk || (!(k in GORUNMEZ) && alan(`${tip}.${k}`)))).flatMap(([k, y]) => temizle(y, alan, on ? `${on}.${k}` : k, harita || sozluk ? `${tip}.*` : `${tip}.${k}`, y2, SOZLUK.has(k)));
}
/** Nesnede geçen alan yolları (adlar; veri olan anahtarlar "*"). */
export function alanlar(p, var_ = new Set()) { temizle(p, y => { var_.add(y); return true; }); return var_; }
