// Ekip kuralları (web/js/ek-kural.js): her kuralın söylediği ve sustuğu bir örnek, düzeltmesi, kapalıyken sessizliği.
import test from 'node:test';
import assert from 'node:assert/strict';
import { run, applyFixes, serialize } from '../web/js/core.js';
import { EK, EK_GRUP, ekAcik } from '../web/js/ek-kural.js';
import { findingText, ruleLabel } from '../web/js/i18n.js';
import { parseConfig } from '../web/js/config.js';

const yordam = (g, b = '') => `CREATE PROCEDURE dbo.usp_x ${b}\nAS\nBEGIN\nSET NOCOUNT ON;\n${g}\nEND;`;
const imlec = (s, son = 'DEALLOCATE cur;') => yordam(`DECLARE cur CURSOR ${s} FOR SELECT o.id FROM dbo.siparis AS o;\nOPEN cur;\nCLOSE cur;\n${son}`);
const T = (kol, ek = '') => `CREATE TABLE dbo.siparis (${kol})${ek};`;
// kural: [söylenen, susulan, lehçe]
const O = {
  existsStar: ['SELECT a.id FROM t AS a WHERE EXISTS (SELECT * FROM u WHERE u.id = a.id)', 'SELECT a.id FROM t AS a WHERE EXISTS (SELECT 1 FROM u WHERE u.id = a.id)'],
  inSubquery: ['SELECT a.id FROM t AS a WHERE a.id IN (SELECT u.id FROM u)', 'SELECT a.id FROM t AS a WHERE a.id IN (1, 2)'],
  notEqual: ['SELECT a.id FROM t AS a WHERE a.durum <> 3', 'SELECT a.id FROM t AS a WHERE a.durum = 3'],
  orWhere: ["SELECT a.id FROM t AS a WHERE a.durum = 3 OR a.tur = 'x'", 'SELECT a.id FROM t AS a WHERE a.durum = 3 OR a.durum = 4'],
  tableVarJoin: ['SELECT o.id FROM dbo.siparis AS o INNER JOIN @liste AS li ON li.id = o.id', 'SELECT li.id FROM @liste AS li'],
  corrSub: ['SELECT a.id, (SELECT MAX(u.gun) FROM u WHERE u.id = a.id) AS son FROM t AS a', 'SELECT a.id, (SELECT MAX(u.gun) FROM u) AS son FROM t AS a'],
  udfRow: ['SELECT dbo.kdv(o.tutar) AS k FROM dbo.siparis AS o', 'SELECT o.belge.value(1) AS k, ROUND(o.tutar, 2) AS r FROM dbo.siparis AS o'],
  manyJoins: ['SELECT a.id FROM t AS a' + Array.from({ length: 9 }, (_, i) => ` INNER JOIN u${i}x AS b${i} ON b${i}.id = a.id`).join(''), 'SELECT a.id FROM t AS a INNER JOIN u AS b1 ON b1.id = a.id'],
  aggDistinct: ['SELECT COUNT(DISTINCT a.musteri) AS n FROM t AS a', 'SELECT COUNT(a.musteri) AS n FROM t AS a'],
  antiJoin: ['SELECT a.id FROM t AS a LEFT JOIN u AS iu ON iu.id = a.id WHERE iu.id IS NULL', 'SELECT a.id FROM t AS a LEFT JOIN u AS iu ON iu.id = a.id WHERE a.gun IS NULL'],
  nestedView: ['CREATE VIEW dbo.g1 AS SELECT o.id FROM dbo.siparis AS o;\nGO\nCREATE VIEW dbo.g2 AS SELECT g.id FROM dbo.g1 AS g;', 'CREATE VIEW dbo.g1 AS SELECT o.id FROM dbo.siparis AS o;\nGO\nCREATE VIEW dbo.g2 AS SELECT g.id FROM dbo.kalem AS g;'],
  viewJoin: ['CREATE VIEW dbo.g1 AS SELECT o.id FROM dbo.siparis AS o;\nGO\nSELECT k.id FROM dbo.kalem AS k INNER JOIN dbo.g1 AS gr ON gr.id = k.id;', 'CREATE VIEW dbo.g1 AS SELECT o.id FROM dbo.siparis AS o;\nGO\nSELECT gr.id FROM dbo.g1 AS gr;'],
  fkNoIndex: [T('id int NOT NULL PRIMARY KEY, musteri_id int NOT NULL REFERENCES dbo.musteri (id)'), T('id int NOT NULL PRIMARY KEY, musteri_id int NOT NULL REFERENCES dbo.musteri (id)') + '\nCREATE INDEX ix ON dbo.siparis (musteri_id);'],
  manyIndexes: [T('id int NOT NULL') + Array.from({ length: 8 }, (_, i) => `\nCREATE INDEX i${i} ON dbo.siparis (s${i});`).join(''), T('id int NOT NULL') + '\nCREATE INDEX i1 ON dbo.siparis (s1);'],
  noClustered: [T('id int NOT NULL PRIMARY KEY NONCLUSTERED'), T('id int NOT NULL PRIMARY KEY CLUSTERED')],
  withRecompile: ['CREATE PROCEDURE dbo.usp_x WITH RECOMPILE AS SELECT o.id FROM dbo.siparis AS o', yordam('SELECT o.id FROM dbo.siparis AS o OPTION (RECOMPILE);')],
  cursorUsed: [imlec('LOCAL FAST_FORWARD'), yordam('SELECT o.id FROM dbo.siparis AS o;')],
  waitFor: ["WAITFOR DELAY '00:00:05'", "SELECT o.id FROM dbo.siparis AS o"],
  queryHint: ['SELECT o.id FROM dbo.siparis AS o WITH (INDEX(ix))', 'WITH s AS (SELECT o.id FROM dbo.siparis AS o) SELECT s.id FROM s OPTION (MAXRECURSION 0)'],
  selectInto: ['SELECT o.id INTO dbo.yedek FROM dbo.siparis AS o', 'SELECT o.id INTO #yedek FROM dbo.siparis AS o'],
  ddlDml: [yordam('INSERT INTO dbo.a (x) VALUES (1);\nCREATE TABLE #b (x int NOT NULL);'), yordam('CREATE TABLE #b (x int NOT NULL);\nINSERT INTO #b (x) VALUES (1);')],
  linkedServer: ['SELECT o.id FROM sunucu.satis.dbo.siparis AS o', 'SELECT o.id FROM dbo.siparis AS o'],
  paramChanged: [yordam('SET @a = ISNULL(@a, 1);\nSELECT o.id FROM dbo.siparis AS o WHERE o.id = @a;', '@a int'), yordam('DECLARE @b int = ISNULL(@a, 1);\nSELECT o.id FROM dbo.siparis AS o WHERE o.id = @b;', '@a int')],
  getdateTwice: [yordam('UPDATE dbo.a SET x = GETDATE() WHERE id = 1;\nUPDATE dbo.b SET x = GETDATE() WHERE id = 1;'), yordam('UPDATE dbo.a SET x = GETDATE() WHERE id = 1;')],
  noCount: ['CREATE PROCEDURE dbo.usp_x AS BEGIN SELECT o.id FROM dbo.siparis AS o; END', yordam('SELECT o.id FROM dbo.siparis AS o;')],
  noCompression: [T('id int NOT NULL'), T('id int NOT NULL', ' WITH (DATA_COMPRESSION = PAGE)')],
  fullText: ["SELECT o.id FROM dbo.siparis AS o WHERE CONTAINS(o.aciklama, 'kırık')", "SELECT o.id FROM dbo.siparis AS o WHERE o.aciklama LIKE 'kırık%'"],
  infoSchema: ['SELECT t.TABLE_NAME FROM INFORMATION_SCHEMA.TABLES AS t', 'SELECT t.name FROM sys.tables AS t'],
  isolationSet: ['SET TRANSACTION ISOLATION LEVEL SERIALIZABLE', 'SET NOCOUNT ON'],
  wideKey: [T('id uniqueidentifier NOT NULL PRIMARY KEY'), T('id int NOT NULL PRIMARY KEY, kod uniqueidentifier NOT NULL')],
  cursorStatic: [imlec('LOCAL STATIC'), imlec('LOCAL FAST_FORWARD')],
  rangeWritten: ['SELECT SUM(a.tutar) OVER (ORDER BY a.gun RANGE UNBOUNDED PRECEDING) AS y FROM t AS a', 'SELECT SUM(a.tutar) OVER (ORDER BY a.gun ROWS UNBOUNDED PRECEDING) AS y FROM t AS a'],
  indexOverlap: ['CREATE INDEX i1 ON dbo.siparis (gun);\nCREATE INDEX i2 ON dbo.siparis (gun, durum);', 'CREATE INDEX i1 ON dbo.siparis (gun);\nCREATE INDEX i2 ON dbo.siparis (durum, gun);'],
  noTryCatch: [yordam('UPDATE dbo.a SET x = 1 WHERE id = 1;'), yordam('BEGIN TRY\nUPDATE dbo.a SET x = 1 WHERE id = 1;\nEND TRY\nBEGIN CATCH\nTHROW;\nEND CATCH;')],
  noTran: [yordam('UPDATE dbo.a SET x = 1 WHERE id = 1;\nDELETE FROM dbo.b WHERE id = 1;'), yordam('UPDATE dbo.a SET x = 1 WHERE id = 1;\nDELETE FROM #b WHERE id = 1;')],
  xactAbort: [yordam('BEGIN TRANSACTION;\nUPDATE dbo.a SET x = 1 WHERE id = 1;\nCOMMIT;'), yordam('SET XACT_ABORT ON;\nBEGIN TRANSACTION;\nUPDATE dbo.a SET x = 1 WHERE id = 1;\nCOMMIT;')],
  moneyType: [T('tutar money NOT NULL'), T('tutar decimal(19, 4) NOT NULL')],
  variantType: [T('deger sql_variant NOT NULL'), T('deger int NOT NULL')],
  approxType: [T('oran float NOT NULL'), T('oran decimal(9, 4) NOT NULL')],
  longChar: [T('ad char(80) NOT NULL'), T('ulke char(2) NOT NULL')],
  shortVarchar: [T('durum varchar(1) NOT NULL'), T('durum varchar(10) NOT NULL')],
  nullNotWritten: [T('id int'), T('id int NULL')],
  unnamedConstraint: [T('id int NOT NULL, CHECK (id > 0)'), T('id int NOT NULL, CONSTRAINT ck CHECK (id > 0)')],
  indexKind: ['CREATE INDEX i1 ON dbo.siparis (gun)', 'CREATE NONCLUSTERED INDEX i1 ON dbo.siparis (gun)'],
  crossDb: ['SELECT o.id FROM satis.dbo.siparis AS o', 'SELECT o.id FROM dbo.siparis AS o'],
  insertExec: ['INSERT INTO dbo.a (x) EXEC dbo.usp_x', 'INSERT INTO dbo.a (x) VALUES (1)'],
  execString: ["EXEC ('SELECT 1')", "EXEC dbo.usp_x"],
  dynamicSql: [yordam("EXEC sys.sp_executesql N'SELECT 1 AS a';"), yordam('SELECT o.id FROM dbo.siparis AS o;')],
  noReturn: [yordam('SELECT o.id FROM dbo.siparis AS o;'), yordam('SELECT o.id FROM dbo.siparis AS o;\nRETURN 0;')],
  returnIgnored: ['EXEC dbo.usp_x', 'DECLARE @s int;\nEXEC @s = dbo.usp_x'],
  gotoUsed: [yordam('GOTO son;\nson:\nRETURN 0;'), yordam('RETURN 0;')],
  tempCollation: ['CREATE TABLE #a (ad varchar(20) NOT NULL)', 'CREATE TABLE #a (ad varchar(20) COLLATE DATABASE_DEFAULT NOT NULL)'],
  ownCollation: [T('ad varchar(20) COLLATE Latin1_General_BIN NOT NULL'), T('ad varchar(20) NOT NULL')],
  notForRepl: [T('id int IDENTITY(1, 1) NOT FOR REPLICATION NOT NULL'), T('id int IDENTITY(1, 1) NOT NULL')],
  sameColType: [T('musteri_kodu varchar(10) NOT NULL') + '\nCREATE TABLE dbo.musteri (musteri_kodu int NOT NULL);', T('musteri_kodu int NOT NULL') + '\nCREATE TABLE dbo.musteri (musteri_kodu int NOT NULL);'],
  onlyIdentity: [T('id int IDENTITY(1, 1) NOT NULL PRIMARY KEY, kod varchar(20) NOT NULL'), T('id int IDENTITY(1, 1) NOT NULL PRIMARY KEY, kod varchar(20) NOT NULL UNIQUE')],
  pkUpdate: [T('id int NOT NULL PRIMARY KEY, x int NULL') + '\nUPDATE dbo.siparis SET id = 2 WHERE id = 1;', T('id int NOT NULL PRIMARY KEY, x int NULL') + '\nUPDATE dbo.siparis SET x = 2 WHERE id = 1;'],
  printUsed: ["PRINT 'a'", 'SELECT o.id FROM dbo.siparis AS o'],
  objectProperty: ["SELECT OBJECTPROPERTY(1, 'IsTable') AS a", 'SELECT OBJECT_ID(1) AS a'],
  starAny: ['SELECT * FROM t AS a', 'SELECT a.id FROM (SELECT * FROM t) AS a'],
  oneRowGuess: ['SELECT a.id, (SELECT u.gun FROM u WHERE u.id = a.id) AS g FROM t AS a', 'SELECT a.id, (SELECT MAX(u.gun) FROM u WHERE u.id = a.id) AS g FROM t AS a'],
  cursorNotFreed: [imlec('LOCAL FAST_FORWARD', 'RETURN 0;'), imlec('LOCAL FAST_FORWARD')],
  cursorTwice: [yordam('DECLARE cur CURSOR LOCAL FOR SELECT o.id FROM dbo.a AS o;\nDECLARE cur CURSOR LOCAL FOR SELECT o.id FROM dbo.b AS o;'), yordam('DECLARE cur CURSOR LOCAL FOR SELECT o.id FROM dbo.a AS o;\nDECLARE cur2 CURSOR LOCAL FOR SELECT o.id FROM dbo.b AS o;')],
  dateSetting: ['SET DATEFIRST 1', 'SET NOCOUNT ON'],
  noSchema: ['SELECT o.id FROM siparis AS o', 'WITH s AS (SELECT o.id FROM dbo.siparis AS o) SELECT s.id FROM s'],
  fnPrefix: ['CREATE FUNCTION dbo.fn_kdv(@a int) RETURNS int AS BEGIN RETURN @a; END', 'CREATE FUNCTION dbo.kdv(@a int) RETURNS int AS BEGIN RETURN @a; END'],
  typePrefix: ['SELECT o.id FROM dbo.tblSiparis AS o', 'SELECT o.id FROM dbo.tablet AS o'],
  shortAlias: ['SELECT o.id FROM dbo.siparis AS o', 'SELECT sp.id FROM dbo.siparis AS sp'],
  noAlias: ['SELECT siparis.id FROM siparis INNER JOIN kalem ON kalem.id = siparis.id', 'SELECT siparis.id FROM siparis'],
  shortVar: ['DECLARE @x int = 1;\nSELECT @x AS a', 'DECLARE @adet int = 1;\nSELECT @adet AS a'],
  reservedName: ['SELECT o.id FROM dbo.[Order] AS o', 'SELECT o.id FROM dbo.[Siparis] AS o'],
  spaceName: ['SELECT o.[sipariş no] FROM dbo.siparis AS o', 'SELECT o.[siparis_no] FROM dbo.siparis AS o'],
  digitName: ['SELECT o.id FROM dbo.satis2024 AS o', 'SELECT o.id FROM dbo.satis AS o'],
  varCase: ['DECLARE @Adet int = 1;\nSELECT @adet AS a', 'DECLARE @adet int = 1;\nSELECT @adet AS a'],
  longColName: ['SELECT dbo.siparis.id FROM dbo.siparis', 'SELECT siparis.id FROM dbo.siparis'],
  ordinalParam: ["EXEC dbo.usp_x 1, 'a'", "EXEC dbo.usp_x @a = 1, @b = 'a'"],
  aliasEquals: ['SELECT no = o.id FROM dbo.siparis AS o', 'SELECT o.id AS no FROM dbo.siparis AS o'],
  strAlias: ["SELECT o.id AS 'no' FROM dbo.siparis AS o", 'SELECT o.id AS [no] FROM dbo.siparis AS o'],
  colNoName: ['SELECT a.id, a.x + 1 FROM t AS a', 'SELECT a.id, a.x + 1 AS y FROM t AS a'],
  selfAlias: ['SELECT a.id AS id FROM t AS a', 'SELECT a.id AS no FROM t AS a'],
  aliasNoAs: ['SELECT a.id no FROM t a', 'SELECT a.id AS no FROM t AS a'],
  keywordCase: ['select o.id FROM dbo.siparis AS o', 'SELECT o.id FROM dbo.siparis AS o'],
  semicolon: ['SELECT o.id FROM dbo.siparis AS o\nSELECT o.id FROM dbo.kalem AS o;', 'SELECT o.id FROM dbo.siparis AS o;\nSELECT o.id FROM dbo.kalem AS o;'],
  neqForm: ['SELECT a.id FROM t AS a WHERE a.x != 1', 'SELECT a.id FROM t AS a WHERE a.x <> 1'],
  topParen: ['SELECT TOP 5 o.id FROM dbo.siparis AS o ORDER BY o.id', 'SELECT TOP (5) o.id FROM dbo.siparis AS o ORDER BY o.id'],
  noBegin: ['IF 1 = 1\n  SELECT o.id FROM dbo.siparis AS o;', 'IF 1 = 1\nBEGIN\n  SELECT o.id FROM dbo.siparis AS o;\nEND;'],
  procNoBegin: ['CREATE PROCEDURE dbo.usp_x AS SELECT o.id FROM dbo.siparis AS o', yordam('SELECT o.id FROM dbo.siparis AS o;')],
  commaJoin: ['SELECT a.id FROM t AS a, u AS b WHERE b.id = a.id', 'SELECT a.id FROM t AS a INNER JOIN u AS b ON b.id = a.id'],
  rightJoin: ['SELECT a.id FROM t AS a RIGHT JOIN u AS b ON b.id = a.id', 'SELECT a.id FROM t AS a LEFT JOIN u AS b ON b.id = a.id'],
  caseNoElse: ["SELECT CASE WHEN a.x = 1 THEN 'e' END AS d FROM t AS a", "SELECT CASE WHEN a.x = 1 THEN 'e' ELSE 'h' END AS d FROM t AS a"],
  elseNull: ["SELECT CASE WHEN a.x = 1 THEN 'e' ELSE NULL END AS d FROM t AS a", "SELECT CASE WHEN a.x = 1 THEN 'e' ELSE 'h' END AS d FROM t AS a"],
  nestedCase: ['SELECT CASE WHEN a.x = 1 THEN 1 ELSE CASE WHEN a.y = 1 THEN 2 ELSE 3 END END AS d FROM t AS a', 'SELECT CASE WHEN a.x = 1 THEN 1 WHEN a.y = 1 THEN 2 ELSE 3 END AS d FROM t AS a'],
  caseCoalesce: ['SELECT CASE WHEN a.x IS NULL THEN 0 ELSE a.x END AS d FROM t AS a', 'SELECT CASE WHEN a.x IS NULL THEN 0 ELSE a.y END AS d FROM t AS a'],
  castMix: ['SELECT CAST(o.x AS int) AS a, CONVERT(int, o.y) AS b FROM dbo.siparis AS o', 'SELECT CAST(o.x AS int) AS a, CAST(o.y AS int) AS b FROM dbo.siparis AS o'],
  nullFnMix: ['SELECT ISNULL(o.x, 0) AS a, COALESCE(o.y, 0) AS b FROM dbo.siparis AS o', 'SELECT COALESCE(o.x, 0) AS a, COALESCE(o.y, 0) AS b FROM dbo.siparis AS o'],
  usingJoin: ['SELECT a.id FROM t AS a INNER JOIN u AS b USING (id)', 'SELECT a.id FROM t AS a INNER JOIN u AS b ON b.id = a.id', 'postgres'],
  distinctParen: ['SELECT DISTINCT (a.id), a.x FROM t AS a', 'SELECT DISTINCT a.id, a.x FROM t AS a'],
  joinSubquery: ['SELECT a.id FROM t AS a INNER JOIN (\nSELECT u.id\nFROM u\nWHERE u.x = 1\nGROUP BY u.id\n) AS b ON b.id = a.id', 'SELECT a.id FROM t AS a INNER JOIN (SELECT u.id FROM u) AS b ON b.id = a.id'],
  cursorOld: [yordam('DECLARE cur INSENSITIVE CURSOR FOR SELECT o.id FROM dbo.siparis AS o;'), imlec('LOCAL STATIC')],
  cursorScope: [imlec(''), imlec('LOCAL')],
  trailingSpace: ['SELECT a.id  \nFROM t AS a', 'SELECT a.id\nFROM t AS a'],
  tabMix: ['SELECT a.id,\n\ta.x,\n    a.y\nFROM t AS a', 'SELECT a.id,\n    a.x,\n    a.y\nFROM t AS a'],
  longLine: [`SELECT a.id FROM t AS a WHERE a.x = '${'x'.repeat(150)}'`, 'SELECT a.id FROM t AS a'],
  commaPlace: ['SELECT a.id\n  , a.x,\n  a.y,\n  a.z,\n  a.w\nFROM t AS a', 'SELECT a.id,\n  a.x,\n  a.y,\n  a.z\nFROM t AS a'],
  emptyStatement: ['SELECT a.id FROM t AS a;;', 'SELECT a.id FROM t AS a;'],
  blankLines: ['SELECT a.id\n\n\n\nFROM t AS a', 'SELECT a.id\n\nFROM t AS a'],
};
const LEHCE = k => (O[k][2] || 'tsql');
const ek = (sql, dialect, ayar = { ek: true }) => run(sql, { dialect, config: ayar }).findings.filter(f => f.ek);

test('Her ekip kuralının iki örneği, iki dilde adı ve metni var', () => {
  assert.deepEqual(Object.keys(EK).filter(k => !O[k]), []); assert.deepEqual(Object.keys(O).filter(k => !EK[k]), []);
  for (const [k, m] of Object.entries(EK)) {
    assert.ok(EK_GRUP.includes(m[0]) && m.length === 8 && m.every(x => x && typeof x === 'string'), k);
    for (const d of ['tr', 'en']) { const t = findingText({ rule: k, params: { n: 3, lines: [1, 2, 3], x: 'abc' } }, d); assert.ok(t.title.includes('3') && t.why && t.fix, k); assert.notEqual(ruleLabel(k, d), k); }
    assert.ok(!/[çğışöüİ]/i.test(m.slice(5).join(' ').replace(/[“”]/g, '')), `${k}: İngilizce metinde Türkçe harf`);
  }
});
for (const k of Object.keys(O)) test(`Ekip kuralı ${k}: bulur ve susar`, () => {
  assert.ok(ek(O[k][0], LEHCE(k)).some(f => f.rule === k), 'söylenmedi'); assert.ok(!ek(O[k][1], LEHCE(k)).some(f => f.rule === k), 'temiz örnekte söylendi');
});
test('Kapalıyken hiçbiri çıkmaz; açıkken puan, sayı ve asıl bulgular değişmez', () => {
  for (const k of Object.keys(O)) for (const sql of O[k].slice(0, 2)) {
    const a = run(sql, { dialect: LEHCE(k) }), b = run(sql, { dialect: LEHCE(k), config: { ek: true } });
    assert.equal(a.findings.filter(f => f.ek).length, 0); assert.deepEqual(a.findings.map(f => f.rule + f.line), b.findings.filter(f => !f.ek).map(f => f.rule + f.line)); assert.deepEqual(a.stats, b.stats);
    JSON.stringify(serialize(b));
  }
});
test('Tek bir kural ya da grup açılabilir, kapatılabilir; ayar iki dilde', () => {
  const s = O.keywordCase[0] + ' WHERE o.x != 1';
  assert.deepEqual(ek(s, 'tsql', { ek: ['neqForm'] }).map(f => f.rule), ['neqForm']); assert.deepEqual(ek(s, 'tsql', { kurallar: { neqForm: 'acik' } }).map(f => f.rule), ['neqForm']);
  assert.ok(ek(s, 'tsql', { extra: ['style'] }).every(f => f.ek === 'bicim')); assert.ok(!ek(s, 'tsql', { ek: true, kurallar: { neqForm: 'kapali' } }).some(f => f.rule === 'neqForm'));
  assert.equal(ekAcik(parseConfig('{"ek": "hepsi"}')).size, Object.keys(EK).length); assert.equal(ekAcik(parseConfig('{}')).size, 0);
  assert.equal(ek('-- sorgu-haritasi: dosyada yoksay neqForm\n' + s, 'tsql', { ek: ['neqForm'] }).length, 0);
});
test('Düzeltme uygulanınca kural susar, sütunlar ve asıl bulgular aynı kalır, ikinci uygulama bir şey değiştirmez', () => {
  const ad = r => r.nodes && [...r.nodes.values()].filter(n => n.kind === 'result').map(n => n.order.length).join(); let n = 0;
  for (const k of Object.keys(O)) {
    const d = LEHCE(k), f = ek(O[k][0], d).filter(x => x.rule === k && x.params.fix); if (!f.length) continue; n++;
    const y = applyFixes(O[k][0], f, { dialect: d }); assert.ok(y.applied, `${k}: uygulanmadı`);
    const a = run(O[k][0], { dialect: d }), b = run(y.sql, { dialect: d, config: { ek: [k] } });
    assert.ok(!b.findings.some(x => x.rule === k), `${k}: ${y.sql}`); assert.equal(ad(a), ad(b), k); assert.ok(b.issues.length <= a.issues.length, k);
  }
  assert.ok(n >= 15, `düzeltmesi olan kural: ${n}`);
});
test('Kırk yerde çıkan kural tek bulgudur, düzeltmesi hepsini değiştirir', () => {
  const sql = Array.from({ length: 40 }, (_, i) => `select o.id from dbo.siparis as o where o.id = ${i};`).join('\n'), f = ek(sql, 'tsql', { ek: ['keywordCase'] });
  assert.equal(f.length, 1); assert.equal(f[0].params.n, 160); assert.equal(f[0].params.lines.length, 12); assert.equal(f[0].params.more, 28);
  assert.ok(!/select|from|where/.test(applyFixes(sql, f, { dialect: 'tsql' }).sql));
});
test('Metin sabitinin ve yorumun içi değiştirilmez', () => {
  const sql = "SELECT 'select  \n !=' AS a, -- select !=  \n o.id FROM dbo.siparis AS o where o.x != 1;", y = applyFixes(sql, ek(sql, 'tsql'), { dialect: 'tsql' }).sql;
  assert.ok(y.includes("'select  \n !='") && y.includes('-- select !=') && y.includes('WHERE o.x <> 1'), y);
});
