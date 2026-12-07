// limit and offset given a value of the query instead of a number: a const, an
// operation of consts, a subquery that doesn't refer to the outer query (also one
// over a `with`, which the outer query must declare), the limit and offset of a
// compound select, and a page whose rows come from those values.
//
// Issues 1 to 4; projects 1 and 2 belong to organization 1, so the subqueries
// count 2.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssue, tProject } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { sync } from '#ts-sql-query'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('limit-value-source/const', async () => {
        const expected = [{ id: 1 }, { id: 2 }]
        ctx.mockNext(expected)
        const result = sync(ctx.conn.selectFrom(tIssue).select({ id: tIssue.id }).orderBy('id').limit(ctx.conn.const(2, 'int')).executeSelectMany())
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue order by id limit ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number }>>>()
        expect(result).toEqual(expected)
    })

    test('offset-value-source/const', async () => {
        const expected = [{ id: 2 }, { id: 3 }]
        ctx.mockNext(expected)
        const result = sync(ctx.conn.selectFrom(tIssue).select({ id: tIssue.id }).orderBy('id').limit(2).offset(ctx.conn.const(1, 'int')).executeSelectMany())
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue order by id limit ?1 offset ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
            1,
          ]
        `)
        expect(result).toEqual(expected)
    })

    // A bigint in limit and offset
    test('limit-value-source/bigint-const', async () => {
        const expected = [{ id: 2 }, { id: 3 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .select({ id: tIssue.id })
                .orderBy('id')
                .limit(ctx.conn.const(2n, 'bigint'))
                .offset(ctx.conn.const(1n, 'bigint'))
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue order by id limit ?1 offset ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2n,
            1n,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number }>>>()
        expect(result).toEqual(expected)
    })

    test('limit-value-source/operation-of-consts', async () => {
        const expected = [{ id: 2 }, { id: 3 }, { id: 4 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .select({ id: tIssue.id })
                .orderBy('id')
                .limit(ctx.conn.const(1, 'int').add(ctx.conn.const(2, 'int')))
                .offset(ctx.conn.const(2, 'int').subtract(ctx.conn.const(1, 'int')))
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue order by id limit ?1 + ?2 offset ?3 - ?4"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            2,
            2,
            1,
          ]
        `)
        expect(result).toEqual(expected)
    })

    test('limit-value-source/subquery', async () => {
        const expected = [{ id: 1 }, { id: 2 }]
        ctx.mockNext(expected)
        const projectsOfOrganizationOne = ctx.conn.selectFrom(tProject).where(tProject.organizationId.equals(1)).selectCountAll().forUseAsInlineQueryValue()
        const result = sync(ctx.conn.selectFrom(tIssue).select({ id: tIssue.id }).orderBy('id').limit(projectsOfOrganizationOne).executeSelectMany())
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id from issue order by id limit (select count(*) as result from project where organization_id = ?1)"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        expect(result).toEqual(expected)
    })

    test('offset-value-source/subquery-over-a-with', async () => {
        const expected = [{ id: 3 }, { id: 4 }]
        ctx.mockNext(expected)
        const projectsOfOrganizationOne = ctx.conn
            .selectFrom(tProject)
            .where(tProject.organizationId.equals(1))
            .select({ id: tProject.id })
            .forUseInQueryAs('projectsOfOrganizationOne')
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .select({ id: tIssue.id })
                .orderBy('id')
                .offset(ctx.conn.selectFrom(projectsOfOrganizationOne).selectCountAll().forUseAsInlineQueryValue())
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with projectsOfOrganizationOne as (select id as id from project where organization_id = ?1) select id as id from issue order by id limit 2147483647 offset (select count(*) as result from projectsOfOrganizationOne)"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        expect(result).toEqual(expected)
    })

    test('limit-value-source/compound-select', async () => {
        const expected = [{ id: 2 }, { id: 3 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .select({ id: tIssue.id })
                .union(ctx.conn.selectFrom(tProject).select({ id: tProject.id }))
                .orderBy('id')
                .limit(ctx.conn.const(2, 'int'))
                .offset(ctx.conn.const(1, 'int'))
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue union select id as id from project order by id limit ?1 offset ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number }>>>()
        expect(result).toEqual(expected)
    })

    test('limit-value-source/select-page', async () => {
        const expected = { data: [{ id: 2 }, { id: 3 }], count: 4 }
        ctx.mockNext([{ id: 2 }, { id: 3 }])
        ctx.mockNext(4)
        const page = sync(
            ctx.conn
                .selectFrom(tIssue)
                .select({ id: tIssue.id })
                .orderBy('id')
                .limit(ctx.conn.const(2, 'int'))
                .offset(ctx.conn.const(1, 'int'))
                .executeSelectPage(),
        )
        expect(ctx.history.map((entry) => entry.sql)).toMatchInlineSnapshot(`
          [
            "select id as id from issue order by id limit ?1 offset ?2",
            "select count(*) from issue",
          ]
        `)
        expect(ctx.history.map((entry) => entry.params)).toMatchInlineSnapshot(`
          [
            [
              2,
              1,
            ],
            [],
          ]
        `)
        assertType<Exact<typeof page, { data: Array<{ id: number }>; count: number }>>()
        expect(page).toEqual(expected)
    })
})
