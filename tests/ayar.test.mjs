// 0.6.0: ekip kural ayarı, hazır şema sorgusu, SQLFluff "noqa" uyumu, açıklama mirası ve değişikliğin etkisi
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { run } from '../web/js/core.js';
import { parseConfig, applyConfig, isIgnored, configToJson } from '../web/js/config.js';
import { SCHEMA_QUERIES } from '../web/js/schemaquery.js';
import { runProject, changeImpact, changeImpactMarkdown } from '../web/js/project.js';

const exec = promisify(execFile);
import { fileURLToPath } from 'node:url';
const CLI = fileURLToPath(new URL('../mcp/cli.mjs', import.meta.url)); // npm test mcp/ içinden çalışır: yol dosyaya göre
const Q = 'SELECT a FROM t WHERE x = NULL;\nSELECT TOP 5 a FROM t;';

test('Ayar: kural kapatma, önem değiştirme, Türkçe ve İngilizce anahtarlar, yoksay deseni', () => {
  assert.deepEqual(run(Q, { dialect: 'tsql' }).findings.map(f => `${f.rule}:${f.sev}`).sort(), ['eqNull:high', 'topNoOrder:mid']);
  const r = run(Q, { dialect: 'tsql', config: { kurallar: { eqNull: 'kapali', topNoOrder: 'yuksek' } } });
  assert.deepEqual(r.findings.map(f => `${f.rule}:${f.sev}`), ['topNoOrder:high']);
  assert.equal(r.configOff, 1);
  const c = parseConfig('{"rules":{"nolock":"off","selectStar":"info"},"ignore":["eski/**","*.gen.sql"],"threshold":"orta"}');
  assert.equal(c.rules.get('nolock'), 'off'); assert.equal(c.threshold, 'orta');
  assert.ok(isIgnored('eski/a/b.sql', c)); assert.ok(isIgnored('rapor/x.gen.sql', c)); assert.ok(!isIgnored('rapor/x.sql', c));
  assert.equal(parseConfig('{bozuk').error, 'json');
  assert.deepEqual(applyConfig([{ rule: 'nolock', sev: 'mid' }], c).dropped.length, 1);
  assert.match(configToJson(c), /"nolock": "kapali"/);
});

test('Proje: klasördeki .sorgu-haritasi.json uygulanır, yoksayılan dosya taranmaz', () => {
  const p = runProject([
    { name: 'kok/.sorgu-haritasi.json', sql: '{"kurallar":{"eqNull":"kapali"},"yoksay":["eski/**"]}' },
    { name: 'kok/a.sql', sql: Q }, { name: 'kok/eski/b.sql', sql: Q }
  ], { dialect: 'tsql' });
  assert.equal(p.files.length, 1); assert.equal(p.totals.ignoredFiles, 1);
  assert.deepEqual(p.files[0].findings.map(f => f.rule), ['topNoOrder']);
  assert.equal(p.totals.configSource, 'kok/.sorgu-haritasi.json');
});

test('SQLFluff uyumu: "-- noqa" satırdaki her bulguyu, "-- noqa: kural" yalnız o kuralı susturur', () => {
  const r = run('SELECT a FROM t WHERE x = NULL -- noqa\nSELECT a FROM t WHERE x = NULL -- noqa: eqNull\nSELECT a FROM t WHERE x = NULL -- noqa: LT01\nSELECT a FROM t WHERE x = NULL', { dialect: 'postgres' });
  assert.deepEqual(r.findings.map(f => f.line), [3, 4]); assert.equal(r.suppressed.length, 2);
});

test('Hazır şema sorguları kendi okuyucumuzla hatasız okunur; çıktısı anahtar ve açıklama verir', () => {
  for (const [d, q] of Object.entries(SCHEMA_QUERIES)) {
    if (d === 'databricks') continue; // Databricks diyalekti ayrı testte
    const bad = run(q, { dialect: d }).issues.filter(i => ['unexpected', 'expected'].includes(i.code));
    assert.deepEqual(bad, [], d);
  }
  const sch = 'TABLE_SCHEMA\tTABLE_NAME\tCOLUMN_NAME\tDATA_TYPE\tIS_NULLABLE\tIS_KEY\tDESCRIPTION\nsales\tOrders\tOrderID\tint\tNO\tYES\tSipariş, numarası\nsales\tOrders\tCustomerID\tint\tNO\tNO\tNULL\nsales\tCustomers\tCustomerID\tint\tNO\tYES\t\nsales\tCustomers\tCredit\tdecimal\tYES\tNO\tKredi limiti';
  const r = run('SELECT c.CustomerID, SUM(c.Credit) AS k, COUNT(o.OrderID) AS n FROM sales.Customers c JOIN sales.Orders o ON o.CustomerID = c.CustomerID GROUP BY c.CustomerID', { dialect: 'tsql', schema: sch });
  assert.ok(r.findings.some(f => f.rule === 'fanOut' && f.sev === 'high'), 'IS_KEY anahtar olarak okunur');
  assert.equal(r.descriptions['orders.orderid'].text, 'Sipariş, numarası', 'virgüllü açıklama sekmeyle ayrılmış satırda bölünmez');
  assert.equal(r.descriptions['customers.credit'].text, 'Kredi limiti');
});

test('Açıklama mirası: değiştirilmeden taşınan sütun kaynağın açıklamasını alır, hesaplanan almaz', () => {
  const p = runProject([{ name: 'a.sql', sql: "COMMENT ON COLUMN raw.ham_siparis.tutar IS 'KDV dahil tutar';\nCOMMENT ON COLUMN raw.ham_siparis.adet IS 'Adet';\nINSERT INTO stg.siparis (tutar, adet) SELECT tutar, adet * 2 FROM raw.ham_siparis;\nCREATE VIEW mart.ozet AS SELECT tutar AS ciro FROM stg.siparis;" }], { dialect: 'postgres' });
  const g = k => p.glossary.find(x => `${x.table}.${x.column}` === k);
  assert.equal(g('siparis.tutar').how, 'miras'); assert.equal(g('ozet.ciro').text, 'KDV dahil tutar');
  assert.equal(g('siparis.adet'), undefined, 'adet * 2 hesaplandığı için miras almaz');
  assert.equal(p.totals.inherited, 2);
});

test('Değişikliğin etkisi: değişen dosya → yazdığı tablo → okuyan dosyalar (halka halka); bulunmayan dosya', () => {
  const p = runProject([
    { name: 'etl/yukle.sql', sql: 'INSERT INTO dbo.siparis (tutar) SELECT tutar FROM stg.siparis;' },
    { name: 'rapor/ozet.sql', sql: 'INSERT INTO rapor.ozet (t) SELECT SUM(tutar) FROM dbo.siparis;' },
    { name: 'rapor/pano.sql', sql: 'SELECT t FROM rapor.ozet;' }
  ], { dialect: 'tsql' });
  const it = changeImpact(p, ['etl/yukle.sql', 'yok.sql']);
  assert.deepEqual(it[0].tables, ['dbo.siparis']);
  assert.deepEqual([...it[0].readers].map(i => p.files[i].name), ['rapor/ozet.sql']);
  assert.deepEqual([...it[0].indirect.keys()].map(i => p.files[i].name), ['rapor/pano.sql']);
  assert.equal(it[1].found, false);
  const md = changeImpactMarkdown(p, it, 'tr');
  assert.match(md, /## Değişikliğin etkisi[\s\S]*rapor\/pano\.sql \(2\. halka\)/); assert.match(md, /yok\.sql\n_Taranan dosyalar arasında yok/);
});

test('CLI: ayar dosyası eşiği ve kuralı belirler; --degisen ve --pr-yorum', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sh-ayar-'));
  await mkdir(path.join(dir, 'eski'));
  await writeFile(path.join(dir, 'a.sql'), Q); await writeFile(path.join(dir, 'eski', 'b.sql'), Q);
  await writeFile(path.join(dir, '.sorgu-haritasi.json'), '{"kurallar":{"eqNull":"kapali"},"yoksay":["eski/**"],"esik":"orta"}');
  let code = 0, out = '';
  try { out = (await exec('node', [CLI, dir, '--degisen', 'a.sql', '--pr-yorum', path.join(dir, 'yorum.md')])).stdout; } catch (e) { code = e.code; out = e.stdout; }
  assert.equal(code, 1, 'esik orta: topNoOrder (orta) kapıya takılır'); assert.match(out, /1 kural değiştirildi, 1 dosya yok sayıldı/);
  assert.doesNotMatch(out, /= NULL/); assert.match(out, /## Değişikliğin etkisi/);
});
