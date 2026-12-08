// The text the library writes in the SQL that isn't a parameter, on every database: a name with the quote of the
// database inside is quoted with that quote doubled, a name that looks quoted but isn't quoted well is quoted, and a
// name of a table, a function or a sequence with characters a name without quotes can't have is quoted; the names that
// are written as they are keep being written as they are. The keys of the objects of aggregateAsArray, the values of
// a CustomBooleanTypeAdapter and the names of collations are written as literals or names that can't end early. A key
// of a dynamic filter that names an inherited property (constructor, toString) is rejected as an unknown one.

import { describe, expect, test } from '../../lib/testRunner.js'
import { MariaDBConnection } from '#ts-sql-query/mariadb'
import { MySqlConnection } from '#ts-sql-query/mysql'
import { OracleConnection } from '#ts-sql-query/oracle'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { SqlServerConnection } from '#ts-sql-query/sqlserver'
import { SqliteConnection } from '#ts-sql-query/sqlite'
import { CustomBooleanTypeAdapter, MockQueryRunner, Table } from '#ts-sql-query'
import { reasonOf } from '../lib/runnerContract.js'
import { ofDatabase } from '../../lib/ofDatabase.js'

class PostgreSqlDB extends PostgreSqlConnection<'PostgreSqlDB'> {}
class OracleDB extends OracleConnection<'OracleDB'> {}
class SqlServerDB extends SqlServerConnection<'SqlServerDB'> {}
class MySqlDB extends MySqlConnection<'MySqlDB'> {}
class MariaDB extends MariaDBConnection<'MariaDB'> {}
class SqliteDB extends SqliteConnection<'SqliteDB'> {}
class SqlServer2022DB extends SqlServerConnection<'SqlServer2022DB'> {
    protected override compatibilityVersion = 16_000_000
}

const databases = ['postgreSql', 'oracle', 'sqlServer', 'mySql', 'mariaDB', 'sqlite'] as const
type Database = (typeof databases)[number]

let lastQuery = ''
function queryRunnerFor(database: Database) {
    return ofDatabase(
        new MockQueryRunner((_type, query) => {
            lastQuery = query
            return 1
        }, {}),
        database,
    )
}

function connectionFor(database: Database): any {
    const queryRunner = queryRunnerFor(database)
    switch (database) {
        case 'postgreSql':
            return new PostgreSqlDB(queryRunner)
        case 'oracle':
            return new OracleDB(queryRunner)
        case 'sqlServer':
            return new SqlServerDB(queryRunner)
        case 'mySql':
            return new MySqlDB(queryRunner)
        case 'mariaDB':
            return new MariaDB(queryRunner)
        case 'sqlite':
            return new SqliteDB(queryRunner)
    }
}

// A table of any of the connections: the names are the point, not the database of the type
function tableNamed(tableName: string, columnName: string) {
    return new (class TNamed extends Table<PostgreSqlDB, 'TNamed'> {
        id = this.primaryKey('id', 'int')
        value = this.column(columnName, 'string')
        constructor() {
            super(tableName)
        }
    })()
}

// The name of the table as the select writes it
function fromOf(database: Database, tableName: string): string {
    const t = tableNamed(tableName, 'value')
    const query: string = connectionFor(database).selectFrom(t).select({ id: t.id }).query()
    return query.slice(query.indexOf(' from ') + ' from '.length)
}

describe('Names with the quote of the database inside', () => {
    test('a-column-a-table-an-alias-and-a-key-of-the-projection-are-quoted-with-the-quote-doubled', () => {
        const sqlOf = (database: Database) => {
            const t = tableNamed('my"ta`b]le', 'we"ird`col]').as('a"`]; drop table x; --')
            return connectionFor(database).selectFrom(t).select({ 'x"`] from users; --': t.value }).query()
        }
        expect(sqlOf('postgreSql')).toBe(
            'select "a""`]; drop table x; --"."we""ird`col]" as "x""`] from users; --" from "my""ta`b]le" as "a""`]; drop table x; --"',
        )
        expect(sqlOf('oracle')).toBe('select "a""`]; drop table x; --"."we""ird`col]" as "x""`] from users; --" from "my""ta`b]le" "a""`]; drop table x; --"')
        expect(sqlOf('sqlServer')).toBe(
            'select [a"`]]; drop table x; --].[we"ird`col]]] as [x"`]] from users; --] from [my"ta`b]]le] as [a"`]]; drop table x; --]',
        )
        expect(sqlOf('mySql')).toBe('select `a"``]; drop table x; --`.`we"ird``col]` as `x"``] from users; --` from `my"ta``b]le` as `a"``]; drop table x; --`')
        expect(sqlOf('mariaDB')).toBe(
            'select `a"``]; drop table x; --`.`we"ird``col]` as `x"``] from users; --` from `my"ta``b]le` as `a"``]; drop table x; --`',
        )
        expect(sqlOf('sqlite')).toBe(
            'select "a""`]; drop table x; --"."we""ird`col]" as "x""`] from users; --" from "my""ta`b]le" as "a""`]; drop table x; --"',
        )
    })

    test('a-name-that-starts-and-ends-with-the-quote-but-is-not-quoted-well-is-quoted', () => {
        const sqlOf = (database: Database, name: string) => {
            const t = tableNamed('t', 'value').as(name)
            return connectionFor(database).selectFrom(t).select({ id: t.id }).query()
        }
        expect(sqlOf('postgreSql', '"a" from x; --"')).toBe('select """a"" from x; --""".id as id from t as """a"" from x; --"""')
        expect(sqlOf('sqlServer', '[a] from x; --]')).toBe('select [[a]] from x; --]]].id as id from t as [[a]] from x; --]]]')
        expect(sqlOf('mySql', '`a` from x; --`')).toBe('select ```a`` from x; --```.id as id from t as ```a`` from x; --```')
    })

    test('a-name-of-a-table-of-a-function-or-of-a-sequence-with-characters-of-sql-is-quoted', async () => {
        expect(fromOf('postgreSql', 'x;delete/**/from/**/y;--')).toBe('"x;delete/**/from/**/y;--"')
        expect(fromOf('sqlServer', 'x;delete/**/from/**/y;--')).toBe('[x;delete/**/from/**/y;--]')
        expect(fromOf('mySql', 'x;delete/**/from/**/y;--')).toBe('`x;delete/**/from/**/y;--`')
        const callOf = async (database: Database) => {
            await connectionFor(database)['executeFunction']('f(1);drop/**/table/**/x;--', [], 'int', 'required')
            return lastQuery
        }
        expect(await callOf('postgreSql')).toBe('select "f(1);drop/**/table/**/x;--"()')
        expect(await callOf('sqlServer')).toBe('select [f(1);drop/**/table/**/x;--]()')
        expect(await callOf('mySql')).toBe('select `f(1);drop/**/table/**/x;--`()')
    })
})

describe('Names written as they are', () => {
    test('a-name-of-several-parts-quoted-well-or-with-the-characters-of-a-name-without-quotes-is-written-as-it-is', () => {
        const names: Record<Database, string[]> = {
            postgreSql: ['s.t', '"s"."T"', 's."T"', '"S".t', 'año', '"a""b"'],
            oracle: ['s.t', '"S"."T"', 'SYS.V$SESSION', 'T#1', 'emp@remote', 's.emp@remote.example.com', '"S"."T"@remote'],
            sqlServer: ['dbo.t', '[s].[t]', 'dbo.[Order]', '#tmp', '##global', '@tableVariable', 'db..t', '"dbo"."t"', '[a]]b]'],
            mySql: ['db.t', '`db`.`t`', 'db.`Order`', '$t', '"t"', '`a``b`'],
            mariaDB: ['db.t', '`db`.`t`', 'db.`Order`', '$t', '"t"'],
            sqlite: ['main.t', '"main"."t"', '[t]', '`t`', 'main.[t]'],
        }
        for (const database of databases) {
            for (const name of names[database]) {
                expect(fromOf(database, name)).toBe(name)
            }
        }
    })

    test('a-name-with-quotes-that-the-database-would-read-otherwise-is-quoted', () => {
        // On MySQL a text in double quotes ends at an escaped quote; on SQLite a name in brackets ends at its first ]
        expect(fromOf('mySql', '"a\\"."; drop table x; --"')).toBe('`"a\\"."; drop table x; --"`')
        expect(fromOf('sqlite', '[a]]; drop table x; --]')).toBe('"[a]]; drop table x; --]"')
        expect(fromOf('postgreSql', '[a]')).toBe('"[a]"')
        expect(fromOf('oracle', '`a`')).toBe('"`a`"')
    })

    test('a-name-with-a-character-that-only-other-databases-accept-without-quotes-is-quoted', () => {
        // On MariaDB and MySQL `#` starts a comment that runs to the end of the line
        const deleteOf = (database: Database) => {
            const t = tableNamed('t#', 'value')
            return connectionFor(database).deleteFrom(t).where(t.id.equals(1)).query()
        }
        expect(deleteOf('mySql')).toBe('delete from `t#` where id = ?')
        expect(deleteOf('mariaDB')).toBe('delete from `t#` where id = ?')
        // On PostgreSQL `#` and `@` are operators, and `$` starting a part is a parameter or opens a text quoted with dollars
        expect(fromOf('postgreSql', 't#x')).toBe('"t#x"')
        expect(fromOf('postgreSql', 't@x')).toBe('"t@x"')
        expect(fromOf('postgreSql', 's.$$')).toBe('"s.$$"')
        expect(fromOf('postgreSql', 's.t$1')).toBe('s.t$1')
        // On SQLite `#x`, `@x` and `$x` are parameters
        expect(fromOf('sqlite', 't#x')).toBe('"t#x"')
        expect(fromOf('sqlite', 't@x')).toBe('"t@x"')
        expect(fromOf('sqlite', '$t')).toBe('"$t"')
        expect(fromOf('sqlite', 't$1')).toBe('t$1')
    })

    test('a-quoted-name-followed-by-characters-without-quotes-is-quoted-as-an-alias-or-a-key-of-the-projection', () => {
        const sqlOf = (database: Database) => {
            const t = tableNamed('t', 'value').as('`a`#')
            return connectionFor(database).selectFrom(t).where(t.id.equals(1)).select({ '`a`#': t.id }).query()
        }
        expect(sqlOf('mySql')).toBe('select ```a``#`.id as ```a``#` from t as ```a``#` where ```a``#`.id = ?')
        expect(sqlOf('mariaDB')).toBe('select ```a``#`.id as ```a``#` from t as ```a``#` where ```a``#`.id = ?')
    })

    test('a-name-quoted-with-unicode-escapes-is-written-as-it-is-on-postgresql', () => {
        expect(fromOf('postgreSql', 'U&"d\\0061t"')).toBe('U&"d\\0061t"')
        expect(fromOf('postgreSql', 's.U&"d!0061t" UESCAPE \'!\'')).toBe('s.U&"d!0061t" UESCAPE \'!\'')
        // A backslash in UESCAPE would escape the quote of its text with standard_conforming_strings off
        expect(fromOf('postgreSql', 'U&"a" UESCAPE \'\\\'')).toBe('"U&""a"" UESCAPE \'\\\'"')
    })
})

describe('Literals', () => {
    test('a-key-of-the-object-of-aggregateAsArray-is-a-literal-with-its-quotes-doubled', () => {
        const sqlOf = (conn: any) => {
            const t = tableNamed('t', 'value')
            return conn
                .selectFrom(t)
                .select({ list: conn.aggregateAsArray({ "it's": t.id, 'a\\b': t.value }) })
                .query()
        }
        expect(sqlOf(connectionFor('postgreSql'))).toBe("select (json_agg(json_build_object('it''s', id, 'a\\b', value)))::text as list from t")
        expect(sqlOf(connectionFor('oracle'))).toBe("select json_arrayagg(json_object('it''s' value id, 'a\\b' value value)) as \"list\" from t")
        expect(sqlOf(connectionFor('sqlServer'))).toBe("select json_arrayagg(json_object('it''s':id, 'a\\b':value)) as list from t")
        // Below SQL Server 2025 the JSON is written as text: the key goes in it as a JSON string
        expect(sqlOf(new SqlServer2022DB(queryRunnerFor('sqlServer')))).toBe(
            "select concat('[', string_agg(concat('{', '\"it''s\": ', convert(nvarchar(41), id), ', \"a\\\\b\": ', '\"' + string_escape(convert(nvarchar(max), value), 'json') + '\"', '}'), ','), ']') as list from t",
        )
        expect(sqlOf(connectionFor('mySql'))).toBe("select cast(json_arrayagg(json_object('it''s', id, 'a\\\\b', value)) as char) as list from t")
        expect(sqlOf(connectionFor('mariaDB'))).toBe("select cast(json_arrayagg(json_object('it''s', id, 'a\\\\b', `value`)) as char) as list from t")
        expect(sqlOf(connectionFor('sqlite'))).toBe("select json_group_array(json_object('it''s', id, 'a\\b', value)) as list from t")
    })

    test('a-text-value-of-a-CustomBooleanTypeAdapter-is-a-literal-with-its-quotes-doubled', () => {
        const sqlOf = (database: Database) => {
            const t = new (class TFlag extends Table<PostgreSqlDB, 'TFlag'> {
                id = this.primaryKey('id', 'int')
                flag = this.column('flag', 'boolean', new CustomBooleanTypeAdapter("Y'", "N\\'"))
                constructor() {
                    super('t')
                }
            })()
            return connectionFor(database).selectFrom(t).where(t.flag).select({ flag: t.flag }).query()
        }
        expect(sqlOf('postgreSql')).toBe("select (flag = 'Y''') as flag from t where flag = 'Y'''")
        expect(sqlOf('oracle')).toBe("select case when flag = 'Y''' then 1 else 0 end as \"flag\" from t where (flag = 'Y''')")
        expect(sqlOf('sqlServer')).toBe("select cast(case when flag = 'Y''' then 1 else 0 end as bit) as flag from t where (flag = 'Y''')")
        expect(sqlOf('mySql')).toBe("select (flag = 'Y''') as flag from t where flag = 'Y'''")
        expect(sqlOf('mariaDB')).toBe("select (flag = 'Y''') as flag from t where flag = 'Y'''")
        expect(sqlOf('sqlite')).toBe("select (flag = 'Y''') as flag from t where flag = 'Y'''")
    })
})

describe('Names of collations', () => {
    class PostgreSqlInsensitiveDB extends PostgreSqlConnection<'PostgreSqlInsensitiveDB'> {
        protected override insensitiveCollation = 'und"-x-icu'
    }
    class MySqlInsensitiveDB extends MySqlConnection<'MySqlInsensitiveDB'> {
        protected override insensitiveCollation = "utf8mb4_bin' or 1 = 1 --"
    }
    class SqlServerInsensitiveDB extends SqlServerConnection<'SqlServerInsensitiveDB'> {
        protected override insensitiveCollation = 'Latin1_General_CI_AS; drop table x; --'
        protected override replaceCollation = 'Latin1 General'
    }
    class OracleInsensitiveDB extends OracleConnection<'OracleInsensitiveDB'> {
        protected override insensitiveCollation = 'BINARY_CI'
        protected override replaceCollation = 'BINARY"; --'
    }

    test('a-name-with-characters-a-collation-has-not-is-quoted-as-an-identifier', () => {
        const sqlOf = (conn: any) => {
            const t = tableNamed('t', 'value')
            return conn.selectFrom(t).where(t.value.equalsInsensitive('a')).select({ id: t.id }).query()
        }
        expect(sqlOf(new PostgreSqlInsensitiveDB(queryRunnerFor('postgreSql')))).toBe('select id as id from t where value = $1 collate "und""-x-icu"')
        expect(sqlOf(new MySqlInsensitiveDB(queryRunnerFor('mySql')))).toBe("select id as id from t where value = ? collate `utf8mb4_bin' or 1 = 1 --`")
        expect(sqlOf(new SqlServerInsensitiveDB(queryRunnerFor('sqlServer')))).toBe(
            'select id as id from t where value = @0 collate [Latin1_General_CI_AS; drop table x; --]',
        )
        expect(sqlOf(new OracleInsensitiveDB(queryRunnerFor('oracle')))).toBe('select id as "id" from t where value = :0 collate BINARY_CI')
    })

    test('the-collation-of-replace-and-of-collate-are-checked-the-same-way', () => {
        const replaceOf = (conn: any) => {
            const t = tableNamed('t', 'value')
            return conn
                .selectFrom(t)
                .select({ value: t.value.replaceAll('a', 'b') })
                .query()
        }
        expect(replaceOf(new SqlServerInsensitiveDB(queryRunnerFor('sqlServer')))).toBe(
            'select replace(value collate [Latin1 General], @0 collate [Latin1 General], @1) collate DATABASE_DEFAULT as value from t',
        )
        expect(replaceOf(new OracleInsensitiveDB(queryRunnerFor('oracle')))).toBe(
            'select replace(value collate "BINARY""; --", :0 collate "BINARY""; --", :1) collate USING_NLS_COMP as "value" from t',
        )
        const collateOf = (database: Database, collation: string) => {
            const t = tableNamed('t', 'value')
            return connectionFor(database).selectFrom(t).where(t.value.collate(collation).equals('a')).select({ id: t.id }).query()
        }
        expect(collateOf('sqlite', 'NOCASE')).toBe('select id as id from t where (value collate NOCASE) = ?1')
        expect(collateOf('sqlite', 'NOCASE = 1 or 1')).toBe('select id as id from t where (value collate "NOCASE = 1 or 1") = ?1')
        expect(collateOf('sqlServer', 'Latin1_General_BIN2')).toBe('select id as id from t where (value collate Latin1_General_BIN2) = @0')
        expect(collateOf('sqlServer', 'x] = 1 or [y')).toBe('select id as id from t where (value collate [x]] = 1 or [y]) = @0')
        expect(collateOf('mariaDB', 'utf8mb4_bin')).toBe('select id as id from t where (`value` collate utf8mb4_bin) = ?')
        // `#` starts a comment on MariaDB and MySQL, not on SQL Server
        expect(collateOf('mySql', 'x#')).toBe('select id as id from t where (value collate `x#`) = ?')
        expect(collateOf('sqlServer', 'x#')).toBe('select id as id from t where (value collate x#) = @0')
    })
})

describe('Keys of a dynamic filter', () => {
    function conditionOf(filter: any, ofAClass = false): unknown {
        const t = tableNamed('t', 'value')
        const conn = connectionFor('postgreSql')
        class Rules {
            hasValue(value: boolean) {
                return value ? t.value.isNotNull() : t.value.isNull()
            }
        }
        const extension = ofAClass
            ? new Rules()
            : {
                  hasValue: (value: boolean) => (value ? t.value.isNotNull() : t.value.isNull()),
              }
        try {
            conn.dynamicConditionFor({ id: t.id, value: t.value }, extension).withValues(filter)
            return 'no error'
        } catch (error) {
            return reasonOf(error) ?? String(error)
        }
    }

    test('a-key-that-names-an-inherited-property-is-an-unknown-column', () => {
        expect(conditionOf({ constructor: true })).toBe('DYNAMIC_CONDITION_UNKNOWN_COLUMN')
        expect(conditionOf({ toString: { equals: 1 } })).toBe('DYNAMIC_CONDITION_UNKNOWN_COLUMN')
        expect(conditionOf({ __defineGetter__: { equals: 1 } })).toBe('DYNAMIC_CONDITION_UNKNOWN_COLUMN')
        expect(conditionOf({ hasValue: true, value: { hasValue: false } })).toBe('no error')
    })

    test('an-extension-that-is-an-instance-of-a-class-keeps-its-rules-but-not-the-inherited-ones', () => {
        expect(conditionOf({ hasValue: true, value: { hasValue: false } }, true)).toBe('no error')
        expect(conditionOf({ constructor: true }, true)).toBe('DYNAMIC_CONDITION_UNKNOWN_COLUMN')
        expect(conditionOf({ toString: { equals: 1 } }, true)).toBe('DYNAMIC_CONDITION_UNKNOWN_COLUMN')
    })

    test('a-key-of-a-column-that-names-an-inherited-property-is-an-unknown-operation', () => {
        expect(conditionOf({ value: { constructor: 1 } })).toBe('DYNAMIC_CONDITION_UNKNOWN_OPERATION')
        expect(conditionOf({ value: { toString: 1 } })).toBe('DYNAMIC_CONDITION_UNKNOWN_OPERATION')
        expect(conditionOf({ id: { valueOf: 1 } })).toBe('DYNAMIC_CONDITION_UNKNOWN_OPERATION')
    })
})
