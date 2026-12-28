#!/usr/bin/env node
// Yayımlanmış bir sürümün KODUYLA eski kayıt yazar (Release indirilmez):
//   git worktree add --detach /tmp/v086 v0.8.6 && node tests/altin/eski-kayit-uret.mjs /tmp/v086 v0.8.6   (mcp/node_modules gerekir)
// Bu uygulama sorgu ya da sonuç saklamaz; yeniden açtığı tek dosya komut satırının "--json" çıktısıdır: ekip onu depoda tutar ve sonraki
// taramalarda "--temel" olarak verir. Aynı dosyalar yeni sürümde taranınca "yeni bulgu" çıkarsa ekibin kapısı kodda değişiklik yokken kapanır.
// Excel ve Markdown raporu yeniden açılmaz; onlar altın sorularda denenir. Dosya bir kez üretilir ve değişmez.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const [kok, etiket] = process.argv.slice(2), burasi = new URL('.', import.meta.url), { sorular } = JSON.parse(readFileSync(new URL('altin.json', burasi), 'utf8'));
const satir = [], gecici = mkdtempSync(join(tmpdir(), 'eski-'));
for (const lehce of ['tsql', 'postgres', 'mysql', 'oracle', 'bigquery', 'snowflake', 'databricks', 'sqlite']) {
  // Her lehçeden riskli ve temiz sekiz küçük sorgu; tablo tanımı olan yok (dosyalar birbirini etkilemesin)
  const uygun = sorular.filter(s => s.tur === 'sql' && s.kume === 'gundelik' && s.girdi.lehce === lehce && s.girdi.sql.length < 700), secilen = [...uygun.filter(s => s.beklenen.bulgu.length).slice(0, 6), ...uygun.filter(s => !s.beklenen.bulgu.length).slice(0, 2)];
  const k = join(gecici, lehce), c = k + '.json', dosyalar = Object.fromEntries(secilen.map((s, i) => [`sorgu-${i + 1}.sql`, s.girdi.sql])); mkdirSync(k);
  for (const [ad, sql] of Object.entries(dosyalar)) writeFileSync(join(k, ad), sql);
  spawnSync(process.execPath, [join(kok, 'mcp', 'cli.mjs'), k, '--diyalekt', lehce, '--json', c, '--esik', 'yok']);
  const j = JSON.parse(readFileSync(c, 'utf8')); j.date = '2026-12-27T09:00:00.000Z';
  satir.push(JSON.stringify({ id: `${etiket}/${lehce}`, lehce, beklenen: { yeni_bulgu: 0, giderilen: 0 }, dosyalar, temel: j }));
}
rmSync(gecici, { recursive: true, force: true });
writeFileSync(new URL(`eski-kayit/${etiket}.json`, burasi), `[\n${satir.join(',\n')}\n]\n`);
console.log(`${etiket}: ${satir.length} kayıt`);
