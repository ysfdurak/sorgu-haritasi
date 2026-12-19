// Worker'ın yaptığı iş, test edilebilsin diye ayrı modülde (worker yalnız mesajı taşır).
// Denetim 2026-12-02: worker önceden `config`'i iletmiyordu; arayüzdeki kural ayarları tarayıcıda hiç uygulanmıyordu.
import { run, serialize } from './core.js';
import { runProject } from './project.js';
import { ortakYukle, PBI_FILE } from './pbiusage.js';

// Power BI dosyası varsa Measure Sieve'in ortak motoru önce yüklenir (yoksa ilk açılış hafif kalır)
// 19 Aralık 2026: motor yüklenemezse (ağ, engelleyici) tarama yine yapılır; Power BI "kullanılmayan" sonucu "hesaplanamadı" olur
// (önceden işçi hata verip ekran sessizce boş kalıyordu).
export async function prepareJob({ type, files }) { if (type === 'project' && (files || []).some(f => PBI_FILE.test(f.name) || f.layout || (f.pbir && f.pbir.length))) await ortakYukle().catch(() => null); }

export function runJob({ type, sql, dialect, schema, files, config }, onProgress) {
  if (type === 'project') return runProject(files, { dialect, schema, config: config || undefined, onProgress });
  return serialize(run(sql, { dialect, schema, config: config || undefined }));
}
