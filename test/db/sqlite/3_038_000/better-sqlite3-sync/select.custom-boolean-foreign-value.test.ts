// A `CustomBooleanTypeAdapter` column that stores a value that is neither its true nor its false value is read as the
// where sees it: the column is true only when it stores the true value, null when it stores null, and false for any
// other value. `issue_worklog.approved` is optional with 'A' / 'R'; `issue_worklog.invoiced` is required with 1 / 0.
// The raw table below writes a value outside the adapter: 'X' in approved and 7 in invoiced, in worklog 2 (seeded 'R'
// and 0); worklog 1 keeps 'A' and 1, and worklog 3 keeps NULL and 1.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { Table, sync } from '#ts-sql-query'
import { DBConnection, tIssueWorklog } from '../../domain/connection.js'
import { ctx } from './setup.js'

// The same table, with the custom boolean columns as the values they store
const tIssueWorklogRaw = new (class TIssueWorklogRaw extends Table<DBConnection, 'TIssueWorklogRaw'> {
    id = this.primaryKey('id', 'int')
    approved = this.optionalColumn('approved', 'string')
    invoiced = this.column('invoiced', 'int')
    constructor() {
        super('issue_worklog')
    }
})()

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('custom-boolean-foreign-value/is-read-as-false', async () => {
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            sync(ctx.conn.update(tIssueWorklogRaw).set({ approved: 'X', invoiced: 7 }).where(tIssueWorklogRaw.id.equals(2)).executeUpdate())

            const expected = [
                { id: 1, approved: true, invoiced: true },
                { id: 2, approved: false, invoiced: false },
                { id: 3, invoiced: true },
            ]
            ctx.mockNext(expected)
            const rows = sync(
                ctx.conn
                    .selectFrom(tIssueWorklog)
                    .select({
                        id: tIssueWorklog.id,
                        approved: tIssueWorklog.approved,
                        invoiced: tIssueWorklog.invoiced,
                    })
                    .orderBy('id')
                    .executeSelectMany(),
            )

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select id as id, (approved = 'A') as approved, (invoiced = 1) as invoiced from issue_worklog order by id"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
            assertType<Exact<typeof rows, Array<{ id: number; approved?: boolean; invoiced: boolean }>>>()
            expect(rows).toEqual(expected)
        })
    })

    test('custom-boolean-foreign-value/is-kept-by-the-negation-as-a-false-value', async () => {
        // The row read as false is the one the negation keeps, with the value it is read as
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            sync(ctx.conn.update(tIssueWorklogRaw).set({ approved: 'X', invoiced: 7 }).where(tIssueWorklogRaw.id.equals(2)).executeUpdate())

            const expected = [{ id: 2, approved: false }]
            ctx.mockNext(expected)
            const rows = sync(
                ctx.conn
                    .selectFrom(tIssueWorklog)
                    .where(tIssueWorklog.approved.negate())
                    .select({
                        id: tIssueWorklog.id,
                        approved: tIssueWorklog.approved,
                    })
                    .orderBy('id')
                    .executeSelectMany(),
            )

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select id as id, (approved = 'A') as approved from issue_worklog where not (approved = 'A') order by id"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
            assertType<Exact<typeof rows, Array<{ id: number; approved?: boolean }>>>()
            expect(rows).toEqual(expected)
        })
    })

    test('custom-boolean-foreign-value/is-copied-as-false-to-an-optional-column-with-other-values', async () => {
        // invoiced (1 / 0) copied to approved ('A' / 'R'): the 7 of worklog 2 is false, so it stores 'R'
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            sync(ctx.conn.update(tIssueWorklogRaw).set({ approved: 'X', invoiced: 7 }).where(tIssueWorklogRaw.id.equals(2)).executeUpdate())

            ctx.mockNext(3)
            const affected = sync(
                ctx.conn
                    .update(tIssueWorklog)
                    .set({ approved: tIssueWorklog.invoiced })
                    .where(tIssueWorklog.id.in([1, 2, 3]))
                    .executeUpdate(),
            )

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"update issue_worklog set approved = case when invoiced = 1 then 'A' when invoiced <> 1 then 'R' end where id in (?1, ?2, ?3)"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
                2,
                3,
              ]
            `)
            assertType<Exact<typeof affected, number>>()
            expect(affected).toBe(3)

            const expected = [
                { id: 1, approved: 'A' },
                { id: 2, approved: 'R' },
                { id: 3, approved: 'A' },
            ]
            ctx.mockNext(expected)
            const stored = sync(
                ctx.conn
                    .selectFrom(tIssueWorklogRaw)
                    .select({
                        id: tIssueWorklogRaw.id,
                        approved: tIssueWorklogRaw.approved,
                    })
                    .orderBy('id')
                    .executeSelectMany(),
            )
            expect(stored).toEqual(expected)
        })
    })
})
