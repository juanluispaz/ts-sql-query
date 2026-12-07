// `tests:sync-transform --check` and the `sync-pending` rule of `tests:audit`: a file of a -sync cell with an
// `await` of a promise of the connection copied from its asynchronous twin is pending, and the rewrite gives the
// synchronous form back. What a promise of the connection is, the checker decides from where the value comes:
// the files below are read as if they were a file of a -sync cell (they are never written to the disk).

import { afterAll, describe, expect, test } from '../../lib/testRunner.js'
import { pendingRewritesOf, syncFile } from '../../lib/authoring/syncTransform.js'
import { closeSharedTsApi } from '../../lib/tsApi.js'

afterAll(closeSharedTsApi)

const REL = 'test/db/sqlite/newest/better-sqlite3-sync/sync-transform-check.test.ts'

const imports = `import { describe, expect, test } from '../../../../lib/testRunner.js'
import { tOrganization } from '../../domain/connection.js'
import { ctx } from './setup.js'
`
const syncImport = `import { sync } from '#ts-sql-query'
`

function cellFile(body: string, withSyncImport: boolean): string {
    return `${imports}${withSyncImport ? syncImport : ''}
describe(ctx.label, () => {
    test('a-test', async () => {
${body}
    })
})
`
}

const select = 'ctx.conn.selectFrom(tOrganization).select({ id: tOrganization.id })'

async function pending(body: string, withSyncImport = true): Promise<number> {
    return pendingRewritesOf(cellFile(body, withSyncImport), REL)
}

async function rewritten(body: string, withSyncImport = false): Promise<string> {
    return (await syncFile(cellFile(body, withSyncImport), REL)).text
}

describe('tests:sync-transform --check', () => {
    test('a-file-in-the-synchronous-form-is-not-pending', async () => {
        expect(await pending(`        const rows = sync(${select}.executeSelectMany())
        expect(rows).toEqual([])
        expect(() => sync(${select}.executeSelectOne())).toThrow('NO_RESULT')`)).toBe(0)
    })

    test('an-await-of-a-query-copied-from-the-asynchronous-cell-is-pending', async () => {
        const body = `        const rows = await ${select}.executeSelectMany()`
        expect(await pending(body, false)).toBe(1)
        expect(await rewritten(body)).toBe(cellFile(`        const rows = sync(${select}.executeSelectMany())`, true))
    })

    test('an-await-of-a-rejection-copied-from-the-asynchronous-cell-is-pending', async () => {
        const body = `        await expect(${select}.executeSelectOne()).rejects.toThrow('NO_RESULT')`
        expect(await pending(body, false)).toBe(1)
        expect(await rewritten(body)).toBe(cellFile(`        expect(() => sync(${select}.executeSelectOne())).toThrow('NO_RESULT')`, true))
    })

    test('an-await-of-a-resolution-is-rewritten', async () => {
        const body = `        await expect(${select}.executeSelectMany()).resolves.toEqual([])`
        expect(await rewritten(body)).toBe(cellFile(`        expect(sync(${select}.executeSelectMany())).toEqual([])`, true))
    })

    test('a-rejection-with-a-matcher-without-synchronous-form-is-a-warning-and-pending', async () => {
        const body = `        await expect(${select}.executeSelectOne()).rejects.toMatchObject({ errorReason: { reason: 'NO_RESULT' } })`
        const r = await syncFile(cellFile(body, false), REL)
        expect(r.text).toBe(cellFile(body, false))
        expect(r.warnings).toEqual(['line 7: `.rejects.toMatchObject` of a promise of the connection has no synchronous form: rewrite it by hand'])
        expect(await pending(body, false)).toBe(1)
    })

    test('the-statements-of-a-transaction-are-promises-of-the-connection', async () => {
        const body = `        await ctx.conn.beginTransaction()
        await (ctx.conn.commit())
        await ctx.conn.rollback().catch(() => undefined)
        const n = await ctx.conn.transaction(() => sync(${select}.executeSelectMany()).length)`
        expect(await pending(body, false)).toBe(4)
        expect(await rewritten(body)).toBe(cellFile(`        sync(ctx.conn.beginTransaction())
        sync(ctx.conn.commit())
        sync(ctx.conn.rollback().catch(() => undefined))
        const n = sync(ctx.conn.transaction(() => sync(${select}.executeSelectMany()).length))`, true))
    })

    test('a-function-or-a-const-of-the-file-that-gives-a-promise-of-the-connection-is-followed', async () => {
        const body = `        const query = (conn: typeof ctx.conn) => conn.selectFrom(tOrganization).select({ id: tOrganization.id }).executeSelectMany()
        function count() {
            return ${select}.executeSelectMany().then(rows => rows.length)
        }
        const promise = query(ctx.conn)
        const rows = await query(ctx.conn)
        const n = await count()
        const again = await promise`
        expect(await rewritten(body)).toBe(cellFile(`        const query = (conn: typeof ctx.conn) => conn.selectFrom(tOrganization).select({ id: tOrganization.id }).executeSelectMany()
        function count() {
            return ${select}.executeSelectMany().then(rows => rows.length)
        }
        const promise = query(ctx.conn)
        const rows = sync(query(ctx.conn))
        const n = sync(count())
        const again = sync(promise)`, true))
    })

    test('what-gives-a-promise-of-the-runtime-is-never-rewritten', async () => {
        // An async function, IIFE or method of the file, a helper of test/lib, a transaction of an async
        // function, Promise.all, a parameter, a .then of an async function: sync() can't unwrap them.
        const body = `        async function rows() {
            return sync(${select}.executeSelectMany())
        }
        const helpers = { async first() { return sync(${select}.executeSelectMany())[0] } }
        await expect(rows()).rejects.toThrow('NO_RESULT')
        expect(() => rows()).not.toThrow()
        await rows()
        await (async () => sync(${select}.executeSelectMany()))()
        await helpers.first()
        await ctx.withRollback(async () => { sync(${select}.executeSelectMany()) })
        await ctx.conn.transaction(async () => sync(${select}.executeSelectMany()))
        await Promise.all([${select}.executeSelectMany()])
        await ${select}.executeSelectMany().then(async rows => rows)
        const run = async (p: Promise<unknown>) => { await p }
        await run(${select}.executeSelectMany())`
        expect(await pending(body)).toBe(0)
    })

    test('a-transaction-of-a-function-that-gives-a-promise-of-the-runtime-is-not-rewritten', async () => {
        const body = `        async function insert() {
            return sync(${select}.executeSelectMany())
        }
        await ctx.conn.transaction(() => insert())
        const retry = (fn: () => Promise<unknown>) => ctx.conn.transaction(fn)
        await retry(() => Promise.resolve())`
        expect(await pending(body)).toBe(0)
    })

    test('a-commit-that-waits-for-an-async-hook-is-not-rewritten', async () => {
        const body = `        const conn = ctx.conn
        sync(conn.beginTransaction())
        conn.executeBeforeNextCommit(async () => { /* resolves after the commit is asked */ })
        await conn.commit()`
        expect(await pending(body)).toBe(0)
    })

    test('a-variable-named-sync-adds-no-import', async () => {
        expect(await pending(`        for (const sync of [false, true]) {
            expect({ sync }).toEqual({ sync })
        }`, false)).toBe(0)
    })

    test('a-variable-named-sync-where-a-rewrite-goes-is-a-warning', async () => {
        const body = `        for (const sync of [false, true]) {
            expect(sync).toBe(sync)
            await ctx.conn.beginTransaction()
        }`
        const r = await syncFile(cellFile(body, false), REL)
        expect(r.text).toBe(cellFile(body, false))
        expect(r.warnings).toEqual(['line 9: `sync` is a name of the file here (a variable, a parameter), not the function: rename it, then run the tool again'])
    })

    test('a-commented-out-test-is-rewritten-in-place-keeping-its-blank-lines', async () => {
        const commented = (statement: string): string => `        sync(ctx.conn.beginTransaction())
    })

    // NOT-SUPPORTED: a reason

    //     test('a-commented-out-test', async () => {
    //         ${statement}

    //         expect(1).toBe(1)
    //
    //     })

    test('another', async () => {`
        const body = commented(`const rows = await ${select}.executeSelectMany()`)
        expect(await pending(body)).toBe(1)
        expect(await rewritten(body, true)).toBe(cellFile(commented(`const rows = sync(${select}.executeSelectMany())`), true))
    })

    test('a-commented-out-block-is-rewritten-in-place', async () => {
        const commented = (statement: string): string => `        sync(ctx.conn.beginTransaction())
    })

    // NOT-SUPPORTED: a reason
    /*
    test('a-commented-out-test', async () => {
        ${statement}

        expect(1).toBe(1)
    })
    */
    test('another', async () => {`
        const body = commented(`await ctx.conn.commit()`)
        expect(await rewritten(body, true)).toBe(cellFile(commented(`sync(ctx.conn.commit())`), true))
    })
})
