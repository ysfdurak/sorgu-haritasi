// 0.6.0: Databricks / Spark SQL diyalekti (Lakeflow/DLT, Delta, Unity Catalog)
import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';
import { detectDialect } from '../web/js/lexer.js';
import { runProject } from '../web/js/project.js';
import { SCHEMA_QUERIES } from '../web/js/schemaquery.js';

const bad = r => r.issues.filter(i => ['unexpected', 'expected', 'unresolved', 'unknownAlias'].includes(i.code));

test('Databricks: STREAM(live.x), struct alanı ve struct yıldızı, : yolu, ::, GROUP BY ALL, MERGE * , ${…}, START sütunu', () => {
  const sql = `-- Databricks notebook source
CREATE OR REFRESH STREAMING TABLE silver (
  CONSTRAINT gecerli EXPECT (id IS NOT NULL) ON VIOLATION DROP ROW
) TBLPROPERTIES (quality = "silver") COMMENT "temiz"
AS SELECT id, raw:user.name::string AS ad, meta.kaynak AS kaynak, start AS baslangic FROM STREAM(live.bronze);

-- COMMAND ----------
SELECT u.workspace_id, u.usage_metadata.*, SUM(u.usage_quantity) AS miktar
FROM system.billing.usage u WHERE u.usage_date >= '\${baslangic}'
GROUP BY ALL

-- COMMAND ----------
MERGE INTO hedef t USING kaynak s ON t.id = s.id
WHEN MATCHED THEN UPDATE SET *
WHEN NOT MATCHED THEN INSERT *;
SELECT r.* FROM (SELECT ai_query('m', 'x') AS r FROM kaynak);`;
  assert.equal(detectDialect(sql).dialect, 'databricks');
  const r = run(sql, { dialect: 'databricks' });
  assert.deepEqual(bad(r), []);
  assert.ok(!r.findings.some(f => f.rule === 'groupByMissing'), 'GROUP BY ALL eksik gruplama sayılmaz');
  const reads = [...r.nodes.values()].filter(n => n.kind === 'table').map(n => n.name);
  assert.ok(reads.includes('bronze'), 'live. öneki hattaki tabloya bağlanır');
});

test('Databricks projesi: live.x ile yazılan tablo aynı hatta bağlanır; Oracle START WITH bozulmaz', () => {
  const p = runProject([
    { name: 'bronze.sql', sql: "CREATE OR REFRESH STREAMING TABLE bronze AS SELECT * FROM cloud_files('/veri', 'json');" },
    { name: 'silver.sql', sql: 'CREATE OR REFRESH STREAMING TABLE silver AS SELECT id FROM STREAM(live.bronze);' }
  ], { dialect: 'databricks' });
  assert.ok(p.feeds.some(f => p.files[f.from].name === 'bronze.sql' && p.files[f.to].name === 'silver.sql'));
  assert.deepEqual(bad(run('SELECT id FROM t START WITH mgr IS NULL CONNECT BY PRIOR id = mgr', { dialect: 'oracle' })), []);
});

test('Databricks şema sorgusu hatasız okunur', () => {
  assert.deepEqual(run(SCHEMA_QUERIES.databricks, { dialect: 'databricks' }).issues.filter(i => ['unexpected', 'expected'].includes(i.code)), []);
});
