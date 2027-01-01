// Tek zincir (0.13.0): görselden kaynağa. Doğru cevabı bilinen küçük projeler ve Power Query izleyicisinin adımları.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runProject, columnImpact } from '../web/js/project.js';
import { traceM, parseM } from '../web/js/mquery.js';
import { traceBack, chainSummary, stationsOf, CHAIN_MAX } from '../web/js/zincir.js';
import { sampleProject } from '../web/js/ornek-proje.js';
import { chainText } from '../web/js/zincir-metin.js';
import { t } from '../web/js/i18n.js';

const nodesOf = (T, kind) => T.nodes.filter(n => n.kind === kind).map(n => n.label).sort();
const ends = (T, st) => T.nodes.filter(n => n.state === st).map(n => n.label).sort();
const rules = T => T.warnings.filter(w => w.sev !== 'info').map(w => w.rule).sort();
const sqlP = files => runProject(Object.entries(files).map(([name, sql]) => ({ name, sql })), { dialect: 'tsql' });

test('Örnek proje: ciro görselinden sipariş satırına iner; yalnız ciroyu bozan iki hata yazar', () => {
  for (const [lang, g, v, w] of [['tr', 'ornek/Satış', 'Toplam ciro', ['satis.siparis_satir.adet', 'satis.siparis_satir.birim_fiyat']], ['en', 'sample/Sales', 'Total revenue', ['sales.order_line.quantity', 'sales.order_line.unit_price']]]) {
    const P = structuredClone(runProject(sampleProject(lang), { dialect: 'auto' })); // işçiden geçebilmeli
    const S = chainSummary(P, g); assert.equal(S.length, 3); assert.equal(S[0].title, v);
    const T = traceBack(P, { group: g, visual: 0 });
    assert.deepEqual(ends(T, 'source'), w); assert.equal(T.ends.lost, 0);
    assert.deepEqual(rules(T), ['dropErrors', 'leftToInner'], 'iade tutarındaki çift sayım ciro zincirinde görünmez');
    assert.deepEqual(stationsOf(T).map(s => s.kind), ['visual', 'measure', 'pbitable', 'sql', 'sql', 'sql']);
    assert.ok(rules(traceBack(P, { group: g, visual: 1 })).includes('fanOut'), 'iade oranında görünür');
    const txt = chainText(T, lang, t); assert.match(txt, /LEFT JOIN/); assert.doesNotMatch(txt, /zc\.|undefined/);
  }
  assert.equal(traceBack(runProject(sampleProject('tr'), {}), { ref: 'Satış[Yok]' }), null);
});

test('Eski yıla sabitlenmiş sayfa süzgeci görselin yanında yazar; başka sayfadaki, gelecek yılı da içeren ve dilimleyicideki yazmaz', () => {
  const Y = new Date().getFullYear(), suz = (...y) => ({ filters: [{ name: 'f', filter: { Version: 2, From: [{ Name: 's', Entity: 'Satış', Type: 0 }], Where: [{ Condition: { In: { Expressions: [{ Column: { Expression: { SourceRef: { Source: 's' } }, Property: 'Yıl' } }], Values: y.map(x => [{ Literal: { Value: x + 'L' } }]) } } }] } }] });
  const uyari = (fc, ek = []) => { const F = sampleProject('tr').map(f => (/p1\/page\.json$/.test(f.name) ? { ...f, sql: JSON.stringify({ ...JSON.parse(f.sql), filterConfig: fc }) } : f)); return traceBack(runProject([...F, ...ek], { dialect: 'auto' }), { group: 'ornek/Satış', visual: 0 }); };
  const T = uyari(suz(Y - 1)), v = T.nodes.find(n => n.kind === 'visual'); assert.deepEqual(v.warns.map(i => [T.warnings[i].rule, T.warnings[i].detail]), [['pinnedYear', `Yıl: ${Y - 1}`]]);
  for (const d of ['tr', 'en']) { const x = chainText(T, d, t); assert.ok(x.includes(`Yıl: ${Y - 1}`)); assert.doesNotMatch(x, /undefined/); }
  const yok = (...a) => !uyari(...a).warnings.some(w => w.rule === 'pinnedYear'); assert.ok(yok(suz(Y, Y + 1))); assert.ok(yok(undefined)); assert.ok(yok(undefined, [{ name: 'ornek/Satış.Report/definition/pages/p2/page.json', sql: JSON.stringify({ name: 'p2', displayName: 'Arşiv', filterConfig: suz(Y - 1) }) }]), 'başka sayfa');
});

const M = (src, col, shared = {}) => { const r = traceM(src, new Map(Object.entries(shared)), 'T'), c = r.column(col); return c ? c.from.map(f => { const s = r.sources[f.src]; return `${s.kind === 'table' ? s.name : s.kind === 'sql' ? 'sql' : s.fn}.${f.col}`; }).sort() : null; };
const S = 'Source = Sql.Database("s", "d"), F = Source{[Schema="dbo",Item="Fact Sale"]}[Data], D = Source{[Schema="dbo",Item="Dim"]}[Data]';
test('Power Query: yeniden adlandırma, seçme, hesap, birleştirme ve genişletme geriye izlenir', () => {
  const q = (step, col) => M(`let ${S}, R = ${step} in R`, col);
  assert.deepEqual(q('Table.RenameColumns(F, {{"amt", "Tutar"}, {"qty", "amt"}})', 'Tutar'), ['dbo.[Fact Sale].amt']);
  assert.deepEqual(q('Table.RenameColumns(F, {{"amt", "Tutar"}, {"qty", "amt"}})', 'amt'), ['dbo.[Fact Sale].qty'], 'ad değiş tokuşu');
  assert.equal(q('Table.RenameColumns(F, {"amt", "Tutar"})', 'amt'), null);
  assert.equal(q('Table.SelectColumns(F, {"a"})', 'b'), null); assert.equal(q('Table.RemoveColumns(F, {"b"})', 'b'), null);
  assert.deepEqual(q('Table.AddColumn(F, "Net", each [amt] * (1 - [Tax Rate]), type number)', 'Net'), ['dbo.[Fact Sale].Tax Rate', 'dbo.[Fact Sale].amt']);
  assert.deepEqual(q('Table.ExpandTableColumn(Table.NestedJoin(F, {"k"}, D, {"k"}, "X", JoinKind.LeftOuter), "X", {"Ad"}, {"Dim.Ad"})', 'Dim.Ad'), ['dbo.Dim.Ad']);
  assert.deepEqual(q('Table.ExpandRecordColumn(F, "DimCity", {"City"}, {"City"})', 'City'), ['dbo.DimCity.City'], 'gezinme sütunu ilişkili tablodur');
  assert.deepEqual(q('Table.Group(F, {"k"}, {{"Toplam", each List.Sum([amt]), type number}})', 'Toplam'), ['dbo.[Fact Sale].amt']);
  assert.deepEqual(q('Table.Combine({F, D})', 'x'), ['dbo.Dim.x', 'dbo.[Fact Sale].x']);
  assert.deepEqual(q('Table.CombineColumns(F, {"ad", "soyad"}, Combiner.CombineTextByDelimiter(" "), "Müşteri")', 'Müşteri'), ['dbo.[Fact Sale].ad', 'dbo.[Fact Sale].soyad']);
  assert.deepEqual(q('Table.TransformColumnTypes(try Table.SelectRows(F, each [a] > 1) otherwise F, {{"a", Int64.Type}})', 'a'), ['dbo.[Fact Sale].a']);
  assert.deepEqual(q('if 1 = 1 then error "x" else F', 'a'), ['dbo.[Fact Sale].a']);
});
test('Power Query: başka sorgu, işlev, parametre ve SQL metni', () => {
  const taban = `let ${S} in Table.RenameColumns(F, {"amt", "Tutar"})`;
  assert.deepEqual(M('Taban', 'Tutar', { Taban: taban }), ['dbo.[Fact Sale].amt']);
  assert.deepEqual(M('let A = #"Temel Sorgu" in Table.RenameColumns(A, {"Tutar", "T2"})', 'T2', { 'Temel Sorgu': taban }), ['dbo.[Fact Sale].amt']);
  assert.deepEqual(M('fx("Dim")', 'a', { fx: '(ad as text) as table => let K = Sql.Database("s","d"), T = K{[Schema="dbo",Item=ad]}[Data] in T' }), ['dbo.Dim.a']);
  const r = traceM('let K = Sql.Database(Srv, "d", [Query="select a#(lf)from dbo.t where y = \'" & Yil & "\'"]) in K', new Map([['Srv', '"s" meta [IsParameterQuery=true]'], ['Yil', '"2026" meta [IsParameterQuery=true]']]), 'T');
  assert.equal(r.sources[0].sql, "select a\nfrom dbo.t where y = '2026'");
  assert.deepEqual(M('let X = X in X', 'a', { X: 'X' }), null, 'kendine başvuran sorgu sonsuz döngüye girmez');
  assert.deepEqual(M('let K = Excel.Workbook(File.Contents("C:\\a.xlsx")), S = K{[Item="Sayfa1",Kind="Sheet"]}[Data] in Table.PromoteHeaders(S)', 'a'), ['File.Contents.a']);
  assert.doesNotThrow(() => parseM('let a = [Order Date = 1, #"b c" = 2], f = (x, optional y as nullable text) as any => x in f(a[Order Date])'));
});
test('Power Query: yarım, bozuk ve çok derin metin hata fırlatmaz', () => {
  const src = `let ${S}, G = Table.Group(F, {"k"}, {{"T", each List.Sum([amt]), type number}}), J = Table.NestedJoin(G, {"k"}, D, {"k"}, "X"), E = Table.ExpandTableColumn(J, "X", {"Ad"}) in E`;
  for (let i = 0; i < src.length; i += 3) for (const s of [src.slice(0, i), src.slice(i), src.slice(0, i) + ')' + src.slice(i)]) { const r = traceM(s, new Map(), 'T'); assert.ok(Array.isArray(r.sources)); r.column('T'); }
  traceM('('.repeat(3000) + '1' + ')'.repeat(3000)); traceM('let a = 1 in ' + 'a & '.repeat(5000) + 'a');
});

test('Yordam: geçici tabloyu dolduran bütün ifadeler ayrı duraktır; imleç SELECT\'i çıktı sayılmaz; aynı adlı #t dosyalar arasında karışmaz', () => {
  const P = sqlP({
    'a.sql': `CREATE PROCEDURE dbo.GetA AS BEGIN
DECLARE c CURSOR FOR SELECT zz FROM dbo.imlec;
CREATE TABLE #t (x int, y int);
INSERT #t (x, y) SELECT p, q FROM dbo.birinci;
INSERT #t (x, y) SELECT r, s FROM dbo.ikinci;
SELECT x AS Sonuc, y FROM #t;
END`,
    'b.sql': 'CREATE PROCEDURE dbo.GetB AS BEGIN SELECT k AS x INTO #t FROM dbo.ucuncu; INSERT INTO dbo.h2 (x) SELECT x FROM #t; END',
    'c.sql': 'CREATE PROCEDURE dbo.Yukle AS INSERT INTO dbo.hedef (c1, c2) EXEC dbo.GetA;'
  });
  assert.deepEqual(ends(traceBack(P, { col: 'dbo.hedef.c1' }), 'source'), ['dbo.birinci.p', 'dbo.ikinci.r']);
  assert.deepEqual(ends(traceBack(P, { col: 'dbo.h2.x' }), 'source'), ['dbo.ucuncu.k']);
  assert.ok(columnImpact(P, 'dbo.birinci.p').derived.some(d => d.col === 'dbo.hedef.c1'), 'ileri yönde de geçici tablo ve yordam üzerinden geçilir');
  assert.ok(!columnImpact(P, 'dbo.birinci.p').derived.some(d => /~|#/.test(d.col + d.from)), 'geçici ad listede görünmez');
});
test('İşlev, MERGE, tablo parametresi ve OPENJSON', () => {
  const P = sqlP({
    'f.sql': 'CREATE FUNCTION dbo.fn(@g int) RETURNS TABLE AS RETURN (SELECT tutar AS t FROM dbo.kaynak)',
    'g.sql': 'CREATE FUNCTION dbo.fn2(@g int) RETURNS @r TABLE (t int) AS BEGIN INSERT @r (t) SELECT m FROM dbo.k2; RETURN; END',
    'h.sql': 'INSERT INTO dbo.hedef (a, b) SELECT f.t, g.t FROM dbo.fn(1) f CROSS JOIN dbo.fn2(1) g;',
    'm.sql': 'MERGE dbo.mh AS h USING (SELECT id, v FROM dbo.mk) AS k ON h.id = k.id WHEN MATCHED THEN UPDATE SET h.v = k.v WHEN NOT MATCHED THEN INSERT (id, v) VALUES (k.id, k.v);',
    'p.sql': 'CREATE PROCEDURE dbo.Ekle @s dbo.tip READONLY, @j nvarchar(max) AS BEGIN INSERT INTO dbo.p1 (x) SELECT x FROM @s; INSERT INTO dbo.p2 (y) SELECT y FROM OPENJSON(@j) WITH (y int); END'
  });
  assert.deepEqual(ends(traceBack(P, { col: 'dbo.hedef.a' }), 'source'), ['dbo.kaynak.tutar']);
  assert.deepEqual(ends(traceBack(P, { col: 'dbo.hedef.b' }), 'source'), ['dbo.k2.m']);
  const m = traceBack(P, { col: 'dbo.mh.v' }); assert.deepEqual(ends(m, 'source'), ['dbo.mk.v']); assert.ok(!P.files.some(f => (f.flows || []).some(x => /insert\)/i.test(x.to))));
  assert.deepEqual(traceBack(P, { col: 'dbo.p1.x' }).ends.param, 1); assert.equal(traceBack(P, { col: 'dbo.p2.y' }).ends.none, 1);
});
test('Aynı adlı tablo parametresi tek duraktır; adı tablo adının parçası olan SSIS adımına "yanlış tablo" denmez', () => {
  const P = sqlP({ 'a.sql': 'CREATE PROCEDURE dbo.A @o dbo.tip READONLY AS INSERT INTO dbo.h (x) SELECT x FROM @o;', 'b.sql': 'CREATE PROCEDURE dbo.B @o dbo.tip READONLY AS INSERT INTO dbo.h (x) SELECT x FROM @o;' });
  const S = stationsOf(traceBack(P, { col: 'dbo.h.x' })); assert.deepEqual(S.map(s => s.object || s.kind), ['sql', 'param']);
  const F = (ad, hedef) => runProject([{ name: 'p.dtsx', sql: `<DTS:Executable DTS:ObjectName="${ad}"><SQLTask:SqlTaskData SQLTask:SqlStatementSource="DELETE FROM etl.${hedef}" /></DTS:Executable>` }, { name: 't.sql', sql: 'SELECT a FROM dim.customer; SELECT a FROM etl.customer_staging; SELECT a FROM etl.order_staging;' }], { dialect: 'tsql' }).ruleCounts.stepNameMismatch || 0;
  assert.equal(F('Extract Customer Data to Staging', 'customer_staging'), 0); assert.equal(F('Truncate Customer_Staging', 'order_staging'), 1);
});
test('İzlenemeyen sütun "kaynak" sayılmaz: tabloyu dolduran dosya var ama sütun okunamıyorsa söylenir', () => {
  const T = traceBack(sqlP({ 'a.sql': 'INSERT INTO dbo.h SELECT * FROM dbo.bilinmeyen;', 'b.sql': 'INSERT INTO dbo.son (z) SELECT z FROM dbo.h;' }), { col: 'dbo.son.z' });
  assert.equal(T.ends.source, 0); assert.equal(T.ends.lost, 1);
});

const DT = (cols, src) => `<DTS:Executable xmlns:DTS="x" DTS:ObjectName="Aktar"><pipeline><components>
<component refId="P\\K" componentClassID="Microsoft.OLEDBSource" name="K"><properties><property name="SqlCommand">${src}</property></properties></component>
<component refId="P\\T" componentClassID="Microsoft.DerivedColumn" name="T"><outputs><output><outputColumns><outputColumn refId="P\\T.Outputs[O].Columns[Net]" lineageId="P\\T.Outputs[O].Columns[Net]" name="Net"><properties><property name="FriendlyExpression">[brut] - [vergi]</property></properties></outputColumn></outputColumns></output></outputs></component>
<component refId="P\\H" componentClassID="Microsoft.OLEDBDestination" name="H"><properties><property name="OpenRowset">[etl].[Hedef]</property></properties><inputs><input><inputColumns>${cols.map(([to, from, c = 'K']) => `<inputColumn refId="x" externalMetadataColumnId="P\\H.Inputs[I].ExternalColumns[${to}]" lineageId="P\\${c}.Outputs[O].Columns[${from}]" />`).join('')}</inputColumns></input></inputs></component>
</components></pipeline></DTS:Executable>`;
test('SSIS: sütun eşlemesi paketten okunur (ad farkı, türetilmiş sütun, WITH RESULT SETS sırası)', () => {
  const P = runProject([
    { name: 'a.dtsx', sql: DT([['TutarTL', 'tutar'], ['NetTutar', 'Net', 'T']], 'SELECT tutar, brut, vergi FROM dbo.satis') },
    { name: 'b.dtsx', sql: DT([['Konum', 'Location']], 'EXEC dbo.GetCity ? WITH RESULT SETS (([Id] int, [Location] geography, [Ad] nvarchar(50)))').replaceAll('Hedef', 'Hedef2') },
    { name: 'c.sql', sql: 'CREATE PROCEDURE dbo.GetCity @d int AS SELECT Id, [Location] geography, Ad FROM dbo.sehir;' }], { dialect: 'tsql' });
  assert.deepEqual(ends(traceBack(P, { col: 'etl.hedef.tutartl' }), 'source'), ['dbo.satis.tutar']);
  assert.deepEqual(ends(traceBack(P, { col: 'etl.hedef.nettutar' }), 'source'), ['dbo.satis.brut', 'dbo.satis.vergi']);
  assert.deepEqual(ends(traceBack(P, { col: 'etl.hedef2.konum' }), 'source'), ['dbo.sehir.location'], 'yordam sütuna yanlış ad verse de sıra eşler');
});

const model = (tables, expressions = []) => JSON.stringify({ model: { tables, relationships: [], expressions } });
const tb = (name, partition, cols = ['a']) => ({ name, columns: cols.map(c => ({ name: c, sourceColumn: c })), measures: [{ name: 'M ' + name, expression: `SUM('${name}'[${cols[0]}])` }], partitions: [{ source: partition }] });
test('Power BI kaynağı: varlık bölümü tablo, Analysis Services başka model, hesaplanmış tablo DAX üzerinden, parametre sabit', () => {
  const P = runProject([{ name: 'x.bim', sql: model([
    tb('DL', { type: 'entity', entityName: 'fact', schemaName: 'gold', expressionSource: 'DB' }), tb('AS', { type: 'entity', entityName: 'Date', expressionSource: 'Cube' }),
    tb('HT', { type: 'calculated', expression: 'SELECTCOLUMNS(DL, "a", DL[a] * 2)' }), tb('PR', { type: 'm', expression: '"2026" meta [IsParameterQuery=true]' })],
    [{ name: 'DB', kind: 'm', expression: 'Sql.Database("s","lh")' }, { name: 'Cube', kind: 'm', expression: 'let S = AnalysisServices.Database("e","m") in S' }]) }], { dialect: 'tsql' });
  const T = r => traceBack(P, { ref: r });
  assert.deepEqual(ends(T('DL[M DL]'), 'source'), ['gold.fact.a']); assert.deepEqual(nodesOf(T('AS[M AS]'), 'sqlcol'), []); assert.equal(T('AS[M AS]').ends.other, 1);
  assert.deepEqual(ends(T('HT[M HT]'), 'source'), ['gold.fact.a']); assert.equal(T('PR[M PR]').ends.none, 1);
});

test('TMDL: "source =" altındaki ifade bir ya da iki düzey içeride olabilir; paylaşılan sorgunun özellikleri ifadeye karışmaz', () => {
  for (const d of ['\t\t\t', '\t\t\t\t', '            ']) {
    const P = runProject([{ name: 'M.SemanticModel/definition/tables/S.tmdl', sql: `table S\n\tcolumn Net\n\t\tsourceColumn: Net\n\tpartition S = m\n\t\tmode: import\n\t\tsource =\n${d}let\n${d}    K = Ortak,\n${d}    R = Table.RenameColumns(K, {{"net", "Net"}})\n${d}in\n${d}    R\n\n\tannotation PBI_X = Table\n` },
      { name: 'M.SemanticModel/definition/expressions.tmdl', sql: 'expression Ortak =\n\t\tlet K = Sql.Database("s","d"), T = K{[Schema="dbo",Item="ozet"]}[Data] in T\n\tlineageTag: 1\n\n\tannotation A = B\n' }], { dialect: 'tsql' });
    assert.deepEqual(P.powerbi[0].columns[0].sql, ['dbo.ozet.net'], JSON.stringify(d));
  }
});

test('Döngü, uzun zincir ve sınır: durur, kesildiğini söyler', () => {
  const D = traceBack(sqlP({ 'a.sql': 'INSERT INTO dbo.a (x) SELECT x FROM dbo.b;', 'b.sql': 'INSERT INTO dbo.b (x) SELECT x FROM dbo.a;' }), { col: 'dbo.a.x' });
  assert.equal(D.nodes.length, 2); assert.equal(stationsOf(D).length, 2);
  const n = CHAIN_MAX + 50, f = {}; for (let i = 0; i < n; i += 25) f[`${i}.sql`] = Array.from({ length: 25 }, (_, k) => `INSERT INTO dbo.t${i + k} (x) SELECT x FROM dbo.t${i + k + 1};`).join('\n');
  const U = traceBack(sqlP(f), { col: 'dbo.t0.x' }); assert.equal(U.cut, true); assert.equal(U.nodes.length, CHAIN_MAX);
});
