// Coverage of `connection.stringConcat(...)` / `stringConcatDistinct(...)`,
// including the three separator branches (undefined, '', a real string).
// Each dialect emits its own concat-aggregate (pinned by the snapshot),
// defaulting to a ',' separator. The aggregate is unordered without an
// explicit ORDER BY, so value assertions split-and-sort rather than
// comparing the concatenated string directly.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { tAppUser, tIssue, tProject } from '../../domain/connection.js'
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
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select listagg(full_name, ',') within group (order by full_name) as "result" from app_user"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        expect(row).not.toBeNull()
        const parts = row!.split(',').sort()
        expect(parts).toEqual(['Ada Lovelace', 'Alan Turing', 'Grace Hopper'])
    })

    test('string-concat-empty-separator', async () => {
        ctx.mockNext('Ada LovelaceGrace HopperAlan Turing')
        const row = await ctx.conn.selectFrom(tAppUser).selectOneColumn(ctx.conn.stringConcat(tAppUser.fullName, '')).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select listagg(full_name) within group (order by full_name) as "result" from app_user"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        expect(typeof row).toBe('string')
    })

    test('string-concat-string-separator', async () => {
        ctx.mockNext('Ada Lovelace | Grace Hopper | Alan Turing')
        const row = await ctx.conn.selectFrom(tAppUser).selectOneColumn(ctx.conn.stringConcat(tAppUser.fullName, ' | ')).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select listagg(full_name, :0) within group (order by full_name) as "result" from app_user"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            " | ",
          ]
        `)
        expect(row).not.toBeNull()
        const parts = row!.split(' | ').sort()
        expect(parts).toEqual(['Ada Lovelace', 'Alan Turing', 'Grace Hopper'])
    })

    test('string-concat-distinct-no-separator', async () => {
        // Issue statuses in the seed: open, in_progress, open, closed —
        // three distinct values.
        ctx.mockNext('open,in_progress,closed')
        const row = await ctx.conn.selectFrom(tIssue).selectOneColumn(ctx.conn.stringConcatDistinct(tIssue.status)).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select listagg(distinct status, ',') within group (order by status) as "result" from issue"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        expect(row).not.toBeNull()
        const parts = row!.split(',').sort()
        expect(parts).toEqual(['closed', 'in_progress', 'open'])
    })

    test('string-concat-distinct-string-separator', async () => {
        ctx.mockNext('open|in_progress|closed')
        const row = await ctx.conn.selectFrom(tIssue).selectOneColumn(ctx.conn.stringConcatDistinct(tIssue.status, '|')).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select listagg(distinct status, :0) within group (order by status) as "result" from issue"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "|",
          ]
        `)
        expect(row).not.toBeNull()
        const parts = row!.split('|').sort()
        expect(parts).toEqual(['closed', 'in_progress', 'open'])
    })

    test('string-concat-distinct-empty-separator', async () => {
        // Edge case: the empty-separator branch with distinct.
        ctx.mockNext('openin_progressclosed')
        const row = await ctx.conn.selectFrom(tIssue).selectOneColumn(ctx.conn.stringConcatDistinct(tIssue.status, '')).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select listagg(distinct status) within group (order by status) as "result" from issue"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        expect(typeof row).toBe('string')
    })

    test('string-concat-of-a-long-text-is-not-cut', async () => {
        // The four titles (63 characters), each one with 600 more, and the 3 commas: 2466 characters, in the select list
        const connection = ctx.conn
        const long = tIssue.title.concat('x'.repeat(600))
        const expected = { length: 2466 }
        ctx.mockNext(expected)
        const row = await connection
            .selectFrom(tIssue)
            .select({ length: connection.stringConcat(long).length() })
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select length(listagg(title || :0, ',') within group (order by title || :1)) as "length" from issue"`)
        assertType<Exact<typeof row, { length?: number }>>()
        expect(row).toEqual(expected)

        // In a select inside the select: the two issues of the project 1 (31 characters and a comma). Oracle rejects a
        // select next to an aggregate without a group by (ORA-00937), so it goes next to the project
        const other = tIssue.as('other')
        const expectedOfAProject = { name: 'Marketing site', ofAProject: 1232 }
        ctx.mockNext(expectedOfAProject)
        const ofAProject = await connection
            .selectFrom(tProject)
            .where(tProject.id.equals(1))
            .select({
                name: tProject.name,
                ofAProject: connection
                    .selectFrom(other)
                    .where(other.projectId.equals(1))
                    .selectOneColumn(connection.stringConcat(other.title.concat('x'.repeat(600))).length())
                    .forUseAsInlineQueryValue(),
            })
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select name as "name", (select length(listagg(other.title || :0, ',') within group (order by other.title || :1)) as "result" from issue other where other.project_id = :2) as "ofAProject" from project where id = :3"`,
        )
        assertType<Exact<typeof ofAProject, { name: string; ofAProject?: number }>>()
        expect(ofAProject).toEqual(expectedOfAProject)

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
            `"with concatenated as (select listagg(title || :0, ',') within group (order by title || :1) as titles from issue where project_id = :2) select length(titles) as "result" from concatenated union all select length(listagg(title || :3, ',') within group (order by title || :4)) as "result" from issue order by 1"`,
        )
        expect(lengths).toEqual(expectedLengths)
    })
})
