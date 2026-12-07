// The process of the reviver cases of AggregatedArrayNumberText.test.ts: it replaces JSON.parse of its own process with
// one that notes whether it was given a reviver, runs each query over a MockQueryRunner that returns the JSON of the
// array, and prints, for each case, whether each JSON.parse of the query had a reviver.

import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { SqliteConnection } from '#ts-sql-query/sqlite'
import { IntegersType, Table, MockQueryRunner, type DefaultTypeAdapter, type TypeAdapterValueFromDBContext } from '#ts-sql-query'
import { printResult } from '../../../lib/ownProcess.js'

abstract class UnitsType extends IntegersType<number, 'Units'> {
    static override readonly type = 'Units'

    static override transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext, next: DefaultTypeAdapter): unknown {
        return next.transformValueFromDB(value, context)
    }
}

class DBConnection extends PostgreSqlConnection<'DBConnection'> {}

class ConnectionThatConverts extends PostgreSqlConnection<'DBConnection'> {
    protected override transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext): unknown {
        return super.transformValueFromDB(value, context)
    }
}

class SqliteDBConnection extends SqliteConnection<'DBConnection'> {}

const tThing = new (class TThing extends Table<DBConnection, 'TThing'> {
    id = this.column('id', 'int')
    units = this.column('units', UnitsType)
    name = this.column('name', 'string')
    birthday = this.column('birthday', 'localDate')
    constructor() {
        super('thing')
    }
})()

const tSqliteThing = new (class TSqliteThing extends Table<SqliteDBConnection, 'TSqliteThing'> {
    id = this.column('id', 'int')
    birthday = this.column('birthday', 'localDate')
    constructor() {
        super('thing')
    }
})()

function connectionReturning<CONNECTION>(Connection: new (queryRunner: MockQueryRunner) => CONNECTION, json: string): CONNECTION {
    return new Connection(new MockQueryRunner(() => [{ id: 1, things: json }]))
}

let withReviver: boolean[] = []
const parse = JSON.parse
JSON.parse = function (text: string, reviver?: (this: any, key: string, value: any, context: { source?: string }) => any) {
    withReviver.push(reviver !== undefined)
    return parse(text, reviver)
}

/** Whether JSON.parse was called with a reviver while the query ran */
async function parsedWithAReviver(query: { executeSelectMany(): Promise<unknown> }): Promise<boolean[]> {
    withReviver = []
    await query.executeSelectMany()
    return withReviver
}

const result: Record<string, boolean[]> = {}

const conn = connectionReturning(DBConnection, '[{"id":1,"birthday":"2024-01-15"}]')
result['library data types'] = await parsedWithAReviver(
    conn
        .selectFrom(tThing)
        .select({ id: tThing.id, things: conn.aggregateAsArray({ id: tThing.id, birthday: tThing.birthday }) })
        .groupBy('id'),
)
// SqliteConnection overrides transformValueFromDB, and it is the library's
const sqliteConn = connectionReturning(SqliteDBConnection, '[{"id":1,"birthday":"2024-01-15"}]')
result['library data types on sqlite'] = await parsedWithAReviver(
    sqliteConn
        .selectFrom(tSqliteThing)
        .select({ id: tSqliteThing.id, things: sqliteConn.aggregateAsArray({ id: tSqliteThing.id, birthday: tSqliteThing.birthday }) })
        .groupBy('id'),
)

const withUser = connectionReturning(DBConnection, '[{"id":1,"name":"a","units":2}]')
result['a string'] = await parsedWithAReviver(
    withUser
        .selectFrom(tThing)
        .select({ id: tThing.id, things: withUser.aggregateAsArray({ id: tThing.id, name: tThing.name }) })
        .groupBy('id'),
)
result['a data type of the user'] = await parsedWithAReviver(
    withUser
        .selectFrom(tThing)
        .select({ id: tThing.id, things: withUser.aggregateAsArray({ id: tThing.id, units: tThing.units }) })
        .groupBy('id'),
)

const converts = connectionReturning(ConnectionThatConverts, '[{"id":1}]')
result['a connection of the user that converts'] = await parsedWithAReviver(
    converts
        .selectFrom(tThing)
        .select({ id: tThing.id, things: converts.aggregateAsArray({ id: tThing.id }) })
        .groupBy('id'),
)

printResult(result)
