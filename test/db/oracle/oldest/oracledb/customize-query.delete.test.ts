// Exhaustive coverage of `customizeQuery({...})` hooks on DELETE.
// The docs page exercises `afterDeleteKeyword` + `afterQuery`; this
// file fills the gap with `beforeQuery` plus variants where the
// fragment interpolates bound values and column references - which
// drives the walk of the columns and `with`s of the DELETE
// builder.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssue, tProject } from '../../domain/connection.js'
import { ctx } from './setup.js'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('customize-delete-before-query-emits-leading-comment', async () => {
        // `beforeQuery` lands ahead of the DELETE keyword. Useful as
        // a routing marker the proxy reads before parsing.
        ctx.mockNext(0)
        const connection = ctx.conn
        await ctx.withRollback(async () => {
            const affected = await connection
                .deleteFrom(tProject)
                .where(tProject.id.equals(9999))
                .customizeQuery({
                    beforeQuery: connection.rawFragment`/* op=purge */ `,
                })
                .executeDelete()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"/* op=purge */  delete from project where id = :0"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                9999,
              ]
            `)
            assertType<Exact<typeof affected, number>>()
        })
    })

    test('customize-delete-hook-fragment-with-column-reference', async () => {
        // Column reference inside the hook fragment - drives
        // the walk of the columns the DELETE needs.
        ctx.mockNext(0)
        const connection = ctx.conn
        await ctx.withRollback(async () => {
            const affected = await connection
                .deleteFrom(tIssue)
                .where(tIssue.id.equals(99999))
                .customizeQuery({
                    afterQuery: connection.rawFragment` /* keyed-by ${tIssue.projectId} */`,
                })
                .executeDelete()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"delete from issue where id = :0  /* keyed-by project_id */"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                99999,
              ]
            `)
            assertType<Exact<typeof affected, number>>()
        })
    })

    test('customize-delete-all-hooks-combined', async () => {
        // The three RawFragment hooks applied together; snapshot
        // documents the layout.
        ctx.mockNext(0)
        const connection = ctx.conn
        await ctx.withRollback(async () => {
            const affected = await connection
                .deleteFrom(tProject)
                .where(tProject.id.equals(9999))
                .customizeQuery({
                    beforeQuery: connection.rawFragment`/* head */ `,
                    afterDeleteKeyword: connection.rawFragment`/*+ hint */`,
                    afterQuery: connection.rawFragment` /* tail */`,
                })
                .executeDelete()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"/* head */  delete /*+ hint */ from project where id = :0  /* tail */"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                9999,
              ]
            `)
            assertType<Exact<typeof affected, number>>()
        })
    })

    test('customize-delete-returning-object-with-hooks', async () => {
        // The object-RETURNING + `customizeQuery` arm on DELETE: `.returning({...})`
        // yields a composable customizable executable, so the customize hook
        // lands on the same statement while the RETURNING result type (an
        // object) is preserved. Issue 1 is removed and its columns read back;
        // the keyed id and the seeded title are deterministic in both modes.
        const expected = { id: 1, title: 'Update hero copy' }
        ctx.mockNext(expected)
        const connection = ctx.conn
        await ctx.withRollback(async () => {
            const row = await connection
                .deleteFrom(tIssue)
                .where(tIssue.id.equals(1))
                .returning({ id: tIssue.id, title: tIssue.title })
                .customizeQuery({ afterDeleteKeyword: connection.rawFragment`/*+ hint */` })
                .executeDeleteOne()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"delete /*+ hint */ from issue where id = :0 returning id, title into :1, :2"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
                {
                  "as": "id",
                  "dir": 3003,
                },
                {
                  "as": "title",
                  "dir": 3003,
                },
              ]
            `)
            assertType<Exact<typeof row, { id: number; title: string }>>()
            expect(row).toEqual(expected)
        })
    })
    test('customize-delete-returning-one-column-with-hooks', async () => {
        // The single-column RETURNING + `customizeQuery` arm on DELETE:
        // `.returningOneColumn(col)` yields a composable customizable executable,
        // so the customize hook lands on the same statement while the SCALAR
        // RETURNING result type survives the hook. Issue 1 is removed and its
        // seeded title read back; the keyed id and the title are deterministic in
        // both modes.
        ctx.mockNext('Update hero copy')
        const connection = ctx.conn
        await ctx.withRollback(async () => {
            const title = await connection
                .deleteFrom(tIssue)
                .where(tIssue.id.equals(1))
                .returningOneColumn(tIssue.title)
                .customizeQuery({ afterDeleteKeyword: connection.rawFragment`/*+ hint */` })
                .executeDeleteOne()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"delete /*+ hint */ from issue where id = :0 returning title into :1"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
                {
                  "as": "result",
                  "dir": 3003,
                },
              ]
            `)
            assertType<Exact<typeof title, string>>()
            expect(title).toBe('Update hero copy')
        })
    })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — Oracle multi-table UPDATE…FROM / DELETE…USING
    // requires Oracle Database 23ai; earlier Oracle (this cell) rejects the FROM/USING keyword
    // at the parser (ORA-00933). Emission is the same standard form on all versions by design.
    // test('customize-delete-using-with-hooks', async () => {
    //     // The three RawFragment hooks on a DELETE … USING: the fragments land
    //     // around the delete keyword and after the whole statement, alongside the
    //     // USING clause. The `and(project.id = 99999)` filter matches no row, so
    //     // nothing is deleted. Where the dialect has no DELETE … USING the test is
    //     // commented out for symmetry.
    //     ctx.mockNext(0)
    //     const connection = ctx.conn
    //     await ctx.withRollback(async () => {
    //         const affected = await connection.deleteFrom(tIssue)
    //             .using(tProject)
    //             .where(tIssue.projectId.equals(tProject.id))
    //             .where(tProject.id.equals(99999))
    //             .customizeQuery({
    //                 beforeQuery:        connection.rawFragment`/* head */ `,
    //                 afterDeleteKeyword: connection.rawFragment`/*+ hint */`,
    //                 afterQuery:         connection.rawFragment` /* tail */`,
    //             })
    //             .executeDelete()
    //
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"/* head */  delete /*+ hint */ from issue using project where issue.project_id = project.id and project.id = :0  /* tail */"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             99999,
    //           ]
    //         `)
    //         assertType<Exact<typeof affected, number>>()
    //         if (!ctx.realDbEnabled) expect(affected).toBe(0)
    //         else expect(typeof affected).toBe('number')
    //     })
    // })
})
