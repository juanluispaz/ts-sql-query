// A query runner over a pool that reserves a connection (postgres.js, Bun SQL) gives it back to the pool when what ran on
// it ends: with a pool of one connection, the next query runs. A connection that isn't given back leaves the next query
// waiting for it. Bun SQL gives back a reserved connection the garbage collector frees: each test holds the connection
// it reserved until the next query ran, so that only release() can give it back.

import { afterAll, beforeAll, describe, expect, test } from '../../lib/testRunner.js'
import type { QueryRunner } from '#ts-sql-query'
import { rejectionOf } from './runnerContract.js'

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
 * How long the next query waits for the connection before the test says it didn't go back: a release gives it back at
 * once, and the collector of Bun gives back one nobody released in about a second, so a longer wait would let a test
 * pass for that reason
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
                    await under.runner.executeRollback().catch(() => undefined)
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
                const value = await Promise.race([u().runner.executeQuery('selectOneColumnOneRow', 'select 7', []), waited])
                expect(Number(value)).toBe(7)
            } finally {
                clearTimeout(timer)
            }
            // Reachable until here
            expect(held).toBeDefined()
        }

        test('after-execute', async () => {
            let held: unknown
            const rows = await u().runner.execute(connection => {
                held = connection
                return (connection as { unsafe(sql: string): Promise<unknown> }).unsafe('select 1 as value')
            })
            expect(rows).toEqual([{ value: 1 }])
            await nextQueryRuns(held)
        })

        test('after-a-commit', async () => {
            await u().runner.executeBeginTransaction()
            await u().runner.executeQuery('selectOneColumnOneRow', 'select 1', [])
            const held = u().runner.getCurrentNativeConnection()
            await u().runner.executeCommit()
            expect(u().runner.isTransactionActive()).toBe(false)
            await nextQueryRuns(held)
        })

        test('after-a-rollback', async () => {
            await u().runner.executeBeginTransaction()
            await u().runner.executeQuery('selectOneColumnOneRow', 'select 1', [])
            const held = u().runner.getCurrentNativeConnection()
            await u().runner.executeRollback()
            expect(u().runner.isTransactionActive()).toBe(false)
            await nextQueryRuns(held)
        })

        test('after-the-rollback-the-database-already-did', async () => {
            await u().runner.executeBeginTransaction()
            const held = u().runner.getCurrentNativeConnection()
            await u().rollBackInTheDatabase()
            await u().runner.executeRollback()
            expect(u().runner.isTransactionActive()).toBe(false)
            await nextQueryRuns(held)
        })

        test.skipIf(!config.isolationLevelReserves)('after-a-transaction-with-an-isolation-level', async () => {
            let held: unknown
            const value = await u().runner.executeInTransaction(() => {
                held = u().runner.getCurrentNativeConnection()
                return u().runner.executeQuery('selectOneColumnOneRow', 'select 1', [])
            }, u().runner, ['serializable'])
            expect(Number(value)).toBe(1)
            await nextQueryRuns(held)
        })

        test.skipIf(!config.isolationLevelReserves)('after-a-transaction-with-an-isolation-level-that-failed', async () => {
            const failure = new Error('the transaction failed')
            let held: unknown
            const error = await rejectionOf(u().runner.executeInTransaction(() => {
                held = u().runner.getCurrentNativeConnection()
                return Promise.reject(failure)
            }, u().runner, ['serializable']))
            expect(error).toBe(failure)
            await nextQueryRuns(held)
        })
    })
}
