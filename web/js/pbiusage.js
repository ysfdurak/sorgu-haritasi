// Power BI "kullanılıyor mu?" kararı Measure Sieve'in motorundan (web/js/ortak/core.js, elle değiştirilmez).
// Ortak modül ~390 KB olduğu için tarayıcıda yalnız Power BI dosyası varsa yüklenir (job.js); Node'da (MCP, CLI, test) baştan yüklenir.
// Yüklenmemişse Sorgu Haritası kendi basit hesabını kullanır (powerbi.js analyzeGroup) ve sonuçta usageEngine boş kalır.
let ortak = null, saglik = null;
export const PBI_FILE = /\.(tmdl|bim|pbit|pbix)$|(^|[\\/])(report|page|visual)\.json$/i;
export async function ortakYukle() { if (!ortak) { ortak = await import('./ortak/core.js'); saglik = await import('./ortak/health.js').catch(() => null); } return ortak; }
export const ortakHazir = () => !!ortak;

// Sağlık bulguları, zincirde ilgili ölçüye ya da sütuna bağlanabilsin diye öğe adıyla: [{ code, group, items: [{ kind, table, name, text }] }]
const SORGU = /^(firstN|dropErrors|localPath|devSource|unusedQuery)$/;
function healthOf(res) {
  if (!saglik) return [];
  try {
    return saglik.modelHealth(res).filter(h => !/^(noDesc|visibleKey|doubleCol|autoDate|manyVisuals|offPage|unusedQuery|deadButton|deadBookmark|openPage|emptyVisual|cutVisual|noAlt|privacyOff|manyPages|crowdedVisual|manyTopN|manyAdvanced|tallPage|ownColor|fixedServer|pageName|reportMeasure)$/.test(h.code)).map(h => ({ code: h.code, group: h.group, items: h.items.map((x, i) => {
      const n = h.nodes.length === h.items.length ? res.nodes[h.nodes[i]] : null, text = typeof x === 'string' ? x : [x.m, x.a && `${x.a} / ${x.b}`, x.c, x.y].filter(Boolean).join(' · ') || x.rel || '';
      if (h.code === 'pinnedYear') return { kind: 'page', page: x.page || '', text: `${x.col}: ${x.year}` };   // boş sayfa: rapor süzgeci
      return n ? { kind: n.kind, table: n.table, name: n.name, text } : { kind: SORGU.test(h.code) ? 'query' : 'model', text };
    }) }));
  } catch { return []; }
}

// raw: { ms: [model], bim: [metin], tmdl: [{path,text}], layouts: [metin], pbir: [{path,text}], partial }
export function msUsage(raw, name) {
  if (!ortak || !raw || raw.partial) return null;
  const { modelFromBim, modelFromTmdl, readLegacyReport, readPbirTexts, analyze, parseJson, CANDIDATE } = ortak;
  let model = null;
  if (raw.ms.length) model = raw.ms[0];
  else if (raw.bim.length) model = modelFromBim(parseJson(raw.bim[0]));
  else if (raw.tmdl.length) model = modelFromTmdl(raw.tmdl);
  if (!model || !model.tables || !model.tables.length) return null;
  if (raw.copilot && ortak.copilotFromTexts) ortak.copilotFromTexts(model, raw.copilot);
  const reports = [];
  // Okunamayan düzen atlanmaz: içinde kullanılan öğe bilinmediği için analiz hiçbir şeyi aday yapmaz (ortak motor `unread`)
  raw.layouts.forEach((t, i) => { let j = null; try { j = parseJson(t); } catch { j = null; } if (j && j.sections) reports.push(readLegacyReport(j, name)); else reports.push({ name, refs: [], ext: [], pages: 0, visuals: 0, modelRef: null, pageOrder: [], unread: [raw.layouts.length > 1 ? `Report/Layout #${i + 1}` : 'Report/Layout'] }); });
  // Bir modele bağlı her rapor ayrı okunur: birlikte okununca yalnız bir report.json'un rapor süzgeci sayılıyordu (2 Ocak 2027)
  const rapor = new Map(); for (const f of raw.pbir) { const m = /^(.*?)(?:^|\/)definition\//i.exec(f.path), k = m ? m[1] : ''; if (!rapor.has(k)) rapor.set(k, []); rapor.get(k).push(f); }
  for (const [k, fs] of rapor) reports.push(readPbirTexts(fs, rapor.size > 1 && k ? k.split('/').pop().replace(/\.Report$/i, '') : name));
  const res = analyze({ label: name, model, reports }), health = healthOf(res);
  if (!reports.length) return { health };
  const pick = kind => res.items.filter(n => n.kind === kind && CANDIDATE(n.status)).map(n => ({ table: n.table, name: n.name, status: n.status, reason: n.reason, hidden: !!n.hidden, calculated: !!n.calculated }));
  return { health, measures: pick('measure'), columns: pick('column'), unread: [...new Set([...(res.modelUnread || []), ...reports.flatMap(r => r.unread || [])])] };
}
