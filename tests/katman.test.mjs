// 0.5.0: rapor katmanı — Power BI (TMDL, model.bim), SSIS (.dtsx), SSRS (.rdl) içindeki SQL ve tablo başvuruları.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractEmbedded, fromM } from '../web/js/embedded.js';
import { runProject, impactOf } from '../web/js/project.js';

const TMDL = `table 'Satış'
	column Tutar
		dataType: decimal
	partition 'Satış-1' = m
		mode: import
		source =
				let
				    Kaynak = Sql.Database("srv", "dwh", [Query="SELECT s.SiparisId, s.Tutar#(lf)FROM satis.Siparis s WHERE s.Durum <> ""IPTAL"""]),
				    Musteri = Kaynak{[Schema="satis",Item="Musteri"]}[Data]
				in
				    Kaynak
`;
const BIM = JSON.stringify({ model: { tables: [{ name: 'Depo', partitions: [{ source: { type: 'm', expression: ['let', '    Source = #"DWH",', '    d = Source{[Schema="depo",Item="Depo"]}[Data]', 'in d'] } }] }, { name: 'Sabit', partitions: [{ source: { type: 'm', expression: 'let x = #table({"a"},{{1}}) in x' } }] }] } });
const DTSX = `<DTS:Executable DTS:ObjectName="Paket">
  <DTS:Executable DTS:ObjectName="Truncate Siparis_Staging"><DTS:ObjectData><SQLTask:SqlTaskData SQLTask:SqlStatementSource="DELETE FROM etl.Iade_Staging;" /></DTS:ObjectData></DTS:Executable>
  <DTS:Executable DTS:ObjectName="Siparis aktar"><DTS:ObjectData><pipeline><components>
    <component componentClassID="Microsoft.OLEDBSource" name="Kaynak"><properties><property name="SqlCommand">SELECT Id, Tutar FROM satis.Siparis WHERE Tarih &gt;= ?</property><property name="OpenRowset"></property></properties></component>
    <component componentClassID="Microsoft.OLEDBDestination" name="Hedef"><properties><property name="OpenRowset">[etl].[Siparis_Staging]</property></properties></component>
  </components></pipeline></DTS:ObjectData></DTS:Executable>
  <DTS:Executable DTS:ObjectName="Iade aktar"><DTS:ObjectData><pipeline><components>
    <component componentClassID="Microsoft.OLEDBSource" name="K"><properties><property name="SqlCommand">EXEC etl.IadeGetir ?, ? WITH RESULT SETS ((Id int))</property></properties></component>
    <component componentClassID="Microsoft.OLEDBDestination" name="H"><properties><property name="OpenRowset">[etl].[Iade_Staging]</property></properties></component>
  </components></pipeline></DTS:ObjectData></DTS:Executable>
</DTS:Executable>`;
const RDL = `<Report><DataSets><DataSet Name="Ozet"><Query><CommandType>Text</CommandType><CommandText>SELECT m.Ad, SUM(s.Tutar) AS Ciro FROM satis.Siparis s JOIN satis.Musteri m ON m.Id = s.MusteriId GROUP BY m.Ad</CommandText></Query></DataSet>
<DataSet Name="Liste"><Query><CommandType>StoredProcedure</CommandType><CommandText>rapor.usp_Liste</CommandText></Query></DataSet></DataSets></Report>`;

test('Power Query (M): Query=, Value.NativeQuery, Schema/Item ve Snowflake gezinmesi', () => {
  const r = fromM('let a = Value.NativeQuery(Src, "SELECT 1 AS x FROM t", null), b = Sf{[Name="SALES",Kind="Schema"]}[Data]{[Name="ORDERS",Kind="Table"]}[Data] in a');
  assert.deepEqual(r.queries, ['SELECT 1 AS x FROM t']); assert.deepEqual(r.tables, ['SALES.ORDERS']);
  const t = extractEmbedded('model/tables/Satis.tmdl', TMDL);
  assert.equal(t.length, 1); assert.equal(t[0].origin.part, 'Satış');
  assert.match(t[0].sql, /FROM satis\.Siparis s WHERE s\.Durum <> "IPTAL"/); assert.match(t[0].sql, /SELECT \* FROM satis\.Musteri/);
  const b = extractEmbedded('Model.bim', BIM);
  assert.deepEqual(b.map((x) => x.origin.part), ['Depo'], 'kaynağı veritabanı olmayan tablo atlanır');
});

test('SSIS: Execute SQL ve veri akışı (sorgu → hedef, EXEC → INSERT … EXEC); SSRS veri kümeleri', () => {
  const d = extractEmbedded('Paket.dtsx', DTSX);
  assert.deepEqual(d.map((x) => x.origin.part), ['Truncate Siparis_Staging', 'Siparis aktar', 'Iade aktar']);
  assert.match(d[1].sql, /INSERT INTO \[etl\]\.\[Siparis_Staging\]\nSELECT \* FROM \(\nSELECT Id, Tutar FROM satis\.Siparis WHERE Tarih >= \?\n\) kaynak/);
  assert.match(d[2].sql, /INSERT INTO \[etl\]\.\[Iade_Staging\]\nEXEC etl\.IadeGetir \?, \?;$/m);
  const r = extractEmbedded('Rapor.rdl', RDL);
  assert.deepEqual(r.map((x) => [x.origin.part, x.sql.slice(0, 20)]), [['Ozet', 'SELECT m.Ad, SUM(s.T'], ['Liste', 'EXEC rapor.usp_Liste']]);
});

test('proje: rapor katmanı tüketici olarak görünür; adım adı uyuşmazlığı bulunur', () => {
  const p = runProject([
    { name: 'Satis.tmdl', sql: TMDL }, { name: 'Model.bim', sql: BIM }, { name: 'Paket.dtsx', sql: DTSX }, { name: 'Rapor.rdl', sql: RDL },
    { name: 'yukle.sql', sql: 'INSERT INTO satis.Siparis (Id, Tutar) SELECT Id, Tutar FROM etl.Siparis_Staging' },
  ], { dialect: 'tsql' });
  assert.deepEqual(p.totals.consumers, { powerbi: 2, ssis: 3, ssrs: 2 });
  const im = impactOf(p, 'satis.siparis');
  const names = im.readers.map((r) => p.files[r.file].name);
  assert.ok(names.includes('Satis.tmdl › Satış') && names.includes('Rapor.rdl › Ozet') && names.includes('Paket.dtsx › Siparis aktar'), names.join());
  assert.ok(im.writers.some((w) => p.files[w.file].name === 'yukle.sql'));
  const mm = p.files.find((f) => f.name === 'Paket.dtsx › Truncate Siparis_Staging').findings.find((x) => x.rule === 'stepNameMismatch');
  assert.ok(mm, 'Truncate Siparis_Staging adımı Iade_Staging siliyor');
  assert.equal(mm.params.named, 'etl.siparis_staging');
  const dml = p.files.find((f) => f.name === 'Paket.dtsx › Truncate Siparis_Staging').findings.find((x) => x.rule === 'dmlNoWhere');
  assert.equal(dml.sev, 'info', 'staging temizliği bilinçlidir');
});
