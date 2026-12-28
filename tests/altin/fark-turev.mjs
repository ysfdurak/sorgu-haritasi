// Bir SQL'in otomatik türevleri. Doğru cevap bilinmez ve gerekmez: iki sürümün aynı davranıp davranmadığına bakılır.
const LEHCE = ['tsql', 'postgres', 'mysql', 'oracle', 'bigquery', 'snowflake', 'databricks', 'sqlite'];
/** Metin, tırnaklı ad ve yorum dışındaki parçaları değiştirir. */
const disarida = (sql, f) => sql.split(/('(?:[^'\\]|''|\\.)*'|"(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?\*\/|\$\$[\s\S]*?\$\$|\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\})/).map((x, i) => (i % 2 ? x : f(x))).join('');
const govde = sql => sql.trim().replace(/;\s*$/, '');
const secim = sql => /^\s*(SELECT|WITH)\b/i.test(sql) && !/;\s*\S/.test(sql) && !/\bINTO\b/i.test(sql);
const takma = sql => { const n = {}; disarida(sql, x => { for (const m of x.matchAll(/\b([a-z]\w{0,3})\./gi)) n[m[1]] = (n[m[1]] ?? 0) + 1; return x; }); return Object.entries(n).sort((a, b) => b[1] - a[1]).map(x => x[0]); };
const degis = (sql, ad, yeni) => { let k = 0; return disarida(sql, x => x.replace(new RegExp(`\\b${ad}\\b`, 'g'), () => (typeof yeni === 'function' ? yeni(k++) : yeni))); };

const TUREV = {
  'büyük harf': s => disarida(s, x => x.toUpperCase()),
  'küçük harf': s => disarida(s, x => x.toLowerCase()),
  'takma ad': s => { const [a] = takma(s); return a && degis(s, a, 'zq'); },
  'takma ad öteki kaynağın adı': s => { const [a, b] = takma(s); return a && b && degis(degis(degis(s, a, 'zq9'), b, a), 'zq9', b); },
  'Türkçe ad, iki yazılış': s => { const [a] = takma(s); return a && degis(s, a, k => (k % 2 ? 'isim' : 'İsim')); },
  'araya yorum': s => disarida(s, x => x.replace(/,/g, ', /* a, b */').replace(/\bFROM\b/gi, m => `-- not 'x\n${m}`)),
  'diyez yorumu': s => disarida(s, x => x.replace(/\n/g, ' # not: SELECT 1\n')),
  'boş satırlar': s => '\n\n' + disarida(s, x => x.replace(/\n/g, '\n\n')),
  'CRLF': s => s.replace(/\r?\n/g, '\r\n'),
  'tek satır': s => !/--|#/.test(s) && s.replace(/\s*\n\s*/g, ' '),
  'alt sorguya sarma': s => secim(s) && `SELECT sar.* FROM (\n${govde(s)}\n) sar`,
  'CTE\'ye sarma': s => secim(s) && !/^\s*WITH/i.test(s) && `WITH sar AS (\n${govde(s)}\n)\nSELECT * FROM sar`,
  'görünüm': s => secim(s) && `CREATE VIEW sar_v AS\n${govde(s)}`,
  'eklemeye sarma': s => secim(s) && !/^\s*WITH/i.test(s) && `INSERT INTO sar_h\n${govde(s)}`,
  'geçici tablo ve yordam': s => secim(s) && !/^\s*WITH/i.test(s) && `CREATE PROCEDURE sar_p AS\nBEGIN\n  INSERT INTO #sar\n  ${govde(s)};\n  SELECT g.* FROM #sar g;\nEND`,
  'önünde ve ardında ifade': s => `SELECT 1 AS once FROM ilk;\n${govde(s)};\nDELETE FROM son WHERE id = 1;`,
  'sonu kesik': s => s.slice(0, Math.floor(s.length * .7)),
  'koşul ekli': s => secim(s) && /\bWHERE\b/i.test(s) && disarida(s, x => x.replace(/\bWHERE\b/i, m => `${m} 1 = 1 AND`))
};
// Yapıştırılan şemanın türevleri: tanım başka şemadaki aynı adlı tablonun olabilir, ya da iki şemada birden vardır
const TABLO = /(\bCREATE\s+TABLE\s+)(?:\w+\.)*(\w+)(?=\s*\()/gi;
const SEMA = {
  'tanım başka şemada': s => s.replace(TABLO, '$1zqs.$2'),
  'aynı ad iki şemada': s => { const t = [...s.matchAll(TABLO)].map(m => `CREATE TABLE zqt.${m[2]} (zq_a int);`); return t.length ? `${s.replace(TABLO, '$1zqs.$2').replace(/;?\s*$/, ';')}\n${t.join('\n')}` : s; }
};
const ADLAR = Object.keys(TUREV);

/** Her girdi için sırayla değişen türevler ve iki başka lehçe. Aynı girdi her koşuda aynı türevleri verir. */
export function turevler(l, kez = 3) {
  const cikti = [], var_ = new Set(), ekle = x => { const k = x.lehce + '|' + x.sema + '|' + x.sql; if (x.sql && !var_.has(k)) { var_.add(k); cikti.push(x); } };
  for (const x of l) ekle({ ...x, turev: '' });
  l.forEach(x => {
    const i = [...x.lehce + x.sql].reduce((h, c) => (h * 31 + c.codePointAt(0)) >>> 0, 7) % 9973; // içerikten: yeni test eklemek öteki girdilerin türevini değiştirmez
    if (x.sql.length > 6000) return;
    let n = 0; for (let j = 0; n < kez && j < ADLAR.length; j++) { const ad = ADLAR[(i * 5 + j) % ADLAR.length], sql = TUREV[ad](x.sql); if (sql && sql !== x.sql) { ekle({ ...x, sql, turev: ad }); n++; } }
    const d = Math.max(0, LEHCE.indexOf(x.lehce)); ekle({ ...x, lehce: LEHCE[(d + 1 + (i % 7)) % 8], turev: 'başka lehçe' });
    if (x.sema) for (const [ad, f] of Object.entries(SEMA)) { const sema = f(x.sema); if (sema !== x.sema) ekle({ ...x, sema, turev: ad }); }
  });
  return cikti;
}
