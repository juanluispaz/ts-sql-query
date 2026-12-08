// What fails at once, without a promise, inside a query runner of the library rejects the promise of the call: a driver
// that throws when the pool gives a connection or when the commit or the rollback is sent, the query runner of a
// connection of a pool that throws from its begin, commit or rollback or can't be created, and a driver whose begin of
// a transaction throws. The transaction ends as when the same failure comes as a rejection: a failed commit keeps it
// open for the rollback, a failed rollback ends it, and the connection goes back to the pool. Over stand-ins of the
// drivers, without a database.

import type { Pool, PoolClient } from 'pg'
import type { Pool as MySql2Pool, PoolConnection as MySql2PoolConnection } from 'mysql2'
import postgres from 'postgres'
import { describe, expect, test } from '../../lib/testRunner.js'
import type { BeginTransactionOpts, QueryContext } from '#ts-sql-query'
import { PgPoolQueryRunner, PgQueryRunner } from '#ts-sql-query/postgresql/pg'
import { PostgresQueryRunner } from '#ts-sql-query/postgresql/postgres'
import { MySql2PoolQueryRunner, type MySql2QueryRunner } from '#ts-sql-query/mysql/mysql2'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'

const failure = new Error('failed at once')

/** A client of pg that answers every query with no rows, but throws at once for the statements given */
function pgClient(throwingFor: readonly string[] = []): { client: PoolClient; state: { queries: string[]; released: number } } {
    const state = { queries: [] as string[], released: 0 }
    const client = {
        connectionParameters: {},
        binary: false,
        query(config: { text: string } | string) {
            const text = typeof config === 'string' ? config : config.text
            if (throwingFor.includes(text)) {
                throw failure
            }
            state.queries.push(text)
            return Promise.resolve({ rows: [], rowCount: 0, command: text.split(' ')[0]!.toUpperCase() })
        },
        release() {
            state.released++
        },
        getTypeParser() {
            return (value: unknown) => value
        },
    }
    return { client: client as unknown as PoolClient, state }
}

/** A pool of pg that gives the client, or throws at once when it is asked for one */
function pgPool(client: PoolClient | undefined): Pool {
    const connect = () => {
        if (!client) {
            throw failure
        }
        return Promise.resolve(client)
    }
    return { options: {}, connect } as unknown as Pool
}

/** A query runner of pg whose commit and rollback throw at once, and its begin too when it is asked */
class ThrowingPgQueryRunner extends PgQueryRunner {
    beginThrows = true
    override executeBeginTransaction(opts: BeginTransactionOpts, context: QueryContext): Promise<void> {
        if (this.beginThrows) {
            throw failure
        }
        return super.executeBeginTransaction(opts, context)
    }
    override executeCommit(): Promise<void> {
        throw failure
    }
    override executeRollback(): Promise<void> {
        throw failure
    }
}

/** A pool of pg whose query runner of each connection throws at once from its commit and rollback, and its begin */
class PoolOfThrowingRunners extends PgPoolQueryRunner {
    beginThrows = true
    protected override queryRunnerOf(connection: PoolClient): PgQueryRunner {
        const runner = new ThrowingPgQueryRunner(connection)
        runner.beginThrows = this.beginThrows
        return runner
    }
}

async function outcomeOf(call: () => Promise<unknown>): Promise<unknown> {
    try {
        return { resolved: await call() }
    } catch (error) {
        return error
    }
}

describe('ThrowsBecomeRejections', () => {
    test('a-pool-that-throws-when-it-is-asked-for-a-connection-rejects-the-query', async () => {
        const runner = new PgPoolQueryRunner(pgPool(undefined))
        let execution: Promise<unknown> | undefined
        expect(() => {
            execution = runner.executeQuery('selectManyRows', 'select 1', [], queryContextWithoutConnection())
        }).not.toThrow()
        expect(await outcomeOf(() => execution!)).toBe(failure)
    })

    test('a-commit-that-throws-at-once-rejects-and-keeps-the-transaction-for-the-rollback', async () => {
        const { client, state } = pgClient(['commit'])
        const runner = new PgQueryRunner(client)
        await runner.executeBeginTransaction([], queryContextWithoutConnection())
        expect(await outcomeOf(() => runner.executeCommit([], queryContextWithoutConnection()))).toBe(failure)
        expect(runner.isTransactionActive()).toBe(true)
        await runner.executeRollback([], queryContextWithoutConnection())
        expect(runner.isTransactionActive()).toBe(false)
        expect(state.queries).toEqual(['begin transaction', 'rollback'])
    })

    test('a-rollback-that-throws-at-once-rejects-and-ends-the-transaction', async () => {
        const { client } = pgClient(['rollback'])
        const runner = new PgQueryRunner(client)
        await runner.executeBeginTransaction([], queryContextWithoutConnection())
        expect(await outcomeOf(() => runner.executeRollback([], queryContextWithoutConnection()))).toBe(failure)
        expect(runner.isTransactionActive()).toBe(false)
    })

    test('a-pool-rejects-and-gives-the-connection-back-when-the-begin-on-it-throws', async () => {
        const { client, state } = pgClient()
        const runner = new PoolOfThrowingRunners(pgPool(client))
        await runner.executeBeginTransaction([], queryContextWithoutConnection())
        // The begin of the transaction runs with its first statement, on the connection it takes
        expect(await outcomeOf(() => runner.executeQuery('selectManyRows', 'select 1', [], queryContextWithoutConnection()))).toBe(failure)
        expect(state.released).toBe(1)
        await runner.executeRollback([], queryContextWithoutConnection())
        expect(runner.isTransactionActive()).toBe(false)
    })

    test('a-pool-keeps-the-transaction-when-its-commit-throws-and-ends-it-when-its-rollback-throws', async () => {
        const { client, state } = pgClient()
        const runner = new PoolOfThrowingRunners(pgPool(client))
        runner.beginThrows = false
        await runner.executeBeginTransaction([], queryContextWithoutConnection())
        await runner.executeQuery('selectManyRows', 'select 1', [], queryContextWithoutConnection())
        expect(await outcomeOf(() => runner.executeCommit([], queryContextWithoutConnection()))).toBe(failure)
        expect(runner.isTransactionActive()).toBe(true)
        expect(state.released).toBe(0)
        expect(await outcomeOf(() => runner.executeRollback([], queryContextWithoutConnection()))).toBe(failure)
        expect(runner.isTransactionActive()).toBe(false)
        expect(state.released).toBe(1)
    })

    test('a-pool-that-is-not-of-pg-gives-the-connection-back-when-the-query-runner-of-it-throws-when-created', async () => {
        let released = 0
        const connection = { release: () => released++ } as unknown as MySql2PoolConnection
        const pool = { getConnection: (callback: (error: null, connection: MySql2PoolConnection) => void) => callback(null, connection) }
        class Unbuildable extends MySql2PoolQueryRunner {
            protected override queryRunnerOf(_connection: MySql2PoolConnection): MySql2QueryRunner {
                throw failure
            }
        }
        const runner = new Unbuildable(pool as unknown as MySql2Pool)
        expect(await outcomeOf(() => runner.executeQuery('selectManyRows', 'select 1', [], queryContextWithoutConnection()))).toBe(failure)
        expect(released).toBe(1)
    })

    test('a-driver-whose-begin-of-a-transaction-throws-at-once-rejects-the-transaction', async () => {
        // postgres.js connects at the first query: none is sent
        const sql = postgres('postgres://user@127.0.0.1:1/none', { max: 1 })
        class ThrowingBegin extends PostgresQueryRunner {
            protected override beginNativeTransaction<T>(): Promise<T> {
                throw failure
            }
        }
        try {
            const runner = new ThrowingBegin(sql)
            let execution: Promise<unknown> | undefined
            expect(() => {
                execution = runner.executeInTransaction(() => Promise.resolve(1), runner, [], queryContextWithoutConnection())
            }).not.toThrow()
            expect(await outcomeOf(() => execution!)).toBe(failure)
            expect(runner.isTransactionActive()).toBe(false)
        } finally {
            await sql.end()
        }
    })
})
