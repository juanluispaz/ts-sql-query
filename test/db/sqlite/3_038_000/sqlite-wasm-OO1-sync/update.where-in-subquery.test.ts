// Coverage of `UPDATE ... WHERE col IN (select ...)`. The emitted form,
// including any dialect-specific identifier quoting, is pinned by the
// snapshot below.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssue, tProject } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { sync } from '../../../../../src/exports/v2/index.js'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => { ctx.reset() })

    test('update-where-in-subquery', async () => {
        ctx.mockNext(2)

        await ctx.withRollback(async () => {
            // Close every issue belonging to an unpublished project.
            const unpublishedProjectIds = ctx.conn.selectFrom(tProject)
                .where(tProject.published.equals(false))
                .selectOneColumn(tProject.id)

            const affected = sync(ctx.conn.update(tIssue)
                .set({ status: 'closed' })
                .where(tIssue.projectId.in(unpublishedProjectIds))
                .executeUpdate())

            expect(ctx.lastSql).toMatchInlineSnapshot(`"update issue set status = ?1 where project_id in (select id as result from project where (published = 't') = ?2)"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "closed",
                false,
              ]
            `)
            assertType<Exact<typeof affected, number>>()
            if (!ctx.realDbEnabled) expect(affected).toBe(2)
            else expect(typeof affected).toBe('number')
        })
    })

    test('update-where-with-or-condition', async () => {
        // `.where(a.or(b))`: the WHERE matches either predicate. Bumps the
        // priority of every issue that is either closed or unassigned: seed
        // ids 3 (no assignee) and 4 (closed) → 2 rows, both changed.
        ctx.mockNext(2)
        await ctx.withRollback(async () => {
            const affected = sync(ctx.conn.update(tIssue)
                .set({ priority: 9 })
                .where(tIssue.status.equals('closed').or(tIssue.assigneeId.isNull()))
                .executeUpdate())

            expect(ctx.lastSql).toMatchInlineSnapshot(`"update issue set priority = ?1 where status = ?2 or assignee_id is null"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                9,
                "closed",
              ]
            `)
            assertType<Exact<typeof affected, number>>()
            expect(affected).toBe(2)
        })
    })

    test('update-where-condition-built-in-variable-with-or-builds-the-same-predicate', async () => {
        // The same condition built in a variable with
        // `dynamicBooleanExpressionUsing`: the first `or` on the empty
        // condition is the condition itself and the second `or` extends it.
        // Emits SQL + params identical to `.where(a.or(b))` above.
        ctx.mockNext(2)
        await ctx.withRollback(async () => {
            let condition = ctx.conn.dynamicBooleanExpressionUsing(tIssue)
            condition = condition.or(tIssue.status.equals('closed'))
            condition = condition.or(tIssue.assigneeId.isNull())

            const affected = sync(ctx.conn.update(tIssue)
                .set({ priority: 9 })
                .where(condition)
                .executeUpdate())

            expect(ctx.lastSql).toMatchInlineSnapshot(`"update issue set priority = ?1 where status = ?2 or assignee_id is null"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                9,
                "closed",
              ]
            `)
            assertType<Exact<typeof affected, number>>()
            expect(affected).toBe(2)
        })
    })

    test('update-repeated-where-builds-conjunction', async () => {
        // `where` called twice: the two conditions are joined with `and`.
        // Closes issues in project 1 whose priority is above 1: seed id 1
        // (project 1, priority 2) matches; id 2 (priority 1) is excluded
        // → 1 row.
        ctx.mockNext(1)
        await ctx.withRollback(async () => {
            const affected = sync(ctx.conn.update(tIssue)
                .set({ status: 'closed' })
                .where(tIssue.projectId.equals(1))
                .where(tIssue.priority.greaterThan(1))
                .executeUpdate())

            expect(ctx.lastSql).toMatchInlineSnapshot(`"update issue set status = ?1 where project_id = ?2 and priority > ?3"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "closed",
                1,
                1,
              ]
            `)
            assertType<Exact<typeof affected, number>>()
            expect(affected).toBe(1)
        })
    })


    test('update-empty-where-condition-throws-missing-where', async () => {
        // A where whose condition ends up empty (built in a variable, nothing
        // added) carries no predicate. On UPDATE that does not run a
        // whole-table update: it rejects with MISSING_WHERE (opting into a
        // no-WHERE update is the separate `updateAllowingNoWhere(...)` entry
        // point). Nothing is sent, so no row is touched and it behaves the
        // same in mock and real mode.
        let caught: unknown
        try {
            sync(ctx.conn.update(tIssue)
                .set({ priority: 99 })
                .where(ctx.conn.dynamicBooleanExpressionUsing(tIssue))
                .executeUpdate())
        } catch (e) {
            caught = e
        }
        expect(String(caught)).toMatch(/MISSING_WHERE|No where defined/)
    })
})
