// The process of the ConsoleLogQueryRunner cases of LoggingOverASynchronousRunner.test.ts: it replaces console.log of its
// own process with one that keeps the query (its second argument), runs each case over BetterSqlite3QueryRunner with
// SynchronousPromise, and prints, for each case, what the promise gave when the call returned, what was written, and
// what the database holds after it.

import Database from 'better-sqlite3'
import { SynchronousPromise } from 'synchronous-promise'
import { BetterSqlite3QueryRunner } from '#ts-sql-query/sqlite/better-sqlite3'
import { ConsoleLogQueryRunner } from '#ts-sql-query'
import { printResult } from '../../../lib/ownProcess.js'
import { queryContextWithoutConnection } from '../../../lib/queryContextWithoutConnection.js'

type Settled = { done: false } | { done: true; value?: unknown; error?: string }

// What the promise gave when the call returned, without waiting
function settledNow(promise: Promise<unknown>): Settled {
    let settled: Settled = { done: false }
    promise.then(
        (value) => {
            settled = { done: true, value }
        },
        (error: unknown) => {
            settled = { done: true, error: error instanceof Error ? 'an Error' : String(error) }
        },
    )
    return settled
}

let loggedQueries: string[] = []
console.log = (_type: unknown, query: unknown) => {
    loggedQueries.push(String(query))
}

function withRunner<T>(fn: (runner: ConsoleLogQueryRunner<BetterSqlite3QueryRunner>, db: Database.Database) => T): T {
    const db = new Database(':memory:')
    try {
        db.exec('create table rt_log (id integer primary key, name text not null)')
        loggedQueries = []
        return fn(new ConsoleLogQueryRunner(new BetterSqlite3QueryRunner(db, { promise: SynchronousPromise })), db)
    } finally {
        db.close()
    }
}

const result: Record<string, unknown> = {}
result['select'] = withRunner((runner) => ({
    settled: settledNow(runner.executeQuery('selectOneColumnOneRow', 'select 41 + 1', [], queryContextWithoutConnection())),
    logged: loggedQueries,
}))
result['insert'] = withRunner((runner, db) => ({
    settled: settledNow(runner.executeQuery('insert', "insert into rt_log (id, name) values (1, 'one')", [], queryContextWithoutConnection())),
    stored: db.prepare('select name from rt_log where id = 1').pluck().get(),
    logged: loggedQueries,
}))
result['error'] = withRunner((runner) => ({
    settled: settledNow(runner.executeQuery('selectOneColumnOneRow', 'select * from rt_missing', [], queryContextWithoutConnection())),
    logged: loggedQueries,
}))
result['transaction'] = withRunner((runner, db) => ({
    settled: settledNow(
        runner.executeInTransaction(
            () => runner.executeQuery('insert', "insert into rt_log (id, name) values (2, 'two')", [], queryContextWithoutConnection()),
            runner,
            undefined,
            queryContextWithoutConnection(),
        ),
    ),
    active: runner.isTransactionActive(),
    stored: db.prepare('select name from rt_log where id = 2').pluck().get(),
}))
printResult(result)
