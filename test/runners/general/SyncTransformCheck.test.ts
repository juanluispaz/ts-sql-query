// `tests:sync-transform --check` and the `sync-pending` rule of `tests:audit`: a file of a -sync cell with an
// `await` copied from its asynchronous twin is pending, and the rewrite gives the synchronous form back.

import { afterAll, describe, expect, test } from '../../lib/testRunner.js'
import { pendingRewritesOf, syncFile } from '../../lib/authoring/syncTransform.js'
import { closeSharedTsApi } from '../../lib/tsApi.js'

afterAll(closeSharedTsApi)

const imports = `import { describe, expect, test } from '../../../../lib/testRunner.js'
import { ctx } from './setup.js'
`
const syncImport = `import { sync } from '#ts-sql-query'
`

function cellFile(body: string, withSyncImport: boolean): string {
    return `${imports}${withSyncImport ? syncImport : ''}
describe(ctx.label, () => {
    test('a-test', () => {
${body}
    })
})
`
}

const syncSelect = `        const rows = sync(ctx.conn.selectFrom(tProject).select({ id: tProject.id }).executeSelectMany())
        expect(rows).toEqual([])`
const awaitSelect = `        const rows = await ctx.conn.selectFrom(tProject).select({ id: tProject.id }).executeSelectMany()
        expect(rows).toEqual([])`

const syncRejects = `        expect(() => sync(ctx.conn.selectFrom(tProject).select({ id: tProject.id }).executeSelectOne())).toThrow('NO_RESULT')`
const awaitRejects = `        await expect(ctx.conn.selectFrom(tProject).select({ id: tProject.id }).executeSelectOne()).rejects.toThrow('NO_RESULT')`

describe('tests:sync-transform --check', () => {
    test('a-file-in-the-synchronous-form-is-not-pending', async () => {
        expect(await pendingRewritesOf(cellFile(syncSelect + '\n' + syncRejects, true))).toBe(0)
    })

    test('an-await-of-a-query-copied-from-the-asynchronous-cell-is-pending', async () => {
        const copied = cellFile(awaitSelect, false)
        expect(await pendingRewritesOf(copied)).toBe(1)
        expect((await syncFile(copied)).text).toBe(cellFile(syncSelect, true))
    })

    test('an-await-of-a-rejection-copied-from-the-asynchronous-cell-is-pending', async () => {
        const copied = cellFile(syncSelect + '\n' + awaitRejects, true)
        expect(await pendingRewritesOf(copied)).toBe(1)
        expect((await syncFile(copied)).text).toBe(cellFile(syncSelect + '\n' + syncRejects, true))
    })

    test('a-function-that-returns-the-promise-of-a-query-is-not-pending', async () => {
        const body = `        const query = (conn: typeof ctx.conn) => conn.selectFrom(tProject).select({ id: tProject.id }).executeSelectMany()
        expect(sync(query(ctx.conn))).toEqual([])`
        expect(await pendingRewritesOf(cellFile(body, true))).toBe(0)
    })

    test('a-rejection-of-an-async-function-of-the-file-is-not-pending', async () => {
        const body = `        async function rows() {
            return sync(ctx.conn.selectFrom(tProject).select({ id: tProject.id }).executeSelectMany())
        }
        await expect(rows()).rejects.toThrow('NO_RESULT')`
        expect(await pendingRewritesOf(cellFile(body, true))).toBe(0)
    })

    test('a-variable-named-sync-adds-no-import', async () => {
        const body = `        for (const sync of [false, true]) {
            expect({ sync }).toEqual({ sync })
        }`
        const text = cellFile(body, false)
        expect(await pendingRewritesOf(text)).toBe(0)
    })
})
