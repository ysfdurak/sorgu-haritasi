// Büyük betikler sayfayı dondurmasın diye çözümleme bu Web Worker'da yapılır.
import { runJob, prepareJob } from './job.js';
self.onmessage = async (ev) => {
  const { id, type } = ev.data;
  try {
    await prepareJob(ev.data);
    let last = 0;
    const data = runJob(ev.data, (i, n) => { const now = Date.now(); if (now - last > 120) { last = now; self.postMessage({ id, progress: { i, n } }); } });
    self.postMessage({ id, ok: true, project: type === 'project', data });
  } catch (e) { self.postMessage({ id, ok: false, code: (e && e.code) || 'internal', message: String(e && e.message || e) }); }
};
