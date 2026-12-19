// Tur 2 (19 Aralık 2026, kötü niyetli klasör): izinli klasöre konmuş, dışarıyı gösteren kırık bağlantı (symlink)
// "hedef yok" denetimini geçiyor, belge_kaydet izinli klasörün dışına dosya yazıyordu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, symlink, access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
const req = createRequire(path.join(here, '../mcp/package.json'));
const { Client } = await import(pathToFileURL(req.resolve('@modelcontextprotocol/client')).href);
const { StdioClientTransport } = await import(pathToFileURL(req.resolve('@modelcontextprotocol/client/stdio')).href);

test('MCP belge_kaydet: kırık bağlantı izinli klasörün dışına yazdıramaz', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sorgu-ic-')), out = await mkdtemp(path.join(os.tmpdir(), 'sorgu-dis-'));
  const f = path.join(dir, 'q.sql'); await writeFile(f, 'SELECT a FROM t');
  const dis = path.join(out, 'kacti.md'), link = path.join(dir, 'belge.md');
  await symlink(dis, link);
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(here, '../mcp/server.mjs'), dir] }));
  try {
    const r = await client.callTool({ name: 'belge_kaydet', arguments: { dosya: f, hedef: link } });
    await assert.rejects(access(dis), 'dışarıda dosya oluşmamalı');
    assert.match(r.content[0].text, /zaten var|exists|dışında|outside/i);
  } finally { await client.close(); }
});
