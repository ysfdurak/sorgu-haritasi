// SSMS "External Tools" menüsünden çalışır: açık .sql dosyasını okur, bulguları SSMS'in Output penceresine yazar,
// --harita evet verilirse haritayı tarayıcıda açar. Çekirdek web ile aynıdır; veritabanına bağlanmaz, ağa çıkmaz.
//   node.exe ssms.cjs <dosya.sql> [--dil tr|en] [--harita evet|hayir] [--diyalekt tsql] [--sema dosya] [--kod sayfası]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { run } from '../../web/js/core.js';
import { findingText, ruleLabel, t } from '../../web/js/i18n.js';
import { cozMetin } from '../../web/js/readers.js';
import { CONFIG_NAME } from '../../web/js/config.js';

const EN_COK = 60, EN_BUYUK = 10_000_000;
const SIRA = { high: 0, mid: 1, info: 2 };

// SSMS 18'de denendi (30 Aralık 2026): Output penceresi çıktıyı konsolun (857) değil Windows'un ANSI kod sayfasıyla (1254) okur.
// Harf o sayfada yoksa sade harfe çevrilir. "Treat output as Unicode" işaretliyse --kod unicode verilir (UTF-16)
const TEK = { 857: 'ÇüéâäàåçêëèïîıÄÅÉæÆôöòûùİÖÜø£ØŞşáíóúñÑĞğ¿®¬½¼¡«»' };
const SADE = { 'ı': 'i', 'İ': 'I', 'ş': 's', 'Ş': 'S', 'ğ': 'g', 'Ğ': 'G', '→': '->', '·': '-', '…': '...', '—': '-', '–': '-', '≠': '<>', '≥': '>=', '≤': '<=', '×': 'x', '“': '"', '”': '"', '’': "'", '‘': "'" };
export function kodla(metin, sayfa) {
  if (sayfa === 65001) return Buffer.from(metin, 'utf8');
  if (sayfa === 1200) return Buffer.from(metin, 'utf16le');
  const tablo = new Map();
  if (sayfa === 857) [...TEK[857]].forEach((h, i) => tablo.set(h, 0x80 + i));
  else if (sayfa >= 1250 && sayfa <= 1258) { const cz = new TextDecoder('windows-' + sayfa); for (let b = 0x80; b < 256; b++) tablo.set(cz.decode(Uint8Array.of(b)), b); }
  const cikti = [];
  const koy = h => {
    const k = h.codePointAt(0);
    if (k < 128) { cikti.push(k); return; }
    if (tablo.has(h)) { cikti.push(tablo.get(h)); return; }
    const s = SADE[h] || h.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (s !== h) { for (const x of s) koy(x); } else cikti.push(63);
  };
  for (const h of metin) koy(h);
  return Buffer.from(cikti);
}
function ansiSayfasi() {
  if (process.platform !== 'win32') return 65001;
  try { const m = /\bACP\s+REG_SZ\s+(\d+)/.exec(execFileSync('reg.exe', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage', '/v', 'ACP'], { encoding: 'latin1', windowsHide: true, timeout: 3000 })); return m ? +m[1] : 1252; } catch { return 1252; }
}

// Dosyanın bulunduğu klasörden yukarı doğru ilk ekip ayarı
export function ayarBul(dosya) {
  let k = path.dirname(dosya);
  for (let i = 0; i < 8; i++) { const a = path.join(k, CONFIG_NAME); if (fs.existsSync(a)) return a; const ust = path.dirname(k); if (ust === k) break; k = ust; }
  return null;
}
export const veriKlasoru = () => path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'QueryMap');
const SEMA_ADLARI = ['sema.csv', 'sema.txt', 'schema.csv', 'schema.txt'];
export function semaBul(klasorler) { for (const k of klasorler) for (const a of SEMA_ADLARI) { const y = path.join(k, a); if (fs.existsSync(y)) return y; } return null; }

// Output penceresi uzun satırı bölmez; açıklamalar 140 karakterde bölünür
const bol = (m, bas) => { const S = []; let c = bas; for (const k of String(m).split(/\s+/)) { if (c.length + k.length > 140 && c.trim()) { S.push(c.trimEnd()); c = bas; } c += k + ' '; } S.push(c.trimEnd()); return S; };

// Visual Studio'nun tanıdığı biçim: dosya(satır,sütun): warning kural: metin → Output penceresinde çift tıklayınca o satıra gider
export function rapor(dosya, sql, res, lang) {
  const tr = lang === 'tr', satirlar = sql.split('\n'), S = [];
  const say = { high: 0, mid: 0, info: 0 }; for (const f of res.findings) say[f.sev]++;
  const okunmayan = (res.issues || []).filter(i => ['expected', 'unexpected', 'unsupported', 'tooDeep'].includes(i.code));
  const bul = [...res.findings].sort((a, b) => SIRA[a.sev] - SIRA[b.sev] || a.line - b.line);
  // Pencere çıktının sonuna kayar: en önemli bulgu ve özet sonda durur ki ilk görülen o olsun
  if (okunmayan.length) {
    S.push(tr ? `${okunmayan.length} parça okunamadı; o parçalar denetlenmedi:` : `${okunmayan.length} parts could not be read and were not checked:`);
    for (const i of okunmayan.slice(0, 10)) S.push(`${dosya}(${i.line || 1},1): message ${tr ? 'okunamadı' : 'unread'}: ${(satirlar[(i.line || 1) - 1] || '').trim().slice(0, 120)}`);
    S.push('');
  }
  if (bul.length > EN_COK) S.push(tr ? `Önemi daha düşük ${bul.length - EN_COK} bulgu daha var.` : `${bul.length - EN_COK} more findings of lower severity.`, '');
  for (const f of bul.slice(0, EN_COK).reverse()) {
    const ft = findingText(f, lang), ham = satirlar[(f.line || 1) - 1] || '', sut = ham.length - ham.trimStart().length + 1;
    S.push(`${dosya}(${f.line || 1},${sut}): ${f.sev === 'info' ? 'message' : 'warning'} ${f.rule}: [${t(lang, 'sev.' + f.sev)}] ${String(ft.title).replace(/\s*[\r\n]+\s*/g, ' ')}`);
    if (f.sev !== 'info') S.push(...bol(ft.why, '    '), ...bol(`${tr ? 'Öneri' : 'Suggestion'}: ${ft.fix}`, '    '));
    S.push('');
  }
  if (!bul.length && !okunmayan.length) S.push(tr ? 'Bilinen bir risk kalıbı bulunmadı.' : 'No known risk pattern was found.');
  S.push(tr ? `Özet: ${say.high} yüksek, ${say.mid} orta, ${say.info} bilgi (${res.statements.length} ifade)${okunmayan.length ? `, ${okunmayan.length} parça okunamadı` : ''}. Satıra gitmek için bulguya çift tıklayın.` : `Summary: ${say.high} high, ${say.mid} medium, ${say.info} notes (${res.statements.length} statements)${okunmayan.length ? `, ${okunmayan.length} parts unread` : ''}. Double-click a finding to go to its line.`);
  return S;
}

// Haritalı sayfa: web uygulamasının tek dosyalık hâline sorgu gömülür. "<" kaçışlanır ki sorgudaki </script> sayfayı bölmesin
export const sayfaYaz = (kalip, veri) => kalip.replace('/*ILK_SORGU*/', () => JSON.stringify(veri).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029'));

export function argOku(argv) {
  const o = {}, g = [];
  for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (/^--[a-z]/.test(a)) o[a.slice(2)] = argv[i + 1] !== undefined && !/^--[a-z]/.test(argv[i + 1]) ? argv[++i] : 'evet'; else if (a) g.push(a); }
  if (o.lang) o.dil = o.lang; if (o.map) o.harita = o.map; if (o.schema) o.sema = o.schema; // İngilizce adlar da geçer
  return { o, dosya: g.join(' ').replace(/^"|"$/g, '').trim() }; // tırnaksız $(ItemPath): boşluklu yol parçalanır, geri birleşir
}

export function calistir(argv, { kok = __dirname, yaz, ac, simdi = Date.now() } = {}) {
  const { o, dosya } = argOku(argv);
  const lang = /^(tr|en)$/.test(o.dil || '') ? o.dil : (Intl.DateTimeFormat().resolvedOptions().locale.startsWith('tr') ? 'tr' : 'en'), tr = lang === 'tr';
  const kaydet = tr ? 'Sorguyu önce dosyaya kaydedin (Ctrl+S), sonra menüden yeniden çalıştırın.' : 'Save the query to a file first (Ctrl+S), then run the menu command again.';
  if (!dosya) { yaz([tr ? 'Açık bir sorgu dosyası yok.' : 'No query file is open.', kaydet]); return 2; }
  let buf, st; try { st = fs.statSync(dosya); buf = fs.readFileSync(dosya); } catch { yaz([(tr ? 'Dosya okunamadı: ' : 'File could not be read: ') + dosya, kaydet]); return 2; }
  const sql = cozMetin(buf);
  if (!sql.trim()) { yaz([(tr ? 'Dosya boş: ' : 'File is empty: ') + dosya, kaydet]); return 2; }
  if (sql.length > EN_BUYUK) { yaz([tr ? 'Dosya çok büyük (en çok 10 milyon karakter).' : 'File is too large (10 million characters at most).']); return 2; }
  const saat = new Date(st.mtimeMs).toLocaleTimeString(tr ? 'tr-TR' : 'en-GB');
  const bas = [`${tr ? 'Sorgu Haritası' : 'Query Map'} · ${path.basename(dosya)}`];
  // Pencerede sona yakın durur: SSMS dosyayı kendisi kaydetmiyor, eski hâlin okunduğu gözden kaçmasın (SSMS 18'de görüldü)
  const kayit = tr ? `Dosyanın ${saat} kaydı okundu; kaydetmediğiniz değişiklikler bu sonuçta yok.` : `Read the version saved at ${saat}; unsaved changes are not included.`;
  const semaYolu = o.sema || semaBul([veriKlasoru(), kok]); let sema = '';
  if (semaYolu) try { sema = cozMetin(fs.readFileSync(semaYolu)); } catch { bas.push((tr ? 'Şema dosyası okunamadı: ' : 'Schema file could not be read: ') + semaYolu); }
  let config = null; const ayar = ayarBul(dosya); if (ayar) { try { config = fs.readFileSync(ayar, 'utf8'); } catch { /* yok say */ } }
  let res; try { res = run(sql, { dialect: o.diyalekt || 'tsql', schema: sema, config }); } catch (e) { yaz([...bas, (tr ? 'Çözümlenemedi: ' : 'Could not be analyzed: ') + (e.code || e.message)]); return 2; }
  if (sema) bas.push(tr ? `Şema: ${res.schema ? res.schema.tables : 0} tablo (${path.basename(semaYolu)})` : `Schema: ${res.schema ? res.schema.tables : 0} tables (${path.basename(semaYolu)})`);
  const son = [];
  // Tarayıcı yalnız istenince açılır: her çalıştırmada yeni sekme açılması işi bölüyordu (kullanıcı, 30 Aralık 2026)
  if (/^(evet|yes|1)$/i.test(o.harita || 'hayir')) {
    try {
      const k = path.join(veriKlasoru(), 'harita'); fs.mkdirSync(k, { recursive: true });
      const h = path.join(k, 'harita.html'); // hep aynı dosyanın üstüne yazılır: diskte yalnız son sorgunun kopyası kalır
      fs.writeFileSync(h, sayfaYaz(fs.readFileSync(path.join(kok, 'harita-kalip.html'), 'utf8'), { sql, sema, dil: lang, diyalekt: o.diyalekt || 'tsql', dosya: path.basename(dosya) }));
      ac(h); son.push(tr ? 'Harita tarayıcıda açıldı.' : 'The map opened in your browser.');
    } catch (e) { son.push('', (tr ? 'Harita açılamadı: ' : 'The map could not be opened: ') + e.message); }
  }
  yaz([...bas, '', ...rapor(dosya, sql, res, lang), kayit, ...son]);
  return 0;
}
function tarayicidaAc(h) { const [c, a] = process.platform === 'win32' ? ['explorer.exe', [h]] : ['xdg-open', [h]]; const p = spawn(c, a, { detached: true, stdio: 'ignore' }); p.on('error', () => {}); p.unref(); }

export function ana(argv = process.argv.slice(2)) {
  const { o } = argOku(argv), sayfa = /^unicode$/i.test(o.kod || '') ? 1200 : +o.kod || ansiSayfasi();
  process.exitCode = calistir(argv, { ac: tarayicidaAc, yaz: l => fs.writeSync(1, kodla(l.join('\r\n') + '\r\n', sayfa)) });
}
if (typeof require !== 'undefined' && require.main === module) ana();
