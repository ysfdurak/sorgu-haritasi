// 0.5.1: Power BI .pbit/.pbix okuma ve dbt schema.yml (açıklama, not_null/unique testleri, {% docs %})
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { readProjectFile } from '../web/js/readers.js';
import { unpackPowerBI, sectionToBim } from '../web/js/pbix.js';
import { parseYaml, dbtDocs } from '../web/js/dbtyml.js';
import { runProject, columnImpact } from '../web/js/project.js';

// Küçük ZIP yazıcı (deflate ya da saklama)
function zip(entries) {
  const locals = [], centrals = []; let off = 0;
  for (const [name, data, method = 8] of entries) {
    const raw = Buffer.from(data); const comp = method === 8 ? zlib.deflateRawSync(raw) : raw; const nm = Buffer.from(name);
    const crc = zlib.crc32(raw);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(method, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nm.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(method, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, nm, comp); centrals.push(ch, nm); off += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(centrals); const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, end]));
}
const utf16 = s => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, 'utf16le')]);

const BIM = JSON.stringify({ model: { tables: [
  { name: 'Satis', partitions: [{ source: { type: 'm', expression: ['let', '  Kaynak = Sql.Database("srv", "dwh", [Query="SELECT s.SiparisId, s.Tutar FROM dbo.Siparis s"])', 'in Kaynak'] } }] },
  { name: 'Musteri', partitions: [{ source: { type: 'm', expression: 'let K = Sql.Database("srv","dwh"), T = K{[Schema="dbo",Item="Musteri"]}[Data] in T' } }] }
] } });

test('.pbit: DataModelSchema (UTF-16) model.bim gibi okunur', async () => {
  const f = await readProjectFile('rapor.pbit', zip([['Version', 'x'], ['DataModelSchema', utf16(BIM)], ['Report/Layout', '{}']]));
  assert.ok(f.sql.includes('Sql.Database'));
  const p = runProject([f, { name: 'etl.sql', sql: 'INSERT INTO dbo.Siparis (SiparisId, Tutar) SELECT Id, Tutar FROM stg.Siparis;' }], { dialect: 'tsql' });
  const pbi = p.files.filter(x => x.origin && x.origin.kind === 'powerbi');
  assert.deepEqual(pbi.map(x => x.name).sort(), ['rapor.pbit › Musteri', 'rapor.pbit › Satis']);
  // "dbo.Siparis değişirse": ETL yazar, Power BI tablosu okur
  const im = columnImpact(p, 'dbo.siparis.tutar');
  assert.ok(im.readers.some(r => p.files[r.file].name === 'rapor.pbit › Satis'));
});

test('.pbix: DataMashup içindeki Section1.m okunur; yalnız sıkıştırılmış model varsa açık not döner', async () => {
  const m = 'section Section1;\r\nshared Satis = let\r\n  Kaynak = Sql.Database("srv", "dwh", [Query="SELECT Tutar FROM dbo.Siparis"])\r\nin Kaynak;\r\nshared #"Bölge Listesi" = let K = Sql.Database("srv","dwh"), T = K{[Schema="dbo",Item="Bolge"]}[Data] in T;';
  const inner = zip([['[Content_Types].xml', '<x/>'], ['Formulas/Section1.m', m, 0]]);
  const head = Buffer.alloc(8); head.writeUInt32LE(0, 0); head.writeUInt32LE(inner.length, 4);
  const mash = Buffer.concat([head, Buffer.from(inner), Buffer.alloc(40)]);
  const r = await unpackPowerBI('a.pbix', zip([['DataMashup', mash], ['DataModel', 'xpress9...', 0]]));
  const t = JSON.parse(r.text).model.tables;
  assert.deepEqual(t.map(x => x.name), ['Satis', 'Bölge Listesi']);
  const only = await readProjectFile('b.pbix', zip([['DataModel', 'xpress9...', 0], ['Report/Layout', '{}']]));
  assert.equal(only.note, 'pbixCompressed');
  const p = runProject([only, { name: 'x.sql', sql: 'SELECT 1 AS a;' }], { dialect: 'tsql' });
  assert.equal(p.totals.pbixCompressed, 1);
  assert.equal(p.files.find(f => f.name === 'b.pbix').error, 'pbixCompressed');
  assert.equal(sectionToBim('section S; shared A = 1; shared B = 2;').model.tables.length, 2);
});

test('readProjectFile: dbt dışı .yml ve docs bloğu olmayan .md alınmaz', async () => {
  const enc = s => new TextEncoder().encode(s);
  assert.equal(await readProjectFile('dbt_project.yml', enc('name: x\nversion: 1\nprofile: p\n')), null);
  assert.equal(await readProjectFile('README.md', enc('# başlık')), null);
  assert.ok(await readProjectFile('models/schema.yml', enc('models:\n  - name: a\n    description: x\n')));
  assert.ok(await readProjectFile('models/docs.md', enc('{% docs a %}x{% enddocs %}')));
});

test('YAML alt kümesi: listeler, iç içe eşlem, tırnak, > ve | blokları, satır içi liste', () => {
  const y = parseYaml(`version: 2
models:
  - name: orders   # yorum
    description: >
      Bir satır
      ikinci satır
    columns:
      - name: order_id
        description: "Tekil 'anahtar'"
        data_tests: [not_null, unique]
      - name: note
        description: |
          a
          b
`);
  assert.equal(y.models[0].name, 'orders');
  assert.equal(y.models[0].description, 'Bir satır ikinci satır');
  assert.equal(y.models[0].columns[0].description, "Tekil 'anahtar'");
  assert.deepEqual(y.models[0].columns[0].data_tests, ['not_null', 'unique']);
  assert.equal(y.models[0].columns[1].description, 'a\nb');
});

test('dbt projesi: schema.yml açıklamaları sözlüğe, not_null/unique testleri şemaya; {{ doc() }} çözülür', () => {
  const files = [
    { name: 'models/stg_orders.sql', sql: "select id as order_id, customer as customer_id, total from {{ source('ecom', 'raw_orders') }}" },
    { name: 'models/stg_customers.sql', sql: "select id as customer_id, credit from {{ source('ecom', 'raw_customers') }}" },
    { name: 'models/rapor.sql', sql: "select c.customer_id, sum(c.credit) as kredi, count(o.customer_id) as n\nfrom {{ ref('stg_customers') }} c join {{ ref('stg_orders') }} o on o.customer_id = c.customer_id\ngroup by c.customer_id" },
    { name: 'models/schema.yml', sql: `version: 2
sources:
  - name: ecom
    tables:
      - name: raw_orders
        description: Ham sipariş tablosu
models:
  - name: stg_orders
    columns:
      - name: order_id
        data_tests: [not_null, unique]
      - name: total
        description: '{{ doc("toplam") }}'
  - name: stg_customers
    columns:
      - name: customer_id
        description: Müşteri anahtarı
        data_tests:
          - not_null
          - unique
` },
    { name: 'models/docs.md', sql: '{% docs toplam %}KDV dahil sipariş tutarı{% enddocs %}' }
  ];
  const p = runProject(files, { dialect: 'postgres' });
  assert.equal(p.files.length, 3, 'yml ve md SQL dosyası sayılmaz');
  assert.equal(p.totals.dbtTests, 4);
  const g = k => p.glossary.find(x => `${x.table}.${x.column}` === k);
  assert.equal(g('stg_orders.total').text, 'KDV dahil sipariş tutarı');
  assert.equal(g('stg_customers.customer_id').text, 'Müşteri anahtarı');
  assert.ok(p.glossary.some(x => x.table === 'raw_orders' && !x.column));
  assert.equal(columnImpact(p, 'stg_orders.total').description, 'KDV dahil sipariş tutarı');
  // unique testi anahtar olur: müşteri kredisi sipariş satırlarıyla çoğalıyor → çift sayım yüksek risk
  const r = p.files.find(f => f.name.endsWith('rapor.sql'));
  assert.ok(r.findings.some(x => x.rule === 'fanOut' && x.sev === 'high'));
});
