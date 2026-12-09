// A query runner over a pool that reserves a connection (postgres.js, Bun SQL) gives it back to the pool when what ran on
// it ends: with a pool of one connection, the next query runs. A connection that isn't given back leaves the next query
// waiting for it. Bun SQL gives back a reserved connection the garbage collector frees: each test holds the connection
// it reserved until the next query ran, so that only release() can give it back.

import { afterAll, beforeAll, describe, expect, test } from '../../lib/testRunner.js'
import type { QueryRunner } from '#ts-sql-query'
import { rejectionOf } from './runnerContract.js'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'

export interface ReservedConnectionBackRunner {
    /** A query runner over a pool of one connection */
    readonly runner: QueryRunner
    /**
     * Leaves the transaction of the runner, begun with executeBeginTransaction, rolled back by the database, and the
     * runner knowing it
     */
    rollBackInTheDatabase(): Promise<void>
    close(): Promise<void>
}

export interface ReservedConnectionBackConfig {
    label: string
    realEnabled: boolean
    create(): Promise<ReservedConnectionBackRunner>
    /** Whether a transaction with an isolation level reserves a connection of its own (Bun SQL on MySQL) */
    isolationLevelReserves?: boolean | undefined
}

/**
 * How long the next query (`select 7`, the whole query) may take before the test says the connection didn't go back.
 * Measured on PostgreSQL 18 and MySQL 26.10, 20 times each case with the 12 cores busy: at most 20 ms (under 1 ms
 * without load), so 400 ms leaves a margin of 20 times. The collector of Bun gives back a reserved connection nobody
 * holds in about a second, but sometimes much sooner (87 ms measured): no wait tells the two apart, which is why each
 * test holds the connection it reserved (held, it is never given back without release(): 4 s measured)
 */
const WAIT_MS = 400

export function describeReservedConnectionBack(config: ReservedConnectionBackConfig): void {
    describe.skipIf(!config.realEnabled)(config.label + ': the reserved connection goes back to the pool', () => {
        let under: ReservedConnectionBackRunner | undefined
        const u = () => under!
        beforeAll(async () => {
            under = await config.create()
        }, 180_000)
        afterAll(async () => {
            if (under) {
                // A test that failed inside a transaction leaves it holding the only connection
                while (under.runner.isTransactionActive()) {
                    await under.runner.executeRollback([], queryContextWithoutConnection()).catch(() => undefined)
                }
                await under.close()
            }
        }, 180_000)

        /** The next query, on the only connection of the pool, while held keeps the connection reserved before */
        async function nextQueryRuns(held: unknown): Promise<void> {
            expect(held).toBeDefined()
            let timer: ReturnType<typeof setTimeout> | undefined
            const waited = new Promise<never>((_resolve, reject) => {
                timer = setTimeout(() => reject(new Error('The connection did not go back to the pool within ' + WAIT_MS + ' ms')), WAIT_MS)
            })
            try {
                const value = await Promise.race([u().runner.executeQuery('selectOneColumnOneRow', 'select 7', [], queryContextWithoutConnection()), waited])
                expect(Number(value)).toBe(7)
            } finally {
                clearTimeout(timer)
            }
            // Reachable until here
            expect(held).toBeDefined()
        }

        test('after-execute', async () => {
            let held: unknown
            const rows = await u().runner.execute((connection) => {
                held = connection
                return (connection as { unsafe(sql: string): Promise<unknown[]> }).unsafe('select 1 as value')
            })
            // The rows only: the array of Bun SQL carries properties of its own (count, command…) that the toEqual
            // of vitest compares
            expect([...rows]).toEqual([{ value: 1 }])
            await nextQueryRuns(held)
        })

        test('after-a-commit', async () => {
            await u().runner.executeBeginTransaction([], queryContextWithoutConnection())
            await u().runner.executeQuery('selectOneColumnOneRow', 'select 1', [], queryContextWithoutConnection())
            const held = u().runner.getCurrentNativeConnection()
            await u().runner.executeCommit([], queryContextWithoutConnection())
            expect(u().runner.isTransactionActive()).toBe(false)
            await nextQueryRuns(held)
        })

        test('after-a-rollback', async () => {
            await u().runner.executeBeginTransaction([], queryContextWithoutConnection())
            await u().runner.executeQuery('selectOneColumnOneRow', 'select 1', [], queryContextWithoutConnection())
            const held = u().runner.getCurrentNativeConnection()
            await u().runner.executeRollback([], queryContextWithoutConnection())
            expect(u().runner.isTransactionActive()).toBe(false)
            await nextQueryRuns(held)
        })

        test('after-the-rollback-the-database-already-did', async () => {
            await u().runner.executeBeginTransaction([], queryContextWithoutConnection())
            const held = u().runner.getCurrentNativeConnection()
            await u().rollBackInTheDatabase()
            await u().runner.executeRollback([], queryContextWithoutConnection())
            expect(u().runner.isTransactionActive()).toBe(false)
            await nextQueryRuns(held)
        })

        test.skipIf(!config.isolationLevelReserves)('after-a-transaction-with-an-isolation-level', async () => {
            let held: unknown
            const value = await u().runner.executeInTransaction(
                () => {
                    held = u().runner.getCurrentNativeConnection()
                    return u().runner.executeQuery('selectOneColumnOneRow', 'select 1', [], queryContextWithoutConnection())
                },
                u().runner,
                ['serializable'],
                queryContextWithoutConnection(),
            )
            expect(Number(value)).toBe(1)
            await nextQueryRuns(held)
        })

        test.skipIf(!config.isolationLevelReserves)('after-a-transaction-with-an-isolation-level-that-failed', async () => {
            const failure = new Error('the transaction failed')
            let held: unknown
            const error = await rejectionOf(
                u().runner.executeInTransaction(
                    () => {
                        held = u().runner.getCurrentNativeConnection()
                        return Promise.reject(failure)
                    },
                    u().runner,
                    ['serializable'],
                    queryContextWithoutConnection(),
                ),
            )
            expect(error).toBe(failure)
            await nextQueryRuns(held)
        })
    })
}
