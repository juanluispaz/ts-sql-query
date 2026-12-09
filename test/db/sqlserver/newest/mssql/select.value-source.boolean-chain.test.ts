// Boolean composition on boolean value sources: `.and(other)` /
// `.or(other)` / `.negate()` called on a boolean value source (the result
// of `.equals(...)`, `.in(...)`, …). Each returns a new boolean value
// source that can go anywhere a condition goes (a `where`, an `on`, a
// `having`, `connection.exists(...)`, a column of the projection).
//
// The snapshots pin the parentheses each dialect writes.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssue, tIssueWorklog } from '../../domain/connection.js'
import { ctx } from './setup.js'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('boolean-and-method-combines-two-predicates', async () => {
        // `equals(...).and(greaterOrEqual(...))` builds a single
        // boolean value source — handed to `.where(...)` as one
        // argument. The emitted SQL pairs the two predicates under
        // `AND` (most dialects without outer parens since AND is the
        // top-level connective in this WHERE).
        const expected = [{ id: 3 }]
        ctx.mockNext(expected)
        const predicate = tIssue.status.equals('open').and(tIssue.priority.greaterOrEqual(3))
        const result = await ctx.conn.selectFrom(tIssue).where(predicate).select({ id: tIssue.id }).orderBy('id').executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where status = @0 and priority >= @1 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "open",
            3,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number }>>>()
        expect(result).toEqual(expected)
    })

    test('boolean-or-method-combines-two-predicates', async () => {
        // `equals(...).or(equals(...))` — single boolean value source
        // with two status values. The `OR` should appear without
        // outer parens at the top level of the WHERE.
        const expected = [{ id: 1 }, { id: 3 }, { id: 4 }]
        ctx.mockNext(expected)
        const predicate = tIssue.status.equals('open').or(tIssue.status.equals('closed'))
        const result = await ctx.conn.selectFrom(tIssue).where(predicate).select({ id: tIssue.id }).orderBy('id').executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where status = @0 or status = @1 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "open",
            "closed",
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number }>>>()
        expect(result).toEqual(expected)
    })

    test('boolean-and-of-or-parenthesises-inner-or', async () => {
        // Mixed: `(status='open' OR status='in_progress') AND priority < 3`.
        // The inner OR must be parenthesised in the SQL so the AND
        // doesn't bind tighter and change the semantics.
        const expected = [{ id: 1 }, { id: 2 }]
        ctx.mockNext(expected)
        const statusInWork = tIssue.status.equals('open').or(tIssue.status.equals('in_progress'))
        const predicate = statusInWork.and(tIssue.priority.lessThan(3))
        const result = await ctx.conn.selectFrom(tIssue).where(predicate).select({ id: tIssue.id }).orderBy('id').executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where (status = @0 or status = @1) and priority < @2 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "open",
            "in_progress",
            3,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number }>>>()
        expect(result).toEqual(expected)
    })

    test('boolean-or-of-and-parenthesises-inner-and', async () => {
        // Mixed: `status='open' OR (priority > 1 AND priority < 3)`.
        // The RIGHT operand of the OR is an AND, so `or` must parenthesise it
        // (the branch of an `and`). issue 1 (open) and 3 (open) match on the
        // left; issue 4 (closed, priority 2) matches on the right `(2 > 1 and
        // 2 < 3)`; issue 2 (priority 1) matches neither.
        const expected = [{ id: 1 }, { id: 3 }, { id: 4 }]
        ctx.mockNext(expected)
        const priorityMid = tIssue.priority.greaterThan(1).and(tIssue.priority.lessThan(3))
        const predicate = tIssue.status.equals('open').or(priorityMid)
        const result = await ctx.conn.selectFrom(tIssue).where(predicate).select({ id: tIssue.id }).orderBy('id').executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where status = @0 or (priority > @1 and priority < @2) order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "open",
            1,
            3,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number }>>>()
        expect(result).toEqual(expected)
    })
    test('boolean-chain-negate-wraps-in-not', async () => {
        // `.negate()` on a chained boolean expression wraps the whole
        // thing in `NOT (...)`. The snapshot proves the parens reach
        // around the entire AND/OR composition rather than only the
        // last operand.
        const expected = [{ id: 4 }]
        ctx.mockNext(expected)
        const inWorkPredicate = tIssue.status.equals('open').or(tIssue.status.equals('in_progress'))
        const result = await ctx.conn.selectFrom(tIssue).where(inWorkPredicate.negate()).select({ id: tIssue.id }).orderBy('id').executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where not (status = @0 or status = @1) order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "open",
            "in_progress",
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number }>>>()
        expect(result).toEqual(expected)
    })

    test('if-value-negate-only-when-ignore-when-stay-if-value', async () => {
        // negate / onlyWhen / ignoreWhen applied to an IfValueSource (from
        // `equalsIfValue`) return an IfValueSource again. The `let w`
        // reassignment is the type lock: a non-If return type would fail to
        // compile here. With a
        // present value the predicate fires: `not (priority = 1)` keeps the
        // priority != 1 rows (ids 1, 3, 4).
        const expected = [{ id: 1 }, { id: 3 }, { id: 4 }]
        ctx.mockNext(expected)
        let w = tIssue.priority.equalsIfValue(1)
        w = w.negate()
        w = w.onlyWhen(true)
        w = w.ignoreWhen(false)
        const result = await ctx.conn.selectFrom(tIssue).where(w).select({ id: tIssue.id }).orderBy('id').executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where not (priority = @0) order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number }>>>()
        expect(result).toEqual(expected)
    })

    test('if-value-or-if-value-stays-if-value', async () => {
        // `IfValueSource.or(IfValueSource)` keeps the result an IfValueSource.
        // `let w` pins the type. Both values present → `status = $1 or
        // status = $2` (open ids 1,3 + closed id 4).
        const expected = [{ id: 1 }, { id: 3 }, { id: 4 }]
        ctx.mockNext(expected)
        let w = tIssue.status.equalsIfValue('open')
        w = w.or(tIssue.status.equalsIfValue('closed'))
        const result = await ctx.conn.selectFrom(tIssue).where(w).select({ id: tIssue.id }).orderBy('id').executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where status = @0 or status = @1 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "open",
            "closed",
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number }>>>()
        expect(result).toEqual(expected)
    })

    test('if-value-and-if-value-stays-if-value', async () => {
        // `IfValueSource.and(IfValueSource)` keeps the result an IfValueSource.
        // Both values present → `status = $1 and priority >= $2` (the AND path:
        // distinct operator + no parenthesisation vs the `or` case). open issues
        // are 1 (priority 2) and 3 (priority 3); the priority >= 3 arm keeps only
        // issue 3.
        const expected = [{ id: 3 }]
        ctx.mockNext(expected)
        let w = tIssue.status.equalsIfValue('open')
        w = w.and(tIssue.priority.greaterOrEqualIfValue(3))
        const result = await ctx.conn.selectFrom(tIssue).where(w).select({ id: tIssue.id }).orderBy('id').executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where status = @0 and priority >= @1 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "open",
            3,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number }>>>()
        expect(result).toEqual(expected)
    })

    test('if-value-and-or-both-no-value-elide-the-where', async () => {
        // When BOTH operands of `IfValue.and/or(IfValue)` carry no value, the
        // whole predicate elides — the WHERE clause is dropped. Both `.and` and
        // `.or` collapse to no-clause → every row.
        const noStatus: string | undefined = undefined
        const noPriority: number | undefined = undefined

        const expectedAnd = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]
        ctx.mockNext(expectedAnd)
        const andRows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.status.equalsIfValue(noStatus).and(tIssue.priority.equalsIfValue(noPriority)))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof andRows, Array<{ id: number }>>>()
        expect(andRows).toEqual(expectedAnd)

        const expectedOr = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]
        ctx.mockNext(expectedOr)
        const orRows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.status.equalsIfValue(noStatus).or(tIssue.priority.equalsIfValue(noPriority)))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        expect(orRows).toEqual(expectedOr)
    })

    test('if-value-and-boolean-literal-collapses-to-boolean', async () => {
        // `IfValueSource.and/or(boolean literal)` collapses to a
        // boolean value source. Projecting the result as a column is the type
        // lock: an IfValueSource is NOT projectable, so this only compiles
        // because the collapse produced a Boolean. issue 1 priority 2 →
        // `(priority = 2) and true` → true.
        const expected = [{ id: 1, flag: true }]
        ctx.mockNext(expected)
        const result = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .select({ id: tIssue.id, flag: tIssue.priority.equalsIfValue(2).and(true) })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, cast(case when priority = @0 and (@1 = 1) then 1 else 0 end as bit) as flag from issue where id = @2"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
            true,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; flag: boolean }>>>()
        expect(result).toEqual(expected)
    })

    test('if-value-value-when-no-value-if-value-stays-if-value', async () => {
        // `IfValueSource.valueWhenNoValue(IfValueSource)` stays an IfValueSource.
        // The receiver carries no value (`equalsIfValue(undefined)`), so the
        // fallback IfValue (`priority = 2`, which HAS a value) is what reaches
        // the WHERE → ids 1 and 4. `let w` pins the stays-If type.
        const expected = [{ id: 1 }, { id: 4 }]
        ctx.mockNext(expected)
        const noStatus: string | undefined = undefined
        let w = tIssue.status.equalsIfValue(noStatus)
        w = w.valueWhenNoValue(tIssue.priority.equalsIfValue(2))
        const result = await ctx.conn.selectFrom(tIssue).where(w).select({ id: tIssue.id }).orderBy('id').executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where priority = @0 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number }>>>()
        expect(result).toEqual(expected)
    })

    test('if-value-or-boolean-literal-collapses-to-boolean', async () => {
        // `IfValueSource.or(boolean literal)` collapses to a boolean value source.
        // Projecting the result is the type lock (an IfValueSource is not
        // projectable). issue 1 priority 2 → `(priority = 2) or false` → true.
        const expected = [{ id: 1, flag: true }]
        ctx.mockNext(expected)
        const result = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .select({ id: tIssue.id, flag: tIssue.priority.equalsIfValue(2).or(false) })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, cast(case when priority = @0 or (@1 = 1) then 1 else 0 end as bit) as flag from issue where id = @2"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
            false,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; flag: boolean }>>>()
        expect(result).toEqual(expected)
    })

    test('if-value-and-if-value-left-elides', async () => {
        // `IfValue.and(IfValue)` where the LEFT operand carries no value
        // (`equalsIfValue(undefined)`) and the right one does: the `and`
        // renders only the surviving right predicate (the `!sql` / left-empty
        // branch). Result is `priority >= $1` alone → issue 3 (priority 3).
        const expected = [{ id: 3 }]
        ctx.mockNext(expected)
        const noStatus: string | undefined = undefined
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.status.equalsIfValue(noStatus).and(tIssue.priority.greaterOrEqualIfValue(3)))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where priority >= @0 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('if-value-and-if-value-right-elides', async () => {
        // `IfValue.and(IfValue)` where the RIGHT operand carries no value
        // (`equalsIfValue(undefined)`) and the left one does: the combined predicate
        // renders only the surviving left predicate. Result is `priority >= $1` alone
        // → issue 3 (priority 3).
        const expected = [{ id: 3 }]
        ctx.mockNext(expected)
        const noStatus: string | undefined = undefined
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.priority.greaterOrEqualIfValue(3).and(tIssue.status.equalsIfValue(noStatus)))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where priority >= @0 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('if-value-or-if-value-single-elides', async () => {
        // `IfValue.or(IfValue)` with exactly ONE operand eliding — both the
        // left-empty (`!sql`) and right-empty (`!sql2`) branches of `or`. Either
        // way the surviving `priority < $1` predicate stands alone (OR of nothing
        // is the operand itself). priority < 2 keeps issue 2 (priority 1).
        const noStatus: string | undefined = undefined

        const expectedLeft = [{ id: 2 }]
        ctx.mockNext(expectedLeft)
        const leftRows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.status.equalsIfValue(noStatus).or(tIssue.priority.lessThanIfValue(2)))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where priority < @0 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        assertType<Exact<typeof leftRows, Array<{ id: number }>>>()
        expect(leftRows).toEqual(expectedLeft)

        const expectedRight = [{ id: 2 }]
        ctx.mockNext(expectedRight)
        const rightRows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.priority.lessThanIfValue(2).or(tIssue.status.equalsIfValue(noStatus)))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where priority < @0 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        expect(rightRows).toEqual(expectedRight)
    })

    // `.isNull()` / `.isNotNull()` are declared for the nullable data types, which
    // include the boolean, so they are callable on the boolean a
    // comparison produces — not just on a column. Whether the comparison can
    // itself be null decides the shape: a comparison between two required
    // operands never is, while one whose operand is an optional column can be.
    // Scenario: a report that wants "we could not tell" as its own bucket.

    test('is-null-on-a-comparison-between-required-operands', async () => {
        // title is a required column, so `title = <literal>` is never null:
        // the bucket is always empty.
        const expected: Array<{ id: number }> = []
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.title.equals('Redesign navbar').isNull())
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where (0=1) order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('is-not-null-on-a-comparison-between-required-operands', async () => {
        // The complement of the test above: every row is decidable.
        const expected = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.title.equals('Redesign navbar').isNotNull())
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where (1=1) order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('is-null-on-a-comparison-with-an-optional-operand', async () => {
        // assigneeId is optional and null on issue 3, so the comparison is
        // null exactly there: the "unassigned, so undecidable" bucket.
        const expected = [{ id: 3 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn.selectFrom(tIssue).where(tIssue.assigneeId.equals(2).isNull()).select({ id: tIssue.id }).orderBy('id').executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id from issue where (case when assignee_id = @0 then 0 when not (assignee_id = @1) then 0 else 1 end = 1) order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
            2,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('is-not-null-on-a-comparison-with-an-optional-operand', async () => {
        const expected = [{ id: 1 }, { id: 2 }, { id: 4 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.assigneeId.equals(2).isNotNull())
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id from issue where (case when assignee_id = @0 then 1 when not (assignee_id = @1) then 1 else 0 end = 1) order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
            2,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('an-operand-that-is-a-predicate-or-a-wrapped-operation-keeps-its-precedence', async () => {
        // Worklogs 1 and 2: invoiced true and false, 90 minutes and none, a cost of 100 cents, worked on Monday 4 and
        // Tuesday 5 of March 2024. Each operand is a whole value: `minutes is null` compared with invoiced, not
        // `(invoiced = minutes) is null`; the cube root of 27 divides 54, giving 18; the day of the week times 10;
        // the id plus one, kept by allowWhen or asOptional, times 2 and times the id
        const expected = [
            { id: 1, isNullEq: false, betweenEq: true, inEq: true, ifValueEq: false, cbrtDiv: 18, dayTimesTen: 10, allowedTimesTwo: 4, optionalTimesId: 2 },
            { id: 2, isNullEq: false, betweenEq: false, inEq: false, ifValueEq: true, cbrtDiv: 18, dayTimesTen: 20, allowedTimesTwo: 6, optionalTimesId: 6 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const worklog = tIssueWorklog
        const rows = await connection
            .selectFrom(worklog)
            .where(worklog.id.in([1, 2]))
            .select({
                id: worklog.id,
                isNullEq: worklog.invoiced.equals(worklog.minutes.isNull()),
                betweenEq: worklog.invoiced.equals(worklog.costCents.between(50, 150)),
                inEq: worklog.invoiced.equals(worklog.costCents.in([100])),
                ifValueEq: worklog.invoiced.equals(worklog.costCents.greaterThanIfValue(150).trueWhenNoValue()),
                cbrtDiv: connection.const(54, 'double').divide(connection.const(27, 'double').cbrt()).round(),
                dayTimesTen: worklog.workDate.getDay().multiply(10),
                allowedTimesTwo: worklog.id.add(1).allowWhen(true, 'allowed').multiply(2),
                optionalTimesId: worklog.id.multiply(worklog.id.add(1).asOptional()),
            })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, cast(case when cast(case when invoiced = 1 then 1 else 0 end as bit) = cast(case when minutes is null then 1 else 0 end as bit) then 1 else 0 end as bit) as isNullEq, cast(case when cast(case when invoiced = 1 then 1 else 0 end as bit) = cast(case when cost_cents between @0 and @1 then 1 else 0 end as bit) then 1 else 0 end as bit) as betweenEq, cast(case when cast(case when invoiced = 1 then 1 else 0 end as bit) = cast(case when cost_cents in (@2) then 1 else 0 end as bit) then 1 else 0 end as bit) as inEq, cast(case when cast(case when invoiced = 1 then 1 else 0 end as bit) = cast(case when cost_cents > @3 then 1 else 0 end as bit) then 1 else 0 end as bit) as ifValueEq, round(@4 / (sign(@5) * power(cast(abs(@6) as float), 1.0e0 / 3.0e0)), 0) as cbrtDiv, ((datepart(weekday, work_date) + @@datefirst - 1) % 7) * @7 as dayTimesTen, (id + @8) * @9 as allowedTimesTwo, id * (id + @10) as optionalTimesId from issue_worklog where id in (@11, @12) order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            50,
            150,
            100,
            150,
            54,
            27,
            27,
            10,
            1,
            2,
            1,
            1,
            2,
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    id: number
                    isNullEq: boolean
                    betweenEq: boolean
                    inEq: boolean
                    ifValueEq: boolean
                    cbrtDiv: number
                    dayTimesTen: number
                    allowedTimesTwo: number
                    optionalTimesId?: number
                }>
            >
        >()
        expect(rows).toEqual(expected)
    })
})
