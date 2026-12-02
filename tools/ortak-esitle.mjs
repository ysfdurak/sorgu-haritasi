// Ortak Power BI okuyucu: Measure Sieve'den kopyalanır, burada ELLE DEĞİŞTİRİLMEZ.
// Kaynak: github.com/ysfdurak/measure-sieve → web/js/core.js (okuma + kullanım kararı), pbix.js, xpress9.js
// Kullanım:
//   node tools/ortak-esitle.mjs ../measure-sieve     → yerel kopyadan al, KAYNAK.json'u yaz
//   node tools/ortak-esitle.mjs --denetle ../measure-sieve → fark varsa 1 ile çıkar (CI)
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const DOSYALAR = ['core.js', 'pbix.js', 'xpress9.js'];
const hedef = fileURLToPath(new URL('../web/js/ortak/', import.meta.url));
const args = process.argv.slice(2); const denetle = args[0] === '--denetle'; const ms = denetle ? args[1] : args[0];
if (!ms) { console.error('Measure Sieve klasörünün yolunu ver.'); process.exit(2); }
const sha = p => createHash('sha256').update(readFileSync(p)).digest('hex');
if (denetle) {
  const fark = DOSYALAR.filter(f => sha(join(ms, 'web/js', f)) !== sha(join(hedef, f)));
  if (fark.length) { console.error(`Ortak okuyucu Measure Sieve'den ayrıştı: ${fark.join(', ')}. Eşitlemek için: node tools/ortak-esitle.mjs <measure-sieve yolu>`); process.exit(1); }
  console.log('Ortak okuyucu Measure Sieve ile aynı.'); process.exit(0);
}
for (const f of DOSYALAR) copyFileSync(join(ms, 'web/js', f), join(hedef, f));
let commit = null; try { commit = execSync('git rev-parse HEAD', { cwd: ms }).toString().trim(); } catch { /* git yok */ }
writeFileSync(join(hedef, 'KAYNAK.json'), JSON.stringify({ kaynak: 'github.com/ysfdurak/measure-sieve', yol: 'web/js', commit, not: 'Bu klasör elle değiştirilmez; değişiklik Measure Sieve deposunda yapılır, sonra tools/ortak-esitle.mjs çalıştırılır.', dosyalar: Object.fromEntries(DOSYALAR.map(f => [f, sha(join(hedef, f))])) }, null, 2) + '\n');
console.log('Eşitlendi:', DOSYALAR.join(', '), commit ? '@ ' + commit.slice(0, 7) : '');
