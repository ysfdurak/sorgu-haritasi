// Worker'ın yaptığı iş, test edilebilsin diye ayrı modülde (worker yalnız mesajı taşır).
// Denetim 2026-12-02: worker önceden `config`'i iletmiyordu; arayüzdeki kural ayarları tarayıcıda hiç uygulanmıyordu.
import { run, serialize } from './core.js';
import { runProject } from './project.js';

export function runJob({ type, sql, dialect, schema, files, config }, onProgress) {
  if (type === 'project') return runProject(files, { dialect, schema, config: config || undefined, onProgress });
  return serialize(run(sql, { dialect, schema, config: config || undefined }));
}
