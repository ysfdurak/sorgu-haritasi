// 0.5.0: Snowflake diyalekti, dbt Jinja ön işleme ve sütun açıklamaları (iş sözlüğü)
import test from 'node:test';
import assert from 'node:assert/strict';
import { run, serialize, hydrate } from '../web/js/core.js';
import { runProject, columnImpact, projectMarkdown } from '../web/js/project.js';
import { dbtJinja } from '../web/js/jinja.js';
import { descriptions } from '../web/js/describe.js';
import { docMarkdown } from '../web/js/docgen.js';
import { projectXlsx } from '../web/js/xlsx.js';

const parseIssues = r => r.issues.filter(i => ['unexpected', 'expected', 'unresolved'].includes(i.code));

test('Snowflake: yol erişimi, :: dönüşümü, bağ değişkeni, aşama, dizi, FROM VALUES, SEMANTIC_VIEW', () => {
  const sql = `
CREATE TABLE ev (id NUMBER, payload VARIANT, ts TIMESTAMP_NTZ);
SELECT e.payload:user.name::STRING AS kullanici, e.payload:items[0]:sku::VARCHAR AS sku,
       ARRAY_CONTAINS('A'::VARIANT, ['A', 'B']) AS var_mi, OBJECT_CONSTRUCT('a', 1) AS o
FROM ev e WHERE e.ts::DATE < '2026-03-01' AND e.id = :p_id;
SELECT COUNT(*) FROM DIRECTORY(@RAW.S3_DOCS);
SELECT column1::VARCHAR AS kod, column2 AS ad FROM VALUES ('A', 'Bir'), ('B', 'İki');
SELECT * FROM SEMANTIC_VIEW(db.sch.satis_sv DIMENSIONS bolge METRICS toplam WHERE yil = 2026);`;
  const r = run(sql, { dialect: 'snowflake' });
  assert.deepEqual(parseIssues(r), []);
  const out = r.nodes.get(r.statements[1].result).order.map(k => r.cols.get(k).name);
  assert.deepEqual(out, ['kullanici', 'sku', 'var_mi', 'o']);
  // SEMANTIC_VIEW okunan nesne olarak görünür
  assert.ok([...r.nodes.values()].some(n => n.kind === 'table' && /satis_sv$/i.test(n.name)));
});

test('Snowflake: tür karşılaştırması genel tür parametresi sanılmaz (x::DATE < tarih)', () => {
  const r = run(`CREATE TABLE t (ts TIMESTAMP_NTZ, v INT);
SELECT IFF(a.ts::DATE < '2026-03-01', 1, 2) AS p, a.v FROM t a;`, { dialect: 'snowflake' });
  assert.deepEqual(parseIssues(r), []);
});

test('Jinja: uzunluk ve satırlar korunur; ref/source/makro çözülür; else dalı ve makro gövdesi atlanır', () => {
  const src = `{{ config(materialized='table') }}
with o as (select * from {{ ref('stg_orders') }}),
c as (select * from {{ source('ecom', 'raw_customers') }}),
d as (
  {{ dbt.date_spine('day', "cast('2000-01-01' as date)", "cast('2030-01-01' as date)") }}
)
select o.order_id, {{ cents_to_dollars('o.amount') }} as amount
{# yorum #}
{% if is_incremental() %}, o.updated_at{% else %}, garbage((( {% endif %}
from o join c on c.id = o.customer_id
{% macro x() %} hiç okunmamalı ((( {% endmacro %}`;
  const j = dbtJinja(src, 'orders');
  assert.equal(j.sql.length, src.length);
  assert.equal(j.sql.split('\n').length, src.split('\n').length);
  assert.deepEqual(j.refs, ['stg_orders']);
  assert.deepEqual(j.sources, ['ecom.raw_customers']);
  assert.match(j.sql, /from stg_orders/);
  assert.match(j.sql, /from ecom\.raw_customers/);
  assert.match(j.sql, /cents_to_dollars\(o\.amount\)/);
  assert.doesNotMatch(j.sql, /garbage|hiç okunmamalı/);
  const r = run(src, { dialect: 'postgres' });
  assert.deepEqual(parseIssues(r), []);
  assert.ok(r.jinja, 'Jinja işaretli');
  assert.ok(r.findings.every(f => !f.params.fix), 'Jinja dosyasında mekanik düzeltme önerilmez');
});

test('dbt projesi: model = dosya adı, ref sırası, sütun etkisi modeller boyunca, dbt deyimi SELECT * bulgu değil', () => {
  const files = [
    { name: 'models/marts/customers.sql', sql: `with orders as (select * from {{ ref('orders') }})\nselect customer_id, sum(order_total) as lifetime_spend from orders group by customer_id` },
    { name: 'models/marts/orders.sql', sql: `{{ config(materialized='table') }}\nwith o as (select * from {{ ref('stg_orders') }})\nselect order_id, customer_id, order_total from o` },
    { name: 'models/staging/stg_orders.sql', sql: `with source as (select * from {{ source('ecom', 'raw_orders') }})\nselect id as order_id, customer as customer_id, {{ cents_to_dollars('order_total') }} as order_total from source` },
    { name: 'macros/cents_to_dollars.sql', sql: `{% macro cents_to_dollars(c) %} ({{ c }} / 100)::numeric(16, 2) {% endmacro %}` }
  ];
  const p = runProject(files, { dialect: 'postgres' });
  assert.equal(p.totals.dbtModels, 3);
  const w = n => p.files.find(f => f.name.endsWith('/' + n)).writes.map(x => x.name);
  assert.deepEqual(w('orders.sql'), ['orders']);
  assert.deepEqual(w('stg_orders.sql'), ['stg_orders']);
  // ref sırası: stg_orders → orders → customers
  const order = p.files.map(f => f.name.split('/').pop());
  assert.ok(order.indexOf('stg_orders.sql') < order.indexOf('orders.sql') && order.indexOf('orders.sql') < order.indexOf('customers.sql'));
  const ci = columnImpact(p, 'stg_orders.order_total');
  assert.ok(ci.derived.some(d => d.col === 'orders.order_total'));
  assert.ok(ci.derived.some(d => d.col === 'customers.lifetime_spend' && d.depth === 2));
  assert.ok(p.files.every(f => !(f.findings || []).some(x => x.rule === 'selectStar')));
  assert.ok(p.files.find(f => f.name.endsWith('/orders.sql')).origin.kind === 'dbt');
});

test('Açıklamalar: MS_Description (adlı ve sıralı, köşeli ad), COMMENT ON, satır içi COMMENT, BigQuery OPTIONS', () => {
  const m = descriptions(`
EXEC sys.sp_addextendedproperty @name = N'MS_Description', @value = N'Sipariş numarası', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'Orders', @level2type = N'COLUMN', @level2name = N'OrderID';
EXECUTE [sys].[sp_addextendedproperty] N'MS_Description', N'KDV hariç tutar', N'SCHEMA', [dbo], N'TABLE', [Orders], N'COLUMN', [Amount];
EXECUTE [sys].[sp_addextendedproperty] N'MS_Description', N'Satış siparişleri', N'SCHEMA', [dbo], N'TABLE', [Orders], NULL, NULL;
EXECUTE [sys].[sp_addextendedproperty] N'MS_Description', N'Dosya grubu', N'FILEGROUP', [PRIMARY];
COMMENT ON COLUMN sales.customer.segment IS 'Müşteri segmenti';
CREATE OR REPLACE TABLE raw.events (id NUMBER COMMENT 'Olay kimliği', payload VARIANT) COMMENT = 'Olaylar';
CREATE TABLE ds.t (x INT64 OPTIONS(description="BigQuery açıklaması"));`);
  assert.equal(m.get('orders.orderid').text, 'Sipariş numarası');
  assert.equal(m.get('orders.amount').text, 'KDV hariç tutar');
  assert.equal(m.get('orders').text, 'Satış siparişleri');
  assert.equal(m.get('customer.segment').text, 'Müşteri segmenti');
  assert.equal(m.get('events.id').text, 'Olay kimliği');
  assert.equal(m.get('events').text, 'Olaylar');
  assert.equal(m.get('t.x').text, 'BigQuery açıklaması');
  assert.equal(m.size, 7);
});

test('Açıklamalar belgeye, proje sözlüğüne, sütun etkisine ve Excel Sözlük sayfasına girer', () => {
  const ddl = `CREATE TABLE dbo.Orders (OrderID int, Amount decimal(10,2));
EXEC sp_addextendedproperty N'MS_Description', N'KDV hariç | tutar', N'SCHEMA', N'dbo', N'TABLE', N'Orders', N'COLUMN', N'Amount';`;
  const q = 'SELECT o.OrderID, o.Amount * 1.2 AS Brut FROM dbo.Orders o;';
  const r = run(ddl + '\n' + q, { dialect: 'tsql' });
  const doc = docMarkdown(hydrate(JSON.parse(JSON.stringify(serialize(r)))), 'tr');
  assert.match(doc, /\| Brut \|.*KDV hariç \\\| tutar \|/);
  const p = runProject([{ name: 'ddl.sql', sql: ddl }, { name: 'rapor.sql', sql: q }], { dialect: 'tsql' });
  assert.equal(p.totals.described, 1);
  assert.equal(p.glossary[0].used, 1);
  assert.equal(columnImpact(p, 'dbo.orders.amount').description, 'KDV hariç | tutar');
  assert.match(projectMarkdown(p, 'tr'), /## İş sözlüğü/);
  const buf = projectXlsx(p, 'tr');
  assert.ok(Buffer.from(buf).includes(Buffer.from('xl/worksheets/sheet7.xml')), 'yedinci sayfa (Sözlük) var');
});
