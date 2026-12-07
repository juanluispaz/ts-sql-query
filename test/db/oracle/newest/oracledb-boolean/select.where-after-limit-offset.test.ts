// The clauses of a select after its tables go in any order: a where given after limit or offset is written in its
// place (before ORDER BY / LIMIT). A select is immutable: refining a query gives a new one and leaves the first as it
// was, also for a recursive select.
//
// Seed: project 1 owns issues id 1 (priority 2) and id 2 (priority 1).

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

    test('where-after-limit', async () => {
        // `.limit(2).where(...)` — WHERE appended after LIMIT on the
        // select-before-where chain. Emits `where … order by … limit`; the
        // predicate keeps only project 1's issues (id 1, 2).
        const expected = [{ id: 1 }, { id: 2 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn.selectFrom(tIssue).select({ id: tIssue.id }).orderBy('id').limit(2).where(tIssue.projectId.equals(1)).executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as "id" from issue where project_id = :0 order by "id" fetch next :1 rows only"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            2,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('where-after-offset', async () => {
        // `.limit(5).offset(1).where(...)` — WHERE appended after OFFSET.
        // Project 1's issues ordered by id are (1, 2); offset 1 drops id 1.
        const expected = [{ id: 2 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .select({ id: tIssue.id })
            .orderBy('id')
            .limit(5)
            .offset(1)
            .where(tIssue.projectId.equals(1))
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as "id" from issue where project_id = :0 order by "id" offset :1 rows fetch next :2 rows only"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            1,
            5,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('select-refined-from-the-same-query-gives-independent-queries', () => {
        // Each method returns a new query: two refinements of the same starting query give two queries, each with the
        // clauses of the start and its own; the starting query keeps only its clauses.
        const base = ctx.conn.selectFrom(tIssue).where(tIssue.projectId.equals(1)).select({ id: tIssue.id }).orderBy('id')
        const first = base.where(tIssue.priority.equals(2)).limit(1)
        const second = base.where(tIssue.priority.equals(1)).offset(1)
        expect(base.query()).toMatchInlineSnapshot(`"select id as "id" from issue where project_id = :0 order by "id""`)
        expect([...base.params()]).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        expect(first.query()).toMatchInlineSnapshot(
            `"select id as "id" from issue where project_id = :0 and priority = :1 order by "id" fetch next :2 rows only"`,
        )
        expect([...first.params()]).toMatchInlineSnapshot(`
          [
            1,
            2,
            1,
          ]
        `)
        expect(second.query()).toMatchInlineSnapshot(`"select id as "id" from issue where project_id = :0 and priority = :1 order by "id" offset :2 rows"`)
        expect([...second.params()]).toMatchInlineSnapshot(`
          [
            1,
            1,
            1,
          ]
        `)
    })

    test('recursive-select-refined-from-the-same-query-gives-independent-queries', () => {
        // A recursive select is immutable too: ordering and paging it gives a new query, and each use of it in another
        // query gets its own views, with the name given to forUseInQueryAs.
        const parentIssue = tIssue.as('parentIssue')
        const tree = ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .select({ id: tIssue.id, parentId: tIssue.parentId })
            .recursiveUnionAllOn((child) => child.parentId.equals(tIssue.id))
        const firstFive = tree.orderBy('id').limit(5)
        expect(tree.query()).toMatchInlineSnapshot(
            `"with recursive_select_1(id, parentId) as (select id as id, parent_id as parentId from issue where id = :0 union all select issue.id as id, issue.parent_id as parentId from issue join recursive_select_1 on recursive_select_1.parentId = issue.id) select id as "id", parentId as "parentId" from recursive_select_1"`,
        )
        expect(firstFive.query()).toMatchInlineSnapshot(
            `"with recursive_select_1(id, parentId) as (select id as id, parent_id as parentId from issue where id = :0 union all select issue.id as id, issue.parent_id as parentId from issue join recursive_select_1 on recursive_select_1.parentId = issue.id) select id as "id", parentId as "parentId" from recursive_select_1 order by "id" fetch next :1 rows only"`,
        )

        const treeA = tree.forUseInQueryAs('tree_a')
        const treeB = tree.forUseInQueryAs('tree_b')
        const usingA = ctx.conn.selectFrom(treeA).join(parentIssue).on(parentIssue.id.equals(treeA.id)).select({ id: treeA.id, title: parentIssue.title })
        const usingB = ctx.conn.selectFrom(treeB).select({ id: treeB.id })
        expect(usingA.query()).toMatchInlineSnapshot(
            `"with tree_a(id, parentId) as (select id as id, parent_id as parentId from issue where id = :0 union all select issue.id as id, issue.parent_id as parentId from issue join tree_a on tree_a.parentId = issue.id) select tree_a.id as "id", parentIssue.title as "title" from tree_a join issue parentIssue on parentIssue.id = tree_a.id"`,
        )
        expect(usingB.query()).toMatchInlineSnapshot(
            `"with tree_b(id, parentId) as (select id as id, parent_id as parentId from issue where id = :0 union all select issue.id as id, issue.parent_id as parentId from issue join tree_b on tree_b.parentId = issue.id) select id as "id" from tree_b"`,
        )
    })
})
