// Sorgu Haritası: bağımlılıksız .xlsx yazıcı (tarayıcı, Worker ve Node'da çalışır).
// Excel dosyası bir ZIP içindeki XML dosyalarıdır; burada sıkıştırmasız (store) ZIP yazılır: daha büyük ama
// kütüphane gerektirmez ve her Excel/LibreOffice/Google E-Tablolar sürümü açar.
// Hücre metni XML kaçışlıdır; "=" ile başlayan metin formül olarak yorumlanmasın diye satır içi metin (inlineStr) yazılır.

import { checkSql } from './i18n.js';
const enc = new TextEncoder();
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

export function zipStore(files) { // files: [{ name, data: Uint8Array }]
  const parts = [], central = []; let offset = 0;
  const u16 = n => [n & 0xFF, (n >>> 8) & 0xFF], u32 = n => [n & 0xFF, (n >>> 8) & 0xFF, (n >>> 16) & 0xFF, (n >>> 24) & 0xFF];
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
    const local = new Uint8Array([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(size), ...u32(size), ...u16(name.length), ...u16(0)]);
    parts.push(local, name, f.data);
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(size), ...u32(size), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset)]), name);
    offset += local.length + name.length + size;
  }
  const cdSize = central.reduce((a, b) => a + b.length, 0);
  const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(offset), ...u16(0)]);
  const all = [...parts, ...central, end]; const total = all.reduce((a, b) => a + b.length, 0);
  const out = new Uint8Array(total); let p = 0; for (const a of all) { out.set(a, p); p += a.length; }
  return out;
}

const xml = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const colName = i => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
const sheetName = s => String(s).replace(/[\[\]:*?/\\]/g, ' ').slice(0, 31);

// Excel hücresi en çok 32.767 karakter alır. Kesilen metnin sonuna … konur; dosya listesi adın ortasından değil ada göre kesilir ve kaç dosyanın dışarıda kaldığı yazar.
const HUCRE = 32000;
const hucreMetni = v => { const s = String(v); return s.length > HUCRE ? s.slice(0, HUCRE) + ' …' : s; };
function dosyaListesi(adlar, tr) {
  const tam = adlar.join(', '); if (tam.length <= HUCRE) return tam;
  let n = 0, uz = 0; while (n < adlar.length && uz + adlar[n].length + 2 <= HUCRE - 60) uz += adlar[n++].length + 2;
  return adlar.slice(0, n).join(', ') + (tr ? ` … ve ${adlar.length - n} dosya daha` : ` … and ${adlar.length - n} more files`);
}

// sheets: [{ name, rows: [[...]], widths?: [n...] }] — ilk satır başlıktır (kalın, dondurulmuş, süzgeçli)
export function xlsx(sheets) {
  const files = [];
  const add = (name, s) => files.push({ name, data: enc.encode(s) });
  add('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
  add('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  add('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xml(sheetName(s.name))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`);
  add('xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  add('xl/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE3F1F3"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`);
  sheets.forEach((s, i) => {
    const rows = s.rows || []; const nCols = Math.max(1, ...rows.map(r => r.length));
    const widths = s.widths || Array.from({ length: nCols }, (_, c) => Math.min(60, Math.max(8, ...rows.slice(0, 300).map(r => String(r[c] ?? '').length + 2))));
    const body = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
      const ref = colName(ci) + (ri + 1), st = ri === 0 ? ' s="1"' : (String(v ?? '').length > 60 ? ' s="2"' : '');
      if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${st}><v>${v}</v></c>`;
      if (v == null || v === '') return '';
      return `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${xml(hucreMetni(v))}</t></is></c>`;
    }).join('')}</row>`).join('');
    add(`xl/worksheets/sheet${i + 1}.xml`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0">${rows.length > 1 ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : ''}</sheetView></sheetViews><cols>${widths.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${body}</sheetData>${rows.length > 1 ? `<autoFilter ref="A1:${colName(nCols - 1)}${rows.length}"/>` : ''}</worksheet>`);
  });
  return zipStore(files);
}

// Proje taraması → Excel: Özet, Dosyalar, Bulgular, Tablolar, Metrikler, Besleme (+ açıklama varsa Sözlük)
export function projectXlsx(proj, lang = 'tr', ruleLabel = r => r, findingTitle = f => f.rule) {
  const tr = lang === 'tr'; const T = proj.totals; const F = proj.files;
  const ozet = [[tr ? 'Gösterge' : 'Measure', tr ? 'Değer' : 'Value'],
    [tr ? 'Dosya' : 'Files', T.files], [tr ? 'Yüksek riskli dosya' : 'Files with high risk', T.filesHigh], [tr ? 'Orta riskli dosya' : 'Files with medium risk', T.filesMid], [tr ? 'Temiz dosya' : 'Clean files', T.filesClean], [tr ? 'Sorgusu olmayan dosya' : 'Files without a query', T.filesEmpty || 0],
    [tr ? 'Bulgu: yüksek' : 'Findings: high', T.high], [tr ? 'Bulgu: orta' : 'Findings: medium', T.mid], [tr ? 'Bulgu: bilgi' : 'Findings: info', T.info],
    [tr ? 'Farklı formüllü metrik' : 'Metrics with differing formulas', T.metricsInconsistent || 0], [tr ? 'Okunamayan parça' : 'Unreadable parts', T.issues], [tr ? 'İfade' : 'Statements', T.statements], [tr ? 'Kalıcı tablo' : 'Persistent tables', T.tables], [tr ? 'Ortalama dosya puanı' : 'Average file score', proj.score ?? ''], [tr ? 'Diyalekt' : 'Dialect', proj.dialect]];
  for (const g of proj.powerbi || []) if ((g.unreadParts || []).length) ozet.push([tr ? `Power BI, okunamayan parça (${g.name})` : `Power BI, unreadable part (${g.name})`, g.unreadParts.join(', ')]);
  const dosyalar = [[tr ? 'Dosya' : 'File', tr ? 'Puan' : 'Score', tr ? 'Yüksek' : 'High', tr ? 'Orta' : 'Medium', tr ? 'Bilgi' : 'Info', tr ? 'Okunamayan' : 'Unreadable', tr ? 'İfade' : 'Statements', tr ? 'Satır' : 'Lines', tr ? 'Yazdığı tablolar' : 'Writes', tr ? 'Okuduğu tablolar' : 'Reads']];
  for (const f of [...F].sort((a, b) => (a.score ?? 101) - (b.score ?? 101))) dosyalar.push([f.name, f.score ?? (f.error ? (tr ? 'okunamadı' : 'not read') : ''), f.high || 0, f.mid || 0, f.info || 0, f.issues || 0, f.statements || 0, f.lines || 0, (f.writes || []).map(w => w.name).join(', '), (f.reads || []).map(w => w.name).join(', ')]);
  const sevTr = { high: tr ? 'yüksek' : 'high', mid: tr ? 'orta' : 'medium', info: tr ? 'bilgi' : 'info' };
  const bulgular = [[tr ? 'Dosya' : 'File', tr ? 'Satır' : 'Line', tr ? 'Önem' : 'Severity', tr ? 'Kural' : 'Rule', tr ? 'Başlık' : 'Title', tr ? 'Önerilen yazım' : 'Suggested rewrite', tr ? 'Kontrol sorgusu' : 'Check query']];
  F.forEach(f => (f.findings || []).forEach(x => bulgular.push([f.name, x.line, sevTr[x.sev], ruleLabel(x.rule), findingTitle(x), x.params && x.params.fix ? x.params.fix.to : '', x.params && x.params.check ? checkSql(x.params.check, lang) : ''])));
  const tablolar = [[tr ? 'Tablo' : 'Table', tr ? 'Yazan dosya sayısı' : 'Writer files', tr ? 'Okuyan dosya sayısı' : 'Reader files', tr ? 'Yazan dosyalar' : 'Written by', tr ? 'Okuyan dosyalar' : 'Read by']];
  const fl = list => [...new Set(list.map(x => x.file))];
  for (const t of proj.tables) tablolar.push([t.name, fl(t.writers).length, fl(t.readers).length, dosyaListesi(fl(t.writers).map(i => F[i].name), tr), dosyaListesi(fl(t.readers).map(i => F[i].name), tr)]);
  const metrikler = [[tr ? 'Metrik' : 'Metric', tr ? 'Tür' : 'Type', tr ? 'Formül' : 'Formula', tr ? 'Kullanıldığı yerler' : 'Used in']];
  for (const m of proj.metrics || []) for (const v of m.variants) metrikler.push([m.name, m.type === 'formula' ? (tr ? 'formül farkı' : 'formula difference') : (tr ? 'kaynak farkı' : 'source difference'), v.expr, v.uses.map(u => `${F[u.file].name}:${u.line}`).join(', ')]);
  const besleme = [[tr ? 'Kaynak dosya' : 'From file', tr ? 'Hedef dosya' : 'To file', tr ? 'Bağ' : 'Link', tr ? 'Üzerinden' : 'Via']];
  for (const x of proj.feeds) besleme.push([F[x.from].name, F[x.to].name, x.kind === 'call' ? (tr ? 'yordam çağrısı' : 'procedure call') : (tr ? 'tablo' : 'table'), x.via]);
  const sheets = [{ name: tr ? 'Özet' : 'Summary', rows: ozet }, { name: tr ? 'Dosyalar' : 'Files', rows: dosyalar }, { name: tr ? 'Bulgular' : 'Findings', rows: bulgular }, { name: tr ? 'Tablolar' : 'Tables', rows: tablolar }, { name: tr ? 'Metrikler' : 'Metrics', rows: metrikler }, { name: tr ? 'Besleme' : 'Feeds', rows: besleme }];
  for (const g of proj.powerbi || []) for (const x of g.findings) bulgular.push([(x.where.file || g.name).replace(/ › .*$/, ''), x.where.line || '', sevTr[x.sev], ruleLabel(x.rule), findingTitle(x), '', '']);
  if ((proj.powerbi || []).length) {
    const pbi = [[tr ? 'Model' : 'Model', tr ? 'Tür' : 'Type', tr ? 'Tablo' : 'Table', tr ? 'Ad' : 'Name', tr ? 'DAX / kaynak' : 'DAX / source', tr ? 'Kullandığı alanlar' : 'Uses', tr ? 'Görsel sayısı' : 'Visuals', tr ? 'Kullanılıyor mu' : 'Used']];
    for (const g of proj.powerbi) {
      const vis = (t, n, k) => g.visuals.filter(v => v.fields.some(f => f.kind === k && f.table.toLowerCase() === t.toLowerCase() && f.name.toLowerCase() === n.toLowerCase())).length;
      for (const m of g.measures) pbi.push([g.name, tr ? 'ölçü' : 'measure', m.table, m.name, m.expr, m.refs.map(r => `${r.table}[${r.name}]`).join(', '), vis(m.table, m.name, 'measure'), g.noUsage ? (tr ? 'hesaplanamadı' : 'could not be computed') : g.hasReport ? (g.unusedMeasures.some(u => u.table === m.table && u.name === m.name) ? (tr ? 'hayır' : 'no') : (tr ? 'evet' : 'yes')) : '']);
      for (const c of g.columns) pbi.push([g.name, c.calculated ? (tr ? 'hesaplanmış sütun' : 'calculated column') : (tr ? 'sütun' : 'column'), c.table, c.name, c.sql.join(', '), c.refs.map(r => `${r.table}[${r.name}]`).join(', '), vis(c.table, c.name, 'column'), g.noUsage ? (tr ? 'hesaplanamadı' : 'could not be computed') : g.hasReport ? (g.unusedColumns.some(u => u.table === c.table && u.name === c.name) ? (tr ? 'hayır' : 'no') : (tr ? 'evet' : 'yes')) : '']);
    }
    sheets.push({ name: 'Power BI', rows: pbi });
  }
  if ((proj.glossary || []).length) {
    const sozluk = [[tr ? 'Tablo' : 'Table', tr ? 'Sütun' : 'Column', tr ? 'Açıklama' : 'Description', tr ? 'Okuyan dosya' : 'Files reading', tr ? 'Kaynak' : 'Source']];
    for (const g of proj.glossary) sozluk.push([g.table, g.column || '', g.text, g.used, g.how]);
    sheets.push({ name: tr ? 'Sözlük' : 'Glossary', rows: sozluk });
  }
  return xlsx(sheets);
}
