// Documentation snippets for the Recursive select page
// (docs/queries/recursive-select.md). Builds a standard recursive CTE
// (`WITH RECURSIVE`) traversing the self-referential `issue.parent_id`
// hierarchy.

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

    test('docs:recursive-select/parents-chain', async () => {
        // No issue has a parent in the seed, so only the starting issue comes back.
        const expected = [{ id: 2, title: 'Redesign navbar', parentId: undefined }]
        ctx.mockNext(expected)
        const connection = ctx.conn

        // doc-start
        const ancestors = sync(
            connection
                .selectFrom(tIssue)
                .where(tIssue.id.equals(2))
                .select({
                    id: tIssue.id,
                    title: tIssue.title,
                    parentId: tIssue.parentId,
                })
                .recursiveUnionAllOn((child) => {
                    return child.parentId.equals(tIssue.id)
                })
                .executeSelectMany(),
        )
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with recursive recursive_select_1 as (select id as id, title as title, parent_id as parentId from issue where id = ?1 union all select issue.id as id, issue.title as title, issue.parent_id as parentId from issue join recursive_select_1 on recursive_select_1.parentId = issue.id) select id as id, title as title, parentId as parentId from recursive_select_1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        assertType<
            Exact<
                typeof ancestors,
                Array<{
                    id: number
                    title: string
                    parentId?: number
                }>
            >
        >()
        expect(ancestors).toEqual(expected)
    })

    test('docs:recursive-select/parents-chain-full-inner', async () => {
        // Section "Recursive select looking for parents" — first snippet,
        // where the recursive arm is spelled out as a full select+join
        // instead of the shortcut `recursiveUnionAllOn`. No parent_id is
        // seeded, so the chain stops at the starting issue (id=2).
        const expected = [{ id: 2, title: 'Redesign navbar' }]
        ctx.mockNext(expected)
        const connection = ctx.conn

        // doc-start
        const ancestors = sync(
            connection
                .selectFrom(tIssue)
                .where(tIssue.id.equals(2))
                .select({
                    id: tIssue.id,
                    title: tIssue.title,
                    parentId: tIssue.parentId,
                })
                .recursiveUnionAll((child) => {
                    return connection.selectFrom(tIssue).join(child).on(child.parentId.equals(tIssue.id)).select({
                        id: tIssue.id,
                        title: tIssue.title,
                        parentId: tIssue.parentId,
                    })
                })
                .executeSelectMany(),
        )
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with recursive recursive_select_1 as (select id as id, title as title, parent_id as parentId from issue where id = ?1 union all select issue.id as id, issue.title as title, issue.parent_id as parentId from issue join recursive_select_1 on recursive_select_1.parentId = issue.id) select id as id, title as title, parentId as parentId from recursive_select_1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        assertType<
            Exact<
                typeof ancestors,
                Array<{
                    id: number
                    title: string
                    parentId?: number
                }>
            >
        >()
        expect(ancestors).toEqual(expected)
    })

    test('docs:recursive-select/children-tree', async () => {
        // No issue has a parent in the seed, so only the starting issue comes back.
        const expected = [{ id: 1, title: 'Update hero copy' }]
        ctx.mockNext(expected)
        const connection = ctx.conn

        // doc-start
        const descendants = sync(
            connection
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    title: tIssue.title,
                    parentId: tIssue.parentId,
                })
                .recursiveUnionAllOn((parent) => {
                    return parent.id.equals(tIssue.parentId)
                })
                .executeSelectMany(),
        )
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with recursive recursive_select_1 as (select id as id, title as title, parent_id as parentId from issue where id = ?1 union all select issue.id as id, issue.title as title, issue.parent_id as parentId from issue join recursive_select_1 on recursive_select_1.id = issue.parent_id) select id as id, title as title, parentId as parentId from recursive_select_1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof descendants,
                Array<{
                    id: number
                    title: string
                    parentId?: number
                }>
            >
        >()
        expect(descendants).toEqual(expected)
    })

    test('docs:recursive-select/children-tree-full-inner', async () => {
        // Issues 2 and 3 become children of issue 1, inside the rollback.
        const expected = [
            { id: 1, title: 'Update hero copy' },
            { id: 2, title: 'Redesign navbar', parentId: 1 },
            { id: 3, title: 'Migrate to ESM', parentId: 1 },
        ]
        ctx.mockNext(1)
        ctx.mockNext(expected)
        const connection = ctx.conn

        await ctx.withRollback(async () => {
            sync(
                connection
                    .update(tIssue)
                    .set({ parentId: 1 })
                    .where(tIssue.id.in([2, 3]))
                    .executeUpdate(),
            )

            // doc-start
            const descendants = sync(
                connection
                    .selectFrom(tIssue)
                    .where(tIssue.id.equals(1))
                    .select({
                        id: tIssue.id,
                        title: tIssue.title,
                        parentId: tIssue.parentId,
                    })
                    .recursiveUnionAll((parent) => {
                        return connection.selectFrom(tIssue).join(parent).on(parent.id.equals(tIssue.parentId)).select({
                            id: tIssue.id,
                            title: tIssue.title,
                            parentId: tIssue.parentId,
                        })
                    })
                    .executeSelectMany(),
            )
            // doc-end

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"with recursive recursive_select_1 as (select id as id, title as title, parent_id as parentId from issue where id = ?1 union all select issue.id as id, issue.title as title, issue.parent_id as parentId from issue join recursive_select_1 on recursive_select_1.id = issue.parent_id) select id as id, title as title, parentId as parentId from recursive_select_1"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<
                Exact<
                    typeof descendants,
                    Array<{
                        id: number
                        title: string
                        parentId?: number
                    }>
                >
            >()
            // A recursive select has no order by here.
            expect([...descendants].sort((a, b) => a.id - b.id)).toEqual(expected)
        })
    })

    test('docs:recursive-select/union-stops-at-cycle', async () => {
        // Issues 1 and 2 are the parent of each other, inside the rollback.
        const expected = [
            { id: 1, title: 'Update hero copy', parentId: 2 },
            { id: 2, title: 'Redesign navbar', parentId: 1 },
        ]
        ctx.mockNext(1)
        ctx.mockNext(1)
        ctx.mockNext(expected)
        const connection = ctx.conn

        await ctx.withRollback(async () => {
            sync(connection.update(tIssue).set({ parentId: 1 }).where(tIssue.id.equals(2)).executeUpdate())
            sync(connection.update(tIssue).set({ parentId: 2 }).where(tIssue.id.equals(1)).executeUpdate())

            // doc-start
            const issues = sync(
                connection
                    .selectFrom(tIssue)
                    .where(tIssue.id.equals(1))
                    .select({
                        id: tIssue.id,
                        title: tIssue.title,
                        parentId: tIssue.parentId,
                    })
                    .recursiveUnionOn((parent) => {
                        return parent.id.equals(tIssue.parentId)
                    })
                    .orderBy('id')
                    .executeSelectMany(),
            )
            // doc-end

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"with recursive recursive_select_1 as (select id as id, title as title, parent_id as parentId from issue where id = ?1 union select issue.id as id, issue.title as title, issue.parent_id as parentId from issue join recursive_select_1 on recursive_select_1.id = issue.parent_id) select id as id, title as title, parentId as parentId from recursive_select_1 order by id"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<
                Exact<
                    typeof issues,
                    Array<{
                        id: number
                        title: string
                        parentId?: number
                    }>
                >
            >()
            expect(issues).toEqual(expected)
        })
    })

    test('docs:recursive-select/depth-limit', async () => {
        // Issues 1 and 2 are the parent of each other, inside the rollback: the
        // limit on the level is what ends the query.
        const expected = [
            { id: 1, title: 'Update hero copy', level: 1 },
            { id: 2, title: 'Redesign navbar', level: 2 },
            { id: 1, title: 'Update hero copy', level: 3 },
        ]
        ctx.mockNext(1)
        ctx.mockNext(1)
        ctx.mockNext(expected)
        const connection = ctx.conn

        await ctx.withRollback(async () => {
            sync(connection.update(tIssue).set({ parentId: 1 }).where(tIssue.id.equals(2)).executeUpdate())
            sync(connection.update(tIssue).set({ parentId: 2 }).where(tIssue.id.equals(1)).executeUpdate())

            // doc-start
            const issues = sync(
                connection
                    .selectFrom(tIssue)
                    .where(tIssue.id.equals(1))
                    .select({
                        id: tIssue.id,
                        title: tIssue.title,
                        level: connection.const(1, 'int'),
                    })
                    .recursiveUnionAll((parent) => {
                        return connection
                            .selectFrom(tIssue)
                            .join(parent)
                            .on(parent.id.equals(tIssue.parentId))
                            .where(parent.level.lessThan(3))
                            .select({
                                id: tIssue.id,
                                title: tIssue.title,
                                level: parent.level.add(1),
                            })
                    })
                    .orderBy('level')
                    .executeSelectMany(),
            )
            // doc-end

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"with recursive recursive_select_1 as (select id as id, title as title, ?1 as level from issue where id = ?2 union all select issue.id as id, issue.title as title, recursive_select_1.level + ?3 as level from issue join recursive_select_1 on recursive_select_1.id = issue.parent_id where recursive_select_1.level < ?4) select id as id, title as title, level as level from recursive_select_1 order by level"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
                1,
                1,
                3,
              ]
            `)
            assertType<
                Exact<
                    typeof issues,
                    Array<{
                        id: number
                        title: string
                        level: number
                    }>
                >
            >()
            expect(issues).toEqual(expected)
        })
    })

    // NOT-APPLICABLE: `.startWith` / `.connectBy` are a compile error on this connection; the hierarchical query clauses exist only on Oracle.
    /*
    test('docs:recursive-select/connect-by', async () => {
        // Issues 2 and 3 become children of issue 1, inside the rollback. The
        // siblings come back ordered by title, under their parent.
        const expected = [
            { id: 1, title: 'Update hero copy' },
            { id: 3, title: 'Migrate to ESM',  parentId: 1 },
            { id: 2, title: 'Redesign navbar', parentId: 1 },
        ]
        ctx.mockNext(1)
        ctx.mockNext(expected)
        const connection = ctx.conn

        await ctx.withRollback(async () => {
            sync(connection.update(tIssue).set({ parentId: 1 }).where(tIssue.id.in([2, 3])).executeUpdate())

            // doc-start
            const descendants = sync(connection.selectFrom(tIssue)
                .select({
                    id:       tIssue.id,
                    title:    tIssue.title,
                    parentId: tIssue.parentId,
                })
                .startWith(tIssue.id.equals(1))
                .connectBy((prior) => {
                    return prior(tIssue.id).equals(tIssue.parentId)
                })
                .orderBy('title')
                .orderingSiblingsOnly()
                .executeSelectMany())
            // doc-end

            expect(ctx.lastSql).toMatchInlineSnapshot()
            expect(ctx.lastParams).toMatchInlineSnapshot()
            assertType<Exact<typeof descendants, Array<{
                id:        number
                title:     string
                parentId?: number
            }>>>()
            expect(descendants).toEqual(expected)
        })
    })
    */

    test('docs:recursive-select/refers-to-the-outer-query', async () => {
        // Issue 2 becomes a child of issue 1, and issue 3 of issue 2, inside the
        // rollback. Each issue gets the ids of itself and of the issues below
        // it; the order of the elements isn't defined, so they are sorted.
        const expected = [
            { id: 1, issueAndBelow: [1, 2, 3] },
            { id: 2, issueAndBelow: [2, 3] },
            { id: 3, issueAndBelow: [3] },
            { id: 4, issueAndBelow: [4] },
        ]
        ctx.mockNext(1)
        ctx.mockNext(1)
        ctx.mockNext(expected.map((row) => ({ id: row.id, issueAndBelow: JSON.stringify(row.issueAndBelow) })))
        const connection = ctx.conn

        await ctx.withRollback(async () => {
            sync(connection.update(tIssue).set({ parentId: 1 }).where(tIssue.id.equals(2)).executeUpdate())
            sync(connection.update(tIssue).set({ parentId: 2 }).where(tIssue.id.equals(3)).executeUpdate())

            // doc-start
            const below = tIssue.as('below')
            const theIssueAndBelow = connection
                .subSelectUsing(tIssue)
                .from(below)
                .where(below.id.equals(tIssue.id))
                .selectOneColumn(below.id)
                .recursiveUnionAllOn((parent) => parent.result.equals(below.parentId))

            const issues = sync(
                connection
                    .selectFrom(tIssue)
                    .select({
                        id: tIssue.id,
                        issueAndBelow: theIssueAndBelow.forUseAsInlineAggregatedArrayValue(),
                    })
                    .orderBy('id')
                    .executeSelectMany(),
            )
            // doc-end

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select id as id, (with recursive recursive_select_1 as (select below.id as result from issue as below where below.id = issue.id union all select below.id as result from issue as below join recursive_select_1 on recursive_select_1.result = below.parent_id) select json_group_array(result) from recursive_select_1) as issueAndBelow from issue order by id"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
            assertType<Exact<typeof issues, Array<{ id: number; issueAndBelow: number[] }>>>()
            expect(issues.map((row) => ({ id: row.id, issueAndBelow: [...row.issueAndBelow].sort((a, b) => a - b) }))).toEqual(expected)
        })
    })

    test('docs-extra:recursive-select/refers-to-the-query-two-levels-up', async () => {
        // The recursive select refers to the issue of the outermost query from inside
        // a subquery of a subquery: for each issue, how many issues are it or below it.
        const expected = [
            { id: 1, issuesBelow: 3 },
            { id: 2, issuesBelow: 2 },
            { id: 3, issuesBelow: 1 },
            { id: 4, issuesBelow: 1 },
        ]
        ctx.mockNext(1)
        ctx.mockNext(1)
        ctx.mockNext(expected)
        const connection = ctx.conn

        await ctx.withRollback(async () => {
            sync(connection.update(tIssue).set({ parentId: 1 }).where(tIssue.id.equals(2)).executeUpdate())
            sync(connection.update(tIssue).set({ parentId: 2 }).where(tIssue.id.equals(3)).executeUpdate())

            const below = tIssue.as('below')
            const other = tIssue.as('other')
            const theIssueAndBelow = connection
                .subSelectUsing(tIssue)
                .from(below)
                .where(below.id.equals(tIssue.id))
                .selectOneColumn(below.id)
                .recursiveUnionAllOn((parent) => parent.result.equals(below.parentId))
            const issuesBelow = connection.subSelectUsing(tIssue).from(other).where(other.id.in(theIssueAndBelow)).selectCountAll().forUseAsInlineQueryValue()

            const issues = sync(connection.selectFrom(tIssue).select({ id: tIssue.id, issuesBelow }).orderBy('id').executeSelectMany())

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select id as id, (select count(*) as result from issue as other where other.id in (with recursive recursive_select_1 as (select below.id as result from issue as below where below.id = issue.id union all select below.id as result from issue as below join recursive_select_1 on recursive_select_1.result = below.parent_id) select result as result from recursive_select_1)) as issuesBelow from issue order by id"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
            assertType<Exact<typeof issues, Array<{ id: number; issuesBelow: number }>>>()
            expect(issues).toEqual(expected)
        })
    })

    test('docs-extra:recursive-select/refers-to-the-outer-query-ordered-array', async () => {
        // An ordered recursive select as an array: the array is written over the
        // ordered select, which still refers to the issue of the outer query.
        const expected = [
            { id: 1, issueAndBelow: [1, 2, 3] },
            { id: 2, issueAndBelow: [2, 3] },
            { id: 3, issueAndBelow: [3] },
            { id: 4, issueAndBelow: [4] },
        ]
        ctx.mockNext(1)
        ctx.mockNext(1)
        ctx.mockNext(expected.map((row) => ({ id: row.id, issueAndBelow: JSON.stringify(row.issueAndBelow) })))
        const connection = ctx.conn

        await ctx.withRollback(async () => {
            sync(connection.update(tIssue).set({ parentId: 1 }).where(tIssue.id.equals(2)).executeUpdate())
            sync(connection.update(tIssue).set({ parentId: 2 }).where(tIssue.id.equals(3)).executeUpdate())

            const below = tIssue.as('below')
            const theIssueAndBelow = connection
                .subSelectUsing(tIssue)
                .from(below)
                .where(below.id.equals(tIssue.id))
                .selectOneColumn(below.id)
                .recursiveUnionAllOn((parent) => parent.result.equals(below.parentId))
                .orderBy('result')

            const issues = sync(
                connection
                    .selectFrom(tIssue)
                    .select({ id: tIssue.id, issueAndBelow: theIssueAndBelow.forUseAsInlineAggregatedArrayValue() })
                    .orderBy('id')
                    .executeSelectMany(),
            )

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select id as id, (select json_group_array(a_1_.result) from (with recursive recursive_select_2 as (select below.id as result from issue as below where below.id = issue.id union all select below.id as result from issue as below join recursive_select_2 on recursive_select_2.result = below.parent_id) select result as result from recursive_select_2 order by result) as a_1_) as issueAndBelow from issue order by id"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
            assertType<Exact<typeof issues, Array<{ id: number; issueAndBelow: number[] }>>>()
            expect(issues).toEqual(expected)
        })
    })

    test('docs-extra:recursive-select/starts-from-a-with', async () => {
        // The first part of the recursive select reads a with: issue 1 and the
        // issues below it.
        const expected = [1, 2, 3]
        ctx.mockNext(1)
        ctx.mockNext(1)
        ctx.mockNext(expected)
        const connection = ctx.conn

        await ctx.withRollback(async () => {
            sync(connection.update(tIssue).set({ parentId: 1 }).where(tIssue.id.equals(2)).executeUpdate())
            sync(connection.update(tIssue).set({ parentId: 2 }).where(tIssue.id.equals(3)).executeUpdate())

            const below = tIssue.as('below')
            const start = connection.selectFrom(tIssue).where(tIssue.id.equals(1)).select({ id: tIssue.id }).forUseInQueryAs('start_issue')
            const issues = sync(
                connection
                    .selectFrom(start)
                    .selectOneColumn(start.id)
                    .recursiveUnionAll((parent) => connection.selectFrom(below).join(parent).on(parent.result.equals(below.parentId)).selectOneColumn(below.id))
                    .orderBy('result')
                    .executeSelectMany(),
            )

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"with recursive start_issue as (select id as id from issue where id = ?1), recursive_select_1 as (select id as result from start_issue union all select below.id as result from issue as below join recursive_select_1 on recursive_select_1.result = below.parent_id) select result as result from recursive_select_1 order by result"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<Exact<typeof issues, Array<number>>>()
            expect(issues).toEqual(expected)
        })
    })

    test('docs-extra:recursive-select/refers-to-the-query-two-levels-up-through-a-with', async () => {
        // The recursive select starts from a with that refers to the issue of the
        // outermost query, two levels down: for each issue, how many issues are it
        // or below it.
        const expected = [
            { id: 1, issuesBelow: 3 },
            { id: 2, issuesBelow: 2 },
            { id: 3, issuesBelow: 1 },
            { id: 4, issuesBelow: 1 },
        ]
        ctx.mockNext(1)
        ctx.mockNext(1)
        ctx.mockNext(expected)
        const connection = ctx.conn

        await ctx.withRollback(async () => {
            sync(connection.update(tIssue).set({ parentId: 1 }).where(tIssue.id.equals(2)).executeUpdate())
            sync(connection.update(tIssue).set({ parentId: 2 }).where(tIssue.id.equals(3)).executeUpdate())

            const below = tIssue.as('below')
            const other = tIssue.as('other')
            const start = connection
                .subSelectUsing(tIssue)
                .from(below)
                .where(below.id.equals(tIssue.id))
                .select({ id: below.id })
                .forUseInQueryAs('start_issue')
            const theIssueAndBelow = connection
                .selectFrom(start)
                .selectOneColumn(start.id)
                .recursiveUnionAll((parent) => connection.selectFrom(below).join(parent).on(parent.result.equals(below.parentId)).selectOneColumn(below.id))
            const issuesBelow = connection.subSelectUsing(tIssue).from(other).where(other.id.in(theIssueAndBelow)).selectCountAll().forUseAsInlineQueryValue()

            const issues = sync(connection.selectFrom(tIssue).select({ id: tIssue.id, issuesBelow }).orderBy('id').executeSelectMany())

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select id as id, (select count(*) as result from issue as other where other.id in (with recursive start_issue as (select below.id as id from issue as below where below.id = issue.id), recursive_select_1 as (select id as result from start_issue union all select below.id as result from issue as below join recursive_select_1 on recursive_select_1.result = below.parent_id) select result as result from recursive_select_1)) as issuesBelow from issue order by id"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
            assertType<Exact<typeof issues, Array<{ id: number; issuesBelow: number }>>>()
            expect(issues).toEqual(expected)
        })
    })

    test('docs-extra:recursive-select/refers-to-the-two-queries-above', async () => {
        // The recursive select refers to the issue of the subquery above it and to
        // the issue of the outermost query: for each issue, how many issues have it
        // at or below them.
        const expected = [
            { id: 1, issuesAbove: 1 },
            { id: 2, issuesAbove: 2 },
            { id: 3, issuesAbove: 3 },
            { id: 4, issuesAbove: 1 },
        ]
        ctx.mockNext(1)
        ctx.mockNext(1)
        ctx.mockNext(expected)
        const connection = ctx.conn

        await ctx.withRollback(async () => {
            sync(connection.update(tIssue).set({ parentId: 1 }).where(tIssue.id.equals(2)).executeUpdate())
            sync(connection.update(tIssue).set({ parentId: 2 }).where(tIssue.id.equals(3)).executeUpdate())

            const below = tIssue.as('below')
            const other = tIssue.as('other')
            const theOtherAndBelow = connection
                .subSelectUsing(tIssue, other)
                .from(below)
                .where(below.id.equals(other.id))
                .selectOneColumn(below.id)
                .recursiveUnionAllOn((parent) => parent.result.equals(below.parentId).and(parent.result.notEquals(tIssue.id)))
            const issuesAbove = connection.subSelectUsing(tIssue).from(other).where(tIssue.id.in(theOtherAndBelow)).selectCountAll().forUseAsInlineQueryValue()

            const issues = sync(connection.selectFrom(tIssue).select({ id: tIssue.id, issuesAbove }).orderBy('id').executeSelectMany())

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select id as id, (select count(*) as result from issue as other where issue.id in (with recursive recursive_select_1 as (select below.id as result from issue as below where below.id = other.id union all select below.id as result from issue as below join recursive_select_1 on recursive_select_1.result = below.parent_id and recursive_select_1.result <> issue.id) select result as result from recursive_select_1)) as issuesAbove from issue order by id"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
            assertType<Exact<typeof issues, Array<{ id: number; issuesAbove: number }>>>()
            expect(issues).toEqual(expected)
        })
    })

    test('docs-extra:recursive-select/recursive-union-dedup', async () => {
        // Section "UNION vs UNION ALL inside a recursive CTE": `recursiveUnionOn`
        // emits a plain union. Issues 2 and 3 become children of issue 1, inside
        // the rollback.
        const expected = [
            { id: 1, title: 'Update hero copy' },
            { id: 2, title: 'Redesign navbar', parentId: 1 },
            { id: 3, title: 'Migrate to ESM', parentId: 1 },
        ]
        ctx.mockNext(1)
        ctx.mockNext(expected)
        const connection = ctx.conn

        await ctx.withRollback(async () => {
            sync(
                connection
                    .update(tIssue)
                    .set({ parentId: 1 })
                    .where(tIssue.id.in([2, 3]))
                    .executeUpdate(),
            )

            const descendants = sync(
                connection
                    .selectFrom(tIssue)
                    .where(tIssue.id.equals(1))
                    .select({
                        id: tIssue.id,
                        title: tIssue.title,
                        parentId: tIssue.parentId,
                    })
                    .recursiveUnionOn((parent) => {
                        return parent.id.equals(tIssue.parentId)
                    })
                    .executeSelectMany(),
            )

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"with recursive recursive_select_1 as (select id as id, title as title, parent_id as parentId from issue where id = ?1 union select issue.id as id, issue.title as title, issue.parent_id as parentId from issue join recursive_select_1 on recursive_select_1.id = issue.parent_id) select id as id, title as title, parentId as parentId from recursive_select_1"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<
                Exact<
                    typeof descendants,
                    Array<{
                        id: number
                        title: string
                        parentId?: number
                    }>
                >
            >()
            expect([...descendants].sort((a, b) => a.id - b.id)).toEqual(expected)
        })
    })
})
