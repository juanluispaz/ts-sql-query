// replaceAll and replaceAllInsensitive with an empty text to look for put the replacement at every position, as
// String.prototype.replaceAll does ('aBcb' and 'X' give 'XaXBXcXbX'); the replace of every database gives the text as it
// is. An empty text known when the query is built ('' or a constant '') writes that way alone, whatever allowEmptyString
// says; a text to look for computed by the query (a column, an expression) writes it in a case when the connection allows
// the empty string, where the database tells an empty text from null (not Oracle, where an empty text is null). A text to
// look for that isn't empty, a constant too, writes the replace alone. MySQL before 8.0 and SQL Server before 2025 have no
// way and reject it; SQLite without the functions of the library writes a recursive query.

import { describe, expect, test } from '../../lib/testRunner.js'
import { MariaDBConnection } from '#ts-sql-query/mariadb'
import { MySqlConnection } from '#ts-sql-query/mysql'
import { OracleConnection } from '#ts-sql-query/oracle'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { SqlServerConnection } from '#ts-sql-query/sqlserver'
import { SqliteConnection } from '#ts-sql-query/sqlite'
import { MockQueryRunner } from '#ts-sql-query'

class PostgreSqlDB extends PostgreSqlConnection<'PostgreSqlDB'> {
    protected override allowEmptyString = true
}
class PostgreSqlDefaultDB extends PostgreSqlConnection<'PostgreSqlDefaultDB'> {}
class MySqlDB extends MySqlConnection<'MySqlDB'> {
    protected override allowEmptyString = true
}
class MySqlCollationDB extends MySqlConnection<'MySqlCollationDB'> {
    protected override allowEmptyString = true
    protected override insensitiveCollation = 'utf8mb4_0900_ai_ci'
}
class MySql57DB extends MySqlConnection<'MySql57DB'> {
    protected override allowEmptyString = true
    protected override compatibilityVersion = 5_007_000
}
class MySqlDefaultDB extends MySqlConnection<'MySqlDefaultDB'> {}
class MariaDB extends MariaDBConnection<'MariaDB'> {
    protected override allowEmptyString = true
}
class OracleDB extends OracleConnection<'OracleDB'> {
    protected override allowEmptyString = true
}
class SqlServerDB extends SqlServerConnection<'SqlServerDB'> {
    protected override allowEmptyString = true
}
class SqlServer2022DB extends SqlServerConnection<'SqlServer2022DB'> {
    protected override allowEmptyString = true
    protected override compatibilityVersion = 16_000_000
}
class SqliteDB extends SqliteConnection<'SqliteDB'> {
    protected override allowEmptyString = true
}
class SqliteFunctionsDB extends SqliteConnection<'SqliteFunctionsDB'> {
    protected override allowEmptyString = true
    protected override libraryFunctions = 'installed' as const
}

const runner = () => new MockQueryRunner(() => [])

describe('ReplaceAllInsensitiveEmptyFind', () => {
    test('postgresql', () => {
        const conn = new PostgreSqlDB(runner())
        const text = conn.const('aBcb', 'string')
        const find = conn.const('', 'string')
        const literal = conn.selectFromNoTable().select({ v: text.replaceAll('', 'X') })
        expect([literal.query(), literal.params()]).toEqual(["select regexp_replace($1, '', $2, 'g') as v", ['aBcb', 'X']])
        expect([
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAllInsensitive('', 'X') })
                .query(),
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAllIfValue('', 'X') })
                .query(),
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAll(find, 'X') })
                .query(),
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAll(find.toLowerCase(), 'X') })
                .query(),
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAll(conn.const('b', 'string'), 'X') })
                .query(),
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAll('b', 'X') })
                .query(),
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAllInsensitive('b', 'X') })
                .query(),
        ]).toEqual([
            "select regexp_replace($1, '', $2, 'g') as v",
            "select regexp_replace($1, '', $2, 'g') as v",
            "select regexp_replace($1, '', $2, 'g') as v",
            "select case when lower($1) = '' then regexp_replace($2, '', $3, 'g') else replace($4, lower($5), $6) end as v",
            'select replace($1, $2, $3) as v',
            'select replace($1, $2, $3) as v',
            "select regexp_replace($1, $2, $3, 'gi') as v",
        ])
        // Without allowEmptyString: the same for an empty text known when the query is built, the replace alone for a text
        // of the query (an empty one is sent as null)
        const withoutEmptyString = new PostgreSqlDefaultDB(runner())
        const withoutText = withoutEmptyString.const('aBcb', 'string')
        const emptyFind = withoutEmptyString.selectFromNoTable().select({ v: withoutText.replaceAll('', 'X') })
        expect([emptyFind.query(), emptyFind.params()]).toEqual(["select regexp_replace($1, '', $2, 'g') as v", ['aBcb', 'X']])
        expect(
            withoutEmptyString
                .selectFromNoTable()
                .select({ v: withoutText.replaceAll(withoutEmptyString.const('', 'string').toLowerCase(), 'X') })
                .query(),
        ).toEqual('select replace($1, lower($2), $3) as v')
    })
    test('mysql', () => {
        const conn = new MySqlDB(runner())
        const text = conn.const('aBcb', 'string')
        const find = conn.const('', 'string')
        const literal = conn.selectFromNoTable().select({ v: text.replaceAll('', '$\\') })
        expect([literal.query(), literal.params()]).toEqual([
            "select concat(?, regexp_replace(?, '(?s)(.)', concat('$1', ?))) as v",
            ['$\\', 'aBcb', '\\$\\\\'],
        ])
        expect([
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAllInsensitive('', 'X') })
                .query(),
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAll(find, 'X') })
                .query(),
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAll(find.toLowerCase(), 'X') })
                .query(),
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAll('b', 'X') })
                .query(),
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAllInsensitive('b', 'X') })
                .query(),
        ]).toEqual([
            "select concat(?, regexp_replace(?, '(?s)(.)', concat('$1', ?))) as v",
            "select concat(?, regexp_replace(?, '(?s)(.)', concat('$1', ?))) as v",
            "select case when char_length(lower(?)) = 0 then concat(?, regexp_replace(?, '(?s)(.)', concat('$1', ?))) else replace(?, lower(?), ?) end as v",
            'select replace(?, ?, ?) as v',
            'select regexp_replace(?, ?, ?) as v',
        ])
        const collation = new MySqlCollationDB(runner())
        expect(
            collation
                .selectFromNoTable()
                .select({ v: collation.const('aBcb', 'string').replaceAllInsensitive('', 'X') })
                .query(),
        ).toEqual("select concat(?, regexp_replace(?, '(?s)(.)', concat('$1', ?))) as v")
        const mysql57 = new MySql57DB(runner())
        expect(() =>
            mysql57
                .selectFromNoTable()
                .select({ v: mysql57.const('aBcb', 'string').replaceAll('', 'X') })
                .query(),
        ).toThrow('need a database with regexp_replace')
    })
    test('mysql-text-to-look-for-without-value', () => {
        // A parameter null inside the replace that escapes it is a binary text, which regexp_replace rejects
        const conn = new MySqlDefaultDB(runner())
        const text = conn.const('aBcb', 'string')
        const escapes =
            "replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(concat('', ?), '\\\\', '\\\\\\\\'), '.', '\\\\.'), '*', '\\\\*'), '+', '\\\\+'), '?', '\\\\?'), '^', '\\\\^'), '$', '\\\\$'), '{', '\\\\{'), '}', '\\\\}'), '(', '\\\\('), ')', '\\\\)'), '|', '\\\\|'), '[', '\\\\['), ']', '\\\\]')"
        expect([
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAllInsensitive(conn.optionalConst(null, 'string'), 'X') })
                .query(),
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAllInsensitive(conn.const('', 'string'), 'X') })
                .query(),
        ]).toEqual(['select regexp_replace(?, ' + escapes + ', ?) as v', "select concat(?, regexp_replace(?, '(?s)(.)', concat('$1', ?))) as v"])
        expect(
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAllInsensitive(conn.const('b', 'string'), 'X') })
                .query(),
        ).toEqual('select regexp_replace(?, ' + escapes.replace("concat('', ?)", '?') + ', ?) as v')
    })
    test('mariadb', () => {
        const conn = new MariaDB(runner())
        const text = conn.const('aBcb', 'string')
        const literal = conn.selectFromNoTable().select({ v: text.replaceAllInsensitive('', '\\') })
        expect([literal.query(), literal.params()]).toEqual(["select concat(?, regexp_replace(?, '(?s)(.)', concat('\\\\1', ?))) as v", ['\\', 'aBcb', '\\\\']])
        expect([
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAll(conn.const('', 'string'), 'X') })
                .query(),
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAll(conn.const('', 'string').toLowerCase(), 'X') })
                .query(),
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAllInsensitive('b', 'X') })
                .query(),
        ]).toEqual([
            "select concat(?, regexp_replace(?, '(?s)(.)', concat('\\\\1', ?))) as v",
            "select case when char_length(lower(?)) = 0 then concat(?, regexp_replace(?, '(?s)(.)', concat('\\\\1', ?))) else replace(?, lower(?), ?) end as v",
            'select regexp_replace(?, ?, ?) as v',
        ])
    })
    test('oracle', () => {
        const conn = new OracleDB(runner())
        const text = conn.const('aBcb', 'string')
        expect([
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAll('', 'X') })
                .query(),
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAllInsensitive('', 'X') })
                .query(),
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAll(conn.const('', 'string'), 'X') })
                .query(),
            // An empty text computed by the query is null: it can't be told from a null one
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAll(conn.const('', 'string').toLowerCase(), 'X') })
                .query(),
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAllInsensitive('b', 'X') })
                .query(),
        ]).toEqual([
            `select regexp_replace(:0, '()', :1) as "v" from dual`,
            `select regexp_replace(:0, '()', :1) as "v" from dual`,
            `select regexp_replace(:0, '()', :1) as "v" from dual`,
            'select replace(:0 collate BINARY, lower(:1) collate BINARY, :2) collate USING_NLS_COMP as "v" from dual',
            'select replace(:0 collate BINARY_CI, :1 collate BINARY_CI, :2) collate USING_NLS_COMP as "v" from dual',
        ])
    })
    test('sqlserver', () => {
        const conn = new SqlServerDB(runner())
        const text = conn.const('aBcb', 'string')
        expect([
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAll('', 'X') })
                .query(),
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAll(conn.const('', 'string'), 'X') })
                .query(),
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAllInsensitive(conn.const('', 'string'), 'X') })
                .query(),
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAllInsensitive('b', 'X') })
                .query(),
        ]).toEqual([
            "select regexp_replace(@0, '(?:)', @1) as v",
            "select regexp_replace(@0, '(?:)', @1) as v",
            "select regexp_replace(@0, '(?:)', @1) as v",
            'select replace(@0, @1, @2) as v',
        ])
        expect(
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAll(conn.const('', 'string').toLowerCase(), 'X') })
                .query(),
        ).toEqual(
            "select case when datalength(lower(@0)) = 0 then regexp_replace(@1, '(?:)', @2) else replace(@3 collate Latin1_General_BIN2, lower(@4) collate Latin1_General_BIN2, @5) collate DATABASE_DEFAULT end as v",
        )
        const sqlServer2022 = new SqlServer2022DB(runner())
        expect(() =>
            sqlServer2022
                .selectFromNoTable()
                .select({ v: sqlServer2022.const('aBcb', 'string').replaceAllInsensitive('', 'X') })
                .query(),
        ).toThrow('need a database with regexp_replace')
    })
    test('sqlite', () => {
        const conn = new SqliteDB(runner())
        const text = conn.const('aBcb', 'string')
        const literal = conn.selectFromNoTable().select({ v: text.replaceAll('', 'X') })
        // Without the functions of the library, a recursive query
        expect([literal.query(), literal.params()]).toEqual([
            "select (with recursive _replaced_1_(_text_, _replacement_, _result_) as (select ?1, ?2, '' union all select substr(_text_, 2), _replacement_, _result_ || _replacement_ || substr(_text_, 1, 1) from _replaced_1_ where _text_ <> '') select _result_ || _replacement_ from _replaced_1_ where _text_ = '') as v",
            ['aBcb', 'X'],
        ])
        expect(
            conn
                .selectFromNoTable()
                .select({ v: text.replaceAllInsensitive('b', 'X') })
                .query(),
        ).toEqual(
            "select (with recursive _replaced_1_(_text_, _find_, _replacement_, _result_) as (select ?1, ?2, ?3, '' union all select substr(_text_, instr(lower(_text_), lower(_find_)) + length(_find_)), _find_, _replacement_, _result_ || substr(_text_, 1, instr(lower(_text_), lower(_find_)) - 1) || _replacement_ from _replaced_1_ where instr(lower(_text_), lower(_find_)) > 0) select _result_ || _text_ from _replaced_1_ where instr(lower(_text_), lower(_find_)) = 0) as v",
        )
        const functions = new SqliteFunctionsDB(runner())
        const functionsText = functions.const('aBcb', 'string')
        expect([
            functions
                .selectFromNoTable()
                .select({ v: functionsText.replaceAll('', 'X') })
                .query(),
            functions
                .selectFromNoTable()
                .select({ v: functionsText.replaceAllInsensitive('', 'X') })
                .query(),
            functions
                .selectFromNoTable()
                .select({ v: functionsText.replaceAll(functions.const('', 'string'), 'X') })
                .query(),
            functions
                .selectFromNoTable()
                .select({ v: functionsText.replaceAllInsensitive(functions.const('', 'string'), 'X') })
                .query(),
            functions
                .selectFromNoTable()
                .select({ v: functionsText.replaceAll(functions.const('', 'string').toLowerCase(), 'X') })
                .query(),
            functions
                .selectFromNoTable()
                .select({ v: functionsText.replaceAllInsensitive(functions.const('', 'string').toLowerCase(), 'X') })
                .query(),
        ]).toEqual([
            "select tsq_ci_replace(?1, '', ?2) as v",
            "select tsq_ci_replace(?1, '', ?2) as v",
            "select tsq_ci_replace(?1, '', ?2) as v",
            "select tsq_ci_replace(?1, '', ?2) as v",
            "select case when length(lower(?1)) = 0 then tsq_ci_replace(?2, '', ?3) else replace(?4, lower(?5), ?6) end as v",
            'select tsq_ci_replace(?1, lower(?2), ?3) as v',
        ])
    })
})
