// Coverage of column-factory overloads the original four domain tables
// don't exercise, declared on the real `issue_worklog` / `project_release`
// fixtures:
//   - date-only (`localDate`) / time-only (`localTime`) columns
//   - a nullable plain boolean with NO adapter
//   - a nullable bigint
//   - a plain `enum` column (not virtual)
//   - an `optionalColumnWithDefaultValue` (omittable + nullable)
//   - branded `LocalDatesType/LocalTimesType/LocalDateTimesType` columns
//   - an `EqualableType` (equality-only) column
//   - a `ComparableType` column (confers `<` / between / orderBy)
//
// Each round-trips: the projected TYPE (`assertType`), the emitted SQL
// (snapshot) and — where the value is driver-stable — the runtime value.
// Date/time values use the structural `ctx.realDbEnabled` guard because
// each driver normalises them differently (the exhaustive value matrix
// lives in config.datetime-roundtrip.test.ts). TZ=UTC is forced by the
// suite (test/lib/setupTimezone.ts).

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssueWorklog, tProjectRelease, DBConnection } from '../../domain/connection.js'
import type { ReleaseChannel, WorklogActivity } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { BigintType, BooleanType, IntType, sync, Table } from '#ts-sql-query'
import { ComparableType } from '#ts-sql-query'

// The data types of the values of the user, each one a class of the family of its values
abstract class SemverType extends ComparableType<string, 'Semver'> {
    static override readonly type = 'Semver'
}

// issue_worklog with its built-in data types given by their classes instead of their names
const tWorklogByClass = new (class TWorklogByClass extends Table<DBConnection, 'TWorklogByClass'> {
    id = this.primaryKey('id', IntType)
    billable = this.optionalColumn('billable', BooleanType)
    durationMs = this.optionalColumn('duration_ms', BigintType)
    constructor() {
        super('issue_worklog')
    }
})()

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('local-date-and-local-time-columns-project-as-date', async () => {
        // `column(name, 'localDate')` and `column(name, 'localTime')`
        // project as a JS Date. Worklog 1: work_date 2024-03-04,
        // started_at 09:15:00.
        // sqlite normalises a date-only value to 10:00 UTC and a time-only
        // value onto 1970-01-01 (see config.datetime-roundtrip.test.ts); the
        // primed mock value is that same normalised Date, so one deep-equality
        // assertion holds in both mock and real modes. `workDate` is a required
        // localDate column; `startedAt` is an optional localTime column (a
        // worklog whose start clock-time wasn't recorded), so it projects as
        // `Date | undefined`. Worklog 1 has both set.
        const expected = [{ id: 1, workDate: new Date(Date.UTC(2024, 2, 4, 10, 0, 0)), startedAt: new Date(Date.UTC(1970, 0, 1, 9, 15, 0)) }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    workDate: tIssueWorklog.workDate,
                    startedAt: tIssueWorklog.startedAt,
                })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, work_date as workDate, started_at as startedAt from issue_worklog where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; workDate: Date; startedAt?: Date }>>>()
        expect(rows).toEqual(expected)
    })

    test('optional-plain-boolean-column-projects-as-optional-boolean', async () => {
        // `optionalColumn(name, 'boolean')` with NO adapter →
        // `boolean | undefined`, marshalled from the native 0/1 storage
        // (distinct from the Y/N CustomBooleanTypeAdapter columns). Worklog
        // 1 billable=true, 2 false, 3 NULL (absent).
        ctx.mockNext([
            { id: 1, billable: true },
            { id: 2, billable: false },
            { id: 3, billable: undefined },
        ])
        const rows = sync(
            ctx.conn.selectFrom(tIssueWorklog).select({ id: tIssueWorklog.id, billable: tIssueWorklog.billable }).orderBy('id').executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, billable as billable from issue_worklog order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ id: number; billable?: boolean }>>>()
        expect(rows).toEqual([{ id: 1, billable: true }, { id: 2, billable: false }, { id: 3 }])
    })

    test('optional-bigint-column-projects-as-optional-bigint', async () => {
        // `optionalColumn(name, 'bigint')` → `bigint | undefined`.
        // Worklog 1 duration_ms 5400000, worklog 2 NULL (absent).
        ctx.mockNext([
            { id: 1, durationMs: 5400000n },
            { id: 2, durationMs: undefined },
        ])
        const rows = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.in([1, 2]))
                .select({ id: tIssueWorklog.id, durationMs: tIssueWorklog.durationMs })
                .orderBy('id')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, duration_ms as durationMs from issue_worklog where id in (?1, ?2) order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            2,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; durationMs?: bigint }>>>()
        expect(rows).toEqual([{ id: 1, durationMs: 5400000n }, { id: 2 }])
    })

    test('built-in-data-types-given-by-their-classes', async () => {
        // A built-in data type given by its class (`IntType`, `BooleanType`, `BigintType`) declares the column its name
        // declares: the same projected type, SQL and values as `tIssueWorklog`. Worklog 1 billable=true,
        // duration_ms 5400000; worklog 2 billable=false, duration_ms NULL (absent).
        ctx.mockNext([
            { id: 1, billable: true, durationMs: 5400000n },
            { id: 2, billable: false, durationMs: undefined },
        ])
        const rows = sync(
            ctx.conn
                .selectFrom(tWorklogByClass)
                .where(tWorklogByClass.id.in([1, 2]))
                .select({ id: tWorklogByClass.id, billable: tWorklogByClass.billable, durationMs: tWorklogByClass.durationMs })
                .orderBy('id')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, billable as billable, duration_ms as durationMs from issue_worklog where id in (?1, ?2) order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            2,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; billable?: boolean; durationMs?: bigint }>>>()
        expect(rows).toEqual([
            { id: 1, billable: true, durationMs: 5400000n },
            { id: 2, billable: false },
        ])
    })

    test('plain-enum-column-projects-as-the-enum-union', async () => {
        // `column(name, EnumType.of('WorklogActivity'))` — a plain (non-virtual)
        // enum column. Projects as the enum value union.
        ctx.mockNext([
            { id: 1, activity: 'coding' },
            { id: 2, activity: 'review' },
            { id: 3, activity: 'meeting' },
        ])
        const rows = sync(
            ctx.conn.selectFrom(tIssueWorklog).select({ id: tIssueWorklog.id, activity: tIssueWorklog.activity }).orderBy('id').executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, activity as activity from issue_worklog order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ id: number; activity: WorklogActivity }>>>()
        expect(rows).toEqual([
            { id: 1, activity: 'coding' },
            { id: 2, activity: 'review' },
            { id: 3, activity: 'meeting' },
        ])
    })

    test('optional-column-with-default-value-projects-optional-and-is-omittable-on-insert', async () => {
        // `optionalColumnWithDefaultValue(name, 'int')` →
        // `'optional' & ColumnWithDefaultValue`: projects as `number |
        // undefined`, AND is omittable on insert (the DB DEFAULT applies).
        // Worklog 2 left minutes running → NULL (absent).
        ctx.mockNext([
            { id: 1, minutes: 90 },
            { id: 2, minutes: undefined },
        ])
        const rows = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.in([1, 2]))
                .select({ id: tIssueWorklog.id, minutes: tIssueWorklog.minutes })
                .orderBy('id')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, minutes as minutes from issue_worklog where id in (?1, ?2) order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            2,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; minutes?: number }>>>()
        expect(rows).toEqual([{ id: 1, minutes: 90 }, { id: 2 }])

        // Omittable on insert: a values object without `minutes` typechecks
        // (the column has a DB default). `startedAt` is also omitted — it is an
        // optional column, so leaving it out of the insert is valid.
        await ctx.withRollback(async () => {
            ctx.mockNext(99)
            const inserted = sync(
                ctx.conn
                    .insertInto(tIssueWorklog)
                    .values({ issueId: 1, workDate: new Date(Date.UTC(2024, 2, 7, 10, 0, 0)), activity: 'coding' })
                    .executeInsert(),
            )
            assertType<Exact<typeof inserted, number>>()
            expect(typeof inserted).toBe('number')
            // On a real engine the row was genuinely added (3 seeded + 1) —
            // the proof the column is omittable, not that the call just
            // type-checks.
            if (ctx.realDbEnabled) {
                const ids = sync(ctx.conn.selectFrom(tIssueWorklog).selectOneColumn(tIssueWorklog.id).executeSelectMany())
                expect(ids).toHaveLength(4)
            }
        })
    })

    test('own-local-date-time-columns-project-as-date', async () => {
        // branded `LocalDatesType` / `LocalTimesType` /
        // `LocalDateTimesType` columns project as JS Date (the optional one
        // as `Date | undefined`). Release 1: released_on 2024-01-15,
        // cutoff_time 17:00:00, signed_off_at 2024-01-14 12:30:00.
        // Same normalisation as the plain localDate/localTime columns above
        // (the branded LocalDates/Times/DateTimesType types marshal through their native base
        // localDate / localTime / localDateTime); one deep-equality assertion
        // holds in both modes.
        const expected = [
            {
                id: 1,
                releasedOn: new Date(Date.UTC(2024, 0, 15, 10, 0, 0)),
                cutoffTime: new Date(Date.UTC(1970, 0, 1, 17, 0, 0)),
                signedOffAt: new Date(Date.UTC(2024, 0, 14, 12, 30, 0)),
            },
        ]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectRelease)
                .where(tProjectRelease.id.equals(1))
                .select({
                    id: tProjectRelease.id,
                    releasedOn: tProjectRelease.releasedOn,
                    cutoffTime: tProjectRelease.cutoffTime,
                    signedOffAt: tProjectRelease.signedOffAt,
                })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, released_on as releasedOn, cutoff_time as cutoffTime, signed_off_at as signedOffAt from project_release where id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; releasedOn: Date; cutoffTime: Date; signedOffAt?: Date }>>>()
        expect(rows).toEqual(expected)
    })

    test('own-equality-only-column-projects-as-its-branded-type', async () => {
        // `column(name, ReleaseChannelType)` → a TypeAdapter
        // backed equalable value source carrying the branded `ReleaseChannel`
        // type; equality is the available operator. Release 1 channel
        // 'stable'.
        ctx.mockNext([{ id: 1, channel: 'stable' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectRelease)
                .where(tProjectRelease.channel.equals('stable'))
                .select({ id: tProjectRelease.id, channel: tProjectRelease.channel })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, channel as channel from project_release where channel = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "stable",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; channel: ReleaseChannel }>>>()
        expect(rows).toEqual([{ id: 1, channel: 'stable' }])
    })

    test('own-comparable-column-confers-ordering-operators', async () => {
        // `column(name, SemverType)` → a
        // comparable value source: `lessThan` / `between` / `orderBy` are all
        // available at the column site (an equalable value source could not
        // express them). Versions below 1.3.0: release 1 (1.2.0) and 3
        // (0.9.0); ordered descending.
        ctx.mockNext([
            { id: 1, version: '1.2.0' },
            { id: 3, version: '0.9.0' },
        ])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectRelease)
                .where(tProjectRelease.version.lessThan('1.3.0'))
                .select({ id: tProjectRelease.id, version: tProjectRelease.version })
                .orderBy('version', 'desc')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, version as version from project_release where version < ?1 order by version desc"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "1.3.0",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; version: string }>>>()
        expect(rows).toEqual([
            { id: 1, version: '1.2.0' },
            { id: 3, version: '0.9.0' },
        ])
    })
    test('own-comparable-comparison-surface', async () => {
        // lessOrEqual / between / in / notEquals on a `ComparableType` column
        // all yield a plain boolean (the brand does not survive a predicate),
        // projected as boolean columns. Release 1 version '1.2.0' satisfies all
        // four.
        ctx.mockNext([{ id: 1, le: true, bt: true, isin: true, ne: true }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectRelease)
                .where(tProjectRelease.id.equals(1))
                .select({
                    id: tProjectRelease.id,
                    le: tProjectRelease.version.lessOrEqual('1.3.0'),
                    bt: tProjectRelease.version.between('0.9.0', '1.3.0'),
                    isin: tProjectRelease.version.in(['1.2.0', '0.9.0']),
                    ne: tProjectRelease.version.notEquals('0.9.0'),
                })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, version <= ?1 as le, version between ?2 and ?3 as bt, version in (?4, ?5) as isin, version <> ?6 as ne from project_release where id = ?7"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "1.3.0",
            "0.9.0",
            "1.3.0",
            "1.2.0",
            "0.9.0",
            "0.9.0",
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; le: boolean; bt: boolean; isin: boolean; ne: boolean }>>>()
        expect(rows).toEqual([{ id: 1, le: true, bt: true, isin: true, ne: true }])
    })

    test('own-equality-only-non-equals-surface', async () => {
        // in / notIn / notEquals on an equality-only `EqualableType` column all yield
        // a plain boolean. Release 1 channel 'stable' is in {stable,beta}, not
        // in {canary}, and != 'canary'.
        ctx.mockNext([{ id: 1, isin: true, notin: true, ne: true }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectRelease)
                .where(tProjectRelease.id.equals(1))
                .select({
                    id: tProjectRelease.id,
                    isin: tProjectRelease.channel.in(['stable', 'beta']),
                    notin: tProjectRelease.channel.notIn(['canary']),
                    ne: tProjectRelease.channel.notEquals('canary'),
                })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, channel in (?1, ?2) as isin, channel not in (?3) as notin, channel <> ?4 as ne from project_release where id = ?5"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "stable",
            "beta",
            "canary",
            "canary",
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; isin: boolean; notin: boolean; ne: boolean }>>>()
        expect(rows).toEqual([{ id: 1, isin: true, notin: true, ne: true }])
    })

    test('own-brand-survives-nullable-and-optionality-modifiers', async () => {
        // valueWhenNull / asOptional return the same branded value source,
        // flipping only optionality. valueWhenNull on the optional UuidsType
        // `signingKey` makes it required (leaf `string`); asOptional on the
        // required LocalDatesType `releasedOn` makes it optional (leaf `Date`,
        // projected `ro?: Date`). Release 2 has a NULL signing_key (so the
        // fallback wins) and released_on 2024-02-20 (normalised to 10:00 UTC).
        const NIL_UUID = '00000000-0000-0000-0000-000000000000'
        const ro = new Date(Date.UTC(2024, 1, 20, 10, 0, 0))
        ctx.mockNext([{ id: 2, key: NIL_UUID, ro }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectRelease)
                .where(tProjectRelease.id.equals(2))
                .select({
                    id: tProjectRelease.id,
                    key: tProjectRelease.signingKey.valueWhenNull(NIL_UUID),
                    ro: tProjectRelease.releasedOn.asOptional(),
                })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, ifnull(signing_key, ?1) as key, released_on as ro from project_release where id = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "00000000-0000-0000-0000-000000000000",
            2,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; key: string; ro?: Date }>>>()
        expect(rows).toEqual([{ id: 2, key: NIL_UUID, ro }])
    })
    test('const-sourced-own-comparable-operator', async () => {
        // An operator on a const-sourced custom value: a `ComparableType`
        // const is the receiver, compared to the typed `version` column to keep
        // the SQL resolvable on every engine ('0.5.0' < version). Release 1
        // version 1.2.0 -> true.
        ctx.mockNext([{ id: 1, lt: true }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectRelease)
                .where(tProjectRelease.id.equals(1))
                .select({
                    id: tProjectRelease.id,
                    lt: ctx.conn.const('0.5.0', SemverType).lessThan(tProjectRelease.version),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, ?1 < version as lt from project_release where id = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "0.5.0",
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; lt: boolean }>>>()
        expect(rows).toEqual([{ id: 1, lt: true }])
    })
})
