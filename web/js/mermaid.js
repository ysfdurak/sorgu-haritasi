// 0.14.0: sorgu haritasının Mermaid metni. GitHub, GitLab, Azure DevOps ve çoğu wiki ```mermaid bloğunu kendisi çizer; belgeye resim eklemek gerekmez.
import { t } from './i18n.js';
export const MERMAID_MAX = 80; // daha büyük harita okunmaz, çizilmez
const kacis = s => String(s).replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[&<>"`|{}[\]()#;\\]/g, c => `#${c.codePointAt(0)};`);
const BICIM = { table: ['[(', ')]'], result: ['([', '])'], target: ['[[', ']]'], view: ['[[', ']]'] };

/** Tek ifadenin haritası; kenarı yoksa ya da çok büyükse null. */
export function mermaidOf(data, index, lang = 'tr') {
  const st = data.statements[index]; if (!st || !st.nodes) return null;
  const nodes = st.nodes.map(id => data.nodes.get(id)).filter(Boolean), no = new Map(nodes.map((n, i) => [n.id, `n${i}`])), edges = data.edges.filter(e => no.has(e.from) && no.has(e.to));
  if (!edges.length || nodes.length > MERMAID_MAX) return null;
  const L = ['flowchart LR'];
  for (const n of nodes) { const [a, z] = BICIM[n.kind] || ['[', ']']; L.push(`  ${no.get(n.id)}${a}"${kacis(n.name || t(lang, n.kind === 'result' ? 'k.result' : 'n.sub'))}"${z}`); }
  const gor = new Set();
  for (const e of edges) { const et = [...new Set(e.labels.filter(x => x !== 'FROM'))].join(', '), s = `  ${no.get(e.from)} -->${et ? `|"${kacis(et)}"|` : ''} ${no.get(e.to)}`; if (!gor.has(s)) { gor.add(s); L.push(s); } }
  return L.join('\n');
}
