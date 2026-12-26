// Lehçe bazında ölçüm, 1. adım: sqlfluff sınama dosyalarını Sorgu Haritası'yla okur, bulunan tabloları biz.json'a yazar.
// Kullanım (boş bir klasörde): git clone --depth 1 --filter=blob:none --sparse https://github.com/sqlfluff/sqlfluff &&
//   (cd sqlfluff && git sparse-checkout set test/fixtures/dialects) && node <depo>/tools/lehce-olcum/biz.mjs &&
//   pip install sqlglot && python3 <depo>/tools/lehce-olcum/karsilastir.py
// Dosyalar lisans ve boyut nedeniyle depoya konmaz; bulunan her gerçek eksik tests/gercek-soz-dizimi.test.mjs'e kısa örnek olarak yazılır.
import { run } from '../../web/js/core.js';
import fs from 'node:fs'; import path from 'node:path';
const D = { tsql:'tsql', postgres:'postgres', mysql:'mysql', oracle:'oracle', bigquery:'bigquery', snowflake:'snowflake', databricks:'databricks', sparksql:'databricks', sqlite:'sqlite' };
const son = n => n.toLowerCase().replace(/[`"\[\]]/g,'').split('.').pop();
const out = {};
for (const [kl, d] of Object.entries(D)) {
  const k = 'sqlfluff/test/fixtures/dialects/' + kl;
  for (const f of fs.readdirSync(k).filter(x => x.endsWith('.sql'))) {
    const q = fs.readFileSync(path.join(k, f), 'utf8'); const id = kl + '/' + f;
    try { const t0 = Date.now(); const r = run(q, { dialect: d });
      const t = [...new Set(r.statements.flatMap(s => s.nodes || []).map(i => r.nodes.get(i)).filter(n => n && n.kind === 'table').map(n => son(n.name)))].sort();
      out[id] = { t, sorun: (r.issues || []).length, ifade: r.statements.length, ms: Date.now() - t0 };
    } catch (e) { out[id] = { cok: String(e).slice(0, 80) }; }
  }
}
fs.writeFileSync('biz.json', JSON.stringify(out));
