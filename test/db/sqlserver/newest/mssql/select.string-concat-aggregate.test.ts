// Coverage of `connection.stringConcat(...)` / `stringConcatDistinct(...)`,
// including the three separator branches (undefined, '', a real string).
// Each dialect emits its own concat-aggregate (pinned by the snapshot),
// defaulting to a ',' separator. The aggregate is unordered without an
// explicit ORDER BY, so value assertions split-and-sort rather than
// comparing the concatenated string directly.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { tAppUser, tIssue } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('string-concat-no-separator', async () => {
        // Three seeded users; no explicit separator → the default ','.
        ctx.mockNext('Ada Lovelace,Grace Hopper,Alan Turing')
        const row = await ctx.conn.selectFrom(tAppUser).selectOneColumn(ctx.conn.stringConcat(tAppUser.fullName)).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select string_agg(full_name, ',') as result from app_user"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        expect(row).not.toBeNull()
        const parts = row!.split(',').sort()
        expect(parts).toEqual(['Ada Lovelace', 'Alan Turing', 'Grace Hopper'])
    })

    test('string-concat-empty-separator', async () => {
        ctx.mockNext('Ada LovelaceGrace HopperAlan Turing')
        const row = await ctx.conn.selectFrom(tAppUser).selectOneColumn(ctx.conn.stringConcat(tAppUser.fullName, '')).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select string_agg(full_name, '') as result from app_user"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        if (ctx.realDbEnabled) {
            expect(typeof row).toBe('string')
        }
    })

    test('string-concat-string-separator', async () => {
        ctx.mockNext('Ada Lovelace | Grace Hopper | Alan Turing')
        const row = await ctx.conn.selectFrom(tAppUser).selectOneColumn(ctx.conn.stringConcat(tAppUser.fullName, ' | ')).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select string_agg(full_name, ' | ') as result from app_user"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        expect(row).not.toBeNull()
        const parts = row!.split(' | ').sort()
        expect(parts).toEqual(['Ada Lovelace', 'Alan Turing', 'Grace Hopper'])
    })

    // NOT-APPLICABLE: SQL Server has no string_agg DISTINCT
    /*
    test('string-concat-distinct-no-separator', async () => {
        // Issue statuses in the seed: open, in_progress, open, closed —
        // three distinct values.
        ctx.mockNext('open,in_progress,closed')
        const row = await ctx.conn.selectFrom(tIssue)
            .selectOneColumn(ctx.conn.stringConcatDistinct(tIssue.status))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select group_concat(distinct status) as result from issue"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        expect(row).not.toBeNull()
        const parts = row!.split(',').sort()
        expect(parts).toEqual(['closed', 'in_progress', 'open'])
    })
    */

    // NOT-APPLICABLE: SQL Server has no string_agg DISTINCT
    /*
    test('string-concat-distinct-string-separator', async () => {
        ctx.mockNext('open|in_progress|closed')
        const row = await ctx.conn.selectFrom(tIssue)
            .selectOneColumn(ctx.conn.stringConcatDistinct(tIssue.status, '|'))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select group_concat(distinct status separator ?) as result from issue"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "|",
          ]
        `)
        expect(row).not.toBeNull()
        const parts = row!.split('|').sort()
        expect(parts).toEqual(['closed', 'in_progress', 'open'])
    })
    */

    // NOT-APPLICABLE: SQL Server has no string_agg DISTINCT
    /*
    test('string-concat-distinct-empty-separator', async () => {
        // Edge case: the empty-separator branch with distinct.
        ctx.mockNext('openin_progressclosed')
        const row = await ctx.conn.selectFrom(tIssue)
            .selectOneColumn(ctx.conn.stringConcatDistinct(tIssue.status, ''))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select group_concat(distinct status separator '') as result from issue"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        if (ctx.realDbEnabled) {
            expect(typeof row).toBe('string')
        }
    })
    */

    test('string-concat-of-a-long-text-is-not-cut', async () => {
        // The four titles (63 characters), each one with 600 more, and the 3 commas: 2466 characters, in the select list
        const connection = ctx.conn
        const long = tIssue.title.concat('x'.repeat(600))
        const expected = { length: 2466, ofAProject: 1232 }
        ctx.mockNext(expected)
        const other = tIssue.as('other')
        const row = await connection
            .selectFrom(tIssue)
            .select({
                length: connection.stringConcat(long).length(),
                // In a select inside the select: the two issues of the project 1 (31 characters and a comma)
                ofAProject: connection
                    .selectFrom(other)
                    .where(other.projectId.equals(1))
                    .selectOneColumn(connection.stringConcat(other.title.concat('x'.repeat(600))).length())
                    .forUseAsInlineQueryValue(),
            })
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select len(string_agg(title + @0, ',') + cast('.' as varchar(max))) - 1 as length, (select len(string_agg(other.title + @1, ',') + cast('.' as varchar(max))) - 1 as result from issue as other where other.project_id = @2) as ofAProject from issue"`,
        )
        assertType<Exact<typeof row, { length?: number; ofAProject?: number }>>()
        expect(row).toEqual(expected)

        // Read from a with, and in an arm of a compound select
        const expectedLengths = [1232, 2466]
        ctx.mockNext(expectedLengths)
        const concatenated = connection
            .selectFrom(tIssue)
            .where(tIssue.projectId.equals(1))
            .select({ titles: connection.stringConcat(long) })
            .forUseInQueryAs('concatenated')
        const lengths = await connection
            .selectFrom(concatenated)
            .selectOneColumn(concatenated.titles.length())
            .unionAll(connection.selectFrom(tIssue).selectOneColumn(connection.stringConcat(long).length()))
            .orderBy('result')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with concatenated as (select string_agg(title + @0, ',') as titles from issue where project_id = @1) select len(titles + cast('.' as varchar(max))) - 1 as result from concatenated union all select len(string_agg(title + @2, ',') + cast('.' as varchar(max))) - 1 as result from issue order by result"`,
        )
        expect(lengths).toEqual(expectedLengths)
    })

    // Not applicable on SQL Server: SQL Server's STRING_AGG does not accept
    // the DISTINCT quantifier (parser fails with `Msg 102: Incorrect syntax
    // near ','`). `stringConcatDistinct` is therefore not typed on
    // SqlServerConnection. The portable workaround is a pre-deduplicated
    // subquery: `subSelectUsing(...).distinct().select(...).forUseAsInlineQueryValue()`.
    // The compile-time negative that locks this contract lives in this
    // dialect's `types.negative` suite.
})
