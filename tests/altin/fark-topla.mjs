// Kanca: birim testleri koşarken çekirdeğe verilen her girdiyi (SQL, klasör, sürüm çifti) ALTIN_TOPLA klasörüne yazar. fark.mjs kullanır:
//   ALTIN_TOPLA=klasör node --import ./tests/altin/fark-topla.mjs --test tests/*.test.mjs
import { registerHooks } from 'node:module';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

const KLASOR = process.env.ALTIN_TOPLA;
globalThis.__topla = (tur, x) => { try { const m = JSON.stringify({ tur, ...x }); if (m.length < 60_000) appendFileSync(join(KLASOR, process.pid + '.jsonl'), m + '\n'); } catch { /* girdi toplanamazsa test yine koşar */ } };
const EK = {
  'core.js': [/export function run\(sql, opts = \{\}\) \{/, m => m + " if (typeof sql === 'string') globalThis.__topla?.('sql', { sql, lehce: opts.dialect ?? 'auto', sema: opts.schema || '' });"],
  'project.js': [/export function runProject\(files, opts = \{\}\) \{/, m => m + " globalThis.__topla?.('proje', { dosyalar: files.map(f => ({ ...f })), lehce: opts.dialect ?? 'auto', sema: opts.schema || '', ayar: opts.config ?? null });"],
  'diff.js': [/export function diffQueries\(oldSql, newSql, opts = \{\}\) \{/, m => m + " globalThis.__topla?.('fark', { eski: oldSql, sql: newSql, lehce: opts.dialect ?? 'auto', sema: opts.schema || '' });"]
};
if (KLASOR) registerHooks({ load(url, context, next) {
  const r = next(url, context), ek = EK[/\/web\/js\/(\w+\.js)$/.exec(url)?.[1]]; if (!ek) return r;
  const kod = r.source.toString(), yeni = kod.replace(...ek); if (yeni === kod) appendFileSync(join(KLASOR, process.pid + '.uyari'), `${url.split('/').pop()} içinde giriş noktası bulunamadı, testlerin girdisi toplanamadı (fark-topla.mjs)\n`);
  return { ...r, source: yeni };
} });
