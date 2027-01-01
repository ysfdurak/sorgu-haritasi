// node <depo>/tools/genis-tarama/tara.mjs <parça> <parça sayısı>: çalışma klasöründeki ornek.jsonl'i okur, biz_<parça>.jsonl yazar
import { run } from '../../web/js/core.js';
import { findingText } from '../../web/js/i18n.js';
import fs from 'node:fs';
const [,,k,n]=process.argv;const son=x=>x.toLowerCase().replace(/[`"\[\]]/g,'').split('.').pop();const out=fs.createWriteStream(`biz_${k}.jsonl`);let i=0;
for(const l of fs.readFileSync('ornek.jsonl','utf8').split('\n')){if(!l)continue;if(i++%n!=k)continue;const o=JSON.parse(l);fs.writeFileSync(`simdi_${k}`,o.id);const t=Date.now();
 try{const r=run(o.sql,{dialect:o.lehce});out.write(JSON.stringify({n:i-1,t:[...new Set(r.statements.flatMap(s=>s.nodes||[]).map(i=>r.nodes.get(i)).filter(n=>n&&n.kind==='table').map(n=>son(n.name)))].sort(),is:(r.issues||[]).slice(0,5).map(x=>[x.code,x.line]),ni:(r.issues||[]).length,ifade:r.statements.length,f:r.findings.map(x=>[x.rule,x.sev,x.line,findingText(x,'en').title.slice(0,150)]),ms:Date.now()-t})+'\n')}catch(e){out.write(JSON.stringify({n:i-1,cok:String(e.stack).slice(0,300),ms:Date.now()-t})+'\n')}}
