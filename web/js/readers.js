// Proje dosyası okuma: tarayıcı, MCP ve CLI aynı kuralı kullanır.
// Metin dosyaları UTF-8 (olmazsa Windows-1254) çözülür; Power BI .pbix/.pbit içinden model JSON'u çıkarılır;
// dbt belge dosyaları (.yml, .md) yalnız açıklama taşıyorsa alınır.
import { unpackPowerBI } from './pbix.js';
import { isReportJson } from './powerbi.js';
import { CONFIG_NAME } from './config.js';

export const PROJECT_EXT = /\.(sql|tmdl|bim|dtsx|rdlc?|pbix|pbit|pbir|ya?ml|md|json)$/i;
// Copilot'un doğrulanmış yanıtları modelin yanında durur ve ölçü kullanır
export const COPILOT = /^(.*\.(?:SemanticModel|Dataset))[\\/]Copilot[\\/]VerifiedAnswers[\\/](.+\.json)$/i;
export const BINARY_EXT = /\.(pbix|pbit)$/i;

// SSMS'in "Unicode" kaydettiği .sql dosyası UTF-16'dır; başındaki işaretten tanınır (işaretsizse aralara giren sıfır baytlarından)
export function cozMetin(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(b.subarray(2));
  if (b.length > 3 && b[1] === 0 && b[3] === 0 && b[0] && b[2]) return new TextDecoder('utf-16le').decode(b);
  let s; try { s = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { try { s = new TextDecoder('windows-1254').decode(b); } catch { s = new TextDecoder('latin1').decode(b); } }
  return s.replace(/^﻿/, '');
}

// Dönüş: { name, sql } | { name, sql: '', note } | null (projeye alınmaz)
export async function readProjectFile(name, buf) {
  if (BINARY_EXT.test(name)) {
    try { const r = await unpackPowerBI(name, buf); return r.text ? { name, sql: r.text, layout: r.layout || null, pbir: r.pbir || [], partial: !!r.partial, msModel: r.msModel || undefined } : { name, sql: '', note: r.note, layout: r.layout || null, pbir: r.pbir || [] }; }
    catch { return { name, sql: '', note: 'notZip' }; }
  }
  if (/(^|[\\/])(TMDLScripts|\.pbi|cultures|StaticResources)[\\/]/i.test(name)) return null; // betik, önbellek, çeviri, tema: model değil
  if (String(name).split(/[\\/]/).pop() === CONFIG_NAME) return { name, sql: cozMetin(buf), config: true };
  if (/\.json$/i.test(name) && !isReportJson(name) && !COPILOT.test(name)) return null; // yalnız Power BI rapor tanımları (PBIP/PBIR)
  const s = cozMetin(buf);
  if (/\.ya?ml$/i.test(name)) return /^\s*(models|sources|seeds|snapshots)\s*:/m.test(s) && /description\s*:|data_tests\s*:|tests\s*:/.test(s) ? { name, sql: s } : null;
  if (/\.md$/i.test(name)) return /\{%-?\s*docs\s/.test(s) ? { name, sql: s } : null;
  return { name, sql: s };
}
