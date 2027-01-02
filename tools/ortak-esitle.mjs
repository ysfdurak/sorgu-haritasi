// Ortak Power BI okuyucu: Measure Sieve'den kopyalanır, burada ELLE DEĞİŞTİRİLMEZ.
// Kaynak: github.com/ysfdurak/measure-sieve → web/js/core.js (okuma + kullanım kararı), health.js (sağlık kuralları), redact.js (gizli bilgi kalıbı), pbix.js, xpress9.js; kural metinleri i18n.js'ten health-metin.js'e süzülür
// Kullanım:
//   node tools/ortak-esitle.mjs ../measure-sieve     → yerel kopyadan al, KAYNAK.json'u yaz
//   node tools/ortak-esitle.mjs --denetle ../measure-sieve → fark varsa 1 ile çıkar (CI)
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join, resolve } from 'node:path';
const DOSYALAR = ['core.js', 'health.js', 'redact.js', 'pbix.js', 'xpress9.js', 'okunurluk.js', 'is-hatasi.js', 'formul-riski.js'];
const hedef = fileURLToPath(new URL('../web/js/ortak/', import.meta.url));
const args = process.argv.slice(2); const denetle = args[0] === '--denetle'; const ms = denetle ? args[1] : args[0];
if (!ms) { console.error('Measure Sieve klasörünün yolunu ver.'); process.exit(2); }
// Sağlık kurallarının iki dildeki metni: Measure Sieve'in bütün sözlüğü yerine yalnız gereken anahtarlar taşınır
async function metinler() {
  const al = f => import(pathToFileURL(join(resolve(ms), 'web/js', f)).href), { makeT } = await al('i18n.js'), { HEALTH_RULES } = await al('health.js');
  const M = Object.fromEntries(['tr', 'en'].map(l => { const t = makeT(l); return [l, Object.fromEntries(HEALTH_RULES.map(([c]) => [c, [t('hl.' + c), t(`hl.${c}.why`)]]))]; }));
  return '// Measure Sieve sağlık kurallarının adı ve açıklaması. tools/ortak-esitle.mjs üretir, elle değiştirilmez.\nexport const HEALTH_TEXT = ' + JSON.stringify(M, null, 1) + ';\n';
}
const sha = p => createHash('sha256').update(readFileSync(p)).digest('hex');
if (denetle) {
  const fark = DOSYALAR.filter(f => sha(join(ms, 'web/js', f)) !== sha(join(hedef, f)));
  if (readFileSync(join(hedef, 'health-metin.js'), 'utf8') !== await metinler()) fark.push('health-metin.js');
  if (fark.length) { console.error(`Ortak okuyucu Measure Sieve'den ayrıştı: ${fark.join(', ')}. Eşitlemek için: node tools/ortak-esitle.mjs <measure-sieve yolu>`); process.exit(1); }
  console.log('Ortak okuyucu Measure Sieve ile aynı.'); process.exit(0);
}
for (const f of DOSYALAR) copyFileSync(join(ms, 'web/js', f), join(hedef, f));
writeFileSync(join(hedef, 'health-metin.js'), await metinler());
let commit = null; try { commit = execSync('git rev-parse HEAD', { cwd: ms }).toString().trim(); } catch { /* git yok */ }
writeFileSync(join(hedef, 'KAYNAK.json'), JSON.stringify({ kaynak: 'github.com/ysfdurak/measure-sieve', yol: 'web/js', commit, not: 'Bu klasör elle değiştirilmez; değişiklik Measure Sieve deposunda yapılır, sonra tools/ortak-esitle.mjs çalıştırılır.', dosyalar: Object.fromEntries([...DOSYALAR, 'health-metin.js'].map(f => [f, sha(join(hedef, f))])) }, null, 2) + '\n');
console.log('Eşitlendi:', DOSYALAR.join(', '), commit ? '@ ' + commit.slice(0, 7) : '');
