// The query runners over a pool prepare the query runner of a connection once, and use it again when the pool gives
// the same connection for a later query; a transaction keeps its connection until it ends, and a connection the
// runner can't keep that on (not extensible) still works and goes back to the pool. Over stand-ins of the pools of
// mysql2 and mssql, without a database. PgPoolClientReuse.test.ts does the same for pg.

import { describe, expect, test } from '../../lib/testRunner.js'
import type { Pool as MySql2Pool } from 'mysql2'
import type { ConnectionPool } from 'mssql'
import { MySql2PoolQueryRunner } from '#ts-sql-query/mysql/mysql2'
import { MssqlPoolPromiseQueryRunner } from '#ts-sql-query/sqlserver/mssql'
import type { QueryContext, TsSqlError } from '#ts-sql-query'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'
import { ofDatabase } from '../../lib/ofDatabase.js'

interface FakeState {
    /** Times the configuration was read: each query runner created over the connection or the pool reads it */
    configReads: number
    released: number
    statements: string[]
}

type Callback = (error: null, result?: unknown) => void

function fakeMySql2Pool(options: { frozen?: boolean } = {}): { pool: MySql2Pool; state: FakeState } {
    const state: FakeState = { configReads: 0, released: 0, statements: [] }
    const connection = {
        get config() {
            state.configReads++
            return {}
        },
        query(query: { sql: string }, _params: unknown[], callback: Callback) {
            state.statements.push(query.sql)
            callback(null, [{ value: 1 }])
        },
        beginTransaction(callback: Callback) {
            state.statements.push('begin')
            callback(null)
        },
        commit(callback: Callback) {
            state.statements.push('commit')
            callback(null)
        },
        rollback(callback: Callback) {
            state.statements.push('rollback')
            callback(null)
        },
        release() {
            state.released++
        },
    }
    if (options.frozen) {
        Object.freeze(connection)
    }
    const pool = {
        getConnection(callback: (error: null, connection: unknown) => void) {
            callback(null, connection)
        },
    }
    return { pool: pool as unknown as MySql2Pool, state }
}

function fakeMssqlPool(): { pool: ConnectionPool; state: FakeState } {
    const state: FakeState = { configReads: 0, released: 0, statements: [] }
    const request = (on: string) => ({
        arrayRowMode: false,
        input() {},
        query(sql: string) {
            state.statements.push(on + ': ' + sql)
            return Promise.resolve({ recordset: [{ value: 1 }], rowsAffected: [1] })
        },
    })
    const pool = {
        get config() {
            state.configReads++
            return { options: {} }
        },
        request: () => request('pool'),
        transaction() {
            return {
                begin() {
                    state.statements.push('begin')
                    return Promise.resolve()
                },
                commit() {
                    state.statements.push('commit')
                    return Promise.resolve()
                },
                rollback() {
                    state.statements.push('rollback')
                    return Promise.resolve()
                },
                on() {},
                request: () => request('transaction'),
            }
        },
    }
    return { pool: pool as unknown as ConnectionPool, state }
}

interface PendingConnection {
    readonly name: string
    released: number
    /** The callbacks of its queries and of its begin, commit and rollback that didn't answer yet, in order */
    readonly pending: Callback[]
    /** What it was asked to run: the SQL of each query, and begin, commit and rollback */
    readonly statements: string[]
}

type ErrorCallback = (error: Error | null, result?: unknown) => void

/** A pool of mysql2 that gives a new connection on each request, whose statements answer when the test says */
function fakeMySql2PoolOfPendingQueries(): { pool: MySql2Pool; connections: PendingConnection[] } {
    const connections: PendingConnection[] = []
    const pool = {
        getConnection(callback: (error: null, connection: unknown) => void) {
            const state: PendingConnection = { name: 'connection' + (connections.length + 1), released: 0, pending: [], statements: [] }
            connections.push(state)
            const pending = (statement: string, statementCallback: Callback) => {
                state.statements.push(statement)
                state.pending.push(statementCallback)
            }
            callback(null, {
                config: {},
                query(query: { sql: string }, _params: unknown[], queryCallback: Callback) {
                    pending(query.sql, queryCallback)
                },
                beginTransaction(beginCallback: Callback) {
                    pending('begin', beginCallback)
                },
                commit(commitCallback: Callback) {
                    pending('commit', commitCallback)
                },
                rollback(rollbackCallback: Callback) {
                    pending('rollback', rollbackCallback)
                },
                release() {
                    state.released++
                },
            })
        },
    }
    return { pool: pool as unknown as MySql2Pool, connections }
}

/** Lets the promises already resolved run their callbacks */
async function settle(): Promise<void> {
    for (let i = 0; i < 10; i++) {
        await Promise.resolve()
    }
}

function reasonOfTheRejection(promise: Promise<unknown>): Promise<string | undefined> {
    return promise.then(
        () => undefined,
        (error: TsSqlError) => error.errorReason.reason,
    )
}

function answerNextQuery(connection: PendingConnection | undefined): void {
    connection!.pending.shift()!(null, [{ value: connection!.name }])
}

function failNextStatement(connection: PendingConnection | undefined, error: Error): void {
    ;(connection!.pending.shift()! as ErrorCallback)(error)
}

describe('PoolQueryRunnerReuse', () => {
    test('MySql2PoolQueryRunner/a-connection-given-again-by-the-pool-is-prepared-once', async () => {
        const { pool, state } = fakeMySql2Pool()
        const runner = new MySql2PoolQueryRunner(pool)
        expect(await runner.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())).toEqual([{ value: 1 }])
        const readsOfTheFirstQuery = state.configReads
        expect(readsOfTheFirstQuery).toBeGreaterThan(0)
        expect(await runner.executeQuery('selectManyRows', 'select 2 as value', [], queryContextWithoutConnection())).toEqual([{ value: 1 }])
        expect(state.configReads).toBe(readsOfTheFirstQuery)
        expect(state.released).toBe(2)
    })

    test('MySql2PoolQueryRunner/a-transaction-keeps-its-connection-and-it-is-used-again-after-it', async () => {
        const { pool, state } = fakeMySql2Pool()
        const runner = new MySql2PoolQueryRunner(pool)
        await runner.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())
        const readsOfTheFirstQuery = state.configReads
        await runner.executeBeginTransaction([], queryContextWithoutConnection())
        await runner.executeQuery('selectManyRows', 'select 2 as value', [], queryContextWithoutConnection())
        expect(state.released).toBe(1)
        await runner.executeQuery('selectManyRows', 'select 3 as value', [], queryContextWithoutConnection())
        expect(state.released).toBe(1)
        await runner.executeCommit([], queryContextWithoutConnection())
        expect(state.released).toBe(2)
        expect(runner.isTransactionActive()).toBe(false)
        await runner.executeQuery('selectManyRows', 'select 4 as value', [], queryContextWithoutConnection())
        expect(state.statements).toEqual(['select 1 as value', 'begin', 'select 2 as value', 'select 3 as value', 'commit', 'select 4 as value'])
        expect(state.configReads).toBe(readsOfTheFirstQuery)
        expect(state.released).toBe(3)
    })

    test('MySql2PoolQueryRunner/a-transaction-begun-without-a-context-rejects-its-query-instead-of-running-it-outside', async () => {
        const { pool, state } = fakeMySql2Pool()
        const runner = new MySql2PoolQueryRunner(pool)
        // Only from JavaScript: the types ask for the context
        await runner.executeBeginTransaction([], undefined as unknown as QueryContext)
        const error = await runner.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection()).then(
            () => undefined,
            (e: TsSqlError) => e,
        )
        expect(error?.errorReason).toEqual({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: undefined, typeName: 'queryContext' })
        expect(state.statements).toEqual([])
        expect(state.released).toBe(1)
    })

    test('MySql2PoolQueryRunner/runners-of-other-databases-over-the-same-pool-get-a-query-runner-of-their-database', async () => {
        const { pool, state } = fakeMySql2Pool()
        const mySql = new MySql2PoolQueryRunner(pool)
        const mariaDB = ofDatabase(new MySql2PoolQueryRunner(pool), 'mariaDB')
        await mySql.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())
        const readsOfOneQueryRunner = state.configReads
        await mariaDB.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())
        expect(state.configReads).toBe(2 * readsOfOneQueryRunner)
        await mariaDB.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())
        expect(state.configReads).toBe(2 * readsOfOneQueryRunner)
    })

    test('MySql2PoolQueryRunner/a-connection-that-is-not-extensible-still-works-and-goes-back-to-the-pool', async () => {
        const { pool, state } = fakeMySql2Pool({ frozen: true })
        const runner = new MySql2PoolQueryRunner(pool)
        expect(await runner.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())).toEqual([{ value: 1 }])
        expect(await runner.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())).toEqual([{ value: 1 }])
        expect(state.released).toBe(2)
    })

    test('MySql2PoolQueryRunner/a-query-rejected-for-a-concurrent-use-does-not-give-back-the-connection-of-the-other-query', async () => {
        const { pool, connections } = fakeMySql2PoolOfPendingQueries()
        const runner = new MySql2PoolQueryRunner(pool)
        const first = runner.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())
        const second = runner.executeQuery('selectManyRows', 'select 2 as value', [], queryContextWithoutConnection())
        expect(await reasonOfTheRejection(second)).toBe('FORBIDDEN_CONCURRENT_USAGE')
        expect(connections.map((connection) => connection.released)).toEqual([0, 1])
        answerNextQuery(connections[0])
        expect(await first).toEqual([{ value: 'connection1' }])
        expect(connections.map((connection) => connection.released)).toEqual([1, 1])
    })

    test('MySql2PoolQueryRunner/two-queries-on-the-same-connection-give-it-back-when-the-last-one-ends', async () => {
        const { pool, connections } = fakeMySql2PoolOfPendingQueries()
        const runner = new MySql2PoolQueryRunner(pool)
        const first = runner.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())
        await Promise.resolve()
        await Promise.resolve()
        expect(connections[0]!.pending.length).toBe(1)
        const second = runner.executeQuery('selectManyRows', 'select 2 as value', [], queryContextWithoutConnection())
        expect(connections.length).toBe(1)
        expect(connections[0]!.pending.length).toBe(2)
        // The first query answers last: the connection goes back to the pool only then
        connections[0]!.pending.pop()!(null, [{ value: 'second' }])
        expect(await second).toEqual([{ value: 'second' }])
        expect(connections[0]!.released).toBe(0)
        answerNextQuery(connections[0])
        expect(await first).toEqual([{ value: 'connection1' }])
        expect(connections[0]!.released).toBe(1)
    })

    test('MySql2PoolQueryRunner/a-function-run-on-the-connection-rejected-for-a-concurrent-use-does-not-give-back-the-connection-of-the-other-query', async () => {
        const { pool, connections } = fakeMySql2PoolOfPendingQueries()
        const runner = new MySql2PoolQueryRunner(pool)
        const first = runner.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())
        const second = runner.execute(() => Promise.resolve('done'))
        expect(await reasonOfTheRejection(second)).toBe('FORBIDDEN_CONCURRENT_USAGE')
        expect(connections.map((connection) => connection.released)).toEqual([0, 1])
        answerNextQuery(connections[0])
        expect(await first).toEqual([{ value: 'connection1' }])
        expect(connections.map((connection) => connection.released)).toEqual([1, 1])
    })

    test('MySql2PoolQueryRunner/a-transaction-begun-while-a-query-still-runs-on-the-connection-of-the-last-one-begins-on-a-connection-of-its-own', async () => {
        const { pool, connections } = fakeMySql2PoolOfPendingQueries()
        const runner = new MySql2PoolQueryRunner(pool)
        await runner.executeBeginTransaction([], queryContextWithoutConnection())
        const first = runner.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())
        await settle()
        answerNextQuery(connections[0])
        await settle()
        answerNextQuery(connections[0])
        expect(await first).toEqual([{ value: 'connection1' }])
        const commit = runner.executeCommit([], queryContextWithoutConnection())
        // A query that escaped the transaction, sent while its commit runs
        const escaped = runner.executeQuery('selectManyRows', 'select 2 as value', [], queryContextWithoutConnection())
        await settle()
        answerNextQuery(connections[0])
        await commit
        expect(connections[0]!.released).toBe(0)
        await runner.executeBeginTransaction([], queryContextWithoutConnection())
        const inTheSecond = runner.executeQuery('selectManyRows', 'select 3 as value', [], queryContextWithoutConnection())
        await settle()
        expect(connections.length).toBe(2)
        expect(connections[1]!.statements).toEqual(['begin'])
        answerNextQuery(connections[1])
        await settle()
        expect(connections[1]!.statements).toEqual(['begin', 'select 3 as value'])
        answerNextQuery(connections[1])
        expect(await inTheSecond).toEqual([{ value: 'connection2' }])
        expect(connections[0]!.statements).toEqual(['begin', 'select 1 as value', 'commit', 'select 2 as value'])
        answerNextQuery(connections[0])
        expect(await escaped).toEqual([{ value: 'connection1' }])
        expect(connections[0]!.released).toBe(1)
        const commitOfTheSecond = runner.executeCommit([], queryContextWithoutConnection())
        await settle()
        answerNextQuery(connections[1])
        await commitOfTheSecond
        expect(connections.map((connection) => connection.released)).toEqual([1, 1])
    })

    test('MySql2PoolQueryRunner/a-begin-that-fails-gives-back-the-connection-when-the-query-already-on-it-ends', async () => {
        const { pool, connections } = fakeMySql2PoolOfPendingQueries()
        const runner = new MySql2PoolQueryRunner(pool)
        await runner.executeBeginTransaction([], queryContextWithoutConnection())
        const first = runner.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())
        await settle()
        expect(connections[0]!.statements).toEqual(['begin'])
        const second = runner.executeQuery('selectManyRows', 'select 2 as value', [], queryContextWithoutConnection())
        await settle()
        expect(connections[0]!.statements).toEqual(['begin', 'select 2 as value'])
        failNextStatement(connections[0], new Error('begin failed'))
        expect(
            await first.then(
                () => 'resolved',
                (error: Error) => error.message,
            ),
        ).toContain('begin failed')
        expect(connections[0]!.released).toBe(0)
        answerNextQuery(connections[0])
        expect(await second).toEqual([{ value: 'connection1' }])
        expect(connections[0]!.released).toBe(1)
        await runner.executeRollback([], queryContextWithoutConnection())
        expect(connections.length).toBe(1)
        expect(connections[0]!.released).toBe(1)
    })

    test('MssqlPoolPromiseQueryRunner/the-pool-is-prepared-once', async () => {
        const { pool, state } = fakeMssqlPool()
        const runner = new MssqlPoolPromiseQueryRunner(Promise.resolve(pool))
        expect(await runner.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())).toEqual([{ value: 1 }])
        const readsOfTheFirstQuery = state.configReads
        expect(readsOfTheFirstQuery).toBeGreaterThan(0)
        expect(await runner.executeQuery('selectManyRows', 'select 2 as value', [], queryContextWithoutConnection())).toEqual([{ value: 1 }])
        expect(state.configReads).toBe(readsOfTheFirstQuery)
    })

    test('MssqlPoolPromiseQueryRunner/a-transaction-runs-its-statements-in-it-and-the-query-runner-is-used-again-after-it', async () => {
        const { pool, state } = fakeMssqlPool()
        const runner = new MssqlPoolPromiseQueryRunner(Promise.resolve(pool))
        await runner.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())
        const readsOfTheFirstQuery = state.configReads
        await runner.executeBeginTransaction([], queryContextWithoutConnection())
        await runner.executeQuery('selectManyRows', 'select 2 as value', [], queryContextWithoutConnection())
        await runner.executeQuery('selectManyRows', 'select 3 as value', [], queryContextWithoutConnection())
        await runner.executeRollback([], queryContextWithoutConnection())
        expect(runner.isTransactionActive()).toBe(false)
        await runner.executeQuery('selectManyRows', 'select 4 as value', [], queryContextWithoutConnection())
        expect(state.statements).toEqual([
            'pool: select 1 as value',
            'begin',
            'transaction: select 2 as value',
            'transaction: select 3 as value',
            'rollback',
            'pool: select 4 as value',
        ])
        expect(state.configReads).toBe(readsOfTheFirstQuery)
    })

    test('MssqlPoolPromiseQueryRunner/a-query-of-another-runner-over-the-same-pool-is-not-run-in-the-transaction-of-one', async () => {
        const { pool, state } = fakeMssqlPool()
        const promisePool = Promise.resolve(pool)
        const inTransaction = new MssqlPoolPromiseQueryRunner(promisePool)
        const outside = new MssqlPoolPromiseQueryRunner(promisePool)
        await outside.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())
        await inTransaction.executeBeginTransaction([], queryContextWithoutConnection())
        await inTransaction.executeQuery('selectManyRows', 'select 2 as value', [], queryContextWithoutConnection())
        await outside.executeQuery('selectManyRows', 'select 3 as value', [], queryContextWithoutConnection())
        await inTransaction.executeCommit([], queryContextWithoutConnection())
        expect(state.statements).toEqual(['pool: select 1 as value', 'begin', 'transaction: select 2 as value', 'pool: select 3 as value', 'commit'])
    })
})
