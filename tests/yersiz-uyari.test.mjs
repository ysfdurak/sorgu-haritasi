// Yersiz uyarılar (2 Ocak 2027): daha önce bakılmamış depolardan rastgele seçilen 200 uyarı tek tek okundu, 55'i yersizdi.
// Her satır: [lehçe, sorgu, susması gereken kural, kuralın hâlâ söylendiği en yakın gerçek durum]. Örnekler bizimdir.
import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';
const var_ = (d, q, k) => run(q, { dialect: d }).findings.find(f => f.rule === k);
const CIFT = [
  ['bigquery', 'SELECT p.a, u.b FROM p, u JOIN r ON r.pid = p.id AND r.uid = u.id', 'cartesianComma', 'SELECT p.a, u.b FROM p, u JOIN r ON r.uid = u.id'],
  ['tsql', "INSERT INTO t_dil (dil, tid, ad) SELECT l.dil, t.id, t.ad FROM dil l, t WHERE l.acik = 'E' AND NOT EXISTS (SELECT 1 FROM t_dil x WHERE x.dil = l.dil AND x.tid = t.id)", 'cartesianComma', "INSERT INTO t_dil (dil, tid, ad) SELECT l.dil, t.id, t.ad FROM dil l, t WHERE l.acik = 'E' AND NOT EXISTS (SELECT 1 FROM t_dil x WHERE x.dil = l.dil)"],
  ['oracle', "SELECT s.sid, s.blok * b.bs AS bayt FROM v$session s, (SELECT value bs FROM v$parameter WHERE name = 'db_block_size') b WHERE s.tur = 'U'", 'cartesianComma', "SELECT s.sid, s.blok * b.bs AS bayt FROM v$session s, (SELECT value bs FROM bloklar WHERE tur = 'a') b WHERE s.tur = 'U'"],
  ['postgres', 'SELECT a.x, b.y FROM a, b WHERE a.yil = 2026 AND b.yil = 2026', 'cartesianComma', 'SELECT a.x, b.y FROM a, b WHERE a.yil = 2026 AND b.yil = 2025'],
  ['postgres', 'SELECT t.id, v.k FROM t, (VALUES (1), (2)) v(k) WHERE t.tur = 1', 'cartesianComma', 'SELECT t.id, v.k FROM t, v WHERE t.tur = 1'],
  ['mysql', 'SELECT i.x FROM t ARRAY JOIN saat AS s, deger AS d WHERE d > 0', 'cartesianJoin', 'SELECT t.x FROM t JOIN d ON t.a = 1 AND t.b > 0'],
  ['mysql', 'SELECT i.id FROM `order` LEFT JOIN order_item i ON order.id = i.order_id', 'cartesianJoin', 'SELECT i.id FROM `order` o LEFT JOIN order_item i ON i.tur = 1'],
  ['tsql', "WITH top_ AS (\n ({{ yetki_sorgusu('a') }})\n {{ union() }}\n ({{ yetki_sorgusu('b') }})\n)\nSELECT * FROM top_", 'unusedCte', 'WITH top_ AS (SELECT a FROM t) SELECT b FROM u'],
  ['postgres', 'WITH sil AS (DELETE FROM a WHERE id = 1 RETURNING id), ekle AS (INSERT INTO b (id) SELECT id FROM sil RETURNING id) SELECT 1 AS x', 'unusedCte', 'WITH sil AS (SELECT id FROM a WHERE id = 1) SELECT 1 AS x'],
  ['tsql', "SELECT a.id FROM a WHERE CONCAT(a.ad, a.tur) NOT IN (SELECT CONCAT(b.ad, b.tur) FROM b)", 'notInNull', 'SELECT a.id FROM a WHERE a.ad NOT IN (SELECT b.ad FROM b)'],
  ['tsql', 'SELECT 12 / (2 * 3) AS x', 'intDivision', 'SELECT COUNT(*) / (2 * 3) AS x FROM t'],
  ['tsql', 'SELECT t.id FROM t WHERE ABS(t.vergi - t.tutar * t.oran) > 0.01', 'nonSargable', 'SELECT t.id FROM t WHERE ABS(t.vergi) = 1'],
  ['oracle', 'SELECT t.id FROM t WHERE BITAND(t.bayrak, 2) = 2', 'nonSargable', 'SELECT t.id FROM t WHERE TRUNC(t.g) = :g'],
  ['postgres', "SELECT t.id FROM t WHERE jsonb_array_length(t.v -> 'a') > 0", 'nonSargable', "SELECT t.id FROM t WHERE upper(t.v) = 'A'"],
  ['bigquery', 'SELECT a.x FROM a JOIN b ON LOWER(a.k) = LOWER(b.k)', 'joinFunc', null],
  ['oracle', "SELECT t.a FROM t WHERE t.k IS NULL OR t.k = ''", 'eqNull', "SELECT t.a FROM t WHERE t.k = ''"],
  ['tsql', 'DECLARE @g TABLE (a int); UPDATE @g SET a = 0', 'dmlNoWhere', 'UPDATE dbo.g SET a = 0'],
  ['postgres', 'WITH k AS (SELECT DISTINCT ON (ad) ad, id FROM t ORDER BY ad, puan DESC) SELECT ad FROM k', 'orderInSub', 'WITH k AS (SELECT ad, id FROM t ORDER BY ad) SELECT ad FROM k'],
  ['tsql', 'SELECT x.id FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY k ORDER BY g DESC) AS sira FROM t) x WHERE x.sira = 1', 'selectStar', 'SELECT * FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY k ORDER BY g DESC) AS sira FROM t) x WHERE x.sira = 1'],
  ['tsql', 'CREATE TABLE sahip (id int NOT NULL, ad varchar(20)) PRIMARY KEY (id);', 'noKey', 'CREATE TABLE sahip (id int NOT NULL, ad varchar(20));'],
  ['sqlite', 'SELECT k, COUNT(*) || "%" AS oran FROM t GROUP BY k', 'groupByMissing', 'SELECT k, m, COUNT(*) AS oran FROM t GROUP BY k'],
  ['tsql', "CREATE TABLE Sehir (Id int PRIMARY KEY, UlkeKod char(3), Nufus int); CREATE TABLE Ulke (Id int PRIMARY KEY, Kod char(3), Kita varchar(9)); SELECT SUM(s.Nufus) AS n FROM Sehir s JOIN Ulke u ON u.Kod = s.UlkeKod WHERE u.Kita = 'Asya'", 'fanOut', "CREATE TABLE Sehir (Id int PRIMARY KEY, UlkeKod char(3), Nufus int); CREATE TABLE Mac (Id int PRIMARY KEY, SehirId int, Tur varchar(9)); SELECT SUM(s.Nufus) AS n FROM Sehir s JOIN Mac u ON u.SehirId = s.Id WHERE u.Tur = 'A'"],
  ['postgres', "SELECT p.id FROM p JOIN b ON true AND b.aktif = 'E'", 'cartesianJoin', "SELECT p.id FROM p JOIN b ON b.aktif = 'E'"],
  ['postgres', 'INSERT INTO t SELECT * FROM t WHERE id < 5', 'selectStarInsert', 'INSERT INTO t SELECT * FROM u WHERE id < 5'],
  ['tsql', 'SELECT takim, sumSimpleState(bayt) AS b, maxSimpleState(saat) AS s FROM t GROUP BY takim', 'groupByMissing', 'SELECT takim, bayt AS b FROM t GROUP BY takim'],
];
for (const [d, temiz, kural, gercek] of CIFT) test(`susar · ${kural} · ${temiz.slice(0, 60).replace(/\n/g, ' ')}`, () => {
  assert.equal(var_(d, temiz, kural), undefined); if (gercek) assert.ok(var_(d, gercek, kural), 'gerçek durumda susuyor: ' + gercek);
});
test('geçiş betiğinde bütün satırları yazan UPDATE bilgi düzeyindedir, başka yerde önemlidir', () => {
  const o = q => var_('postgres', q, 'dmlNoWhere').sev;
  assert.equal(o('UPDATE b SET yeni = eski; ALTER TABLE b DROP COLUMN eski;'), 'info'); assert.equal(o('UPDATE b SET yeni = eski; ALTER TABLE c DROP COLUMN eski;'), 'high');
});
test('lehçe: saat dilimli tür ve jsonb PostgreSQL, &1 ve set feedback Oracle sayılır; bozuk kodlanmış boşluk parametreyi yutmaz', () => {
  assert.equal(run('CREATE TABLE t (a text, g timestamp without time zone, h timestamp without time zone);', { dialect: 'auto' }).dialect, 'postgres');
  assert.equal(run("set feedback on\nselect a from t where k like '&1'\nset verify on", { dialect: 'auto' }).dialect, 'oracle');
  const q = 'CREATE PROC dbo.p\n\uFFFD@a int,\n\uFFFD@b int\nAS\nSELECT @a AS x, @b AS y;\nGO\nEXEC dbo.p 1, 2;'; assert.equal(var_('tsql', q, 'procCall'), undefined); assert.ok(var_('tsql', q.replace('1, 2', '1, 2, 3'), 'procCall'));
});
test("EXEC('… ''a'' …') içinde çift tırnak konumu kaydırmaz: gösterilen metin tam, GROUP BY eşleşir", () => {
  const ic = "SELECT ''a'' AS x, SUBSTRING(ad, 1, 3) AS k, SUM(t) AS t FROM s WHERE d = ''b'' AND YEAR(g) = 2026 GROUP BY SUBSTRING(ad, 1, 3)", r = run(`EXEC ('${ic}');`, { dialect: 'tsql' });
  const f = r.findings.find(x => x.rule === 'nonSargable'); assert.equal(f.params.cond, 'YEAR(g) = 2026'); assert.ok(!r.findings.some(x => x.rule === 'groupByMissing'));
  assert.equal(f.params.fix.dinamik, true); assert.equal(f.params.fix.safe, false);
});
