// LoggingQueryRunner and ConsoleLogQueryRunner over a query runner built with
// SynchronousPromise (better-sqlite3 in memory): the result, the error and the
// end of a transaction are delivered before the call returns, as the runner
// underneath delivers them, and each query is logged.

import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'
import { SynchronousPromise } from 'synchronous-promise'
import { afterEach, beforeEach, describe, expect, test } from '../../lib/testRunner.js'
import { BetterSqlite3QueryRunner } from '#ts-sql-query/sqlite/better-sqlite3'
import { LoggingQueryRunner, type QueryRunner } from '#ts-sql-query'
import { isRealDbEnabled } from '../../lib/backends.js'
import { resultOfOwnProcess } from '../../lib/ownProcess.js'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'

type Settled = { done: false } | { done: true; value?: unknown; error?: unknown }

// What the promise gave when the call returned, without waiting
function settledNow(promise: Promise<unknown>): Settled {
    let settled: Settled = { done: false }
    promise.then(
        (value) => {
            settled = { done: true, value }
        },
        (error: unknown) => {
            settled = { done: true, error }
        },
    )
    return settled
}

// The queries logged during the test by the logger of LoggingQueryRunner
let loggedQueries: string[] = []

const wrappers: readonly { label: string; readonly wrap: (runner: QueryRunner) => QueryRunner }[] = [
    {
        label: 'LoggingQueryRunner',
        wrap: (runner) =>
            new LoggingQueryRunner(
                {
                    onQuery: (_type, query) => {
                        loggedQueries.push(query)
                    },
                },
                runner,
            ),
    },
]

// ConsoleLogQueryRunner writes with console.log, replaced in a process of its own to read the queries it writes, never
// in the process of the tests (ownProcess/consoleLogOverASynchronousRunner.ts)
const consoleLogScript = fileURLToPath(new URL('./ownProcess/consoleLogOverASynchronousRunner.ts', import.meta.url))
let consoleLogResult: Record<string, unknown> | undefined
const consoleLogCase = (name: string): unknown => (consoleLogResult ??= resultOfOwnProcess<Record<string, unknown>>(consoleLogScript))[name]

describe.skipIf(!isRealDbEnabled('sqlite', 'native', 'newest', 'better-sqlite3-sync'))('A logging query runner over a synchronous one', () => {
    let db: Database.Database
    beforeEach(() => {
        db = new Database(':memory:')
        db.exec('create table rt_log (id integer primary key, name text not null)')
        loggedQueries = []
    })
    afterEach(() => {
        db.close()
    })

    for (const { label, wrap } of wrappers) {
        test(`${label}: a select gives its result before the call returns`, () => {
            const runner = wrap(new BetterSqlite3QueryRunner(db, { promise: SynchronousPromise }))
            expect(settledNow(runner.executeQuery('selectOneColumnOneRow', 'select 41 + 1', [], queryContextWithoutConnection()))).toEqual({
                done: true,
                value: 42,
            })
            expect(loggedQueries).toEqual(['select 41 + 1'])
        })

        test(`${label}: an insert gives its count before the call returns`, () => {
            const runner = wrap(new BetterSqlite3QueryRunner(db, { promise: SynchronousPromise }))
            expect(settledNow(runner.executeQuery('insert', "insert into rt_log (id, name) values (1, 'one')", [], queryContextWithoutConnection()))).toEqual({
                done: true,
                value: 1,
            })
            expect(db.prepare('select name from rt_log where id = 1').pluck().get()).toBe('one')
            expect(loggedQueries).toEqual(["insert into rt_log (id, name) values (1, 'one')"])
        })

        test(`${label}: an error is given before the call returns`, () => {
            const runner = wrap(new BetterSqlite3QueryRunner(db, { promise: SynchronousPromise }))
            const settled = settledNow(runner.executeQuery('selectOneColumnOneRow', 'select * from rt_missing', [], queryContextWithoutConnection()))
            expect(settled.done).toBe(true)
            expect(settled.done && settled.error).toBeInstanceOf(Error)
            expect(loggedQueries).toEqual(['select * from rt_missing'])
        })

        test(`${label}: a transaction is committed before the call returns`, () => {
            const runner = wrap(new BetterSqlite3QueryRunner(db, { promise: SynchronousPromise }))
            const settled = settledNow(
                runner.executeInTransaction(
                    () => runner.executeQuery('insert', "insert into rt_log (id, name) values (2, 'two')", [], queryContextWithoutConnection()),
                    runner,
                    [],
                    queryContextWithoutConnection(),
                ),
            )
            expect(settled).toEqual({ done: true, value: 1 })
            expect(runner.isTransactionActive()).toBe(false)
            expect(db.prepare('select name from rt_log where id = 2').pluck().get()).toBe('two')
        })
    }

    test('ConsoleLogQueryRunner: a select gives its result before the call returns', () => {
        expect(consoleLogCase('select')).toEqual({ settled: { done: true, value: 42 }, logged: ['select 41 + 1'] })
    }, 60_000)

    test('ConsoleLogQueryRunner: an insert gives its count before the call returns', () => {
        expect(consoleLogCase('insert')).toEqual({
            settled: { done: true, value: 1 },
            stored: 'one',
            logged: ["insert into rt_log (id, name) values (1, 'one')"],
        })
    })

    test('ConsoleLogQueryRunner: an error is given before the call returns', () => {
        expect(consoleLogCase('error')).toEqual({ settled: { done: true, error: 'an Error' }, logged: ['select * from rt_missing'] })
    })

    test('ConsoleLogQueryRunner: a transaction is committed before the call returns', () => {
        expect(consoleLogCase('transaction')).toEqual({ settled: { done: true, value: 1 }, active: false, stored: 'two' })
    })
})
