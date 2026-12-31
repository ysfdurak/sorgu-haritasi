// Yaygın, açık kaynak bir T-SQL denetim aracının kendi test dosyaları çalıştırılınca kaçırdığımız ya da yanlış söylediğimiz yerler (1 Ocak 2027).
// Örnekler bizimdir; susma örnekleri 1.892 gerçek dosyada çıkan boşuna uyarılardan gelir.
import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';
import { findingText } from '../web/js/i18n.js';
const bul = (sql, kural, dialect = 'tsql') => run(sql, { dialect }).findings.filter(f => f.rule === kural);
const P = (g, p = '@ad nvarchar(50), @sema sysname') => `CREATE PROCEDURE dbo.usp_ara ${p}\nAS\nBEGIN\n  SET NOCOUNT ON;\n  DECLARE @sql nvarchar(max), @ara nvarchar(max);\n  ${g}\nEND`;
const metin = (l, d) => l.map(f => findingText(f, d)).forEach(m => assert.ok(!/undefined|\$\{/.test(m.title + m.why + m.fix), JSON.stringify(m)));

test('parametre çalıştırılan metne hangi yoldan girerse girsin söylenir', () => {
  const S = "N'SELECT a FROM dbo.t WHERE ad = '''";
  for (const g of [`SET @sql = ${S} + @ad + ''''; EXEC sp_executesql @sql;`, `SET @sql = ${S} + UPPER(LTRIM(@ad)) + ''''; EXEC sys.sp_executesql @stmt = @sql;`, `SELECT @sql = CONCAT(${S}, @ad, ''''); EXEC [sys].[sp_executesql] @stmt = @sql;`,
    `SET @ara = CONCAT_WS(N' ', ${S}, @ad, ''''); SET @sql = @ara; EXEC (@sql);`, `SET @sql = N''; SET @sql += ${S} + ISNULL(@ad, '') + ''''; EXEC sp_executesql @sql;`, `DECLARE @q nvarchar(max) = ${S} + @ad + ''''; EXEC sp_executesql @q;`,
    `EXEC (${S} + @ad + '''');`, `SET @sql = REPLACE(@sql, '__s__', 'ORDER BY ' + @ad); EXEC (@sql);`, `SET @sql = (SELECT 'EXEC dbo.x ' + @ad + ', ' + t.ad FROM dbo.t t FOR XML PATH('')); EXEC (@sql);`]) {
    const l = bul(P(g), 'sqlInjection'); assert.equal(l.length, 1, g); assert.match(l[0].params.v, /@ad/); metin(l, 'tr'); metin(l, 'en');
  }
  assert.equal(bul(P(`SET @sql = ${S} + @ad + ''' AND s = ' + @sema; EXEC (@sql);`), 'sqlInjection')[0].params.v, '@ad, @sema');
});
test('temizlenen, yalnız koşulda geçen ya da çalıştırılmayan parametre söylenmez', () => {
  for (const g of ["SET @sql = N'SELECT a FROM ' + QUOTENAME(@sema) + N'.t WHERE ad = @p'; EXEC sp_executesql @sql, N'@p nvarchar(50)', @p = @ad;", "SET @sql = N'SELECT a FROM dbo.t WHERE ad = ' + QUOTENAME(@ad, ''''); EXEC (@sql);",
    "SET @sql = N'SELECT a FROM dbo.t WHERE ad = ''' + REPLACE(@ad, '''', '''''') + ''''; EXEC (@sql);", "SET @sql = N'SELECT a FROM dbo.t' + CASE WHEN @ad IS NOT NULL THEN N' WHERE ad = @p' ELSE N'' END; EXEC sp_executesql @sql, N'@p nvarchar(50)', @p = @ad;",
    "SET @sql = N'SELECT TOP ' + CAST(CAST(@ad AS int) AS varchar(9)) + ' a FROM dbo.t'; EXEC (@sql);", "SET @sql = N'SELECT 1 AS a'; EXEC (@sql); PRINT N'where ' + @ad;", "SET @sql = N'SELECT a FROM dbo.t WHERE n = ' + STR(LEN(@ad)); EXEC (@sql);"]) assert.equal(bul(P(g), 'sqlInjection').length, 0, g);
  assert.equal(bul(P("SET @komut = @komut + N' WHERE 1 = 1'; EXEC (@komut);", '@komut nvarchar(max)'), 'sqlInjection').length, 0);
});
test('koda yazılmış parola: değişkene atanan da', () => {
  for (const g of ["DECLARE @Password nvarchar(100) = 'GizliAnahtar123';", "DECLARE @ApiKey varchar(99); SET @ApiKey = 'sk-1234567890';"]) assert.equal(bul(g, 'hardPassword').length, 1, g);
  for (const g of ["DECLARE @Password nvarchar(100) = '';", "DECLARE @Password nvarchar(100) = 'your-password-1';", "SET @PasswordMesaji = 'En az 8 karakter';", "IF @Password = 'abc12345' PRINT 1;", "SET @Parola = '$(Parola1)';"]) assert.equal(bul(g, 'hardPassword').length, 0, g);
});
test('kendisiyle karşılaştırılan ve kendisine atanan değişken, çift NOT', () => {
  const a = bul('DECLARE @x int = 5;\nIF @x = @x PRINT 1;', 'selfCompare'); assert.equal(a.length, 1); metin(a, 'tr'); metin(a, 'en');
  const k = (sql, d = 'tsql') => bul(sql, 'noEffect', d).map(f => f.params.kind).join();
  assert.equal(k('DECLARE @x int = 5;\nSET @x = @x;'), 'assign'); assert.equal(k('IF NOT NOT @a = 1 PRINT 1;'), 'not');
  for (const s of ['SET @x = @x + 1;', 'SET @x = @x ^ @y;', "SET @x = @x.query('/a');", 'SELECT @x = @x, @y = 1;', 'EXEC dbo.p @x = @x;']) assert.equal(k(s) + bul(s, 'selfCompare').length, '0', s);
});
test('geçici tabloda yabancı anahtar kurulmaz', () => {
  const l = bul('CREATE TABLE #s (id int REFERENCES #a (id));', 'noEffect'); assert.deepEqual(l.map(f => f.params.kind + f.sev), ['fkinfo']); metin(l, 'tr'); metin(l, 'en');
  assert.equal(bul('CREATE TABLE dbo.s (id int PRIMARY KEY REFERENCES dbo.a (id));', 'noEffect').length, 0);
});
test('geçici tabloda adlı kısıt: aynı anda ikinci oturum hata alır', () => {
  const l = bul(P('CREATE TABLE #s (id int NOT NULL, CONSTRAINT PK_s PRIMARY KEY (id));'), 'tempConstraint'); assert.equal(l.length, 1); assert.deepEqual(l[0].params, { table: '#s', name: 'PK_s' }); metin(l, 'tr'); metin(l, 'en');
  assert.equal(bul('ALTER TABLE #s ADD CONSTRAINT PK_s PRIMARY KEY (id);', 'tempConstraint').length, 1);
  for (const s of ['CREATE TABLE #s (id int NOT NULL PRIMARY KEY);', 'CREATE TABLE dbo.s (id int CONSTRAINT PK_s PRIMARY KEY);', 'CREATE TABLE #s (id int CONSTRAINT FK_s FOREIGN KEY REFERENCES #a (id));', 'CREATE TABLE #s (id int);\nALTER TABLE dbo.x ADD CONSTRAINT c CHECK (a > 0);']) assert.equal(bul(s, 'tempConstraint').length, 0, s);
});
test('zayıf özet ve yordam içinde kapatılan ayar bilgi düzeyinde', () => {
  assert.deepEqual(bul("SELECT HASHBYTES('MD5', t.a) AS h FROM dbo.t t;", 'weakHash').map(f => f.sev), ['info']); assert.equal(bul("SELECT HASHBYTES('SHA2_256', t.a) AS h FROM dbo.t t;", 'weakHash').length, 0);
  const l = bul(P('SET ANSI_WARNINGS OFF; SET NUMERIC_ROUNDABORT ON; SET CONCAT_NULL_YIELDS_NULL OFF;'), 'settingOff'); assert.deepEqual(l.map(f => f.params.name + f.params.to + f.sev), ['ANSI_WARNINGSOFFinfo', 'NUMERIC_ROUNDABORTONinfo', 'CONCAT_NULL_YIELDS_NULLOFFinfo']); metin(l, 'tr'); metin(l, 'en');
  assert.equal(bul(P('SET ANSI_WARNINGS ON; SET NUMERIC_ROUNDABORT OFF;'), 'settingOff').length, 0);
});
test('EXISTS (SELECT COUNT(*) …) hep doğru', () => {
  const l = bul('IF EXISTS (SELECT COUNT(*) FROM dbo.t t WHERE t.a = 1) PRINT 1;', 'existsAggregate'); assert.deepEqual(l.map(f => f.sev), ['high']); metin(l, 'tr'); metin(l, 'en');
  assert.equal(bul('IF NOT EXISTS (SELECT MAX(t.a) AS m FROM dbo.t t) PRINT 1;', 'existsAggregate')[0].params.not, true);
  assert.equal(bul('SELECT m.id FROM m WHERE EXISTS (SELECT COUNT(*) FROM s WHERE s.mid = m.id)', 'existsAggregate', 'postgres').length + bul('SELECT m.id FROM m WHERE EXISTS (SELECT COUNT(*) FROM s WHERE s.mid = m.id)', 'existsAggregate').length, 2);
  for (const s of ['IF EXISTS (SELECT COUNT(*) FROM dbo.t t GROUP BY t.a HAVING COUNT(*) > 1) PRINT 1;', 'IF EXISTS (SELECT COUNT(*) FROM dbo.t t HAVING COUNT(*) > 1) PRINT 1;', 'IF EXISTS (SELECT 1 FROM dbo.t t) PRINT 1;', 'SELECT m.id FROM m WHERE EXISTS (SELECT COUNT(*) FROM s WHERE s.mid = m.id GROUP BY s.b)']) assert.equal(bul(s, 'existsAggregate').length + bul(s, 'existsAggregate', 'postgres').length, 0, s);
});
test('hesap içindeki sütun; şeması yalnız FROM’da yazılı UPDATE hedefi', () => {
  const n = s => bul(`SELECT t.id FROM dbo.t t WHERE ${s};`, 'nonSargable').map(f => f.sev + f.params.fn).join();
  assert.equal(n('t.tutar * 500 > 5000'), 'info*'); assert.equal(n('@x < t.tutar - 10'), 'info-'); metin(bul('SELECT t.id FROM dbo.t t WHERE t.tutar * 500 > 5000;', 'nonSargable'), 'tr'); metin(bul('SELECT t.id FROM dbo.t t WHERE t.tutar * 500 > 5000;', 'nonSargable'), 'en');
  for (const s of ['t.tutar > 5000 / 500', 't.a * t.b > 100', 't.tutar + 0 = 5', 't.no % 2 = 0', 't.a * 2 = t.b', 't.a * 2 <> 4']) assert.equal(n(s), '', s);
  const u = 'SET ad = b.ad FROM dbo.uye d INNER JOIN dbo.yeni b ON b.id = d.id;';
  for (const h of ['uye', 'dbo.uye', 'd']) assert.equal(bul(`UPDATE ${h} ${u}`, 'cartesianComma').length, 0, h);
  assert.equal(bul('UPDATE uye SET ad = b.ad FROM dbo.yeni b WHERE b.a = 1;', 'cartesianComma').length, 1);
});
