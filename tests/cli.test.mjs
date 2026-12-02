// 0.5.0: CI komut satırı — kalite kapısı, temel (baseline) ile yalnız yeni bulgular, raporlar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, writeFile, readFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '../mcp/cli.mjs');
const run = (...a) => spawnSync(process.execPath, [cli, ...a], { encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '' } });

test('CLI: kapı, temel ile yalnız yeni bulgu, eğilim, json/md/xlsx', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sh-cli-')); await mkdir(path.join(dir, 'sql'));
  await writeFile(path.join(dir, 'sql', 'a.sql'), 'SELECT x FROM t WHERE y = NULL');
  await writeFile(path.join(dir, 'sql', 'b.sql'), 'SELECT x FROM t WITH (NOLOCK)');
  const j = path.join(dir, 'temel.json');
  let r = run(path.join(dir, 'sql'), '--json', j, '--md', path.join(dir, 'r.md'), '--xlsx', path.join(dir, 'r.xlsx'));
  assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, /1 dosyada yüksek/); assert.match(r.stdout, /Kalite kapısı: 1 bulgu/);
  const base = JSON.parse(await readFile(j, 'utf8')); assert.equal(base.findings.length, 2);
  assert.match(await readFile(path.join(dir, 'r.md'), 'utf8'), /# SQL proje taraması/);
  assert.equal((await readFile(path.join(dir, 'r.xlsx'))).readUInt32LE(0), 0x04034b50);
  // temel ile: eski bulgular kapıya takılmaz; dosyanın başına satır eklemek eskiyi "yeni" yapmaz
  await writeFile(path.join(dir, 'sql', 'a.sql'), '-- yorum\n\nSELECT x FROM t WHERE y = NULL');
  r = run(path.join(dir, 'sql'), '--temel', j);
  assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /Yeni bulgu: 0, giderilen: 0/);
  // yeni yüksek bulgu → takılır
  await writeFile(path.join(dir, 'sql', 'c.sql'), 'DELETE FROM dbo.Siparis');
  r = run(path.join(dir, 'sql'), '--temel', j);
  assert.equal(r.status, 1); assert.match(r.stdout, /c\.sql:1 \[Yüksek\]/); assert.match(r.stdout, /yüksek 1 → 2 \(\+1\)/);
  // eşik: orta → NOLOCK da takılır; yok → hiçbir şey
  assert.equal(run(path.join(dir, 'sql', 'b.sql'), '--esik', 'orta').status, 1);
  assert.equal(run(path.join(dir, 'sql'), '--esik', 'yok').status, 0);
  // GitHub Actions açıklaması
  const g = spawnSync(process.execPath, [cli, path.join(dir, 'sql')], { encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: 'true' } });
  assert.match(g.stdout, /::error file=a\.sql,line=3,title=/);
  assert.equal(run(path.join(dir, 'yok')).status, 2);
});
