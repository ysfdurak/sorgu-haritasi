// Sorgu Haritası: hataya dayanıklı SQL ayrıştırıcı (özyinelemeli iniş).
// Amaç bir derleyici değil, haritalama: ifadelerin tamamı yerine kaynaklar, join'ler,
// seçilen sütunlar ve ifadelerdeki sütun başvuruları tutulur. Tanınmayan bir parça
// ayrıştırmayı durdurmaz: atlanır, "issues" listesine yazılır ve kalan okunur.
import { tokenize } from './lexer.js';

const RESERVED = new Set(('SELECT FROM WHERE GROUP HAVING ORDER BY LIMIT OFFSET FETCH UNION INTERSECT EXCEPT MINUS JOIN INNER LEFT RIGHT FULL CROSS OUTER ON USING NATURAL APPLY WINDOW QUALIFY INTO AS AND OR NOT IN IS NULL LIKE ILIKE RLIKE REGEXP BETWEEN CASE WHEN THEN ELSE END WITH VALUES SET UPDATE DELETE INSERT CREATE ALTER DROP OPTION FOR CONNECT START PIVOT UNPIVOT RETURNING TOP DISTINCT ALL EXISTS LATERAL STRAIGHT_JOIN OVER DECLARE BEGIN IF WHILE EXEC EXECUTE MERGE TRUNCATE USE PRINT RETURN GRANT REVOKE COMMIT ROLLBACK TABLESAMPLE GO OUTPUT MATCH_RECOGNIZE').split(' '));
const STMT_START = new Set('SELECT WITH INSERT UPDATE DELETE MERGE CREATE ALTER DROP DECLARE SET IF WHILE BEGIN END EXEC EXECUTE TRUNCATE USE PRINT RETURN GRANT REVOKE COMMIT ROLLBACK ELSE RAISERROR THROW OPEN CLOSE DEALLOCATE CALL EXPLAIN PRAGMA VACUUM ANALYZE COMMENT REPLACE'.split(' '));
const CLAUSE_STOP = new Set('FROM WHERE GROUP HAVING ORDER LIMIT OFFSET FETCH UNION INTERSECT EXCEPT MINUS WINDOW QUALIFY INTO JOIN INNER LEFT RIGHT FULL CROSS OUTER ON USING NATURAL WHEN THEN ELSE END SELECT FOR OPTION CONNECT START PIVOT UNPIVOT RETURNING GO STRAIGHT_JOIN OUTPUT'.split(' '));
const NILADIC = new Set('CURRENT_DATE CURRENT_TIME CURRENT_TIMESTAMP CURRENT_USER SESSION_USER SYSTEM_USER SYSDATE SYSTIMESTAMP LOCALTIME LOCALTIMESTAMP ROWNUM USER'.split(' '));
const DATEPART_FNS = new Set('DATEADD DATEDIFF DATEDIFF_BIG DATEPART DATENAME DATETRUNC DATE_TRUNC DATE_DIFF DATE_ADD DATE_SUB DATETIME_DIFF DATETIME_TRUNC TIMESTAMP_DIFF TIMESTAMP_TRUNC TIMESTAMPDIFF TIMESTAMPADD LAST_DAY EXTRACT DATE_BUCKET'.split(' '));
const DATE_UNIT = /^(year|yy|yyyy|quarter|qq|q|month|mm|m|dayofyear|dy|y|day|dd|d|week|wk|ww|isowk|isoww|iso_week|isoweek|isoyear|weekday|dw|w|hour|hh|minute|mi|n|second|ss|s|millisecond|ms|microsecond|mcs|nanosecond|ns|date|time|datetime|tzoffset|tz)$/i;
const JOIN_HINT = new Set(['HASH', 'LOOP', 'MERGE', 'REMOTE']);
const COMP_OPS = new Set(['=', '<>', '!=', '<', '>', '<=', '>=', '<=>', '~', '!~', '~*', '!~*', '*=', '=*', '@>', '<@', '&&']);
const TABLE_HINTS = new Set('NOLOCK READUNCOMMITTED UPDLOCK HOLDLOCK ROWLOCK PAGLOCK TABLOCK TABLOCKX READPAST XLOCK NOWAIT INDEX FORCESEEK FORCESCAN SERIALIZABLE READCOMMITTED REPEATABLEREAD SNAPSHOT NOEXPAND'.split(' '));

export const LIMITS = { chars: 2_000_000 };

export function parse(sql, dialect = 'tsql') {
  if (sql.length > LIMITS.chars) throw Object.assign(new Error('tooLarge'), { code: 'tooLarge' });
  const p = new Parser(tokenize(sql, dialect), dialect, sql);
  return p.script();
}

class Parser {
  constructor(toks, dialect, sql) {
    this.k = toks; this.i = 0; this.d = dialect; this.sql = sql; this.issues = []; this.lastEnd = 0; this.ids = 0; this.guard = 0;
  }
  // --- belirteç yardımcıları ---
  peek(o = 0) { return this.k[this.i + o]; }
  next() { const t = this.k[this.i++]; if (t) this.lastEnd = t.e; return t; }
  eof() { return this.i >= this.k.length; }
  isW(t, ...ws) { return !!t && t.t === 'word' && (ws.length === 0 || ws.includes(t.u)); }
  atW(...ws) { return this.isW(this.peek(), ...ws); }
  atOp(v, o = 0) { const t = this.peek(o); return !!t && t.t === 'op' && t.v === v; }
  eatW(...ws) { if (this.atW(...ws)) return this.next(); return null; }
  eatOp(v) { if (this.atOp(v)) return this.next(); return null; }
  expectOp(v) { if (this.eatOp(v)) return true; this.issue('expected', this.peek(), v); return false; }
  issue(code, tok, extra) { if (this.issues.length < 500) this.issues.push({ code, line: tok ? tok.line : this.lineEnd(), text: tok ? this.sql.slice(tok.s, Math.min(tok.e, tok.s + 40)) : '', extra }); }
  lineEnd() { const t = this.k[this.k.length - 1]; return t ? t.line : 1; }
  span(node, st) { node.s = st ? st.s : this.lastEnd; node.end = Math.max(this.lastEnd, node.s); node.line = st ? st.line : this.lineEnd(); return node; }
  isIdent(t) { return !!t && (t.t === 'qid' || (t.t === 'word' && !RESERVED.has(t.u))); }
  isNameTok(t) { return !!t && (t.t === 'qid' || t.t === 'word'); }
  skipBalanced() {
    // ( ile başlayan bloğu eşleşen ) dahil atlar
    if (!this.atOp('(') && !this.atOp('[')) return;
    const open = this.peek().v, close = open === '(' ? ')' : ']';
    let depth = 0;
    while (!this.eof()) {
      const t = this.next();
      if (t.t === 'op' && t.v === open) depth++;
      else if (t.t === 'op' && t.v === close) { depth--; if (depth === 0) return; }
    }
  }
  skipAngle() { let depth = 0; while (!this.eof()) { const t = this.next(); if (t.v === '<') depth++; else if (t.v === '>') { depth--; if (depth <= 0) return; } else if (t.v === '>>') { depth -= 2; if (depth <= 0) return; } } }

  // --- betik ---
  script() {
    const stmts = [];
    while (!this.eof()) {
      const t = this.peek();
      if ((t.t === 'op' && t.v === ';') || t.t === 'go') { this.next(); continue; }
      const before = this.i;
      let st = null;
      try { st = this.statement(); } catch (e) { if (e && e.code === 'tooDeep') { this.issue('tooDeep', t); this.skipStatement(); } else throw e; }
      if (st) { st.index = stmts.length; stmts.push(st); }
      if (this.i === before) this.next();
    }
    return { statements: stmts, issues: this.issues, dialect: this.d };
  }

  deep() { if (++this.guard > 400) { this.guard = 0; throw Object.assign(new Error('tooDeep'), { code: 'tooDeep' }); } }
  undeep() { this.guard--; }

  statement() {
    const st = this.peek();
    if (this.atW('WITH', 'SELECT') || (this.atOp('(') && this.looksQuery(1))) {
      const q = this.query();
      if (!q.body && q.ctes.length) {
        // T-SQL: WITH ... INSERT/UPDATE/DELETE/MERGE — CTE'ler bu ifadeye aittir
        const inner = this.atW('INSERT', 'UPDATE', 'DELETE', 'MERGE') ? this.statement() : null;
        if (inner) { inner.withCtes = q.ctes; inner.s = st.s; inner.line = st.line; return inner; }
        return this.span({ kind: 'select', query: q, target: null }, st);
      }
      const kind = q.into ? 'select_into' : 'select';
      return this.span({ kind, query: q, target: q.into || null }, st);
    }
    if (this.atW('INSERT', 'REPLACE') && !(this.peek(1) && this.peek(1).v === '(')) return this.insert(st);
    if (this.atW('UPDATE')) return this.update(st);
    if (this.atW('DELETE')) return this.del(st);
    if (this.atW('MERGE') && this.d !== 'mysql' && this.d !== 'sqlite') return this.merge(st);
    if (this.atW('CREATE', 'ALTER')) return this.create(st);
    if (this.atW('IF', 'WHILE', 'ELSIF')) {
      this.next(); this.procNote(st); this.expr(); this.eatW('THEN', 'LOOP'); return null;
    }
    if (this.atW('BEGIN')) { this.next(); this.eatW('TRAN', 'TRANSACTION', 'TRY', 'CATCH', 'ATOMIC', 'DISTRIBUTED', 'WORK'); this.eatW('TRANSACTION'); return null; }
    if (this.atW('END')) { this.next(); this.eatW('TRY', 'CATCH', 'IF', 'LOOP', 'WHILE', 'TRAN', 'TRANSACTION'); return null; }
    if (this.atW('ELSE')) { this.next(); return null; }
    if (this.atW('EXEC', 'EXECUTE')) {
      const t = this.peek(1);
      if (t && (t.t === 'str' || (t.t === 'op' && t.v === '(') || (t.t === 'word' && /^sp_executesql$/i.test(t.v)))) this.issue('dynamicSql', st);
    }
    if (this.atW('DECLARE', 'SET') && this.d !== 'tsql' && this.d !== 'mysql') this.procNote(st);
    return this.skipStatement(st);
  }
  procNote(tok) { if (!this.procNoted) { this.procNoted = true; this.issue('procedural', tok); } }

  looksQuery(o) { let j = o; while (this.atOp('(', j)) j++; return this.isW(this.peek(j), 'SELECT', 'WITH', 'VALUES'); }

  skipStatement(st) {
    st = st || this.peek();
    const first = this.peek();
    let depth = 0, prevLine = first ? first.line : 0, n = 0;
    while (!this.eof()) {
      const t = this.peek();
      if (t.t === 'op' && t.v === '(') depth++;
      else if (t.t === 'op' && t.v === ')') depth = Math.max(0, depth - 1);
      if (depth === 0 && ((t.t === 'op' && t.v === ';') || t.t === 'go')) break;
      if (depth === 0 && n > 0 && t.t === 'word' && STMT_START.has(t.u) && t.line > prevLine) break;
      prevLine = t.line; this.next(); n++;
    }
    const keyword = first && first.t === 'word' ? first.u : (first ? first.v : '');
    return this.span({ kind: 'other', keyword }, st);
  }

  // --- ad ---
  objectName() {
    const st = this.peek(); const parts = [];
    const take = () => {
      const t = this.peek();
      if (this.isNameTok(t)) { this.next(); if (t.t === 'qid' && t.bq && t.v.includes('.')) parts.push(...t.v.split('.')); else parts.push(t.v); return true; }
      if (t && t.t === 'param' && this.d === 'tsql') { this.next(); parts.push(t.v); return true; }
      return false;
    };
    if (!take()) return null;
    while (this.atOp('.') && (this.isNameTok(this.peek(1)) || this.atOp('.', 1))) {
      this.next();
      if (this.atOp('.')) { parts.push(''); continue; }
      if (!take()) break;
    }
    // Oracle veritabanı bağı: tablo@bag
    const t = this.peek();
    if (t && t.t === 'param' && t.v.startsWith('@') && t.s === this.lastEnd) this.next();
    return this.span({ parts, name: parts.filter(Boolean).join('.') }, st);
  }
  ident() { const t = this.peek(); if (this.isNameTok(t)) { this.next(); return t.v; } return null; }
  aliasOpt(allowStr) {
    if (this.eatW('AS')) { const t = this.peek(); if (this.isNameTok(t) || (t && t.t === 'str')) { this.next(); return t.v; } return null; }
    const t = this.peek();
    if (this.isIdent(t)) { this.next(); return t.v; }
    if (allowStr && t && t.t === 'str' && this.d === 'tsql') { this.next(); return t.v; }
    return null;
  }
  nameList() { const out = []; if (!this.eatOp('(')) return out; while (!this.eof() && !this.atOp(')')) { const n = this.ident(); if (n) out.push(n); else this.next(); this.eatOp(','); } this.eatOp(')'); return out; }

  // --- INSERT / UPDATE / DELETE / CREATE ---
  insert(st) {
    this.next();
    if (this.atW('ALL', 'FIRST') && this.d === 'oracle') { this.issue('unsupported', st, 'INSERT ALL'); return this.skipStatement(st); }
    this.eatW('IGNORE', 'OR'); this.eatW('REPLACE', 'IGNORE', 'ROLLBACK', 'ABORT', 'FAIL'); this.eatW('INTO', 'OVERWRITE'); this.eatW('TABLE');
    const target = this.objectName();
    let columns = null;
    if (this.atOp('(') && !this.looksQuery(1)) columns = this.nameList();
    if (this.atW('OUTPUT')) { while (!this.eof() && !this.atW('SELECT', 'WITH', 'VALUES') && !this.atOp(';')) this.next(); }
    let query = null;
    if (this.atW('WITH', 'SELECT') || (this.atOp('(') && this.looksQuery(1))) query = this.query();
    else if (this.atW('VALUES')) query = { type: 'query', ctes: [], body: this.values(), orderBy: [], limit: null };
    else if (this.atW('EXEC', 'EXECUTE')) this.skipStatement();
    else if (this.atW('DEFAULT')) { this.next(); this.eatW('VALUES'); }
    if (this.atW('ON')) { this.skipStatement(); }
    if (this.atW('RETURNING')) this.skipStatement();
    return this.span({ kind: 'insert', target, columns, query }, st);
  }
  update(st) {
    this.next();
    this.topClause();
    const target = this.tablePrimary();
    const sets = [];
    if (this.eatW('SET')) {
      do {
        const s0 = this.peek();
        let col;
        if (this.atOp('(')) { col = { k: 'row', items: this.nameList().map(n => ({ k: 'col', parts: [n] })) }; }
        else col = this.primary();
        if (this.atOp('=') || this.atOp('+=') || this.atOp('-=')) this.next(); else this.issue('expected', this.peek(), '=');
        const e = this.expr();
        sets.push(this.span({ col, e }, s0));
      } while (this.eatOp(','));
    }
    if (this.atW('OUTPUT')) { while (!this.eof() && !this.atW('FROM', 'WHERE') && !this.atOp(';')) this.next(); }
    const from = this.atW('FROM') ? (this.next(), this.fromList()) : [];
    const where = this.eatW('WHERE') ? this.expr() : null;
    if (this.atW('RETURNING', 'OPTION')) this.skipStatement();
    return this.span({ kind: 'update', target, sets, from, where }, st);
  }
  del(st) {
    this.next();
    this.topClause();
    // DELETE [FROM] hedef [FROM ...] | DELETE FROM t USING ... | MySQL: DELETE t1 FROM t1 JOIN ...
    this.eatW('FROM');
    const target = this.tablePrimary();
    let from = [];
    if (this.atW('OUTPUT')) { while (!this.eof() && !this.atW('FROM', 'WHERE') && !this.atOp(';')) this.next(); }
    if (this.atW('FROM', 'USING')) { this.next(); from = this.fromList(); }
    const where = this.eatW('WHERE') ? this.expr() : null;
    if (this.atW('RETURNING', 'OPTION', 'LIMIT', 'ORDER')) this.skipStatement();
    return this.span({ kind: 'delete', target, from, where }, st);
  }
  // MERGE hedef USING kaynak ON koşul WHEN [NOT] MATCHED [BY TARGET|SOURCE] [AND k] THEN UPDATE SET … | INSERT (…) VALUES (…) | DELETE
  // T-SQL, Oracle, PostgreSQL 15+, BigQuery, Snowflake. Haritada UPDATE gibi gösterilir: hedef, kaynak, SET/INSERT sütunları.
  merge(st) {
    this.next();
    this.topClause();
    this.eatW('INTO');
    const target = this.tablePrimary();
    if (!this.eatW('USING')) { this.issue('expected', this.peek(), 'USING'); return this.skipStatement(st); }
    const source = this.tablePrimary();
    const on = this.eatW('ON') ? this.expr() : null;
    const sets = [], conds = [], actions = [];
    while (this.atW('WHEN')) {
      this.next();
      const not = !!this.eatW('NOT');
      if (!this.eatW('MATCHED')) { this.issue('expected', this.peek(), 'MATCHED'); break; }
      let by = null;
      if (this.eatW('BY')) { by = this.peek() ? this.peek().u : null; this.next(); }
      if (this.eatW('AND')) conds.push(this.expr());
      if (!this.eatW('THEN')) { this.issue('expected', this.peek(), 'THEN'); break; }
      if (this.atW('UPDATE')) {
        this.next(); this.eatW('SET'); actions.push('UPDATE');
        do {
          const s0 = this.peek();
          const col = this.primary();
          if (this.atOp('=')) this.next(); else this.issue('expected', this.peek(), '=');
          sets.push(this.span({ col, e: this.expr() }, s0));
        } while (this.eatOp(','));
        if (this.eatW('WHERE')) conds.push(this.expr()); // Oracle
        if (this.atW('DELETE')) { this.next(); if (this.eatW('WHERE')) conds.push(this.expr()); actions.push('DELETE'); } // Oracle
      } else if (this.atW('INSERT')) {
        this.next(); actions.push('INSERT');
        const cols = this.atOp('(') ? this.nameList() : null;
        if (this.eatW('VALUES')) {
          const s0 = this.peek();
          this.expectOp('(');
          const vals = [];
          if (!this.atOp(')')) do { vals.push(this.expr()); } while (this.eatOp(','));
          this.expectOp(')');
          vals.forEach((e, k) => sets.push(this.span({ col: { k: 'col', parts: [cols && cols[k] ? cols[k] : `(${k + 1}. değer)`] }, e }, s0)));
          if (this.eatW('WHERE')) conds.push(this.expr()); // Oracle
        } else if (this.atW('ROW')) { this.next(); } // BigQuery: INSERT ROW
        else this.eatW('DEFAULT') && this.eatW('VALUES');
      } else if (this.atW('DELETE')) { this.next(); actions.push('DELETE'); }
      else if (this.atW('DO')) { this.next(); this.eatW('NOTHING'); actions.push('NOTHING'); } // PostgreSQL
      else { this.issue('unexpected', this.peek()); break; }
      void not; void by;
    }
    if (this.atW('OUTPUT', 'RETURNING', 'OPTION', 'LOG')) this.skipStatement();
    return this.span({ kind: 'merge', target, sets, from: [source], where: on, conds, actions: [...new Set(actions)] }, st);
  }
  topClause() {
    if (this.atW('TOP')) { this.next(); if (this.atOp('(')) this.skipBalanced(); else this.next(); this.eatW('PERCENT'); }
  }
  create(st) {
    this.next();
    if (this.eatW('OR')) this.eatW('REPLACE', 'ALTER');
    while (this.atW('TEMP', 'TEMPORARY', 'MATERIALIZED', 'SECURE', 'RECURSIVE', 'GLOBAL', 'LOCAL', 'UNLOGGED', 'TRANSIENT', 'VOLATILE', 'EXTERNAL', 'FORCE', 'NOFORCE', 'DEFINER', 'ALGORITHM', 'SQL', 'SECURITY', 'EDITIONABLE', 'NONEDITIONABLE')) {
      const t = this.next();
      if ((t.u === 'DEFINER' || t.u === 'ALGORITHM') && this.eatOp('=')) { this.next(); if (this.atOp('@')) { this.next(); this.next(); } }
      if (t.u === 'SQL' || t.u === 'SECURITY') this.next();
    }
    if (this.atW('VIEW')) {
      this.next(); this.ifNotExists();
      const target = this.objectName();
      let columns = null;
      if (this.atOp('(')) columns = this.nameList();
      while (!this.eof() && !this.atW('AS') && !this.atOp(';')) this.next();
      this.eatW('AS');
      const query = (this.atW('WITH', 'SELECT') || this.atOp('(')) ? this.query() : null;
      if (this.atW('WITH')) { this.next(); this.eatW('CHECK', 'CASCADED', 'LOCAL'); this.eatW('CHECK'); this.eatW('OPTION'); }
      return this.span({ kind: 'view', target, columns, query }, st);
    }
    if (this.atW('TABLE')) {
      this.next(); this.ifNotExists();
      const target = this.objectName();
      let defs = null, query = null;
      if (this.atOp('(') && !this.looksQuery(1)) defs = this.columnDefs();
      while (this.atW('WITH', 'ON', 'TEXTIMAGE_ON', 'ENGINE', 'DEFAULT', 'CHARSET', 'COLLATE', 'TABLESPACE', 'PARTITION', 'CLUSTER', 'OPTIONS', 'DISTRIBUTED', 'COMMENT') && !this.looksQuery(1) && !(this.atW('WITH') && this.isW(this.peek(1), 'RECURSIVE'))) {
        if (this.atW('WITH') && this.atOp('(', 1)) { this.next(); this.skipBalanced(); continue; }
        if (this.atW('WITH')) break;
        this.next(); this.eatOp('='); if (this.atOp('(')) this.skipBalanced(); else if (!this.atW('AS')) this.next();
      }
      if (this.eatW('AS')) { if (this.atW('WITH', 'SELECT') || this.atOp('(')) query = this.query(); }
      else if (this.atW('SELECT', 'WITH')) query = this.query();
      if (!defs && !query) return this.skipStatement(st);
      return this.span({ kind: query ? 'ctas' : 'create_table', target, defs, query }, st);
    }
    if (this.atW('PROCEDURE', 'PROC', 'FUNCTION', 'TRIGGER', 'PACKAGE')) {
      // Başlığı atla; gövdedeki ifadeler sırayla okunur.
      this.procNote(st);
      const kind = this.next().u;
      this.objectName();
      let depth = 0;
      while (!this.eof()) {
        const t = this.peek();
        if (t.t === 'op' && t.v === '(') depth++; else if (t.t === 'op' && t.v === ')') depth--;
        if (depth <= 0 && t.t === 'word' && (t.u === 'AS' || t.u === 'IS' || t.u === 'BEGIN' || t.u === 'RETURN')) {
          if (t.u === 'AS' || t.u === 'IS') { this.next(); if (this.peek() && this.peek().t === 'str' && this.peek().dollar) { this.issue('dollarBody', this.peek()); } }
          break;
        }
        if (depth <= 0 && t.t === 'str' && t.dollar) { this.issue('dollarBody', t); break; }
        if (depth <= 0 && (t.v === ';' || t.t === 'go')) break;
        this.next();
      }
      return this.span({ kind: 'other', keyword: 'CREATE ' + kind, header: true }, st);
    }
    return this.skipStatement(st);
  }
  ifNotExists() { if (this.atW('IF') && this.isW(this.peek(1), 'NOT')) { this.next(); this.next(); this.eatW('EXISTS'); } }
  columnDefs() {
    // CREATE TABLE t ( ad tür ..., CONSTRAINT ... ) → sütun adları
    const cols = []; this.next();
    let depth = 0, atStart = true;
    while (!this.eof()) {
      const t = this.peek();
      if (t.t === 'op' && t.v === '(') { depth++; this.next(); atStart = false; continue; }
      if (t.t === 'op' && t.v === ')') { if (depth === 0) { this.next(); break; } depth--; this.next(); continue; }
      if (depth === 0 && t.t === 'op' && t.v === ',') { this.next(); atStart = true; continue; }
      if (atStart && depth === 0) {
        atStart = false;
        if (!(t.t === 'word' && ['CONSTRAINT', 'PRIMARY', 'FOREIGN', 'UNIQUE', 'CHECK', 'INDEX', 'KEY', 'PERIOD', 'FULLTEXT', 'SPATIAL', 'EXCLUDE', 'LIKE'].includes(t.u))) {
          if (this.isNameTok(t)) cols.push(t.v);
        }
      }
      this.next();
    }
    return cols;
  }

  // --- sorgu ---
  query() {
    this.deep();
    const st = this.peek();
    const q = { type: 'query', ctes: [], body: null, orderBy: [], limit: null, recursive: false };
    if (this.atW('WITH')) {
      this.next();
      if (this.eatW('RECURSIVE')) q.recursive = true;
      do {
        const c0 = this.peek();
        const name = this.ident();
        if (!name) { this.issue('expected', this.peek(), 'CTE'); break; }
        let columns = null;
        if (this.atOp('(')) columns = this.nameList();
        this.eatW('AS');
        if (this.eatW('NOT')) this.eatW('MATERIALIZED'); else this.eatW('MATERIALIZED');
        let cq = null;
        if (this.eatOp('(')) { cq = this.query(); this.expectOp(')'); }
        else this.issue('expected', this.peek(), '(');
        // PostgreSQL SEARCH / CYCLE
        while (this.atW('SEARCH', 'CYCLE')) { while (!this.eof() && !this.atOp(',') && !this.atW('SELECT', 'INSERT', 'UPDATE', 'DELETE')) this.next(); }
        q.ctes.push(this.span({ name, columns, query: cq, recursive: q.recursive }, c0));
      } while (this.eatOp(','));
      if (!this.atW('SELECT') && !this.atOp('(') && !this.atW('VALUES')) {
        // CTE'den sonra INSERT/UPDATE/DELETE gelebilir (T-SQL); çağıran ele alır
        q.body = null; q.trailing = this.peek() ? this.peek().u : null;
        this.undeep();
        return this.span(q, st);
      }
    }
    q.body = this.setExpr();
    if (this.atW('ORDER') && this.isW(this.peek(1), 'BY')) { this.next(); this.next(); q.orderBy = this.orderList(); }
    this.limitClause(q);
    if (this.atW('FOR')) {
      // FOR XML / FOR JSON / FOR UPDATE
      this.next(); while (!this.eof() && !this.atOp(';') && !this.atOp(')') && !(this.peek().t === 'word' && STMT_START.has(this.peek().u) && this.peek().u !== 'UPDATE')) { if (this.atOp('(')) this.skipBalanced(); else this.next(); }
    }
    if (this.atW('OPTION') && this.atOp('(', 1)) { this.next(); this.skipBalanced(); }
    const into = q.body && q.body.into; if (into) q.into = into;
    this.undeep();
    return this.span(q, st);
  }
  limitClause(q) {
    for (let guard = 0; guard < 4; guard++) {
      if (this.atW('LIMIT')) { this.next(); const a = this.expr(); let b = null; if (this.eatOp(',')) b = this.expr(); else if (this.eatW('OFFSET')) b = this.expr(); q.limit = { kind: 'LIMIT', a, b }; continue; }
      if (this.atW('OFFSET')) { this.next(); this.expr(); this.eatW('ROW', 'ROWS'); q.limit = q.limit || { kind: 'OFFSET' }; continue; }
      if (this.atW('FETCH')) { this.next(); this.eatW('FIRST', 'NEXT'); if (!this.atW('ROW', 'ROWS')) this.expr(); this.eatW('PERCENT'); this.eatW('ROW', 'ROWS'); this.eatW('ONLY'); if (this.eatW('WITH')) this.eatW('TIES'); q.limit = { kind: 'FETCH' }; continue; }
      break;
    }
  }
  setExpr() {
    let left = this.setTerm();
    while (this.atW('UNION', 'INTERSECT', 'EXCEPT', 'MINUS')) {
      const st = this.peek(); const op = this.next().u;
      let all = false;
      if (this.eatW('ALL')) all = true; else this.eatW('DISTINCT');
      // BigQuery: UNION ALL BY NAME vb.
      if (this.atW('BY') && this.isW(this.peek(1), 'NAME')) { this.next(); this.next(); }
      const right = this.setTerm();
      left = this.span({ type: 'set', op, all, left, right }, st);
      left.s = left.left.s;
    }
    return left;
  }
  setTerm() {
    if (this.atOp('(') && this.looksQuery(1)) {
      this.next(); const q = this.query(); this.expectOp(')');
      return q;
    }
    if (this.atW('SELECT')) return this.select();
    if (this.atW('VALUES')) return this.values();
    if (this.atW('TABLE')) { const st = this.next(); const name = this.objectName(); return this.span({ type: 'select', id: ++this.ids, items: [{ star: { q: null }, expr: { k: 'star' } }], from: [{ type: 'table', ...name, alias: null }], where: null, groupBy: [], having: null }, st); }
    this.issue('expected', this.peek(), 'SELECT');
    return { type: 'select', id: ++this.ids, items: [], from: [], where: null, groupBy: [], having: null, empty: true, s: this.lastEnd, end: this.lastEnd, line: this.peek() ? this.peek().line : 1 };
  }
  values() {
    const st = this.next(); const rows = [];
    do {
      if (this.atW('ROW')) this.next();
      if (this.eatOp('(')) { rows.push(this.exprList()); this.expectOp(')'); }
      else { rows.push([this.expr()]); }
    } while (this.eatOp(','));
    return this.span({ type: 'values', rows }, st);
  }
  select() {
    const st = this.next();
    const sel = { type: 'select', id: ++this.ids, distinct: false, distinctOn: null, top: null, items: [], from: [], where: null, groupBy: [], having: null, qualify: null, hier: null, into: null };
    for (let g = 0; g < 6; g++) {
      if (this.eatW('ALL')) continue;
      if (this.atW('DISTINCT', 'DISTINCTROW', 'UNIQUE')) { this.next(); sel.distinct = true; if (this.atW('ON') && this.atOp('(', 1)) { this.next(); this.next(); sel.distinctOn = this.exprList(); this.expectOp(')'); } continue; }
      if (this.atW('TOP')) {
        const t0 = this.next();
        if (this.atOp('(')) { this.next(); this.expr(); this.expectOp(')'); } else this.next();
        const pct = !!this.eatW('PERCENT'); if (this.atW('WITH') && this.isW(this.peek(1), 'TIES')) { this.next(); this.next(); }
        sel.top = { percent: pct, line: t0.line, s: t0.s, end: this.lastEnd }; continue;
      }
      if (this.atW('SQL_CALC_FOUND_ROWS', 'STRAIGHT_JOIN', 'HIGH_PRIORITY', 'SQL_NO_CACHE', 'SQL_CACHE', 'SQL_BIG_RESULT', 'SQL_SMALL_RESULT', 'SQL_BUFFER_RESULT')) { this.next(); continue; }
      if (this.atW('AS') && this.isW(this.peek(1), 'STRUCT', 'VALUE')) { this.next(); this.next(); continue; }
      break;
    }
    if (!this.atW('FROM')) {
      do { sel.items.push(this.selectItem()); } while (this.eatOp(','));
    }
    if (this.atW('INTO') && !this.isW(this.peek(1), 'OUTFILE', 'DUMPFILE')) {
      this.next(); this.eatW('TEMP', 'TEMPORARY', 'UNLOGGED'); this.eatW('TABLE');
      const t = this.peek();
      if (t && t.t !== 'param' && (this.d === 'tsql' || this.d === 'postgres' || this.d === 'sqlite')) sel.into = this.objectName();
      else { while (!this.eof() && !this.atW('FROM', 'WHERE', 'GROUP', 'ORDER', 'UNION') && !this.atOp(';') && !this.atOp(')')) this.next(); }
    }
    if (this.eatW('FROM')) sel.from = this.fromList();
    if (this.eatW('WHERE')) sel.where = this.expr();
    // Oracle hiyerarşik sorgu
    for (let g = 0; g < 2; g++) {
      if (this.atW('START') && this.isW(this.peek(1), 'WITH')) { this.next(); this.next(); (sel.hier = sel.hier || []).push(this.expr()); continue; }
      if (this.atW('CONNECT') && this.isW(this.peek(1), 'BY')) { this.next(); this.next(); this.eatW('NOCYCLE'); (sel.hier = sel.hier || []).push(this.expr()); continue; }
    }
    if (this.atW('GROUP') && this.isW(this.peek(1), 'BY')) {
      this.next(); this.next(); this.eatW('ALL', 'DISTINCT');
      do {
        if (this.atW('GROUPING') && this.isW(this.peek(1), 'SETS')) { this.next(); this.next(); const g = this.primary(); sel.groupBy.push(g); continue; }
        if (this.atW('ROLLUP', 'CUBE') && this.atOp('(', 1)) { const g = this.primary(); sel.groupBy.push(...(g.args || [g])); sel.rollup = true; continue; }
        if (this.atOp('(') && this.atOp(')', 1)) { this.next(); this.next(); continue; }
        sel.groupBy.push(this.expr());
      } while (this.eatOp(','));
      if (this.atW('WITH') && this.isW(this.peek(1), 'ROLLUP', 'CUBE')) { this.next(); this.next(); sel.rollup = true; }
    }
    if (this.eatW('HAVING')) sel.having = this.expr();
    if (this.atW('WINDOW')) { this.next(); do { this.ident(); this.eatW('AS'); this.skipBalanced(); } while (this.eatOp(',')); }
    if (this.eatW('QUALIFY')) sel.qualify = this.expr();
    return this.span(sel, st);
  }
  selectItem() {
    const st = this.peek();
    if (this.atOp('*')) {
      this.next(); const it = { star: { q: null }, expr: { k: 'star', q: null } };
      this.starModifiers(it); return this.span(it, st);
    }
    let e = this.expr();
    const it = { expr: e, alias: null };
    if (e.k === 'star') { it.star = { q: e.q }; this.starModifiers(it); return this.span(it, st); }
    // T-SQL: Ad = ifade ; @degisken = ifade
    if (e.k === 'bin' && e.op === '=' && this.d === 'tsql') {
      if (e.l.k === 'col' && e.l.parts.length === 1 && !this.atW('AS')) { it.alias = e.l.parts[0]; it.expr = e.r; it.assignAlias = true; }
      else if (e.l.k === 'param') { it.assignVar = true; it.expr = e.r; }
    }
    if (!it.alias) it.alias = this.aliasOpt(true);
    return this.span(it, st);
  }
  starModifiers(it) {
    // BigQuery: * EXCEPT (a, b)   * REPLACE (x AS y)   Snowflake: * EXCLUDE (...)
    if (this.atW('EXCEPT', 'EXCLUDE') && this.atOp('(', 1)) { this.next(); it.star.except = this.nameList(); }
    if (this.atW('REPLACE') && this.atOp('(', 1)) { this.next(); this.skipBalanced(); }
  }
  fromList() {
    const out = [];
    do { out.push(this.joinTree()); } while (this.eatOp(','));
    return out;
  }
  joinKind() {
    // Join anahtar sözcüklerini okur; join değilse null döner (konum değişmez)
    const save = this.i;
    let natural = false;
    if (this.eatW('NATURAL')) natural = true;
    let kind = null;
    if (this.atW('JOIN')) { this.next(); kind = 'INNER'; }
    else if (this.atW('STRAIGHT_JOIN')) { this.next(); kind = 'INNER'; }
    else if (this.atW('INNER')) { this.next(); while (this.atW(...JOIN_HINT)) this.next(); if (this.eatW('JOIN')) kind = 'INNER'; }
    else if (this.atW('LEFT', 'RIGHT', 'FULL')) {
      const k = this.next().u; this.eatW('OUTER');
      if (this.atW('SEMI', 'ANTI')) { this.next(); }
      while (this.atW(...JOIN_HINT)) this.next();
      if (this.eatW('JOIN')) kind = k;
    }
    else if (this.atW('CROSS')) { this.next(); if (this.eatW('JOIN')) kind = 'CROSS'; else if (this.eatW('APPLY')) kind = 'CROSS APPLY'; }
    else if (this.atW('OUTER') && this.isW(this.peek(1), 'APPLY')) { this.next(); this.next(); kind = 'OUTER APPLY'; }
    if (!kind) { this.i = save; return null; }
    return { kind, natural };
  }
  joinTree() {
    this.deep();
    let left = this.tablePrimary();
    for (;;) {
      const st = this.peek();
      const jk = this.joinKind();
      if (!jk) break;
      const right = this.tablePrimary();
      const j = { type: 'join', kind: jk.kind, natural: jk.natural, left, right, on: null, using: null };
      if (this.eatW('ON')) j.on = this.expr();
      else if (this.atW('USING')) { this.next(); j.using = this.nameList(); }
      left = this.span(j, st);
      left.s = left.left.s; left.line = st.line;
    }
    this.undeep();
    return left;
  }
  tablePrimary() {
    const st = this.peek();
    let src;
    let lateral = !!this.eatW('LATERAL');
    if (this.atOp('(')) {
      if (this.isW(this.peek(1), 'SELECT', 'WITH') || (this.atOp('(', 1) && this.looksQuery(1))) {
        this.next(); const q = this.query(); this.expectOp(')');
        src = { type: 'subquery', query: q, lateral };
      } else if (this.isW(this.peek(1), 'VALUES')) {
        this.next(); const v = this.values(); this.expectOp(')');
        src = { type: 'values', values: v };
      } else {
        this.next(); const inner = this.joinTree(); this.expectOp(')');
        src = inner; if (src.type === 'join') { this.span(src, st); return src; }
      }
    } else if (this.isNameTok(this.peek()) && !(this.peek().t === 'word' && CLAUSE_STOP.has(this.peek().u) && !this.atOp('(', 1))) {
      const name = this.objectName();
      if (this.atOp('(') && !this.isTableHintParen()) {
        const fn = this.call(name.parts.join('.'), name);
        src = { type: 'func', name: name.name, parts: name.parts, fn, lateral };
      } else src = { type: 'table', name: name.name, parts: name.parts };
      // zaman yolculuğu / örnekleme
      if (this.atW('FOR') && this.isW(this.peek(1), 'SYSTEM_TIME', 'SYSTEM_VERSIONING')) { this.next(); this.next(); while (!this.eof() && !this.isIdent(this.peek()) && !this.atOp(',')) { if (this.atOp('(')) this.skipBalanced(); else this.next(); } }
    } else if (this.peek() && this.peek().t === 'param') {
      const t = this.next(); src = { type: 'table', name: t.v, parts: [t.v], tableVar: true };
    } else {
      this.issue('unexpected', this.peek());
      if (this.peek() && !(this.peek().t === 'op' && [')', ',', ';'].includes(this.peek().v)) && !(this.peek().t === 'word' && CLAUSE_STOP.has(this.peek().u))) this.next();
      return this.span({ type: 'unknown' }, st);
    }
    if (this.atW('TABLESAMPLE', 'SAMPLE')) { this.next(); this.eatW('SYSTEM', 'BERNOULLI', 'BLOCK'); this.skipBalanced(); if (this.eatW('REPEATABLE')) this.skipBalanced(); }
    src.alias = this.aliasOpt(false);
    if (src.alias && this.atOp('(') && !this.isTableHintParen()) src.colAliases = this.nameList();
    this.hints(src);
    if (!src.alias) { src.alias = this.aliasOpt(false); this.hints(src); }
    if (this.atW('PIVOT', 'UNPIVOT', 'MATCH_RECOGNIZE')) {
      const kw = this.next().u; this.issue('pivot', st, kw);
      this.eatW('INCLUDE', 'EXCLUDE'); this.eatW('NULLS');
      this.skipBalanced();
      const alias = this.aliasOpt(false);
      this.span(src, st);
      src = { type: 'pivot', op: kw, source: src, alias };
    }
    return this.span(src, st);
  }
  isTableHintParen() {
    if (!this.atOp('(')) return false;
    const t = this.peek(1);
    return this.d === 'tsql' && !!t && t.t === 'word' && TABLE_HINTS.has(t.u);
  }
  hints(src) {
    for (let g = 0; g < 3; g++) {
      if (this.atW('WITH') && this.atOp('(', 1)) {
        this.next(); const s0 = this.peek(); this.next();
        while (!this.eof() && !this.atOp(')')) { const t = this.next(); if (t.t === 'word') (src.hints = src.hints || []).push(t.u); if (t.v === '(') { this.i--; this.skipBalanced(); } }
        this.eatOp(')'); src.hintLine = s0.line; continue;
      }
      if (this.isTableHintParen()) { this.next(); while (!this.eof() && !this.atOp(')')) { const t = this.next(); if (t.t === 'word') (src.hints = src.hints || []).push(t.u); } this.eatOp(')'); continue; }
      if (this.atW('USE', 'FORCE', 'IGNORE') && this.isW(this.peek(1), 'INDEX', 'KEY')) { this.next(); this.next(); if (this.eatW('FOR')) { this.next(); this.eatW('BY'); } this.skipBalanced(); continue; }
      break;
    }
  }

  // --- ifadeler ---
  exprList() { const out = []; if (this.atOp(')')) return out; do { out.push(this.expr()); } while (this.eatOp(',')); return out; }
  orderList() {
    const out = [];
    do {
      const e = this.expr(); let desc = false;
      if (this.eatW('DESC')) desc = true; else this.eatW('ASC');
      if (this.eatW('NULLS')) this.eatW('FIRST', 'LAST');
      if (this.eatW('USING')) this.next();
      out.push({ e, desc });
    } while (this.eatOp(','));
    return out;
  }
  expr() { this.deep(); const e = this.binary(0); this.undeep(); return e; }
  binPrec(t) {
    if (!t) return null;
    if (t.t === 'word') {
      switch (t.u) {
        case 'OR': return 1; case 'XOR': return 1; case 'AND': return 2;
        case 'IS': case 'IN': case 'LIKE': case 'ILIKE': case 'RLIKE': case 'REGEXP': case 'BETWEEN': case 'SIMILAR': case 'GLOB': case 'MATCH': return 4;
        case 'NOT': { const n = this.peek(1); return this.isW(n, 'IN', 'LIKE', 'ILIKE', 'BETWEEN', 'RLIKE', 'REGEXP', 'SIMILAR', 'GLOB') ? 4 : null; }
        case 'DIV': case 'MOD': return 7;
        case 'AT': return this.isW(this.peek(1), 'TIME') ? 9 : null;
        case 'COLLATE': return 10;
        default: return null;
      }
    }
    if (t.t === 'op') {
      if (COMP_OPS.has(t.v)) return 4;
      if (t.v === '||' || t.v === '|' || t.v === '&' || t.v === '^' || t.v === '<<' || t.v === '>>') return 5;
      if (t.v === '+' || t.v === '-') return 6;
      if (t.v === '*' || t.v === '/' || t.v === '%') return 7;
      if (t.v === '->' || t.v === '->>' || t.v === '#>' || t.v === '#>>') return 9;
    }
    return null;
  }
  binary(minPrec) {
    const st = this.peek();
    let left = this.unary();
    for (let guard = 0; guard < 10000; guard++) {
      const t = this.peek();
      const prec = this.binPrec(t);
      if (prec == null || prec <= minPrec) break;
      if (t.t === 'word' && t.u === 'COLLATE') { this.next(); this.next(); continue; }
      if (t.t === 'word' && t.u === 'AT') { this.next(); this.next(); this.eatW('ZONE'); const r = this.unary(); left = this.span({ k: 'bin', op: 'AT TIME ZONE', l: left, r }, st); continue; }
      if (t.t === 'word' && t.u === 'IS') {
        this.next(); const not = !!this.eatW('NOT');
        if (this.eatW('NULL')) { left = this.span({ k: 'is', e: left, not, what: 'NULL' }, st); continue; }
        if (this.eatW('DISTINCT')) { this.eatW('FROM'); const r = this.binary(4); left = this.span({ k: 'bin', op: not ? 'IS NOT DISTINCT FROM' : 'IS DISTINCT FROM', l: left, r }, st); continue; }
        const w = this.next(); left = this.span({ k: 'is', e: left, not, what: w ? (w.u || w.v) : '' }, st); continue;
      }
      let not = false;
      if (t.t === 'word' && t.u === 'NOT') { this.next(); not = true; }
      const op = this.peek();
      if (op.t === 'word' && op.u === 'IN') {
        this.next();
        if (this.eatOp('(')) {
          if (this.atW('SELECT', 'WITH') || (this.atOp('(') && this.looksQuery(1))) { const q = this.query(); this.expectOp(')'); left = this.span({ k: 'in', e: left, not, query: q }, st); }
          else { const list = this.exprList(); this.expectOp(')'); left = this.span({ k: 'in', e: left, not, list }, st); }
        } else { const r = this.unary(); left = this.span({ k: 'in', e: left, not, list: [r] }, st); }
        continue;
      }
      if (op.t === 'word' && op.u === 'BETWEEN') {
        this.next(); this.eatW('SYMMETRIC', 'ASYMMETRIC');
        const lo = this.binary(4); this.eatW('AND'); const hi = this.binary(4);
        left = this.span({ k: 'between', e: left, not, lo, hi }, st); continue;
      }
      if (op.t === 'word' && ['LIKE', 'ILIKE', 'RLIKE', 'REGEXP', 'SIMILAR', 'GLOB', 'MATCH'].includes(op.u)) {
        this.next(); if (op.u === 'SIMILAR') this.eatW('TO');
        this.eatW('ANY', 'ALL');
        const r = this.binary(4); if (this.eatW('ESCAPE')) this.unary();
        left = this.span({ k: 'bin', op: op.u, not, l: left, r }, st); continue;
      }
      this.next();
      const opv = op.t === 'word' ? op.u : op.v;
      if (prec === 4 && this.atW('ANY', 'ALL', 'SOME') && this.atOp('(', 1)) {
        const quant = this.next().u; this.next();
        let r;
        if (this.atW('SELECT', 'WITH')) { r = { k: 'subq', query: this.query(), quant }; } else { r = { k: 'other', items: this.exprList() }; }
        this.expectOp(')');
        left = this.span({ k: 'bin', op: opv, l: left, r }, st); continue;
      }
      const r = this.binary(prec);
      left = this.span({ k: 'bin', op: opv, l: left, r }, st);
    }
    return left;
  }
  unary() {
    const st = this.peek();
    if (this.atW('NOT')) { this.next(); const e = this.binary(3); return this.span({ k: 'un', op: 'NOT', e }, st); }
    if (this.atOp('-') || this.atOp('+') || this.atOp('~') || this.atOp('!')) { const op = this.next().v; const e = this.unary(); return this.span({ k: 'un', op, e }, st); }
    if (this.atW('PRIOR', 'CONNECT_BY_ROOT', 'DISTINCT')) { this.next(); return this.unary(); }
    let e = this.primary();
    for (let guard = 0; guard < 100; guard++) {
      if (this.atOp('::')) { this.next(); const type = this.type(); e = this.span({ k: 'cast', fn: '::', e, type }, st); continue; }
      if (this.atOp('(') && this.atOp('+', 1) && this.atOp(')', 2)) { this.next(); this.next(); this.next(); e.outerPlus = true; e.end = this.lastEnd; continue; }
      if (this.atOp('[') && this.d !== 'tsql') { this.skipBalanced(); e = this.span({ k: 'other', items: [e] }, st); continue; }
      if (this.atOp('.') && (e.k === 'fn' || e.k === 'other' || e.k === 'subq') && this.isNameTok(this.peek(1))) { this.next(); this.next(); continue; }
      break;
    }
    return e;
  }
  type() {
    const st = this.peek(); let name = '';
    const t = this.peek();
    if (this.isNameTok(t)) { this.next(); name = t.v; while (this.atOp('.') && this.isNameTok(this.peek(1))) { this.next(); name += '.' + this.next().v; } }
    while (this.atW('PRECISION', 'VARYING', 'UNSIGNED', 'SIGNED', 'INTEGER', 'INT', 'CHAR', 'CHARACTER', 'LARGE', 'OBJECT', 'BYTE')) name += ' ' + this.next().v;
    if (this.atW('WITH', 'WITHOUT') && this.isW(this.peek(1), 'TIME', 'LOCAL')) { while (this.atW('WITH', 'WITHOUT', 'TIME', 'LOCAL', 'ZONE')) this.next(); }
    if (this.atOp('<')) this.skipAngle();
    if (this.atOp('(')) this.skipBalanced();
    while (this.atOp('[') && this.atOp(']', 1)) { this.next(); this.next(); }
    return name || this.sql.slice(st ? st.s : 0, this.lastEnd);
  }
  primary() {
    const st = this.peek();
    if (!st) return { k: 'other', s: this.lastEnd, end: this.lastEnd, line: this.lineEnd() };
    if (st.t === 'op') {
      if (st.v === '(') {
        this.next();
        if (this.atW('SELECT', 'WITH') || (this.atOp('(') && this.looksQuery(1))) { const q = this.query(); this.expectOp(')'); return this.span({ k: 'subq', query: q }, st); }
        const list = this.exprList(); this.expectOp(')');
        if (list.length === 1) { const e = list[0]; e.paren = true; e.s = st.s; e.end = this.lastEnd; return e; }
        return this.span({ k: 'row', items: list }, st);
      }
      if (st.v === '*') { this.next(); return this.span({ k: 'star', q: null }, st); }
      if ([')', ',', ';'].includes(st.v)) { this.issue('unexpected', st); return this.span({ k: 'other', empty: true }, st); }
      if (st.v === '{') { this.skipCurly(); return this.span({ k: 'other' }, st); }
      this.issue('unexpected', st); this.next(); return this.span({ k: 'other' }, st);
    }
    if (st.t === 'num') { this.next(); return this.span({ k: 'lit', lt: 'num', v: st.v }, st); }
    if (st.t === 'str') { this.next(); return this.span({ k: 'lit', lt: 'str', v: st.v }, st); }
    if (st.t === 'param') { this.next(); return this.span({ k: 'param', v: st.v }, st); }
    if (st.t === 'go') { return this.span({ k: 'other', empty: true }, st); }
    if (st.t === 'word') {
      const u = st.u; const nx = this.peek(1); const callNext = !!nx && nx.t === 'op' && nx.v === '(';
      if (CLAUSE_STOP.has(u) && !callNext && u !== 'LEFT' && u !== 'RIGHT') { this.issue('unexpected', st); return this.span({ k: 'other', empty: true }, st); }
      if (u === 'NULL') { this.next(); return this.span({ k: 'lit', lt: 'null' }, st); }
      if (u === 'TRUE' || u === 'FALSE') { this.next(); return this.span({ k: 'lit', lt: 'bool', v: u }, st); }
      if (u === 'CASE') return this.caseExpr();
      if ((u === 'CAST' || u === 'TRY_CAST' || u === 'SAFE_CAST') && callNext) {
        this.next(); this.next(); const e = this.expr(); let type = '';
        if (this.eatW('AS')) type = this.type();
        if (this.eatW('FORMAT')) this.expr();
        this.expectOp(')');
        return this.span({ k: 'cast', fn: u, e, type }, st);
      }
      if ((u === 'CONVERT' || u === 'TRY_CONVERT') && callNext && this.d === 'tsql') {
        this.next(); this.next(); const type = this.type(); this.expectOp(','); const e = this.expr(); if (this.eatOp(',')) this.expr(); this.expectOp(')');
        return this.span({ k: 'cast', fn: u, e, type }, st);
      }
      if (u === 'EXISTS' && callNext) { this.next(); this.next(); const q = this.query(); this.expectOp(')'); return this.span({ k: 'exists', query: q }, st); }
      if (u === 'INTERVAL') {
        this.next(); let inner = null;
        if (this.peek() && this.peek().t === 'str') this.next(); else inner = this.unary();
        while (this.isW(this.peek()) && DATE_UNIT.test(this.peek().v.replace(/S$/i, '')) || this.atW('TO', 'YEARS', 'MONTHS', 'DAYS', 'HOURS', 'MINUTES', 'SECONDS')) this.next();
        return this.span({ k: 'lit', lt: 'interval', inner }, st);
      }
      if ((u === 'DATE' || u === 'TIMESTAMP' || u === 'TIME' || u === 'DATETIME' || u === 'TIMESTAMPTZ') && nx && nx.t === 'str') { this.next(); this.next(); return this.span({ k: 'lit', lt: 'date', v: nx.v }, st); }
      if (u === 'EXTRACT' && callNext) {
        this.next(); this.next(); const unit = this.next(); this.eatW('FROM'); const e = this.expr(); this.expectOp(')');
        return this.span({ k: 'fn', name: 'EXTRACT', u: 'EXTRACT', args: [{ k: 'lit', lt: 'unit', v: unit ? unit.v : '' }, e] }, st);
      }
      if (NILADIC.has(u) && !callNext && !(nx && nx.t === 'op' && nx.v === '.')) { this.next(); return this.span({ k: 'fn', name: u, u, args: [], niladic: true }, st); }
      if (u === 'ARRAY' && nx && nx.t === 'op' && (nx.v === '[' || nx.v === '<')) { this.next(); if (this.atOp('<')) this.skipAngle(); this.skipBalanced(); return this.span({ k: 'other' }, st); }
    }
    if (st.t === 'word' || st.t === 'qid') {
      const name = this.objectName();
      if (this.atOp('.') && this.atOp('*', 1)) { this.next(); this.next(); return this.span({ k: 'star', q: name.parts }, st); }
      if (this.atOp('(') && !(this.atOp('+', 1) && this.atOp(')', 2))) return this.call(name.parts.join('.'), name, st);
      return this.span({ k: 'col', parts: name.parts }, st);
    }
    this.issue('unexpected', st); this.next(); return this.span({ k: 'other' }, st);
  }
  skipCurly() { let d = 0; while (!this.eof()) { const t = this.next(); if (t.v === '{') d++; else if (t.v === '}') { d--; if (d <= 0) return; } } }
  caseExpr() {
    const st = this.next();
    const node = { k: 'case', operand: null, whens: [], else: null };
    if (!this.atW('WHEN')) node.operand = this.expr();
    while (this.eatW('WHEN')) { const w = this.expr(); this.eatW('THEN'); const th = this.expr(); node.whens.push({ when: w, then: th }); }
    if (this.eatW('ELSE')) node.else = this.expr();
    if (!this.eatW('END')) this.issue('expected', this.peek(), 'END');
    return this.span(node, st);
  }
  call(name, nameNode, st) {
    st = st || (nameNode ? { s: nameNode.s, line: nameNode.line } : this.peek());
    this.next(); // (
    const last = name.split('.').pop().toUpperCase();
    const fn = { k: 'fn', name, u: last, args: [], distinct: false, over: null };
    if (this.eatOp(')')) return this.afterCall(fn, st);
    if (this.atW('DISTINCT', 'ALL')) { if (this.next().u === 'DISTINCT') fn.distinct = true; }
    if (this.atOp('*') && this.atOp(')', 1)) { this.next(); this.next(); fn.args.push({ k: 'star', count: true }); return this.afterCall(fn, st); }
    for (let guard = 0; guard < 5000 && !this.eof(); guard++) {
      if (this.atW('LEADING', 'TRAILING', 'BOTH')) this.next();
      if (this.atOp(')')) break;
      if (this.atW('ORDER') && this.isW(this.peek(1), 'BY')) { this.next(); this.next(); fn.orderArgs = this.orderList(); continue; }
      if (this.atW('SEPARATOR')) { this.next(); this.unary(); continue; }
      const a = this.expr(); if (!a.empty) fn.args.push(a);
      if (this.atW('ORDER') && this.isW(this.peek(1), 'BY')) { this.next(); this.next(); fn.orderArgs = this.orderList(); }
      if (this.atW('SEPARATOR')) { this.next(); this.unary(); }
      // aradaki anahtar sözcükler: FROM, FOR, AS, USING, ...
      while (this.atW('FROM', 'FOR', 'USING', 'IGNORE', 'RESPECT', 'NULLS', 'LIMIT', 'PASSING', 'COLUMNS', 'RETURNING', 'FORMAT', 'ON', 'ERROR', 'EMPTY', 'DEFAULT', 'WITH', 'WITHOUT', 'WRAPPER', 'KEEP', 'OMIT', 'QUOTES', 'PRESERVE', 'ABSENT', 'STRICT', 'LAX') || (this.atW('AS'))) {
        const kw = this.next().u;
        if (kw === 'AS') { this.type(); continue; }
        if (kw === 'USING' && this.isNameTok(this.peek())) { this.next(); continue; }
        if (kw === 'COLUMNS') { this.skipBalanced(); continue; }
        if (this.atOp(')') || this.atOp(',')) break;
        if (kw === 'NULLS' || kw === 'IGNORE' || kw === 'RESPECT' || kw === 'ON' || kw === 'ERROR' || kw === 'EMPTY' || kw === 'WITH' || kw === 'WITHOUT' || kw === 'WRAPPER' || kw === 'KEEP' || kw === 'OMIT' || kw === 'QUOTES' || kw === 'PRESERVE' || kw === 'ABSENT' || kw === 'STRICT' || kw === 'LAX') continue;
        const b = this.expr(); if (!b.empty) fn.args.push(b);
      }
      if (this.eatOp(',')) continue;
      if (this.atOp(')')) break;
      if (this.atOp(';') || (this.peek() && this.peek().t === 'word' && STMT_START.has(this.peek().u) && this.peek().u !== 'SET' && this.peek().u !== 'REPLACE')) break;
      this.issue('unexpected', this.peek()); this.next();
    }
    this.expectOp(')');
    // tarih bölümü bağımsız değişkenleri (DATEADD(day, ...)) sütun değildir
    if (DATEPART_FNS.has(last)) fn.args = fn.args.map(a => a.k === 'col' && a.parts.length === 1 && DATE_UNIT.test(a.parts[0]) ? { k: 'lit', lt: 'unit', v: a.parts[0], s: a.s, end: a.end, line: a.line } : a);
    return this.afterCall(fn, st);
  }
  afterCall(fn, st) {
    if (this.atW('WITHIN') && this.isW(this.peek(1), 'GROUP')) { this.next(); this.next(); this.expectOp('('); this.eatW('ORDER'); this.eatW('BY'); fn.orderArgs = this.orderList(); this.expectOp(')'); }
    if (this.atW('FILTER') && this.atOp('(', 1)) { this.next(); this.next(); this.eatW('WHERE'); fn.filter = this.expr(); this.expectOp(')'); }
    if (this.atW('KEEP') && this.atOp('(', 1)) { this.next(); this.skipBalanced(); }
    if (this.atW('IGNORE', 'RESPECT') && this.isW(this.peek(1), 'NULLS')) { this.next(); this.next(); }
    if (this.atW('OVER')) {
      this.next();
      if (this.atOp('(')) {
        this.next(); const over = { partition: [], order: [] };
        if (this.isIdent(this.peek()) && !this.atW('PARTITION', 'ORDER', 'ROWS', 'RANGE', 'GROUPS')) this.next();
        if (this.atW('PARTITION') && this.isW(this.peek(1), 'BY')) { this.next(); this.next(); over.partition = this.exprList(); }
        if (this.atW('ORDER') && this.isW(this.peek(1), 'BY')) { this.next(); this.next(); over.order = this.orderList(); }
        if (this.atW('ROWS', 'RANGE', 'GROUPS')) { while (!this.eof() && !this.atOp(')')) { if (this.atOp('(')) this.skipBalanced(); else this.next(); } }
        this.expectOp(')'); fn.over = over;
      } else { this.ident(); fn.over = { partition: [], order: [], named: true }; }
    }
    return this.span(fn, st);
  }
}

// Bir ifade ağacının çocuklarını gezer (alt sorgulara inmeden). Kurallar ve köken bunu kullanır.
export function children(e) {
  if (!e) return [];
  switch (e.k) {
    case 'bin': return [e.l, e.r];
    case 'un': return [e.e];
    case 'is': return [e.e];
    case 'in': return [e.e, ...(e.list || [])];
    case 'between': return [e.e, e.lo, e.hi];
    case 'case': return [e.operand, ...e.whens.flatMap(w => [w.when, w.then]), e.else].filter(Boolean);
    case 'cast': return [e.e];
    case 'fn': return [...e.args, ...(e.orderArgs || []).map(o => o.e), e.filter, ...(e.over ? [...e.over.partition, ...e.over.order.map(o => o.e)] : [])].filter(Boolean);
    case 'row': case 'other': return e.items || [];
    case 'lit': return e.inner ? [e.inner] : [];
    default: return [];
  }
}
// İfadenin içindeki alt sorgular (subq, exists, in (select))
export function subqueries(e) {
  if (!e) return [];
  if (e.k === 'subq' || e.k === 'exists') return [e.query];
  if (e.k === 'in' && e.query) return [e.query];
  return [];
}
