// Parça parça kurulan dinamik SQL (web/js/dinamik.js). Asıl denetim rastgele yordamlardır: küçük bir yorumlayıcı metni gerçekten
// çalıştırır, programın çalıştırmadan kurduğu metin onunla karşılaştırılır.
import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';
import { tokenize } from '../web/js/lexer.js';
import { dynamicModel } from '../web/js/dinamik.js';
import { runProject } from '../web/js/project.js';
import { traceBack } from '../web/js/zincir.js';

const oku = sql => run(sql, { dialect: 'tsql' });
const kurulan = r => r.statements.filter(s => s.assembled);
const tablolar = r => [...r.nodes.values()].filter(n => n.kind === 'table').map(n => n.name);
const kod = r => r.issues.map(i => i.code);

test('parçalar: +=, QUOTENAME, CONCAT, REPLACE, CASE, CHAR; bilinmeyen ad uydurulmaz, işaretlenir', () => {
  const r = oku(`CREATE PROC dbo.p @t sysname, @kosul nvarchar(200), @yil int AS
DECLARE @sql nvarchar(max) = N'SELECT s.Ad, SUM(d.Tutar) AS Toplam FROM dbo.Satis s JOIN ' + QUOTENAME(@t) + N' d ON d.SatisID = s.ID';
SET @sql += CONCAT(N' WHERE s.Yil = ', @yil, CHAR(13), CHAR(10));
SET @sql = REPLACE(@sql, 's.Yil', 's.MaliYil');
SET @sql = @sql + CASE WHEN @yil > 2000 THEN N' AND s.Durum = 1' ELSE N'' END + N' GROUP BY s.Ad ' + @kosul;
EXEC sys.sp_executesql @stmt = @sql;`);
  const [s] = kurulan(r); assert.equal(s.kind, 'select'); assert.equal(s.assembled.full, false);
  assert.deepEqual(tablolar(r).sort(), ['dbo.Satis', '{@t}']);
  const sut = [...[...r.nodes.values()].find(n => n.name === 'dbo.Satis').order].join(' ');
  assert.match(sut, /maliyil/); assert.doesNotMatch(sut, /(^|:| )yil/);
  const b = r.issues.find(i => i.code === 'dynamicBuilt'); assert.equal(b.line, 6); assert.equal(b.extra, '@t, @kosul');
});

test('bilinmeyen kısım varken "WHERE yok" gibi bulgu verilmez; tamamı biliniyorsa verilir', () => {
  const eksik = oku(`CREATE PROC p @w nvarchar(99) AS DECLARE @s nvarchar(max) = 'DELETE FROM dbo.Log '; SET @s += @w; EXEC(@s);`);
  assert.ok(!eksik.findings.some(f => f.rule === 'noWhere')); assert.ok(kod(eksik).includes('dynamicBuilt'));
  const tam = oku(`DECLARE @s nvarchar(max) = 'DELETE FROM '; SET @s += 'dbo.Log'; EXEC(@s);`);
  assert.equal(kurulan(tam)[0].assembled.full, true); assert.ok(tam.findings.some(f => f.sev === 'high'), JSON.stringify(tam.findings)); assert.ok(!kod(tam).includes('dynamicBuilt'));
});

test('IF dalları: iki daldaki tablo da haritaya girer', () => {
  const r = oku(`CREATE PROC p @a int AS DECLARE @s nvarchar(max);
IF @a = 1 BEGIN SET @s = N'SELECT x FROM dbo.Gunluk' END ELSE BEGIN SET @s = N'SELECT x FROM dbo.Arsiv' END
EXEC(@s);`);
  assert.deepEqual(tablolar(r).sort(), ['dbo.Arsiv', 'dbo.Gunluk']); assert.ok(kurulan(r).every(s => s.assembled.full), 'her dal kendi başına tam bir sorgudur');
  const ek = oku(`CREATE PROC p @a int AS DECLARE @s nvarchar(max) = N'DELETE FROM dbo.Log'; IF @a = 1 SET @s += N' WHERE x = 1'; EXEC(@s);`);
  assert.ok(kurulan(ek)[0].assembled.cond); assert.ok(!ek.findings.length); assert.equal(ek.issues.find(i => i.code === 'dynamicBuilt').extra, 'IF');
  const yeni = oku(`CREATE PROC p @a int AS DECLARE @s nvarchar(max) = N'SELECT 1'; IF @a = 1 SET @s += N' WHERE x = 1'; SET @s = N'SELECT y FROM dbo.T'; EXEC(@s);`);
  assert.ok(kurulan(yeni)[0].assembled.full, 'koşulsuz yeni atama öncekini siler');
});

test('EXEC\'in kendi dalı: öteki dalın metni karışmaz', () => {
  const r = oku(`CREATE PROC p @a int AS DECLARE @s nvarchar(max);
IF @a = 1 BEGIN SET @s = N'SELECT x FROM dbo.Bir'; EXEC(@s); END ELSE BEGIN SET @s = N'SELECT x FROM dbo.Iki'; EXEC(@s); END`);
  assert.deepEqual(kurulan(r).map(s => [...r.nodes.values()].find(n => n.stmt === s.index && n.kind === 'table').name), ['dbo.Bir', 'dbo.Iki']);
});

test('INSERT … EXEC (@sql): hedefin kaynağı kurulan sorgudur', () => {
  const r = oku(`DECLARE @s nvarchar(max) = N'SELECT Ad, Tutar '; SET @s += N'FROM dbo.Satis'; INSERT INTO dbo.Sonuc (Ad, Tutar) EXEC (@s);`);
  const s = r.statements.find(x => x.kind === 'insert'); assert.equal(s.dynamic, true); assert.ok(tablolar(r).includes('dbo.Satis'));
  const c = [...r.cols.values()].find(c => c.name === 'Tutar' && r.nodes.get(c.node).kind === 'target'); assert.ok(c.deps.length);
});

test('sıradan yordam çağrısı dinamik SQL sayılmaz; metni görünmeyen EXEC söylenir', () => {
  assert.ok(!kod(oku(`DECLARE @rc int; EXEC @rc = msdb.dbo.sp_add_job @job_name = N'x';`)).includes('dynamicSql'));
  for (const s of [`EXEC(@s)`, `EXEC sys.sp_executesql @s`, `EXEC @rc = db.sys.sp_executesql @s`]) assert.ok(kod(oku('CREATE PROC p @s nvarchar(max) AS DECLARE @rc int; ' + s)).includes('dynamicSql'), s);
  const y = oku(`CREATE PROC p @d sysname AS DECLARE @c nvarchar(300) = QUOTENAME(@d) + N'.sys.sp_executesql', @s nvarchar(max) = N'SELECT name '; SET @s += N'FROM sys.tables'; EXEC @c @s;`);
  assert.ok(tablolar(y).includes('sys.tables'));
});

test('konum: kurulan sorgudaki tablo ve bulgu, metnin yazıldığı satırı gösterir', () => {
  const sql = `DECLARE @s nvarchar(max);\nSET @s = N'SELECT *\n  FROM dbo.A a\n  JOIN dbo.B b ON b.x = ''q''';\nSET @s += N'\n  JOIN dbo.C c ON c.y = b.y';\nEXEC(@s);`;
  const r = oku(sql), n = ad => [...r.nodes.values()].find(x => x.name === ad);
  assert.equal(n('dbo.A').line, 3); assert.equal(n('dbo.B').line, 4); assert.equal(n('dbo.C').line, 6);
  for (const a of ['dbo.A', 'dbo.B', 'dbo.C']) assert.ok(sql.slice(n(a).s).startsWith(a), a);
});

// ---------- Rastgele yordam: gerçek değer ile karşılaştırma ----------
function rastgele(tohum) { let x = tohum; return n => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor(x / 2147483648 * n); }; }
const q = s => "N'" + s.replace(/'/g, "''") + "'";
function yordam(tohum) {
  const R = rastgele(tohum), env = { s: null, a: null, b: null }, L = ['DECLARE @s nvarchar(max), @a nvarchar(max), @b nvarchar(max);'], ad = () => ['dbo.Satis', 'x', "o'k", '[Stok Kart]', ' AND ', 'CASE WHEN 1=1 THEN 2 END', '@@T@@'][R(7)] + R(100);
  const terim = d => { switch (R(d > 2 ? 2 : 9)) {
    case 0: case 1: { const v = ad(); return [q(v), v]; }
    case 2: { const w = ['s', 'a', 'b'][R(3)]; return env[w] == null ? [q('z'), 'z'] : ['@' + w, env[w]]; }
    case 3: { const v = 'T' + R(50); return [`QUOTENAME(${q(v)})`, `[${v}]`]; }
    case 4: { const [k, v] = ifade(d + 1); return [`CAST(${k} AS nvarchar(max))`, v]; }
    case 5: { const [k, v] = ifade(d + 1), [k2, v2] = terim(d + 1); return [`CONCAT(${k}, ${k2})`, v + v2]; }
    case 6: { const [k, v] = ifade(d + 1); return [`(${k})`, v]; }
    case 7: { const [k, v] = ifade(d + 1), y = 'R' + R(9); return [`REPLACE(${k}, '@@T@@', ${q(y)})`, v.split('@@T@@').join(y)]; }
    default: return ['CHAR(10)', '\n'];
  } };
  const ifade = d => { const p = Array.from({ length: 1 + R(3) }, () => terim(d)); return [p.map(x => x[0]).join(' + '), p.map(x => x[1]).join('')]; };
  for (let i = 0, n = 3 + R(9); i < n; i++) {
    const w = ['s', 's', 'a', 'b'][R(4)], [k, v] = ifade(0);
    if (env[w] != null && R(2)) { if (R(2)) L.push(`SET @${w} += ${k};`); else L.push(`SET @${w} = @${w} + ${k}`); env[w] += v; } else { L.push(`${R(3) ? 'SET' : 'SELECT'} @${w} = ${k};`); env[w] = v; }
    if (!R(4)) L.push(`IF 1 = 2 PRINT 'a, b';`, `UPDATE dbo.t SET c = ${q('SET @s = 1')} WHERE d = @a;`);
  }
  if (env.s == null) { L.push(`SET @s = N'son';`); env.s = 'son'; }
  L.push('EXEC (@s);'); return [L.join('\n'), env.s];
}
test('2.000 rastgele yordam: kurulan metin, gerçekten çalıştırılınca çıkan metnin aynısı', () => {
  let n = 0;
  for (let t = 1; t <= 2000; t++) {
    const [sql, gercek] = yordam(t * 7919), k = tokenize(sql, 'tsql'), i = k.findLastIndex(x => x.t === 'word' && x.u === 'EXEC'), v = dynamicModel(k)(i);
    if (!gercek.trim()) continue; n++;
    assert.equal(v.length && v[0].s, gercek, `tohum ${t}\n${sql}`); assert.ok(!v[0].ad && !v[0].eksik && !v[0].kosul);
  }
  assert.ok(n > 1900);
});

test('proje: adı bilinmeyen tablo dosyaya özeldir, zincir orada durduğunu söyler', () => {
  const P = runProject([{ name: 'a.sql', sql: `CREATE PROC dbo.y @t sysname AS DECLARE @s nvarchar(max) = N'INSERT INTO dbo.Son (Ciro, Ad) SELECT SUM(h.Tutar), MAX(k.Ad) FROM '; SET @s += QUOTENAME(@t) + N' h JOIN dbo.Kart k ON k.ID = h.ID'; EXEC(@s);` },
    { name: 'b.sql', sql: `CREATE PROC dbo.z @t sysname AS DECLARE @u nvarchar(max) = N'INSERT INTO ' + @t + N' (Tutar) SELECT x.a FROM dbo.Baska x'; EXEC(@u);` }], { dialect: 'tsql' });
  assert.ok(!P.tables.some(t => t.name.includes('{')));
  const c = traceBack(P, { col: 'dbo.Son.Ciro' }), uc = c.nodes.find(n => n.state === 'unknown');
  assert.equal(uc.label, '{@t}.tutar'); assert.ok(!c.nodes.some(n => n.label.includes('baska')), 'b.sql\'deki @t başka bir tablodur');
  assert.equal(traceBack(P, { col: 'dbo.Son.Ad' }).ends.source, 1);
});

test('CREATE TABLE\'dan bilinen sütun türü, satırları EXEC ile gelen INSERT\'ten sonra da bilinir', () => {
  assert.ok(oku(`CREATE TABLE #H (A int, T nvarchar(9)); INSERT INTO #H (A, T) EXEC (@s); SELECT A FROM #H WHERE T = 1;`).findings.some(f => f.rule === 'implicitConv'));
});
