// An empty text written in the query ('' or a constant '') as an operand of a text operation gives what JavaScript
// gives, also on a connection without allowEmptyString (where an empty text the query sends is null): concat gives the
// other text, contains / startsWith / endsWith are true for every text (and null for a null one), replaceAll with an
// empty replacement deletes each match, and with an empty text to look for puts the replacement at every position.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssue } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { sync } from '#ts-sql-query'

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
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(2))
                .select({
                    id: tIssue.id,
                    v1: tIssue.title.concat(''),
                    v2: ctx.conn.const('', 'string').concat(tIssue.title),
                    v3: tIssue.title.concatIgnoringNull(ctx.conn.const('', 'string')),
                    v4: tIssue.body.concatIgnoringNull(''),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, title || '' as v1, '' || title as v2, title || '' as v3, coalesce(body, '') || '' as v4 from issue where id = ?1"`,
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
        const result = sync(
            ctx.conn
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
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, title like '%' as contains, title like '%' as startsWith, title like '%' as endsWith, title like '%' as containsInsensitive, title not like '%' as notContains, title not like '%' as notStartsWithInsensitive, body like '%' as bodyContains from issue where id in (?1, ?2) order by id"`,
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
        const result = sync(ctx.conn.selectFrom(tIssue).where(tIssue.body.contains('')).select({ id: tIssue.id }).orderBy('id').executeSelectMany())
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where body like '%' order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ id: number }>>>()
        expect(result).toEqual(expected)
    })

    test('replace-all-with-an-empty-replacement-deletes-each-match', async () => {
        const expected = [{ id: 2, v1: 'Redesign nvbr', v2: 'Redesign nvbr' }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(2))
                .select({
                    id: tIssue.id,
                    v1: tIssue.title.replaceAll('a', ''),
                    v2: tIssue.title.replaceAllInsensitive('a', ctx.conn.const('', 'string')),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, replace(title, ?1, '') as v1, (with recursive _replaced_1_(_text_, _find_, _replacement_, _result_) as (select title, ?2, '', '' union all select substr(_text_, instr(lower(_text_), lower(_find_)) + length(_find_)), _find_, _replacement_, _result_ || substr(_text_, 1, instr(lower(_text_), lower(_find_)) - 1) || _replacement_ from _replaced_1_ where instr(lower(_text_), lower(_find_)) > 0) select _result_ || _text_ from _replaced_1_ where instr(lower(_text_), lower(_find_)) = 0) as v2 from issue where id = ?3"`,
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
        // As 'ab'.replaceAll('', '-'), with the functions of the library
        const conn = ctx.withLibraryFunctions()
        const expected = [{ v1: '-a-b-', v2: '-a-b-' }]
        ctx.mockNext(expected)
        const text = conn.const('ab', 'string')
        const result = sync(
            conn
                .selectFromNoTable()
                .select({
                    v1: text.replaceAll('', '-'),
                    v2: text.replaceAllInsensitive(conn.const('', 'string'), '-'),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select tsq_ci_replace(?1, '', ?2) as v1, tsq_ci_replace(?3, '', ?4) as v2"`)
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
        const result = sync(
            conn
                .selectFromNoTable()
                .select({
                    v1: text.replaceAll(conn.const('', 'string').toLowerCase(), '-'),
                    v2: text.replaceAll(conn.const('B', 'string').toLowerCase(), '-'),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select case when length(lower(?1)) = 0 then (with recursive _replaced_1_(_text_, _replacement_, _result_) as (select ?2, ?3, '' union all select substr(_text_, 2), _replacement_, _result_ || _replacement_ || substr(_text_, 1, 1) from _replaced_1_ where _text_ <> '') select _result_ || _replacement_ from _replaced_1_ where _text_ = '') else replace(?4, lower(?5), ?6) end as v1, case when length(lower(?7)) = 0 then (with recursive _replaced_2_(_text_, _replacement_, _result_) as (select ?8, ?9, '' union all select substr(_text_, 2), _replacement_, _result_ || _replacement_ || substr(_text_, 1, 1) from _replaced_2_ where _text_ <> '') select _result_ || _replacement_ from _replaced_2_ where _text_ = '') else replace(?10, lower(?11), ?12) end as v2"`,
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
        const result = sync(
            conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(2))
                .select({
                    id: tIssue.id,
                    v1: tIssue.title.concat(''),
                    v2: tIssue.title.contains(''),
                    v3: tIssue.title.replaceAll('a', ''),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, title || '' as v1, title like '%' as v2, replace(title, ?1, '') as v3 from issue where id = ?2"`,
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
