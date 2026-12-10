// Coverage of `.orderBy(col, 'insensitive')` (and its asc/desc/nulls
// permutations) under the two `insensitiveCollation` modes that
// `select.order-by.variants.test.ts` does NOT exercise — the existing
// variants file pins the default (`undefined`) mode where the builder
// wraps the column in `lower(...)`.
//
// The two branches covered here are:
//   - `insensitiveCollation: '<name>'` — emits `<col> collate <name>`.
//     The order-by argument must be a value source (not a SELECT alias
//     string), because some dialects only accept `COLLATE`
//     against a real column reference in ORDER BY, never against a
//     SELECT output alias. The string-alias route is verified under
//     the collation-empty mode below where no `collate` suffix is
//     emitted.
//   - `insensitiveCollation: ''` — engine handles case-insensitivity
//     itself; the builder emits the bare column with no wrapper.
//
// Some dialects reference the original column in ORDER BY (the
// expression variant) rather than the SELECT alias (the alias variant);
// this file exercises both. The exact ORDER BY form for this dialect is
// pinned by the snapshot below.
//
// the order by a text column is also exercised by the last test, which
// orders by an int column with the insensitive modifier — the modifier
// is dropped silently on every dialect.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tAppUser, tIssue, tProject, tCountry } from '../../domain/connection.js'
import { ctx } from './setup.js'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('collation-set: order-by-insensitive', async () => {
        const collated = ctx.withInsensitiveCollation(ctx.exampleInsensitiveCollation)
        ctx.mockNext([])
        await collated
            .selectFrom(tAppUser)
            .select({ id: tAppUser.id, fullName: tAppUser.fullName })
            .orderBy(tAppUser.fullName, 'insensitive')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, full_name as fullName from app_user order by app_user.full_name collate Latin1_General_CI_AS"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
    })

    test('collation-set: order-by-asc-nulls-first-insensitive', async () => {
        // Combines asc + nulls-first + insensitive. Exercises the
        // dialect-specific permutation that builds null-position +
        // collation suffix together.
        const collated = ctx.withInsensitiveCollation(ctx.exampleInsensitiveCollation)
        ctx.mockNext([])
        await collated
            .selectFrom(tAppUser)
            .select({ id: tAppUser.id, fullName: tAppUser.fullName })
            .orderBy(tAppUser.fullName, 'asc nulls first insensitive')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, full_name as fullName from app_user order by app_user.full_name collate Latin1_General_CI_AS asc"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
    })

    test('collation-set: order-by-desc-insensitive', async () => {
        const collated = ctx.withInsensitiveCollation(ctx.exampleInsensitiveCollation)
        ctx.mockNext([])
        await collated
            .selectFrom(tAppUser)
            .select({ id: tAppUser.id, fullName: tAppUser.fullName })
            .orderBy(tAppUser.fullName, 'desc insensitive')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, full_name as fullName from app_user order by app_user.full_name collate Latin1_General_CI_AS desc"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
    })

    test('collation-empty: order-by-from-string-insensitive', async () => {
        // String-parsing route via `orderByFromString`. Uses the
        // collation-empty mode because the dialect-COLLATE form is
        // restricted to real column refs on PG / SQL Server (see
        // header) — the empty-collation mode emits no `collate` suffix
        // so the string-alias path is safe on every dialect. Locks the
        // parser branch that accepts the `insensitive` token.
        const noWrapper = ctx.withInsensitiveCollation('')
        ctx.mockNext([])
        await noWrapper
            .selectFrom(tAppUser)
            .select({ id: tAppUser.id, fullName: tAppUser.fullName })
            .orderByFromString('fullName insensitive')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, full_name as fullName from app_user order by fullName"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
    })

    test('collation-empty: order-by-insensitive-emits-no-wrapper', async () => {
        // `insensitiveCollation: ''` — the SqlBuilder is told the engine
        // handles case-insensitivity natively (e.g. a `*_ci` MySQL
        // collation or an Oracle session NLS_SORT). The modifier is
        // accepted but emits no `lower(...)` and no collate suffix.
        const noWrapper = ctx.withInsensitiveCollation('')
        ctx.mockNext([])
        await noWrapper
            .selectFrom(tAppUser)
            .select({ id: tAppUser.id, fullName: tAppUser.fullName })
            .orderBy(tAppUser.fullName, 'insensitive')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, full_name as fullName from app_user order by app_user.full_name"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
    })

    test('collation-set: order-by-on-non-string-column-drops-modifier', async () => {
        // `tIssue.priority` is an int column — the order by a text column
        // returns false, so the `'insensitive'` modifier is dropped
        // before any collate / lower / wrapper is emitted. The output
        // is identical to a plain `.orderBy(tIssue.priority)`.
        const collated = ctx.withInsensitiveCollation(ctx.exampleInsensitiveCollation)
        ctx.mockNext([])
        await collated.selectFrom(tIssue).select({ id: tIssue.id, priority: tIssue.priority }).orderBy(tIssue.priority, 'insensitive').executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, priority as priority from issue order by issue.priority"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
    })

    // The same two collation modes on a COMPOUND. A compound can only order
    // by a SELECT alias, so whether the collation can be applied at all
    // depends on the dialect: the ones that cannot collate an output alias
    // get the compound wrapped in `select * from (...)` first, and the
    // ordering is applied to the wrapper — where the alias IS a real input
    // column of the derived table, so collating it is legal.
    //
    // The eight labels have distinct leading letters and the one tie breaks
    // on a lowercase pair, so the row order is the same under EVERY collation
    // in the matrix, case-sensitive or not. The coverage signal here is the
    // emitted SQL, not the row order.

    test('collation-set: compound-order-by-insensitive', async () => {
        const collated = ctx.withInsensitiveCollation(ctx.exampleInsensitiveCollation)
        const expected = [
            { label: 'Document /v2/users' },
            { label: 'Internal tools' },
            { label: 'Legacy app' },
            { label: 'Marketing site' },
            { label: 'Migrate to ESM' },
            { label: 'Public API' },
            { label: 'Redesign navbar' },
            { label: 'Update hero copy' },
        ]
        ctx.mockNext(expected)
        const result = await collated
            .selectFrom(tProject)
            .select({ label: tProject.name })
            .union(collated.selectFrom(tIssue).select({ label: tIssue.title }))
            .orderBy('label', 'asc insensitive')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select * from (select name as label from project union select title as label from issue) as _sorted_1_ order by label collate Latin1_General_CI_AS asc"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ label: string }>>>()
        expect(result).toEqual(expected)
    })

    test('collation-empty: compound-order-by-insensitive-emits-no-wrapper', async () => {
        // With the collation left empty the engine is trusted to compare
        // case-insensitively itself, so nothing is wrapped and nothing is
        // suffixed: the compound orders by the bare alias.
        const collated = ctx.withInsensitiveCollation('')
        const expected = [
            { label: 'Document /v2/users' },
            { label: 'Internal tools' },
            { label: 'Legacy app' },
            { label: 'Marketing site' },
            { label: 'Migrate to ESM' },
            { label: 'Public API' },
            { label: 'Redesign navbar' },
            { label: 'Update hero copy' },
        ]
        ctx.mockNext(expected)
        const result = await collated
            .selectFrom(tProject)
            .select({ label: tProject.name })
            .union(collated.selectFrom(tIssue).select({ label: tIssue.title }))
            .orderBy('label', 'insensitive')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select name as label from project union select title as label from issue order by label"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ label: string }>>>()
        expect(result).toEqual(expected)
    })

    test('distinct: order-by-insensitive-of-a-column-of-the-select', async () => {
        // A distinct select is ordered insensitively by a column it selects: by its name, by the same value source,
        // and with the nulls on the other side. Issue 2's title becomes 'apply fixes', in lower case: insensitively it
        // is the first title.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ title: 'apply fixes' }).where(tIssue.id.equals(2)).executeUpdate()

            const expected = [{ title: 'apply fixes' }, { title: 'Document /v2/users' }, { title: 'Migrate to ESM' }, { title: 'Update hero copy' }]
            ctx.mockNext(expected)
            const byName = await ctx.conn.selectDistinctFrom(tIssue).select({ title: tIssue.title }).orderBy('title', 'insensitive').executeSelectMany()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"select * from (select distinct title as title from issue) as _sorted_1_ order by lower(title)"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
            assertType<Exact<typeof byName, Array<{ title: string }>>>()
            expect(byName).toEqual(expected)

            const expectedDesc = [...expected].reverse()
            ctx.mockNext(expectedDesc)
            const byValueSource = await ctx.conn
                .selectDistinctFrom(tIssue)
                .select({ title: tIssue.title })
                .orderBy(tIssue.title, 'desc insensitive')
                .executeSelectMany()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"select * from (select distinct title as title from issue) as _sorted_1_ order by lower(title) desc"`)
            expect(byValueSource).toEqual(expectedDesc)

            const expectedBodies = [{}, { body: 'Use new tokens' }, { body: 'See ADR-014' }]
            ctx.mockNext(expectedBodies)
            const nullsFirst = await ctx.conn
                .selectDistinctFrom(tIssue)
                .select({ body: tIssue.body })
                .orderBy('body', 'desc nulls first insensitive')
                .executeSelectMany()
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select * from (select distinct body as body from issue) as _sorted_1_ order by iif(body is not null, 1, 0), lower(body) desc"`,
            )
            assertType<Exact<typeof nullsFirst, Array<{ body?: string }>>>()
            expect(nullsFirst).toEqual(expectedBodies)
        })
    })

    test('distinct: order-by-insensitive-of-a-column-of-the-select-as-aggregated-array', async () => {
        // The distinct titles of project 1 in an aggregated array, ordered insensitively by the column it selects.
        // Issue 2's title becomes 'apply fixes', in lower case: insensitively it is the first title.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ title: 'apply fixes' }).where(tIssue.id.equals(2)).executeUpdate()

            const titles = ctx.conn
                .selectDistinctFrom(tIssue)
                .where(tIssue.projectId.equals(1))
                .selectOneColumn(tIssue.title)
                .orderBy('result', 'insensitive')
                .forUseAsInlineAggregatedArrayValue()
            ctx.mockNext({ id: 1, titles: '["apply fixes", "Update hero copy"]' })
            const aggregated = await ctx.conn.selectFrom(tProject).where(tProject.id.equals(1)).select({ id: tProject.id, titles }).executeSelectOne()
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select id as id, (select concat('[', string_agg('"' + string_escape(convert(nvarchar(max), _array_1_.result), 'json') + '"', ','), ']') from (select * from (select distinct title as result from issue where project_id = @0) as _sorted_2_ order by lower(result) offset 0 rows) as _array_1_) as titles from project where id = @1"`,
            )
            assertType<Exact<typeof aggregated, { id: number; titles: string[] }>>()
            expect(aggregated).toEqual({ id: 1, titles: ['apply fixes', 'Update hero copy'] })
        })
    })

    test('distinct: order-by-a-column-of-a-table-of-the-select', async () => {
        // A distinct select of a whole table, alone or inside an object, ordered by one of its columns: as it is,
        // insensitively, and by a column of the table in the object
        const expected = [
            { code: 'JP', name: 'Japan', region: 'Asia' },
            { code: 'GB', name: 'United Kingdom', region: 'Europe' },
            { code: 'US', name: 'United States', region: 'Americas' },
        ]
        ctx.mockNext(expected)
        const byColumn = await ctx.conn.selectDistinctFrom(tCountry).select(tCountry).orderBy(tCountry.name).executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select distinct code as code, name as name, region as region from country order by country.name"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof byColumn, Array<{ code: string; name: string; region: string }>>>()
        expect(byColumn).toEqual(expected)

        ctx.mockNext(expected)
        const insensitive = await ctx.conn.selectDistinctFrom(tCountry).select(tCountry).orderBy(tCountry.name, 'insensitive').executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select * from (select distinct code as code, name as name, region as region from country) as _sorted_1_ order by lower(name)"`,
        )
        expect(insensitive).toEqual(expected)

        const expectedByRegion = [
            { country: { code: 'GB', name: 'United Kingdom', region: 'Europe' } },
            { country: { code: 'JP', name: 'Japan', region: 'Asia' } },
            { country: { code: 'US', name: 'United States', region: 'Americas' } },
        ]
        ctx.mockNext(
            expectedByRegion.map((row) => ({ 'country.code': row.country.code, 'country.name': row.country.name, 'country.region': row.country.region })),
        )
        const inObject = await ctx.conn
            .selectDistinctFrom(tCountry)
            .select({ country: tCountry })
            .orderBy(tCountry.region, 'desc insensitive')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select * from (select distinct code as [country.code], name as [country.name], region as [country.region] from country) as _sorted_1_ order by lower([country.region]) desc"`,
        )
        assertType<Exact<typeof inObject, Array<{ country: { code: string; name: string; region: string } }>>>()
        expect(inObject).toEqual(expectedByRegion)
    })

    test('collation-set: distinct-order-by-insensitive', async () => {
        // A distinct select ordered with the insensitive collation by a column it selects. Issue 2's title becomes
        // 'apply fixes', in lower case: insensitively it is the first title.
        const collated = ctx.withInsensitiveCollation(ctx.exampleInsensitiveCollation)
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn.update(tIssue).set({ title: 'apply fixes' }).where(tIssue.id.equals(2)).executeUpdate()

            const expected = [{ title: 'apply fixes' }, { title: 'Document /v2/users' }, { title: 'Migrate to ESM' }, { title: 'Update hero copy' }]
            ctx.mockNext(expected)
            const result = await collated.selectDistinctFrom(tIssue).select({ title: tIssue.title }).orderBy('title', 'insensitive').executeSelectMany()
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select * from (select distinct title as title from issue) as _sorted_1_ order by title collate Latin1_General_CI_AS"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
            assertType<Exact<typeof result, Array<{ title: string }>>>()
            expect(result).toEqual(expected)
        })
    })
})
