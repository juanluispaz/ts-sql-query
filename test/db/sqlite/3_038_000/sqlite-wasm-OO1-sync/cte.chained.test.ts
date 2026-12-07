// CTE composition patterns the existing `select.cte.test.ts` does
// not cover:
//
//   - **Chained CTEs**: a second CTE that selects FROM a first CTE,
//     and an outer SELECT that uses the second. The `WITH` clause
//     must list them in topological order (first, then second).
//   - **CTE referenced multiple times**: a single
//     `.forUseInQueryAs(...)` view joined twice in the same outer
//     query under different aliases - the WITH clause must list it
//     once, not twice.
//   - **CTE used inside a WHERE-in-subquery**: the CTE is the
//     source of an `in(...)` filter rather than a direct FROM.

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

    test('cte-chained-second-selects-from-first', async () => {
        // `openIssues` is the first CTE. `topPriorityOpenIssues` is
        // a second CTE that selects from `openIssues` - the outer
        // SELECT joins the second. The snapshot pins the topological
        // order in the `WITH` clause.
        ctx.mockNext([{ projectName: 'Marketing site', issueId: 1 }])
        const connection = ctx.conn

        const openIssues = connection
            .selectFrom(tIssue)
            .where(tIssue.status.equals('open'))
            .select({
                id: tIssue.id,
                projectId: tIssue.projectId,
                priority: tIssue.priority,
            })
            .forUseInQueryAs('open_issues')

        const topPriorityOpen = connection
            .selectFrom(openIssues)
            .where(openIssues.priority.greaterOrEqual(2))
            .select({
                id: openIssues.id,
                projectId: openIssues.projectId,
            })
            .forUseInQueryAs('top_priority_open')

        const result = sync(
            connection
                .selectFrom(tProject)
                .innerJoin(topPriorityOpen)
                .on(topPriorityOpen.projectId.equals(tProject.id))
                .select({
                    projectName: tProject.name,
                    issueId: topPriorityOpen.id,
                })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with open_issues as (select id as id, project_id as projectId, priority as priority from issue where status = ?1), top_priority_open as (select id as id, projectId as projectId from open_issues where priority >= ?2) select project.name as projectName, top_priority_open.id as issueId from project inner join top_priority_open on top_priority_open.projectId = project.id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "open",
            2,
          ]
        `)
        assertType<Exact<typeof result, Array<{ projectName: string; issueId: number }>>>()
    })

    test('cte-referenced-in-select-projection-and-from-once', async () => {
        // The CTE is used twice in the same outer query: once in
        // `selectFrom(cte)` and once as an inline aggregated
        // sub-select on the same `cte`. The WITH clause must list
        // the CTE exactly once even though the `with`s are walked
        // through multiple paths.
        ctx.mockNext([{ id: 1, name: 'Marketing site', totalOpen: 7 }])
        const connection = ctx.conn

        const openIssues = connection
            .selectFrom(tIssue)
            .where(tIssue.status.equals('open'))
            .select({ projectId: tIssue.projectId })
            .forUseInQueryAs('open_issues')

        const totalOpenAll = connection.selectFrom(openIssues).selectOneColumn(connection.count(openIssues.projectId))

        const result = sync(
            connection
                .selectFrom(tProject)
                .innerJoin(openIssues)
                .on(openIssues.projectId.equals(tProject.id))
                .select({
                    id: tProject.id,
                    name: tProject.name,
                    totalOpen: totalOpenAll.forUseAsInlineQueryValue(),
                })
                .groupBy('id', 'name')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with open_issues as (select project_id as projectId from issue where status = ?1) select project.id as id, project.name as name, (select count(projectId) as result from open_issues) as totalOpen from project inner join open_issues on open_issues.projectId = project.id group by project.id, project.name"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "open",
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; name: string; totalOpen?: number }>>>()
    })

    test('cte-used-in-where-in-subquery-bubbles-with', async () => {
        // The CTE is consumed by a `notIn(...)` subquery rather than
        // a FROM/JOIN of the outer query. The `WITH` still has to
        // bubble up because the inner select references it.
        ctx.mockNext([
            { id: 1, name: 'Marketing site' },
            { id: 2, name: 'Internal tools' },
        ])
        const connection = ctx.conn

        const archivedProjects = connection
            .selectFrom(tProject)
            .where(tProject.archivedAt.isNotNull())
            .select({ id: tProject.id })
            .forUseInQueryAs('archived_projects')

        const result = sync(
            connection
                .selectFrom(tProject)
                .where(tProject.id.notIn(connection.selectFrom(archivedProjects).selectOneColumn(archivedProjects.id)))
                .select({ id: tProject.id, name: tProject.name })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with archived_projects as (select id as id from project where archived_at is not null) select id as id, name as name from project where id not in (select id as result from archived_projects)"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ id: number; name: string }>>>()
    })

    test('cte-introduced-after-the-first-build-is-declared-in-the-rebuilt-statement', async () => {
        // A dynamic query can keep growing after it has already been rendered once.
        // The rebuild has to re-collect the CTEs: the condition added below brings in
        // a `with` view that was not in the set when the first `query()` ran, and a
        // statement that REFERENCES the view without DECLARING it is one the engine
        // rejects. The first `query()` is what makes this distinguishable — without
        // it the builder renders only once and the with-clause is never at risk.
        // Executing after the mutation is the half a real cell validates.
        const connection = ctx.conn

        const archivedProjects = connection
            .selectFrom(tProject)
            .where(tProject.archivedAt.isNotNull())
            .select({ id: tProject.id })
            .forUseInQueryAs('archived_projects')

        const query = connection.selectFrom(tProject).select({ id: tProject.id, name: tProject.name }).orderBy('id').where(tProject.organizationId.equals(1))

        expect(query.query()).toMatchInlineSnapshot(`"select id as id, name as name from project where organization_id = ?1 order by id"`)

        ctx.mockNext([
            { id: 1, name: 'Marketing site' },
            { id: 2, name: 'Internal tools' },
        ])
        const result = sync(query.where(tProject.id.notIn(connection.selectFrom(archivedProjects).selectOneColumn(archivedProjects.id))).executeSelectMany())

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with archived_projects as (select id as id from project where archived_at is not null) select id as id, name as name from project where organization_id = ?1 and id not in (select id as result from archived_projects) order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; name: string }>>>()
        expect(result).toEqual([
            { id: 1, name: 'Marketing site' },
            { id: 2, name: 'Internal tools' },
        ])
    })

    test('chained-ctes-bubble-both-withs-through-a-compound-arm', async () => {
        // A chained-CTE pair (`top_open` selects FROM `open_issues`) used as ONE ARM
        // of a compound (UNION): BOTH WITHs must bubble to the TOP-LEVEL compound
        // WITH clause, in topological order — the double-WITH-through-a-compound-arm
        // seam, distinct from the JOIN consumer above. open issues (1, 3) with
        // priority ≥ 2 → titles 'Update hero copy', 'Migrate to ESM'; the other arm
        // is project 1's name ('Marketing site').
        const expected = [{ label: 'Marketing site' }, { label: 'Migrate to ESM' }, { label: 'Update hero copy' }]
        ctx.mockNext(expected)
        const connection = ctx.conn

        const openIssues = connection
            .selectFrom(tIssue)
            .where(tIssue.status.equals('open'))
            .select({ id: tIssue.id, priority: tIssue.priority, title: tIssue.title })
            .forUseInQueryAs('open_issues')
        const topOpen = connection
            .selectFrom(openIssues)
            .where(openIssues.priority.greaterOrEqual(2))
            .select({ label: openIssues.title })
            .forUseInQueryAs('top_open')

        const result = sync(
            connection
                .selectFrom(topOpen)
                .select({ label: topOpen.label })
                .union(connection.selectFrom(tProject).where(tProject.id.equals(1)).select({ label: tProject.name }))
                .orderBy('label')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with open_issues as (select id as id, priority as priority, title as title from issue where status = ?1), top_open as (select title as label from open_issues where priority >= ?2) select label as label from top_open union select name as label from project where id = ?3 order by label"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "open",
            2,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ label: string }>>>()
        expect(result).toEqual(expected)
    })

    test('cte-joined-in-both-arms-of-a-union-all-is-declared-once', async () => {
        // One CTE of the projects is joined by both arms of a `unionAll`, each
        // arm projecting the issue with its project as a nested object. The
        // `with` is declared once at the top of the statement and both arms read
        // it. The first arm keeps the issues of 'Marketing site' (issues 1 and
        // 2, project 1) and the second those of 'Public API' (issue 4, project 3);
        // the compound is ordered by id.
        const expected = [
            { id: 1, title: 'Update hero copy', project: { id: 1, name: 'Marketing site' } },
            { id: 2, title: 'Redesign navbar', project: { id: 1, name: 'Marketing site' } },
            { id: 4, title: 'Document /v2/users', project: { id: 3, name: 'Public API' } },
        ]
        ctx.mockNext([
            { id: 1, title: 'Update hero copy', 'project.id': 1, 'project.name': 'Marketing site' },
            { id: 2, title: 'Redesign navbar', 'project.id': 1, 'project.name': 'Marketing site' },
            { id: 4, title: 'Document /v2/users', 'project.id': 3, 'project.name': 'Public API' },
        ])
        const connection = ctx.conn

        const projectSub = connection.selectFrom(tProject).select({ id: tProject.id, name: tProject.name }).forUseInQueryAs('project_sub')

        const result = sync(
            connection
                .selectFrom(tIssue)
                .innerJoin(projectSub)
                .on(tIssue.projectId.equals(projectSub.id))
                .where(projectSub.name.equals('Marketing site'))
                .select({
                    id: tIssue.id,
                    title: tIssue.title,
                    project: { id: projectSub.id, name: projectSub.name },
                })
                .unionAll(
                    connection
                        .selectFrom(tIssue)
                        .innerJoin(projectSub)
                        .on(tIssue.projectId.equals(projectSub.id))
                        .where(projectSub.name.equals('Public API'))
                        .select({
                            id: tIssue.id,
                            title: tIssue.title,
                            project: { id: projectSub.id, name: projectSub.name },
                        }),
                )
                .orderBy('id')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with project_sub as (select id as id, name as name from project) select issue.id as id, issue.title as title, project_sub.id as "project.id", project_sub.name as "project.name" from issue inner join project_sub on issue.project_id = project_sub.id where project_sub.name = ?1 union all select issue.id as id, issue.title as title, project_sub.id as "project.id", project_sub.name as "project.name" from issue inner join project_sub on issue.project_id = project_sub.id where project_sub.name = ?2 order by id"`,
        )
        expect(ctx.lastSql.match(/project_sub as \(/g)?.length).toBe(1)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "Marketing site",
            "Public API",
          ]
        `)
        assertType<
            Exact<
                typeof result,
                Array<{
                    id: number
                    title: string
                    project: { id: number; name: string }
                }>
            >
        >()
        expect(result).toEqual(expected)
    })
})
