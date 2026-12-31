// Zincir sekmesi için örnek proje: beş SQL dosyası ve bir Power BI projesi (PBIP). Kurgu: rapordaki ciro eksik çıkıyor.
// Neden üç durak aşağıda: özet yordamındaki LEFT JOIN, WHERE koşulu yüzünden yalnız iadesi olan siparişleri bırakıyor;
// Power Query da okunamayan satırları sessizce atıyor. Testlerde doğru cevabı bilinen zincir olarak da kullanılır.
const N = {
  tr: { satis: 'satis', siparis: 'siparis', satir: 'siparis_satir', iade: 'iade', urun: 'urun', rapor: 'rapor', ozet: 'gunluk_ozet', yukle: 'gunluk_ozet_yukle', gorunum: 'v_gunluk_satis', no: 'siparis_no', tarih: 'siparis_tarihi', urunKodu: 'urun_kodu', adet: 'adet', fiyat: 'birim_fiyat', tutar: 'iade_tutari', durum: 'durum', onay: 'ONAYLANDI', grup: 'urun_grubu', ad: 'urun_adi', gun: 'gun', ciro: 'ciro', iadeT: 'iade_toplam', siparisN: 'siparis_sayisi', gunSay: '@gun',
    T: 'Satış', Gun: 'Gün', Grup: 'Ürün Grubu', Tutar: 'Tutar', Iade: 'İade Tutarı', Sip: 'Sipariş Sayısı', Ciro: 'Ciro', IadeO: 'İade Oranı', Sepet: 'Ortalama Sepet', page: 'Özet', v1: 'Toplam ciro', v2: 'İade oranı', v3: 'Ürün grubuna göre ciro', ren: 'Sütun adları', err: 'Hatalı satırlar', dir: 'ornek' },
  en: { satis: 'sales', siparis: 'orders', satir: 'order_line', iade: 'returns', urun: 'product', rapor: 'report', ozet: 'daily_summary', yukle: 'load_daily_summary', gorunum: 'v_daily_sales', no: 'order_no', tarih: 'order_date', urunKodu: 'product_code', adet: 'quantity', fiyat: 'unit_price', tutar: 'return_amount', durum: 'status', onay: 'APPROVED', grup: 'product_group', ad: 'product_name', gun: 'day', ciro: 'revenue', iadeT: 'return_total', siparisN: 'order_count', gunSay: '@day',
    T: 'Sales', Gun: 'Day', Grup: 'Product Group', Tutar: 'Amount', Iade: 'Return Amount', Sip: 'Orders', Ciro: 'Revenue', IadeO: 'Return Rate', Sepet: 'Average Basket', page: 'Summary', v1: 'Total revenue', v2: 'Return rate', v3: 'Revenue by product group', ren: 'Renamed Columns', err: 'Removed Errors', dir: 'sample' }
};
export function sampleProject(lang = 'tr') {
  const n = N[lang] || N.tr, P = n.dir + '/', M = `${P}${n.T}.SemanticModel/definition/`, R = `${P}${n.T}.Report/definition/`, q = x => /^[\w]+$/.test(x) ? x : `'${x}'`;
  const field = (k, name) => ({ field: { [k]: { Expression: { SourceRef: { Entity: n.T } }, Property: name } }, queryRef: `${n.T}.${name}` });
  const visual = (id, type, title, roles) => ({ name: `${R}pages/p1/visuals/${id}/visual.json`, sql: JSON.stringify({ name: id, position: { x: 20, y: 20, width: 300, height: 200 }, visual: { visualType: type, query: { queryState: Object.fromEntries(Object.entries(roles).map(([r, L]) => [r, { projections: L }])) }, visualContainerObjects: { title: [{ properties: { text: { expr: { Literal: { Value: `'${title}'` } } } } }] } } }) });
  const col = (name, src, type) => `\tcolumn ${q(name)}\n\t\tdataType: ${type}\n\t\tsummarizeBy: none\n\t\tsourceColumn: ${src}\n\n`;
  return [
    { name: `${P}sql/01_${lang === 'en' ? 'tables' : 'tablolar'}.sql`, sql: `CREATE TABLE ${n.satis}.${n.siparis} (${n.no} int NOT NULL PRIMARY KEY, ${n.tarih} datetime2 NOT NULL);
CREATE TABLE ${n.satis}.${n.satir} (${n.no} int NOT NULL, ${n.urunKodu} int NOT NULL, ${n.adet} int NOT NULL, ${n.fiyat} decimal(12,2) NOT NULL);
CREATE TABLE ${n.satis}.${n.iade} (${n.no} int NOT NULL PRIMARY KEY, ${n.tutar} decimal(12,2) NOT NULL, ${n.durum} varchar(20) NOT NULL);
CREATE TABLE ${n.satis}.${n.urun} (${n.urunKodu} int NOT NULL PRIMARY KEY, ${n.ad} nvarchar(100) NOT NULL, ${n.grup} nvarchar(50) NOT NULL);
CREATE TABLE ${n.rapor}.${n.ozet} (${n.gun} date NOT NULL, ${n.grup} nvarchar(50) NOT NULL, ${n.siparisN} int NOT NULL, ${n.ciro} decimal(14,2) NOT NULL, ${n.iadeT} decimal(14,2) NULL);
` },
    { name: `${P}sql/02_${n.yukle}.sql`, sql: `CREATE PROCEDURE ${n.rapor}.${n.yukle} ${n.gunSay} date
AS
BEGIN
    SET NOCOUNT ON;

    DELETE FROM ${n.rapor}.${n.ozet} WHERE ${n.gun} = ${n.gunSay};

    INSERT INTO ${n.rapor}.${n.ozet} (${n.gun}, ${n.grup}, ${n.siparisN}, ${n.ciro}, ${n.iadeT})
    SELECT CAST(s.${n.tarih} AS date),
           u.${n.grup},
           COUNT(DISTINCT s.${n.no}),
           SUM(l.${n.adet} * l.${n.fiyat}),
           SUM(i.${n.tutar})
    FROM ${n.satis}.${n.siparis} s
    JOIN ${n.satis}.${n.satir} l     ON l.${n.no} = s.${n.no}
    JOIN ${n.satis}.${n.urun} u      ON u.${n.urunKodu} = l.${n.urunKodu}
    LEFT JOIN ${n.satis}.${n.iade} i ON i.${n.no} = s.${n.no}
    WHERE CAST(s.${n.tarih} AS date) = ${n.gunSay}
      AND i.${n.durum} = '${n.onay}'
    GROUP BY CAST(s.${n.tarih} AS date), u.${n.grup};
END;
` },
    { name: `${P}sql/03_${n.gorunum}.sql`, sql: `CREATE VIEW ${n.rapor}.${n.gorunum}
AS
SELECT ${n.gun}, ${n.grup}, ${n.siparisN}, ${n.ciro}, ${n.iadeT}
FROM ${n.rapor}.${n.ozet};
` },
    { name: `${M}tables/${n.T}.tmdl`, sql: `table ${q(n.T)}

\tmeasure ${q(n.Ciro)} = SUM(${q(n.T)}[${n.Tutar}])
\t\tformatString: #,0

\tmeasure ${q(n.IadeO)} = SUM(${q(n.T)}[${n.Iade}]) / [${n.Ciro}]
\t\tformatString: 0.0%

\tmeasure ${q(n.Sepet)} = DIVIDE([${n.Ciro}], SUM(${q(n.T)}[${n.Sip}]))
\t\tformatString: #,0

${col(n.Gun, n.Gun, 'dateTime')}${col(n.Grup, n.Grup, 'string')}${col(n.Tutar, n.Tutar, 'decimal')}${col(n.Iade, n.Iade, 'decimal')}${col(n.Sip, n.Sip, 'int64')}\tpartition ${q(n.T)} = m
\t\tmode: import
\t\tsource =
\t\t\t\tlet
\t\t\t\t    Source = Sql.Database("srv", "DWH"),
\t\t\t\t    Sales = Source{[Schema="${n.rapor}",Item="${n.gorunum}"]}[Data],
\t\t\t\t    #"${n.ren}" = Table.RenameColumns(Sales, {{"${n.gun}", "${n.Gun}"}, {"${n.grup}", "${n.Grup}"}, {"${n.ciro}", "${n.Tutar}"}, {"${n.iadeT}", "${n.Iade}"}, {"${n.siparisN}", "${n.Sip}"}}),
\t\t\t\t    #"${n.err}" = Table.RemoveRowsWithErrors(#"${n.ren}")
\t\t\t\tin
\t\t\t\t    #"${n.err}"
` },
    { name: `${R}pages/p1/page.json`, sql: JSON.stringify({ name: 'p1', displayName: n.page, width: 1280, height: 720 }) },
    visual('v1', 'card', n.v1, { Values: [field('Measure', n.Ciro)] }),
    visual('v2', 'card', n.v2, { Values: [field('Measure', n.IadeO)] }),
    visual('v3', 'clusteredBarChart', n.v3, { Category: [field('Column', n.Grup)], Y: [field('Measure', n.Ciro), field('Measure', n.Sepet)] })
  ];
}
