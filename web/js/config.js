// Ekip kural ayarı: .sorgu-haritasi.json
//   { "kurallar": { "selectStar": "kapali", "nolock": "yuksek" }, "yoksay": ["eski/**", "*.gen.sql"], "esik": "orta", "diyalekt": "tsql" }
// İngilizce anahtarlar da olur: rules / ignore / threshold / dialect; değerler off|high|mid|info.
// Web (Kural ayarları), CLI (--ayar ya da klasör kökündeki dosya) ve MCP (klasör kökü) aynı kuralı uygular.

import { TR_FOLD, trFold } from './fold.js';
export const CONFIG_NAME = '.sorgu-haritasi.json';
const SEV = { kapali: 'off', kapalı: 'off', off: 'off', false: 'off', yuksek: 'high', yüksek: 'high', high: 'high', orta: 'mid', mid: 'mid', medium: 'mid', bilgi: 'info', info: 'info', acik: 'on', açık: 'on', on: 'on', true: 'on' };

export function parseConfig(input) {
  let j = input;
  if (typeof input === 'string') { try { j = JSON.parse(input.replace(/^﻿/, '')); } catch { return { error: 'json', rules: new Map(), ignore: [] }; } }
  if (!j || typeof j !== 'object') return { rules: new Map(), ignore: [] };
  const rules = new Map(), acik = new Set(); const errors = [];
  for (const [k, v] of Object.entries(j.kurallar || j.rules || {})) { const s = SEV[String(v).toLowerCase().replace(TR_FOLD, trFold)]; if (s === 'on') acik.add(k); else if (s) rules.set(k, s); else errors.push(k); }
  const ignore = [].concat(j.yoksay || j.ignore || []).map(String).filter(Boolean);
  const th = j.esik || j.threshold; const dialect = j.diyalekt || j.dialect;
  const ek = j.ek === undefined ? j.extra : j.ek; // ekip kuralları: true, "hepsi" ya da ["hiz", "tasarim", "ad", "bicim", kural adı]
  const EN = { performance: 'hiz', design: 'tasarim', naming: 'ad', style: 'bicim' };
  return { ek: ek === true || ek === 'true' ? true : [].concat(ek || []).map(x => EN[x] || String(x)), acik, rules, ignore, threshold: th ? String(th) : null, dialect: dialect ? String(dialect) : null, errors };
}

export function configToJson(cfg, extra = {}) {
  const tr = { off: 'kapali', high: 'yuksek', mid: 'orta', info: 'bilgi' };
  const out = { kurallar: Object.fromEntries([...cfg.rules].map(([k, v]) => [k, tr[v] || v])) };
  if (cfg.ignore && cfg.ignore.length) out.yoksay = cfg.ignore;
  if (cfg.threshold) out.esik = cfg.threshold;
  if (cfg.dialect) out.diyalekt = cfg.dialect;
  return JSON.stringify({ ...out, ...extra }, null, 2) + '\n';
}

// Bulgulara uygula: kapalı kural düşer, önem değişir. Dönüş: { kept, dropped }
export function applyConfig(findings, cfg) {
  if (!cfg || !cfg.rules || !cfg.rules.size) return { kept: findings, dropped: [] };
  const kept = [], dropped = [];
  for (const f of findings) {
    const s = cfg.rules.get(f.rule);
    if (s === 'off') { dropped.push(f); continue; }
    if (s && s !== f.sev) kept.push({ ...f, sev: s, sevFrom: f.sev }); else kept.push(f);
  }
  return { kept, dropped };
}

// "eski/**", "*.gen.sql", "rapor/?.sql" → düzenli ifade (yol ayracı / ve \ eşit)
const globRe = g => new RegExp('(^|/)' + g.replace(/\\/g, '/').replace(/^\.?\//, '').replace(/[.+^${}()|[\]]/g, '\\$&').replace(/\*\*\/?/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\u0000/g, '.*') + '$', 'i');
export function isIgnored(name, cfg) {
  if (!cfg || !cfg.ignore || !cfg.ignore.length) return false;
  const n = String(name).replace(/\\/g, '/');
  return cfg.ignore.some(g => globRe(g).test(n));
}
