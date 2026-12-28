// Yordam parametresi, yerel değişken, imleç parametresi ve döngü sayacı tablo sütunu değildir (sürekli kontrol, zor-947).
// Tek tabloda uyarısız yanlış köken yazılıyordu: p_oran için satis.p_oran.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, outputsOf } from '../web/js/core.js';

const koken = (sql, dialect, schema = '') => {
  const r = run(sql, { dialect, schema }), o = new Set();
  for (const s of r.statements) if (s.result) for (const x of outputsOf(r, s.index)) for (const y of x.sources) if (y.column) o.add(`${y.table}.${y.column}${y.inferred || y.ambiguous ? '?' : ''}`);
  return { k: [...o].sort().join(' '), r };
};
const PG=(b,p='p_oran numeric',d='',l='plpgsql')=>`CREATE FUNCTION f(${p}) RETURNS void AS $$ ${l==='sql'?b:`DECLARE v_kdv numeric; ${d} BEGIN ${b} END;`} $$ LANGUAGE ${l};`;
const MY=(b,p='IN p_oran DECIMAL(5,2)')=>`CREATE PROCEDURE p(${p})\nBEGIN\n DECLARE v_kdv DECIMAL(5,2);\n ${b}\nEND`;
const OR=(b,p='p_oran NUMBER',d='')=>`CREATE OR REPLACE PROCEDURE p(${p}) IS\n v_kdv NUMBER(5,2);\n ${d}\nBEGIN\n ${b}\nEND;\n/`;
const S='INSERT INTO h(a) SELECT s.tutar * p_oran * v_kdv AS a FROM satis s WHERE s.gun = p_oran;',B='INSERT INTO h(a) SELECT tutar * p_oran * v_kdv AS a FROM satis;';
const DURUM = [
['pg parametre+yerel','postgres',PG(S),'satis.tutar'],['pg takmasız','postgres',PG(B),'satis.tutar'],['pg DO bloğu','postgres',`DO $$ DECLARE v_kdv numeric := 1; p_oran numeric; BEGIN ${S} END $$;`,'satis.tutar'],
['pg SQL işlevi','postgres',"CREATE FUNCTION f(p_oran numeric) RETURNS numeric AS $$ SELECT SUM(s.tutar * p_oran) AS a FROM satis s $$ LANGUAGE sql;",'satis.tutar'],
['pg RETURNS TABLE sütunu kalır','postgres',"CREATE FUNCTION f(p int) RETURNS TABLE(id int, ad text) AS $$ SELECT id, ad FROM musteri WHERE grup = p $$ LANGUAGE sql;",'musteri.id+musteri.ad'],
['pg imleç parametresi','postgres',PG(S,'p_oran numeric','c CURSOR (p_x int) FOR SELECT k.id, p_x AS b FROM kalem k WHERE k.sid = p_x;'),'satis.tutar'],
['pg FETCH değişkeni','postgres',PG("FETCH c INTO v_id; INSERT INTO h(a) SELECT s.tutar + v_id AS a FROM satis s;",'x int','v_id int; c CURSOR FOR SELECT k.id FROM kalem k;'),'satis.tutar'],
['pg FOR sayacı','postgres',PG("FOR i IN 1..10 LOOP INSERT INTO h(a) SELECT s.tutar * i AS a FROM satis s; END LOOP;"),'satis.tutar'],
['pg kayıt değişkeni r.x','postgres',PG("FOR r IN SELECT k.id FROM kalem k LOOP INSERT INTO h(a) SELECT s.tutar * r.id AS a FROM satis s; END LOOP;",'x int','r record;'),'kalem.id+satis.tutar'],
['mysql','mysql',MY(S),'satis.tutar'],['mysql takmasız','mysql',MY(B),'satis.tutar'],['mysql imleç','mysql',MY("DECLARE v_id INT; DECLARE c CURSOR FOR SELECT k.id FROM kalem k WHERE k.x = p_oran; OPEN c; FETCH c INTO v_id; INSERT INTO h(a) SELECT s.tutar + v_id AS a FROM satis s; CLOSE c;"),'kalem.id+satis.tutar'],
['mysql işlev','mysql',"CREATE FUNCTION f(p_oran DECIMAL(5,2)) RETURNS DECIMAL(9,2) RETURN (SELECT SUM(s.tutar * p_oran) FROM satis s);\nSELECT p_oran FROM kampanya;",'kampanya.p_oran+satis.tutar'],
['oracle','oracle',OR(S),'satis.tutar'],['oracle takmasız','oracle',OR(B),'satis.tutar'],['oracle imleç parametresi','oracle',OR(S,'p_oran NUMBER','CURSOR c(p_x NUMBER) IS SELECT k.id, p_x AS b FROM kalem k WHERE k.sid = p_x;'),'kalem.id+satis.tutar'],
['oracle FOR sayacı','oracle',OR("FOR i IN 1..10 LOOP INSERT INTO h(a) SELECT s.tutar * i AS a FROM satis s; END LOOP;"),'satis.tutar'],
['oracle paket','oracle',`CREATE OR REPLACE PACKAGE BODY pk IS\n g_kur NUMBER := 1;\n PROCEDURE a(p_oran NUMBER) IS v_kdv NUMBER; BEGIN ${S} END a;\n PROCEDURE b(p_z NUMBER) IS BEGIN INSERT INTO h(a) SELECT p_oran * g_kur * p_z AS a FROM kampanya; END b;\nEND pk;\n/`,'kampanya.p_oran+satis.tutar'],
['oracle anonim blok','oracle',`DECLARE\n v_kdv NUMBER := 1; p_oran satis.oran%TYPE;\nBEGIN ${S} END;\n/\nSELECT v_kdv FROM ayar;`,'ayar.v_kdv+satis.tutar'],
['bigquery betik','bigquery',`DECLARE p_oran, v_kdv FLOAT64 DEFAULT 1; ${S}`,'satis.tutar'],['bigquery yordam','bigquery',`CREATE PROCEDURE d.p(p_oran FLOAT64)\nBEGIN\n DECLARE v_kdv FLOAT64;\n ${S}\nEND;`,'satis.tutar'],
['bigquery tablo işlevi','bigquery','CREATE TABLE FUNCTION d.f(p_oran FLOAT64) AS SELECT s.tutar * p_oran AS a FROM satis s;','satis.tutar'],
['databricks betik','databricks',`DECLARE VARIABLE p_oran DOUBLE; DECLARE v_kdv DOUBLE; ${S}`,'satis.tutar'],['databricks işlev','databricks','CREATE FUNCTION f(p_oran DOUBLE) RETURNS TABLE RETURN SELECT s.tutar * p_oran AS a FROM satis s;','satis.tutar'],
['snowflake :p','snowflake',"CREATE PROCEDURE p(p_oran FLOAT) RETURNS INT LANGUAGE SQL AS $$ BEGIN INSERT INTO h(a) SELECT s.tutar * :p_oran AS a FROM satis s; END $$;",'satis.tutar'],
['snowflake yordamda çıplak ad sütundur','snowflake',"CREATE PROCEDURE p(oran FLOAT) RETURNS INT LANGUAGE SQL AS $$ BEGIN INSERT INTO h(a) SELECT s.tutar * oran AS a FROM satis s; END $$;",'satis.oran+satis.tutar'],
['snowflake işlev','snowflake',"CREATE FUNCTION f(p_oran FLOAT) RETURNS TABLE(a FLOAT) AS $$ SELECT s.tutar * p_oran AS a FROM satis s $$;",'satis.tutar'],
['tsql @p','tsql',"CREATE PROCEDURE p @p_oran decimal(5,2) AS BEGIN DECLARE @v_kdv decimal(5,2) = 1; INSERT INTO h(a) SELECT s.tutar * @p_oran * @v_kdv AS a FROM satis s WHERE s.gun = @p_oran; END",'satis.tutar'],
['sqlite :p','sqlite','SELECT s.tutar * :p_oran * @x * ?1 AS a FROM satis s;','satis.tutar'],['pg :p ve $1','postgres','SELECT s.tutar * :p_oran * $1 AS a FROM satis s;','satis.tutar'],
// yanlış eleme olmamalı
['şemada aynı adlı sütun','postgres',PG('INSERT INTO h(a) SELECT s.tutar * oran AS a FROM satis s;','oran numeric'),'satis.oran+satis.tutar','CREATE TABLE satis (tutar numeric, oran numeric)'],
['nitelenmiş kanıt: s.durum ile durum','mysql',MY('INSERT INTO h(a) SELECT s.tutar AS a, durum AS d FROM satis s WHERE s.durum = durum;','IN durum INT'),'satis.durum+satis.tutar'],
['nitelenmiş p_oran sütundur','postgres',PG('INSERT INTO h(a) SELECT s.p_oran AS a FROM satis s;'),'satis.p_oran'],
['yordamdan sonraki sorgu','postgres',PG(S)+'\nSELECT p_oran, v_kdv FROM kampanya;','kampanya.p_oran+kampanya.v_kdv+satis.tutar'],
['mysql yordamdan sonraki sorgu','mysql',MY(S)+';\nSELECT p_oran, v_kdv FROM kampanya;','kampanya.p_oran+kampanya.v_kdv+satis.tutar'],
['iki yordam, ikincide sütun','oracle',OR(S)+'\n'+OR('INSERT INTO h(a) SELECT p_oran AS a FROM kampanya;','p_z NUMBER'),'kampanya.p_oran+satis.tutar'],
['değişken adı tablo sütunu değil: takma ad ORDER BY','postgres',PG('INSERT INTO h(a) SELECT s.tutar AS p_oran FROM satis s ORDER BY p_oran;'),'satis.tutar'],
['UPDATE SET hedefi sütundur','mysql',MY('UPDATE satis SET oran = oran + p_oran WHERE id = v_kdv;','IN p_oran INT, IN oran INT'),'satis.oran'],
['id = id: sütun kalır','mysql',MY('UPDATE satis SET tutar = 0 WHERE id = id;','IN id INT'),''],
['INSERT listesinde yazılan ad sütundur','oracle',OR('INSERT INTO h(a) SELECT oran AS a FROM satis; INSERT INTO satis(oran, b) SELECT k.b, k.c FROM kaynak k;','oran NUMBER'),'kaynak.b+kaynak.c+satis.oran'],
['öteki ifadede nitelenmiş','postgres',PG('INSERT INTO h(a) SELECT x.durum AS a FROM satis x; INSERT INTO h(a) SELECT durum AS a FROM satis;','durum int'),'satis.durum'],
['DEFINER yazımı','mysql',"CREATE DEFINER=`kok`@`%` PROCEDURE p(IN p_oran INT)\nBEGIN\n INSERT INTO h(a) SELECT s.tutar * p_oran AS a FROM satis s;\nEND",'satis.tutar'],
['CASE ve IF içinde blok sonu','mysql',"CREATE PROCEDURE p(IN p_oran INT)\nBEGIN\n IF p_oran > 1 THEN SELECT CASE WHEN s.a = 1 THEN p_oran ELSE 0 END AS a FROM satis s; END IF;\n INSERT INTO h(a) SELECT s.tutar * p_oran AS a FROM satis s;\nEND;\nSELECT p_oran FROM kampanya;",'kampanya.p_oran+satis.a+satis.tutar'],
['BEGIN ATOMIC','postgres','CREATE FUNCTION f(p_oran int) RETURNS int LANGUAGE sql BEGIN ATOMIC SELECT s.tutar * p_oran AS a FROM satis s; END;\nSELECT p_oran FROM kampanya;','kampanya.p_oran+satis.tutar'],
['iki tablo, not çıkmaz','postgres',PG('INSERT INTO h(a) SELECT s.tutar * p_oran AS a FROM satis s JOIN musteri m ON m.id = s.mid;'),'satis.tutar'],
['şablonda bırakılan TRIGGER','postgres','CREATE FUNCTION t() RETURNS trigger AS $$ BEGIN INSERT INTO log(a) SELECT s.x FROM satis s WHERE s.id = NEW.id; RETURN NEW; END; $$ LANGUAGE plpgsql;','satis.x'],
];
for (const [ad, lehce, sql, beklenen, sema] of DURUM) test(`${lehce}: ${ad}`, () => {
  const { k, r } = koken(sql, lehce, sema);
  assert.equal([...new Set(k.replaceAll('?', '').split(' '))].join(' '), beklenen.split('+').filter(Boolean).sort().join(' '));
  assert.ok(!r.findings.some(f => f.rule === 'ambiguousCol' && /p_|v_/.test(f.params.cols)), 'değişken için "tablo adı yazılmamış sütun" notu çıkmaz');
});
test('Aynı adlı sütunun kanıtı varsa sütun kalır ama "tahmini" yazar', () => {
  assert.match(koken(MY('INSERT INTO h(a) SELECT s.tutar AS a, durum AS d FROM satis s WHERE s.durum = durum;', 'IN durum INT'), 'mysql').k, /satis\.durum\?/);
});
test('Değişkenle süzme, SQL Server\'daki @p ile aynı bulguyu verir', () => {
  const kural = (q, d) => run(q, { dialect: d }).findings.map(f => f.rule).sort().join(), G = 'SELECT s.id FROM satis s WHERE ';
  for (const w of ['s.gun = #', 'YEAR(s.gun) = #', 's.tutar / # > 1', 's.ad LIKE #', 's.id NOT IN (#)']) assert.equal(kural(`CREATE PROCEDURE p(IN p_x INT)\nBEGIN\n ${G}${w.replace('#', 'p_x')};\nEND`, 'mysql'), kural(`CREATE PROCEDURE p @p_x int AS BEGIN\n ${G}${w.replace('#', '@p_x')};\nEND`, 'tsql').replace(/,?intDivision/, ''), w);
});
