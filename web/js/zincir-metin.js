// Zincirin düz metni (MCP). Uyarı metinleri ekrandakiyle aynı kaynaktan gelir.
import { stationsOf } from './zincir.js';
import { chainWarnText } from './zincir-ekran.js';
import { HEALTH_TEXT } from './ortak/health-metin.js';
export function chainText(c, lang, t) {
  const S = stationsOf(c), by = new Map(S.map(s => [s.id, s])), out = [`## ${c.title}`, '']; let layer = null;
  for (const s of S) {
    if (s.layer !== layer) { layer = s.layer; out.push(`### ${t(lang, layer === 0 ? 'zc.l.visual' : layer === 1 ? 'zc.l.measure' : layer === 2 ? 'zc.l.model' : 'zc.l.sql', { n: layer - 2 })}`); }
    out.push(`- **${s.name}** (${t(lang, s.kind === 'sql' ? 'zc.k.' + (s.object || 'table') : 'zc.k.' + s.kind)})${s.cols.length ? ': ' + s.cols.slice(0, 20).join(', ') : ''}`);
    if (s.kind === 'measure' && s.nodes[0].expr) out.push('  `' + String(s.nodes[0].expr).replace(/\s+/g, ' ').replace(/`/g, "'").slice(0, 300) + '`');
    if (s.by.length) out.push(`  ${t(lang, /^(view|procedure|function)$/.test(s.object || '') ? 'zc.defined' : 'zc.filled')}: ${s.by.slice(0, 5).map(b => `${b.name}:${b.line}`).join(', ')}${s.by.length > 5 ? ' ' + t(lang, 'zc.more', { n: s.by.length - 5 }) : ''}`);
    for (const i of s.warns) { const w = c.warnings[i], x = chainWarnText(w, { lang, HT: HEALTH_TEXT }); out.push(`  - [${t(lang, 'sev.' + w.sev)}] ${x.title}${w.detail ? ` (${w.detail})` : ''}${w.src === 'sql' ? ` — ${w.file}:${w.line}` : ''}. ${x.fix || x.why}`); }
    for (const st of s.states) out.push(`  ${t(lang, 'zc.e.' + st, { x: st === 'other' ? s.other.join(', ') : st === 'lost' ? s.writers.join(', ') : '' }).trim()}`);
    if (s.unsure && !s.states.includes('lost')) out.push(`  ${t(lang, 'zc.unsure')}`);
    if (s.next.length) out.push(`  ↓ ${s.next.map(x => by.get(x).name).join(', ')}`);
  }
  if (c.cut) out.push('', t(lang, 'zc.cut'));
  return out.join('\n');
}
