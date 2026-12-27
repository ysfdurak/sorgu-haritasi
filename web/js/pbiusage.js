// Power BI "kullanılıyor mu?" kararı Measure Sieve'in motorundan (web/js/ortak/core.js, elle değiştirilmez).
// Ortak modül ~390 KB olduğu için tarayıcıda yalnız Power BI dosyası varsa yüklenir (job.js); Node'da (MCP, CLI, test) baştan yüklenir.
// Yüklenmemişse Sorgu Haritası kendi basit hesabını kullanır (powerbi.js analyzeGroup) ve sonuçta usageEngine boş kalır.
let ortak = null;
export const PBI_FILE = /\.(tmdl|bim|pbit|pbix)$|(^|[\\/])(report|page|visual)\.json$/i;
export async function ortakYukle() { if (!ortak) ortak = await import('./ortak/core.js'); return ortak; }
export const ortakHazir = () => !!ortak;

// raw: { ms: [model], bim: [metin], tmdl: [{path,text}], layouts: [metin], pbir: [{path,text}], partial }
export function msUsage(raw, name) {
  if (!ortak || !raw || raw.partial) return null;
  const { modelFromBim, modelFromTmdl, readLegacyReport, readPbirTexts, analyze, parseJson, CANDIDATE } = ortak;
  let model = null;
  if (raw.ms.length) model = raw.ms[0];
  else if (raw.bim.length) model = modelFromBim(parseJson(raw.bim[0]));
  else if (raw.tmdl.length) model = modelFromTmdl(raw.tmdl);
  if (!model || !model.tables || !model.tables.length) return null;
  const reports = [];
  // Okunamayan düzen atlanmaz: içinde kullanılan öğe bilinmediği için analiz hiçbir şeyi aday yapmaz (ortak motor `unread`)
  raw.layouts.forEach((t, i) => { let j = null; try { j = parseJson(t); } catch { j = null; } if (j && j.sections) reports.push(readLegacyReport(j, name)); else reports.push({ name, refs: [], ext: [], pages: 0, visuals: 0, modelRef: null, pageOrder: [], unread: [raw.layouts.length > 1 ? `Report/Layout #${i + 1}` : 'Report/Layout'] }); });
  if (raw.pbir.length) reports.push(readPbirTexts(raw.pbir, name));
  if (!reports.length) return null;
  const res = analyze({ label: name, model, reports });
  const pick = kind => res.items.filter(n => n.kind === kind && CANDIDATE(n.status)).map(n => ({ table: n.table, name: n.name, status: n.status, reason: n.reason, hidden: !!n.hidden, calculated: !!n.calculated }));
  return { measures: pick('measure'), columns: pick('column'), unread: [...new Set([...(res.modelUnread || []), ...reports.flatMap(r => r.unread || [])])] };
}
