// Projenin dışarıda yazılan sayıları (ysfdurak.com, GitHub profili) buradan okunur: sayilar.json. Sayılar koddan çıkar, elle yazılmaz.
//   node tools/sayilar.mjs            sayilar.json'ı yazar
//   node tools/sayilar.mjs --kontrol  dosya koddan gerideyse durur (tests/denetim.test.mjs de bakar)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { RULE_LABELS } from '../web/js/i18n.js';
import { DIALECTS } from '../web/js/lexer.js';

const yol = (p) => fileURLToPath(new URL('../' + p, import.meta.url));
export function sayilar() {
  const kural = Object.keys(RULE_LABELS.tr);
  return {
    sqlKural: kural.filter((k) => !k.startsWith('pbi')).length,
    powerBiKural: kural.filter((k) => k.startsWith('pbi')).length,
    lehce: DIALECTS.length,
    mcpArac: (readFileSync(yol('mcp/server.mjs'), 'utf8').match(/server\.registerTool\('/g) || []).length,
  };
}
export const metin = () => JSON.stringify(sayilar(), null, 2) + '\n';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--kontrol')) {
    if (readFileSync(yol('sayilar.json'), 'utf8') !== metin()) { console.error('sayilar.json koddan geride: node tools/sayilar.mjs'); process.exit(1); }
  } else { writeFileSync(yol('sayilar.json'), metin()); console.log(metin().trim()); }
}
