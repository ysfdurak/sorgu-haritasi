// Power BI .pbit / .pbix dosyasından model ve Power Query (M) ifadeleri.
// İkisi de ZIP'tir. Kütüphane kullanılmaz: ZIP dizini elle okunur, sıkıştırılmış parça tarayıcının ve Node'un
// yerleşik DecompressionStream('deflate-raw') akışıyla açılır.
//  - .pbit (şablon): "DataModelSchema" girdisi model.bim ile aynı JSON'dur (UTF-16LE) → doğrudan okunur.
//  - .pbix: model "DataModel" girdisinde Microsoft'un XPress9 sıkıştırmasıyla durur ve açılamaz. Ama çoğu dosyada
//    "DataMashup" girdisinin içinde ikinci bir ZIP vardır; onun "Formulas/Section1.m" dosyası Power Query sorgularıdır.
//    Bulunursa bunlar model.bim biçimine çevrilir. Bulunmazsa { note: 'pbixCompressed' } döner.

const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const u16 = (b, o) => b[o] | (b[o + 1] << 8);

// ZIP merkezi dizininden girdiler: { name, method, csize, size, off }
export function zipEntries(b) {
  let e = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 70000); i--) if (u32(b, i) === 0x06054b50) { e = i; break; }
  if (e < 0) return null;
  const n = u16(b, e + 10); let p = u32(b, e + 16); const out = [];
  for (let k = 0; k < n && p + 46 <= b.length; k++) {
    if (u32(b, p) !== 0x02014b50) break;
    const method = u16(b, p + 10), csize = u32(b, p + 20), size = u32(b, p + 24), nl = u16(b, p + 28), xl = u16(b, p + 30), cl = u16(b, p + 32), off = u32(b, p + 42);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
    out.push({ name, method, csize, size, off });
    p += 46 + nl + xl + cl;
  }
  return out;
}

// Sıkıştırma bombasına karşı: bir girdinin açılmış boyutu en çok 120 MB (gerçek model JSON'ları birkaç MB–onlarca MB).
// Hem ZIP'te bildirilen boyut hem akış sırasında gerçekten açılan bayt sayısı denetlenir (boyutu yalan söyleyen dosya).
export const MAX_ENTRY = 120 * 1024 * 1024;
const tooLarge = () => Object.assign(new Error('tooLarge'), { code: 'tooLarge' });
async function inflateRaw(data, limit = MAX_ENTRY) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts = []; let total = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    total += value.length; if (total > limit) { try { await reader.cancel(); } catch { /* geç */ } throw tooLarge(); }
    parts.push(value);
  }
  const out = new Uint8Array(total); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export async function zipRead(b, entry, limit = MAX_ENTRY) {
  const p = entry.off; if (u32(b, p) !== 0x04034b50) return null;
  const start = p + 30 + u16(b, p + 26) + u16(b, p + 28);
  if (entry.size > limit || entry.csize > limit) throw tooLarge();
  const data = b.subarray(start, start + entry.csize);
  if (entry.method === 0) return data;
  if (entry.method === 8) return inflateRaw(data, limit);
  return null; // XPress9 vb.
}

const decodeText = bytes => {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  // BOM'suz UTF-16LE: ikinci bayt sıfır
  if (bytes.length >= 4 && bytes[1] === 0 && bytes[3] === 0) return new TextDecoder('utf-16le').decode(bytes);
  return new TextDecoder().decode(bytes).replace(/^﻿/, '');
};

// Section1.m → { model: { tables: [ { name, partitions: [ { source: { type: 'm', expression } } ] } ] } }
export function sectionToBim(m) {
  const tables = [];
  const re = /(^|[;\n])\s*shared\s+(#"(?:[^"]|"")*"|[A-Za-z_][\w.]*)\s*=/g;
  const marks = []; let x;
  while ((x = re.exec(m))) marks.push({ name: x[2].replace(/^#"|"$/g, '').replace(/""/g, '"'), start: x.index + x[0].length });
  marks.forEach((k, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].start - 1 : m.length;
    let expr = m.slice(k.start, end); const sh = expr.lastIndexOf('shared'); if (i + 1 < marks.length && sh > 0) expr = expr.slice(0, sh);
    tables.push({ name: k.name, partitions: [{ source: { type: 'm', expression: expr.trim().replace(/;\s*$/, '') } }] });
  });
  return { model: { tables } };
}

// 0.7.0: .pbix'in sıkıştırılmış modeli (DataModel, XPress9) Measure Sieve'in okuyucusuyla okunur (web/js/ortak/, elle değiştirilmez).
// DataModel içinde veri de durduğu için sınırı daha yüksek (Measure Sieve ile aynı, 1 GB); çoğunlukla sıkıştırmasız saklanır.
export const MAX_DATAMODEL = 1024 * 1024 * 1024;
const ortakOkuyucu = async raw => (await import('./ortak/pbix.js')).modelFromPbix(raw);

// Measure Sieve model biçimi → Sorgu Haritası'nın okuduğu model.bim (TMSL) biçimi
export function msModelToBim(m) {
  const tables = (m.tables || []).map(t => {
    const partitions = (t.queries || []).map(q => ({ name: q.name, mode: q.mode, source: { type: 'm', expression: q.expr } }));
    if (t.calculated && t.expr) partitions.push({ name: t.name, source: { type: 'calculated', expression: t.expr.trim() } });
    return {
      name: t.name, isHidden: !!t.hidden, description: t.description || undefined,
      columns: (t.columns || []).map(c => ({ name: c.name, type: c.calculated ? 'calculated' : undefined, expression: c.calculated ? c.expr : undefined, sourceColumn: c.calculated ? undefined : (c.source || c.name), isHidden: !!c.hidden, sortByColumn: c.sortBy || undefined, description: c.description || undefined })),
      // Biçim dizesi, ayrıntı satırları ve KPI ifadeleri de ölçüye başvurabilir: kullanım hesabına katılsın diye ifadeye eklenir
      measures: (t.measures || []).map(x => ({ name: x.name, expression: x.extras ? `${x.expr}\n/* biçim ve KPI ifadeleri */\n${x.extras}` : x.expr, isHidden: !!x.hidden, displayFolder: x.folder || undefined, description: x.description || undefined })),
      partitions
    };
  });
  const relationships = (m.relationships || []).map((r, i) => ({ name: 'r' + (i + 1), fromTable: r.fromTable, fromColumn: r.fromColumn, toTable: r.toTable, toColumn: r.toColumn, crossFilteringBehavior: r.crossFilter === 'both' ? 'bothDirections' : 'oneDirection', fromCardinality: r.fromCard, toCardinality: r.toCard, isActive: r.active !== false }));
  return { model: { tables, relationships, expressions: (m.expressions || []).map(e => ({ name: e.name, kind: 'm', expression: e.expr })) } };
}

// Ana giriş. bytes: Uint8Array. Dönüş: { text } (model.bim JSON metni) ya da { note }
// opts.modelReader: testte XPress9 okuyucusu yerine geçer (gerçek sıkıştırıcı olmadan CI'da sınamak için)
export async function unpackPowerBI(name, bytes, opts = {}) {
  try { return await unpack(name, bytes, opts); } catch (e) { if (e && e.code === 'tooLarge') return { note: 'tooLarge' }; throw e; }
}
// DataMashup: 4 bayt sürüm, 4 bayt paket uzunluğu, ardından iç ZIP; sorgular Formulas/Section1.m dosyasında
async function mashup(b, get) {
  const mash = get('DataMashup'), raw = mash ? await zipRead(b, mash) : null; if (!raw) return null;
  const inner = raw.subarray(8, 8 + u32(raw, 4)), ie = zipEntries(inner), sec = ie && ie.find(e => /Formulas\/Section1\.m$/i.test(e.name));
  const s = sec ? await zipRead(inner, sec) : null; if (!s) return null;
  const bim = sectionToBim(decodeText(s)); return bim.model.tables.length ? bim : null;
}
async function unpack(name, bytes, opts) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const ents = zipEntries(b); if (!ents) return { note: 'notZip' };
  const get = n => ents.find(e => e.name.toLowerCase() === n.toLowerCase());
  // Rapor düzeni (sayfalar, görseller, alanlar): model sıkıştırılmış olsa bile .pbix'te okunabilir
  let layout = null; const lay = get('Report/Layout');
  if (lay) { try { const raw = await zipRead(b, lay); if (raw) layout = decodeText(raw); } catch { layout = null; } }
  // Yeni biçim (PBIR) .pbix içinde: Report/definition/pages/*/page.json ve visuals/*/visual.json
  const pbir = [];
  // Yer imi, telefon düzeni ve rapor düzeyi ölçüler (reportExtensions) de alan kullanır: biri okunmazsa "kullanılmıyor" yanlış olur (2 Ocak 2027)
  for (const e of ents) if (/^Report\/definition\/.*\.json$/i.test(e.name) && pbir.length < 20000) { try { const raw = await zipRead(b, e); if (raw) pbir.push({ name: e.name, sql: decodeText(raw) }); } catch { /* geç */ } }
  if (pbir.length) layout = layout || null;
  const dms = get('DataModelSchema');
  if (dms) { const raw = await zipRead(b, dms); if (raw) return { text: decodeText(raw), layout, pbir }; }
  const dm = get('DataModel');
  if (dm) {
    try {
      const raw = await zipRead(b, dm, MAX_DATAMODEL);
      if (raw && raw.length) { const m = await (opts.modelReader || ortakOkuyucu)(raw); if (m && m.tables && m.tables.length) {
        const bim = msModelToBim(m);
        // Eski .pbix: modelde sorgu yerine yalnız bağlantı kimliği durur, Power Query metni DataMashup'tadır (ada göre eşlenir)
        if (bim.model.tables.some(t => !t.partitions.length)) {
          const sec = await mashup(b, get).catch(() => null), by = new Map(((sec && sec.model.tables) || []).map(t => [t.name, t.partitions]));
          for (const t of bim.model.tables) if (!t.partitions.length && by.has(t.name)) { t.partitions = by.get(t.name); by.delete(t.name); }
          const has = new Set(bim.model.expressions.map(x => x.name)); for (const [name, p] of by) if (!has.has(name)) bim.model.expressions.push({ name, kind: 'm', expression: p[0].source.expression });
        }
        return { text: JSON.stringify(bim), layout, pbir, full: true, msModel: m }; } }
    } catch (e) { if (e && e.code === 'tooLarge') throw e; /* korumalı/bozuk: Power Query parçasına düş */ }
  }
  const bim = await mashup(b, get);
  if (bim) return { text: JSON.stringify(bim), layout, pbir, partial: true };
  return { note: 'pbixCompressed', layout, pbir };
}
