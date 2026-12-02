// 0.5.0: ekip iş akışı. Satır içi yoksayma yorumları, proje başlığında riskli dosya sayısı.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';
import { runProject } from '../web/js/project.js';

test('yoksay yorumu: aynı satır, bir alt satır, dosya geneli, İngilizce ve *', () => {
  const k = (sql) => run(sql, { dialect: 'tsql' }).findings.map((f) => f.rule).sort();
  assert.deepEqual(k('SELECT x FROM s WITH (NOLOCK) WHERE t = NULL'), ['eqNull', 'nolock']);
  assert.deepEqual(k('SELECT x FROM s WITH (NOLOCK) -- sorgu-haritasi: yoksay nolock\nWHERE t = NULL'), ['eqNull']);
  assert.deepEqual(k('-- sorgu-haritasi: yoksay eqNull, nolock\nSELECT x FROM s WITH (NOLOCK) WHERE t = NULL'), []);
  assert.deepEqual(k('-- sorgu-haritasi: dosyada yoksay nolock\nSELECT 1;\nSELECT x FROM s WITH (NOLOCK) WHERE t = NULL'), ['eqNull']);
  assert.deepEqual(k('SELECT x FROM s WITH (NOLOCK) WHERE t = NULL -- sorgu-haritasi: ignore *'), []);
  const r = run('SELECT x FROM s WITH (NOLOCK) -- sorgu-haritasi: yoksay nolock', { dialect: 'tsql' });
  assert.equal(r.suppressed.length, 1, 'yoksayılan sayısı kaybolmaz, ekranda gösterilir');
  // başka satırdaki yorum etkilemez
  assert.deepEqual(k('-- sorgu-haritasi: yoksay nolock\nSELECT 1;\n\nSELECT x FROM s WITH (NOLOCK)'), ['nolock']);
});

test('proje başlığı: ortalama puan değil riskli dosya sayısı', () => {
  const files = [{ name: 'a.sql', sql: 'SELECT x FROM s WHERE t = NULL' }, ...Array.from({ length: 30 }, (_, i) => ({ name: `temiz${i}.sql`, sql: `SELECT a${i} FROM t${i} WHERE b = 1` }))];
  const p = runProject(files, { dialect: 'tsql' });
  assert.equal(p.totals.filesHigh, 1); assert.equal(p.totals.filesClean, 30);
  assert.ok(p.score >= 97, 'ortalama yüksek kalır; bu yüzden başlıkta kullanılmaz');
});
