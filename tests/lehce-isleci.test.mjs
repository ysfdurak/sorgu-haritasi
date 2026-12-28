// Bitişik yazılmış işleç, yanındaki parametreyle birleşip başka lehçenin işleci sanılmaz (28 Aralık 2026).
// T-SQL'de "oran<@k" PostgreSQL'in "<@" işleci okunuyordu: olmayan satis.k sütunu uyarısız haritaya giriyordu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';
import { DIALECTS } from '../web/js/lexer.js';

const okunan = (kosul, dialect) => { const r = run(`SELECT id FROM satis WHERE ${kosul}`, { dialect }); return [...r.nodes.values()].filter(n => n.kind === 'table').flatMap(n => n.order.map(k => r.cols.get(k).name)).sort().join() + (r.issues.length ? ' !' + r.issues[0].text : ''); };
const ISLEC = ['=', '<', '>', '<=', '>=', '<>', '!=', '=-', '<-', '>-', '>=-'], ARITMETIK = ['+', '-', '*', '/', '%', '||'];
// Parametrenin lehçedeki yazımları. PostgreSQL'in kendisinde "@k" yoktur; sürücü (Npgsql) yazımıdır ve "oran<@k" orada gerçekten "içinde mi" işlecidir
const PARAM = { '@k': ['tsql', 'mysql', 'bigquery', 'sqlite', 'snowflake', 'databricks', 'postgres'], '?': DIALECTS, ':k': DIALECTS, '$1': ['postgres'], '@@ROWCOUNT': ['tsql'], '&k': ['oracle'], '?1': ['sqlite'], "@'k'": ['mysql'] };
for (const [p, lehceler] of Object.entries(PARAM)) for (const d of lehceler) test(`${d}: bitişik ${p} sütun olmaz`, () => {
  for (const o of ISLEC) if (!(d === 'postgres' && o === '<' && p === '@k')) { assert.equal(okunan(`oran${o}${p}`, d), 'id,oran', o); assert.equal(okunan(`oran ${o} ${p}`, d), 'id,oran', o + ' boşluklu'); }
  for (const o of ARITMETIK) assert.equal(okunan(`oran${o}${p} > 3`, d), 'id,oran', o);
});
test('Gerçek işleçler yerinde: PostgreSQL <@ @> ? ?| -> ->> ^@ @@, MySQL -> ->> <=> &&, T-SQL !< !>', () => {
  for (const k of ['a<@b', 'a <@ b', 'a@>b', 'a ? b', "a ?| b", 'a->b', 'a->>b', 'a^@b', 'a@@b', 'a&&b']) assert.equal(okunan(k, 'postgres'), 'a,b,id', k);
  for (const k of ['a<=>b', 'a&&b', 'a=!b', 'a=!~b', 'a!=~b']) assert.equal(okunan(k, 'mysql'), 'a,b,id', k);
  assert.equal(okunan("a->'$.x' = b", 'mysql'), 'a,b,id'); assert.equal(okunan('a!<@k AND b!>@m', 'tsql'), 'a,b,id'); assert.equal(okunan('a<@k+b', 'tsql'), 'a,b,id');
});
test('Tahmin yanlış lehçeyi verse de boşluklu "a <@ b" iki sütunu korur', () => { for (const d of ['tsql', 'mysql', 'sqlite']) assert.equal(okunan('a <@ b', d), 'a,b,id', d); });
