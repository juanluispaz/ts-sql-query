// replaceAll and replaceAllInsensitive with an empty text to look for, when the connection allows the empty string, put
// the replacement at every position, as String.prototype.replaceAll does ('aBcb' and 'X' give 'XaXBXcXbX'); the replace
// of every database gives the text as it is. An empty text known when the query is built writes that way alone; a text
// to look for that is a value of the query writes it in a case, where the database tells an empty text from null (not
// Oracle, where an empty text is null). A text to look for that isn't empty writes the SQL it always wrote, and without
// allowEmptyString the empty text is sent as null. MySQL before 8.0 and SQL Server before 2025 have no regexp_replace and
// keep replace.

import { describe, expect, test } from '../../lib/testRunner.js'
import { MariaDBConnection } from '../../../src/exports/v2/mariadb.js'
import { MySqlConnection } from '../../../src/exports/v2/mysql.js'
import { OracleConnection } from '../../../src/exports/v2/oracle.js'
import { PostgreSqlConnection } from '../../../src/exports/v2/postgresql.js'
import { SqlServerConnection } from '../../../src/exports/v2/sqlserver.js'
import { SqliteConnection } from '../../../src/exports/v2/sqlite.js'
import { MockQueryRunner } from '../../../src/exports/v2/index.js'

class PostgreSqlDB extends PostgreSqlConnection<'PostgreSqlDB'> { protected override allowEmptyString = true }
class PostgreSqlDefaultDB extends PostgreSqlConnection<'PostgreSqlDefaultDB'> { }
class MySqlDB extends MySqlConnection<'MySqlDB'> { protected override allowEmptyString = true }
class MySqlCollationDB extends MySqlConnection<'MySqlCollationDB'> {
    protected override allowEmptyString = true
    protected override insensitiveCollation = 'utf8mb4_0900_ai_ci'
}
class MySql57DB extends MySqlConnection<'MySql57DB'> {
    protected override allowEmptyString = true
    protected override compatibilityVersion = 5_007_000
}
class MySqlDefaultDB extends MySqlConnection<'MySqlDefaultDB'> { }
class MariaDB extends MariaDBConnection<'MariaDB'> { protected override allowEmptyString = true }
class OracleDB extends OracleConnection<'OracleDB'> { protected override allowEmptyString = true }
class SqlServerDB extends SqlServerConnection<'SqlServerDB'> { protected override allowEmptyString = true }
class SqlServer2022DB extends SqlServerConnection<'SqlServer2022DB'> {
    protected override allowEmptyString = true
    protected override compatibilityVersion = 16_000_000
}
class SqliteDB extends SqliteConnection<'SqliteDB'> { protected override allowEmptyString = true }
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
            conn.selectFromNoTable().select({ v: text.replaceAllInsensitive('', 'X') }).query(),
            conn.selectFromNoTable().select({ v: text.replaceAllIfValue('', 'X') }).query(),
            conn.selectFromNoTable().select({ v: text.replaceAll(find, 'X') }).query(),
            conn.selectFromNoTable().select({ v: text.replaceAll('b', 'X') }).query(),
            conn.selectFromNoTable().select({ v: text.replaceAllInsensitive('b', 'X') }).query(),
        ]).toEqual([
            "select regexp_replace($1, $2, $3, 'gi') as v",
            "select regexp_replace($1, '', $2, 'g') as v",
            "select case when $1 = '' then regexp_replace($2, '', $3, 'g') else replace($4, $5, $6) end as v",
            'select replace($1, $2, $3) as v',
            "select regexp_replace($1, $2, $3, 'gi') as v",
        ])
        const withoutEmptyString = new PostgreSqlDefaultDB(runner())
        const nullFind = withoutEmptyString.selectFromNoTable().select({ v: withoutEmptyString.const('aBcb', 'string').replaceAll('', 'X') })
        expect([nullFind.query(), nullFind.params()]).toEqual(['select replace($1, $2, $3) as v', ['aBcb', null, 'X']])
    })
    test('mysql', () => {
        const conn = new MySqlDB(runner())
        const text = conn.const('aBcb', 'string')
        const find = conn.const('', 'string')
        const literal = conn.selectFromNoTable().select({ v: text.replaceAll('', '$\\') })
        expect([literal.query(), literal.params()]).toEqual(["select concat(?, regexp_replace(?, '(?s)(.)', concat('$1', ?))) as v", ['$\\', 'aBcb', '\\$\\\\']])
        expect([
            conn.selectFromNoTable().select({ v: text.replaceAllInsensitive('', 'X') }).query(),
            conn.selectFromNoTable().select({ v: text.replaceAll(find, 'X') }).query(),
            conn.selectFromNoTable().select({ v: text.replaceAll('b', 'X') }).query(),
            conn.selectFromNoTable().select({ v: text.replaceAllInsensitive('b', 'X') }).query(),
        ]).toEqual([
            "select concat(?, regexp_replace(?, '(?s)(.)', concat('$1', ?))) as v",
            "select case when char_length(?) = 0 then concat(?, regexp_replace(?, '(?s)(.)', concat('$1', ?))) else replace(?, ?, ?) end as v",
            'select replace(?, ?, ?) as v',
            'select regexp_replace(?, ?, ?) as v',
        ])
        const collation = new MySqlCollationDB(runner())
        expect(collation.selectFromNoTable().select({ v: collation.const('aBcb', 'string').replaceAllInsensitive('', 'X') }).query())
            .toEqual("select concat(?, regexp_replace(?, '(?s)(.)', concat('$1', ?))) as v")
        const mysql57 = new MySql57DB(runner())
        expect(mysql57.selectFromNoTable().select({ v: mysql57.const('aBcb', 'string').replaceAll('', 'X') }).query()).toEqual('select replace(?, ?, ?) as v')
    })
    test('mysql-text-to-look-for-without-value', () => {
        // A parameter null inside the replace that escapes it is a binary text, which regexp_replace rejects
        const conn = new MySqlDefaultDB(runner())
        const text = conn.const('aBcb', 'string')
        const escapes = "replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(concat('', ?), '\\\\', '\\\\\\\\'), '.', '\\\\.'), '*', '\\\\*'), '+', '\\\\+'), '?', '\\\\?'), '^', '\\\\^'), '$', '\\\\$'), '{', '\\\\{'), '}', '\\\\}'), '(', '\\\\('), ')', '\\\\)'), '|', '\\\\|'), '[', '\\\\['), ']', '\\\\]')"
        expect([
            conn.selectFromNoTable().select({ v: text.replaceAllInsensitive(conn.optionalConst(null, 'string'), 'X') }).query(),
            conn.selectFromNoTable().select({ v: text.replaceAllInsensitive(conn.const('', 'string'), 'X') }).query(),
        ]).toEqual([
            'select regexp_replace(?, ' + escapes + ', ?) as v',
            'select regexp_replace(?, ' + escapes + ', ?) as v',
        ])
        expect(conn.selectFromNoTable().select({ v: text.replaceAllInsensitive(conn.const('b', 'string'), 'X') }).query())
            .toEqual('select regexp_replace(?, ' + escapes.replace("concat('', ?)", '?') + ', ?) as v')
    })
    test('mariadb', () => {
        const conn = new MariaDB(runner())
        const text = conn.const('aBcb', 'string')
        const literal = conn.selectFromNoTable().select({ v: text.replaceAllInsensitive('', '\\') })
        expect([literal.query(), literal.params()]).toEqual(["select concat(?, regexp_replace(?, '(?s)(.)', concat('\\\\1', ?))) as v", ['\\', 'aBcb', '\\\\']])
        expect([
            conn.selectFromNoTable().select({ v: text.replaceAll(conn.const('', 'string'), 'X') }).query(),
            conn.selectFromNoTable().select({ v: text.replaceAllInsensitive('b', 'X') }).query(),
        ]).toEqual([
            "select case when char_length(?) = 0 then concat(?, regexp_replace(?, '(?s)(.)', concat('\\\\1', ?))) else replace(?, ?, ?) end as v",
            'select regexp_replace(?, ?, ?) as v',
        ])
    })
    test('oracle', () => {
        const conn = new OracleDB(runner())
        const text = conn.const('aBcb', 'string')
        expect([
            conn.selectFromNoTable().select({ v: text.replaceAll('', 'X') }).query(),
            conn.selectFromNoTable().select({ v: text.replaceAllInsensitive('', 'X') }).query(),
            // An empty text of the query is null: it can't be told from a null one
            conn.selectFromNoTable().select({ v: text.replaceAll(conn.const('', 'string'), 'X') }).query(),
            conn.selectFromNoTable().select({ v: text.replaceAllInsensitive('b', 'X') }).query(),
        ]).toEqual([
            `select regexp_replace(:0, '()', :1) as "v" from dual`,
            `select regexp_replace(:0, '()', :1) as "v" from dual`,
            'select replace(:0 collate BINARY, :1 collate BINARY, :2) collate USING_NLS_COMP as "v" from dual',
            'select replace(:0 collate BINARY_CI, :1 collate BINARY_CI, :2) collate USING_NLS_COMP as "v" from dual',
        ])
    })
    test('sqlserver', () => {
        const conn = new SqlServerDB(runner())
        const text = conn.const('aBcb', 'string')
        expect([
            conn.selectFromNoTable().select({ v: text.replaceAll('', 'X') }).query(),
            conn.selectFromNoTable().select({ v: text.replaceAll(conn.const('', 'string'), 'X') }).query(),
            conn.selectFromNoTable().select({ v: text.replaceAllInsensitive(conn.const('', 'string'), 'X') }).query(),
            conn.selectFromNoTable().select({ v: text.replaceAllInsensitive('b', 'X') }).query(),
        ]).toEqual([
            "select regexp_replace(@0, '(?:)', @1) as v",
            "select case when datalength(@0) = 0 then regexp_replace(@1, '(?:)', @2) else replace(@3 collate Latin1_General_BIN2, @4 collate Latin1_General_BIN2, @5) collate DATABASE_DEFAULT end as v",
            "select case when datalength(@0) = 0 then regexp_replace(@1, '(?:)', @2) else replace(@3, @4, @5) end as v",
            'select replace(@0, @1, @2) as v',
        ])
        const sqlServer2022 = new SqlServer2022DB(runner())
        expect(sqlServer2022.selectFromNoTable().select({ v: sqlServer2022.const('aBcb', 'string').replaceAllInsensitive('', 'X') }).query())
            .toEqual('select replace(@0, @1, @2) as v')
    })
    test('sqlite', () => {
        const conn = new SqliteDB(runner())
        const text = conn.const('aBcb', 'string')
        const literal = conn.selectFromNoTable().select({ v: text.replaceAll('', 'X') })
        expect([literal.query(), literal.params()]).toEqual([
            'select (with recursive tsq_replace_all(tsq_i, tsq_r) as (select 0, ?1 union all select tsq_i + 1, tsq_r || substr(?2, tsq_i + 1, 1) || ?3 from tsq_replace_all where tsq_i < length(?4)) select tsq_r from tsq_replace_all where tsq_i = length(?5)) as v',
            ['X', 'aBcb', 'X', 'aBcb', 'aBcb'],
        ])
        expect(conn.selectFromNoTable().select({ v: text.replaceAllInsensitive('b', 'X') }).query()).toEqual('select replace(?1, ?2, ?3) as v')
        const functions = new SqliteFunctionsDB(runner())
        const functionsText = functions.const('aBcb', 'string')
        expect([
            functions.selectFromNoTable().select({ v: functionsText.replaceAll('', 'X') }).query(),
            functions.selectFromNoTable().select({ v: functionsText.replaceAllInsensitive('', 'X') }).query(),
            functions.selectFromNoTable().select({ v: functionsText.replaceAll(functions.const('', 'string'), 'X') }).query(),
            functions.selectFromNoTable().select({ v: functionsText.replaceAllInsensitive(functions.const('', 'string'), 'X') }).query(),
        ]).toEqual([
            "select tsq_ci_replace(?1, '', ?2) as v",
            'select tsq_ci_replace(?1, ?2, ?3) as v',
            "select case when length(?1) = 0 then tsq_ci_replace(?2, '', ?3) else replace(?4, ?5, ?6) end as v",
            'select tsq_ci_replace(?1, ?2, ?3) as v',
        ])
    })
})
