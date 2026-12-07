// Write-side coverage for the custom / computed / virtual column kinds on the
// branded `tProjectRelease` / `tIssueWorklog` tables: a full insert marshalling
// the ComparableType / EqualableType / UuidsType / LocalDates/Times/DateTimesType columns (the
// computed `notes` and virtual `versionTag` are excluded from the emitted
// INSERT), `tIssueWorklog` insert variants (minutes / billable set or null, the
// required `activity` enum), and `insertFrom(select)` of branded types of the user.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tProjectRelease, tIssueWorklog, tProjectReview } from '../../domain/connection.js'
import type { ReleaseChannel } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { ComparableType, sync } from '#ts-sql-query'

// The data types of the values of the user, each one a class of the family of its values
abstract class SemverType extends ComparableType<string, 'Semver'> {
    static override readonly type = 'Semver'
}

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('insert-into-project-release-marshals-own-type-columns', async () => {
        // A full insert over the branded release columns: the ComparableType
        // `version`, EqualableType `channel`, optional UuidsType `signingKey`, and the
        // LocalDatesType/LocalTimesType/LocalDateTimesType columns each marshal through their native
        // base type on the write path. The emitted INSERT column list excludes
        // the computed `notes` and virtual `versionTag` columns.
        await ctx.withRollback(async () => {
            ctx.mockNext(99)
            const inserted = sync(
                ctx.conn
                    .insertInto(tProjectRelease)
                    .values({
                        projectId: 1,
                        version: '2.0.0',
                        channel: 'stable',
                        signingKey: '11111111-2222-4333-8444-555566667777',
                        releasedOn: new Date(Date.UTC(2024, 5, 1, 10, 0, 0)),
                        cutoffTime: new Date(Date.UTC(1970, 0, 1, 18, 0, 0)),
                        signedOffAt: new Date(Date.UTC(2024, 5, 1, 9, 0, 0)),
                    })
                    .executeInsert(),
            )

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"insert into project_release (project_id, version, channel, signing_key, released_on, cutoff_time, signed_off_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
                "2.0.0",
                "stable",
                "11111111-2222-4333-8444-555566667777",
                "2024-06-01",
                "18:00:00.000",
                "2024-06-01 09:00:00.000",
              ]
            `)
            assertType<Exact<typeof inserted, number>>()
            expect(typeof inserted).toBe('number')
            // On a real engine the row was genuinely added (3 seeded + 1).
            if (ctx.realDbEnabled) {
                const ids = sync(ctx.conn.selectFrom(tProjectRelease).selectOneColumn(tProjectRelease.id).executeSelectMany())
                expect(ids).toHaveLength(4)
            }
        })
    })

    test('insert-worklog-with-minutes-and-nullable-columns-set', async () => {
        // A worklog insert setting every optional column to a value: `minutes`,
        // `billable`, `startedAt`, `durationMs`, plus the required `activity` enum.
        await ctx.withRollback(async () => {
            ctx.mockNext(99)
            const inserted = sync(
                ctx.conn
                    .insertInto(tIssueWorklog)
                    .values({
                        issueId: 1,
                        workDate: new Date(Date.UTC(2024, 2, 10, 10, 0, 0)),
                        startedAt: new Date(Date.UTC(1970, 0, 1, 8, 30, 0)),
                        minutes: 120,
                        durationMs: 7200000n,
                        billable: true,
                        activity: 'review',
                    })
                    .executeInsert(),
            )

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"insert into issue_worklog (issue_id, work_date, started_at, minutes, duration_ms, billable, activity) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
                "2024-03-10",
                "08:30:00.000",
                120,
                7200000n,
                true,
                "review",
              ]
            `)
            assertType<Exact<typeof inserted, number>>()
            expect(typeof inserted).toBe('number')
            if (ctx.realDbEnabled) {
                const ids = sync(ctx.conn.selectFrom(tIssueWorklog).selectOneColumn(tIssueWorklog.id).executeSelectMany())
                expect(ids).toHaveLength(4)
            }
        })
    })

    test('insert-worklog-with-minutes-and-billable-set-to-null', async () => {
        // The nullable columns set EXPLICITLY to null (distinct from omitting
        // them): `minutes` and `billable` emit NULL placeholders.
        await ctx.withRollback(async () => {
            ctx.mockNext(99)
            const inserted = sync(
                ctx.conn
                    .insertInto(tIssueWorklog)
                    .values({
                        issueId: 2,
                        workDate: new Date(Date.UTC(2024, 2, 11, 10, 0, 0)),
                        minutes: null,
                        billable: null,
                        activity: 'meeting',
                    })
                    .executeInsert(),
            )

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"insert into issue_worklog (issue_id, work_date, minutes, billable, activity) values (?1, ?2, ?3, ?4, ?5)"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                2,
                "2024-03-11",
                null,
                null,
                "meeting",
              ]
            `)
            assertType<Exact<typeof inserted, number>>()
            expect(typeof inserted).toBe('number')
        })
    })

    test('insert-from-select-projects-branded-owns-into-project-release', async () => {
        // `insertFrom(select)` projecting the branded custom columns into
        // `tProjectRelease`: a select cloning release 1's custom columns (with a
        // new `version` so it does not collide) flows the ComparableType /
        // EqualableType / LocalDates/Times/DateTimesType values straight into the INSERT.
        await ctx.withRollback(async () => {
            ctx.mockNext(99)
            const inserted = sync(
                ctx.conn
                    .insertInto(tProjectRelease)
                    .from(
                        ctx.conn
                            .selectFrom(tProjectRelease)
                            .where(tProjectRelease.id.equals(1))
                            .select({
                                projectId: tProjectRelease.projectId,
                                version: ctx.conn.const('9.9.9', SemverType),
                                channel: tProjectRelease.channel,
                                signingKey: tProjectRelease.signingKey,
                                releasedOn: tProjectRelease.releasedOn,
                                cutoffTime: tProjectRelease.cutoffTime,
                                signedOffAt: tProjectRelease.signedOffAt,
                            }),
                    )
                    .executeInsert(),
            )

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"insert into project_release (project_id, version, channel, signing_key, released_on, cutoff_time, signed_off_at) select project_id as projectId, ?1 as version, channel as channel, signing_key as signingKey, released_on as releasedOn, cutoff_time as cutoffTime, signed_off_at as signedOffAt from project_release where id = ?2"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "9.9.9",
                1,
              ]
            `)
            assertType<Exact<typeof inserted, number>>()
            expect(typeof inserted).toBe('number')
            if (ctx.realDbEnabled) {
                const ids = sync(ctx.conn.selectFrom(tProjectRelease).selectOneColumn(tProjectRelease.id).executeSelectMany())
                expect(ids).toHaveLength(4)
            }
        })
    })

    test('insert-project-release-returning-branded-own-type-column', async () => {
        // INSERT … RETURNING of a branded custom column:
        // `returningOneColumn(channel)` reads the value back as the branded
        // `ReleaseChannel`, not a widened `string`. `channel` is used rather
        // than `version` because `Semver` collapses to `string` structurally.
        await ctx.withRollback(async () => {
            ctx.mockNext('canary')
            const channel = sync(
                ctx.conn
                    .insertInto(tProjectRelease)
                    .values({
                        projectId: 1,
                        version: '3.0.0',
                        channel: 'canary',
                        releasedOn: new Date(Date.UTC(2024, 6, 1, 10, 0, 0)),
                        cutoffTime: new Date(Date.UTC(1970, 0, 1, 12, 0, 0)),
                    })
                    .returningOneColumn(tProjectRelease.channel)
                    .executeInsertOne(),
            )

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"insert into project_release (project_id, version, channel, released_on, cutoff_time) values (?1, ?2, ?3, ?4, ?5) returning channel as result"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
                "3.0.0",
                "canary",
                "2024-07-01",
                "12:00:00.000",
              ]
            `)
            assertType<Exact<typeof channel, ReleaseChannel>>()
            expect(channel).toBe('canary')
        })
    })
    test('insert-into-project-review-marshals-non-boolean-adapters', async () => {
        // The per-column NON-boolean adapters on tProjectReview marshal on the
        // WRITE path: scaledTenthAdapter scales `score` x10 (8.5 -> 85) and
        // bracketAdapter passes `reviewerCode` through unchanged on write.
        await ctx.withRollback(async () => {
            ctx.mockNext(99)
            const inserted = sync(
                ctx.conn
                    .insertInto(tProjectReview)
                    .values({
                        projectId: 1,
                        reviewerCode: 'R-9',
                        score: 8.5,
                        reviewDate: new Date(Date.UTC(2024, 6, 1, 0, 0, 0)),
                        reviewTime: new Date(Date.UTC(1970, 0, 1, 9, 30, 0)),
                    })
                    .executeInsert(),
            )

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"insert into project_review (project_id, reviewer_code, score, review_date, review_time) values (?1, ?2, ?3, ?4, ?5)"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
                "R-9",
                85,
                "2024-07-01",
                "09:30:00.000",
              ]
            `)
            assertType<Exact<typeof inserted, number>>()
            expect(typeof inserted).toBe('number')
            if (ctx.realDbEnabled) {
                const ids = sync(ctx.conn.selectFrom(tProjectReview).selectOneColumn(tProjectReview.id).executeSelectMany())
                expect(ids).toHaveLength(2)
            }
        })
    })

    test('insert-worklog-with-branded-own-type-and-numeric-boolean-columns', async () => {
        // Write-path marshalling of the branded custom columns + the numeric
        // CustomBooleanTypeAdapter: billedAmount (Money -> double) and costCents
        // (Cents -> int) marshal through baseTypeForCustom, and a literal invoiced
        // value binds the boolean param inside `case when ... then 1 else 0 end`
        // (the numeric CustomBooleanTypeAdapter renders the value as a predicate).
        await ctx.withRollback(async () => {
            ctx.mockNext(99)
            const inserted = sync(
                ctx.conn
                    .insertInto(tIssueWorklog)
                    .values({
                        issueId: 1,
                        workDate: new Date(Date.UTC(2024, 2, 12, 10, 0, 0)),
                        activity: 'coding',
                        billedAmount: 12.5,
                        costCents: 250,
                        invoiced: true,
                    })
                    .executeInsert(),
            )

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"insert into issue_worklog (issue_id, work_date, activity, billed_amount, cost_cents, invoiced) values (?1, ?2, ?3, ?4, ?5, case when ?6 then 1 else 0 end)"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
                "2024-03-12",
                "coding",
                12.5,
                250,
                true,
              ]
            `)
            assertType<Exact<typeof inserted, number>>()
            expect(typeof inserted).toBe('number')
        })
    })
})
