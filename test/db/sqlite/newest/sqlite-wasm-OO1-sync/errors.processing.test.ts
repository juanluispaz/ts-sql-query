// Behavioral coverage of the user-facing TsSqlProcessingError reasons
// that the SQL builders surface from public API misuse. The existing
// suite has plenty of `toThrow` calls but none assert the `reason:`
// code, so the per-reason branches in the SqlBuilders remain unverified.
//
// Several of these reasons live behind a type-level guard that mirrors
// the runtime guard (e.g. `.executeDelete()` is not on
// `DeleteExpression` until you've added `.where(...)`). The runtime
// throw is exactly what we want to test, so each construction casts
// through `any` to bypass the static guard and reach the dynamic one.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { TsSqlError } from '../../../../../src/TsSqlError.js'
import { tIssue, tProject } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { sync } from '../../../../../src/extras/sync.js'

function reasonOf(e: unknown): string | undefined {
    if (e instanceof TsSqlError) return e.errorReason.reason
    return undefined
}

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => { ctx.reset() })

    test('delete without where throws MISSING_WHERE', () => {
        let caught: unknown
        try {
            sync((ctx.conn.deleteFrom(tIssue) as any).executeDelete())
        } catch (e) {
            caught = e
        }
        expect(reasonOf(caught)).toBe('MISSING_WHERE')
    })

    test('update without where throws MISSING_WHERE', () => {
        let caught: unknown
        try {
            sync((ctx.conn.update(tIssue).set({ title: 'x' }) as any).executeUpdate())
        } catch (e) {
            caught = e
        }
        expect(reasonOf(caught)).toBe('MISSING_WHERE')
    })

    test('orderBy with bogus ordering throws INVALID_ORDER_BY_ORDERING', async () => {
        ctx.mockNext([])
        let caught: unknown
        try {
            sync(ctx.conn.selectFrom(tProject)
                .select({ id: tProject.id })
                // The OrderByMode union excludes 'bananas', cast to bypass
                // the static check and reach the runtime guard.
                .orderBy('id', 'bananas' as any)
                .executeSelectMany())
        } catch (e) {
            caught = e
        }
        expect(reasonOf(caught)).toBe('INVALID_ORDER_BY_ORDERING')
    })

    test('orderBy by alias not in select throws ORDER_BY_COLUMN_NOT_IN_SELECT', async () => {
        ctx.mockNext([])
        let caught: unknown
        try {
            sync((ctx.conn.selectFrom(tProject)
                .select({ id: tProject.id }) as any)
                .orderBy('notSelected')
                .executeSelectMany())
        } catch (e) {
            caught = e
        }
        expect(reasonOf(caught)).toBe('ORDER_BY_COLUMN_NOT_IN_SELECT')
    })

    test('groupBy by alias not in select throws GROUP_BY_COLUMN_NOT_IN_SELECT', async () => {
        // The string-name `groupBy(...)` overload validates the name
        // against the select clause; an unselected name reaches the
        // runtime guard. Cast to `any` to
        // bypass the `RequiredColumnNames` static check, like the
        // order-by twin above.
        ctx.mockNext([])
        let caught: unknown
        try {
            sync((ctx.conn.selectFrom(tProject)
                .select({ id: tProject.id }) as any)
                .groupBy('notSelected')
                .executeSelectMany())
        } catch (e) {
            caught = e
        }
        expect(reasonOf(caught)).toBe('GROUP_BY_COLUMN_NOT_IN_SELECT')
    })

    test('delete-where-on-the-same-query-gives-independent-queries', () => {
        // A query is immutable: where(...) returns a new query and leaves the one it is called on as it was. Two
        // wheres on the same starting query give two queries, each with the condition of the start and its own,
        // joined with and; the starting query keeps only its condition.
        const base = ctx.conn.deleteFrom(tIssue).where(tIssue.projectId.equals(1))
        const first = base.where(tIssue.id.equals(1))
        const second = base.where(tIssue.id.equals(2))
        expect(base.query()).toMatchInlineSnapshot(`"delete from issue where project_id = ?1"`)
        expect([...base.params()]).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        expect(first.query()).toMatchInlineSnapshot(`"delete from issue where project_id = ?1 and id = ?2"`)
        expect([...first.params()]).toMatchInlineSnapshot(`
          [
            1,
            1,
          ]
        `)
        expect(second.query()).toMatchInlineSnapshot(`"delete from issue where project_id = ?1 and id = ?2"`)
        expect([...second.params()]).toMatchInlineSnapshot(`
          [
            1,
            2,
          ]
        `)
    })
})
