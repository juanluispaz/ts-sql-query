// Coverage of the three FragmentFunction factories exposed
// via the protected `buildFragmentWithArgs`, `buildFragmentWithArgsIfValue`
// and `buildFragmentWithMaybeOptionalArgs` builders. Each returns a
// dispatcher `(...args) => AnyValueSource` whose body lives
//
// The three dispatchers expose different branches:
//   - `FragmentFunctionBuilder.as` — coerces literal args via
//     `SqlOperationConstValueSource`; passes `ValueSource` args
//     through unchanged.
//   - `FragmentFunctionBuilderIfValue.as` — same, plus the
//     value+optional + the check of a value that puts the neutral
//     boolean in place of the whole fragment when the arg is
//     present but not a value. The neutral keeps the
//     optional type of the boolean the fragment builds.
//   - `FragmentFunctionBuilderMaybeOptional.as` — coerces args while
//     tracking the merged `optionalType` (via `mergeOptional`
//     and stamps the merged value on the result.
//
// The factories are `protected` on the connection so the canonical
// way to expose them — see [docs/queries/sql-fragments.md](../../../../../docs/queries/sql-fragments.md)
// — is to declare them as fields on the application's connection
// subclass. The shared
// [`DBConnection`](../../domain/connection.ts) carries `intLeftShift`,
// `intEqualsIfValue` and `intPlus` for exactly that purpose, so the
// test uses `ctx.conn.intLeftShift(...)` directly with no extra
// scaffolding.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssue, tIssueWorklog, tProjectRelease, tAppUser } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { sync } from '#ts-sql-query'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('build-fragment-with-args-coerces-int-literals', async () => {
        // Both args are literal numbers → both coerce to
        // SqlOperationConstValueSource. SQL must contain bound
        // placeholders for each.
        ctx.mockNext([{ r: 20 }])
        const rows = sync(
            ctx.conn
                .selectFromNoTable()
                .select({ r: ctx.conn.intLeftShift(5, 2) })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 << ?2 as r"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            5,
            2,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ r: number }>>>()
        if (!ctx.realDbEnabled) expect(rows).toEqual([{ r: 20 }])
        else expect(rows[0]!.r).toBe(20)
    })

    test('build-fragment-with-args-passes-value-source-through', async () => {
        // ValueSource args bypass coercion. `ctx.conn.const(...)`
        // returns a ValueSource → it lands in `impl` unchanged.
        ctx.mockNext([{ r: 16 }])
        const rows = sync(
            ctx.conn
                .selectFromNoTable()
                .select({ r: ctx.conn.intLeftShift(ctx.conn.const(4, 'int'), ctx.conn.const(2, 'int')) })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 << ?2 as r"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            4,
            2,
          ]
        `)
        if (!ctx.realDbEnabled) expect(rows).toEqual([{ r: 16 }])
        else expect(rows[0]!.r).toBe(16)
    })

    test('build-fragment-with-args-if-value-emits-when-value-present', async () => {
        // First arg literal 1 (required → coerce). Second arg is
        // valueArg+optional → `2` is a value → coerce and
        // dispatch normally. The fragment is used in WHERE which is
        // the canonical surface for IfValue fragments.
        ctx.mockNext([{ x: 1 }])
        sync(
            ctx.conn
                .selectFromNoTable()
                .select({ x: ctx.conn.const(1, 'int') })
                .where(ctx.conn.intEqualsIfValue(1, 2))
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 as x where ?2 = ?3"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            1,
            2,
          ]
        `)
    })

    test('build-fragment-with-args-if-value-short-circuits-noop-on-undefined', async () => {
        // First arg literal 1 (required). Second arg is `undefined`
        // — `undefined` is no value → the dispatcher
        // returns the neutral boolean in place of the fragment.
        // Used in WHERE it drops the
        // entire clause from the emitted SQL. The plain SELECT that
        // remains is valid in every dialect, so this test runs in
        // both mock and real modes.
        ctx.mockNext([{ x: 1 }])
        sync(
            ctx.conn
                .selectFromNoTable()
                .select({ x: ctx.conn.const(1, 'int') })
                .where(ctx.conn.intEqualsIfValue(1, undefined))
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 as x"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
    })

    test('build-fragment-with-maybe-optional-args-coerces-and-merges-optional', async () => {
        // Both args are present literals → each coerces to `required`.
        // The result inherits the merged `optionalType = required`.
        // The snapshot pins the emission.
        ctx.mockNext([{ r: 7 }])
        const rows = sync(
            ctx.conn
                .selectFromNoTable()
                .select({ r: ctx.conn.intPlus(3, 4) })
                .executeSelectMany(),
        )
        // both args present → CombinedOptionalityOfUnion collapses to required.
        assertType<Exact<typeof rows, Array<{ r: number }>>>()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 + ?2 as r"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
            4,
          ]
        `)
        // 3 + 4 = 7 on the real engine and the primed mock alike.
        expect(rows).toEqual([{ r: 7 }])
    })

    test('build-fragment-with-maybe-optional-args-tracks-optional-on-undefined', async () => {
        // Passing `undefined` to an optional arg makes
        // `undefined` is no value → that arg's argOptionalType is
        // marked `optional`. The result inherits `mergeOptional`'s
        // computation over both args.
        ctx.mockNext([{ r: null }])
        const rows = sync(
            ctx.conn
                .selectFromNoTable()
                .select({ r: ctx.conn.intPlus(undefined, 5) })
                .executeSelectMany(),
        )
        // one arg undefined → CombinedOptionalityOfUnion degrades to optional.
        assertType<Exact<typeof rows, Array<{ r?: number }>>>()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 + ?2 as r"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            null,
            5,
          ]
        `)
        // result projection is shaped by the merged optionalType — if
        // it stayed `required`, projecting null would have thrown
        // MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE. Reaching this
        // point means the merge correctly degraded to optional. On the
        // real engine `NULL + 5` is NULL, which the optional projector
        // surfaces as undefined/null; the row still exists either way.
        expect(rows).toHaveLength(1)
        expect(rows[0]!.r ?? null).toBeNull()
    })

    test('build-fragment-with-maybe-optional-args-reads-optional-from-value-source-argument', async () => {
        // the maybe-optional result optionality can come from a VALUE-SOURCE
        // argument's optionalType, not only from a present/absent literal.
        // `conn.const(3,'int')` is required, `tIssue.assigneeId` is optional →
        // CombinedOptionalityOfUnion yields an optional result. Row id=1 has
        // assignee_id=1, so r = 3 + 1 = 4.
        const expected = [{ r: 4 }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({ r: ctx.conn.intPlus(ctx.conn.const(3, 'int'), tIssue.assigneeId) })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 + assignee_id as r from issue where id = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ r?: number }>>>()
        expect(rows).toEqual(expected)
    })
    test('build-fragment-with-maybe-optional-args-reads-optional-from-value-source-after-plain-arg', async () => {
        // Regression for the `[value-source, plain-value, value-source]` argument
        // shape: the third arg's optionalType must still reach the merged result.
        // `conn.const('x','string')` is required, `'b'` is a plain literal, and
        // `tIssue.body` is optional -> the merged optionalType is optional, so the
        // result column is `r?: string`. `coalesce('x', ...)` = 'x'.
        const expected = [{ r: 'x' }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({ r: ctx.conn.coalesce3(ctx.conn.const('x', 'string'), 'b', tIssue.body) })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select coalesce(?1, ?2, body) as r from issue where id = ?3"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "x",
            "b",
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ r?: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('build-fragment-with-maybe-optional-args-keeps-required-with-no-optional-value-source-after-plain-arg', async () => {
        // Control for the regression above: `[value-source-required, plain-value,
        // value-source-required]` has no optional arg, so the result stays
        // required (`r: string`). Proves the fix is not "always optional".
        const expected = [{ r: 'x' }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({ r: ctx.conn.coalesce3(ctx.conn.const('x', 'string'), 'b', tIssue.title) })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select coalesce(?1, ?2, title) as r from issue where id = ?3"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "x",
            "b",
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ r: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('build-fragment-with-args-takes-a-required-column-of-a-left-join', async () => {
        // The id of the assignee is required in app_user and reached with a left join: a required argument takes it, and
        // the result is optional, as assignee.id.add(1) is; issue 3 has no assignee. Inside the object of the assignee,
        // both stay required, and the object is absent for issue 3.
        const assignee = tAppUser.forUseInLeftJoinAs('assignee')
        const expected = [
            { id: 1, shifted: 2, operation: 2, assignee: { id: 1, shifted: 2 } },
            { id: 2, shifted: 4, operation: 3, assignee: { id: 2, shifted: 4 } },
            { id: 3 },
            { id: 4, shifted: 6, operation: 4, assignee: { id: 3, shifted: 6 } },
        ]
        ctx.mockNext([
            { id: 1, shifted: 2, operation: 2, 'assignee.id': 1, 'assignee.shifted': 2 },
            { id: 2, shifted: 4, operation: 3, 'assignee.id': 2, 'assignee.shifted': 4 },
            { id: 3, shifted: null, operation: null, 'assignee.id': null, 'assignee.shifted': null },
            { id: 4, shifted: 6, operation: 4, 'assignee.id': 3, 'assignee.shifted': 6 },
        ])
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .leftJoin(assignee)
                .on(assignee.id.equals(tIssue.assigneeId))
                .select({
                    id: tIssue.id,
                    shifted: ctx.conn.intLeftShift(assignee.id, 1),
                    operation: assignee.id.add(1),
                    assignee: { id: assignee.id, shifted: ctx.conn.intLeftShift(assignee.id, 1) },
                })
                .orderBy('id')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as id, assignee.id << ?1 as shifted, assignee.id + ?2 as operation, assignee.id as "assignee.id", assignee.id << ?3 as "assignee.shifted" from issue left join app_user as assignee on assignee.id = issue.assignee_id order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            1,
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; shifted?: number; operation?: number; assignee?: { id: number; shifted: number } }>>>()
        expect(rows).toEqual(expected)
    })

    test('build-fragment-with-args-if-value-takes-a-required-column-of-a-left-join', async () => {
        // The condition over the id of the assignee, reached with a left join, keeps the issue assigned to user 2
        ctx.mockNext([{ id: 2 }])
        const assignee = tAppUser.forUseInLeftJoinAs('assignee')
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .leftJoin(assignee)
                .on(assignee.id.equals(tIssue.assigneeId))
                .where(ctx.conn.intEqualsIfValue(assignee.id, 2))
                .select({ id: tIssue.id })
                .orderBy('id')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as id from issue left join app_user as assignee on assignee.id = issue.assignee_id where assignee.id = ?1 order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual([{ id: 2 }])
    })

    test('build-aggregate-fragment-with-args-gives-what-it-declares-over-a-left-join', async () => {
        // The count of the assignees of each issue, reached with a left join, is required, as the count of the library is:
        // issue 3 has no assignee and counts 0
        const assignee = tAppUser.forUseInLeftJoinAs('assignee')
        const expected = [
            { id: 1, assigned: 1, counted: 1 },
            { id: 2, assigned: 1, counted: 1 },
            { id: 3, assigned: 0, counted: 0 },
            { id: 4, assigned: 1, counted: 1 },
        ]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .leftJoin(assignee)
                .on(assignee.id.equals(tIssue.assigneeId))
                .select({
                    id: tIssue.id,
                    assigned: ctx.conn.aggCountColumn(assignee.id),
                    counted: ctx.conn.count(assignee.id),
                })
                .groupBy('id')
                .orderBy('id')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as id, count(assignee.id) as assigned, count(assignee.id) as counted from issue left join app_user as assignee on assignee.id = issue.assignee_id group by issue.id order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ id: number; assigned: number; counted: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('build-aggregate-fragment-with-maybe-optional-args-declared-optional-is-optional-over-no-rows', async () => {
        // The max of the priority, a required column, over no issue is null: the fragment declares it optional and it
        // stays optional with a required argument, as the max of the library is
        ctx.mockNext({ highest: null, libraryHighest: null })
        const row = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(-1))
                .select({
                    highest: ctx.conn.aggMaxColumnOptional(tIssue.priority),
                    libraryHighest: ctx.conn.max(tIssue.priority),
                })
                .executeSelectOne(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select max(priority) as highest, max(priority) as libraryHighest from issue where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            -1,
          ]
        `)
        assertType<Exact<typeof row, { highest?: number; libraryHighest?: number }>>()
        expect(row).toEqual({})
    })

    test('build-fragment-with-args-arity-1-over-bigint-arg', async () => {
        // A 1-ary `buildFragmentWithArgs` whose single arg is a `bigint` —
        // exercises the bigint arg coercion. abs(-5) = 5n.
        ctx.mockNext([{ r: 5n }])
        const rows = sync(
            ctx.conn
                .selectFromNoTable()
                .select({ r: ctx.conn.bigintAbs(-5n) })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select abs(?1) as r"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            -5n,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ r: bigint }>>>()
        expect(rows).toEqual([{ r: 5n }])
    })

    test('build-fragment-with-args-if-value-arity-1-emits-when-present', async () => {
        // A 1-ary `buildFragmentWithArgsIfValue` over a `valueArg`. Value 5 is
        // present -> a value -> the predicate is emitted.
        ctx.mockNext([{ x: 1 }])
        sync(
            ctx.conn
                .selectFromNoTable()
                .select({ x: ctx.conn.const(1, 'int') })
                .where(ctx.conn.intIsPositiveIfValue(5))
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 as x where ?2 > 0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            5,
          ]
        `)
    })

    test('build-fragment-with-args-if-value-arity-1-skips-on-undefined', async () => {
        // The same 1-ary IfValue with `undefined` -> no value -> the
        // whole predicate drops, leaving a bare valid SELECT.
        ctx.mockNext([{ x: 1 }])
        sync(
            ctx.conn
                .selectFromNoTable()
                .select({ x: ctx.conn.const(1, 'int') })
                .where(ctx.conn.intIsPositiveIfValue(undefined))
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 as x"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
    })

    test('build-fragment-with-maybe-optional-args-arity-3-over-string', async () => {
        // A 3-ary `buildFragmentWithMaybeOptionalArgs` over `string` args. The
        // middle arg is `undefined` -> bound NULL and the merged optionalType
        // degrades to optional; coalesce('a', NULL, 'c') = 'a'.
        ctx.mockNext([{ r: 'a' }])
        const rows = sync(
            ctx.conn
                .selectFromNoTable()
                .select({ r: ctx.conn.coalesce3('a', undefined, 'c') })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select coalesce(?1, ?2, ?3) as r"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "a",
            null,
            "c",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ r?: string }>>>()
        expect(rows).toEqual([{ r: 'a' }])
    })

    // ── buildFragmentWithArgs at arities 3 and 5 ──
    test('args-arity-3-coalesce', async () => {
        ctx.mockNext([{ r: 'a' }])
        const rows = sync(
            ctx.conn
                .selectFromNoTable()
                .select({ r: ctx.conn.frag3Args('a', 'b', 'c') })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select coalesce(?1, ?2, ?3) as r"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "a",
            "b",
            "c",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ r: string }>>>()
        expect(rows).toEqual([{ r: 'a' }])
    })

    test('args-arity-5-coalesce', async () => {
        ctx.mockNext([{ r: 'a' }])
        const rows = sync(
            ctx.conn
                .selectFromNoTable()
                .select({ r: ctx.conn.frag5Args('a', 'b', 'c', 'd', 'e') })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select coalesce(?1, ?2, ?3, ?4, ?5) as r"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "a",
            "b",
            "c",
            "d",
            "e",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ r: string }>>>()
        expect(rows).toEqual([{ r: 'a' }])
    })

    // ── buildFragmentWithArgsIfValue at arities 0, 3, 4, 5 ──
    test('args-if-value-arity-0-constant-predicate', async () => {
        const expected = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]
        ctx.mockNext(expected)
        const rows = sync(ctx.conn.selectFrom(tIssue).where(ctx.conn.frag0IfValue()).select({ id: tIssue.id }).orderBy('id').executeSelectMany())
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where 1 = 1 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        expect(rows).toEqual(expected)
    })

    test('args-if-value-arity-3-emits-when-present', async () => {
        const expected = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(ctx.conn.frag3IfValue('z', 'y', 'z'))
                .select({ id: tIssue.id })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where coalesce(?1, ?2) = ?3 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "z",
            "y",
            "z",
          ]
        `)
        expect(rows).toEqual(expected)
    })

    test('args-if-value-arity-3-skips-on-undefined', async () => {
        const expected = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(ctx.conn.frag3IfValue('z', 'y', undefined))
                .select({ id: tIssue.id })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        expect(rows).toEqual(expected)
    })

    test('args-if-value-arity-4-emits-when-present', async () => {
        const expected = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(ctx.conn.frag4IfValue('z', 'y', 'x', 'z'))
                .select({ id: tIssue.id })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where coalesce(?1, ?2, ?3) = ?4 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "z",
            "y",
            "x",
            "z",
          ]
        `)
        expect(rows).toEqual(expected)
    })

    test('args-if-value-arity-5-emits-when-present', async () => {
        const expected = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(ctx.conn.frag5IfValue('z', 'y', 'x', 'w', 'z'))
                .select({ id: tIssue.id })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where coalesce(?1, ?2, ?3, ?4) = ?5 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "z",
            "y",
            "x",
            "w",
            "z",
          ]
        `)
        expect(rows).toEqual(expected)
    })

    // ── buildFragmentWithMaybeOptionalArgs at arities 0, 4, 5 ──
    test('maybe-optional-args-arity-0-constant', async () => {
        ctx.mockNext([{ r: 42 }])
        const rows = sync(ctx.conn.selectFromNoTable().select({ r: ctx.conn.frag0MaybeOptional() }).executeSelectMany())
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select 42 as r"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ r: number }>>>()
        expect(rows).toEqual([{ r: 42 }])
    })

    test('maybe-optional-args-arity-4-coalesce', async () => {
        ctx.mockNext([{ r: 'a' }])
        const rows = sync(
            ctx.conn
                .selectFromNoTable()
                .select({ r: ctx.conn.frag4MaybeOptional('a', undefined, 'c', 'd') })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select coalesce(?1, ?2, ?3, ?4) as r"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "a",
            null,
            "c",
            "d",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ r?: string }>>>()
        expect(rows).toEqual([{ r: 'a' }])
    })

    test('maybe-optional-args-arity-5-coalesce', async () => {
        ctx.mockNext([{ r: 'a' }])
        const rows = sync(
            ctx.conn
                .selectFromNoTable()
                .select({ r: ctx.conn.frag5MaybeOptional('a', undefined, 'c', 'd', 'e') })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select coalesce(?1, ?2, ?3, ?4, ?5) as r"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "a",
            null,
            "c",
            "d",
            "e",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ r?: string }>>>()
        expect(rows).toEqual([{ r: 'a' }])
    })

    // ── buildAggregateFragmentWithArgs at arities 0, 2-5 (over issue 1) ──
    test('aggregate-args-arity-0-count', async () => {
        ctx.mockNext(1)
        const r = sync(ctx.conn.selectFrom(tIssue).where(tIssue.id.equals(1)).selectOneColumn(ctx.conn.agg0Count()).executeSelectOne())
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select count(*) as result from issue where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof r, number>>()
        expect(r).toBe(1)
    })

    test('aggregate-args-arity-2-sum', async () => {
        ctx.mockNext(3)
        const r = sync(ctx.conn.selectFrom(tIssue).where(tIssue.id.equals(1)).selectOneColumn(ctx.conn.agg2Sum(tIssue.priority, tIssue.id)).executeSelectOne())
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select sum(priority + id) as result from issue where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof r, number>>()
        expect(r).toBe(3)
    })

    test('aggregate-args-arity-3-sum', async () => {
        ctx.mockNext(4)
        const r = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .selectOneColumn(ctx.conn.agg3Sum(tIssue.priority, tIssue.id, tIssue.number))
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select sum(priority + id + number) as result from issue where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof r, number>>()
        expect(r).toBe(4)
    })

    test('aggregate-args-arity-4-sum', async () => {
        ctx.mockNext(5)
        const r = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .selectOneColumn(ctx.conn.agg4Sum(tIssue.priority, tIssue.id, tIssue.number, tIssue.projectId))
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select sum(priority + id + number + project_id) as result from issue where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof r, number>>()
        expect(r).toBe(5)
    })

    test('aggregate-args-arity-5-sum', async () => {
        ctx.mockNext(7)
        const r = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .selectOneColumn(ctx.conn.agg5Sum(tIssue.priority, tIssue.id, tIssue.number, tIssue.projectId, tIssue.priority))
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select sum(priority + id + number + project_id + priority) as result from issue where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof r, number>>()
        expect(r).toBe(7)
    })

    // ── buildAggregateFragmentWithMaybeOptionalArgs at arities 0, 2-5 ──
    test('aggregate-maybe-optional-arity-0-count', async () => {
        ctx.mockNext(1)
        const r = sync(ctx.conn.selectFrom(tIssue).where(tIssue.id.equals(1)).selectOneColumn(ctx.conn.aggMO0Count()).executeSelectOne())
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select count(*) as result from issue where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof r, number>>()
        expect(r).toBe(1)
    })

    test('aggregate-maybe-optional-arity-2-max', async () => {
        ctx.mockNext(3)
        const r = sync(
            ctx.conn.selectFrom(tIssue).where(tIssue.id.equals(1)).selectOneColumn(ctx.conn.aggMO2Max(tIssue.priority, tIssue.id)).executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select max(priority + id) as result from issue where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof r, number | null>>()
        expect(r).toBe(3)
    })

    test('aggregate-maybe-optional-arity-3-max', async () => {
        ctx.mockNext(4)
        const r = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .selectOneColumn(ctx.conn.aggMO3Max(tIssue.priority, tIssue.id, tIssue.number))
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select max(priority + id + number) as result from issue where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof r, number | null>>()
        expect(r).toBe(4)
    })

    test('aggregate-maybe-optional-arity-4-max', async () => {
        ctx.mockNext(5)
        const r = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .selectOneColumn(ctx.conn.aggMO4Max(tIssue.priority, tIssue.id, tIssue.number, tIssue.projectId))
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select max(priority + id + number + project_id) as result from issue where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof r, number | null>>()
        expect(r).toBe(5)
    })

    test('aggregate-maybe-optional-arity-5-max', async () => {
        ctx.mockNext(7)
        const r = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .selectOneColumn(ctx.conn.aggMO5Max(tIssue.priority, tIssue.id, tIssue.number, tIssue.projectId, tIssue.priority))
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select max(priority + id + number + project_id + priority) as result from issue where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof r, number | null>>()
        expect(r).toBe(7)
    })

    // ── buildAggregateFragmentWithMaybeOptionalArgs: OPTIONAL-result branch.
    // The arity tests above declare `max` optional, so their result is
    // `number | null` even over REQUIRED columns (max over no rows is null);
    // the count of arity 0 is declared required. Here the operand is optional:
    // `tIssue.assigneeId` is NULL for issue 3, so filtering to it makes
    // `max(... assignee_id)` resolve NULL — the `| null` inhabitant realized
    // in both modes. ──
    test('aggregate-maybe-optional-arity-1-optional-operand-nullable', async () => {
        ctx.mockNext(null)
        const r = sync(
            ctx.conn.selectFrom(tIssue).where(tIssue.id.equals(3)).selectOneColumn(ctx.conn.aggMaxColumnOptional(tIssue.assigneeId)).executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select max(assignee_id) as result from issue where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
          ]
        `)
        assertType<Exact<typeof r, number | null>>()
        expect(r).toBeNull()
    })

    test('aggregate-maybe-optional-arity-2-optional-operand-nullable', async () => {
        ctx.mockNext(null)
        const r = sync(
            ctx.conn.selectFrom(tIssue).where(tIssue.id.equals(3)).selectOneColumn(ctx.conn.aggMO2Max(tIssue.priority, tIssue.assigneeId)).executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select max(priority + assignee_id) as result from issue where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
          ]
        `)
        assertType<Exact<typeof r, number | null>>()
        expect(r).toBeNull()
    })

    test('aggregate-maybe-optional-arity-3-optional-operand-nullable', async () => {
        ctx.mockNext(null)
        const r = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(3))
                .selectOneColumn(ctx.conn.aggMO3Max(tIssue.priority, tIssue.id, tIssue.assigneeId))
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select max(priority + id + assignee_id) as result from issue where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
          ]
        `)
        assertType<Exact<typeof r, number | null>>()
        expect(r).toBeNull()
    })

    test('aggregate-maybe-optional-arity-4-optional-operand-nullable', async () => {
        ctx.mockNext(null)
        const r = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(3))
                .selectOneColumn(ctx.conn.aggMO4Max(tIssue.priority, tIssue.id, tIssue.number, tIssue.assigneeId))
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select max(priority + id + number + assignee_id) as result from issue where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
          ]
        `)
        assertType<Exact<typeof r, number | null>>()
        expect(r).toBeNull()
    })

    test('aggregate-maybe-optional-arity-5-optional-operand-nullable', async () => {
        ctx.mockNext(null)
        const r = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(3))
                .selectOneColumn(ctx.conn.aggMO5Max(tIssue.priority, tIssue.id, tIssue.number, tIssue.projectId, tIssue.assigneeId))
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select max(priority + id + number + project_id + assignee_id) as result from issue where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
          ]
        `)
        assertType<Exact<typeof r, number | null>>()
        expect(r).toBeNull()
    })

    // ── buildAggregateFragmentWithArgsIfValue (used in HAVING,
    // the canonical surface for aggregate IfValue predicates) ──
    test('aggregate-if-value-arity-0-predicate', async () => {
        const expected = [{ pid: 1 }, { pid: 2 }, { pid: 3 }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn.selectFrom(tIssue).select({ pid: tIssue.projectId }).groupBy('pid').having(ctx.conn.aggIV0Predicate()).orderBy('pid').executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select project_id as pid from issue group by project_id having count(*) > 0 order by pid"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        expect(rows).toEqual(expected)
    })

    test('aggregate-if-value-arity-1-count', async () => {
        const expected = [{ pid: 1 }, { pid: 2 }, { pid: 3 }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn.selectFrom(tIssue).select({ pid: tIssue.projectId }).groupBy('pid').having(ctx.conn.aggIV1Count(0)).orderBy('pid').executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select project_id as pid from issue group by project_id having count(*) > ?1 order by pid"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
          ]
        `)
        expect(rows).toEqual(expected)
    })

    test('aggregate-if-value-arity-3-sum', async () => {
        const expected = [{ pid: 1 }, { pid: 2 }, { pid: 3 }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .select({ pid: tIssue.projectId })
                .groupBy('pid')
                .having(ctx.conn.aggIV3Sum(tIssue.priority, tIssue.id, 0))
                .orderBy('pid')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select project_id as pid from issue group by project_id having sum(priority + id) > ?1 order by pid"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
          ]
        `)
        expect(rows).toEqual(expected)
    })

    test('aggregate-if-value-arity-4-sum', async () => {
        const expected = [{ pid: 1 }, { pid: 2 }, { pid: 3 }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .select({ pid: tIssue.projectId })
                .groupBy('pid')
                .having(ctx.conn.aggIV4Sum(tIssue.priority, tIssue.id, tIssue.number, 0))
                .orderBy('pid')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project_id as pid from issue group by project_id having sum(priority + id + number) > ?1 order by pid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
          ]
        `)
        expect(rows).toEqual(expected)
    })

    test('aggregate-if-value-arity-5-sum', async () => {
        const expected = [{ pid: 1 }, { pid: 2 }, { pid: 3 }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .select({ pid: tIssue.projectId })
                .groupBy('pid')
                .having(ctx.conn.aggIV5Sum(tIssue.priority, tIssue.id, tIssue.number, tIssue.projectId, 0))
                .orderBy('pid')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project_id as pid from issue group by project_id having sum(priority + id + number + project_id) > ?1 order by pid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
          ]
        `)
        expect(rows).toEqual(expected)
    })

    // ── arg / valueArg keyword arms (column = literal, column context) ──
    test('arg-keyword-double', async () => {
        const expected: Array<{ id: number }> = []
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn.selectFrom(tIssue).where(ctx.conn.doubleEq(tIssue.estimatedHours, 2.5)).select({ id: tIssue.id }).orderBy('id').executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where estimated_hours = ?1 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2.5,
          ]
        `)
        expect(rows).toEqual(expected)
    })

    test('arg-keyword-own-comparable', async () => {
        const expected = [{ id: 1 }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectRelease)
                .where(ctx.conn.ownComparableEq(tProjectRelease.version, '1.2.0'))
                .select({ id: tProjectRelease.id })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from project_release where version = ?1 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "1.2.0",
          ]
        `)
        expect(rows).toEqual(expected)
    })

    test('arg-keyword-own-equalable', async () => {
        const expected = [{ id: 1 }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectRelease)
                .where(ctx.conn.ownEq(tProjectRelease.channel, 'stable'))
                .select({ id: tProjectRelease.id })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from project_release where channel = ?1 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "stable",
          ]
        `)
        expect(rows).toEqual(expected)
    })

    test('arg-keyword-enum', async () => {
        const expected = [{ id: 1 }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(ctx.conn.enumEq(tIssueWorklog.activity, 'coding'))
                .select({ id: tIssueWorklog.id })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue_worklog where activity = ?1 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "coding",
          ]
        `)
        expect(rows).toEqual(expected)
    })

    test('arg-keyword-own-uuid', async () => {
        const expected = [{ id: 1 }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectRelease)
                .where(ctx.conn.ownUuidEq(tProjectRelease.signingKey, '0a8f9c1e-1111-4222-8333-444455556666'))
                .select({ id: tProjectRelease.id })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from project_release where signing_key = ?1 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "0a8f9c1e-1111-4222-8333-444455556666",
          ]
        `)
        expect(rows).toEqual(expected)
    })

    test('arg-keyword-boolean', async () => {
        // The fragment ORs the boolean column
        // with the boolean value (condition context), so the library's boolean
        // emulation renders each operand as a predicate and the SQL is portable
        // even on engines with no native boolean. `billable OR true` is true for
        // every worklog.
        const expected = [{ id: 1 }, { id: 2 }, { id: 3 }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(ctx.conn.booleanOrFragment(tIssueWorklog.billable, true))
                .select({ id: tIssueWorklog.id })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue_worklog where billable or ?1 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            true,
          ]
        `)
        expect(rows).toEqual(expected)
    })
    test('value-arg-trailing-adapter-scales-the-bound-placeholder', async () => {
        // scaledThresholdFragment's `valueArg` carries a value-scaling
        // TypeAdapter (scaledTenthAdapter, x10 on the write path), so calling it
        // with the threshold 1 binds the SCALED placeholder 10. priority > 10
        // matches no issue (priorities are 1..3), so the result is empty; the
        // assertion that matters is the param.
        const expected: Array<{ id: number }> = []
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn.selectFrom(tIssue).where(ctx.conn.scaledThresholdFragment(tIssue.priority, 1)).select({ id: tIssue.id }).orderBy('id').executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where priority > ?1 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            10,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('arg-trailing-adapter-scales-the-bound-placeholder', async () => {
        // scaledArgThresholdFragment's `arg` carries a TRAILING TypeAdapter
        // (scaledTenthAdapter, x10 on the write path) — the combined-mode
        // (`adapter2`) branch of `arg`, distinct from the `valueArg`-adapter
        // branch scaledThresholdFragment exercises. Calling it with the literal 1
        // binds the SCALED placeholder 10. The fragment just selects that scaled
        // value back, so the projected column is 10.
        ctx.mockNext([{ r: 10 }])
        const rows = sync(
            ctx.conn
                .selectFromNoTable()
                .select({ r: ctx.conn.scaledArgThresholdFragment(1) })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 as r"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            10,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ r: number }>>>()
        expect(rows).toEqual([{ r: 10 }])
    })

    test('own-arg-trailing-adapter-scales-the-bound-placeholder', async () => {
        // scaledCustomArgFragment's `arg` is a CUSTOM kind (IntegersType 'Cents')
        // carrying a trailing TypeAdapter (scaledTenthAdapter, x10 on the write
        // path) — the combined-mode (`adapter2`) slot on the CUSTOM-kind arm of
        // `arg`. Calling it with the literal 1 binds the SCALED placeholder 10; the
        // fragment selects that scaled value back, so the projected column is 10.
        ctx.mockNext([{ r: 10 }])
        const rows = sync(
            ctx.conn
                .selectFromNoTable()
                .select({ r: ctx.conn.scaledCustomArgFragment(1) })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 as r"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            10,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ r: number }>>>()
        expect(rows).toEqual([{ r: 10 }])
    })

    test('own-value-arg-trailing-adapter-scales-the-bound-placeholder', async () => {
        // scaledCustomThresholdFragment's `valueArg` is a CUSTOM kind (IntegersType
        // 'Cents') carrying scaledTenthAdapter (x10 on the write path) — the
        // combined-mode (`adapter2`) slot on the CUSTOM-kind arm of `valueArg`.
        // Calling it with the threshold 1 binds the SCALED placeholder 10, so
        // priority > 10
        // matches no issue (priorities are 1..3) and the result is empty; the param
        // is the assertion that matters.
        const expected: Array<{ id: number }> = []
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(ctx.conn.scaledCustomThresholdFragment(tIssue.priority, 1))
                .select({ id: tIssue.id })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where priority > ?1 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            10,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('maybe-optional-args-arity-4-value-source-after-plain-optional', async () => {
        // One optional argument (`tIssue.body`) makes the whole result column optional
        // (`r?: string`). coalesce('x', 'b', body, 'd') = 'x' (issue 1).
        const expected = [{ r: 'x' }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({ r: ctx.conn.frag4MaybeOptional(ctx.conn.const('x', 'string'), 'b', tIssue.body, 'd') })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select coalesce(?1, ?2, body, ?3) as r from issue where id = ?4"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "x",
            "b",
            "d",
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ r?: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('maybe-optional-args-arity-4-value-source-after-plain-required-control', async () => {
        // All arguments are required, so the result column stays required (`r: string`).
        // coalesce('x', 'b', title, 'd') = 'x' (issue 1).
        const expected = [{ r: 'x' }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({ r: ctx.conn.frag4MaybeOptional(ctx.conn.const('x', 'string'), 'b', tIssue.title, 'd') })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select coalesce(?1, ?2, title, ?3) as r from issue where id = ?4"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "x",
            "b",
            "d",
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ r: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('maybe-optional-args-arity-5-value-source-after-plain-optional', async () => {
        // One optional argument (`tIssue.body`) makes the whole result column optional
        // (`r?: string`). coalesce('x', 'b', body, 'd', 'e') = 'x' (issue 1).
        const expected = [{ r: 'x' }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({ r: ctx.conn.frag5MaybeOptional(ctx.conn.const('x', 'string'), 'b', tIssue.body, 'd', 'e') })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select coalesce(?1, ?2, body, ?3, ?4) as r from issue where id = ?5"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "x",
            "b",
            "d",
            "e",
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ r?: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('maybe-optional-args-arity-5-value-source-after-plain-required-control', async () => {
        // All arguments are required, so the result column stays required (`r: string`).
        // coalesce('x', 'b', title, 'd', 'e') = 'x' (issue 1).
        const expected = [{ r: 'x' }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({ r: ctx.conn.frag5MaybeOptional(ctx.conn.const('x', 'string'), 'b', tIssue.title, 'd', 'e') })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select coalesce(?1, ?2, title, ?3, ?4) as r from issue where id = ?5"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "x",
            "b",
            "d",
            "e",
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ r: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('maybe-optional-args-reads-optional-key-undefined-inhabitant-on-null', async () => {
        // `intPlus` is optional because `tIssue.assigneeId` is optional. Issue 3 has
        // assignee_id = NULL, so `3 + NULL = NULL` and the optional column comes back
        // ABSENT (not present-null, not a throw).
        ctx.mockNext([{ r: null }])
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(3))
                .select({ r: ctx.conn.intPlus(ctx.conn.const(3, 'int'), tIssue.assigneeId) })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 + assignee_id as r from issue where id = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
            3,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ r?: number }>>>()
        expect(rows).toEqual([{ r: undefined }])
        // The optional key is ABSENT, not present-undefined.
        expect('r' in rows[0]!).toBe(false)
    })

    test('maybe-optional-args-arity-3-value-source-after-plain-null-propagates-to-undefined', async () => {
        // `sum3MaybeOptional` is optional because `tIssue.assigneeId` is optional. The sum
        // propagates NULL, so with issue 3's assignee_id = NULL, `3 + 4 + NULL = NULL` and
        // the optional result key is ABSENT.
        ctx.mockNext([{ r: null }])
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(3))
                .select({ r: ctx.conn.sum3MaybeOptional(ctx.conn.const(3, 'int'), 4, tIssue.assigneeId) })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 + ?2 + assignee_id as r from issue where id = ?3"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
            4,
            3,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ r?: number }>>>()
        expect(rows).toEqual([{ r: undefined }])
        expect('r' in rows[0]!).toBe(false)
    })

    test('arg-keyword-bigint', async () => {
        // duration_ms is an optional bigint column; worklog 1 = 5400000. The
        // valueArg('bigint') binds the bigint value.
        const expected = [{ id: 1 }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(ctx.conn.bigintValueEq(tIssueWorklog.durationMs, 5400000n))
                .select({ id: tIssueWorklog.id })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue_worklog where duration_ms = ?1 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            5400000n,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('arg-keyword-uuid', async () => {
        // external_ref is an optional uuid column; issue 1 carries the seeded
        // uuid. The valueArg('uuid') binds the uuid string.
        const expected = [{ id: 1 }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(ctx.conn.uuidValueEq(tIssue.externalRef, '0a8f9c1e-1111-4222-8333-444455556666'))
                .select({ id: tIssue.id })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where external_ref = ?1 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "0a8f9c1e-1111-4222-8333-444455556666",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('maybe-optional-args-required-in-optional-object-arg-gates-its-object', async () => {
        // A required-in-optional-object arg merged with a required one keeps the
        // result required-in-optional-object, so it gates `billing`: worklog 2
        // has no minutes and drops the object. Minutes plus a 15-minute setup:
        // worklog 1 90 → 105, worklog 3 30 → 45.
        const expected = [{ id: 1, billing: { minutes: 105 } }, { id: 2 }, { id: 3, billing: { minutes: 45 } }]
        ctx.mockNext([
            { id: 1, 'billing.minutes': 105 },
            { id: 2, 'billing.minutes': null },
            { id: 3, 'billing.minutes': 45 },
        ])
        const rows = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .select({
                    id: tIssueWorklog.id,
                    billing: { minutes: ctx.conn.intPlus(tIssueWorklog.minutes.asRequiredInOptionalObject(), 15) },
                })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, minutes + ?1 as "billing.minutes" from issue_worklog order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            15,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; billing?: { minutes: number } }>>>()
        expect(rows).toEqual(expected)
    })

    test('maybe-optional-args-left-join-arg-merges-with-required-optional-and-required-in-optional-object-args', async () => {
        // A left-join arg stays originally-required beside a required or a
        // required-in-optional-object arg, and becomes optional beside an
        // optional one. Assignee ids 1, 2, -, 3; priorities 2, 1, 3, 2; no issue
        // has a parent, so `withParent` is always NULL.
        const expected = [
            { id: 1, withPriority: 3, withAssignee: 2 },
            { id: 2, withPriority: 3, withAssignee: 4 },
            { id: 3 },
            { id: 4, withPriority: 5, withAssignee: 6 },
        ]
        ctx.mockNext([
            { id: 1, withPriority: 3, withAssignee: 2, withParent: null },
            { id: 2, withPriority: 3, withAssignee: 4, withParent: null },
            { id: 3, withPriority: null, withAssignee: null, withParent: null },
            { id: 4, withPriority: 5, withAssignee: 6, withParent: null },
        ])
        const assignee = tAppUser.forUseInLeftJoin()
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .leftJoin(assignee)
                .on(assignee.id.equals(tIssue.assigneeId))
                .select({
                    id: tIssue.id,
                    withPriority: ctx.conn.intPlus(assignee.id, tIssue.priority),
                    withAssignee: ctx.conn.intPlus(assignee.id, tIssue.assigneeId.asRequiredInOptionalObject()),
                    withParent: ctx.conn.intPlus(assignee.id, tIssue.parentId),
                })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as id, app_user.id + issue.priority as withPriority, app_user.id + issue.assignee_id as withAssignee, app_user.id + issue.parent_id as withParent from issue left join app_user on app_user.id = issue.assignee_id order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    id: number
                    withPriority?: number
                    withAssignee?: number
                    withParent?: number
                }>
            >
        >()
        expect(rows).toEqual(expected)
    })
})
