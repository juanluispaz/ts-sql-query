// An empty text written in the query ('' or a constant '') as an operand of a text operation gives what JavaScript
// gives, also on a connection without allowEmptyString (where an empty text the query sends is null): concat gives the
// other text, contains / startsWith / endsWith are true for every text (and null for a null one), replaceAll with an
// empty replacement deletes each match, and with an empty text to look for puts the replacement at every position.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssue } from '../../domain/connection.js'
import { ctx } from './setup.js'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('concat-with-an-empty-text-gives-the-other-text', async () => {
        // issue 2: title 'Redesign navbar', body 'Use new tokens'
        const expected = [{ id: 2, v1: 'Redesign navbar', v2: 'Redesign navbar', v3: 'Redesign navbar', v4: 'Use new tokens' }]
        ctx.mockNext(expected)
        const result = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(2))
            .select({
                id: tIssue.id,
                v1: tIssue.title.concat(''),
                v2: ctx.conn.const('', 'string').concat(tIssue.title),
                v3: tIssue.title.concatIgnoringNull(ctx.conn.const('', 'string')),
                v4: tIssue.body.concatIgnoringNull(''),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, title + '' as v1, '' + title as v2, concat(title, '') as v3, concat(body, '') as v4 from issue where id = @0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; v1: string; v2: string; v3: string; v4: string }>>>()
        expect(result).toEqual(expected)
    })

    test('affix-predicates-with-an-empty-text-are-true-for-every-text', async () => {
        // issue 1 has no body (null), issue 2 has one: an empty text is in every text, not in a null one
        const expected = [
            { id: 1, contains: true, startsWith: true, endsWith: true, containsInsensitive: true, notContains: false, notStartsWithInsensitive: false },
            {
                id: 2,
                contains: true,
                startsWith: true,
                endsWith: true,
                containsInsensitive: true,
                notContains: false,
                notStartsWithInsensitive: false,
                bodyContains: true,
            },
        ]
        ctx.mockNext(expected)
        const empty = ctx.conn.const('', 'string')
        const result = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.in([1, 2]))
            .select({
                id: tIssue.id,
                contains: tIssue.title.contains(''),
                startsWith: tIssue.title.startsWith(empty),
                endsWith: tIssue.title.endsWith(''),
                containsInsensitive: tIssue.title.containsInsensitive(empty),
                notContains: tIssue.title.notContains(''),
                notStartsWithInsensitive: tIssue.title.notStartsWithInsensitive(''),
                bodyContains: tIssue.body.contains(''),
            })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, cast(case when title like '%' then 1 else 0 end as bit) as [contains], cast(case when title like '%' then 1 else 0 end as bit) as startsWith, cast(case when title like '%' then 1 else 0 end as bit) as endsWith, cast(case when title like '%' then 1 else 0 end as bit) as containsInsensitive, cast(case when title not like '%' then 1 else 0 end as bit) as notContains, cast(case when title not like '%' then 1 else 0 end as bit) as notStartsWithInsensitive, cast(case when body like '%' then 1 when not (body like '%') then 0 else null end as bit) as bodyContains from issue where id in (@0, @1) order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            2,
          ]
        `)
        assertType<
            Exact<
                typeof result,
                Array<{
                    id: number
                    contains: boolean
                    startsWith: boolean
                    endsWith: boolean
                    containsInsensitive: boolean
                    notContains: boolean
                    notStartsWithInsensitive: boolean
                    bodyContains?: boolean
                }>
            >
        >()
        expect(result).toEqual(expected)
    })

    test('contains-an-empty-text-in-a-where-finds-every-row-with-a-text', async () => {
        // issues 2 and 4 have a body; 1 and 3 don't
        const expected = [{ id: 2 }, { id: 4 }]
        ctx.mockNext(expected)
        const result = await ctx.conn.selectFrom(tIssue).where(tIssue.body.contains('')).select({ id: tIssue.id }).orderBy('id').executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where body like '%' order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ id: number }>>>()
        expect(result).toEqual(expected)
    })

    test('replace-all-with-an-empty-replacement-deletes-each-match', async () => {
        const expected = [{ id: 2, v1: 'Redesign nvbr', v2: 'Redesign nvbr' }]
        ctx.mockNext(expected)
        const result = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(2))
            .select({
                id: tIssue.id,
                v1: tIssue.title.replaceAll('a', ''),
                v2: tIssue.title.replaceAllInsensitive('a', ctx.conn.const('', 'string')),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, replace(title collate Latin1_General_BIN2, @0 collate Latin1_General_BIN2, '') collate DATABASE_DEFAULT as v1, replace(title, @1, '') as v2 from issue where id = @2"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "a",
            "a",
            2,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; v1: string; v2: string }>>>()
        expect(result).toEqual(expected)
    })

    test('replace-all-with-an-empty-text-to-look-for-puts-the-replacement-at-every-position', async () => {
        // As 'ab'.replaceAll('', '-')
        const expected = [{ v1: '-a-b-', v2: '-a-b-' }]
        ctx.mockNext(expected)
        const text = ctx.conn.const('ab', 'string')
        const result = await ctx.conn
            .selectFromNoTable()
            .select({
                v1: text.replaceAll('', '-'),
                v2: text.replaceAllInsensitive(ctx.conn.const('', 'string'), '-'),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select regexp_replace(@0, '(?:)', @1) as v1, regexp_replace(@2, '(?:)', @3) as v2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "ab",
            "-",
            "ab",
            "-",
          ]
        `)
        assertType<Exact<typeof result, Array<{ v1: string; v2: string }>>>()
        expect(result).toEqual(expected)
    })

    test('replace-all-with-an-empty-text-to-look-for-computed-by-the-query', async () => {
        // With allowEmptyString, a text to look for computed by the query that is empty puts the replacement at every
        // position too, and one that isn't replaces as always
        const conn = ctx.withAllowEmptyString()
        const expected = [{ v1: '-a-b-', v2: 'a-' }]
        ctx.mockNext(expected)
        const text = conn.const('ab', 'string')
        const result = await conn
            .selectFromNoTable()
            .select({
                v1: text.replaceAll(conn.const('', 'string').toLowerCase(), '-'),
                v2: text.replaceAll(conn.const('B', 'string').toLowerCase(), '-'),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select case when datalength(lower(@0)) = 0 then regexp_replace(@1, '(?:)', @2) else replace(@3 collate Latin1_General_BIN2, lower(@4) collate Latin1_General_BIN2, @5) collate DATABASE_DEFAULT end as v1, case when datalength(lower(@6)) = 0 then regexp_replace(@7, '(?:)', @8) else replace(@9 collate Latin1_General_BIN2, lower(@10) collate Latin1_General_BIN2, @11) collate DATABASE_DEFAULT end as v2"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "",
            "ab",
            "-",
            "ab",
            "",
            "-",
            "B",
            "ab",
            "-",
            "ab",
            "B",
            "-",
          ]
        `)
        assertType<Exact<typeof result, Array<{ v1: string; v2: string }>>>()
        expect(result).toEqual(expected)
    })

    test('an-empty-text-operand-writes-the-same-with-allow-empty-string', async () => {
        const conn = ctx.withAllowEmptyString()
        const expected = [{ id: 2, v1: 'Redesign navbar', v2: true, v3: 'Redesign nvbr' }]
        ctx.mockNext(expected)
        const result = await conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(2))
            .select({
                id: tIssue.id,
                v1: tIssue.title.concat(''),
                v2: tIssue.title.contains(''),
                v3: tIssue.title.replaceAll('a', ''),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, title + '' as v1, cast(case when title like '%' then 1 else 0 end as bit) as v2, replace(title collate Latin1_General_BIN2, @0 collate Latin1_General_BIN2, '') collate DATABASE_DEFAULT as v3 from issue where id = @1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "a",
            2,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; v1: string; v2: boolean; v3: string }>>>()
        expect(result).toEqual(expected)
    })
})
