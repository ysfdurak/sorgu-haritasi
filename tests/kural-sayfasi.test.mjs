// 0.16.0: her kuralın sayfası var, metni güncel, İngilizcesi Türkçe ad taşımıyor
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { kurallar, sayfa } from '../tools/kural-sayfasi.mjs';
import { RULE_LABELS, ruleUrl } from '../web/js/i18n.js';
const K = kurallar(), oku = f => readFileSync(new URL('../web/' + f, import.meta.url), 'utf8');
test('kural sayfaları: eksik kural yok, dosyalar üretilenle aynı', () => {
  assert.deepEqual(K.filter(k => !k.S).map(k => k.rule), []);
  for (const [l, f] of [['tr', 'kurallar.html'], ['en', 'rules.html']]) { const h = oku(f); assert.ok(h === sayfa(l, K), `${f} güncel değil: node tools/kural-sayfasi.mjs --yaz`); for (const r of Object.keys(RULE_LABELS.tr)) if (ruleUrl(r)) assert.ok(h.includes(`id="${r}"`), r); }
});
test('kural sayfalarının İngilizcesinde Türkçe örnek adı kalmaz', () => {
  const h = oku('rules.html').replace('Türkçe', ''); assert.doesNotMatch(h, /[ğşıİ]|\b(satis|musteri|tutar|tarih|adet|siparis|durum)\b/i);
});
