// Diyalekt başına hazır şema sorgusu: sütun, tür, boş olabilirlik, birincil anahtar, dizin ve açıklama tek seferde.
// IS_INDEXED: sütun bir dizinin ilk sütunu mu? Yavaşlık uyarısı yalnız böyle sütunda "orta" olur.
// Kullanıcı veritabanında çalıştırır, sonucu başlıklarıyla kopyalayıp "Şema" kutusuna yapıştırır. Bağlantı gerekmez.
export const SCHEMA_QUERIES = {
  tsql: `SELECT c.TABLE_SCHEMA, c.TABLE_NAME, c.COLUMN_NAME, c.DATA_TYPE, c.IS_NULLABLE,
  CASE WHEN k.COLUMN_NAME IS NULL THEN 'NO' ELSE 'YES' END AS IS_KEY,
  CASE WHEN EXISTS (
    SELECT 1 FROM sys.index_columns ic
    WHERE ic.key_ordinal = 1 AND ic.object_id = OBJECT_ID(QUOTENAME(c.TABLE_SCHEMA) + '.' + QUOTENAME(c.TABLE_NAME))
      AND ic.column_id = COLUMNPROPERTY(ic.object_id, c.COLUMN_NAME, 'ColumnId')
  ) THEN 'YES' ELSE 'NO' END AS IS_INDEXED,
  REPLACE(REPLACE(CAST(ep.value AS nvarchar(400)), CHAR(9), ' '), CHAR(10), ' ') AS DESCRIPTION
FROM INFORMATION_SCHEMA.COLUMNS c
LEFT JOIN INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
  ON tc.TABLE_SCHEMA = c.TABLE_SCHEMA AND tc.TABLE_NAME = c.TABLE_NAME AND tc.CONSTRAINT_TYPE = 'PRIMARY KEY'
LEFT JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE k
  ON k.CONSTRAINT_NAME = tc.CONSTRAINT_NAME AND k.TABLE_SCHEMA = c.TABLE_SCHEMA AND k.TABLE_NAME = c.TABLE_NAME AND k.COLUMN_NAME = c.COLUMN_NAME
LEFT JOIN sys.extended_properties ep
  ON ep.class = 1 AND ep.name = 'MS_Description'
 AND ep.major_id = OBJECT_ID(QUOTENAME(c.TABLE_SCHEMA) + '.' + QUOTENAME(c.TABLE_NAME))
 AND ep.minor_id = COLUMNPROPERTY(OBJECT_ID(QUOTENAME(c.TABLE_SCHEMA) + '.' + QUOTENAME(c.TABLE_NAME)), c.COLUMN_NAME, 'ColumnId')
ORDER BY c.TABLE_SCHEMA, c.TABLE_NAME, c.ORDINAL_POSITION;`,
  postgres: `SELECT c.table_schema, c.table_name, c.column_name, c.data_type, c.is_nullable,
  CASE WHEN EXISTS (
    SELECT 1 FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage k ON k.constraint_name = tc.constraint_name AND k.table_schema = tc.table_schema
    WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = c.table_schema AND tc.table_name = c.table_name AND k.column_name = c.column_name
  ) THEN 'YES' ELSE 'NO' END AS is_key,
  CASE WHEN EXISTS (
    SELECT 1 FROM pg_index i
    WHERE i.indrelid = format('%I.%I', c.table_schema, c.table_name)::regclass AND i.indkey[0] = c.ordinal_position
  ) THEN 'YES' ELSE 'NO' END AS is_indexed,
  replace(col_description(format('%I.%I', c.table_schema, c.table_name)::regclass, c.ordinal_position), E'\\t', ' ') AS description
FROM information_schema.columns c
WHERE c.table_schema NOT IN ('pg_catalog', 'information_schema')
ORDER BY c.table_schema, c.table_name, c.ordinal_position;`,
  mysql: `SELECT c.TABLE_SCHEMA, c.TABLE_NAME, c.COLUMN_NAME, c.DATA_TYPE, c.IS_NULLABLE,
  CASE WHEN c.COLUMN_KEY = 'PRI' THEN 'YES' ELSE 'NO' END AS IS_KEY,
  CASE WHEN EXISTS (
    SELECT 1 FROM information_schema.STATISTICS i
    WHERE i.TABLE_SCHEMA = c.TABLE_SCHEMA AND i.TABLE_NAME = c.TABLE_NAME AND i.COLUMN_NAME = c.COLUMN_NAME AND i.SEQ_IN_INDEX = 1
  ) THEN 'YES' ELSE 'NO' END AS IS_INDEXED,
  REPLACE(c.COLUMN_COMMENT, CHAR(9), ' ') AS DESCRIPTION
FROM information_schema.COLUMNS c
WHERE c.TABLE_SCHEMA = DATABASE()
ORDER BY c.TABLE_NAME, c.ORDINAL_POSITION;`,
  oracle: `SELECT c.OWNER AS TABLE_SCHEMA, c.TABLE_NAME, c.COLUMN_NAME, c.DATA_TYPE,
  CASE c.NULLABLE WHEN 'N' THEN 'NO' ELSE 'YES' END AS IS_NULLABLE,
  CASE WHEN EXISTS (
    SELECT 1 FROM ALL_CONSTRAINTS k JOIN ALL_CONS_COLUMNS kc ON kc.OWNER = k.OWNER AND kc.CONSTRAINT_NAME = k.CONSTRAINT_NAME
    WHERE k.CONSTRAINT_TYPE = 'P' AND k.OWNER = c.OWNER AND k.TABLE_NAME = c.TABLE_NAME AND kc.COLUMN_NAME = c.COLUMN_NAME
  ) THEN 'YES' ELSE 'NO' END AS IS_KEY,
  CASE WHEN EXISTS (
    SELECT 1 FROM ALL_IND_COLUMNS i
    WHERE i.TABLE_OWNER = c.OWNER AND i.TABLE_NAME = c.TABLE_NAME AND i.COLUMN_NAME = c.COLUMN_NAME AND i.COLUMN_POSITION = 1
  ) THEN 'YES' ELSE 'NO' END AS IS_INDEXED,
  m.COMMENTS AS DESCRIPTION
FROM ALL_TAB_COLUMNS c
LEFT JOIN ALL_COL_COMMENTS m ON m.OWNER = c.OWNER AND m.TABLE_NAME = c.TABLE_NAME AND m.COLUMN_NAME = c.COLUMN_NAME
WHERE c.OWNER = USER
ORDER BY c.TABLE_NAME, c.COLUMN_ID;`,
  bigquery: `-- proje.veri_kumesi kısmını kendi adınızla değiştirin
SELECT c.table_schema, c.table_name, c.column_name, c.data_type, c.is_nullable,
  IF(k.column_name IS NULL, 'NO', 'YES') AS is_key,
  REPLACE(p.description, '\\t', ' ') AS description
FROM \`proje.veri_kumesi\`.INFORMATION_SCHEMA.COLUMNS c
LEFT JOIN \`proje.veri_kumesi\`.INFORMATION_SCHEMA.COLUMN_FIELD_PATHS p
  ON p.table_name = c.table_name AND p.column_name = c.column_name AND p.field_path = c.column_name
LEFT JOIN (
  SELECT u.table_name, u.column_name FROM \`proje.veri_kumesi\`.INFORMATION_SCHEMA.KEY_COLUMN_USAGE u
  JOIN \`proje.veri_kumesi\`.INFORMATION_SCHEMA.TABLE_CONSTRAINTS t USING (constraint_name)
  WHERE t.constraint_type = 'PRIMARY KEY'
) k ON k.table_name = c.table_name AND k.column_name = c.column_name
ORDER BY c.table_name, c.ordinal_position;`,
  snowflake: `-- Birincil anahtarlar için ayrıca: SHOW PRIMARY KEYS IN SCHEMA;
SELECT table_schema, table_name, column_name, data_type, is_nullable,
  'NO' AS is_key,
  REPLACE(comment, '\\t', ' ') AS description
FROM information_schema.columns
WHERE table_schema <> 'INFORMATION_SCHEMA'
ORDER BY table_schema, table_name, ordinal_position;`,
  databricks: `SELECT c.table_schema, c.table_name, c.column_name, c.data_type, c.is_nullable,
  CASE WHEN k.column_name IS NULL THEN 'NO' ELSE 'YES' END AS is_key,
  replace(c.comment, '\\t', ' ') AS description
FROM information_schema.columns c
LEFT JOIN (
  SELECT u.table_schema, u.table_name, u.column_name FROM information_schema.key_column_usage u
  JOIN information_schema.table_constraints t ON t.constraint_name = u.constraint_name AND t.constraint_schema = u.constraint_schema
  WHERE t.constraint_type = 'PRIMARY KEY'
) k ON k.table_schema = c.table_schema AND k.table_name = c.table_name AND k.column_name = c.column_name
WHERE c.table_schema <> 'information_schema'
ORDER BY c.table_schema, c.table_name, c.ordinal_position;`,
  sqlite: `SELECT m.name AS table_name, p.name AS column_name, p.type AS data_type,
  CASE p."notnull" WHEN 1 THEN 'NO' ELSE 'YES' END AS is_nullable,
  CASE WHEN p.pk > 0 THEN 'YES' ELSE 'NO' END AS is_key,
  CASE WHEN p.pk = 1 OR EXISTS (
    SELECT 1 FROM pragma_index_list(m.name) l JOIN pragma_index_info(l.name) i
    WHERE i.seqno = 0 AND i.name = p.name
  ) THEN 'YES' ELSE 'NO' END AS is_indexed
FROM sqlite_master m JOIN pragma_table_info(m.name) p
WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%'
ORDER BY m.name, p.cid;`
};
export const schemaQuery = dialect => SCHEMA_QUERIES[dialect] || SCHEMA_QUERIES.tsql;
