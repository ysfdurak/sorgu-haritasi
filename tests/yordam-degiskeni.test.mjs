// Yordam parametresi, yerel değişken, imleç parametresi ve döngü sayacı tablo sütunu değildir (sürekli kontrol, zor-947).
// Tek tabloda uyarısız yanlış köken yazılıyordu: p_oran için satis.p_oran.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, outputsOf } from '../web/js/core.js';
import { pgAc } from './pg.mjs';
import { assumedText, docMarkdown, issueList } from '../web/js/docgen.js';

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
['nitelenmiş kanıt: s.durum ile durum','oracle',OR('INSERT INTO h(a) SELECT s.tutar AS a, durum AS d FROM satis s WHERE s.durum = durum;','durum NUMBER'),'satis.durum+satis.tutar'],['sütunun kanıtı olsa da değişken kazanır','mysql',MY('INSERT INTO h(a) SELECT s.tutar AS a, durum AS d FROM satis s WHERE s.durum = durum;','IN durum INT'),'satis.tutar'],
['nitelenmiş p_oran sütundur','postgres',PG('INSERT INTO h(a) SELECT s.p_oran AS a FROM satis s;'),'satis.p_oran'],
['yordamdan sonraki sorgu','postgres',PG(S)+'\nSELECT p_oran, v_kdv FROM kampanya;','kampanya.p_oran+kampanya.v_kdv+satis.tutar'],
['mysql yordamdan sonraki sorgu','mysql',MY(S)+';\nSELECT p_oran, v_kdv FROM kampanya;','kampanya.p_oran+kampanya.v_kdv+satis.tutar'],
['iki yordam, ikincide sütun','oracle',OR(S)+'\n'+OR('INSERT INTO h(a) SELECT p_oran AS a FROM kampanya;','p_z NUMBER'),'kampanya.p_oran+satis.tutar'],
['değişken adı tablo sütunu değil: takma ad ORDER BY','postgres',PG('INSERT INTO h(a) SELECT s.tutar AS p_oran FROM satis s ORDER BY p_oran;'),'satis.tutar'],
['UPDATE SET hedefi sütundur','oracle',OR('UPDATE satis SET oran = oran + p_oran WHERE id = v_kdv;','p_oran NUMBER, oran NUMBER'),'satis.oran'],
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
  assert.match(koken(OR('INSERT INTO h(a) SELECT s.tutar AS a, durum AS d FROM satis s WHERE s.durum = durum;', 'durum NUMBER'), 'oracle').k, /satis\.durum\?/);
});
test('Değişkenle süzme, SQL Server\'daki @p ile aynı bulguyu verir', () => {
  const kural = (q, d) => run(q, { dialect: d }).findings.map(f => f.rule).sort().join(), G = 'SELECT s.id FROM satis s WHERE ';
  for (const w of ['s.gun = #', 'YEAR(s.gun) = #', 's.tutar / # > 1', 's.ad LIKE #', 's.id NOT IN (#)']) assert.equal(kural(`CREATE PROCEDURE p(IN p_x INT)\nBEGIN\n ${G}${w.replace('#', 'p_x')};\nEND`, 'mysql'), kural(`CREATE PROCEDURE p @p_x int AS BEGIN\n ${G}${w.replace('#', '@p_x')};\nEND`, 'tsql').replace(/,?intDivision/, ''), w);
});

// 28 Aralık 2026, bağımsız denetim: değişken adı yordamın dışına taşıyordu; sonraki sorgunun gerçek sütunu uyarısız düşüyordu
const okunan = (sql, dialect, schema = '') => { const r = run(sql, { dialect, schema }); return [[...r.nodes.values()].filter(n => n.kind === 'table').flatMap(n => n.order.map(k => `${n.name}.${r.cols.get(k).name}`)).sort().join(' '), r]; };
const SON = '\nSELECT durum, SUM(tutar) FROM iade GROUP BY durum;', D = '\nDELIMITER ;', MB = (g, k) => `DELIMITER $$\nCREATE PROCEDURE p(IN durum VARCHAR(9))\nBEGIN\n${g}${k}`;
const TASMA = [
  ...['', 'BEGIN SET @a = 1; END;\n', 'BEGIN DECLARE y INT; SET y = 1; END;\n', 'IF durum = 1 THEN SET @a = 1; END IF;\n', 'CASE durum WHEN 1 THEN SET @a = 1; ELSE SET @a = 2; END CASE;\n', 'SET @a = CASE WHEN durum = 1 THEN 1 ELSE 2 END;\n', 'd: LOOP LEAVE d; END LOOP d;\n', 'REPEAT SET @a = 1; UNTIL @a = 1 END REPEAT;\n', 'WHILE @a < 3 DO SET @a = @a + 1; END WHILE;\n', 'START TRANSACTION; COMMIT;\n', 'DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; END;\n']
    .flatMap(g => ['END$$', 'END $$', 'END;\n$$', 'end$$'].map(k => ['mysql', MB(g, k) + D])),
  ['mysql', "CREATE PROCEDURE p(IN durum INT)\nBEGIN\n SET @a = 1;\nEND$$"], ['mysql', 'DELIMITER //\nCREATE PROCEDURE p(IN durum INT)\nBEGIN\n SET @a = 1;\nEND//' + D], ['mysql', 'DELIMITER $$\nCREATE PROCEDURE p(IN durum INT) SET @a = 1$$' + D],
  ['bigquery', MB('', 'END$$') + D], ['oracle', MB('', 'END$$') + D], ['databricks', MB('', 'END$$') + D], // lehçe yanlış seçilmiş
  ['mysql', "delimiter $$\r\ncreate procedure p(durum int)\r\nlbl: begin\r\n select 'END$$ değil';\r\nend lbl$$" + D], ['mysql', 'DELIMITER $\nCREATE TRIGGER t AFTER INSERT ON satis FOR EACH ROW\nBEGIN\n DECLARE durum INT;\nEND$' + D], ['mysql', 'DELIMITER ;;\nCREATE PROCEDURE p(durum INT)\nBEGIN\n SELECT 1;\nEND;;' + D],
  ['bigquery', "IF TRUE THEN\n BEGIN\n  DECLARE durum INT64;\n  BEGIN;\n SELECT 1;\n COMMIT;\n END;\nEND IF;"], ['oracle', "CREATE PROCEDURE p(durum NUMBER) AS LANGUAGE C EXTERNAL NAME \"x\" LIBRARY l;\n/"], ['oracle', "CREATE PACKAGE BODY pk AS durum NUMBER; PROCEDURE j AS LANGUAGE JAVA NAME 'x.y()'; BEGIN durum := 1; EXCEPTION WHEN OTHERS THEN NULL; END pk;\n/"],
  ['bigquery', "BEGIN\n DECLARE durum STRING;\n SELECT 1;\nEND;"], ['bigquery', "BEGIN\n DECLARE durum STRING;\n IF TRUE THEN SELECT CASE WHEN TRUE THEN 1 END; END IF;\n BEGIN SELECT 1; EXCEPTION WHEN ERROR THEN SELECT 2; END;\nEND;"], ['databricks', "BEGIN\n DECLARE durum STRING;\n SELECT 1;\nEND;"],
  ['oracle', 'CREATE PACKAGE BODY pk IS durum NUMBER; PROCEDURE p IS BEGIN NULL; END; BEGIN durum := 1; END pk;\n/'], ['oracle', 'CREATE PACKAGE BODY pk IS durum NUMBER; PROCEDURE p; PROCEDURE p IS PROCEDURE q IS BEGIN NULL; END; BEGIN q; END; BEGIN BEGIN durum := 1; END; END pk;\n/'], ['oracle', 'CREATE PACKAGE BODY pk IS durum NUMBER; PROCEDURE p IS BEGIN NULL; END; END pk;\n/'],
  ['oracle', 'CREATE PROCEDURE p(durum VARCHAR2) IS PROCEDURE q IS BEGIN NULL; END; BEGIN q; END;\n/'], ['postgres', "CREATE FUNCTION f(durum text) RETURNS int AS $$ BEGIN RETURN 1; END $$ LANGUAGE plpgsql;"]
];
test('Değişken adı yordamın dışına taşmaz: sonraki sorgunun sütunu kalır, not da çıkmaz', () => {
  // Yalın okuma: GROUP BY kanıtı olmadan da sütun
  for (const [d, q] of TASMA) for (const son of [SON, "\nSELECT durum, tutar FROM iade WHERE durum = 'A';"]) { const [k, r] = okunan(q + son, d); assert.equal(k, 'iade.durum iade.tutar', q); assert.equal(r.assumed.length, 0, q); }
});
test('MySQL: "$$" ile biten ad ve sayı sınırlayıcıyı içermez; bildirim yokken adın içindeki "$" ada aittir', () => {
  const [k, r] = okunan('DELIMITER $$\nCREATE VIEW v AS SELECT b FROM iade$$\nDELETE FROM satis WHERE id = 5$$' + D + '\nSELECT a$$ FROM t$;', 'mysql'); assert.equal(k, 'iade.b satis.id t$.a$$'); assert.equal(r.issues.length, 0);
});
test('İç içe: blok içindeki DECLARE yalnız kendi bloğunda, iç yordamdan sonra dıştaki parametre hâlâ değişken', () => {
  assert.equal(okunan("CREATE PROCEDURE p()\nBEGIN\n BEGIN\n  DECLARE k INT;\n  SELECT s.a FROM satis s WHERE s.b = k;\n END;\n SELECT k FROM kampanya;\nEND", 'mysql')[0], 'kampanya.k satis.a satis.b');
  assert.equal(okunan('CREATE PROCEDURE p(p_a NUMBER) IS v NUMBER; PROCEDURE ic(p_b NUMBER) IS w NUMBER; BEGIN SELECT MAX(s.id) INTO w FROM satis s WHERE s.tutar > p_b + p_a; END; BEGIN ic(1); SELECT m.id INTO v FROM musteri m WHERE m.ad = p_a; END;\n/', 'oracle')[0], 'musteri.ad musteri.id satis.id satis.tutar');
});
test('END$$ ile biten 2.000 yordam doğrusal sürede okunur', () => {
  const q = Array.from({ length: 2000 }, (_, i) => `CREATE PROCEDURE p${i}(IN p_a INT)\nBEGIN\n DECLARE v INT;\n SELECT SUM(s.tutar) INTO v FROM satis s WHERE s.id = p_a;\nEND$$\n`), sure = n => { const b = performance.now(); run(q.slice(0, n).join(''), { dialect: 'mysql' }); return performance.now() - b; };
  sure(500); const a = Math.min(sure(500), sure(500)), b = Math.min(sure(2000), sure(2000)); assert.ok(b < a * 10 + 200, `500: ${a | 0} ms, 2000: ${b | 0} ms`); // karesel olsa 16 kat
});
// Şema yokken değişken olsa anlamsız kalan yazım sütunun kanıtıdır
const ANAHTAR = { oracle: (p, g) => `CREATE PROCEDURE p(${p} VARCHAR2) IS BEGIN ${g} END;\n/`, mysql: (p, g) => `CREATE PROCEDURE p(IN ${p} INT)\nBEGIN\n ${g}\nEND$$\n`, bigquery: (p, g) => `CREATE PROCEDURE d.p(${p} STRING)\nBEGIN\n ${g}\nEND;`, databricks: (p, g) => `CREATE PROCEDURE p(${p} STRING) LANGUAGE SQL AS BEGIN ${g} END;`, postgres: (p, g) => `CREATE FUNCTION f(${p} text) RETURNS void AS $$ BEGIN ${g} END $$ LANGUAGE plpgsql;` };
for (const [ad, q, bek] of [
  ['GROUP BY', 'INSERT INTO h(a, b) SELECT durum, COUNT(*) FROM satis GROUP BY durum;', 'satis.* satis.durum'], ['GROUP BY 1', 'INSERT INTO h(a, b) SELECT durum, COUNT(*) FROM satis GROUP BY 1;', 'satis.* satis.durum'], ['GROUP BY işlev içinde', 'INSERT INTO h(b) SELECT COUNT(*) FROM satis GROUP BY UPPER(durum);', 'satis.* satis.durum'],
  ['SUM', 'INSERT INTO h(a) SELECT SUM(durum) FROM satis;', 'satis.durum'], ['COUNT DISTINCT', 'INSERT INTO h(a) SELECT COUNT(DISTINCT durum) FROM satis;', 'satis.durum'], ['MAX içinde işlev', 'INSERT INTO h(a) SELECT MAX(COALESCE(durum, 0)) FROM satis;', 'satis.durum'],
  ['iki yan >=', 'DELETE FROM satis WHERE durum >= durum;', 'satis.durum'], ['iki yan, işlev içinde', 'DELETE FROM satis WHERE UPPER(durum) = UPPER(durum);', 'satis.durum'], ['BETWEEN', 'DELETE FROM satis WHERE durum BETWEEN durum AND 9;', 'satis.durum'], ['işlev adıyla nitelenmiş', 'DELETE FROM satis WHERE durum = f.durum;', 'satis.durum'],
  ['alt sorguda, dıştaki GROUP BY', 'INSERT INTO h(a) SELECT durum FROM satis s WHERE EXISTS (SELECT 1 FROM iade i WHERE i.id = s.id AND i.tur = durum) GROUP BY durum;', 'iade.id iade.tur satis.durum satis.id']
]) test('Kanıt, sütun kalır: ' + ad, () => { for (const d in ANAHTAR) { if (d === 'mysql' || (/f\./.test(q) && /bigquery|databricks/.test(d))) continue; /* MySQL'de değişken kazanır; ötekinde a.b yapı alanıdır */ const [k, r] = okunan(ANAHTAR[d]('durum', q), d); assert.equal(k, bek, d); assert.deepEqual(r.assumed.map(x => [x.karar, x.names.join()]), [['sutun', 'durum']], d); } });
test('Toplamın içindeki gerçek değişken sütun olmaz', () => {
  for (const d in ANAHTAR) { assert.equal(okunan(ANAHTAR[d]('p_oran', 'INSERT INTO h(a) SELECT SUM(s.tutar * p_oran) FROM satis s GROUP BY s.bolge;'), d)[0], 'satis.bolge satis.tutar', d); assert.equal(okunan(ANAHTAR[d]('p_x', 'DELETE FROM satis WHERE (p_x IS NULL OR durum = p_x) AND tur = 1;'), d)[0], 'satis.durum satis.tur', d); }
});
// Aynı adda veritabanının kuralı (dayanak: docs/PROJE.md). [ad, lehçe, sql, okunan sütunlar, kararlar]
const SF = (g, b = '') => `CREATE FUNCTION f(durum text) RETURNS SETOF int LANGUAGE ${b === 'sql' ? 'sql' : 'plpgsql'} AS $$${b === 'sql' ? ` ${g} ` : `\n${b}\nBEGIN RETURN QUERY ${g}; END `}$$;`, Q = "SELECT id FROM satis WHERE durum = 'A'";
const KURAL = [
  ['Oracle: sütun', 'oracle', OR(Q + ';', 'durum VARCHAR2'), 'satis.durum satis.id', 'sutun:durum'],
  ['Oracle: p_ önekli ad değişken', 'oracle', OR("DELETE FROM satis WHERE tur = p_durum;", 'p_durum VARCHAR2'), 'satis.tur', 'degisken:p_durum'],
  ['Oracle: değer atanan ad değişken', 'oracle', OR("sinir := 5; DELETE FROM satis WHERE tutar > sinir;", 'p_x NUMBER', 'sinir NUMBER;'), 'satis.tutar', 'degisken:sinir'],
  ['Oracle: bildirimde değer verilen ad değişken', 'oracle', OR("DELETE FROM satis WHERE tutar > sinir;", 'p_x NUMBER', 'sinir CONSTANT NUMBER(5) := 5;'), 'satis.tutar', 'degisken:sinir'],
  ['Oracle: değer atanmayan yerel ad sütun', 'oracle', OR("DELETE FROM satis WHERE tutar > sinir;", 'p_x NUMBER', 'sinir NUMBER; baska NUMBER := 5;'), 'satis.sinir satis.tutar', 'sutun:sinir'],
  ['Oracle: başka yordamda atanan değer sayılmaz', 'oracle', OR('sinir := 5;', 'p_x NUMBER', 'sinir NUMBER;') + '\n' + OR('INSERT INTO h(a) SELECT tutar * sinir FROM satis;', 'sinir NUMBER'), 'satis.sinir satis.tutar', 'sutun:sinir'],
  ['Oracle: SELECT ad INTO ad', 'oracle', OR("SELECT ad INTO ad FROM musteri WHERE id = p_id; UPDATE satis SET aciklama = ad WHERE mid = p_id;", 'p_id NUMBER', 'ad VARCHAR2(50);'), 'musteri.ad musteri.id satis.mid', 'sutun:ad degisken:p_id degisken:ad,p_id'],
  ['Oracle: imlecin seçtiği ad, FETCH INTO aynı ad', 'oracle', OR("OPEN c; FETCH c INTO id; CLOSE c; DELETE FROM satis WHERE mid = id;", 'p_x NUMBER', 'id NUMBER; CURSOR c IS SELECT id FROM musteri WHERE bolge = p_x;'), 'musteri.bolge musteri.id satis.mid', 'sutun:id degisken:p_x degisken:id'],
  ['Oracle: iki tabloda tablo adı yazılmamış ad', 'oracle', OR('INSERT INTO h(a) SELECT tutar FROM satis s JOIN musteri m ON m.id = s.mid;', 'tutar NUMBER'), 'musteri.id musteri.tutar satis.mid satis.tutar', 'sutun:tutar'],
  ['Oracle: EXECUTE IMMEDIATE metni yordamın adını görmez', 'oracle', OR("EXECUTE IMMEDIATE 'DELETE FROM satis WHERE p_durum = 1';", 'p_durum VARCHAR2'), 'satis.p_durum', ''],
  ['Databricks işlevi: sütun', 'databricks', "CREATE FUNCTION f(durum STRING) RETURNS INT RETURN (SELECT MAX(s.id) FROM satis s WHERE durum = 'A');", 'satis.durum satis.id', 'sutun:durum'],
  ['Databricks: SET VAR ile atanan değişken', 'databricks', "DECLARE VARIABLE sinir INT; SET VAR sinir = 5; SELECT id FROM satis WHERE tutar > sinir;", 'satis.id satis.tutar', 'degisken:sinir'],
  ['Databricks: SET VAR (a, b) = (SELECT …) ile atanan', 'databricks', "DECLARE VARIABLE enaz INT; DECLARE VARIABLE encok INT; SET VAR (enaz, encok) = (SELECT 1, 9); SELECT id FROM satis WHERE tutar BETWEEN enaz AND encok;", 'satis.id satis.tutar', 'degisken:enaz,encok'],
  ['PostgreSQL SQL işlevi: sütun', 'postgres', SF(Q, 'sql'), 'satis.durum satis.id', 'sutun:durum'],
  ['PostgreSQL BEGIN ATOMIC: sütun', 'postgres', `CREATE FUNCTION f(durum text) RETURNS SETOF int LANGUAGE sql BEGIN ATOMIC ${Q}; END;`, 'satis.durum satis.id', 'sutun:durum'],
  ['PL/pgSQL: çalışan yordamda ad çakışmaz, değişken', 'postgres', SF(Q), 'satis.id', 'degisken:durum'],
  ['PL/pgSQL use_column', 'postgres', SF(Q, '#variable_conflict use_column'), 'satis.durum satis.id', 'sutun:durum'],
  ['PL/pgSQL use_variable', 'postgres', SF(Q, '#variable_conflict use_variable'), 'satis.id', 'kazanan:durum'],
  ['MySQL: değişken', 'mysql', MY(Q + ';', 'IN durum INT'), 'satis.id', 'kazanan:durum'],
  ['MySQL: SUM(tutar) INTO tutar değişkeni toplar', 'mysql', MY('DECLARE tutar INT; SELECT SUM(tutar) INTO tutar FROM satis WHERE mid = p_id;', 'IN p_id INT'), 'satis.mid', 'kazanan:tutar'],
  ['BigQuery yordam parametresi: sütun', 'bigquery', `CREATE PROCEDURE d.p(durum STRING)\nBEGIN\n ${Q};\nEND;`, 'satis.durum satis.id', 'sutun:durum'],
  ['BigQuery işlev argümanı: sütun', 'bigquery', `CREATE FUNCTION d.f(durum STRING) AS ((${Q}));`, 'satis.durum satis.id', 'sutun:durum'],
  ['BigQuery: değer verilmeyen DECLARE sütun', 'bigquery', `DECLARE durum STRING;\n${Q};`, 'satis.durum satis.id', 'sutun:durum'],
  ['BigQuery: p_ önekli ad değişken', 'bigquery', 'CREATE PROCEDURE d.p(p_gun DATE)\nBEGIN\n SELECT id FROM satis WHERE tarih = p_gun;\nEND;', 'satis.id satis.tarih', 'degisken:p_gun'],
  ['BigQuery: günlük betik, DEFAULT ile tarih aralığı', 'bigquery', "DECLARE baslangic DATE DEFAULT DATE '2026-01-01';\nDECLARE bitis DATE DEFAULT CURRENT_DATE();\nSELECT id FROM satis WHERE tarih >= baslangic AND tarih < bitis;", 'satis.id satis.tarih', 'degisken:baslangic,bitis'],
  ['BigQuery: SET ile atanan', 'bigquery', 'DECLARE esik INT64;\nIF TRUE THEN SET esik = 5; END IF;\nSELECT id FROM satis WHERE tutar > esik;', 'satis.id satis.tutar', 'degisken:esik'],
  ['BigQuery: SET (a, b) = … ile atanan', 'bigquery', 'DECLARE enaz, encok INT64;\nSET (enaz, encok) = (SELECT AS STRUCT 1, 9);\nSELECT id FROM satis WHERE tutar BETWEEN enaz AND encok;', 'satis.id satis.tutar', 'degisken:enaz,encok'],
  ['BigQuery: UPDATE … SET atama değildir', 'bigquery', 'DECLARE kur INT64;\nUPDATE satis SET tutar = 0 WHERE tur > kur;', 'satis.kur satis.tur', 'sutun:kur'],
  ['BigQuery: EXECUTE IMMEDIATE … INTO', 'bigquery', "DECLARE adet INT64;\nEXECUTE IMMEDIATE 'SELECT 1' INTO adet;\nSELECT id FROM satis WHERE miktar > adet;", 'satis.id satis.miktar', 'degisken:adet'],
  ['BigQuery: CALL çıkış değeri', 'bigquery', 'DECLARE adet INT64;\nCALL d.say(1, adet);\nSELECT id FROM satis WHERE miktar > adet;', 'satis.id satis.miktar', 'degisken:adet'],
  ['BigQuery: CALL\'a verilen parametreye değer atanmış sayılmaz', 'bigquery', `CREATE PROCEDURE d.p(durum STRING)\nBEGIN\n CALL d.yaz(durum); ${Q};\nEND;`, 'satis.durum satis.id', 'sutun:durum'],
  ['BigQuery: WHILE sayacı', 'bigquery', 'DECLARE i INT64 DEFAULT 0;\nWHILE i < 3 DO\n DELETE FROM satis WHERE ay = i;\n SET i = i + 1;\nEND WHILE;', 'satis.ay', 'degisken:i'],
  ['BigQuery: STRUCT değişkeninin alanı', 'bigquery', 'DECLARE ayar STRUCT<alt INT64, ust INT64> DEFAULT (1, 9);\nSELECT id FROM satis WHERE tutar BETWEEN ayar.alt AND ayar.ust;', 'satis.id satis.tutar', 'degisken:ayar.alt,ayar.ust'],
  ...['bigquery', 'databricks'].map(d => [`${d}: FOR kaydı yalnız kendi döngüsünde`, d, 'FOR r IN (SELECT id, ad FROM bolge) DO\n INSERT INTO h(a, b) SELECT tutar, r.ad FROM satis WHERE bolge_id = r.id;\nEND FOR;\nSELECT r.il FROM adres;', 'adres.r bolge.ad bolge.id satis.bolge_id satis.tutar', '']),
  ['Snowflake işlevi: belgede kural yok, değişken', 'snowflake', "CREATE FUNCTION f(durum STRING) RETURNS NUMBER AS $$ SELECT MAX(s.id) FROM satis s WHERE durum = 'A' $$;", 'satis.id', 'degisken:durum']
];
for (const [ad, d, q, bek, not] of KURAL) test('Aynı ad, şemasız: ' + ad, () => { const [k, r] = okunan(q, d); assert.equal(k, bek); assert.equal(r.assumed.map(x => `${x.karar}:${x.names.join()}`).join(' '), not); });
// Değer atanan ad da sütundur, değişken olsa koşul bütün satırlarda aynı çıkacaksa: VE ile bağlı koşulda yalnız sabitle karşılaştırılıyor
const ATA = { oracle: g => OR(`durum := 'B'; ${g}`, 'p_x NUMBER', 'durum VARCHAR2(9);'), databricks: g => `DECLARE VARIABLE durum STRING;\nSET VAR durum = 'B';\n${g}`, bigquery: g => `DECLARE durum STRING;\nSET durum = 'B';\n${g}` };
const ATA_DISI = { mysql: g => MY(`SET durum = 1; ${g}`, 'IN durum INT'), postgres: g => PG(`durum := 'B'; ${g}`, 'durum text') };
for (const [w, sutun] of [
  ["durum = 'A'", 1], ["'A' = durum", 1], ["durum <> 'A' AND s.tur = 1", 1], ["durum IN ('A', 'C') AND s.tur = 1", 1], ["s.tur = 1 AND durum LIKE 'A%'", 1], ["durum BETWEEN 'A' AND 'C'", 1], ['durum IS NULL AND s.tur = 1', 1], ["durum = UPPER('a')", 1],
  ["(durum = 'HEPSI' OR s.kod = durum)", 0], ["s.tur = 1 AND (durum = 'HEPSI' OR s.kod = durum) AND s.tip IN (1, 2)", 0], ["(durum = 'A' AND s.tur = 1) OR (durum = 'B' AND s.tur = 2)", 0], ["(durum IS NULL OR s.kod = durum)", 0],
  ["CASE WHEN durum = 'A' THEN s.x ELSE s.y END = 1", 0], ["s.kod = durum AND s.tur = 'A'", 0], ['s.kod IN (durum, 7)', 0], ['s.kod BETWEEN durum AND 9', 0], ['durum IS NOT NULL AND s.kod > durum', 0], ['durum > 0 AND s.kod >= durum', 0], ["s.id IN (SELECT k.sid FROM kalem k WHERE k.tur = durum) AND s.tur = 'A'", 0]
]) test(`Değer atanan ad: ${w} → ${sutun ? 'sütun' : 'değişken'}; MySQL ve PL/pgSQL'de hep değişken`, () => {
  for (const g of ['SELECT', 'DELETE', 'JOIN']) for (const [d, f] of Object.entries({ ...ATA, ...ATA_DISI })) {
    const [k, r] = okunan(f(g === 'SELECT' ? `INSERT INTO h(a) SELECT s.id FROM satis s WHERE ${w};` : g === 'DELETE' ? `DELETE FROM satis s WHERE ${w};` : `INSERT INTO h(a) SELECT s.id FROM satis s JOIN musteri s2 ON s2.id = s.mid AND ${w};`), d), bek = !!sutun && d in ATA;
    assert.equal(/\.durum\b/.test(k), bek, `${d} ${g}: ${k}`); assert.ok(r.assumed.some(x => x.names.includes('durum') && x.karar === (d === 'mysql' ? 'kazanan' : bek ? 'sutun' : 'degisken')), `${d} ${g} not`);
  }
});
test('Değer atanan ad: CASE ve HAVING kanıt değildir, önekli ad ve döngü sayacı değişken kalır', () => {
  for (const [d, f] of Object.entries(ATA)) for (const q of ["INSERT INTO h(a) SELECT CASE WHEN durum = 'A' THEN s.x ELSE s.y END FROM satis s;", 'INSERT INTO h(a) SELECT s.x FROM satis s GROUP BY s.x HAVING MAX(s.y) > durum;', "INSERT INTO h(a) SELECT s.x FROM satis s GROUP BY s.x HAVING durum = 'A';"]) assert.doesNotMatch(okunan(f(q), d)[0], /durum/, d + q);
  assert.equal(okunan(OR("v_kdv := 1; DELETE FROM satis WHERE v_kdv = 1 AND tur = 2;"), 'oracle')[0], 'satis.tur');
  assert.equal(okunan(OR('FOR tur IN 1..3 LOOP DELETE FROM satis WHERE tur = 1 AND kod = 2; END LOOP;'), 'oracle')[0], 'satis.kod');
});
// Yalnız başka adlı bir sütunla karşılaştırılan öneksiz parametre değişkendir: kural ancak tabloda o adda sütun varsa işler, betikte izi yok (year = y)
const PAR = { oracle: g => OR(g, 'aranan VARCHAR2'), databricks: g => ANAHTAR.databricks('aranan', g), bigquery: g => ANAHTAR.bigquery('aranan', g), postgres: g => `CREATE FUNCTION f(aranan text) RETURNS void LANGUAGE sql AS $$ ${g} $$;` };
for (const [q, sutun] of [
  ['DELETE FROM satis WHERE kod = aranan;', 0], ['DELETE FROM satis WHERE aranan <= kod AND tur = 1;', 0], ["DELETE FROM satis WHERE UPPER(ad) LIKE '%' || UPPER(aranan) || '%';", 0], ['DELETE FROM satis WHERE tarih BETWEEN aranan AND 9;', 0], ['DELETE FROM satis WHERE tur IN (aranan, 7);', 0], ["DELETE FROM satis s WHERE (aranan = 'HEPSI' OR s.kod = aranan);", 0],
  ['UPDATE satis SET tutar = 0 WHERE mid = aranan;', 0], ['INSERT INTO h(a) SELECT s.id FROM satis s JOIN kur k ON k.gun = s.gun AND k.ulke = aranan;', 0], ['INSERT INTO h(a, b) SELECT s.id, aranan FROM satis s WHERE s.gun = aranan;', 0], ['MERGE INTO h USING k ON (h.id = k.id AND h.donem = aranan) WHEN MATCHED THEN UPDATE SET a = k.a;', 0],
  ['DELETE FROM satis WHERE id IN (SELECT k.sid FROM kalem k WHERE k.tutar > aranan);', 0], ['INSERT INTO h(a) SELECT mid FROM satis GROUP BY mid HAVING SUM(tutar) > aranan;', 0],
  // sütunun kanıtı ya da sabit varsa eskisi gibi sütun
  ['DELETE FROM satis s WHERE s.aranan = aranan;', 1], ['DELETE FROM satis WHERE aranan = aranan;', 1], ["DELETE FROM satis WHERE aranan = 'A';", 1], ['DELETE FROM satis WHERE sevk < aranan AND aranan > 0;', 1], ['INSERT INTO h(a) SELECT SUM(aranan) FROM satis WHERE sevk < aranan;', 1], ['INSERT INTO h(a) SELECT aranan FROM satis WHERE sevk < aranan GROUP BY aranan;', 1], ['UPDATE satis SET aranan = 0 WHERE sevk < aranan;', 1], ['INSERT INTO h(a) SELECT s.tutar * aranan FROM satis s;', 1]
]) test(`Öneksiz parametre: ${q} → ${sutun ? 'sütun' : 'değişken'}`, () => {
  for (const [d, f] of Object.entries(PAR)) { const [k, r] = okunan(f(q), d); assert.equal(/\.aranan\b/.test(k), !!sutun, `${d}: ${k}`); if (!sutun) assert.ok(r.assumed.some(x => x.karar === 'degisken' && x.names.includes('aranan')), d + ' not'); }
});
test('Öneksiz parametre, şemada aynı adlı sütun varsa sütun', () => { for (const [d, f] of Object.entries(PAR)) { const [k, r] = okunan(f('DELETE FROM satis WHERE sevk < aranan;'), d, 'CREATE TABLE satis (sevk int, aranan int);'); assert.equal(k, 'satis.aranan satis.sevk', d); assert.equal(r.assumed.length, 0, d); } });
test('Aynı adlı tablo iki şemadaysa ve sütun birinde varsa sütun kalır, notla', () => {
  const S2 = 'CREATE TABLE a.satis (sevk int, aranan int); CREATE TABLE b.satis (baska int);';
  for (const [d, f] of Object.entries({ ...PAR, plpgsql: g => PG(g, 'aranan int') })) { const [k, r] = okunan(f('DELETE FROM satis WHERE sevk < aranan;'), d === 'plpgsql' ? 'postgres' : d, S2); assert.equal(k, 'satis.aranan satis.sevk', d); assert.deepEqual(r.assumed.map(x => x.karar), ['sutun'], d); }
});
test('BigQuery: TABLE<…> ve STRUCT<…> içindeki alan adı parametre sayılmaz', () => {
  assert.equal(okunan('CREATE TABLE FUNCTION d.f(g TABLE<sales INT64, item STRING>, item_name STRING) AS (SELECT SUM(sales) t FROM satis WHERE item = item_name GROUP BY item);', 'bigquery')[0], 'satis.item satis.sales');
  const [k, r] = okunan('CREATE PROCEDURE d.f(a ARRAY<STRUCT<x INT64, y STRING>>, z STRING)\nBEGIN\n SELECT id FROM satis WHERE y = z AND x > 1;\nEND;', 'bigquery'); assert.equal(k, 'satis.id satis.x satis.y'); assert.deepEqual(r.assumed.map(x => x.names.join()), ['z']);
});
test('PostgreSQL kuralı gerçek veritabanında: SQL işlevinde sütun, PL/pgSQL varsayılanında hata, use_column ve use_variable', t => {
  const pg = pgAc(); if (!pg) return t.skip('yerel PostgreSQL yok');
  try {
    pg.sor("CREATE TABLE satis (id int, durum text); INSERT INTO satis VALUES (1, 'A'), (2, 'B');");
    // parametre 'A' gönderilir: değişken okunursa iki satır, sütun okunursa bir satır
    const sor = q => { pg.sor('DROP FUNCTION IF EXISTS f(text);'); const h = pg.sor(q); return h && h.hata ? h : pg.sor("SELECT string_agg(f::text, ',') FROM f('A');"); };
    assert.equal(sor(SF(Q, 'sql')).trim(), '1'); assert.equal(sor(`CREATE FUNCTION f(durum text) RETURNS SETOF int LANGUAGE sql BEGIN ATOMIC ${Q}; END;`).trim(), '1');
    assert.match(sor(SF(Q)).hata, /column reference "durum" is ambiguous/);
    assert.equal(sor(SF(Q, '#variable_conflict use_column')).trim(), '1'); assert.equal(sor(SF(Q, '#variable_conflict use_variable')).trim(), '1,2');
  } finally { pg.kapat(); }
});
test('Aynı ad, şemayla: sütunun kazandığı yerde sütun ve not yok; MySQL ve use_variable değişken okur ve bunu söyler; tabloda o ad yoksa hiçbirinde not yok', () => {
  const S1 = 'CREATE TABLE satis (id int, durum varchar(9));', S0 = 'CREATE TABLE satis (id int, tur varchar(9));';
  for (const [d, q, bek, not] of [['oracle', OR(Q + ';', 'durum VARCHAR2'), 'satis.durum satis.id', ''], ['bigquery', `DECLARE durum STRING DEFAULT 'B';\n${Q};`, 'satis.durum satis.id', ''], ['postgres', SF(Q, 'sql'), 'satis.durum satis.id', ''], ['mysql', MY(Q + ';', 'IN durum INT'), 'satis.id', 'kazanan'], ['postgres', SF(Q, '#variable_conflict use_variable'), 'satis.id', 'kazanan']]) {
    const [k, r] = okunan(q, d, S1); assert.equal(k, bek, q); assert.equal(r.assumed.map(x => x.karar).join(), not, q);
    const [k0, r0] = okunan(q, d, S0); assert.equal(k0, 'satis.id', q); assert.equal(r0.assumed.length, 0, q);
  }
});
test('Önekli değişken GROUP BY ya da iki yanlı karşılaştırma yüzünden sütun sanılmaz', () => {
  for (const d in ANAHTAR) {
    assert.equal(okunan(ANAHTAR[d]('p_donem', 'INSERT INTO h(a, b) SELECT p_donem, SUM(s.tutar) FROM satis s GROUP BY p_donem;'), d)[0], 'satis.tutar', d);
    assert.equal(okunan(ANAHTAR[d]('v_bos', 'DELETE FROM satis WHERE COALESCE(a, v_bos) <> COALESCE(b, v_bos);'), d)[0], 'satis.a satis.b', d);
    if (d !== 'mysql') assert.equal(okunan(ANAHTAR[d]('bos', 'DELETE FROM satis s WHERE COALESCE(s.a, bos) <> COALESCE(s.b, bos);'), d)[1].assumed.length, 1, d);
  }
});
test('Kanıtsız "değişken" kararı söylenir (TR, EN, belge); şema yapıştırılınca ve @p yazımında not yoktur', () => {
  const q = ANAHTAR.oracle('p_x', "INSERT INTO h(a) SELECT s.tutar FROM satis s WHERE s.tur = p_x AND durum = 'A';").replace('(p_x VARCHAR2)', '(p_x VARCHAR2, durum VARCHAR2)'), r = run(q, { dialect: 'oracle' }), i = r.stats.find(s => s.mappable).index;
  assert.equal(assumedText(r, i, 'tr'), 'p_x: değişken sayıldı; emin olmak için şemayı yapıştırın. Tabloda aynı adlı sütun varsa o gösterilir. durum: sütun sayıldı; emin olmak için şemayı yapıştırın. Tabloda bu adda sütun yoksa yordam değişkeni sayılır.'); assert.match(assumedText(r, null, 'en'), /^line 1 · p_x: treated as a variable; paste the schema to be sure\..* durum: treated as a column; paste the schema to be sure\./);
  for (const l of ['tr', 'en']) assert.ok(docMarkdown(r, l).includes(assumedText(r, i, l)));
  assert.ok(!issueList(r, 'tr').some(x => /durum/.test(x.label)), 'okunamayan parça sayılmaz');
  const s = run(q, { dialect: 'oracle', schema: 'CREATE TABLE satis (tutar number, tur varchar2(9), durum varchar2(9));' }); assert.equal(s.assumed.length, 0); assert.equal(okunan(q, 'oracle', 'CREATE TABLE satis (tutar number, tur varchar2(9), durum varchar2(9));')[0], 'satis.durum satis.tur satis.tutar');
  assert.equal(run('CREATE PROC p @durum int AS SELECT id FROM satis WHERE tur = @durum', { dialect: 'tsql' }).assumed.length, 0);
});
test('Seçilen değişken çıktıda adını korur', () => { const r = run(ANAHTAR.oracle('p_x', 'INSERT INTO h SELECT p_x, s.a FROM satis s;'), { dialect: 'oracle' }), s = r.stats.find(x => x.mappable); assert.deepEqual(outputsOf(r, s.index).map(o => o.name), ['p_x', 'a']); });
