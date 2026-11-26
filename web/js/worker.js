// Büyük betikler sayfayı dondurmasın diye çözümleme bu Web Worker'da yapılır.
import { run, serialize } from './core.js';
self.onmessage = (ev) => {
  const { id, sql, dialect, schema } = ev.data;
  try { self.postMessage({ id, ok: true, data: serialize(run(sql, { dialect, schema })) }); }
  catch (e) { self.postMessage({ id, ok: false, code: (e && e.code) || 'internal', message: String(e && e.message || e) }); }
};
