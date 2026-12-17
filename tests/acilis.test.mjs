// İlk ekran betikleri beklemez: örnek sorgu ve görünen Türkçe metin HTML'de hazır durur (17 Aralık 2026: en büyük öğe olan SQL
// kutusu 29 modül indikten sonra doluyordu, telefonda 3,96 sn). HTML'deki kopya asıl kaynaktan ayrışırsa bu test düşer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sampleSql } from '../web/js/sample.js';
import { DICT } from '../web/js/i18n.js';

const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
const coz = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

test('açılış: SQL kutusunda örnek sorgu, görünen metinlerde sözlükteki Türkçe hazır', () => {
  assert.equal(coz(/<textarea id="sql"[^>]*>([\s\S]*?)<\/textarea>/.exec(html)[1]), sampleSql('tr'));
  const dolu = [...html.matchAll(/data-i18n="([^"]+)"[^>]*>([^<]+)</g)];
  assert.ok(dolu.length > 20);
  for (const [, k, metin] of dolu) assert.equal(coz(metin), DICT.tr[k], k);
  for (const k of ['brand.lead', 'in.privacy', 'foot.about']) assert.ok(dolu.some(x => x[1] === k), `${k} HTML'de boş`);
});
