// PgPoolQueryRunner prepares what it needs over a client of the pool once, and uses it again when the pool gives the
// same client for a later query; a client it can't keep that on (not extensible) still works and goes back to the pool.
// Over a stand-in of pg's Pool that gives the same client every time, without a database.

import { describe, expect, test } from '../../lib/testRunner.js'
import type { Pool } from 'pg'
import { PgPoolQueryRunner } from '#ts-sql-query/postgresql/pg'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'

interface FakeClient {
    timesPrepared: number
    released: number
    queries: string[]
}

function fakePool(options: { frozen?: boolean } = {}): { pool: Pool; client: FakeClient } {
    const state: FakeClient = { timesPrepared: 0, released: 0, queries: [] }
    const client = {
        connectionParameters: {},
        query(config: { text: string } | string) {
            state.queries.push(typeof config === 'string' ? config : config.text)
            return Promise.resolve({ rows: [{ value: 1 }], rowCount: 1, command: 'SELECT' })
        },
        release() {
            state.released++
        },
        // Read once each time the query runner prepares itself over the client (pg's binary mode is refused)
        get binary() {
            state.timesPrepared++
            return false
        },
        getTypeParser() {
            return (value: unknown) => value
        },
    }
    if (options.frozen) {
        Object.freeze(client)
    }
    const pool = { options: {}, connect: () => Promise.resolve(client) }
    return { pool: pool as unknown as Pool, client: state }
}

describe('PgPoolClientReuse', () => {
    test('a-client-given-again-by-the-pool-is-prepared-once', async () => {
        const { pool, client } = fakePool()
        const runner = new PgPoolQueryRunner(pool)
        expect(await runner.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())).toEqual([{ value: 1 }])
        expect(client.timesPrepared).toBe(1)
        expect(await runner.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())).toEqual([{ value: 1 }])
        expect(client.timesPrepared).toBe(1)
        expect(client.released).toBe(2)
    })

    test('a-client-used-in-a-transaction-is-used-again-after-it', async () => {
        const { pool, client } = fakePool()
        const runner = new PgPoolQueryRunner(pool)
        await runner.executeBeginTransaction([], queryContextWithoutConnection())
        await runner.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())
        await runner.executeRollback([], queryContextWithoutConnection())
        expect(runner.isTransactionActive()).toBe(false)
        expect(await runner.executeQuery('selectManyRows', 'select 2 as value', [], queryContextWithoutConnection())).toEqual([{ value: 1 }])
        expect(client.queries).toEqual(['begin transaction', 'select 1 as value', 'rollback', 'select 2 as value'])
    })

    test('two-runners-over-the-same-pool-keep-their-own-nesting-of-transactions', async () => {
        const { pool } = fakePool()
        const nesting = new PgPoolQueryRunner(pool, { allowNestedTransactions: true })
        const plain = new PgPoolQueryRunner(pool)
        await nesting.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())
        await plain.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())
        expect(nesting.nestedTransactionsSupported).toBe(true)
        expect(plain.nestedTransactionsSupported).toBe(false)
    })

    test('a-client-that-is-not-extensible-still-works-and-goes-back-to-the-pool', async () => {
        const { pool, client } = fakePool({ frozen: true })
        const runner = new PgPoolQueryRunner(pool)
        expect(await runner.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())).toEqual([{ value: 1 }])
        expect(await runner.executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())).toEqual([{ value: 1 }])
        expect(client.released).toBe(2)
    })
})
