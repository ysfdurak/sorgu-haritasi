// MCP protokol testi: sunucuyu gerçekten başlatır, dört aracı çağırır; izinli klasör ve üzerine yazma korumaları.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { sampleSql } from '../web/js/sample.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const req = createRequire(path.join(here, '../mcp/package.json'));
const { Client } = await import(pathToFileURL(req.resolve('@modelcontextprotocol/sdk/client/index.js')).href);
const { StdioClientTransport } = await import(pathToFileURL(req.resolve('@modelcontextprotocol/sdk/client/stdio.js')).href);

test('MCP: harita, köken (iki yön), riskler, belge; korumalar', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sorgu-'));
  const f = path.join(dir, 'depo_performans.sql');
  await writeFile(f, '﻿' + sampleSql('tr'));
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(here, '../mcp/server.mjs'), dir] }));
  const call = async (name, args) => { const r = await client.callTool({ name, arguments: args }); return { text: r.content[0].text, err: !!r.isError }; };
  try {
    assert.deepEqual((await client.listTools()).tools.map(x => x.name).sort(), ['belge_kaydet', 'riskleri_listele', 'sorgu_haritasi', 'sutun_kokeni']);
    const m = await call('sorgu_haritasi', { dosya: f });
    assert.match(m.text, /Bu sorgu 6 tablodan 4 CTE üzerinden 8 sütun üretiyor/);
    assert.match(m.text, /hedefler \[LEFT JOIN: hd\.depo_kodu = tp\.depo_kodu/);
    assert.match(m.text, /saatlik_verim \(hesap\) ← wms\.toplama_gorevi \(satır sayımı\), wms\.toplama_gorevi\.baslangic_zamani/);
    const up = await call('sutun_kokeni', { dosya: f, sutun: 'saatlik_verim' });
    assert.match(up.text, /toplama\.calisma_saati \(toplama fonksiyonu\): `SUM\(DATEDIFF/);
    const down = await call('sutun_kokeni', { dosya: f, sutun: 'wms.toplama_gorevi.bitis_zamani', yon: 'asagi' });
    assert.match(down.text, /- gun\n/); assert.match(down.text, /WHERE · toplama/);
    const rk = await call('riskleri_listele', { sql: sampleSql('en'), dil: 'en', en_az: 'high' });
    assert.match(rk.text, /LEFT JOIN is effectively an INNER JOIN: hd \(hedefler\)/);
    assert.equal((rk.text.match(/^- \*\*/gm) || []).length, 1);
    const hedef = path.join(dir, 'belge.md');
    assert.match((await call('belge_kaydet', { dosya: f, hedef })).text, /Kaydedildi/);
    assert.match(await readFile(hedef, 'utf8'), /## Çıktı sütunları ve kökeni/);
    const again = await call('belge_kaydet', { dosya: f, hedef });
    assert.ok(again.err || /üzerine yazılmaz/.test(again.text));
    const out = await call('sorgu_haritasi', { dosya: path.join(os.tmpdir(), 'baska.sql') });
    assert.ok(out.err);
    const bad = await call('sorgu_haritasi', { dosya: path.join(dir, 'x.exe') });
    assert.ok(bad.err && /\.sql/.test(bad.text));
  } finally { await client.close(); }
});
