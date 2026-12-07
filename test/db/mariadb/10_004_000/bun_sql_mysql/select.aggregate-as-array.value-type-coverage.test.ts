// `aggregateAsArray` / `aggregateAsArrayOfOneColumn` across value types
// the existing tests don't exercise (`boolean`, `localDateTime`,
// optional `localDateTime`). On dialects that build JSON through a
// per-value-type switch, each type emits a distinct JSON-escaping SQL
// shape, and the optional-wrapper is reached only when the column is
// `optional` — covered by the `aggregate-of-optional-local-date-time`
// test below. The test runs on every dialect; only the inline snapshots
// diverge. `int` / `string` aggregations are already covered elsewhere,
// so this file deliberately avoids re-doing them to stay focused on the
// gaps.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssue, tIssueWorklog, tProject, tProjectRelease, tProjectReview, vReleaseOverview, type ReleaseTag, tWebhookEvent } from '../../domain/connection.js'
import { ctx } from './setup.js'

void tProjectRelease

void tWebhookEvent
describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-boolean-column-as-array', async () => {
        // `aggregateAsArrayOfOneColumn(tProjectLeftJoin.published)` —
        // pins the `boolean` case in the SqlServer JSON switch. On
        // every other dialect, just confirms the JSON-array emission
        // for a boolean column.
        ctx.mockNext([{ id: 1, published: [true, true] }])

        const tProjectLeftJoin = tProject.forUseInLeftJoin()
        const rows = await ctx.conn.selectFrom(tIssue)
            .leftJoin(tProjectLeftJoin).on(tProjectLeftJoin.id.equals(tIssue.projectId))
            .where(tIssue.id.equals(1))
            .select({
                id:        tIssue.id,
                published: ctx.conn.aggregateAsArrayOfOneColumn(tProjectLeftJoin.published),
            })
            .groupBy('id')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select issue.id as id, cast(json_arrayagg((project.published = 't')) as char) as published from issue left join project on project.id = issue.project_id where issue.id = ? group by issue.id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; published: boolean[] }>>>()
        if (!ctx.realDbEnabled) {
            expect(rows).toEqual([{ id: 1, published: [true, true] }])
        } else {
            expect(rows.length).toBe(1)
            expect(rows[0]!.id).toBe(1)
            expect(Array.isArray(rows[0]!.published)).toBe(true)
        }
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-local-date-time-column-as-array', async () => {
        // Exercises the `localDateTime` value type in the JSON
        // aggregate. On dialects with a per-type JSON switch this is the
        // path that formats the timestamp for ISO 8601; the exact form
        // is pinned by the snapshot below.
        ctx.mockNext([
            { projectId: 1, createdAts: [new Date('2024-01-01T00:00:00Z'), new Date('2024-01-02T00:00:00Z')] },
        ])

        const rows = await ctx.conn.selectFrom(tIssue)
            .where(tIssue.projectId.equals(1))
            .select({
                projectId:  tIssue.projectId,
                createdAts: ctx.conn.aggregateAsArrayOfOneColumn(tIssue.createdAt),
            })
            .groupBy('projectId')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select project_id as projectId, cast(json_arrayagg(created_at) as char) as createdAts from issue where project_id = ? group by project_id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ projectId: number; createdAts: Date[] }>>>()
        if (!ctx.realDbEnabled) {
            expect(rows.length).toBe(1)
            expect(rows[0]!.createdAts.length).toBe(2)
        } else {
            expect(rows.length).toBeGreaterThan(0)
            expect(Array.isArray(rows[0]!.createdAts)).toBe(true)
        }
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-local-date-column-as-array', async () => {
        // A `localDate` leaf in the JSON aggregate. Oracle serialises a `DATE` there WITH a
        // midnight time — "2024-03-04T00:00:00" — not the bare "2024-03-04" the other dialects
        // emit, so the `localDate` marshaller must tolerate the time component (else it built an
        // Invalid Date and threw). `tIssueWorklog.workDate` is `localDate`; worklogs 1 and 3 both
        // belong to issue 1 (2024-03-04 and 2024-03-06).
        ctx.mockNext([{ issueId: 1, dates: [new Date('2024-03-04T00:00:00Z'), new Date('2024-03-06T00:00:00Z')] }])
        const rows = await ctx.conn.selectFrom(tIssueWorklog)
            .where(tIssueWorklog.issueId.equals(1))
            .select({
                issueId: tIssueWorklog.issueId,
                dates:   ctx.conn.aggregateAsArrayOfOneColumn(tIssueWorklog.workDate),
            })
            .groupBy('issueId')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select issue_id as issueId, cast(json_arrayagg(work_date) as char) as dates from issue_worklog where issue_id = ? group by issue_id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ issueId: number; dates: Date[] }>>>()
        expect(rows.length).toBe(1)
        expect(Array.isArray(rows[0]!.dates)).toBe(true)
        const sorted = [...rows[0]!.dates].sort((a, b) => a.getTime() - b.getTime())
        expect(sorted.map(d => d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1) + '-' + d.getUTCDate())).toEqual(['2024-3-4', '2024-3-6'])
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-optional-local-date-time-column-as-array', async () => {
        // `tProject.archivedAt` is `optional` — on dialects with a
        // per-type JSON switch the per-element SQL is wrapped to
        // preserve NULLs; the exact form is pinned by the snapshot below.
        // The seed has project 4 archived and projects 1–3 not — at
        // least one NULL is present in the aggregate.
        ctx.mockNext([
            { id: 1, archivedAts: [null] },
        ])

        const tProjectLeftJoin = tProject.forUseInLeftJoin()
        const rows = await ctx.conn.selectFrom(tIssue)
            .leftJoin(tProjectLeftJoin).on(tProjectLeftJoin.id.equals(tIssue.projectId))
            .where(tIssue.id.equals(1))
            .select({
                id:          tIssue.id,
                archivedAts: ctx.conn.aggregateAsArrayOfOneColumn(tProjectLeftJoin.archivedAt),
            })
            .groupBy('id')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select issue.id as id, cast(json_arrayagg(project.archived_at) as char) as archivedAts from issue left join project on project.id = issue.project_id where issue.id = ? group by issue.id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; archivedAts: Date[] }>>>()
        if (!ctx.realDbEnabled) {
            expect(rows.length).toBe(1)
        } else {
            expect(rows.length).toBe(1)
            expect(Array.isArray(rows[0]!.archivedAts)).toBe(true)
        }
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-bigint-column-as-array', async () => {
        // Exercises the `bigint` value type in the JSON aggregate. Every number in
        // a JSON document is an IEEE-754 double once parsed, so the two seeded
        // values are BEYOND 2^53 (both odd, so a plain JSON number would round each
        // to the wrong even neighbour). The library reads the aggregate as a raw
        // JSON string and parses it WITHOUT rounding — numbers become strings, which
        // the `bigint` marshaller re-reads exactly via BigInt(string) — so the digits
        // survive; the exact SQL is pinned by the snapshot below. `tIssue.viewCount`
        // is `bigint`.
        //
        // The seed leaves `view_count` at its `0n` default, which would
        // make the asserted aggregate trivially `[0n, 0n]`. We UPDATE
        // project 1's issues to distinct values inside `withRollback`
        // so the assertion actually exercises bigint marshalling; the
        // rollback at the end reverts the seed for the next test.
        // `aggregateAsArrayOfOneColumn` does not expose an ORDER BY for
        // the JSON aggregate, so we sort the inner array in JS before
        // comparing to be insensitive to the per-dialect ordering.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ viewCount: 9007199254740993n }).where(tIssue.id.equals(1)).executeUpdate()
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ viewCount: 9007199254740995n }).where(tIssue.id.equals(2)).executeUpdate()

            ctx.mockNext([{ projectId: 1, views: [9007199254740993n, 9007199254740995n] }])
            const rows = await ctx.conn.selectFrom(tIssue)
                .where(tIssue.projectId.equals(1))
                .select({
                    projectId: tIssue.projectId,
                    views:     ctx.conn.aggregateAsArrayOfOneColumn(tIssue.viewCount),
                })
                .groupBy('projectId')
                .executeSelectMany()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"select project_id as projectId, cast(json_arrayagg(view_count) as char) as views from issue where project_id = ? group by project_id"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<Exact<typeof rows, Array<{ projectId: number; views: bigint[] }>>>()
            const sorted = rows.map(r => ({ ...r, views: [...r.views].sort((a, b) => Number(a - b)) }))
            expect(sorted).toEqual([{ projectId: 1, views: [9007199254740993n, 9007199254740995n] }])
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-optional-double-column-as-array', async () => {
        // Pins the `double` case in the SqlServer JSON switch. Optional
        // wrapper (`isnull(..., 'null')`) is exercised by the
        // optional-localDateTime test; here we focus on the type
        // branch. `tIssue.estimatedHours` is `optionalColumn('double')`.
        // The aggregate strips NULLs from the projected array (its
        // result type is `number[]`, not `(number | null)[]`).
        //
        // The seed sets every `estimated_hours` to NULL, which would
        // collapse the aggregate to `[]` and trivialise the per-type
        // assertion. We UPDATE project 1's two issues to distinct
        // values inside `withRollback` so the assertion exercises
        // double marshalling end-to-end. JSON aggregate order isn't
        // guaranteed, so we sort the inner array in JS before
        // comparing.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ estimatedHours: 4.5 }).where(tIssue.id.equals(1)).executeUpdate()
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ estimatedHours: 12.0 }).where(tIssue.id.equals(2)).executeUpdate()

            ctx.mockNext([{ projectId: 1, hours: [4.5, 12.0] }])
            const rows = await ctx.conn.selectFrom(tIssue)
                .where(tIssue.projectId.equals(1))
                .select({
                    projectId: tIssue.projectId,
                    hours:     ctx.conn.aggregateAsArrayOfOneColumn(tIssue.estimatedHours),
                })
                .groupBy('projectId')
                .executeSelectMany()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"select project_id as projectId, cast(json_arrayagg(estimated_hours) as char) as hours from issue where project_id = ? group by project_id"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<Exact<typeof rows, Array<{ projectId: number; hours: number[] }>>>()
            const sorted = rows.map(r => ({ ...r, hours: [...r.hours].sort((a, b) => a - b) }))
            expect(sorted).toEqual([{ projectId: 1, hours: [4.5, 12.0] }])
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-scientific-double-column-as-array', async () => {
        // A double of small magnitude is written in scientific notation inside the JSON aggregate
        // (`1.5e-08`, `2.5e-10`) and read back exactly; the test above pins the SQL.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ estimatedHours: 1.5e-8 }).where(tIssue.id.equals(1)).executeUpdate()
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ estimatedHours: 2.5e-10 }).where(tIssue.id.equals(2)).executeUpdate()

            ctx.mockNext([{ projectId: 1, hours: [1.5e-8, 2.5e-10] }])
            const rows = await ctx.conn.selectFrom(tIssue)
                .where(tIssue.projectId.equals(1))
                .select({
                    projectId: tIssue.projectId,
                    hours:     ctx.conn.aggregateAsArrayOfOneColumn(tIssue.estimatedHours),
                })
                .groupBy('projectId')
                .executeSelectMany()

            assertType<Exact<typeof rows, Array<{ projectId: number; hours: number[] }>>>()
            const sorted = rows.map(r => ({ ...r, hours: [...r.hours].sort((a, b) => a - b) }))
            expect(sorted).toEqual([{ projectId: 1, hours: [2.5e-10, 1.5e-8] }])
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-full-precision-double-column-as-array', async () => {
        // A double that needs 17 significant digits to be read back (0.1 + 0.2 and
        // 1.2345678901234568e20) keeps every digit inside the JSON of the aggregate.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ estimatedHours: 0.30000000000000004 }).where(tIssue.id.equals(1)).executeUpdate()
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ estimatedHours: 1.2345678901234568e20 }).where(tIssue.id.equals(2)).executeUpdate()

            ctx.mockNext([{ projectId: 1, hours: [0.30000000000000004, 1.2345678901234568e20] }])
            const rows = await ctx.conn.selectFrom(tIssue)
                .where(tIssue.projectId.equals(1))
                .select({
                    projectId: tIssue.projectId,
                    hours:     ctx.conn.aggregateAsArrayOfOneColumn(tIssue.estimatedHours),
                })
                .groupBy('projectId')
                .executeSelectMany()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"select project_id as projectId, cast(json_arrayagg(estimated_hours) as char) as hours from issue where project_id = ? group by project_id"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<Exact<typeof rows, Array<{ projectId: number; hours: number[] }>>>()
            const sorted = rows.map(r => ({ ...r, hours: [...r.hours].sort((a, b) => a - b) }))
            expect(sorted).toEqual([{ projectId: 1, hours: [0.30000000000000004, 1.2345678901234568e20] }])
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-object-with-full-precision-double-as-inline-array', async () => {
        // The inline aggregated array of a select of objects with a double that needs 17
        // significant digits to be read back: every digit is kept inside the JSON.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ estimatedHours: 0.30000000000000004 }).where(tIssue.id.equals(1)).executeUpdate()
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ estimatedHours: 1.2345678901234568e20 }).where(tIssue.id.equals(2)).executeUpdate()

            const issues = ctx.conn.subSelectUsing(tProject).from(tIssue)
                .where(tIssue.projectId.equals(tProject.id))
                .select({ id: tIssue.id, hours: tIssue.estimatedHours })
                .forUseAsInlineAggregatedArrayValue()

            ctx.mockNext({ id: 1, issues: [{ id: 1, hours: 0.30000000000000004 }, { id: 2, hours: 1.2345678901234568e20 }] })
            const row = await ctx.conn.selectFrom(tProject)
                .where(tProject.id.equals(1))
                .select({ id: tProject.id, issues })
                .executeSelectOne()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(json_object('id', id, 'hours', estimated_hours)) from issue where project_id = project.id) as char) as issues from project where id = ?"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<Exact<typeof row, { id: number; issues: Array<{ id: number; hours?: number }> }>>()
            const sorted = { ...row, issues: [...row.issues].sort((a, b) => a.id - b.id) }
            expect(sorted).toEqual({ id: 1, issues: [{ id: 1, hours: 0.30000000000000004 }, { id: 2, hours: 1.2345678901234568e20 }] })
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-object-with-double-as-inline-array-ordered-by-the-double', async () => {
        // The inline aggregated array of objects ordered by a double: 1e-5, 2 and 10 are in
        // numeric order, and in another order as text ('1e-05', '10', '2').
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ estimatedHours: 10 }).where(tIssue.id.equals(1)).executeUpdate()
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ estimatedHours: 0.00001 }).where(tIssue.id.equals(2)).executeUpdate()
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ estimatedHours: 2 }).where(tIssue.id.equals(3)).executeUpdate()

            const issues = ctx.conn.subSelectUsing(tProject).from(tIssue)
                .where(tIssue.projectId.lessOrEqual(tProject.id))
                .select({ id: tIssue.id, hours: tIssue.estimatedHours })
                .orderBy('hours')
                .forUseAsInlineAggregatedArrayValue()

            ctx.mockNext({ id: 2, issues: [{ id: 2, hours: 0.00001 }, { id: 3, hours: 2 }, { id: 1, hours: 10 }] })
            const row = await ctx.conn.selectFrom(tProject)
                .where(tProject.id.equals(2))
                .select({ id: tProject.id, issues })
                .executeSelectOne()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(json_object('id', id, 'hours', estimated_hours) order by estimated_hours) from issue where project_id <= project.id) as char) as issues from project where id = ?"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                2,
              ]
            `)
            assertType<Exact<typeof row, { id: number; issues: Array<{ id: number; hours?: number }> }>>()
            expect(row).toEqual({ id: 2, issues: [{ id: 2, hours: 0.00001 }, { id: 3, hours: 2 }, { id: 1, hours: 10 }] })
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-full-precision-double-column-as-distinct-array', async () => {
        // Two rows with the same double that needs 17 significant digits to be read back:
        // the distinct aggregate keeps one, with every digit.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ estimatedHours: 0.30000000000000004 }).where(tIssue.projectId.equals(1)).executeUpdate()

            ctx.mockNext([{ projectId: 1, hours: [0.30000000000000004] }])
            const rows = await ctx.conn.selectFrom(tIssue)
                .where(tIssue.projectId.equals(1))
                .select({
                    projectId: tIssue.projectId,
                    hours:     ctx.conn.aggregateAsArrayOfOneColumnDistinct(tIssue.estimatedHours),
                })
                .groupBy('projectId')
                .executeSelectMany()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"select project_id as projectId, cast(json_arrayagg(distinct estimated_hours) as char) as hours from issue where project_id = ? group by project_id"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<Exact<typeof rows, Array<{ projectId: number; hours: number[] }>>>()
            expect(rows).toEqual([{ projectId: 1, hours: [0.30000000000000004] }])
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-double-of-integer-and-real-values-as-distinct-array', async () => {
        // Two rows whose double is 2: the column in one, and the fallback of valueWhenNull,
        // the parameter 2, in the other: the distinct aggregate keeps one value.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ estimatedHours: 2 }).where(tIssue.id.equals(1)).executeUpdate()
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ estimatedHours: null }).where(tIssue.id.equals(2)).executeUpdate()

            ctx.mockNext([{ projectId: 1, hours: [2] }])
            const rows = await ctx.conn.selectFrom(tIssue)
                .where(tIssue.projectId.equals(1))
                .select({
                    projectId: tIssue.projectId,
                    hours:     ctx.conn.aggregateAsArrayOfOneColumnDistinct(tIssue.estimatedHours.valueWhenNull(2)),
                })
                .groupBy('projectId')
                .executeSelectMany()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"select project_id as projectId, cast(json_arrayagg(distinct ifnull(estimated_hours, ?)) as char) as hours from issue where project_id = ? group by project_id"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                2,
                1,
              ]
            `)
            assertType<Exact<typeof rows, Array<{ projectId: number; hours: number[] }>>>()
            expect(rows).toEqual([{ projectId: 1, hours: [2] }])
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-object-with-full-precision-double-as-distinct-array', async () => {
        // Two rows with the same double that needs 17 significant digits to be read back:
        // the distinct aggregate of objects keeps one, with every digit.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ estimatedHours: 0.30000000000000004 }).where(tIssue.projectId.equals(1)).executeUpdate()

            ctx.mockNext([{ projectId: 1, issues: [{ hours: 0.30000000000000004 }] }])
            const rows = await ctx.conn.selectFrom(tIssue)
                .where(tIssue.projectId.equals(1))
                .select({
                    projectId: tIssue.projectId,
                    issues:    ctx.conn.aggregateAsArrayDistinct({ hours: tIssue.estimatedHours }),
                })
                .groupBy('projectId')
                .executeSelectMany()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"select project_id as projectId, cast(json_arrayagg(distinct json_object('hours', estimated_hours)) as char) as issues from issue where project_id = ? group by project_id"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<Exact<typeof rows, Array<{ projectId: number; issues: Array<{ hours?: number }> }>>>()
            expect(rows).toEqual([{ projectId: 1, issues: [{ hours: 0.30000000000000004 }] }])
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-optional-uuid-column-as-array', async () => {
        // Pins the `uuid` case in the SqlServer JSON switch.
        // `tIssue.externalRef` is `optionalColumn('uuid')`. On SqlServer
        // the uuid surfaces as `nvarchar`; on PG/SQLite/etc the native
        // JSON aggregator picks it up. The aggregate strips NULLs from
        // the projected array (`string[]`, not `(string | null)[]`).
        //
        // Same shape as the optional-double test above: seed leaves
        // `external_ref` NULL, so we UPDATE project 1's two issues
        // inside `withRollback` to make the assertion non-trivial.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue)
                .set({ externalRef: 'c733575e-b5ba-400c-8803-3d3d4bbcd52f' })
                .where(tIssue.id.equals(1))
                .executeUpdate()
            ctx.mockNext(1)
            await ctx.conn.update(tIssue)
                .set({ externalRef: 'c995d12f-ced4-4e94-a341-c2da118fe64b' })
                .where(tIssue.id.equals(2))
                .executeUpdate()

            ctx.mockNext([{
                projectId: 1,
                refs:      [
                    'c733575e-b5ba-400c-8803-3d3d4bbcd52f',
                    'c995d12f-ced4-4e94-a341-c2da118fe64b',
                ],
            }])
            const rows = await ctx.conn.selectFrom(tIssue)
                .where(tIssue.projectId.equals(1))
                .select({
                    projectId: tIssue.projectId,
                    refs:      ctx.conn.aggregateAsArrayOfOneColumn(tIssue.externalRef),
                })
                .groupBy('projectId')
                .executeSelectMany()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"select project_id as projectId, cast(json_arrayagg(external_ref) as char) as refs from issue where project_id = ? group by project_id"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<Exact<typeof rows, Array<{ projectId: number; refs: string[] }>>>()
            const sorted = rows.map(r => ({ ...r, refs: [...r.refs].sort() }))
            expect(sorted).toEqual([{
                projectId: 1,
                refs:      [
                    'c733575e-b5ba-400c-8803-3d3d4bbcd52f',
                    'c995d12f-ced4-4e94-a341-c2da118fe64b',
                ],
            }])
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-object-with-bigint-uuid-and-double', async () => {
        // Wrapped (object-shape) `aggregateAsArray({...})` mixing
        // `bigint` + optional `uuid` + optional `double`. Pins the
        // `bigint`/`uuid`/`double` cases in
        // the JSON of a wrapped aggregate simultaneously
        // On PG and the other
        // JSON-native dialects the per-property cast is absent.
        //
        // We UPDATE project 1's two issues to known per-row values so
        // the wrapped object surface exercises every type branch end
        // to end. The aggregate's inner-array order isn't guaranteed,
        // so we sort by `views` in JS before comparing.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue)
                .set({
                    viewCount:      100n,
                    externalRef:    'c733575e-b5ba-400c-8803-3d3d4bbcd52f',
                    estimatedHours: 4.5,
                })
                .where(tIssue.id.equals(1))
                .executeUpdate()
            ctx.mockNext(1)
            await ctx.conn.update(tIssue)
                .set({
                    viewCount:      200n,
                    externalRef:    'c995d12f-ced4-4e94-a341-c2da118fe64b',
                    estimatedHours: 8.5,
                })
                .where(tIssue.id.equals(2))
                .executeUpdate()

            ctx.mockNext([{
                projectId: 1,
                issues:    [
                    { views: 100n, externalRef: 'c733575e-b5ba-400c-8803-3d3d4bbcd52f', estimatedHours: 4.5 },
                    { views: 200n, externalRef: 'c995d12f-ced4-4e94-a341-c2da118fe64b', estimatedHours: 8.5 },
                ],
            }])
            const rows = await ctx.conn.selectFrom(tIssue)
                .where(tIssue.projectId.equals(1))
                .select({
                    projectId: tIssue.projectId,
                    issues:    ctx.conn.aggregateAsArray({
                        views:          tIssue.viewCount,
                        externalRef:    tIssue.externalRef,
                        estimatedHours: tIssue.estimatedHours,
                    }),
                })
                .groupBy('projectId')
                .executeSelectMany()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"select project_id as projectId, cast(json_arrayagg(json_object('views', view_count, 'externalRef', external_ref, 'estimatedHours', estimated_hours)) as char) as issues from issue where project_id = ? group by project_id"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<Exact<typeof rows, Array<{
                projectId: number
                issues:    Array<{
                    views:          bigint
                    externalRef?:   string
                    estimatedHours?: number
                }>
            }>>>()
            const sorted = rows.map(r => ({
                ...r,
                issues: [...r.issues].sort((a, b) => Number(a.views - b.views)),
            }))
            expect(sorted).toEqual([{
                projectId: 1,
                issues:    [
                    { views: 100n, externalRef: 'c733575e-b5ba-400c-8803-3d3d4bbcd52f', estimatedHours: 4.5 },
                    { views: 200n, externalRef: 'c995d12f-ced4-4e94-a341-c2da118fe64b', estimatedHours: 8.5 },
                ],
            }])
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-object-with-boolean-and-local-date-time', async () => {
        // Object-shape `aggregateAsArray({...})` mixing a boolean and
        // a localDateTime column. On SqlServer this exercises
        // the JSON of a wrapped aggregate with the per-property
        // switch over `boolean` and `localDateTime` cases
        ctx.mockNext([
            {
                id:       1,
                projects: [
                    { published: true, createdAt: new Date('2024-01-01T00:00:00Z') },
                ],
            },
        ])

        const tProjectLeftJoin = tProject.forUseInLeftJoin()
        const rows = await ctx.conn.selectFrom(tIssue)
            .leftJoin(tProjectLeftJoin).on(tProjectLeftJoin.id.equals(tIssue.projectId))
            .where(tIssue.id.equals(1))
            .select({
                id:       tIssue.id,
                projects: ctx.conn.aggregateAsArray({
                    published: tProjectLeftJoin.published,
                    createdAt: tProjectLeftJoin.createdAt,
                }),
            })
            .groupBy('id')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select issue.id as id, cast(json_arrayagg(json_object('published', (project.published = 't'), 'createdAt', project.created_at)) as char) as projects from issue left join project on project.id = issue.project_id where issue.id = ? group by issue.id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{
            id:       number
            projects: Array<{ published: boolean; createdAt: Date }>
        }>>>()
        if (!ctx.realDbEnabled) {
            expect(rows.length).toBe(1)
            expect(rows[0]!.projects.length).toBe(1)
        } else {
            expect(rows.length).toBe(1)
            expect(Array.isArray(rows[0]!.projects)).toBe(true)
        }
    })
    */
    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-object-with-adapter-transformed-columns', async () => {
        // Both element leaves carry a value-transforming per-column
        // TypeAdapter: `score` (int, scaledTenthAdapter ÷10 on read) and
        // `reviewerCode` (string, bracketAdapter wraps in [...]). Aggregating
        // them into a JSON array threads each adapter's read transform
        // through every element, not just a top-level column read. The mock
        // is primed with the RAW aggregated row (score 850, code 'R-7A2');
        // the assertion proves both adapters fired per element (85,
        // '[R-7A2]'). Project 1 has a single review, so the one-element array
        // is deterministic.
        ctx.mockNext([{ projectId: 1, reviews: [{ score: 850, reviewer: 'R-7A2' }] }])
        const rows = await ctx.conn.selectFrom(tProjectReview)
            .where(tProjectReview.projectId.equals(1))
            .select({
                projectId: tProjectReview.projectId,
                reviews:   ctx.conn.aggregateAsArray({
                    score:    tProjectReview.score,
                    reviewer: tProjectReview.reviewerCode,
                }),
            })
            .groupBy('projectId')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select project_id as projectId, cast(json_arrayagg(json_object('score', score, 'reviewer', reviewer_code)) as char) as reviews from project_review where project_id = ? group by project_id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{
            projectId: number
            reviews:   Array<{ score: number; reviewer: string }>
        }>>>()
        expect(rows).toEqual([{ projectId: 1, reviews: [{ score: 85, reviewer: '[R-7A2]' }] }])
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-one-column-optional-strips-null-elements', async () => {
        // `aggregateAsArrayOfOneColumn(<optional column>)` types the result as `number[]`
        // (optionality stripped): the JS projector drops the null/undefined elements per row.
        // Project 1's issue 1 gets estimated_hours = 4.5, issue 2 stays NULL, so
        // `json_agg(estimated_hours)` produces `[4.5, null]` and the projector strips the null,
        // leaving the 1-element `[4.5]`.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ estimatedHours: 4.5 }).where(tIssue.id.equals(1)).executeUpdate()

            ctx.mockNext([{ projectId: 1, hours: [4.5, null] }])
            const rows = await ctx.conn.selectFrom(tIssue)
                .where(tIssue.projectId.equals(1))
                .select({
                    projectId: tIssue.projectId,
                    hours:     ctx.conn.aggregateAsArrayOfOneColumn(tIssue.estimatedHours),
                })
                .groupBy('projectId')
                .executeSelectMany()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"select project_id as projectId, cast(json_arrayagg(estimated_hours) as char) as hours from issue where project_id = ? group by project_id"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<Exact<typeof rows, Array<{ projectId: number; hours: number[] }>>>()
            expect(rows).toEqual([{ projectId: 1, hours: [4.5] }])
        })
    })
    */
    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-one-column-optional-branded-adapter-strips-null', async () => {
        // The scalar-aggregate NULL strip over a branded custom column carrying a value-transform
        // adapter — `vReleaseOverview.optionalReleaseOrdinal` (optional IntegersType `ReleaseTag`,
        // read +1000). The per-element adapter fires (raw 1 → 1001) and the element type keeps the
        // `ReleaseTag` newtype. Project 1 groups releases 1 (download present → ordinal 1) and 2
        // (download NULL → ordinal NULL), so the raw `[1, null]` becomes `[1001]` after the adapter
        // and the null strip.
        ctx.mockNext([{ projectId: 1, ords: [1, null] }])
        const rows = await ctx.conn.selectFrom(vReleaseOverview)
            .where(vReleaseOverview.projectId.equals(1))
            .select({
                projectId: vReleaseOverview.projectId,
                ords:      ctx.conn.aggregateAsArrayOfOneColumn(vReleaseOverview.optionalReleaseOrdinal),
            })
            .groupBy('projectId')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select project_id as projectId, cast(json_arrayagg(optional_release_ordinal) as char) as ords from release_overview where project_id = ? group by project_id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ projectId: number; ords: ReleaseTag[] }>>>()
        expect(rows).toEqual([{ projectId: 1, ords: [1001 as ReleaseTag] }])
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-double-column-as-wrapped-array', async () => {
        // WRAPPED single-column inline aggregate: the inner `order by` forces the
        // builder to wrap the subquery as `... from (select … order by …) as a_N_`,
        // routing the value through the WRAPPED JSON-leaf path. Only SQL Server at
        // `compatibilityVersion < 17_000_000` emits a per-value-type `string_agg` /
        // `convert` leaf there; every other dialect uses its native, type-agnostic
        // JSON aggregator. Pins the `double` case (and the optional `isnull(...)`
        // wrapper, since `estimated_hours` is optional) on the `sqlserver/16_000_000`
        // cell after propagation; on pg the wrapped leaf is type-agnostic. Project 1
        // owns issues 1 and 2; their `estimated_hours` is seeded NULL, so UPDATE to
        // distinct values inside `withRollback`. The inline aggregate has no outer
        // order guarantee, so sort the inner array in JS before comparing.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ estimatedHours: 4.5 }).where(tIssue.id.equals(1)).executeUpdate()
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ estimatedHours: 12.0 }).where(tIssue.id.equals(2)).executeUpdate()

            const hours = ctx.conn.subSelectUsing(tProject).from(tIssue)
                .where(tIssue.projectId.equals(tProject.id))
                .selectOneColumn(tIssue.estimatedHours)
                .orderBy('result')
                .forUseAsInlineAggregatedArrayValue()

            ctx.mockNext({ id: 1, hours: '[4.5, 12]' })
            const row = await ctx.conn.selectFrom(tProject)
                .where(tProject.id.equals(1))
                .select({ id: tProject.id, hours })
                .executeSelectOne()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(estimated_hours order by estimated_hours) from issue where project_id = project.id) as char) as hours from project where id = ?"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<Exact<typeof row, { id: number; hours: number[] }>>()
            const sorted = { ...row, hours: [...row.hours].sort((a, b) => a - b) }
            expect(sorted).toEqual({ id: 1, hours: [4.5, 12] })
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-bigint-column-as-wrapped-array', async () => {
        // WRAPPED single-column inline aggregate of a `bigint` column — pins the
        // `bigint` case of the wrapped JSON-leaf path (SQL Server < 17M emits the
        // quoted `convert(nvarchar, …)` leaf; other dialects native). Same wrap
        // trigger (inner `order by`) and same correlation (project 1 → issues 1, 2).
        // `view_count` seeds to 0, so UPDATE to distinct values inside `withRollback`.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ viewCount: 100n }).where(tIssue.id.equals(1)).executeUpdate()
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ viewCount: 200n }).where(tIssue.id.equals(2)).executeUpdate()

            const views = ctx.conn.subSelectUsing(tProject).from(tIssue)
                .where(tIssue.projectId.equals(tProject.id))
                .selectOneColumn(tIssue.viewCount)
                .orderBy('result')
                .forUseAsInlineAggregatedArrayValue()

            ctx.mockNext({ id: 1, views: '[100, 200]' })
            const row = await ctx.conn.selectFrom(tProject)
                .where(tProject.id.equals(1))
                .select({ id: tProject.id, views })
                .executeSelectOne()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(view_count order by view_count) from issue where project_id = project.id) as char) as views from project where id = ?"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<Exact<typeof row, { id: number; views: bigint[] }>>()
            const sorted = { ...row, views: [...row.views].sort((a, b) => Number(a - b)) }
            expect(sorted).toEqual({ id: 1, views: [100n, 200n] })
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-uuid-column-as-wrapped-array', async () => {
        // WRAPPED single-column aggregate of an optional `uuid` column — pins the
        // `uuid` wrapped JSON-leaf case (SQL Server < 17M wraps it in
        // `convert(nvarchar(36), …)`; other dialects native). `external_ref` is
        // optional; UPDATE project 1's issues 1 and 2 to known distinct uuids inside
        // `withRollback` for a deterministic assertion.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ externalRef: 'c733575e-b5ba-400c-8803-3d3d4bbcd52f' }).where(tIssue.id.equals(1)).executeUpdate()
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ externalRef: 'c995d12f-ced4-4e94-a341-c2da118fe64b' }).where(tIssue.id.equals(2)).executeUpdate()

            const refs = ctx.conn.subSelectUsing(tProject).from(tIssue)
                .where(tIssue.projectId.equals(tProject.id))
                .selectOneColumn(tIssue.externalRef)
                .orderBy('result')
                .forUseAsInlineAggregatedArrayValue()

            ctx.mockNext({ id: 1, refs: '["c733575e-b5ba-400c-8803-3d3d4bbcd52f", "c995d12f-ced4-4e94-a341-c2da118fe64b"]' })
            const row = await ctx.conn.selectFrom(tProject)
                .where(tProject.id.equals(1))
                .select({ id: tProject.id, refs })
                .executeSelectOne()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(external_ref order by external_ref) from issue where project_id = project.id) as char) as refs from project where id = ?"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<Exact<typeof row, { id: number; refs: string[] }>>()
            const sorted = { ...row, refs: [...row.refs].sort() }
            expect(sorted).toEqual({ id: 1, refs: ['c733575e-b5ba-400c-8803-3d3d4bbcd52f', 'c995d12f-ced4-4e94-a341-c2da118fe64b'] })
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-local-date-time-column-as-wrapped-array', async () => {
        // WRAPPED single-column aggregate of a `localDateTime` column — pins the
        // `localDateTime` wrapped JSON-leaf case (SQL Server < 17M emits
        // `convert(nvarchar, …, 127)`; other dialects native). Project 1 → issues
        // 1, 2; UPDATE their `created_at` to known instants inside `withRollback`.
        // Tests force TZ=UTC, so the ISO strings round-trip without offset.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ createdAt: new Date('2024-01-01T00:00:00Z') }).where(tIssue.id.equals(1)).executeUpdate()
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ createdAt: new Date('2024-01-02T00:00:00Z') }).where(tIssue.id.equals(2)).executeUpdate()

            const stamps = ctx.conn.subSelectUsing(tProject).from(tIssue)
                .where(tIssue.projectId.equals(tProject.id))
                .selectOneColumn(tIssue.createdAt)
                .orderBy('result')
                .forUseAsInlineAggregatedArrayValue()

            ctx.mockNext({ id: 1, stamps: '["2024-01-01T00:00:00", "2024-01-02T00:00:00"]' })
            const row = await ctx.conn.selectFrom(tProject)
                .where(tProject.id.equals(1))
                .select({ id: tProject.id, stamps })
                .executeSelectOne()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(created_at order by created_at) from issue where project_id = project.id) as char) as stamps from project where id = ?"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<Exact<typeof row, { id: number; stamps: Date[] }>>()
            const sorted = [...row.stamps].sort((a, b) => a.getTime() - b.getTime())
            expect(sorted.map(d => d.toISOString())).toEqual(['2024-01-01T00:00:00.000Z', '2024-01-02T00:00:00.000Z'])
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-boolean-column-as-wrapped-array', async () => {
        // WRAPPED single-column aggregate of an optional `boolean` column — pins the
        // `boolean` wrapped JSON-leaf case (SQL Server < 17M emits `convert(nvarchar,
        // …)` over the bit; other dialects native). Correlated over issue 1's
        // worklogs (1 and 3); UPDATE their `billable` to known values.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssueWorklog).set({ billable: true }).where(tIssueWorklog.id.equals(1)).executeUpdate()
            ctx.mockNext(1)
            await ctx.conn.update(tIssueWorklog).set({ billable: false }).where(tIssueWorklog.id.equals(3)).executeUpdate()

            const flags = ctx.conn.subSelectUsing(tIssue).from(tIssueWorklog)
                .where(tIssueWorklog.issueId.equals(tIssue.id))
                .selectOneColumn(tIssueWorklog.billable)
                .orderBy('result')
                .forUseAsInlineAggregatedArrayValue()

            ctx.mockNext({ id: 1, flags: '[false, true]' })
            const row = await ctx.conn.selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({ id: tIssue.id, flags })
                .executeSelectOne()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(billable order by billable) from issue_worklog where issue_id = issue.id) as char) as flags from issue where id = ?"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<Exact<typeof row, { id: number; flags: boolean[] }>>()
            const sorted = { ...row, flags: [...row.flags].sort() }
            expect(sorted).toEqual({ id: 1, flags: [false, true] })
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-local-date-column-as-wrapped-array', async () => {
        // WRAPPED single-column aggregate of a `localDate` column — pins the
        // `localDate` wrapped JSON-leaf case (SQL Server < 17M emits
        // `convert(nvarchar, …, 127)`; other dialects native). Correlated over issue
        // 1's worklogs (1 and 3), whose seeded `work_date` is 2024-03-04 / 2024-03-06.
        ctx.mockNext({ id: 1, dates: '["2024-03-04", "2024-03-06"]' })
        const dates = ctx.conn.subSelectUsing(tIssue).from(tIssueWorklog)
            .where(tIssueWorklog.issueId.equals(tIssue.id))
            .selectOneColumn(tIssueWorklog.workDate)
            .orderBy('result')
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .select({ id: tIssue.id, dates })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(work_date order by work_date) from issue_worklog where issue_id = issue.id) as char) as dates from issue where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; dates: Date[] }>>()
        const sorted = [...row.dates].sort((a, b) => a.getTime() - b.getTime())
        expect(sorted.map(d => d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1) + '-' + d.getUTCDate())).toEqual(['2024-3-4', '2024-3-6'])
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-own-double-column-as-wrapped-array', async () => {
        // WRAPPED single-column aggregate of a `RealsType` (branded `Money`)
        // column — pins the `RealsType` wrapped JSON-leaf case (quoted, lossless
        // style-3 convert). `tIssueWorklog.ownDoubleVirtual` is `billed_amount`
        // branded Money; issue 1's worklogs 1 and 3 both have billed_amount 200.
        const amounts = ctx.conn.subSelectUsing(tIssue).from(tIssueWorklog)
            .where(tIssueWorklog.issueId.equals(tIssue.id))
            .selectOneColumn(tIssueWorklog.ownDoubleVirtual)
            .orderBy('result')
            .forUseAsInlineAggregatedArrayValue()

        ctx.mockNext({ id: 1, amounts: '[200, 200]' })
        const row = await ctx.conn.selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .select({ id: tIssue.id, amounts })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(billed_amount order by billed_amount) from issue_worklog where issue_id = issue.id) as char) as amounts from issue where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; amounts: number[] }>>()
        expect(row).toEqual({ id: 1, amounts: [200, 200] })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-own-double-column-as-array', async () => {
        // NON-wrapped aggregate of the same `RealsType` column — pins the
        // non-wrapped `RealsType` JSON-leaf case. Issue 1's worklogs 1 and 3.
        ctx.mockNext([{ issueId: 1, amounts: [200, 200] }])
        const rows = await ctx.conn.selectFrom(tIssueWorklog)
            .where(tIssueWorklog.issueId.equals(1))
            .select({
                issueId: tIssueWorklog.issueId,
                amounts: ctx.conn.aggregateAsArrayOfOneColumn(tIssueWorklog.ownDoubleVirtual),
            })
            .groupBy('issueId')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select issue_id as issueId, cast(json_arrayagg(billed_amount) as char) as amounts from issue_worklog where issue_id = ? group by issue_id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ issueId: number; amounts: number[] }>>>()
        expect(rows).toEqual([{ issueId: 1, amounts: [200, 200] }])
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-local-time-column-as-wrapped-array', async () => {
        // WRAPPED single-column aggregate of a `localTime` column — pins the
        // `localTime` wrapped JSON-leaf case. `tIssueWorklog.startedAt` is optional
        // localTime; issue 1's worklogs 1 and 3 seed 09:15:00 and 10:30:00. Tests
        // force TZ=UTC, so the clock components read back stably.
        const clocks = ctx.conn.subSelectUsing(tIssue).from(tIssueWorklog)
            .where(tIssueWorklog.issueId.equals(tIssue.id))
            .selectOneColumn(tIssueWorklog.startedAt)
            .orderBy('result')
            .forUseAsInlineAggregatedArrayValue()

        ctx.mockNext({ id: 1, clocks: '["09:15:00", "10:30:00"]' })
        const row = await ctx.conn.selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .select({ id: tIssue.id, clocks })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(started_at order by started_at) from issue_worklog where issue_id = issue.id) as char) as clocks from issue where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; clocks: Date[] }>>()
        const sorted = [...row.clocks].sort((a, b) => a.getTime() - b.getTime())
        expect(sorted.map(d => d.getUTCHours() + ':' + String(d.getUTCMinutes()).padStart(2, '0'))).toEqual(['9:15', '10:30'])
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-own-uuid-column-as-wrapped-array', async () => {
        // WRAPPED single-column aggregate of an `UuidsType` column — pins the
        // `UuidsType` wrapped JSON-leaf case (nvarchar(36) convert). Project 1 owns
        // releases 1 and 2; release 1's `signing_key` is a uuid, release 2's is NULL,
        // and the optional aggregate strips the null — one element remains.
        const keys = ctx.conn.subSelectUsing(tProject).from(tProjectRelease)
            .where(tProjectRelease.projectId.equals(tProject.id))
            .selectOneColumn(tProjectRelease.signingKey)
            .orderBy('result')
            .forUseAsInlineAggregatedArrayValue()

        ctx.mockNext({ id: 1, keys: '["0a8f9c1e-1111-4222-8333-444455556666", null]' })
        const row = await ctx.conn.selectFrom(tProject)
            .where(tProject.id.equals(1))
            .select({ id: tProject.id, keys })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(signing_key order by signing_key) from project_release where project_id = project.id) as char) as \`keys\` from project where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; keys: string[] }>>()
        expect(row).toEqual({ id: 1, keys: ['0a8f9c1e-1111-4222-8333-444455556666'] })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-own-local-date-column-as-wrapped-array', async () => {
        // WRAPPED single-column aggregate of a `LocalDatesType` column — pins the
        // `LocalDatesType` wrapped JSON-leaf case. Project 1's releases 1 and 2 seed
        // `released_on` 2024-01-15 and 2024-02-20.
        const days = ctx.conn.subSelectUsing(tProject).from(tProjectRelease)
            .where(tProjectRelease.projectId.equals(tProject.id))
            .selectOneColumn(tProjectRelease.releasedOn)
            .orderBy('result')
            .forUseAsInlineAggregatedArrayValue()

        ctx.mockNext({ id: 1, days: '["2024-01-15", "2024-02-20"]' })
        const row = await ctx.conn.selectFrom(tProject)
            .where(tProject.id.equals(1))
            .select({ id: tProject.id, days })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(released_on order by released_on) from project_release where project_id = project.id) as char) as days from project where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; days: Date[] }>>()
        const sorted = [...row.days].sort((a, b) => a.getTime() - b.getTime())
        expect(sorted.map(d => d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1) + '-' + d.getUTCDate())).toEqual(['2024-1-15', '2024-2-20'])
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-own-local-time-column-as-wrapped-array', async () => {
        // WRAPPED single-column aggregate of a `LocalTimesType` column — pins the
        // `LocalTimesType` wrapped JSON-leaf case. Project 1's releases 1 and 2 seed
        // `cutoff_time` 17:00:00 and 18:30:00.
        const cutoffs = ctx.conn.subSelectUsing(tProject).from(tProjectRelease)
            .where(tProjectRelease.projectId.equals(tProject.id))
            .selectOneColumn(tProjectRelease.cutoffTime)
            .orderBy('result')
            .forUseAsInlineAggregatedArrayValue()

        ctx.mockNext({ id: 1, cutoffs: '["17:00:00", "18:30:00"]' })
        const row = await ctx.conn.selectFrom(tProject)
            .where(tProject.id.equals(1))
            .select({ id: tProject.id, cutoffs })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(cutoff_time order by cutoff_time) from project_release where project_id = project.id) as char) as cutoffs from project where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; cutoffs: Date[] }>>()
        const sorted = [...row.cutoffs].sort((a, b) => a.getTime() - b.getTime())
        expect(sorted.map(d => d.getUTCHours() + ':' + String(d.getUTCMinutes()).padStart(2, '0'))).toEqual(['17:00', '18:30'])
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-own-local-date-time-column-as-wrapped-array', async () => {
        // WRAPPED single-column aggregate of a `LocalDateTimesType` column — pins
        // the `LocalDateTimesType` wrapped JSON-leaf case. Project 1's releases 1 and
        // 2: `signed_off_at` is 2024-01-14 12:30:00 for release 1 and NULL for release
        // 2, and the optional aggregate strips the null — one element remains.
        const signoffs = ctx.conn.subSelectUsing(tProject).from(tProjectRelease)
            .where(tProjectRelease.projectId.equals(tProject.id))
            .selectOneColumn(tProjectRelease.signedOffAt)
            .orderBy('result')
            .forUseAsInlineAggregatedArrayValue()

        ctx.mockNext({ id: 1, signoffs: '["2024-01-14T12:30:00", null]' })
        const row = await ctx.conn.selectFrom(tProject)
            .where(tProject.id.equals(1))
            .select({ id: tProject.id, signoffs })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(signed_off_at order by signed_off_at) from project_release where project_id = project.id) as char) as signoffs from project where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; signoffs: Date[] }>>()
        expect(row.signoffs.map(d => d.toISOString())).toEqual(['2024-01-14T12:30:00.000Z'])
    })
    */

    // NOT-APPLICABLE: MariaDB makes `forUseAsInlineAggregatedArrayValue` a compile error for an inline aggregate carrying `group by` (also `having`/`compound`/`distinct`) — MariaDB allows no outer references in an inner FROM (no LATERAL), so this correlated wrapped-object shape is forbidden by design. A MariaDB user can never build it; casting past the guard only emits SQL MariaDB rejects at execution (ER_BAD_FIELD_ERROR: Unknown column 'project.id'). Body kept (canonical shape) for cross-cell diff parity per the symmetry rule.
    /*
    test('aggregate-of-wrapped-object-with-uuid-column', async () => {
        // WRAPPED-object aggregate whose object carries a uuid column, grouped so the
        // inline aggregate takes the wrapped path (the wrapper of an aggregate as array wraps
        // unconditionally on `group by`). On MySQL under the default `binary` uuid
        // strategy the WRAPPED object emits `bin_to_uuid(a_1_.ref)` for the uuid
        // property (the non-wrapped object form is covered separately); other dialects
        // bake their own per-property uuid handling. `external_ref` is optional; UPDATE
        // project 1's issues 1,2 to distinct uuids — each groups to one issue (count 1).
        // The inner-array order is unspecified, so sort by ref.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ externalRef: 'c733575e-b5ba-400c-8803-3d3d4bbcd52f' }).where(tIssue.id.equals(1)).executeUpdate()
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ externalRef: 'c995d12f-ced4-4e94-a341-c2da118fe64b' }).where(tIssue.id.equals(2)).executeUpdate()

            const refs = ctx.conn.subSelectUsing(tProject).from(tIssue)
                .where(tIssue.projectId.equals(tProject.id))
                .select({ ref: tIssue.externalRef, cnt: ctx.conn.count(tIssue.id) })
                .groupBy('ref')
                .forUseAsInlineAggregatedArrayValue()

            ctx.mockNext({ id: 1, refs: '[{"ref":"c733575e-b5ba-400c-8803-3d3d4bbcd52f","cnt":1},{"ref":"c995d12f-ced4-4e94-a341-c2da118fe64b","cnt":1}]' })
            const row = await ctx.conn.selectFrom(tProject)
                .where(tProject.id.equals(1))
                .select({ id: tProject.id, refs })
                .executeSelectOne()

            expect(ctx.lastSql).toMatchInlineSnapshot()
            expect(ctx.lastParams).toMatchInlineSnapshot()
            assertType<Exact<typeof row, { id: number; refs: Array<{ ref?: string; cnt: number }> }>>()
            const sorted = { ...row, refs: [...row.refs].sort((a, b) => (a.ref ?? '').localeCompare(b.ref ?? '')) }
            expect(sorted).toEqual({ id: 1, refs: [
                { ref: 'c733575e-b5ba-400c-8803-3d3d4bbcd52f', cnt: 1 },
                { ref: 'c995d12f-ced4-4e94-a341-c2da118fe64b', cnt: 1 },
            ] })
        })
    })
    */
    // Tests referencing these are commented out above with NOT-SUPPORTED
    // markers; keep the bindings referenced so noUnusedLocals stays green.
    void assertType
    void expect
    void tIssue
    void tIssueWorklog
    void tProject
    void tProjectReview
    void test
    void vReleaseOverview

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-enum-column-as-array', async () => {
        // Single-column aggregate of an `enum` column (`webhook_event.event_type`).
        // Issue 1 has one webhook event, 'created'.
        const expected = [{ id: 1, events: ['created' as WebhookEventType] }]
        ctx.mockNext([{ id: 1, events: '["created"]' }])
        const rows = await ctx.conn.selectFrom(tIssue)
            .innerJoin(tWebhookEvent).on(tWebhookEvent.issueId.equals(tIssue.id))
            .where(tIssue.id.equals(1))
            .select({
                id:     tIssue.id,
                events: ctx.conn.aggregateAsArrayOfOneColumn(tWebhookEvent.eventType),
            })
            .groupBy('id')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select issue.id as id, cast(json_arrayagg(webhook_event.event_type) as char) as events from issue inner join webhook_event on webhook_event.issue_id = issue.id where issue.id = ? group by issue.id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; events: WebhookEventType[] }>>>()
        expect(rows).toEqual(expected)
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-enum-column-as-wrapped-array', async () => {
        // WRAPPED single-column aggregate of an `enum` column: the ordered inner
        // select forces the wrapper. Issue 2 has one webhook event, 'updated'.
        const events = ctx.conn.subSelectUsing(tIssue).from(tWebhookEvent)
            .where(tWebhookEvent.issueId.equals(tIssue.id))
            .selectOneColumn(tWebhookEvent.eventType)
            .orderBy('result')
            .forUseAsInlineAggregatedArrayValue()

        ctx.mockNext({ id: 2, events: '["updated"]' })
        const row = await ctx.conn.selectFrom(tIssue)
            .where(tIssue.id.equals(2))
            .select({ id: tIssue.id, events })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(event_type order by event_type) from webhook_event where issue_id = issue.id) as char) as events from issue where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        assertType<Exact<typeof row, { id: number; events: WebhookEventType[] }>>()
        expect(row).toEqual({ id: 2, events: ['updated'] })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-object-with-custom-booleans-expressions-and-cte-columns', async () => {
        // Custom-adapter booleans as elements of a top-level `aggregateAsArray`:
        // the optional `approved` ('A'/'R'), the numeric `invoiced` (1/0), the plain
        // optional `billable`, and/or chains of the three, and the same flags read
        // back from a CTE. Each element must hold a JS boolean, and a NULL value must
        // leave its key absent.
        // Seeded worklogs: 1 = billable true, approved 'A', invoiced 1;
        // 2 = billable false, approved 'R', invoiced 0; 3 = billable NULL,
        // approved NULL, invoiced 1. So row 3's `ands` (NULL and NULL and true) is
        // NULL, while its `ors` is true. The aggregate has no order here, so the
        // elements are sorted by id before comparing.
        const flagsCte = ctx.conn.selectFrom(tIssueWorklog)
            .select({
                id:       tIssueWorklog.id,
                approved: tIssueWorklog.approved,
                invoiced: tIssueWorklog.invoiced,
                ands:     tIssueWorklog.approved.and(tIssueWorklog.invoiced),
            })
            .forUseInQueryAs('flagsCte')

        ctx.mockNext({
            data: JSON.stringify([
                { id: 1, billable: true,  approved: true,  invoiced: true,  ands: true,  ors: true,  cteApproved: true,  cteInvoiced: true,  cteAnds: true },
                { id: 2, billable: false, approved: false, invoiced: false, ands: false, ors: false, cteApproved: false, cteInvoiced: false, cteAnds: false },
                { id: 3, billable: null,  approved: null,  invoiced: true,  ands: null,  ors: true,  cteApproved: null,  cteInvoiced: true,  cteAnds: null },
            ]),
        })
        const row = await ctx.conn.selectFrom(tIssueWorklog)
            .innerJoin(flagsCte).on(flagsCte.id.equals(tIssueWorklog.id))
            .select({
                data: ctx.conn.aggregateAsArray({
                    id:          tIssueWorklog.id,
                    billable:    tIssueWorklog.billable,
                    approved:    tIssueWorklog.approved,
                    invoiced:    tIssueWorklog.invoiced,
                    ands:        tIssueWorklog.approved.and(tIssueWorklog.billable).and(tIssueWorklog.invoiced),
                    ors:         tIssueWorklog.approved.or(tIssueWorklog.billable).or(tIssueWorklog.invoiced),
                    cteApproved: flagsCte.approved,
                    cteInvoiced: flagsCte.invoiced,
                    cteAnds:     flagsCte.ands,
                }),
            })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"with flagsCte as (select id as id, (approved = 'A') as approved, (invoiced = 1) as invoiced, approved = 'A' and invoiced = 1 as ands from issue_worklog) select cast(json_arrayagg(json_object('id', issue_worklog.id, 'billable', issue_worklog.billable, 'approved', (issue_worklog.approved = 'A'), 'invoiced', (issue_worklog.invoiced = 1), 'ands', issue_worklog.approved = 'A' and issue_worklog.billable and issue_worklog.invoiced = 1, 'ors', issue_worklog.approved = 'A' or issue_worklog.billable or issue_worklog.invoiced = 1, 'cteApproved', flagsCte.approved, 'cteInvoiced', flagsCte.invoiced, 'cteAnds', flagsCte.ands)) as char) as data from issue_worklog inner join flagsCte on flagsCte.id = issue_worklog.id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof row, {
            data: Array<{
                id:           number
                billable?:    boolean
                approved?:    boolean
                invoiced:     boolean
                ands?:        boolean
                ors?:         boolean
                cteApproved?: boolean
                cteInvoiced:  boolean
                cteAnds?:     boolean
            }>
        }>>()
        expect([...row.data].sort((a, b) => a.id - b.id)).toEqual([
            { id: 1, billable: true,  approved: true,  invoiced: true,  ands: true,  ors: true,  cteApproved: true,  cteInvoiced: true,  cteAnds: true },
            { id: 2, billable: false, approved: false, invoiced: false, ands: false, ors: false, cteApproved: false, cteInvoiced: false, cteAnds: false },
            { id: 3, invoiced: true, ors: true, cteInvoiced: true },
        ])
        // The NULL values of row 3 are absent keys, not present as null.
        const third = row.data.find((element) => element.id === 3)!
        expect(['billable', 'approved', 'ands', 'cteApproved', 'cteAnds'].filter((key) => key in third)).toEqual([])
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('aggregate-of-object-with-custom-booleans-of-inline-subqueries', async () => {
        // Inline subqueries returning own-adapter booleans as elements of a
        // top-level `aggregateAsArray`: the optional `approved` ('A'/'R') and the
        // numeric `invoiced` (1/0) of the same worklog. Seeded worklogs: 1 =
        // approved 'A', invoiced 1; 2 = approved 'R', invoiced 0; 3 = approved
        // NULL, invoiced 1, so row 3's `approved` key is absent. The aggregate has
        // no order here, so the elements are sorted by id before comparing.
        const otherWorklog = tIssueWorklog.as('otherWorklog')

        ctx.mockNext({
            data: JSON.stringify([
                { id: 1, approved: true,  invoiced: true },
                { id: 2, approved: false, invoiced: false },
                { id: 3, approved: null,  invoiced: true },
            ]),
        })
        const row = await ctx.conn.selectFrom(tIssueWorklog)
            .select({
                data: ctx.conn.aggregateAsArray({
                    id:       tIssueWorklog.id,
                    approved: ctx.conn.subSelectUsing(tIssueWorklog).from(otherWorklog)
                        .where(otherWorklog.id.equals(tIssueWorklog.id))
                        .selectOneColumn(otherWorklog.approved)
                        .forUseAsInlineQueryValue(),
                    invoiced: ctx.conn.subSelectUsing(tIssueWorklog).from(otherWorklog)
                        .where(otherWorklog.id.equals(tIssueWorklog.id))
                        .selectOneColumn(otherWorklog.invoiced)
                        .forUseAsInlineQueryValue(),
                }),
            })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select cast(json_arrayagg(json_object('id', id, 'approved', (select (otherWorklog.approved = 'A') as result from issue_worklog as otherWorklog where otherWorklog.id = issue_worklog.id), 'invoiced', (select (otherWorklog.invoiced = 1) as result from issue_worklog as otherWorklog where otherWorklog.id = issue_worklog.id))) as char) as data from issue_worklog"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof row, {
            data: Array<{
                id:        number
                approved?: boolean
                invoiced?: boolean
            }>
        }>>()
        expect([...row.data].sort((a, b) => a.id - b.id)).toEqual([
            { id: 1, approved: true,  invoiced: true },
            { id: 2, approved: false, invoiced: false },
            { id: 3, invoiced: true },
        ])
        expect('approved' in row.data.find((element) => element.id === 3)!).toBe(false)
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('inline-aggregate-of-object-with-custom-booleans-expressions-cte-columns-and-inline-values', async () => {
        // The same own-adapter booleans as elements of an inline aggregated
        // array (`forUseAsInlineAggregatedArrayValue`), ordered by id, read from a
        // select without table. The order by wraps the select in a derived table,
        // so each flag is projected there and read back by the JSON builder.
        // Seeded worklogs: 1 = billable true, approved 'A', invoiced 1;
        // 2 = billable false, approved 'R', invoiced 0; 3 = billable NULL,
        // approved NULL, invoiced 1. Row 3's NULL values leave their keys absent.
        const flagsCte = ctx.conn.selectFrom(tIssueWorklog)
            .select({
                id:       tIssueWorklog.id,
                approved: tIssueWorklog.approved,
                invoiced: tIssueWorklog.invoiced,
                ands:     tIssueWorklog.approved.and(tIssueWorklog.invoiced),
            })
            .forUseInQueryAs('flagsCte')
        const otherWorklog = tIssueWorklog.as('otherWorklog')

        const flags = ctx.conn.selectFrom(tIssueWorklog)
            .innerJoin(flagsCte).on(flagsCte.id.equals(tIssueWorklog.id))
            .select({
                id:             tIssueWorklog.id,
                billable:       tIssueWorklog.billable,
                approved:       tIssueWorklog.approved,
                invoiced:       tIssueWorklog.invoiced,
                ands:           tIssueWorklog.approved.and(tIssueWorklog.billable).and(tIssueWorklog.invoiced),
                ors:            tIssueWorklog.approved.or(tIssueWorklog.billable).or(tIssueWorklog.invoiced),
                cteApproved:    flagsCte.approved,
                cteInvoiced:    flagsCte.invoiced,
                cteAnds:        flagsCte.ands,
                inlineApproved: ctx.conn.subSelectUsing(tIssueWorklog).from(otherWorklog)
                    .where(otherWorklog.id.equals(tIssueWorklog.id))
                    .selectOneColumn(otherWorklog.approved)
                    .forUseAsInlineQueryValue(),
                inlineInvoiced: ctx.conn.subSelectUsing(tIssueWorklog).from(otherWorklog)
                    .where(otherWorklog.id.equals(tIssueWorklog.id))
                    .selectOneColumn(otherWorklog.invoiced)
                    .forUseAsInlineQueryValue(),
            })
            .orderBy('id')
            .forUseAsInlineAggregatedArrayValue()

        ctx.mockNext({
            data: JSON.stringify([
                { id: 1, billable: true,  approved: true,  invoiced: true,  ands: true,  ors: true,  cteApproved: true,  cteInvoiced: true,  cteAnds: true,  inlineApproved: true,  inlineInvoiced: true },
                { id: 2, billable: false, approved: false, invoiced: false, ands: false, ors: false, cteApproved: false, cteInvoiced: false, cteAnds: false, inlineApproved: false, inlineInvoiced: false },
                { id: 3, billable: null,  approved: null,  invoiced: true,  ands: null,  ors: true,  cteApproved: null,  cteInvoiced: true,  cteAnds: null,  inlineApproved: null,  inlineInvoiced: true },
            ]),
        })
        const row = await ctx.conn.selectFromNoTable()
            .select({ data: flags })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"with flagsCte as (select id as id, (approved = 'A') as approved, (invoiced = 1) as invoiced, approved = 'A' and invoiced = 1 as ands from issue_worklog) select cast((select json_arrayagg(json_object('id', issue_worklog.id, 'billable', issue_worklog.billable, 'approved', (issue_worklog.approved = 'A'), 'invoiced', (issue_worklog.invoiced = 1), 'ands', issue_worklog.approved = 'A' and issue_worklog.billable and issue_worklog.invoiced = 1, 'ors', issue_worklog.approved = 'A' or issue_worklog.billable or issue_worklog.invoiced = 1, 'cteApproved', flagsCte.approved, 'cteInvoiced', flagsCte.invoiced, 'cteAnds', flagsCte.ands, 'inlineApproved', (select (otherWorklog.approved = 'A') as result from issue_worklog as otherWorklog where otherWorklog.id = issue_worklog.id), 'inlineInvoiced', (select (otherWorklog.invoiced = 1) as result from issue_worklog as otherWorklog where otherWorklog.id = issue_worklog.id)) order by issue_worklog.id) from issue_worklog inner join flagsCte on flagsCte.id = issue_worklog.id) as char) as data"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof row, {
            data: Array<{
                id:              number
                billable?:       boolean
                approved?:       boolean
                invoiced:        boolean
                ands?:           boolean
                ors?:            boolean
                cteApproved?:    boolean
                cteInvoiced:     boolean
                cteAnds?:        boolean
                inlineApproved?: boolean
                inlineInvoiced?: boolean
            }>
        }>>()
        expect(row).toEqual({
            data: [
                { id: 1, billable: true,  approved: true,  invoiced: true,  ands: true,  ors: true,  cteApproved: true,  cteInvoiced: true,  cteAnds: true,  inlineApproved: true,  inlineInvoiced: true },
                { id: 2, billable: false, approved: false, invoiced: false, ands: false, ors: false, cteApproved: false, cteInvoiced: false, cteAnds: false, inlineApproved: false, inlineInvoiced: false },
                { id: 3, invoiced: true, ors: true, cteInvoiced: true, inlineInvoiced: true },
            ],
        })
        // The NULL values of row 3 are absent keys, not present as null.
        expect(['billable', 'approved', 'ands', 'cteApproved', 'cteAnds', 'inlineApproved'].filter((key) => key in row.data[2]!)).toEqual([])
    })
    */
})

void function (_exact: Exact<unknown, unknown>, _releaseTag: ReleaseTag) {}
