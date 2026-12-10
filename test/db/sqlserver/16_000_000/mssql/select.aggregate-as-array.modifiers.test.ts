// Coverage of the aggregate-as-array optional/gate modifiers the other
// select.aggregate-as-array.* files don't reach: useEmptyArrayForNoValue,
// asOptionalNonEmptyArray, onlyWhenOrNull / ignoreWhenAsNull pass-through,
// disallowWhen, projectingOptionalValuesAsNullable, and the same modifiers
// on the NULL variant from onlyWhenOrNull(false).

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { isQueryAllowed } from '../../../../lib/queryIntrospection.js'
import { tIssue, tProject, vReleaseOverview } from '../../domain/connection.js'
import { ctx } from './setup.js'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('aggregate-as-array-use-empty-array-for-no-value-explicit', async () => {
        ctx.mockNext([{ pid: 1, titles: ['Update hero copy', 'Redesign navbar'] }])
        const tIssueLeft = tIssue.forUseInLeftJoin()
        const rows = await ctx.conn
            .selectFrom(tProject)
            .leftJoin(tIssueLeft)
            .on(tIssueLeft.projectId.equals(tProject.id))
            .where(tProject.id.equals(1))
            .select({
                pid: tProject.id,
                titles: ctx.conn.aggregateAsArrayOfOneColumn(tIssueLeft.title).useEmptyArrayForNoValue(),
            })
            .groupBy('pid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as pid, concat('[', string_agg(isnull('"' + string_escape(convert(nvarchar(max), issue.title), 'json') + '"', 'null'), ','), ']') as titles from project left join issue on issue.project_id = project.id where project.id = @0 group by project.id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ pid: number; titles: string[] }>>>()
        const sortedTitles = rows.map((r) => ({ ...r, titles: [...r.titles].sort() }))
        expect(sortedTitles).toEqual([{ pid: 1, titles: ['Redesign navbar', 'Update hero copy'] }])
    })

    test('aggregate-as-array-as-optional-non-empty-array', async () => {
        ctx.mockNext([{ pid: 1, titles: ['Redesign navbar', 'Update hero copy'] }])
        const tIssueLeft = tIssue.forUseInLeftJoin()
        const rows = await ctx.conn
            .selectFrom(tProject)
            .leftJoin(tIssueLeft)
            .on(tIssueLeft.projectId.equals(tProject.id))
            .where(tProject.id.equals(1))
            .select({
                pid: tProject.id,
                titles: ctx.conn.aggregateAsArrayOfOneColumn(tIssueLeft.title).asOptionalNonEmptyArray(),
            })
            .groupBy('pid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as pid, concat('[', string_agg(isnull('"' + string_escape(convert(nvarchar(max), issue.title), 'json') + '"', 'null'), ','), ']') as titles from project left join issue on issue.project_id = project.id where project.id = @0 group by project.id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ pid: number; titles?: string[] }>>>()
        // Project 1 has issues 1 ('Update hero copy') and 2 ('Redesign
        // navbar'); the aggregate has no ORDER BY, so sort in JS.
        const sortedTitles = rows.map((r) => ({ ...r, titles: [...(r.titles ?? [])].sort() }))
        expect(sortedTitles).toEqual([{ pid: 1, titles: ['Redesign navbar', 'Update hero copy'] }])
    })

    test('aggregate-as-array-only-when-or-null-true-is-passthrough', async () => {
        // `onlyWhenOrNull(true)` returns the same regular value source —
        // no Null variant, so the array stays required.
        ctx.mockNext([{ pid: 1, titles: ['Redesign navbar', 'Update hero copy'] }])
        const tIssueLeft = tIssue.forUseInLeftJoin()
        const rows = await ctx.conn
            .selectFrom(tProject)
            .leftJoin(tIssueLeft)
            .on(tIssueLeft.projectId.equals(tProject.id))
            .where(tProject.id.equals(1))
            .select({
                pid: tProject.id,
                titles: ctx.conn.aggregateAsArrayOfOneColumn(tIssueLeft.title).onlyWhenOrNull(true),
            })
            .groupBy('pid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as pid, concat('[', string_agg(isnull('"' + string_escape(convert(nvarchar(max), issue.title), 'json') + '"', 'null'), ','), ']') as titles from project left join issue on issue.project_id = project.id where project.id = @0 group by project.id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ pid: number; titles?: string[] }>>>()
        // Project 1 has both issues; aggregate is unordered, so sort in JS.
        const sortedTitles = rows.map((r) => ({ ...r, titles: [...(r.titles ?? [])].sort() }))
        expect(sortedTitles).toEqual([{ pid: 1, titles: ['Redesign navbar', 'Update hero copy'] }])
    })

    test('aggregate-as-array-ignore-when-as-null-false-is-passthrough', async () => {
        // `ignoreWhenAsNull(false)` returns the same regular value source.
        ctx.mockNext([{ pid: 1, titles: ['Redesign navbar', 'Update hero copy'] }])
        const tIssueLeft = tIssue.forUseInLeftJoin()
        const rows = await ctx.conn
            .selectFrom(tProject)
            .leftJoin(tIssueLeft)
            .on(tIssueLeft.projectId.equals(tProject.id))
            .where(tProject.id.equals(1))
            .select({
                pid: tProject.id,
                titles: ctx.conn.aggregateAsArrayOfOneColumn(tIssueLeft.title).ignoreWhenAsNull(false),
            })
            .groupBy('pid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as pid, concat('[', string_agg(isnull('"' + string_escape(convert(nvarchar(max), issue.title), 'json') + '"', 'null'), ','), ']') as titles from project left join issue on issue.project_id = project.id where project.id = @0 group by project.id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ pid: number; titles?: string[] }>>>()
        // Project 1 has both issues; aggregate is unordered, so sort in JS.
        const sortedTitles = rows.map((r) => ({ ...r, titles: [...(r.titles ?? [])].sort() }))
        expect(sortedTitles).toEqual([{ pid: 1, titles: ['Redesign navbar', 'Update hero copy'] }])
    })

    test('aggregate-as-array-disallow-when-true-throws-on-build', async () => {
        // `disallowWhen(true, …)` blocks the value source — the gate throws
        // on build (equivalent to `allowWhen(false, …)`).
        const tIssueLeft = tIssue.forUseInLeftJoin()
        const query = ctx.conn
            .selectFrom(tProject)
            .leftJoin(tIssueLeft)
            .on(tIssueLeft.projectId.equals(tProject.id))
            .where(tProject.id.equals(1))
            .select({
                pid: tProject.id,
                titles: ctx.conn.aggregateAsArrayOfOneColumn(tIssueLeft.title).disallowWhen(true, 'aggregate-disallow-when-blocks'),
            })
            .groupBy('pid')

        expect(isQueryAllowed(query)).toBe(false)
        let thrown: unknown
        try {
            await query.executeSelectMany()
        } catch (e) {
            thrown = e
        }
        expect(thrown).toBeInstanceOf(Error)
        expect((thrown as Error).message).toContain('aggregate-disallow-when-blocks')
    })

    test('aggregate-as-array-disallow-when-false-emits-transparently', async () => {
        // `disallowWhen(false, …)` leaves the value source allowed.
        ctx.mockNext([{ pid: 1, titles: ['Update hero copy'] }])
        const tIssueLeft = tIssue.forUseInLeftJoin()
        const query = ctx.conn
            .selectFrom(tProject)
            .leftJoin(tIssueLeft)
            .on(tIssueLeft.projectId.equals(tProject.id))
            .where(tProject.id.equals(1))
            .select({
                pid: tProject.id,
                titles: ctx.conn.aggregateAsArrayOfOneColumn(tIssueLeft.title).disallowWhen(false, 'aggregate-disallow-when-open'),
            })
            .groupBy('pid')

        expect(isQueryAllowed(query)).toBe(true)
        const rows = await query.executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as pid, concat('[', string_agg(isnull('"' + string_escape(convert(nvarchar(max), issue.title), 'json') + '"', 'null'), ','), ']') as titles from project left join issue on issue.project_id = project.id where project.id = @0 group by project.id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ pid: number; titles: string[] }>>>()
        if (!ctx.realDbEnabled) {
            expect(rows).toEqual([{ pid: 1, titles: ['Update hero copy'] }])
        }
    })

    test('aggregate-as-array-projecting-optional-values-as-nullable', async () => {
        // The object aggregate has an optional `body` column. By default it
        // projects as `body?: string`; `projectingOptionalValuesAsNullable()`
        // turns it into an always-present `body: string | null`.
        ctx.mockNext([
            {
                pid: 1,
                issues: [
                    { id: 1, body: null },
                    { id: 2, body: 'Use new tokens' },
                ],
            },
        ])
        const tIssueLeft = tIssue.forUseInLeftJoin()
        const rows = await ctx.conn
            .selectFrom(tProject)
            .leftJoin(tIssueLeft)
            .on(tIssueLeft.projectId.equals(tProject.id))
            .where(tProject.id.equals(1))
            .select({
                pid: tProject.id,
                issues: ctx.conn
                    .aggregateAsArray({
                        id: tIssueLeft.id,
                        body: tIssueLeft.body,
                    })
                    .projectingOptionalValuesAsNullable(),
            })
            .groupBy('pid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as pid, concat('[', string_agg(concat('{', '"id": ', isnull(convert(nvarchar(41), issue.id), 'null'), ', "body": ', isnull('"' + string_escape(convert(nvarchar(max), issue.body), 'json') + '"', 'null'), '}'), ','), ']') as issues from project left join issue on issue.project_id = project.id where project.id = @0 group by project.id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    pid: number
                    issues: Array<{ id: number; body: string | null }>
                }>
            >
        >()
        const sortedIssues = rows.map((r) => ({ ...r, issues: [...r.issues].sort((a, b) => a.id - b.id) }))
        expect(sortedIssues).toEqual([
            {
                pid: 1,
                issues: [
                    { id: 1, body: null },
                    { id: 2, body: 'Use new tokens' },
                ],
            },
        ])
    })

    test('null-aggregate-as-array-then-use-empty-array-for-no-value', async () => {
        // `onlyWhenOrNull(false)` swaps in the NULL variant; chaining
        // `useEmptyArrayForNoValue()` exercises that modifier on the Null
        // class. The column is dropped from the projection and the result
        // is the literal empty array.
        ctx.mockNext([{ pid: 1, titles: [] }])
        const tIssueLeft = tIssue.forUseInLeftJoin()
        const rows = await ctx.conn
            .selectFrom(tProject)
            .leftJoin(tIssueLeft)
            .on(tIssueLeft.projectId.equals(tProject.id))
            .where(tProject.id.equals(1))
            .select({
                pid: tProject.id,
                titles: ctx.conn.aggregateAsArrayOfOneColumn(tIssueLeft.title).onlyWhenOrNull(false).useEmptyArrayForNoValue(),
            })
            .groupBy('pid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as pid, null as titles from project left join issue on issue.project_id = project.id where project.id = @0 group by project.id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ pid: number; titles: string[] }>>>()
        expect(rows).toEqual([{ pid: 1, titles: [] }])
    })

    test('aggregate-as-array-as-required-in-optional-object', async () => {
        // `asRequiredInOptionalObject()` makes the aggregate the gate of an
        // optional inner object: when the group is empty (the array aggregate returns
        // NULL) the inner object is dropped. Project 3 (org 2) has one
        // issue, project 4 has none; only project 3's `meta` survives.
        ctx.mockNext([
            { pid: 3, 'meta.titles': ['Document /v2/users'] },
            { pid: 4, 'meta.titles': null },
        ])
        const tIssueLeft = tIssue.forUseInLeftJoin()
        const rows = await ctx.conn
            .selectFrom(tProject)
            .leftJoin(tIssueLeft)
            .on(tIssueLeft.projectId.equals(tProject.id))
            .where(tProject.organizationId.equals(2))
            .select({
                pid: tProject.id,
                meta: {
                    titles: ctx.conn.aggregateAsArrayOfOneColumn(tIssueLeft.title).asRequiredInOptionalObject(),
                },
            })
            .groupBy('pid')
            .orderBy('pid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as pid, concat('[', string_agg(isnull('"' + string_escape(convert(nvarchar(max), issue.title), 'json') + '"', 'null'), ','), ']') as [meta.titles] from project left join issue on issue.project_id = project.id where project.organization_id = @0 group by project.id order by pid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    pid: number
                    meta?: { titles: string[] }
                }>
            >
        >()
        expect(rows).toEqual([{ pid: 3, meta: { titles: ['Document /v2/users'] } }, { pid: 4 }])
    })

    test('null-aggregate-as-array-as-required-in-optional-object', async () => {
        // The Null variant: `onlyWhenOrNull(false)` emits literal `null`
        // regardless of the join, so the gate is always null and `meta` is
        // always absent.
        ctx.mockNext([
            { pid: 3, 'meta.titles': null },
            { pid: 4, 'meta.titles': null },
        ])
        const tIssueLeft = tIssue.forUseInLeftJoin()
        const rows = await ctx.conn
            .selectFrom(tProject)
            .leftJoin(tIssueLeft)
            .on(tIssueLeft.projectId.equals(tProject.id))
            .where(tProject.organizationId.equals(2))
            .select({
                pid: tProject.id,
                meta: {
                    titles: ctx.conn.aggregateAsArrayOfOneColumn(tIssueLeft.title).onlyWhenOrNull(false).asRequiredInOptionalObject(),
                },
            })
            .groupBy('pid')
            .orderBy('pid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as pid, null as [meta.titles] from project left join issue on issue.project_id = project.id where project.organization_id = @0 group by project.id order by pid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    pid: number
                    meta?: { titles: string[] }
                }>
            >
        >()
        expect(rows).toEqual([{ pid: 3 }, { pid: 4 }])
    })

    test('aggregate-as-array-element-default-projector-required-leaf-stays-required', async () => {
        // Without `projectingOptionalValuesAsNullable()` the aggregate element
        // uses the default projector: the required `id` stays `number` while the
        // null `body` surfaces as an ABSENT key —
        // `Array<{ id: number; body?: string }>`.
        ctx.mockNext([
            {
                pid: 1,
                issues: [
                    { id: 1, body: null },
                    { id: 2, body: 'Use new tokens' },
                ],
            },
        ])
        const tIssueLeft = tIssue.forUseInLeftJoin()
        const rows = await ctx.conn
            .selectFrom(tProject)
            .leftJoin(tIssueLeft)
            .on(tIssueLeft.projectId.equals(tProject.id))
            .where(tProject.id.equals(1))
            .select({
                pid: tProject.id,
                issues: ctx.conn.aggregateAsArray({
                    id: tIssueLeft.id,
                    body: tIssueLeft.body,
                }),
            })
            .groupBy('pid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as pid, concat('[', string_agg(concat('{', '"id": ', isnull(convert(nvarchar(41), issue.id), 'null'), ', "body": ', isnull('"' + string_escape(convert(nvarchar(max), issue.body), 'json') + '"', 'null'), '}'), ','), ']') as issues from project left join issue on issue.project_id = project.id where project.id = @0 group by project.id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    pid: number
                    issues: Array<{ id: number; body?: string }>
                }>
            >
        >()
        const sorted = rows.map((r) => ({ pid: r.pid, issues: [...r.issues].sort((a, b) => a.id - b.id) }))
        // Under the default projector the null `body` is an ABSENT key, not `null`.
        expect('body' in sorted[0]!.issues[0]!).toBe(false)
        expect(sorted).toEqual([{ pid: 1, issues: [{ id: 1 }, { id: 2, body: 'Use new tokens' }] }])
    })

    test('null-projector-aggregate-as-array-as-required-in-optional-object', async () => {
        // With `.projectingOptionalValuesAsNullable()`, the
        // `asRequiredInOptionalObject()`-gated `meta` object is PRESENT-as-`null`
        // on the empty group instead of absent (`{ titles } | null`). Project 3
        // has one issue (meta present), project 4 none (meta null).
        ctx.mockNext([
            { pid: 3, 'meta.titles': ['Document /v2/users'] },
            { pid: 4, 'meta.titles': null },
        ])
        const tIssueLeft = tIssue.forUseInLeftJoin()
        const rows = await ctx.conn
            .selectFrom(tProject)
            .leftJoin(tIssueLeft)
            .on(tIssueLeft.projectId.equals(tProject.id))
            .where(tProject.organizationId.equals(2))
            .select({
                pid: tProject.id,
                meta: {
                    titles: ctx.conn.aggregateAsArrayOfOneColumn(tIssueLeft.title).asRequiredInOptionalObject(),
                },
            })
            .projectingOptionalValuesAsNullable()
            .groupBy('pid')
            .orderBy('pid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as pid, concat('[', string_agg(isnull('"' + string_escape(convert(nvarchar(max), issue.title), 'json') + '"', 'null'), ','), ']') as [meta.titles] from project left join issue on issue.project_id = project.id where project.organization_id = @0 group by project.id order by pid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    pid: number
                    meta: { titles: string[] } | null
                }>
            >
        >()
        expect(rows).toEqual([
            { pid: 3, meta: { titles: ['Document /v2/users'] } },
            { pid: 4, meta: null },
        ])
    })
    test('aggregate-as-array-element-level-rule-1-required-in-optional-object', async () => {
        // A column marked `.asRequiredInOptionalObject()` (`ref`) is REQUIRED in
        // every array element, while a plain-optional sibling (`assigneeId`)
        // stays optional — `Array<{ ref: string; assigneeId?: number }>`.
        // Org 1 -> projects 1,2 -> issues 1 (assignee 1), 2 (assignee 2),
        // 3 (assignee NULL). The null assignee surfaces as an ABSENT key in the
        // default asUndefined element.
        ctx.mockNext([
            {
                oid: 1,
                issues: [
                    { ref: 'Update hero copy', assigneeId: 1 },
                    { ref: 'Redesign navbar', assigneeId: 2 },
                    { ref: 'Migrate to ESM', assigneeId: null },
                ],
            },
        ])
        const tIssueLeft = tIssue.forUseInLeftJoin()
        const rows = await ctx.conn
            .selectFrom(tProject)
            .leftJoin(tIssueLeft)
            .on(tIssueLeft.projectId.equals(tProject.id))
            .where(tProject.organizationId.equals(1))
            .select({
                oid: tProject.organizationId,
                issues: ctx.conn.aggregateAsArray({
                    ref: tIssueLeft.title.asRequiredInOptionalObject(),
                    assigneeId: tIssueLeft.assigneeId,
                }),
            })
            .groupBy('oid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.organization_id as oid, concat('[', string_agg(concat('{', '"ref": ', isnull('"' + string_escape(convert(nvarchar(max), issue.title), 'json') + '"', 'null'), ', "assigneeId": ', isnull(convert(nvarchar(41), issue.assignee_id), 'null'), '}'), ','), ']') as issues from project left join issue on issue.project_id = project.id where project.organization_id = @0 group by project.organization_id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    oid: number
                    issues: Array<{ ref: string; assigneeId?: number }>
                }>
            >
        >()
        expect(rows.map((r) => ({ oid: r.oid, issues: [...r.issues].sort((a, b) => a.ref.localeCompare(b.ref)) }))).toEqual([
            { oid: 1, issues: [{ ref: 'Migrate to ESM' }, { ref: 'Redesign navbar', assigneeId: 2 }, { ref: 'Update hero copy', assigneeId: 1 }] },
        ])
    })

    test('aggregate-as-array-element-level-rule-1-under-projecting-optional-values-as-nullable', async () => {
        // Under `projectingOptionalValuesAsNullable()` the
        // `.asRequiredInOptionalObject()` `ref` stays required, but the optional
        // `assigneeId` is PRESENT-as-null instead of an absent key —
        // `Array<{ ref: string; assigneeId: number | null }>`. Org 1's issues
        // 1, 2, 3; issue 3's null assignee surfaces as `null`.
        ctx.mockNext([
            {
                oid: 1,
                issues: [
                    { ref: 'Update hero copy', assigneeId: 1 },
                    { ref: 'Redesign navbar', assigneeId: 2 },
                    { ref: 'Migrate to ESM', assigneeId: null },
                ],
            },
        ])
        const tIssueLeft = tIssue.forUseInLeftJoin()
        const rows = await ctx.conn
            .selectFrom(tProject)
            .leftJoin(tIssueLeft)
            .on(tIssueLeft.projectId.equals(tProject.id))
            .where(tProject.organizationId.equals(1))
            .select({
                oid: tProject.organizationId,
                issues: ctx.conn
                    .aggregateAsArray({
                        ref: tIssueLeft.title.asRequiredInOptionalObject(),
                        assigneeId: tIssueLeft.assigneeId,
                    })
                    .projectingOptionalValuesAsNullable(),
            })
            .groupBy('oid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.organization_id as oid, concat('[', string_agg(concat('{', '"ref": ', isnull('"' + string_escape(convert(nvarchar(max), issue.title), 'json') + '"', 'null'), ', "assigneeId": ', isnull(convert(nvarchar(41), issue.assignee_id), 'null'), '}'), ','), ']') as issues from project left join issue on issue.project_id = project.id where project.organization_id = @0 group by project.organization_id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    oid: number
                    issues: Array<{ ref: string; assigneeId: number | null }>
                }>
            >
        >()
        expect(rows.map((r) => ({ oid: r.oid, issues: [...r.issues].sort((a, b) => a.ref.localeCompare(b.ref)) }))).toEqual([
            {
                oid: 1,
                issues: [
                    { ref: 'Migrate to ESM', assigneeId: null },
                    { ref: 'Redesign navbar', assigneeId: 2 },
                    { ref: 'Update hero copy', assigneeId: 1 },
                ],
            },
        ])
    })

    test('aggregate-as-array-element-level-rule-4-all-optional-not-left-join', async () => {
        // Every array-element column is genuinely optional and NOT from a left
        // join, so each leaf is an optional key —
        // `Array<{ body?: string; assigneeId?: number }>`.
        // Project 1 -> issues 1 (body NULL, assignee 1) and 2 (body, assignee 2);
        // the null leaves surface as ABSENT keys.
        ctx.mockNext([
            {
                pid: 1,
                opts: [
                    { body: null, assigneeId: 1 },
                    { body: 'Use new tokens', assigneeId: 2 },
                ],
            },
        ])
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.projectId.equals(1))
            .select({
                pid: tIssue.projectId,
                opts: ctx.conn.aggregateAsArray({ body: tIssue.body, assigneeId: tIssue.assigneeId }),
            })
            .groupBy('pid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project_id as pid, concat('[', string_agg(concat('{', '"body": ', isnull('"' + string_escape(convert(nvarchar(max), body), 'json') + '"', 'null'), ', "assigneeId": ', isnull(convert(nvarchar(41), assignee_id), 'null'), '}'), ','), ']') as opts from issue where project_id = @0 group by project_id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    pid: number
                    opts: Array<{ body?: string; assigneeId?: number }>
                }>
            >
        >()
        expect(rows.map((r) => ({ pid: r.pid, opts: [...r.opts].sort((a, b) => (a.assigneeId ?? 0) - (b.assigneeId ?? 0)) }))).toEqual([
            { pid: 1, opts: [{ assigneeId: 1 }, { body: 'Use new tokens', assigneeId: 2 }] },
        ])
    })

    test('aggregate-as-array-element-level-rule-4-under-projecting-optional-values-as-nullable', async () => {
        // Under `projectingOptionalValuesAsNullable()` the all-optional,
        // non-left-join leaves are PRESENT-as-null instead of absent keys —
        // `Array<{ body: string | null; assigneeId: number | null }>`.
        // Project 1's issues 1, 2; issue 1's null body surfaces as `null`.
        ctx.mockNext([
            {
                pid: 1,
                opts: [
                    { body: null, assigneeId: 1 },
                    { body: 'Use new tokens', assigneeId: 2 },
                ],
            },
        ])
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.projectId.equals(1))
            .select({
                pid: tIssue.projectId,
                opts: ctx.conn.aggregateAsArray({ body: tIssue.body, assigneeId: tIssue.assigneeId }).projectingOptionalValuesAsNullable(),
            })
            .groupBy('pid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project_id as pid, concat('[', string_agg(concat('{', '"body": ', isnull('"' + string_escape(convert(nvarchar(max), body), 'json') + '"', 'null'), ', "assigneeId": ', isnull(convert(nvarchar(41), assignee_id), 'null'), '}'), ','), ']') as opts from issue where project_id = @0 group by project_id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    pid: number
                    opts: Array<{ body: string | null; assigneeId: number | null }>
                }>
            >
        >()
        expect(rows.map((r) => ({ pid: r.pid, opts: [...r.opts].sort((a, b) => (a.assigneeId ?? 0) - (b.assigneeId ?? 0)) }))).toEqual([
            {
                pid: 1,
                opts: [
                    { body: null, assigneeId: 1 },
                    { body: 'Use new tokens', assigneeId: 2 },
                ],
            },
        ])
    })

    test('aggregate-as-array-projecting-optional-values-as-nullable-then-use-empty-array-for-no-value', async () => {
        // Regression: an array-shape modifier chained AFTER
        // `projectingOptionalValuesAsNullable()` must keep the present-null element
        // projection. `useEmptyArrayForNoValue()` only changes the empty-group
        // coercion (NULL → []); the optional `body` leaf still surfaces
        // present-as-`null`, not dropped — `Array<{ id: number; body: string | null }>`.
        ctx.mockNext([
            {
                pid: 1,
                issues: [
                    { id: 1, body: null },
                    { id: 2, body: 'Use new tokens' },
                ],
            },
        ])
        const tIssueLeft = tIssue.forUseInLeftJoin()
        const rows = await ctx.conn
            .selectFrom(tProject)
            .leftJoin(tIssueLeft)
            .on(tIssueLeft.projectId.equals(tProject.id))
            .where(tProject.id.equals(1))
            .select({
                pid: tProject.id,
                issues: ctx.conn.aggregateAsArray({ id: tIssueLeft.id, body: tIssueLeft.body }).projectingOptionalValuesAsNullable().useEmptyArrayForNoValue(),
            })
            .groupBy('pid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as pid, concat('[', string_agg(concat('{', '"id": ', isnull(convert(nvarchar(41), issue.id), 'null'), ', "body": ', isnull('"' + string_escape(convert(nvarchar(max), issue.body), 'json') + '"', 'null'), '}'), ','), ']') as issues from project left join issue on issue.project_id = project.id where project.id = @0 group by project.id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    pid: number
                    issues: Array<{ id: number; body: string | null }>
                }>
            >
        >()
        const sorted = rows.map((r) => ({ pid: r.pid, issues: [...r.issues].sort((a, b) => a.id - b.id) }))
        // Regression guard: the null `body` is PRESENT-as-`null`, not an absent key.
        expect('body' in sorted[0]!.issues[0]!).toBe(true)
        expect(sorted).toEqual([
            {
                pid: 1,
                issues: [
                    { id: 1, body: null },
                    { id: 2, body: 'Use new tokens' },
                ],
            },
        ])
    })

    test('aggregate-as-array-projecting-optional-values-as-nullable-then-as-optional-non-empty-array', async () => {
        // The same regression on `asOptionalNonEmptyArray()`: it flips the array to
        // optional (`issues?`) but the element keeps its present-null `body` leaf.
        ctx.mockNext([
            {
                pid: 1,
                issues: [
                    { id: 1, body: null },
                    { id: 2, body: 'Use new tokens' },
                ],
            },
        ])
        const tIssueLeft = tIssue.forUseInLeftJoin()
        const rows = await ctx.conn
            .selectFrom(tProject)
            .leftJoin(tIssueLeft)
            .on(tIssueLeft.projectId.equals(tProject.id))
            .where(tProject.id.equals(1))
            .select({
                pid: tProject.id,
                issues: ctx.conn.aggregateAsArray({ id: tIssueLeft.id, body: tIssueLeft.body }).projectingOptionalValuesAsNullable().asOptionalNonEmptyArray(),
            })
            .groupBy('pid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as pid, concat('[', string_agg(concat('{', '"id": ', isnull(convert(nvarchar(41), issue.id), 'null'), ', "body": ', isnull('"' + string_escape(convert(nvarchar(max), issue.body), 'json') + '"', 'null'), '}'), ','), ']') as issues from project left join issue on issue.project_id = project.id where project.id = @0 group by project.id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    pid: number
                    issues?: Array<{ id: number; body: string | null }>
                }>
            >
        >()
        const sorted = rows.map((r) => ({ pid: r.pid, issues: [...r.issues!].sort((a, b) => a.id - b.id) }))
        expect('body' in sorted[0]!.issues[0]!).toBe(true)
        expect(sorted).toEqual([
            {
                pid: 1,
                issues: [
                    { id: 1, body: null },
                    { id: 2, body: 'Use new tokens' },
                ],
            },
        ])
    })

    test('aggregate-as-array-projecting-optional-values-as-nullable-then-as-required-in-optional-object', async () => {
        // The same regression on `asRequiredInOptionalObject()`: the array becomes
        // the gate of an optional `meta` object; its elements still project their
        // optional `body` leaf present-as-`null`.
        ctx.mockNext([
            {
                pid: 1,
                'meta.issues': [
                    { id: 1, body: null },
                    { id: 2, body: 'Use new tokens' },
                ],
            },
        ])
        const tIssueLeft = tIssue.forUseInLeftJoin()
        const rows = await ctx.conn
            .selectFrom(tProject)
            .leftJoin(tIssueLeft)
            .on(tIssueLeft.projectId.equals(tProject.id))
            .where(tProject.id.equals(1))
            .select({
                pid: tProject.id,
                meta: {
                    issues: ctx.conn
                        .aggregateAsArray({ id: tIssueLeft.id, body: tIssueLeft.body })
                        .projectingOptionalValuesAsNullable()
                        .asRequiredInOptionalObject(),
                },
            })
            .groupBy('pid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as pid, concat('[', string_agg(concat('{', '"id": ', isnull(convert(nvarchar(41), issue.id), 'null'), ', "body": ', isnull('"' + string_escape(convert(nvarchar(max), issue.body), 'json') + '"', 'null'), '}'), ','), ']') as [meta.issues] from project left join issue on issue.project_id = project.id where project.id = @0 group by project.id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    pid: number
                    meta?: { issues: Array<{ id: number; body: string | null }> }
                }>
            >
        >()
        const sorted = rows.map((r) => ({ pid: r.pid, issues: [...r.meta!.issues].sort((a, b) => a.id - b.id) }))
        expect('body' in sorted[0]!.issues[0]!).toBe(true)
        expect(sorted).toEqual([
            {
                pid: 1,
                issues: [
                    { id: 1, body: null },
                    { id: 2, body: 'Use new tokens' },
                ],
            },
        ])
    })

    test('aggregate-as-array-projecting-optional-values-as-nullable-then-allow-when', async () => {
        // The `allowWhen(true, …)` gate also reconstructs the value source; the
        // present-null element projection must survive it too. Allowed → emits
        // normally and the null `body` stays present-as-`null`.
        ctx.mockNext([
            {
                pid: 1,
                issues: [
                    { id: 1, body: null },
                    { id: 2, body: 'Use new tokens' },
                ],
            },
        ])
        const tIssueLeft = tIssue.forUseInLeftJoin()
        const query = ctx.conn
            .selectFrom(tProject)
            .leftJoin(tIssueLeft)
            .on(tIssueLeft.projectId.equals(tProject.id))
            .where(tProject.id.equals(1))
            .select({
                pid: tProject.id,
                issues: ctx.conn
                    .aggregateAsArray({ id: tIssueLeft.id, body: tIssueLeft.body })
                    .projectingOptionalValuesAsNullable()
                    .allowWhen(true, 'aggregate-allow-when-open'),
            })
            .groupBy('pid')

        expect(isQueryAllowed(query)).toBe(true)
        const rows = await query.executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as pid, concat('[', string_agg(concat('{', '"id": ', isnull(convert(nvarchar(41), issue.id), 'null'), ', "body": ', isnull('"' + string_escape(convert(nvarchar(max), issue.body), 'json') + '"', 'null'), '}'), ','), ']') as issues from project left join issue on issue.project_id = project.id where project.id = @0 group by project.id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    pid: number
                    issues: Array<{ id: number; body: string | null }>
                }>
            >
        >()
        const sorted = rows.map((r) => ({ pid: r.pid, issues: [...r.issues].sort((a, b) => a.id - b.id) }))
        expect('body' in sorted[0]!.issues[0]!).toBe(true)
        expect(sorted).toEqual([
            {
                pid: 1,
                issues: [
                    { id: 1, body: null },
                    { id: 2, body: 'Use new tokens' },
                ],
            },
        ])
    })

    test('inline-aggregated-array-projecting-optional-values-as-nullable-then-use-empty-array-for-no-value', async () => {
        // The inline (`forUseAsInlineAggregatedArrayValue()`) sibling: the SELECT
        // builder carries the projecting flag onto the value source, and a modifier
        // chained on that value source must keep the present-null element leaf.
        ctx.mockNext({
            pid: 1,
            issues: [
                { id: 1, body: null },
                { id: 2, body: 'Use new tokens' },
            ],
        })
        const issues = ctx.conn
            .subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .select({ id: tIssue.id, body: tIssue.body })
            .projectingOptionalValuesAsNullable()
            .forUseAsInlineAggregatedArrayValue()
            .useEmptyArrayForNoValue()
        const row = await ctx.conn.selectFrom(tProject).where(tProject.id.equals(1)).select({ pid: tProject.id, issues }).executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as pid, (select id as id, body as body from issue where project_id = project.id for json path) as issues from project where id = @0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof row,
                {
                    pid: number
                    issues: Array<{ id: number; body: string | null }>
                }
            >
        >()
        const sorted = [...row.issues].sort((a, b) => a.id - b.id)
        expect('body' in sorted[0]!).toBe(true)
        expect(sorted).toEqual([
            { id: 1, body: null },
            { id: 2, body: 'Use new tokens' },
        ])
    })

    test('inline-aggregated-array-projecting-optional-values-as-nullable-then-as-optional-non-empty-array', async () => {
        // An inline aggregated array (`forUseAsInlineAggregatedArrayValue()`) built with
        // `projectingOptionalValuesAsNullable()`, then `asOptionalNonEmptyArray()`: the modifier
        // flips the array to optional (`issues?`) while each element still surfaces its optional
        // `body` leaf present-as-`null` (not dropped).
        ctx.mockNext({
            pid: 1,
            issues: [
                { id: 1, body: null },
                { id: 2, body: 'Use new tokens' },
            ],
        })
        const issues = ctx.conn
            .subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .select({ id: tIssue.id, body: tIssue.body })
            .projectingOptionalValuesAsNullable()
            .forUseAsInlineAggregatedArrayValue()
            .asOptionalNonEmptyArray()
        const row = await ctx.conn.selectFrom(tProject).where(tProject.id.equals(1)).select({ pid: tProject.id, issues }).executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as pid, (select id as id, body as body from issue where project_id = project.id for json path) as issues from project where id = @0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof row,
                {
                    pid: number
                    issues?: Array<{ id: number; body: string | null }>
                }
            >
        >()
        const sorted = [...row.issues!].sort((a, b) => a.id - b.id)
        expect('body' in sorted[0]!).toBe(true)
        expect(sorted).toEqual([
            { id: 1, body: null },
            { id: 2, body: 'Use new tokens' },
        ])
    })

    test('inline-aggregated-array-projecting-optional-values-as-nullable-then-as-required-in-optional-object', async () => {
        // An inline aggregated array (`forUseAsInlineAggregatedArrayValue()`) built with
        // `projectingOptionalValuesAsNullable()`, then `asRequiredInOptionalObject()`: it is the
        // required member of an optional `meta` object, and each element still surfaces its
        // optional `body` leaf present-as-`null`. Project 1 has issues, so `meta` is present.
        ctx.mockNext({
            pid: 1,
            'meta.issues': [
                { id: 1, body: null },
                { id: 2, body: 'Use new tokens' },
            ],
        })
        const issues = ctx.conn
            .subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .select({ id: tIssue.id, body: tIssue.body })
            .projectingOptionalValuesAsNullable()
            .forUseAsInlineAggregatedArrayValue()
            .asRequiredInOptionalObject()
        const row = await ctx.conn.selectFrom(tProject).where(tProject.id.equals(1)).select({ pid: tProject.id, meta: { issues } }).executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as pid, (select id as id, body as body from issue where project_id = project.id for json path) as [meta.issues] from project where id = @0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof row,
                {
                    pid: number
                    meta?: { issues: Array<{ id: number; body: string | null }> }
                }
            >
        >()
        const sorted = [...row.meta!.issues].sort((a, b) => a.id - b.id)
        expect('body' in sorted[0]!).toBe(true)
        expect(sorted).toEqual([
            { id: 1, body: null },
            { id: 2, body: 'Use new tokens' },
        ])
    })

    test('inline-query-value-one-column-projecting-optional-values-as-nullable', async () => {
        // Regression: a one-column select whose single column is a projecting
        // aggregate, consumed via `forUseAsInlineQueryValue()`. The
        // `projectingOptionalValuesAsNullable()` flag lives on the aggregate value
        // source; `forUseAsInlineQueryValue()` must carry it onto the inline value so
        // each element keeps its optional `body` leaf present-as-`null`, not dropped.
        ctx.mockNext({
            pid: 1,
            issues: [
                { id: 1, body: null },
                { id: 2, body: 'Use new tokens' },
            ],
        })
        const issues = ctx.conn
            .subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .selectOneColumn(ctx.conn.aggregateAsArray({ id: tIssue.id, body: tIssue.body }).projectingOptionalValuesAsNullable())
            .forUseAsInlineQueryValue()
        const row = await ctx.conn.selectFrom(tProject).where(tProject.id.equals(1)).select({ pid: tProject.id, issues }).executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as pid, (select concat('[', string_agg(concat('{', '"id": ', convert(nvarchar(41), id), ', "body": ', isnull('"' + string_escape(convert(nvarchar(max), body), 'json') + '"', 'null'), '}'), ','), ']') as result from issue where project_id = project.id) as issues from project where id = @0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof row,
                {
                    pid: number
                    issues?: Array<{ id: number; body: string | null }>
                }
            >
        >()
        const sorted = [...row.issues!].sort((a, b) => a.id - b.id)
        expect('body' in sorted[0]!).toBe(true)
        expect(sorted).toEqual([
            { id: 1, body: null },
            { id: 2, body: 'Use new tokens' },
        ])
    })

    test('inline-query-value-one-column-projecting-optional-values-as-nullable-then-allow-when', async () => {
        // The `allowWhen(true, …)` gate wraps the inline value; the present-null
        // element projection (and the aggregated-array handling itself) must survive
        // the wrap. Allowed → emits normally and the null `body` stays present-as-`null`.
        ctx.mockNext({
            pid: 1,
            issues: [
                { id: 1, body: null },
                { id: 2, body: 'Use new tokens' },
            ],
        })
        const issues = ctx.conn
            .subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .selectOneColumn(ctx.conn.aggregateAsArray({ id: tIssue.id, body: tIssue.body }).projectingOptionalValuesAsNullable())
            .forUseAsInlineQueryValue()
            .allowWhen(true, 'inline-query-value-allow-when-open')
        const query = ctx.conn.selectFrom(tProject).where(tProject.id.equals(1)).select({ pid: tProject.id, issues })

        expect(isQueryAllowed(query)).toBe(true)
        const row = await query.executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as pid, (select concat('[', string_agg(concat('{', '"id": ', convert(nvarchar(41), id), ', "body": ', isnull('"' + string_escape(convert(nvarchar(max), body), 'json') + '"', 'null'), '}'), ','), ']') as result from issue where project_id = project.id) as issues from project where id = @0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof row,
                {
                    pid: number
                    issues?: Array<{ id: number; body: string | null }>
                }
            >
        >()
        const sorted = [...row.issues!].sort((a, b) => a.id - b.id)
        expect('body' in sorted[0]!).toBe(true)
        expect(sorted).toEqual([
            { id: 1, body: null },
            { id: 2, body: 'Use new tokens' },
        ])
    })

    test('inline-query-value-one-column-projecting-optional-values-as-nullable-then-disallow-when', async () => {
        // The `disallowWhen(false, …)` gate is the mirror of `allowWhen(true, …)`:
        // the gate is open, so the inline value keeps both its aggregated-array
        // handling and the present-null element projection.
        ctx.mockNext({
            pid: 1,
            issues: [
                { id: 1, body: null },
                { id: 2, body: 'Use new tokens' },
            ],
        })
        const issues = ctx.conn
            .subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .selectOneColumn(ctx.conn.aggregateAsArray({ id: tIssue.id, body: tIssue.body }).projectingOptionalValuesAsNullable())
            .forUseAsInlineQueryValue()
            .disallowWhen(false, 'inline-query-value-disallow-when-open')
        const query = ctx.conn.selectFrom(tProject).where(tProject.id.equals(1)).select({ pid: tProject.id, issues })

        expect(isQueryAllowed(query)).toBe(true)
        const row = await query.executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as pid, (select concat('[', string_agg(concat('{', '"id": ', convert(nvarchar(41), id), ', "body": ', isnull('"' + string_escape(convert(nvarchar(max), body), 'json') + '"', 'null'), '}'), ','), ']') as result from issue where project_id = project.id) as issues from project where id = @0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof row,
                {
                    pid: number
                    issues?: Array<{ id: number; body: string | null }>
                }
            >
        >()
        const sorted = [...row.issues!].sort((a, b) => a.id - b.id)
        expect('body' in sorted[0]!).toBe(true)
        expect(sorted).toEqual([
            { id: 1, body: null },
            { id: 2, body: 'Use new tokens' },
        ])
    })

    test('aggregate-as-array-projecting-optional-values-as-nullable-then-disallow-when', async () => {
        // `disallowWhen(false, …)` leaves the value source allowed. The gate rebuilds the
        // value source, and the rebuilt element projection keeps its optional `body` leaf
        // present-as-`null` rather than dropping it.
        ctx.mockNext([
            {
                pid: 1,
                issues: [
                    { id: 1, body: null },
                    { id: 2, body: 'Use new tokens' },
                ],
            },
        ])
        const tIssueLeft = tIssue.forUseInLeftJoin()
        const query = ctx.conn
            .selectFrom(tProject)
            .leftJoin(tIssueLeft)
            .on(tIssueLeft.projectId.equals(tProject.id))
            .where(tProject.id.equals(1))
            .select({
                pid: tProject.id,
                issues: ctx.conn
                    .aggregateAsArray({ id: tIssueLeft.id, body: tIssueLeft.body })
                    .projectingOptionalValuesAsNullable()
                    .disallowWhen(false, 'aggregate-disallow-when-open'),
            })
            .groupBy('pid')

        expect(isQueryAllowed(query)).toBe(true)
        const rows = await query.executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as pid, concat('[', string_agg(concat('{', '"id": ', isnull(convert(nvarchar(41), issue.id), 'null'), ', "body": ', isnull('"' + string_escape(convert(nvarchar(max), issue.body), 'json') + '"', 'null'), '}'), ','), ']') as issues from project left join issue on issue.project_id = project.id where project.id = @0 group by project.id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    pid: number
                    issues: Array<{ id: number; body: string | null }>
                }>
            >
        >()
        const sorted = rows.map((r) => ({ pid: r.pid, issues: [...r.issues].sort((a, b) => a.id - b.id) }))
        expect('body' in sorted[0]!.issues[0]!).toBe(true)
        expect(sorted).toEqual([
            {
                pid: 1,
                issues: [
                    { id: 1, body: null },
                    { id: 2, body: 'Use new tokens' },
                ],
            },
        ])
    })

    test('inline-aggregated-array-projecting-optional-values-as-nullable-then-allow-when', async () => {
        // An inline aggregated array (`forUseAsInlineAggregatedArrayValue()`) built with
        // `projectingOptionalValuesAsNullable()` and gated with `allowWhen(true, …)`. The open
        // gate rebuilds the value source keeping the required-array shape and the present-null
        // `body` leaf.
        ctx.mockNext({
            pid: 1,
            issues: [
                { id: 1, body: null },
                { id: 2, body: 'Use new tokens' },
            ],
        })
        const issues = ctx.conn
            .subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .select({ id: tIssue.id, body: tIssue.body })
            .projectingOptionalValuesAsNullable()
            .forUseAsInlineAggregatedArrayValue()
            .allowWhen(true, 'inline-aggregated-array-allow-when-open')
        const query = ctx.conn.selectFrom(tProject).where(tProject.id.equals(1)).select({ pid: tProject.id, issues })

        expect(isQueryAllowed(query)).toBe(true)
        const row = await query.executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as pid, (select id as id, body as body from issue where project_id = project.id for json path) as issues from project where id = @0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof row,
                {
                    pid: number
                    issues: Array<{ id: number; body: string | null }>
                }
            >
        >()
        const sorted = [...row.issues].sort((a, b) => a.id - b.id)
        expect('body' in sorted[0]!).toBe(true)
        expect(sorted).toEqual([
            { id: 1, body: null },
            { id: 2, body: 'Use new tokens' },
        ])
    })

    test('inline-aggregated-array-projecting-optional-values-as-nullable-then-disallow-when', async () => {
        // An inline aggregated array (`forUseAsInlineAggregatedArrayValue()`) built with
        // `projectingOptionalValuesAsNullable()` and gated with `disallowWhen(false, …)`. The
        // open gate rebuilds the value source keeping the required-array shape and the
        // present-null `body` leaf.
        ctx.mockNext({
            pid: 1,
            issues: [
                { id: 1, body: null },
                { id: 2, body: 'Use new tokens' },
            ],
        })
        const issues = ctx.conn
            .subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .select({ id: tIssue.id, body: tIssue.body })
            .projectingOptionalValuesAsNullable()
            .forUseAsInlineAggregatedArrayValue()
            .disallowWhen(false, 'inline-aggregated-array-disallow-when-open')
        const query = ctx.conn.selectFrom(tProject).where(tProject.id.equals(1)).select({ pid: tProject.id, issues })

        expect(isQueryAllowed(query)).toBe(true)
        const row = await query.executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as pid, (select id as id, body as body from issue where project_id = project.id for json path) as issues from project where id = @0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof row,
                {
                    pid: number
                    issues: Array<{ id: number; body: string | null }>
                }
            >
        >()
        const sorted = [...row.issues].sort((a, b) => a.id - b.id)
        expect('body' in sorted[0]!).toBe(true)
        expect(sorted).toEqual([
            { id: 1, body: null },
            { id: 2, body: 'Use new tokens' },
        ])
    })

    test('null-aggregate-as-array-then-as-optional-non-empty-array', async () => {
        // The NULL variant from `onlyWhenOrNull(false)` emits a literal NULL, so
        // the optional non-empty array is always absent.
        ctx.mockNext([{ pid: 1, titles: null }])
        const tIssueLeft = tIssue.forUseInLeftJoin()
        const rows = await ctx.conn
            .selectFrom(tProject)
            .leftJoin(tIssueLeft)
            .on(tIssueLeft.projectId.equals(tProject.id))
            .where(tProject.id.equals(1))
            .select({
                pid: tProject.id,
                titles: ctx.conn.aggregateAsArrayOfOneColumn(tIssueLeft.title).onlyWhenOrNull(false).asOptionalNonEmptyArray(),
            })
            .groupBy('pid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as pid, null as titles from project left join issue on issue.project_id = project.id where project.id = @0 group by project.id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ pid: number; titles?: string[] }>>>()
        expect(rows).toEqual([{ pid: 1 }])
    })

    test('aggregate-as-array-of-one-column-as-optional-non-empty-array-drops-null-elements', async () => {
        // NULL elements are skipped, and an array left empty is absent. Project 1
        // has bodies [NULL, 'Use new tokens']; project 2's only issue has no body.
        ctx.mockNext([
            { projectId: 1, bodies: [null, 'Use new tokens'] },
            { projectId: 2, bodies: [null] },
        ])
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.projectId.in([1, 2]))
            .select({
                projectId: tIssue.projectId,
                bodies: ctx.conn.aggregateAsArrayOfOneColumn(tIssue.body).asOptionalNonEmptyArray(),
            })
            .groupBy('projectId')
            .orderBy('projectId')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project_id as projectId, concat('[', string_agg(isnull('"' + string_escape(convert(nvarchar(max), body), 'json') + '"', 'null'), ','), ']') as bodies from issue where project_id in (@0, @1) group by project_id order by projectId"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            2,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ projectId: number; bodies?: string[] }>>>()
        expect(rows).toEqual([{ projectId: 1, bodies: ['Use new tokens'] }, { projectId: 2 }])
        expect('bodies' in rows[1]!).toBe(false)
    })

    // NOT-SUPPORTED: SQL Server rejects an aggregate over a subquery (error 130: 'Cannot perform an aggregate function on an expression containing an aggregate or a subquery'), so `aggregateAsArrayOfOneColumn(<inline aggregated array>)` — which emits an aggregate over the subquery (`string_agg` over `(select … string_agg(…) …)`) — is not executable.
    /*
    test('aggregate-as-array-of-one-column-skips-a-null-inner-aggregated-array', async () => {
        // An array (over the organization's projects) of each project's issue
        // titles. Organization 2 has project 3 (one issue) and project 4 (none):
        // project 4's inner array is NULL and is skipped.
        ctx.mockNext({ organizationId: 2, titlesByProject: [['Document /v2/users'], null] })
        const issueTitles = ctx.conn.subSelectUsing(tProject).from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .selectOneColumn(tIssue.title)
            .forUseAsInlineAggregatedArrayValue()
            .asOptionalNonEmptyArray()
        const row = await ctx.conn.selectFrom(tProject)
            .where(tProject.organizationId.equals(2))
            .select({
                organizationId:  tProject.organizationId,
                titlesByProject: ctx.conn.aggregateAsArrayOfOneColumn(issueTitles),
            })
            .groupBy('organizationId')
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select organization_id as organizationId, concat('[', string_agg(isnull('"' + string_escape(convert(nvarchar(max), (select concat('[', string_agg('"' + string_escape(convert(nvarchar(max), title), 'json') + '"', ','), ']') from issue where project_id = project.id)), 'json') + '"', 'null'), ','), ']') as titlesByProject from project where organization_id = @0 group by organization_id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        assertType<Exact<typeof row, { organizationId: number; titlesByProject: string[][] }>>()
        expect(row).toEqual({ organizationId: 2, titlesByProject: [['Document /v2/users']] })
    })
    */

    // NOT-SUPPORTED: SQL Server rejects an aggregate over a subquery (error 130: 'Cannot perform an aggregate function on an expression containing an aggregate or a subquery'), so `aggregateAsArrayOfOneColumn(<inline aggregated array>)` — which emits an aggregate over the subquery (`string_agg` over `(select … string_agg(…) …)`) — is not executable.
    /*
    test('aggregate-as-array-of-one-column-keeps-an-empty-required-inner-aggregated-array', async () => {
        // An array (over the organization's projects) of each project's issue
        // titles, the inner array required. Organization 2 has project 3 (one
        // issue) and project 4 (none): project 4's inner array is empty and is
        // kept. The order of the projects in the outer array isn't fixed, so the
        // arrays are compared longest first.
        ctx.mockNext({ organizationId: 2, titlesByProject: [['Document /v2/users'], null] })
        const issueTitles = ctx.conn
            .subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .selectOneColumn(tIssue.title)
            .forUseAsInlineAggregatedArrayValue()
        const row = await ctx.conn
            .selectFrom(tProject)
            .where(tProject.organizationId.equals(2))
            .select({
                organizationId: tProject.organizationId,
                titlesByProject: ctx.conn.aggregateAsArrayOfOneColumn(issueTitles),
            })
            .groupBy('organizationId')
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select organization_id as organizationId, concat('[', string_agg('"' + string_escape(convert(nvarchar(max), (select concat('[', string_agg('"' + string_escape(convert(nvarchar(max), title), 'json') + '"', ','), ']') from issue where project_id = project.id)), 'json') + '"', ','), ']') as titlesByProject from project where organization_id = @0 group by organization_id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        assertType<Exact<typeof row, { organizationId: number; titlesByProject: string[][] }>>()
        expect(row.organizationId).toBe(2)
        expect(row.titlesByProject.toSorted((a, b) => b.length - a.length)).toEqual([['Document /v2/users'], []])
    })
    */

    test('inline-aggregated-array-of-an-ordered-inline-aggregated-array', async () => {
        // An inline aggregated array, ordered by project, of each project's issue titles, the inner array required.
        // Organization 2 has project 3 (one issue) and project 4 (none): project 4's inner array is empty. The order by
        // makes the outer array aggregate over a subquery of its rows.
        ctx.mockNext({ result: [['Document /v2/users'], []] })
        const issueTitles = ctx.conn
            .subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .selectOneColumn(tIssue.title)
            .forUseAsInlineAggregatedArrayValue()
        const titlesByProject = ctx.conn
            .selectFrom(tProject)
            .where(tProject.organizationId.equals(2))
            .selectOneColumn(issueTitles)
            .orderBy(tProject.id)
            .forUseAsInlineAggregatedArrayValue()
        const row = await ctx.conn.selectFromNoTable().select({ result: titlesByProject }).executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select (select concat('[', string_agg('"' + string_escape(convert(nvarchar(max), _array_1_.result), 'json') + '"', ','), ']') from (select (select concat('[', string_agg('"' + string_escape(convert(nvarchar(max), title), 'json') + '"', ','), ']') from issue where project_id = project.id) as result from project where organization_id = @0 order by project.id offset 0 rows) as _array_1_) as result"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        assertType<Exact<typeof row, { result: string[][] }>>()
        expect(row).toEqual({ result: [['Document /v2/users'], []] })
    })

    test('inline-query-value-of-an-aggregate-as-array-then-use-empty-array-for-no-value', async () => {
        ctx.mockNext([
            { pid: 3, issues: [{ id: 4, title: 'Document /v2/users' }] },
            { pid: 4, issues: null },
        ])
        const issues = ctx.conn
            .subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .selectOneColumn(ctx.conn.aggregateAsArray({ id: tIssue.id, title: tIssue.title }))
            .forUseAsInlineQueryValue()
            .useEmptyArrayForNoValue()
        const rows = await ctx.conn
            .selectFrom(tProject)
            .where(tProject.organizationId.equals(2))
            .select({ pid: tProject.id, issues })
            .orderBy('pid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as pid, (select concat('[', string_agg(concat('{', '"id": ', convert(nvarchar(41), id), ', "title": ', '"' + string_escape(convert(nvarchar(max), title), 'json') + '"', '}'), ','), ']') as result from issue where project_id = project.id) as issues from project where organization_id = @0 order by pid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ pid: number; issues: Array<{ id: number; title: string }> }>>>()
        expect(rows).toEqual([
            { pid: 3, issues: [{ id: 4, title: 'Document /v2/users' }] },
            { pid: 4, issues: [] },
        ])
    })

    test('inline-query-value-of-an-aggregate-as-array-of-one-column-then-use-empty-array-for-no-value', async () => {
        // `aggregateAsArrayOfOneColumn` of an expression (`title || ' (' || status
        // || ')'`) as a correlated inline query value in the select list, with
        // `useEmptyArrayForNoValue()`. Org 2 has project 3, with issue 4
        // 'Document /v2/users' (closed), and project 4, without issues: its
        // aggregate is NULL and comes back as an empty array.
        ctx.mockNext([
            { pid: 3, titles: JSON.stringify(['Document /v2/users (closed)']) },
            { pid: 4, titles: null },
        ])
        const titles = ctx.conn
            .subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .selectOneColumn(ctx.conn.aggregateAsArrayOfOneColumn(tIssue.title.concat(' (').concat(tIssue.status).concat(')')))
            .forUseAsInlineQueryValue()
            .useEmptyArrayForNoValue()
        const rows = await ctx.conn
            .selectFrom(tProject)
            .where(tProject.organizationId.equals(2))
            .select({ pid: tProject.id, titles })
            .orderBy('pid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as pid, (select concat('[', string_agg('"' + string_escape(convert(nvarchar(max), title + @0 + status + @1), 'json') + '"', ','), ']') as result from issue where project_id = project.id) as titles from project where organization_id = @2 order by pid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            " (",
            ")",
            2,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ pid: number; titles: string[] }>>>()
        expect(rows).toEqual([
            { pid: 3, titles: ['Document /v2/users (closed)'] },
            { pid: 4, titles: [] },
        ])
    })

    test('inline-query-value-of-an-aggregate-as-array-then-as-optional-non-empty-array', async () => {
        ctx.mockNext([
            { pid: 3, issues: [{ id: 4, title: 'Document /v2/users' }] },
            { pid: 4, issues: null },
        ])
        const issues = ctx.conn
            .subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .selectOneColumn(ctx.conn.aggregateAsArray({ id: tIssue.id, title: tIssue.title }))
            .forUseAsInlineQueryValue()
            .asOptionalNonEmptyArray()
        const rows = await ctx.conn
            .selectFrom(tProject)
            .where(tProject.organizationId.equals(2))
            .select({ pid: tProject.id, issues })
            .orderBy('pid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as pid, (select concat('[', string_agg(concat('{', '"id": ', convert(nvarchar(41), id), ', "title": ', '"' + string_escape(convert(nvarchar(max), title), 'json') + '"', '}'), ','), ']') as result from issue where project_id = project.id) as issues from project where organization_id = @0 order by pid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ pid: number; issues?: Array<{ id: number; title: string }> }>>>()
        expect(rows).toEqual([{ pid: 3, issues: [{ id: 4, title: 'Document /v2/users' }] }, { pid: 4 }])
    })

    test('inline-query-value-of-an-aggregate-as-array-then-as-required-in-optional-object', async () => {
        ctx.mockNext([
            { pid: 3, 'meta.issues': [{ id: 4, title: 'Document /v2/users' }] },
            { pid: 4, 'meta.issues': null },
        ])
        const issues = ctx.conn
            .subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .selectOneColumn(ctx.conn.aggregateAsArray({ id: tIssue.id, title: tIssue.title }))
            .forUseAsInlineQueryValue()
            .asRequiredInOptionalObject()
        const rows = await ctx.conn
            .selectFrom(tProject)
            .where(tProject.organizationId.equals(2))
            .select({ pid: tProject.id, meta: { issues } })
            .orderBy('pid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as pid, (select concat('[', string_agg(concat('{', '"id": ', convert(nvarchar(41), id), ', "title": ', '"' + string_escape(convert(nvarchar(max), title), 'json') + '"', '}'), ','), ']') as result from issue where project_id = project.id) as [meta.issues] from project where organization_id = @0 order by pid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ pid: number; meta?: { issues: Array<{ id: number; title: string }> } }>>>()
        expect(rows).toEqual([{ pid: 3, meta: { issues: [{ id: 4, title: 'Document /v2/users' }] } }, { pid: 4 }])
    })

    test('one-column-aggregate-of-one-column-executed-directly', async () => {
        // The query's only column is the aggregated array. Releases 1 and 3
        // have a download count (4200000042 and 100); release 2 has none.
        ctx.mockNext([4200000042, 100])
        const counts = await ctx.conn
            .selectFrom(vReleaseOverview)
            .where(vReleaseOverview.downloadCount.isNotNull())
            .selectOneColumn(ctx.conn.aggregateAsArrayOfOneColumn(vReleaseOverview.downloadCount))
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select concat('[', string_agg(isnull('"' + convert(nvarchar(41), download_count) + '"', 'null'), ','), ']') as result from release_overview where download_count is not null"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof counts, bigint[]>>()
        // the array aggregate has no ORDER BY, so the array order is not deterministic
        // on the real engine — sort it before comparing.
        expect([...counts].sort()).toEqual([100n, 4200000042n])
    })

    test('one-column-aggregate-of-objects-executed-directly', async () => {
        // Project 1 has issues 1 ('Update hero copy') and 2 ('Redesign navbar').
        ctx.mockNext([
            { id: 1, title: 'Update hero copy' },
            { id: 2, title: 'Redesign navbar' },
        ])
        const issues = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.projectId.equals(1))
            .selectOneColumn(ctx.conn.aggregateAsArray({ id: tIssue.id, title: tIssue.title }))
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select concat('[', string_agg(concat('{', '"id": ', convert(nvarchar(41), id), ', "title": ', '"' + string_escape(convert(nvarchar(max), title), 'json') + '"', '}'), ','), ']') as result from issue where project_id = @0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof issues, Array<{ id: number; title: string }>>>()
        expect([...issues].sort((a, b) => a.id - b.id)).toEqual([
            { id: 1, title: 'Update hero copy' },
            { id: 2, title: 'Redesign navbar' },
        ])
    })

    test('one-column-aggregate-none-or-one-without-rows', async () => {
        // No issue belongs to project 99. Without group by the aggregate still
        // returns one row, whose array is empty.
        ctx.mockNext(null)
        const titles = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.projectId.equals(99))
            .selectOneColumn(ctx.conn.aggregateAsArrayOfOneColumn(tIssue.title))
            .executeSelectNoneOrOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select concat('[', string_agg('"' + string_escape(convert(nvarchar(max), title), 'json') + '"', ','), ']') as result from issue where project_id = @0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            99,
          ]
        `)
        assertType<Exact<typeof titles, string[] | null>>()
        expect(titles).toEqual([])
    })

    test('one-column-aggregate-many-groups-executed-directly', async () => {
        // One array of titles per project with issues: project 1 has two,
        // projects 2 and 3 have one each.
        ctx.mockNext([['Update hero copy', 'Redesign navbar'], ['Migrate to ESM'], ['Document /v2/users']])
        const titlesPerProject = await ctx.conn
            .selectFrom(tIssue)
            .groupBy(tIssue.projectId)
            .selectOneColumn(ctx.conn.aggregateAsArrayOfOneColumn(tIssue.title))
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select concat('[', string_agg('"' + string_escape(convert(nvarchar(max), title), 'json') + '"', ','), ']') as result from issue group by project_id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof titlesPerProject, string[][]>>()
        // neither the groups nor the arrays have an order: sort both.
        expect(titlesPerProject.map((titles) => [...titles].sort()).sort((a, b) => a[0]!.localeCompare(b[0]!))).toEqual([
            ['Document /v2/users'],
            ['Migrate to ESM'],
            ['Redesign navbar', 'Update hero copy'],
        ])
    })
})
