# Query Map

**Finds SQL that runs without an error but returns the wrong result.** Findings appear while you type, each with the reason and a suggested fix.

![Findings in the editor](https://raw.githubusercontent.com/ysfdurak/sorgu-haritasi/main/docs/media/vscode-findings.png)

Your query is never executed. The extension does not connect to a database and makes no network calls.

## What it catches

- `COUNT(CASE WHEN … THEN 1 ELSE 0 END)` that counts every row
- A `LEFT JOIN` that a later `WHERE` turns into an `INNER JOIN`
- A one-to-many join that double-counts a `SUM`
- `NOT IN` with a NULL in the list, `= NULL`
- `status <> 'a' OR status <> 'b'`, which filters nothing
- Integer division, division by zero, end-of-day `BETWEEN`, missing `GROUP BY` columns

116 SQL rules in total; [every rule has a page](https://sorgu-haritasi.ysfdurak.com/rules) with code that triggers it and code that does not. Errors and warnings mean a wrong or probably wrong result; speed and readability are info notes. The rules look only at the query, not at your data, so a finding means "check this", not "this is certainly wrong".

## Start

Run **Query Map: Open a sample query** from the command palette (F1), then press Ctrl+. on a warning.

## Features

- **Quick fixes (Ctrl+.):** applies a fix only when it cannot change the result. Other suggestions are copied so you can decide.
- **Ignore on this line:** adds `-- query-map: ignore ruleName`. SQLFluff's `-- noqa` works too.
- **Turn a rule off** for the workspace, or **report a false warning**, from the same menu. The report form does not include your query.
- **Column lineage:** *Query Map: Show column lineage* lists the source columns of every output column.
- **Query document:** *Query Map: Create a document for this query* writes the tables, joins, lineage and risks as Markdown.
- **Workspace scan:** *Query Map: Scan the workspace* reads SQL, dbt and Power BI files together, up to 20,000 files. It runs in the background and can be cancelled.
- **Score:** the status bar shows a 0–100 score for the open file.

![Column lineage](https://raw.githubusercontent.com/ysfdurak/sorgu-haritasi/main/docs/media/vscode-lineage.png)

## Dialects

SQL Server, PostgreSQL, MySQL, Oracle, BigQuery, Snowflake, Databricks / Spark SQL and SQLite. The dialect is detected from the query; set `queryMap.dialect` to fix it.

## Settings

| Setting | What it does |
|---|---|
| `queryMap.dialect` | SQL dialect, or `auto` |
| `queryMap.schemaFile` | `CREATE TABLE` and `CREATE INDEX` scripts or a schema export. Rules that depend on types, keys and indexes become exact |
| `queryMap.language` | `en`, `tr`, or the VS Code display language |
| `queryMap.minSeverity` | `info` (all), `mid` (hide notes) or `high` (only wrong results and errors) |
| `queryMap.enabled`, `queryMap.delay` | Turn findings off, or change the typing delay |

Teams can turn rules off or change their severity in a `.sorgu-haritasi.json` file at the workspace root: `{"rules": {"nolock": "off"}, "ignore": ["old/**"]}`.

## Limits

Files up to 2 MB are checked while you type, files of 2–10 MB when you open or save them. Larger files are not checked, and the status bar says so.

SQL Server dynamic SQL built in pieces is read; the part set at run time is reported and that query is not checked for risks. Parts the parser cannot read are skipped, so a file without findings is not proof that it is correct.

## Links

[Web app with the join map](https://sorgu-haritasi.ysfdurak.com/?lang=en) · [Source code](https://github.com/ysfdurak/sorgu-haritasi) · [Report a false finding](https://github.com/ysfdurak/sorgu-haritasi/issues)

Open source, Apache-2.0.

---

**Türkçe:** Sorgu Haritası'nın VS Code eklentisi. Hata vermeden yanlış sonuç veren SQL'i yazarken gösterir. VS Code arayüzü Türkçe ise bulgular Türkçe gelir; değilse `queryMap.language` ayarını `tr` yap.
