// Yazan ifadeler ölçümü, 1. adım (27 Aralık 2026): sqlfluff sınama dosyalarını Sorgu Haritası'yla okur; dosya başına okunan tabloları,
// yazılan hedefleri ve bildirim sayısını yazan.json'a yazar. Çekirdeğin yolu değiştirilebilir (önce/sonra karşılaştırması için):
//   node <depo>/tools/lehce-olcum/yazan.mjs [<başka klon>/web/js/core.js] [çıktı.json]
// Klasör düzeni biz.mjs ile aynı (çalışılan klasörde sparse sqlfluff klonu). 2. adım: python3 yazan-karsilastir.py [çıktı.json]
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL, fileURLToPath } from 'node:url';
const cekirdek = process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), '../../web/js/core.js');
const { run } = await import(pathToFileURL(path.resolve(cekirdek)).href);
const D = { tsql:'tsql', postgres:'postgres', mysql:'mysql', oracle:'oracle', bigquery:'bigquery', snowflake:'snowflake', databricks:'databricks', sparksql:'databricks', sqlite:'sqlite' };
const son = n => String(n || '').toLowerCase().replace(/[`"\[\]]/g, '').split('.').pop();
const u = a => [...new Set(a)].sort(); const out = {};
for (const [kl, d] of Object.entries(D)) {
  const k = 'sqlfluff/test/fixtures/dialects/' + kl;
  for (const f of fs.readdirSync(k).filter(x => x.endsWith('.sql'))) {
    const id = kl + '/' + f;
    try {
      const r = run(fs.readFileSync(path.join(k, f), 'utf8'), { dialect: d }); const ns = [...r.nodes.values()];
      out[id] = { oku: u(ns.filter(n => n.kind === 'table').map(n => son(n.name))), yaz: u(ns.filter(n => n.kind === 'target' || n.kind === 'view').map(n => son(n.name))),
        diger: u(ns.filter(n => n.kind === 'func').map(n => son(n.name))), sorun: (r.issues || []).length, kod: u((r.issues || []).map(i => i.code)) };
    } catch (e) { out[id] = { cok: String(e).slice(0, 80) }; }
  }
}
fs.writeFileSync(process.argv[3] || 'yazan.json', JSON.stringify(out));
console.log(Object.keys(out).length, 'dosya okundu; çöken', Object.values(out).filter(x => x.cok).length);
