// A value of a data type of the user without a conversion that is an array or a plain object, like one taken from the
// JSON of a request, reaches the drivers of MySQL as its JSON text: mysql2 writes the values in the text of the query,
// and would write an array as a list of values (`token = 'a', 'b'`, which changes the shape of the SQL) and an object as
// `'[object Object]'`. The params that logs and interceptors see keep the value the connection handed. A parameter of
// SQL written by hand goes as it is: there a list is how mysql2 writes the values of an `in (?)`. Nothing connects: the
// connection of the driver is a fake that keeps what it receives.

import mysql2, { type Connection, type SqlValue } from 'mysql2'
import type { SQL } from 'bun'
import { describe, expect, test } from '../../lib/testRunner.js'
import { MySqlConnection } from '#ts-sql-query/mysql'
import { MySql2QueryRunner } from '#ts-sql-query/mysql/mysql2'
import { EqualableType, InterceptorQueryRunner, Table, type QueryRunner, type QueryType } from '#ts-sql-query'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'

const isBun = typeof globalThis.Bun !== 'undefined'

const Token = EqualableType.of<unknown, 'Token'>('Token')

class DBConnection extends MySqlConnection<'DBConnection'> {}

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

/** What the driver receives for each query */
interface Received {
    sql: string
    values: SqlValue[]
}

/** A connection of mysql2 that keeps what it receives and answers with no rows */
function mySql2Connection(received: Received[]): Connection {
    return {
        config: {},
        query(options: { sql: string }, values: SqlValue[], callback: (error: null, results: unknown[]) => void) {
            received.push({ sql: options.sql, values })
            callback(null, [])
        },
    } as unknown as Connection
}

/** A Bun.SQL of MySQL that keeps what it receives and answers with no rows */
function bunSqlMySql(received: Received[]): SQL {
    return {
        options: { adapter: 'mysql', foundRows: true },
        unsafe(sql: string, values: SqlValue[]) {
            received.push({ sql, values })
            return Promise.resolve([])
        },
    } as unknown as SQL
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

describe('MySql2QueryRunner: an array or an object of a type of the user', () => {
    test('an-array-is-sent-as-its-json-not-as-a-list', async () => {
        const received: Received[] = []
        const log = new ParamsOfTheLog(new MySql2QueryRunner(mySql2Connection(received)))
        await selectWithTokens(log, '{"token":{"equals":["a","b"]}}')
        expect(received[0]!.values).toEqual(['["a","b"]'])
        expect(mysql2.format(received[0]!.sql, received[0]!.values)).toBe(`select id as id from users where token = '[\\"a\\",\\"b\\"]'`)
        expect(log.seen).toEqual([[['a', 'b']]])
    })

    test('an-object-is-sent-as-its-json-not-as-object-object', async () => {
        const received: Received[] = []
        const log = new ParamsOfTheLog(new MySql2QueryRunner(mySql2Connection(received)))
        await selectWithTokens(log, '{"token":{"equals":{"email":1}}}')
        expect(received[0]!.values).toEqual(['{"email":1}'])
        expect(mysql2.format(received[0]!.sql, received[0]!.values)).toBe(`select id as id from users where token = '{\\"email\\":1}'`)
        expect(log.seen).toEqual([[{ email: 1 }]])
    })

    test('an-array-in-a-list-of-values-is-one-value', async () => {
        const received: Received[] = []
        await selectWithTokens(new MySql2QueryRunner(mySql2Connection(received)), '{"token":{"in":[["a","b"],"c"]}}')
        expect(received[0]!.values).toEqual(['["a","b"]', 'c'])
        expect(mysql2.format(received[0]!.sql, received[0]!.values)).toBe(`select id as id from users where token in ('[\\"a\\",\\"b\\"]', 'c')`)
    })

    test('a-list-in-sql-written-by-hand-is-written-as-a-list', async () => {
        const received: Received[] = []
        const runner = new MySql2QueryRunner(mySql2Connection(received))
        await runner.executeQuery('selectManyRows', 'select * from users where id in (?)', [[1, 2, 3]], queryContextWithoutConnection())
        expect(received[0]!.values).toEqual([[1, 2, 3]])
        expect(mysql2.format(received[0]!.sql, received[0]!.values)).toBe('select * from users where id in (1, 2, 3)')
    })

    test('a-date-a-buffer-and-a-text-are-sent-as-they-are', async () => {
        const received: Received[] = []
        const date = new Date(Date.UTC(2026, 0, 2))
        const buffer = Buffer.from([1, 2])
        const runner = new MySql2QueryRunner(mySql2Connection(received))
        const conn = new DBConnection(runner)
        await conn
            .selectFrom(tUsers)
            .where(tUsers.token.in([date, buffer, 'x']))
            .select({ id: tUsers.id })
            .executeSelectMany()
        expect(received[0]!.values).toEqual([date, buffer, 'x'])
    })
})

describe.skipIf(!isBun)('BunSqlMySqlQueryRunner: an array or an object of a type of the user', () => {
    test('an-array-and-an-object-are-sent-as-their-json', async () => {
        const { BunSqlMySqlQueryRunner } = await import('#ts-sql-query/mysql/bun-sql')
        const received: Received[] = []
        const runner = new BunSqlMySqlQueryRunner(bunSqlMySql(received))
        await selectWithTokens(runner, '{"token":{"equals":["a","b"]}}')
        await selectWithTokens(runner, '{"token":{"equals":{"email":1}}}')
        expect(received.map((it) => it.values)).toEqual([['["a","b"]'], ['{"email":1}']])
    })
})
