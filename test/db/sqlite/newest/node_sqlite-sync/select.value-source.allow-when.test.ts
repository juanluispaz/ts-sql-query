// Runtime gating modifier on value sources:
// `AllowWhenValueSource`. The fluent API is `.allowWhen(cond, error)`
// / `.disallowWhen(cond, error)` — when the condition resolves to a
// disallowed state, building the SQL throws (and therefore so does
// `executeSelect*` / `executeInsert` / etc., because they call
// `query()` first).
//
// Use cases (per `docs/queries/sql-fragments.md` and the
// `extras/types.ts` `TsSqlProcessingError` machinery): feature flags,
// per-role authorization gates, schema-version preconditions. The
// thrown error is a `TsSqlProcessingError` with `reason: 'DISALLOWED'`
// when the caller passed a string; the raw `Error` is used as-is
// when the caller passed an `Error` object.
//
// These tests cover the gate firing AND the gate passing — both
// branches of its SQL (allowed: the SQL of the value; disallowed: a throw). The
// SQL emitted in the allowed branch is identical to a non-gated
// expression — the wrapper is transparent when the condition holds.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { isQueryAllowed } from '../../../../lib/queryIntrospection.js'
import { TsSqlError, sync } from '#ts-sql-query'
import { tIssue, tIssueWorklog } from '../../domain/connection.js'
import { ctx } from './setup.js'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('allow-when-true-emits-sql-transparently', async () => {
        // `allowWhen(true, ...)` permits the column to render. SQL is
        // identical to a non-gated `select id`. The wrapper is
        // transparent on the allowed path; the introspection walker
        // reports the query as allowed.
        const expected = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]
        ctx.mockNext(expected)

        const query = ctx.conn
            .selectFrom(tIssue)
            .select({ id: tIssue.id.allowWhen(true, 'id column disabled') })
            .orderBy('id')

        expect(isQueryAllowed(query)).toBe(true)

        const rows = sync(query.executeSelectMany())

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        if (!ctx.realDbEnabled) expect(rows).toEqual(expected)
        else expect(rows).toEqual(expected)
    })

    test('allow-when-false-throws-when-building', async () => {
        // `allowWhen(false, ...)` blocks the column. The introspection
        // walker reports the query as disallowed (non-destructive,
        // no throw); the throw fires when `.query()` actually runs
        // inside `executeSelectMany`.
        const query = ctx.conn.selectFrom(tIssue).select({ id: tIssue.id.allowWhen(false, 'id column disabled') })

        expect(isQueryAllowed(query)).toBe(false)

        let thrown: unknown
        try {
            sync(query.executeSelectMany())
        } catch (e) {
            thrown = e
        }
        expect(thrown).toBeInstanceOf(Error)
        expect((thrown as Error).message).toContain('id column disabled')
        // The string-error path produces a TsSqlError whose errorReason is the
        // dedicated `DISALLOWED` code (distinct from `DISALLOWED_BY_QUERY_RULE`),
        // with `functionName` naming the gate that fired.
        const reason = thrown instanceof TsSqlError ? thrown.errorReason : undefined
        expect(reason?.reason).toBe('DISALLOWED')
        expect(reason?.reason === 'DISALLOWED' ? reason.functionName : undefined).toBe('allowWhen')
    })

    test('disallow-when-false-emits-sql-transparently', async () => {
        // `disallowWhen(false, ...)` — twin of allowWhen(true): the
        // gate inverts the condition. With `false`, the SQL builds
        // and the introspection walker reports the query as allowed.
        const expected = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]
        ctx.mockNext(expected)

        const query = ctx.conn
            .selectFrom(tIssue)
            .select({ id: tIssue.id.disallowWhen(false, 'never blocked') })
            .orderBy('id')

        expect(isQueryAllowed(query)).toBe(true)

        const rows = sync(query.executeSelectMany())

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        if (!ctx.realDbEnabled) expect(rows).toEqual(expected)
        else expect(rows).toEqual(expected)
    })

    test('disallow-when-true-throws-when-building', async () => {
        // `disallowWhen(true, ...)` blocks. Inverse of allowWhen(false).
        const query = ctx.conn.selectFrom(tIssue).select({ id: tIssue.id.disallowWhen(true, 'feature flag blocks reads') })

        expect(isQueryAllowed(query)).toBe(false)

        let thrown: unknown
        try {
            sync(query.executeSelectMany())
        } catch (e) {
            thrown = e
        }
        expect(thrown).toBeInstanceOf(Error)
        expect((thrown as Error).message).toContain('feature flag blocks reads')
        // Same `DISALLOWED` reason, but `functionName` reflects the inverse gate.
        const reason = thrown instanceof TsSqlError ? thrown.errorReason : undefined
        expect(reason?.reason).toBe('DISALLOWED')
        expect(reason?.reason === 'DISALLOWED' ? reason.functionName : undefined).toBe('disallowWhen')
    })

    test('allow-when-on-where-condition-fires-on-build', async () => {
        // Gate a WHERE-clause value source. The condition value lives
        // on the RHS of `equals`; gating wraps the equals result.
        // `false` blocks the where expression from rendering — the
        // build throws when the condition is appended.
        const query = ctx.conn.selectFrom(tIssue).where(tIssue.status.equals('open').allowWhen(false, 'where-gate blocks query')).select({ id: tIssue.id })

        expect(isQueryAllowed(query)).toBe(false)

        let thrown: unknown
        try {
            sync(query.executeSelectMany())
        } catch (e) {
            thrown = e
        }
        expect(thrown).toBeInstanceOf(Error)
        expect((thrown as Error).message).toContain('where-gate blocks query')
    })

    test('allow-when-over-a-boolean-column-negated-in-the-where', async () => {
        // A boolean column guarded by `allowWhen(true, ...)` and negated in the where is written as the column alone
        // would be. Seed billable: worklog 1 TRUE, 2 FALSE, 3 NULL; only 2 matches (NOT NULL is NULL).
        const expected = [{ id: 2 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.billable.allowWhen(true, 'billable disabled').negate())
                .select({ id: tIssueWorklog.id })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue_worklog where not billable order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ id: number }>>>()
        expect(result).toEqual(expected)
    })

    test('allow-when-over-a-custom-boolean-column-in-the-where', async () => {
        // A boolean stored as 1/0 by a CustomBooleanTypeAdapter, guarded by `allowWhen(true, ...)`, is written in the
        // where as the column alone would be. Seed: invoiced 1, 0, 1 and billable TRUE, FALSE, NULL; only 1 matches.
        const expected = [{ id: 1 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.invoiced.allowWhen(true, 'invoiced disabled').and(tIssueWorklog.billable.isNotNull()))
                .select({ id: tIssueWorklog.id })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue_worklog where invoiced = 1 and billable is not null order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ id: number }>>>()
        expect(result).toEqual(expected)
        // The same query with the column alone writes the same SQL
        const sqlWithAllowWhen = ctx.lastSql
        ctx.mockNext(expected)
        sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.invoiced.and(tIssueWorklog.billable.isNotNull()))
                .select({ id: tIssueWorklog.id })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toBe(sqlWithAllowWhen)
    })

    test('allow-when-over-a-custom-boolean-column-in-a-case-when-of-a-fragment', async () => {
        // A boolean stored as 'A'/'R' by a CustomBooleanTypeAdapter, guarded by `allowWhen(true, ...)`, as the
        // condition of a case when written in a fragment. Seed approved: 'A', 'R', NULL; only 1 is 1.
        const expected = [
            { id: 1, approvedFlag: 1 },
            { id: 2, approvedFlag: 0 },
            { id: 3, approvedFlag: 0 },
        ]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .select({
                    id: tIssueWorklog.id,
                    approvedFlag: ctx.conn.fragmentWithType('int', 'required')
                        .sql`case when ${tIssueWorklog.approved.allowWhen(true, 'approved disabled')} then 1 else 0 end`,
                })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, case when (approved = 'A') then 1 else 0 end as approvedFlag from issue_worklog order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ id: number; approvedFlag: number }>>>()
        expect(result).toEqual(expected)
    })

    test('allow-when-accepts-error-object-and-rethrows-it-verbatim', async () => {
        // When the caller passes an `Error` instance instead of a
        // string, the gate stores it verbatim and rethrows the exact
        // object — useful for callers that already raise a typed
        // application error elsewhere.
        const customError = new Error('app-level: caller is not authorised')
        const query = ctx.conn.selectFrom(tIssue).select({ id: tIssue.id.allowWhen(false, customError) })

        expect(isQueryAllowed(query)).toBe(false)

        let thrown: unknown
        try {
            sync(query.executeSelectMany())
        } catch (e) {
            thrown = e
        }
        expect(thrown).toBe(customError)
    })

    test('disallow-when-accepts-error-object-and-rethrows-it-verbatim', async () => {
        // The `disallowWhen` twin of the test above: the inverted gate
        // takes the same `Error`-instance overload, stores the caller's
        // object verbatim rather than minting a `TsSqlError`, and
        // rethrows that exact instance.
        const customError = new Error('app-level: title is redacted for this caller')
        const query = ctx.conn.selectFrom(tIssue).select({ title: tIssue.title.disallowWhen(true, customError) })

        expect(isQueryAllowed(query)).toBe(false)

        let thrown: unknown
        try {
            sync(query.executeSelectMany())
        } catch (e) {
            thrown = e
        }
        expect(thrown).toBe(customError)
    })

    test('allow-when-false-inside-nested-object-is-disallowed-and-throws', async () => {
        // The nested-projection analogue of the flat gate above: a disallowed
        // `allowWhen` column inside a nested `meta` object. The introspection
        // walker must RECURSE into the nested projection object to find the gate —
        // the flat sibling only gates a top-level column, so the walker's
        // nested-object recursion was never exercised on a disallowed column.
        // `isQueryAllowed` therefore reports false (walking the nested object);
        // building/executing then throws DISALLOWED.
        const query = ctx.conn.selectFrom(tIssue).select({ meta: { id: tIssue.id.allowWhen(false, 'id column disabled') } })

        expect(isQueryAllowed(query)).toBe(false)

        let thrown: unknown
        try {
            sync(query.executeSelectMany())
        } catch (e) {
            thrown = e
        }
        expect(thrown).toBeInstanceOf(Error)
        expect((thrown as Error).message).toContain('id column disabled')
        const reason = thrown instanceof TsSqlError ? thrown.errorReason : undefined
        expect(reason?.reason).toBe('DISALLOWED')
        expect(reason?.reason === 'DISALLOWED' ? reason.functionName : undefined).toBe('allowWhen')
    })
})
