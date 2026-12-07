// Conditions of the `having`:
//   1. a condition combined with `and` / `or` inside one `having`.
//   2. a condition built in a variable with `dynamicHavingExpressionUsing`
//      and given to the `having`.
//   3. that condition left empty: the `having` keyword is left out.
//   4. several `having` calls, joined with `and`.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssue } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { sync } from '#ts-sql-query'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('having-condition-combined-with-and-then-or', async () => {
        // `having(c1.and(c2).or(c3))` renders `(c1 and c2) or c3`.
        // Per status group: closed→count 1 (max priority 2), in_progress→1
        // (max 1), open→2 (max 3). (count>0 AND count<10) is true for all
        // three, so every group survives; ordered by status.
        const expected = [
            { status: 'closed', total: 1 },
            { status: 'in_progress', total: 1 },
            { status: 'open', total: 2 },
        ]
        ctx.mockNext(expected)

        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    total: ctx.conn.count(tIssue.id),
                })
                .groupBy('status')
                .having(ctx.conn.count(tIssue.id).greaterThan(0).and(ctx.conn.count(tIssue.id).lessThan(10)).or(ctx.conn.max(tIssue.priority).equals(3)))
                .orderBy('status')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select status as status, count(id) as total from issue group by status having (count(id) > ?1 and count(id) < ?2) or max(priority) = ?3 order by status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            10,
            3,
          ]
        `)
        assertType<Exact<typeof result, Array<{ status: string; total: number }>>>()
        expect(result).toEqual(expected)
    })

    test('dynamic-having-expression-with-and-emits-having-clause', async () => {
        // The having condition is built in a variable with
        // `dynamicHavingExpressionUsing`; one `and` gives the bare condition.
        // Only the open status group has count > 1.
        const expected = [{ status: 'open', total: 2 }]
        let havingCondition = ctx.conn.dynamicHavingExpressionUsing(tIssue)
        havingCondition = havingCondition.and(ctx.conn.count(tIssue.id).greaterThan(1))
        ctx.mockNext(expected)

        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    total: ctx.conn.count(tIssue.id),
                })
                .groupBy('status')
                .having(havingCondition)
                .orderBy('status')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select status as status, count(id) as total from issue group by status having count(id) > ?1 order by status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ status: string; total: number }>>>()
        if (!ctx.realDbEnabled) expect(result).toEqual(expected)
        else expect(result).toEqual(expected)
    })

    test('dynamic-having-expression-with-no-conditions-emits-no-having-clause', async () => {
        // A having condition built with `dynamicHavingExpressionUsing` that
        // receives no `and` or `or` is empty, so the `having` keyword is left
        // out and every status group comes back.
        const havingCondition = ctx.conn.dynamicHavingExpressionUsing(tIssue)
        const expected = [
            { status: 'closed', total: 1 },
            { status: 'in_progress', total: 1 },
            { status: 'open', total: 2 },
        ]
        ctx.mockNext(expected)

        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    total: ctx.conn.count(tIssue.id),
                })
                .groupBy('status')
                .having(havingCondition)
                .orderBy('status')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select status as status, count(id) as total from issue group by status order by status"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ status: string; total: number }>>>()
        if (!ctx.realDbEnabled) expect(result).toEqual(expected)
        else expect(result).toEqual(expected)
    })

    test('dynamic-having-expression-with-or-emits-having-clause', async () => {
        // The having condition is built in a variable with
        // `dynamicHavingExpressionUsing`; a first `or` on the empty condition
        // gives the bare condition. Only the open status group has count > 1.
        const expected = [{ status: 'open', total: 2 }]
        let havingCondition = ctx.conn.dynamicHavingExpressionUsing(tIssue)
        havingCondition = havingCondition.or(ctx.conn.count(tIssue.id).greaterThan(1))
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .select({ status: tIssue.status, total: ctx.conn.count(tIssue.id) })
                .groupBy('status')
                .having(havingCondition)
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select status as status, count(id) as total from issue group by status having count(id) > ?1 order by status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ status: string; total: number }>>>()
        expect(result).toEqual(expected)
    })

    test('group-by-having-then-select-one-column', async () => {
        // `groupBy(vs).having(cond)` chained BEFORE `selectOneColumn(...)` — the form where
        // the select clause comes last. Per status group the count is closed→1, in_progress→1,
        // open→2; `having(count > 1)` keeps only the open group, so the single scalar column
        // (the group count) comes back as [2].
        const expected = [2]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .groupBy(tIssue.status)
                .having(ctx.conn.count(tIssue.id).greaterThan(1))
                .selectOneColumn(ctx.conn.count(tIssue.id))
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select count(id) as result from issue group by status having count(id) > ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<number>>>()
        expect(result).toEqual(expected)
    })

    test('group-by-having-then-select-count-all', async () => {
        // `groupBy(vs).having(cond)` chained BEFORE `selectCountAll()` (select clause last),
        // which projects the per-group `count(*)`. `having(count(id) > 1)` keeps only the open
        // status group (2 issues), so its `count(*)` row is [2].
        const expected = [2]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn.selectFrom(tIssue).groupBy(tIssue.status).having(ctx.conn.count(tIssue.id).greaterThan(1)).selectCountAll().executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select count(*) as result from issue group by status having count(id) > ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<number>>>()
        expect(result).toEqual(expected)
    })

    test('having-with-aggregate-arithmetic-expression', async () => {
        // A HAVING predicate built from an aggregate ARITHMETIC EXPRESSION:
        // `having(count(id).multiply(2).greaterThan(6))` — i.e. keep groups
        // whose doubled row count exceeds 6 (count > 3). Grouping the four
        // issues by project gives counts project 1 → 2, project 2 → 1,
        // project 3 → 1; the largest doubled count is 4, so no group survives
        // and the result is empty. This still pins the aggregate-arithmetic
        // emission in HAVING and that the predicate genuinely filters (the
        // empty array is the true answer on a real DB too).
        const expected: Array<{ projectId: number; total: number }> = []
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .select({
                    projectId: tIssue.projectId,
                    total: ctx.conn.count(tIssue.id),
                })
                .groupBy('projectId')
                .having(ctx.conn.count(tIssue.id).multiply(2).greaterThan(6))
                .orderBy('projectId')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project_id as projectId, count(id) as total from issue group by project_id having (count(id) * ?1) > ?2 order by projectId"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
            6,
          ]
        `)
        assertType<Exact<typeof result, Array<{ projectId: number; total: number }>>>()
        expect(result).toEqual(expected)
    })
    test('having-over-sum-average-min-aggregates', async () => {
        // HAVING predicates over `sum` / `average` / `min` (only `count` / `max`
        // are exercised in a HAVING elsewhere). Grouping the four issues by
        // project, the priority stats are project 1 {2,1}: sum 3, avg 1.5,
        // min 1; project 2 {3}: sum 3, avg 3, min 3; project 3 {2}: sum 2,
        // avg 2, min 2. The three `having` calls join with `and`:
        // `sum >= 3 AND avg > 1.5 AND min >= 2` is satisfied only by project 2
        // (project 1 fails the avg bound, project 3 fails the sum bound), whose
        // group count is 1.
        const expected = [{ projectId: 2, total: 1 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .select({
                    projectId: tIssue.projectId,
                    total: ctx.conn.count(tIssue.id),
                })
                .groupBy('projectId')
                .having(ctx.conn.sum(tIssue.priority).greaterOrEqual(3))
                .having(ctx.conn.average(tIssue.priority).greaterThan(1.5))
                .having(ctx.conn.min(tIssue.priority).greaterOrEqual(2))
                .orderBy('projectId')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project_id as projectId, count(id) as total from issue group by project_id having sum(priority) >= ?1 and avg(cast(priority as real)) > ?2 and min(priority) >= ?3 order by projectId"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
            1.5,
            2,
          ]
        `)
        assertType<Exact<typeof result, Array<{ projectId: number; total: number }>>>()
        expect(result).toEqual(expected)
    })
    test('having-over-string-concat-aggregate', async () => {
        // A HAVING predicate over the `stringConcat` aggregate. Grouping the
        // four issues by project, the concatenated statuses are project 1
        // {open, in_progress}, project 2 {open}, project 3 {closed}. The
        // predicate `stringConcat(status).contains('open')` keeps projects 1
        // and 2 and drops project 3 ('closed' has no 'open' substring); the
        // containment test is order-independent, so the engine-defined
        // aggregation order does not affect the result. Group counts are
        // project 1 → 2, project 2 → 1.
        const expected = [
            { projectId: 1, total: 2 },
            { projectId: 2, total: 1 },
        ]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .select({
                    projectId: tIssue.projectId,
                    total: ctx.conn.count(tIssue.id),
                })
                .groupBy('projectId')
                .having(ctx.conn.stringConcat(tIssue.status).contains('open'))
                .orderBy('projectId')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project_id as projectId, count(id) as total from issue group by project_id having group_concat(status) like ('%' || ?1 || '%') escape '\\' order by projectId"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "open",
          ]
        `)
        assertType<Exact<typeof result, Array<{ projectId: number; total: number }>>>()
        expect(result).toEqual(expected)
    })

    test('having-on-a-table-column-named-like-a-column-of-the-select', async () => {
        // The having filters by the body of the issue, while the column of the select named
        // `body` is the title. Grouped by the id, only issues 2 and 4 have a body.
        const expected = [
            { id: 2, body: 'Redesign navbar' },
            { id: 4, body: 'Document /v2/users' },
        ]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .select({
                    id: tIssue.id,
                    body: tIssue.title,
                })
                .groupBy(tIssue.id)
                .having(tIssue.body.isNotNull())
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, title as body from issue group by id having body is not null order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ id: number; body: string }>>>()
        expect(result).toEqual(expected)
    })
})
