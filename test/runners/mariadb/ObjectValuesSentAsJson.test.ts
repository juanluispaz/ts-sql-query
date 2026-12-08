// A value of a data type of the user without a conversion that is an array or a plain object, like one taken from the
// JSON of a request, reaches mariadb as its JSON text: mariadb writes the values in the text of the query, and would
// write an array as a list of values (`token = 'a','b'`, which changes the shape of the SQL) and an object with a GeoJSON
// `type` as a geometry (`ST_PointFromText(...)`). The params that logs and interceptors see keep the value the
// connection handed. A parameter of SQL written by hand goes as it is, as mariadb reads it. Nothing connects: the
// connection of the driver is a fake that keeps what it receives.

import type { Connection } from 'mariadb'
import { describe, expect, test } from '../../lib/testRunner.js'
import { MariaDBConnection } from '#ts-sql-query/mariadb'
import { MariaDBQueryRunner } from '#ts-sql-query/mariadb/mariadb'
import { EqualableType, InterceptorQueryRunner, Table, type QueryRunner, type QueryType } from '#ts-sql-query'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'

const Token = EqualableType.of<unknown, 'Token'>('Token')

class DBConnection extends MariaDBConnection<'DBConnection'> {}

class TUsers extends Table<DBConnection, 'TUsers'> {
    id = this.column('id', 'int')
    token = this.column('token', Token)
    constructor() {
        super('users')
    }
}
const tUsers = new TUsers()

/** Keeps the params each query is executed with, as a log sees them */
class ParamsOfTheLog extends InterceptorQueryRunner<undefined> {
    readonly seen: unknown[][] = []
    onQuery(_queryType: QueryType, _query: string, params: any[]): undefined {
        this.seen.push(params.slice())
        return undefined
    }
    onQueryResult(): void {}
    onQueryError(): void {}
}

/** A connection of mariadb that keeps the values it receives and answers with no rows */
function mariaDBConnection(received: unknown[][]): Connection {
    return {
        query(_options: unknown, values: unknown[]) {
            received.push(values)
            return Promise.resolve([])
        },
    } as unknown as Connection
}

function selectWithTokens(runner: QueryRunner, body: string): Promise<unknown> {
    const conn = new DBConnection(runner)
    const condition = conn.dynamicConditionFor({ token: tUsers.token })
    return conn
        .selectFrom(tUsers)
        .where(condition.withValues(JSON.parse(body)))
        .select({ id: tUsers.id })
        .executeSelectMany()
}

describe('MariaDBQueryRunner: an array or an object of a type of the user', () => {
    test('an-array-is-sent-as-its-json-not-as-a-list', async () => {
        const received: unknown[][] = []
        const log = new ParamsOfTheLog(new MariaDBQueryRunner(mariaDBConnection(received)))
        await selectWithTokens(log, '{"token":{"equals":["a","b"]}}')
        expect(received).toEqual([['["a","b"]']])
        expect(log.seen).toEqual([[['a', 'b']]])
    })

    test('an-object-with-a-geojson-type-is-sent-as-its-json-not-as-a-geometry', async () => {
        const received: unknown[][] = []
        const log = new ParamsOfTheLog(new MariaDBQueryRunner(mariaDBConnection(received)))
        await selectWithTokens(log, '{"token":{"equals":{"type":"Point","coordinates":[1,2]}}}')
        expect(received).toEqual([['{"type":"Point","coordinates":[1,2]}']])
        expect(log.seen).toEqual([[{ type: 'Point', coordinates: [1, 2] }]])
    })

    test('a-list-in-sql-written-by-hand-is-sent-as-it-is', async () => {
        const received: unknown[][] = []
        const runner = new MariaDBQueryRunner(mariaDBConnection(received))
        await runner.executeQuery('selectManyRows', 'select * from users where id in (?)', [[1, 2, 3]], queryContextWithoutConnection())
        expect(received).toEqual([[[1, 2, 3]]])
    })

    test('a-date-a-buffer-and-a-text-are-sent-as-they-are', async () => {
        const received: unknown[][] = []
        const date = new Date(Date.UTC(2026, 0, 2))
        const buffer = Buffer.from([1, 2])
        const conn = new DBConnection(new MariaDBQueryRunner(mariaDBConnection(received)))
        await conn
            .selectFrom(tUsers)
            .where(tUsers.token.in([date, buffer, 'x']))
            .select({ id: tUsers.id })
            .executeSelectMany()
        expect(received).toEqual([[date, buffer, 'x']])
    })
})
