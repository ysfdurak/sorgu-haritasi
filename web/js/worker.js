// Büyük betikler sayfayı dondurmasın diye çözümleme bu Web Worker'da yapılır.
import { run, serialize } from './core.js';
import { runProject } from './project.js';
self.onmessage = (ev) => {
  const { id, type, sql, dialect, schema, files } = ev.data;
  try {
    if (type === 'project') {
      let last = 0;
      const data = runProject(files, { dialect, schema, onProgress(i, n) { const now = Date.now(); if (now - last > 120) { last = now; self.postMessage({ id, progress: { i, n } }); } } });
      self.postMessage({ id, ok: true, project: true, data });
    } else self.postMessage({ id, ok: true, data: serialize(run(sql, { dialect, schema })) });
  } catch (e) { self.postMessage({ id, ok: false, code: (e && e.code) || 'internal', message: String(e && e.message || e) }); }
};
