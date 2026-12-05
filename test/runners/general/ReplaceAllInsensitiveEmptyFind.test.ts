// replaceAllInsensitive with an empty text to look for, known when the query is built, gives the text as it is, as
// replaceAll does: on PostgreSQL, MySQL and MariaDB it is written as replace, because an empty pattern of
// regexp_replace puts the replacement at every position on PostgreSQL ('XaXBXcXbX') and is an error on MySQL. A text
// to look for that isn't empty keeps regexp_replace.

import { describe, expect, test } from '../../lib/testRunner.js'
import { MariaDBConnection } from '../../../src/exports/v2/mariadb.js'
import { MySqlConnection } from '../../../src/exports/v2/mysql.js'
import { OracleConnection } from '../../../src/exports/v2/oracle.js'
import { PostgreSqlConnection } from '../../../src/exports/v2/postgresql.js'
import { SqlServerConnection } from '../../../src/exports/v2/sqlserver.js'
import { SqliteConnection } from '../../../src/exports/v2/sqlite.js'
import { MockQueryRunner } from '../../../src/exports/v2/index.js'

class PostgreSqlDB extends PostgreSqlConnection<'PostgreSqlDB'> { protected override allowEmptyString = true }
class MySqlDB extends MySqlConnection<'MySqlDB'> { protected override allowEmptyString = true }
class MySqlCollationDB extends MySqlConnection<'MySqlCollationDB'> {
    protected override allowEmptyString = true
    protected override insensitiveCollation = 'utf8mb4_0900_ai_ci'
}
class MariaDB extends MariaDBConnection<'MariaDB'> { protected override allowEmptyString = true }
class OracleDB extends OracleConnection<'OracleDB'> { protected override allowEmptyString = true }
class SqlServerDB extends SqlServerConnection<'SqlServerDB'> { protected override allowEmptyString = true }
class SqliteDB extends SqliteConnection<'SqliteDB'> { protected override allowEmptyString = true }

function queriesOf(conn: PostgreSqlDB | MySqlDB | MySqlCollationDB | MariaDB | OracleDB | SqlServerDB | SqliteDB) {
    const text = conn.const('aBcb', 'string')
    return [
        conn.selectFromNoTable().select({ v: text.replaceAllInsensitive('', 'X') }).query(),
        conn.selectFromNoTable().select({ v: text.replaceAllInsensitiveIfValue('', 'X') }).query(),
        conn.selectFromNoTable().select({ v: text.replaceAll('', 'X') }).query(),
        conn.selectFromNoTable().select({ v: text.replaceAllInsensitive('b', 'X') }).query(),
    ]
}

describe('ReplaceAllInsensitiveEmptyFind', () => {
    test('postgresql', () => {
        expect(queriesOf(new PostgreSqlDB(new MockQueryRunner(() => [])))).toEqual([
            'select replace($1, $2, $3) as v',
            'select replace($1, $2, $3) as v',
            'select replace($1, $2, $3) as v',
            "select regexp_replace($1, $2, $3, 'gi') as v",
        ])
    })
    test('mysql', () => {
        expect(queriesOf(new MySqlDB(new MockQueryRunner(() => [])))).toEqual([
            'select replace(?, ?, ?) as v',
            'select replace(?, ?, ?) as v',
            'select replace(?, ?, ?) as v',
            'select regexp_replace(?, ?, ?) as v',
        ])
        expect(queriesOf(new MySqlCollationDB(new MockQueryRunner(() => [])))).toEqual([
            'select replace(?, ?, ?) as v',
            'select replace(?, ?, ?) as v',
            'select replace(?, ?, ?) as v',
            'select regexp_replace(? collate utf8mb4_0900_ai_ci, ? collate utf8mb4_0900_ai_ci, ?) as v',
        ])
    })
    test('mariadb', () => {
        expect(queriesOf(new MariaDB(new MockQueryRunner(() => [])))).toEqual([
            'select replace(?, ?, ?) as v',
            'select replace(?, ?, ?) as v',
            'select replace(?, ?, ?) as v',
            'select regexp_replace(?, ?, ?) as v',
        ])
    })
    test('oracle', () => {
        expect(queriesOf(new OracleDB(new MockQueryRunner(() => [])))).toEqual([
            'select replace(:0 collate BINARY_CI, :1 collate BINARY_CI, :2) collate USING_NLS_COMP as "v" from dual',
            'select replace(:0 collate BINARY_CI, :1 collate BINARY_CI, :2) collate USING_NLS_COMP as "v" from dual',
            'select replace(:0 collate BINARY, :1 collate BINARY, :2) collate USING_NLS_COMP as "v" from dual',
            'select replace(:0 collate BINARY_CI, :1 collate BINARY_CI, :2) collate USING_NLS_COMP as "v" from dual',
        ])
    })
    test('sqlserver', () => {
        expect(queriesOf(new SqlServerDB(new MockQueryRunner(() => [])))).toEqual([
            'select replace(@0, @1, @2) as v',
            'select replace(@0, @1, @2) as v',
            'select replace(@0 collate Latin1_General_BIN2, @1 collate Latin1_General_BIN2, @2) collate DATABASE_DEFAULT as v',
            'select replace(@0, @1, @2) as v',
        ])
    })
    test('sqlite', () => {
        expect(queriesOf(new SqliteDB(new MockQueryRunner(() => [])))).toEqual([
            'select replace(?1, ?2, ?3) as v',
            'select replace(?1, ?2, ?3) as v',
            'select replace(?1, ?2, ?3) as v',
            'select replace(?1, ?2, ?3) as v',
        ])
    })
})
