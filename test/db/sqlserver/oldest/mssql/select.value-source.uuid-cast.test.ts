// Coverage of `.asString()` on a UUID value source — the only call site
// for the `asString()` emitter on every dialect's SqlBuilder — plus the
// string operations applied to the resulting `string` value source.
//
// `.asString()` erases the value type from `uuid` to `string` but keeps a
// private marker so SQL Server can still wrap the value in
// `convert(nvarchar(36), …)` wherever a `uniqueidentifier` would otherwise be
// fed to a string function (concat, trim, substring, string_agg,
// valueWhenNull, typed/raw fragments) — and skip the `lower(…)`/collation
// on the insensitive `like` family (a `uniqueidentifier` already compares
// case-insensitively). This file exercises every one of those emission
// paths against the seeded `uuid` column `tIssue.externalRef` (issues 1
// and 2 carry a uuid; 3 and 4 leave it NULL), so the per-dialect SQL is
// pinned and the convert / no-convert decision is covered end to end.
//
// dynamic conditions reach this surface automatically: filtering a `uuid`
// column through a `StringFilter` applies `.asString()` for you, so these
// emission paths are not exotic (docs/api/dynamic-conditions.md).

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssue, tProjectRelease, tProject } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { UuidsType } from '#ts-sql-query'

// The data types of the values of the user, each one a class of the family of its values
abstract class SigningKeyType extends UuidsType<string, 'SigningKey'> {
    static override readonly type = 'SigningKey'
}

const UUID_VALUE = 'f47ac10b-58cc-4372-a567-0e02b2c3d479'
const REF1 = '0a8f9c1e-1111-4222-8333-444455556666' // issue 1
const REF2 = '7b3e9d20-2222-4c55-9b66-dddd00009999' // issue 2
const REF_F = 'f0000000-0000-4000-8000-000000000003'
const SIGNING_KEY1 = '0a8f9c1e-1111-4222-8333-444455556666' // release 1
const SIGNING_KEY3 = '7b3e9d20-2222-4c55-9b66-dddd00009999' // release 3

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('uuid-asString-on-const', async () => {
        ctx.mockNext(UUID_VALUE)
        const connection = ctx.conn
        const result = await connection.selectFromNoTable().selectOneColumn(connection.const(UUID_VALUE, 'uuid').asString()).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select @0 as result"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "f47ac10b-58cc-4372-a567-0e02b2c3d479",
          ]
        `)
        // SQL Server gives a uniqueidentifier in upper case; the library gives
        // its text in lower case.
        expect(result).toBe(UUID_VALUE)
    })

    test('uuid-asString-on-column', async () => {
        ctx.mockNext(REF1)
        const ref = await ctx.conn.selectFrom(tIssue).where(tIssue.id.equals(1)).selectOneColumn(tIssue.externalRef.asString()).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select external_ref as result from issue where id = @0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof ref, string | null>>()
        // SQL Server gives a uniqueidentifier in upper case; the library gives
        // its text in lower case.
        expect(ref).toEqual(REF1)
    })

    test('uuid-asString-concat', async () => {
        // The receiver and the argument are both uuid-derived strings, so
        // both operand positions of the concat get the SQL Server convert.
        const expected = REF1 + REF1
        ctx.mockNext(expected)
        const ref = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .selectOneColumn(tIssue.externalRef.asString().concat(tIssue.externalRef.asString()))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select lower(convert(nvarchar(36), external_ref)) + lower(convert(nvarchar(36), external_ref)) as result from issue where id = @0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof ref, string | null>>()
        expect(ref).toEqual(expected)
    })

    test('uuid-asString-trim', async () => {
        ctx.mockNext(REF1)
        const ref = await ctx.conn.selectFrom(tIssue).where(tIssue.id.equals(1)).selectOneColumn(tIssue.externalRef.asString().trim()).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select trim(lower(convert(nvarchar(36), external_ref))) as result from issue where id = @0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof ref, string | null>>()
        expect(ref).toEqual(REF1)
    })

    test('uuid-asString-substring', async () => {
        const expected = REF1.substring(0, 8)
        ctx.mockNext(expected)
        const ref = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .selectOneColumn(tIssue.externalRef.asString().substring(0, 8))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select substring(lower(convert(nvarchar(36), external_ref)), @0, @1) as result from issue where id = @2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            8,
            1,
          ]
        `)
        assertType<Exact<typeof ref, string | null>>()
        expect(ref).toEqual(expected)
    })

    test('uuid-asString-valueWhenNull-fallback', async () => {
        // Issue 3 has a NULL external_ref; the uuid-derived receiver falls
        // back to the placeholder. Exercises the receiver-side convert.
        ctx.mockNext('(no ref)')
        const ref = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(3))
            .selectOneColumn(tIssue.externalRef.asString().valueWhenNull('(no ref)'))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select coalesce(lower(convert(nvarchar(36), external_ref)), @0) as result from issue where id = @1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "(no ref)",
            3,
          ]
        `)
        assertType<Exact<typeof ref, string>>()
        expect(ref).toEqual('(no ref)')
    })

    test('uuid-asString-as-valueWhenNull-value', async () => {
        // Issue 1 has a NULL body, so the uuid-derived fallback value wins.
        // Exercises the argument-side convert of valueWhenNull.
        ctx.mockNext(REF1)
        const ref = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .selectOneColumn(tIssue.body.valueWhenNull(tIssue.externalRef.asString()))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select coalesce(body, lower(convert(nvarchar(36), external_ref))) as result from issue where id = @0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof ref, string | null>>()
        expect(ref).toEqual(REF1)
    })

    test('uuid-asString-concatIgnoringNull', async () => {
        // Issue 1 has a NULL body: the uuid-derived text is the receiver of one
        // concatIgnoringNull and the value of the other, and the NULL adds nothing.
        const expected = [{ id: 1, refFirst: REF1, refLast: REF1 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .select({
                id: tIssue.id,
                refFirst: tIssue.externalRef.asString().concatIgnoringNull(tIssue.body),
                refLast: tIssue.body.concatIgnoringNull(tIssue.externalRef.asString()),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, concat(lower(convert(nvarchar(36), external_ref)), body) as refFirst, concat(body, lower(convert(nvarchar(36), external_ref))) as refLast from issue where id = @0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; refFirst?: string; refLast?: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('uuid-asString-nullIfValue', async () => {
        // Issue 1's ref is not 'none', so it is kept; it is its own ref, so it is null; the title of
        // issue 1 is not its ref, so it is kept.
        const expected = [{ id: 1, kept: REF1, title: 'Update hero copy' }]
        ctx.mockNext([{ id: 1, kept: REF1, removed: null, title: 'Update hero copy' }])
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .select({
                id: tIssue.id,
                kept: tIssue.externalRef.asString().nullIfValue('none'),
                removed: tIssue.externalRef.asString().nullIfValue(REF1),
                title: tIssue.title.nullIfValue(tIssue.externalRef.asString()),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, nullif(lower(convert(nvarchar(36), external_ref)), @0) as kept, nullif(lower(convert(nvarchar(36), external_ref)), @1) as removed, nullif(title, lower(convert(nvarchar(36), external_ref))) as title from issue where id = @2"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "none",
            "0a8f9c1e-1111-4222-8333-444455556666",
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; kept?: string; removed?: string; title?: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('uuid-asString-max-and-min', async () => {
        // Issue 2's ref becomes REF_F: as texts REF1 (0a8f...) is the first and REF_F (f000...) the last, though
        // the last bytes of REF_F are the smaller.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ externalRef: REF_F }).where(tIssue.id.equals(2)).executeUpdate()
            const expected = [{ smallest: REF1, largest: REF_F }]
            ctx.mockNext(expected)
            const rows = await ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.projectId.equals(1))
                .select({
                    smallest: ctx.conn.min(tIssue.externalRef.asString()),
                    largest: ctx.conn.max(tIssue.externalRef.asString()),
                })
                .executeSelectMany()
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select min(lower(convert(nvarchar(36), external_ref))) as smallest, max(lower(convert(nvarchar(36), external_ref))) as largest from issue where project_id = @0"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<Exact<typeof rows, Array<{ smallest?: string; largest?: string }>>>()
            expect(rows).toEqual(expected)
        })
    })

    test('uuid-asString-ordered-by-its-text', async () => {
        // Issue 2's ref becomes REF_F: as texts REF1 (0a8f...) is before REF_F (f000...), though the last bytes of
        // REF_F are the smaller, and its version fields too. Issues 3 and 4 have no ref.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ externalRef: REF_F }).where(tIssue.id.equals(2)).executeUpdate()

            const expected = [
                { id: 1, ref: REF1 },
                { id: 2, ref: REF_F },
            ]
            ctx.mockNext(expected)
            const byName = await ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.projectId.equals(1))
                .select({ id: tIssue.id, ref: tIssue.externalRef.asString() })
                .orderBy('ref')
                .executeSelectMany()
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select id as id, external_ref as ref from issue where project_id = @0 order by lower(convert(nvarchar(36), external_ref))"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<Exact<typeof byName, Array<{ id: number; ref?: string }>>>()
            expect(byName).toEqual(expected)

            const expectedNullsFirst = [{ id: 3 }, { id: 4 }, { id: 2, ref: REF_F }, { id: 1, ref: REF1 }]
            ctx.mockNext(expectedNullsFirst)
            const nullsFirst = await ctx.conn
                .selectFrom(tIssue)
                .select({ id: tIssue.id, ref: tIssue.externalRef.asString() })
                .orderBy('ref', 'desc nulls first')
                .orderBy('id')
                .executeSelectMany()
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select id as id, external_ref as ref from issue order by iif(issue.external_ref is not null, 1, 0), lower(convert(nvarchar(36), external_ref)) desc, id"`,
            )
            expect(nullsFirst).toEqual(expectedNullsFirst)

            const expectedNullsLast = [{ id: 1, ref: REF1 }, { id: 2, ref: REF_F }, { id: 3 }, { id: 4 }]
            ctx.mockNext(expectedNullsLast)
            const nullsLast = await ctx.conn
                .selectFrom(tIssue)
                .select({ id: tIssue.id, ref: tIssue.externalRef.asString() })
                .orderBy('ref', 'asc nulls last')
                .orderBy('id')
                .executeSelectMany()
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select id as id, external_ref as ref from issue order by iif(issue.external_ref is null, 1, 0), lower(convert(nvarchar(36), external_ref)) asc, id"`,
            )
            expect(nullsLast).toEqual(expectedNullsLast)

            ctx.mockNext([{ id: 2 }, { id: 1 }])
            const byExpression = await ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.projectId.equals(1))
                .select({ id: tIssue.id })
                .orderBy(tIssue.externalRef.asString(), 'desc')
                .executeSelectMany()
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select id as id from issue where project_id = @0 order by lower(convert(nvarchar(36), issue.external_ref)) desc"`,
            )
            assertType<Exact<typeof byExpression, Array<{ id: number }>>>()
            expect(byExpression).toEqual([{ id: 2 }, { id: 1 }])

            ctx.mockNext([
                { id: 2, ref: REF_F },
                { id: 1, ref: REF1 },
            ])
            const fromString = await ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.projectId.equals(1))
                .select({ id: tIssue.id, ref: tIssue.externalRef.asString() })
                .orderByFromString('ref desc')
                .executeSelectMany()
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select id as id, external_ref as ref from issue where project_id = @0 order by lower(convert(nvarchar(36), external_ref)) desc"`,
            )
            expect(fromString).toEqual([
                { id: 2, ref: REF_F },
                { id: 1, ref: REF1 },
            ])

            ctx.mockNext(expected)
            const insensitive = await ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.projectId.equals(1))
                .select({ id: tIssue.id, ref: tIssue.externalRef.asString() })
                .orderBy('ref', 'asc insensitive')
                .executeSelectMany()
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select id as id, external_ref as ref from issue where project_id = @0 order by lower(external_ref) asc"`,
            )
            expect(insensitive).toEqual(expected)

            ctx.mockNext([{ ref: REF1 }, { ref: REF_F }])
            const distinct = await ctx.conn
                .selectDistinctFrom(tIssue)
                .where(tIssue.projectId.equals(1))
                .select({ ref: tIssue.externalRef.asString() })
                .orderBy('ref')
                .executeSelectMany()
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select * from (select distinct external_ref as ref from issue where project_id = @0) as o_1_ order by lower(convert(nvarchar(36), ref))"`,
            )
            assertType<Exact<typeof distinct, Array<{ ref?: string }>>>()
            expect(distinct).toEqual([{ ref: REF1 }, { ref: REF_F }])

            ctx.mockNext([{ ref: REF_F }, { ref: REF1 }])
            const distinctByValueSource = await ctx.conn
                .selectDistinctFrom(tIssue)
                .where(tIssue.projectId.equals(1))
                .select({ ref: tIssue.externalRef.asString() })
                .orderBy(tIssue.externalRef.asString(), 'desc')
                .executeSelectMany()
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select * from (select distinct external_ref as ref from issue where project_id = @0) as o_1_ order by lower(convert(nvarchar(36), ref)) desc"`,
            )
            expect(distinctByValueSource).toEqual([{ ref: REF_F }, { ref: REF1 }])

            ctx.mockNext([
                { id: 2, ref: REF_F },
                { id: 1, ref: REF1 },
            ])
            const compound = await ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({ id: tIssue.id, ref: tIssue.externalRef.asString() })
                .unionAll(ctx.conn.selectFrom(tIssue).where(tIssue.id.equals(2)).select({ id: tIssue.id, ref: tIssue.externalRef.asString() }))
                .orderBy('ref', 'desc')
                .executeSelectMany()
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select * from (select id as id, external_ref as ref from issue where id = @0 union all select id as id, external_ref as ref from issue where id = @1) as o_1_ order by lower(convert(nvarchar(36), ref)) desc"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
                2,
              ]
            `)
            assertType<Exact<typeof compound, Array<{ id: number; ref?: string }>>>()
            expect(compound).toEqual([
                { id: 2, ref: REF_F },
                { id: 1, ref: REF1 },
            ])
        })
    })

    test('uuid-asString-ordered-by-its-text-as-aggregated-array', async () => {
        // The texts of the refs of project 1 in an aggregated array, ordered by their text, and distinct in
        // descending order. Issue 2's ref becomes REF_F: as texts REF1 (0a8f...) is before REF_F (f000...), though
        // the last bytes of REF_F are the smaller, and its version fields too.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ externalRef: REF_F }).where(tIssue.id.equals(2)).executeUpdate()

            const refs = ctx.conn
                .subSelectUsing(tProject)
                .from(tIssue)
                .where(tIssue.projectId.equals(tProject.id))
                .selectOneColumn(tIssue.externalRef.asString())
                .orderBy('result')
                .forUseAsInlineAggregatedArrayValue()
            ctx.mockNext({ id: 1, refs: '["' + REF1 + '", "' + REF_F + '"]' })
            const aggregated = await ctx.conn.selectFrom(tProject).where(tProject.id.equals(1)).select({ id: tProject.id, refs }).executeSelectOne()
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select id as id, (select concat('[', string_agg(isnull('"' + string_escape(convert(nvarchar(max), a_1_.result), 'json') + '"', 'null'), ','), ']') from (select external_ref as result from issue where project_id = project.id order by lower(convert(nvarchar(36), external_ref)) offset 0 rows) as a_1_) as refs from project where id = @0"`,
            )
            assertType<Exact<typeof aggregated, { id: number; refs: string[] }>>()
            expect(aggregated).toEqual({ id: 1, refs: [REF1, REF_F] })

            const distinctRefs = ctx.conn
                .selectDistinctFrom(tIssue)
                .where(tIssue.projectId.equals(1))
                .selectOneColumn(tIssue.externalRef.asString())
                .orderBy('result', 'desc')
                .forUseAsInlineAggregatedArrayValue()
            ctx.mockNext({ id: 1, refs: '["' + REF_F + '", "' + REF1 + '"]' })
            const distinctAggregated = await ctx.conn
                .selectFrom(tProject)
                .where(tProject.id.equals(1))
                .select({ id: tProject.id, refs: distinctRefs })
                .executeSelectOne()
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select id as id, (select concat('[', string_agg(isnull('"' + string_escape(convert(nvarchar(max), a_1_.result), 'json') + '"', 'null'), ','), ']') from (select * from (select distinct external_ref as result from issue where project_id = @0) as o_2_ order by lower(convert(nvarchar(36), result)) desc offset 0 rows) as a_1_) as refs from project where id = @1"`,
            )
            assertType<Exact<typeof distinctAggregated, { id: number; refs: string[] }>>()
            expect(distinctAggregated).toEqual({ id: 1, refs: [REF_F, REF1] })
        })
    })

    test('uuid-asString-computed-text-compared-with-a-text', async () => {
        // A text computed from the text of a uuid (nullIfValue, valueWhenNull, max) compared with a text that isn't a
        // uuid compares the texts: 'abc' is different from the refs of issues 1 and 2, and from REF1, the
        // fallback of issues 3 and 4, whose ref is null.
        ctx.mockNext([{ id: 1 }, { id: 2 }])
        const kept = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.externalRef.asString().nullIfValue('none').notEquals('abc'))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where nullif(lower(convert(nvarchar(36), external_ref)), @0) <> @1 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "none",
            "abc",
          ]
        `)
        assertType<Exact<typeof kept, Array<{ id: number }>>>()
        expect(kept).toEqual([{ id: 1 }, { id: 2 }])

        ctx.mockNext([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }])
        const withFallback = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.externalRef.asString().valueWhenNull(ctx.conn.const(REF1, 'uuid').asString()).notEquals('abc'))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id from issue where coalesce(lower(convert(nvarchar(36), external_ref)), lower(convert(nvarchar(36), @0))) <> @1 order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "0a8f9c1e-1111-4222-8333-444455556666",
            "abc",
          ]
        `)
        assertType<Exact<typeof withFallback, Array<{ id: number }>>>()
        expect(withFallback).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }])

        ctx.mockNext([{ projectId: 1, largest: REF2 }])
        const groups = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.projectId.equals(1))
            .groupBy(tIssue.projectId)
            .having(ctx.conn.max(tIssue.externalRef.asString()).notEquals('abc'))
            .select({ projectId: tIssue.projectId, largest: ctx.conn.max(tIssue.externalRef.asString()) })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project_id as projectId, max(lower(convert(nvarchar(36), external_ref))) as largest from issue where project_id = @0 group by project_id having max(lower(convert(nvarchar(36), external_ref))) <> @1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "abc",
          ]
        `)
        assertType<Exact<typeof groups, Array<{ projectId: number; largest?: string }>>>()
        expect(groups).toEqual([{ projectId: 1, largest: REF2 }])
    })

    test('uuid-asString-compared-with-a-text-that-is-not-a-uuid', async () => {
        // The text of a uuid compared with a text that isn't a uuid compares the texts: 'none' equals no ref, the two
        // refs are different from it, the null refs are distinct from it, and REF1 is in the list.
        ctx.mockNext([])
        const equal = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.externalRef.asString().equals('none'))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where lower(convert(nvarchar(36), external_ref)) = @0 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "none",
          ]
        `)
        assertType<Exact<typeof equal, Array<{ id: number }>>>()
        expect(equal).toEqual([])

        ctx.mockNext([{ id: 1 }, { id: 2 }])
        const different = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.externalRef.asString().notEquals('none'))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where lower(convert(nvarchar(36), external_ref)) <> @0 order by id"`)
        expect(different).toEqual([{ id: 1 }, { id: 2 }])

        ctx.mockNext([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }])
        const distinct = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.externalRef.asString().isNot('none'))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id from issue where not (case when lower(convert(nvarchar(36), external_ref)) = @0 then 1 else 0 end = 1) order by id"`,
        )
        expect(distinct).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }])

        ctx.mockNext([{ id: 1 }])
        const inTheList = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.externalRef.asString().in(['none', REF1]))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where lower(convert(nvarchar(36), external_ref)) in (@0, @1) order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "none",
            "0a8f9c1e-1111-4222-8333-444455556666",
          ]
        `)
        expect(inTheList).toEqual([{ id: 1 }])

        ctx.mockNext([{ id: 1 }, { id: 2 }])
        const notInTheList = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.externalRef.asString().notIn(['none']))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where lower(convert(nvarchar(36), external_ref)) not in (@0) order by id"`)
        expect(notInTheList).toEqual([{ id: 1 }, { id: 2 }])
    })

    test('uuid-asString-ordered-as-a-text', async () => {
        // As texts, REF1 (0a8f...) is before '5' and REF2 (7b3e...) after it; a uuid written in the query orders as a
        // text too: REF1 is before 50000000-..., REF2 after it.
        ctx.mockNext([{ id: 1 }])
        const before = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.externalRef.asString().lessThan('5'))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where lower(convert(nvarchar(36), external_ref)) < @0 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "5",
          ]
        `)
        assertType<Exact<typeof before, Array<{ id: number }>>>()
        expect(before).toEqual([{ id: 1 }])

        ctx.mockNext([{ id: 2 }])
        const after = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.externalRef.asString().greaterOrEqual('5'))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where lower(convert(nvarchar(36), external_ref)) >= @0 order by id"`)
        expect(after).toEqual([{ id: 2 }])

        ctx.mockNext([{ id: 1 }])
        const between = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.externalRef.asString().between('0', '5'))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where lower(convert(nvarchar(36), external_ref)) between @0 and @1 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "0",
            "5",
          ]
        `)
        expect(between).toEqual([{ id: 1 }])

        ctx.mockNext([{ id: 2 }])
        const notBetween = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.externalRef.asString().notBetween('0', '5'))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id from issue where lower(convert(nvarchar(36), external_ref)) not between @0 and @1 order by id"`,
        )
        expect(notBetween).toEqual([{ id: 2 }])

        ctx.mockNext([{ id: 1 }])
        const beforeAUuid = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.externalRef.asString().lessThan('50000000-0000-0000-0000-000000000000'))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where lower(convert(nvarchar(36), external_ref)) < @0 order by id"`)
        expect(beforeAUuid).toEqual([{ id: 1 }])
    })

    test('uuid-asString-compared-with-a-text-of-the-query', async () => {
        // The titles aren't uuids: no ref equals its title, the two refs are different from it, and as texts each
        // title ('Update hero copy', 'Redesign navbar') is after its ref (0a8f..., 7b3e...).
        ctx.mockNext([])
        const equal = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.externalRef.asString().equals(tIssue.title))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where lower(convert(nvarchar(36), external_ref)) = title order by id"`)
        assertType<Exact<typeof equal, Array<{ id: number }>>>()
        expect(equal).toEqual([])

        ctx.mockNext([{ id: 1 }, { id: 2 }])
        const different = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.title.notEquals(tIssue.externalRef.asString()))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where title <> lower(convert(nvarchar(36), external_ref)) order by id"`)
        expect(different).toEqual([{ id: 1 }, { id: 2 }])

        ctx.mockNext([{ id: 1 }, { id: 2 }])
        const after = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.title.greaterThan(tIssue.externalRef.asString()))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where title > lower(convert(nvarchar(36), external_ref)) order by id"`)
        expect(after).toEqual([{ id: 1 }, { id: 2 }])
    })

    test('uuid-asString-equals-a-uuid', async () => {
        // A text in the form of a uuid, or the text of another uuid: REF1 is issue 1's, REF1 and REF2 are the two refs,
        // each ref equals its own text, and REF1 is the signing key of release 1.
        ctx.mockNext([{ id: 1 }])
        const equal = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.externalRef.asString().equals(REF1))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where external_ref = @0 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "0a8f9c1e-1111-4222-8333-444455556666",
          ]
        `)
        assertType<Exact<typeof equal, Array<{ id: number }>>>()
        expect(equal).toEqual([{ id: 1 }])

        ctx.mockNext([{ id: 1 }, { id: 2 }])
        const inTheList = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.externalRef.asString().in([REF1, REF2]))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where external_ref in (@0, @1) order by id"`)
        expect(inTheList).toEqual([{ id: 1 }, { id: 2 }])

        ctx.mockNext([{ id: 1 }, { id: 2 }])
        const itself = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.externalRef.asString().equals(tIssue.externalRef.asString()))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where external_ref = external_ref order by id"`)
        expect(itself).toEqual([{ id: 1 }, { id: 2 }])

        ctx.mockNext([{ id: 1 }])
        const inASelect = await ctx.conn
            .selectFrom(tIssue)
            .where(
                tIssue.externalRef
                    .asString()
                    .in(ctx.conn.selectFrom(tProjectRelease).where(tProjectRelease.id.equals(1)).selectOneColumn(tProjectRelease.signingKey.asString())),
            )
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id from issue where external_ref in (select signing_key as result from project_release where id = @0) order by id"`,
        )
        expect(inASelect).toEqual([{ id: 1 }])
    })

    test('uuid-asString-equalsInsensitive-with-a-text-that-is-not-a-uuid-and-a-collation', async () => {
        // With insensitiveCollation set, and set to '': 'none' equals no ref ignoring case, the two refs are different
        // from 'NONE'.
        for (const collation of [ctx.exampleInsensitiveCollation, '']) {
            const conn = ctx.withInsensitiveCollation(collation)
            ctx.mockNext([])
            const equal = await conn
                .selectFrom(tIssue)
                .where(tIssue.externalRef.asString().equalsInsensitive('none'))
                .select({ id: tIssue.id })
                .orderBy('id')
                .executeSelectMany()
            assertType<Exact<typeof equal, Array<{ id: number }>>>()
            expect(equal).toEqual([])

            ctx.mockNext([{ id: 1 }, { id: 2 }])
            const different = await conn
                .selectFrom(tIssue)
                .where(tIssue.externalRef.asString().notEqualsInsensitive('NONE'))
                .select({ id: tIssue.id })
                .orderBy('id')
                .executeSelectMany()
            expect(different).toEqual([{ id: 1 }, { id: 2 }])
        }
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where convert(nvarchar(36), external_ref) <> @0 order by id"`)
    })

    test('uuid-asString-replaceAll-and-replaceAllInsensitive', async () => {
        // The first 4 characters of issue 1's ref replaced: the rest keeps the case of the text of the uuid.
        const expected = [{ id: 1, sensitive: 'zz' + REF1.substring(4), insensitive: 'zz' + REF1.substring(4) }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .select({
                id: tIssue.id,
                sensitive: tIssue.externalRef.asString().replaceAll('0a8f', 'zz'),
                insensitive: tIssue.externalRef.asString().replaceAllInsensitive('0a8f', 'zz'),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, replace(lower(convert(nvarchar(36), external_ref)) collate Latin1_General_BIN2, @0 collate Latin1_General_BIN2, @1) collate DATABASE_DEFAULT as sensitive, replace(lower(convert(nvarchar(36), external_ref)), @2, @3) as insensitive from issue where id = @4"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "0a8f",
            "zz",
            "0a8f",
            "zz",
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; sensitive?: string; insensitive?: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('uuid-asString-replaceAll-with-an-empty-text-to-look-for', async () => {
        // regexp_replace came with SQL Server 2025: before it, replace gives issue 1's ref as it is
        const expected = [{ id: 1, v: REF1 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .select({ id: tIssue.id, v: tIssue.externalRef.asString().replaceAll('', '-') })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, replace(lower(convert(nvarchar(36), external_ref)) collate Latin1_General_BIN2, '' collate Latin1_General_BIN2, @0) collate DATABASE_DEFAULT as v from issue where id = @1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "-",
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; v?: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('uuid-asString-stringConcat', async () => {
        // Aggregates the two seeded refs of project 1. The aggregate is
        // unordered, so the value assertion split-and-sorts.
        const expected = [REF1, REF2]
        ctx.mockNext(expected.join(','))
        const refs = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.projectId.equals(1))
            .selectOneColumn(ctx.conn.stringConcat(tIssue.externalRef.asString(), ','))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select string_agg(lower(convert(nvarchar(36), external_ref)), ',') as result from issue where project_id = @0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof refs, string | null>>()
        expect(refs!.split(',').sort()).toEqual([...expected].sort())
    })

    // NOT-APPLICABLE: SQL Server's STRING_AGG has no DISTINCT, so
    // stringConcatDistinct is not typed on SqlServerConnection.
    /*
    test('uuid-asString-stringConcatDistinct', async () => {
        // Same as stringConcat but DISTINCT. Project 1's two refs are
        // already distinct, so the split-and-sort assertion is unchanged.
        const expected = [REF1, REF2]
        ctx.mockNext(expected.join(','))
        const refs = await ctx.conn.selectFrom(tIssue)
            .where(tIssue.projectId.equals(1))
            .selectOneColumn(ctx.conn.stringConcatDistinct(tIssue.externalRef.asString(), ','))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select string_agg(distinct external_ref::text, $1) as result from issue where project_id = $2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            ",",
            1,
          ]
        `)
        assertType<Exact<typeof refs, string | null>>()
        expect(refs!.split(',').sort()).toEqual([...expected].sort())
    })
    */

    test('uuid-asString-startsWithInsensitive', async () => {
        const expected = [{ id: 1 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.externalRef.asString().startsWithInsensitive('0A8F'))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where external_ref like (@0 + '%') order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "0A8F",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('uuid-asString-notStartsWithInsensitive', async () => {
        const expected = [{ id: 1 }, { id: 2 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.externalRef.asString().notStartsWithInsensitive('ffff'))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where external_ref not like (@0 + '%') order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "ffff",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('uuid-asString-endsWithInsensitive', async () => {
        const expected = [{ id: 1 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.externalRef.asString().endsWithInsensitive('6666'))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where external_ref like ('%' + @0) order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "6666",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('uuid-asString-notEndsWithInsensitive', async () => {
        const expected = [{ id: 1 }, { id: 2 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.externalRef.asString().notEndsWithInsensitive('ffff'))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where external_ref not like ('%' + @0) order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "ffff",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('uuid-asString-containsInsensitive', async () => {
        const expected = [{ id: 1 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.externalRef.asString().containsInsensitive('1111'))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where external_ref like ('%' + @0 + '%') order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "1111",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('uuid-asString-notContainsInsensitive', async () => {
        const expected = [{ id: 1 }, { id: 2 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.externalRef.asString().notContainsInsensitive('beef'))
            .select({ id: tIssue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where external_ref not like ('%' + @0 + '%') order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "beef",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('uuid-asString-in-typed-fragment', async () => {
        const expected = REF1.toUpperCase()
        ctx.mockNext(expected)
        const ref = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .selectOneColumn(ctx.conn.fragmentWithType('string', 'required').sql`upper(${tIssue.externalRef.asString()})`)
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select upper(lower(convert(nvarchar(36), external_ref))) as result from issue where id = @0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof ref, string>>()
        expect(ref).toEqual(expected)
    })

    test('uuid-asString-in-raw-fragment', async () => {
        const expected = [{ id: 1 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .select({ id: tIssue.id })
            .customizeQuery({
                beforeColumns: ctx.conn.rawFragment`upper(${tIssue.externalRef.asString()}) as ref_upper, `,
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select upper(lower(convert(nvarchar(36), external_ref))) as ref_upper,  id as id from issue where id = @0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('uuid-asString-of-a-const-in-nullIfValue-min-max-and-a-fragment', async () => {
        // The text of a constant uuid is a text: not 'none', so nullIfValue keeps it; equal to REF1, so nullIfValue removes
        // it; the min and the max of the same text over the rows of issue 1; upper case in a fragment
        const ref = ctx.conn.const(REF1, 'uuid').asString()
        const expectedValues = { kept: REF1, inFragment: REF1.toUpperCase() }
        ctx.mockNext({ kept: REF1, removed: null, inFragment: REF1.toUpperCase() })
        const values = await ctx.conn
            .selectFromNoTable()
            .select({
                kept: ref.nullIfValue('none'),
                removed: ref.nullIfValue(REF1),
                inFragment: ctx.conn.fragmentWithType('string', 'required').sql`upper(${ref})`,
            })
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select nullif(lower(convert(nvarchar(36), @0)), @1) as kept, nullif(lower(convert(nvarchar(36), @2)), @3) as removed, upper(lower(convert(nvarchar(36), @4))) as inFragment"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "0a8f9c1e-1111-4222-8333-444455556666",
            "none",
            "0a8f9c1e-1111-4222-8333-444455556666",
            "0a8f9c1e-1111-4222-8333-444455556666",
            "0a8f9c1e-1111-4222-8333-444455556666",
          ]
        `)
        assertType<Exact<typeof values, { kept?: string; removed?: string; inFragment: string }>>()
        expect(values).toEqual(expectedValues)

        const expectedAggregates = { smallest: REF1, largest: REF1 }
        ctx.mockNext(expectedAggregates)
        const aggregates = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .select({
                smallest: ctx.conn.min(ref),
                largest: ctx.conn.max(ref),
            })
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select min(lower(convert(nvarchar(36), @0))) as smallest, max(lower(convert(nvarchar(36), @1))) as largest from issue where id = @2"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "0a8f9c1e-1111-4222-8333-444455556666",
            "0a8f9c1e-1111-4222-8333-444455556666",
            1,
          ]
        `)
        assertType<Exact<typeof aggregates, { smallest?: string; largest?: string }>>()
        expect(aggregates).toEqual(expectedAggregates)
    })

    test('uuid-asString-through-cte', async () => {
        // The uuid-derived `ref` column is projected into a CTE and then
        // operated on in the outer query, so the marker must survive the
        // CTE column boundary for SQL Server to still emit the convert.
        const expected = REF1 + '-x'
        ctx.mockNext(expected)
        const inner = ctx.conn.selectFrom(tIssue).where(tIssue.id.equals(1)).select({ ref: tIssue.externalRef.asString() }).forUseInQueryAs('w_uuid')
        const ref = await ctx.conn.selectFrom(inner).selectOneColumn(inner.ref.concat('-x')).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with w_uuid as (select external_ref as ref from issue where id = @0) select lower(convert(nvarchar(36), ref)) + @1 as result from w_uuid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "-x",
          ]
        `)
        assertType<Exact<typeof ref, string | null>>()
        expect(ref).toEqual(expected)
    })

    test('uuid-asString-in-a-union-with-a-text-column', async () => {
        // The column `ref` of the union is the text of issue 1's uuid in one arm
        // and the slug of project 2, a text that isn't a uuid, in the other: each
        // row keeps its text, the uuid in lower case.
        const expected = [
            { id: 1, ref: REF1 },
            { id: 2, ref: 'tools' },
        ]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .select({ id: tIssue.id, ref: tIssue.externalRef.asString() })
            .unionAll(ctx.conn.selectFrom(tProject).where(tProject.id.equals(2)).select({ id: tProject.id, ref: tProject.slug.asOptional() }))
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, lower(convert(nvarchar(36), external_ref)) as ref from issue where id = @0 union all select id as id, slug as ref from project where id = @1 order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            2,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; ref?: string }>>>()
        expect(rows).toEqual(expected)
    })
    test('own-uuid-asString-on-optional-column', async () => {
        // `.asString()` on a branded `UuidsType` column erases both the brand
        // and the uuid value type to a plain `string`. `signing_key` is optional,
        // so the single-column select resolves to `string | null`. Release 1
        // carries a signing key.
        ctx.mockNext(SIGNING_KEY1)
        const key = await ctx.conn
            .selectFrom(tProjectRelease)
            .where(tProjectRelease.id.equals(1))
            .selectOneColumn(tProjectRelease.signingKey.asString())
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select signing_key as result from project_release where id = @0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof key, string | null>>()
        // SQL Server gives a uniqueidentifier in upper case; the library gives
        // its text in lower case.
        expect(key).toEqual(SIGNING_KEY1)
    })

    test('own-uuid-comparison-surface-in-where', async () => {
        // notEquals / in on an equality-only `UuidsType` column filter the
        // rows. Release 3's signing key matches the IN list and differs from
        // release 1's key.
        const expected = [{ id: 3 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tProjectRelease)
            .where(tProjectRelease.signingKey.notEquals(SIGNING_KEY1))
            .where(tProjectRelease.signingKey.in([SIGNING_KEY3]))
            .select({ id: tProjectRelease.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from project_release where signing_key <> @0 and signing_key in (@1) order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "0a8f9c1e-1111-4222-8333-444455556666",
            "7b3e9d20-2222-4c55-9b66-dddd00009999",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('uuid-receiver-value-when-null-literal-on-null-row', async () => {
        // `valueWhenNull(literal)` on the UUID receiver directly (NOT via
        // `.asString()`) — the redefined uuid overload, result required.
        // Issue 3 has a NULL external_ref → the literal uuid fallback wins.
        ctx.mockNext(UUID_VALUE)
        const ref = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(3))
            .selectOneColumn(tIssue.externalRef.valueWhenNull(UUID_VALUE))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select coalesce(external_ref, @0) as result from issue where id = @1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "f47ac10b-58cc-4372-a567-0e02b2c3d479",
            3,
          ]
        `)
        assertType<Exact<typeof ref, string>>()
        expect(ref).toEqual(UUID_VALUE)
    })

    test('uuid-receiver-null-if-value-literal', async () => {
        // `nullIfValue(literal)` on the UUID receiver directly — the redefined
        // uuid overload, result optional. Issue 2's ref (REF2) ≠ the probe
        // (REF1), so the value is kept.
        ctx.mockNext(REF2)
        const ref = await ctx.conn.selectFrom(tIssue).where(tIssue.id.equals(2)).selectOneColumn(tIssue.externalRef.nullIfValue(REF1)).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select nullif(external_ref, @0) as result from issue where id = @1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "0a8f9c1e-1111-4222-8333-444455556666",
            2,
          ]
        `)
        assertType<Exact<typeof ref, string | null>>()
        expect(ref).toEqual(REF2)
    })

    test('own-uuid-receiver-null-if-value-literal', async () => {
        // `nullIfValue(literal)` on the CustomUuid receiver (signingKey /
        // 'SigningKey') directly — result optional. Release 1's signing key
        // (SIGNING_KEY1) ≠ the probe (SIGNING_KEY3), so the value is kept.
        ctx.mockNext(SIGNING_KEY1)
        const key = await ctx.conn
            .selectFrom(tProjectRelease)
            .where(tProjectRelease.id.equals(1))
            .selectOneColumn(tProjectRelease.signingKey.nullIfValue(SIGNING_KEY3))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select nullif(signing_key, @0) as result from project_release where id = @1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "7b3e9d20-2222-4c55-9b66-dddd00009999",
            1,
          ]
        `)
        assertType<Exact<typeof key, string | null>>()
        expect(key).toEqual(SIGNING_KEY1)
    })

    test('own-uuid-receiver-value-when-null-literal-on-null-row', async () => {
        // `valueWhenNull(literal)` on the CustomUuid receiver directly —
        // result required. Release 2 has a NULL signing_key → the literal
        // fallback wins.
        ctx.mockNext(UUID_VALUE)
        const key = await ctx.conn
            .selectFrom(tProjectRelease)
            .where(tProjectRelease.id.equals(2))
            .selectOneColumn(tProjectRelease.signingKey.valueWhenNull(UUID_VALUE))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select coalesce(signing_key, @0) as result from project_release where id = @1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "f47ac10b-58cc-4372-a567-0e02b2c3d479",
            2,
          ]
        `)
        assertType<Exact<typeof key, string>>()
        expect(key).toEqual(UUID_VALUE)
    })

    test('own-uuid-receiver-value-when-null-optional-value-source', async () => {
        // `valueWhenNull(optional value source)` on the CustomUuid receiver: the
        // optional VS default keeps the result optional. The default is
        // `.asOptional()` on the same column, present at runtime. Release 1's
        // signing_key is non-null.
        ctx.mockNext(REF1)
        const key = await ctx.conn
            .selectFrom(tProjectRelease)
            .where(tProjectRelease.id.equals(1))
            .selectOneColumn(tProjectRelease.signingKey.valueWhenNull(tProjectRelease.signingKey.asOptional()))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select coalesce(signing_key, signing_key) as result from project_release where id = @0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof key, string | null>>()
        expect(key).toEqual(REF1)
    })

    // Nullable-family modifiers (the modifier trio + value-source valueWhenNull /
    // nullIfValue) on the uuid and UuidsType leaves.

    test('uuid-receiver-modifier-trio', async () => {
        // The modifier trio on a uuid column (externalRef). asRequiredInOptionalObject()
        // passes the value through (req?: string); onlyWhenOrNull(false) /
        // ignoreWhenAsNull(true) replace the source with a build-time typed NULL, so
        // own / ign are absent under optional-as-undefined. Issue 1 external_ref REF1.
        const expected = { id: 1, req: REF1 }
        ctx.mockNext({ id: 1, req: REF1 })
        const row = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .select({
                id: tIssue.id,
                req: tIssue.externalRef.asRequiredInOptionalObject(),
                own: tIssue.externalRef.onlyWhenOrNull(false),
                ign: tIssue.externalRef.ignoreWhenAsNull(true),
            })
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, external_ref as req, null as own, null as ign from issue where id = @0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; req?: string; own?: string; ign?: string }>>()
        expect(row).toEqual(expected)
    })

    test('uuid-receiver-value-when-null-source', async () => {
        // valueWhenNull(value source) on the uuid receiver: the optional VS default
        // (.asOptional() on the same column) keeps the result optional. Issue 1
        // external_ref non-null → the column value.
        ctx.mockNext(REF1)
        const ref = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .selectOneColumn(tIssue.externalRef.valueWhenNull(tIssue.externalRef.asOptional()))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select coalesce(external_ref, external_ref) as result from issue where id = @0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof ref, string | null>>()
        expect(ref).toEqual(REF1)
    })

    test('uuid-receiver-value-when-null-source-realizes-the-null-inhabitant', async () => {
        // The NULL inhabitant of a still-optional `valueWhenNull(optional)` coalesce. Issue
        // 3's external_ref is NULL and the default (`.asOptional()` on the same column) is
        // NULL too, so `coalesce(external_ref, external_ref)` resolves NULL and the scalar
        // result's `| null` arm is realized. The object-projector twin drops the optional
        // leaf (absent) when NULL under the default asUndefined projector.
        ctx.mockNext(null)
        const ref = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(3))
            .selectOneColumn(tIssue.externalRef.valueWhenNull(tIssue.externalRef.asOptional()))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select coalesce(external_ref, external_ref) as result from issue where id = @0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
          ]
        `)
        assertType<Exact<typeof ref, string | null>>()
        expect(ref).toBeNull()

        // The object-projector twin: the still-optional coalesce leaf is dropped
        // (absent) when NULL under the default asUndefined projector.
        ctx.mockNext({ id: 3, ref: null })
        const row = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(3))
            .select({ id: tIssue.id, ref: tIssue.externalRef.valueWhenNull(tIssue.externalRef.asOptional()) })
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, coalesce(external_ref, external_ref) as ref from issue where id = @0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
          ]
        `)
        assertType<Exact<typeof row, { id: number; ref?: string }>>()
        expect('ref' in row).toBe(false)
        expect(row).toEqual({ id: 3 })
    })

    test('uuid-receiver-null-if-value-source', async () => {
        // nullIfValue(value source) on the uuid receiver: the probe is a const uuid
        // value source (a different uuid), so issue 1's ref (REF1) is kept.
        ctx.mockNext(REF1)
        const ref = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .selectOneColumn(tIssue.externalRef.nullIfValue(ctx.conn.const(UUID_VALUE, 'uuid')))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select nullif(external_ref, @0) as result from issue where id = @1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "f47ac10b-58cc-4372-a567-0e02b2c3d479",
            1,
          ]
        `)
        assertType<Exact<typeof ref, string | null>>()
        expect(ref).toEqual(REF1)
    })

    test('own-uuid-receiver-modifier-trio', async () => {
        // The modifier trio on an UuidsType column (signingKey / 'SigningKey' branded).
        // asRequiredInOptionalObject() keeps the mapped string (req?: string); the two
        // NULL-substitution modifiers drop own / ign to absent. Release 1 signing_key
        // SIGNING_KEY1.
        const expected = { id: 1, req: SIGNING_KEY1 }
        ctx.mockNext({ id: 1, req: SIGNING_KEY1 })
        const row = await ctx.conn
            .selectFrom(tProjectRelease)
            .where(tProjectRelease.id.equals(1))
            .select({
                id: tProjectRelease.id,
                req: tProjectRelease.signingKey.asRequiredInOptionalObject(),
                own: tProjectRelease.signingKey.onlyWhenOrNull(false),
                ign: tProjectRelease.signingKey.ignoreWhenAsNull(true),
            })
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, signing_key as req, null as own, null as ign from project_release where id = @0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; req?: string; own?: string; ign?: string }>>()
        expect(row).toEqual(expected)
    })

    test('own-uuid-receiver-null-if-value-source', async () => {
        // nullIfValue(value source) on the UuidsType receiver: the probe is a const
        // UuidsType value source (SIGNING_KEY3, a different key), so release 1's
        // signing_key (SIGNING_KEY1) is kept.
        ctx.mockNext(SIGNING_KEY1)
        const key = await ctx.conn
            .selectFrom(tProjectRelease)
            .where(tProjectRelease.id.equals(1))
            .selectOneColumn(tProjectRelease.signingKey.nullIfValue(ctx.conn.const(SIGNING_KEY3, SigningKeyType)))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select nullif(signing_key, @0) as result from project_release where id = @1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "7b3e9d20-2222-4c55-9b66-dddd00009999",
            1,
          ]
        `)
        assertType<Exact<typeof key, string | null>>()
        expect(key).toEqual(SIGNING_KEY1)
    })

    // -- uuid.asString() string-method fan-out --
    // The remaining string methods on a uuid-derived receiver: each
    // converts the receiver before the string function (bare text elsewhere). Values
    // are pinned against seeded issue 1 (REF1); the negative-index substr forms land
    // in the all-digit tail, so they stay case-invariant across dialects.
    test('uuid-asString-reverse', async () => {
        const expected = [...REF1].reverse().join('')
        ctx.mockNext(expected)
        const ref = await ctx.conn.selectFrom(tIssue).where(tIssue.id.equals(1)).selectOneColumn(tIssue.externalRef.asString().reverse()).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select reverse(lower(convert(nvarchar(36), external_ref))) as result from issue where id = @0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof ref, string | null>>()
        // The library gives the text of the uuid in lower case, reversed in the
        // query: SQL Server writes lower(...) before reverse.
        expect(ref).toEqual(expected)
    })

    test('uuid-asString-trimLeft', async () => {
        // trimLeft leaves the caseless uuid unchanged; SQL Server converts the
        // uniqueidentifier receiver before the trim.
        ctx.mockNext(REF1)
        const ref = await ctx.conn.selectFrom(tIssue).where(tIssue.id.equals(1)).selectOneColumn(tIssue.externalRef.asString().trimLeft()).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ltrim(lower(convert(nvarchar(36), external_ref))) as result from issue where id = @0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof ref, string | null>>()
        expect(ref).toEqual(REF1)
    })

    test('uuid-asString-trimRight', async () => {
        // trimRight leaves the caseless uuid unchanged; SQL Server converts the
        // uniqueidentifier receiver before the trim.
        ctx.mockNext(REF1)
        const ref = await ctx.conn.selectFrom(tIssue).where(tIssue.id.equals(1)).selectOneColumn(tIssue.externalRef.asString().trimRight()).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select rtrim(lower(convert(nvarchar(36), external_ref))) as result from issue where id = @0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof ref, string | null>>()
        expect(ref).toEqual(REF1)
    })

    test('uuid-asString-substr-negative-start', async () => {
        // `.substr(-8, 4)` — JS from-end start with a count → SQL Server's distinct
        // `left(right(..., 8), 4)` override. The window is the all-digit tail, so the
        // value is case-invariant across dialects.
        const expected = REF1.slice(-8, -4)
        ctx.mockNext(expected)
        const ref = await ctx.conn.selectFrom(tIssue).where(tIssue.id.equals(1)).selectOneColumn(tIssue.externalRef.asString().substr(-8, 4)).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select left(right(lower(convert(nvarchar(36), external_ref)), @0), @1) as result from issue where id = @2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            8,
            4,
            1,
          ]
        `)
        assertType<Exact<typeof ref, string | null>>()
        expect(ref).toEqual(expected)
    })

    test('uuid-asString-substrToEnd-negative-start', async () => {
        // `.substrToEnd(-6)` — JS from-end, no count → `right(..., 6)`. The last 6
        // chars are digits, so the value is case-invariant.
        const expected = REF1.slice(-6)
        ctx.mockNext(expected)
        const ref = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .selectOneColumn(tIssue.externalRef.asString().substrToEnd(-6))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select right(lower(convert(nvarchar(36), external_ref)), @0) as result from issue where id = @1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            6,
            1,
          ]
        `)
        assertType<Exact<typeof ref, string | null>>()
        expect(ref).toEqual(expected)
    })

    test('uuid-asString-substringToEnd', async () => {
        // `.substringToEnd(24)` — SQL-style 0-based start. Index 24+ is the all-digit
        // tail, so the value is case-invariant.
        const expected = REF1.substring(24)
        ctx.mockNext(expected)
        const ref = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .selectOneColumn(tIssue.externalRef.asString().substringToEnd(24))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select substring(lower(convert(nvarchar(36), external_ref)), @0, 2147483647) as result from issue where id = @1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            25,
            1,
          ]
        `)
        assertType<Exact<typeof ref, string | null>>()
        expect(ref).toEqual(expected)
    })
})
