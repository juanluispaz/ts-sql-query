// Coverage of WITH clauses and inline subquery values:
//   - `forUseInQueryAs(name)` → emits `WITH name AS (...)` and exposes
//     the subquery's columns as a view-like object.
//   - `forUseAsInlineQueryValue()` → wraps a one-column select as a
//     scalar value usable inside another query.
//   - `subSelectUsing(...).forUseAsInlineQueryValue()` → same idea but
//     references outer-query tables.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssue, tOrganization, tProject, tProjectReview, tIssueWorklog } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { sync } from '#ts-sql-query'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('with-clause/forUseInQueryAs', async () => {
        const connection = ctx.conn

        // Acme (org 1) owns projects 1,2 → count 2; Globex (org 2) owns
        // projects 3,4 → count 2. Both pass projects>1; ordered by name.
        const expected = [
            { orgName: 'Acme Corp', projects: 2 },
            { orgName: 'Globex Ltd', projects: 2 },
        ]
        ctx.mockNext(expected)

        // doc-start
        const projectCountPerOrg = connection
            .selectFrom(tProject)
            .innerJoin(tOrganization)
            .on(tOrganization.id.equals(tProject.organizationId))
            .select({
                orgId: tOrganization.id,
                orgName: tOrganization.name,
                projects: connection.count(tProject.id),
            })
            .groupBy('orgId', 'orgName')
            .forUseInQueryAs('projectCountPerOrg')

        const rows = sync(
            connection
                .selectFrom(projectCountPerOrg)
                .where(projectCountPerOrg.projects.greaterThan(1))
                .select({
                    orgName: projectCountPerOrg.orgName,
                    projects: projectCountPerOrg.projects,
                })
                .orderBy('orgName')
                .executeSelectMany(),
        )
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with projectCountPerOrg as (select organization.id as orgId, organization.name as orgName, count(project.id) as projects from project inner join organization on organization.id = project.organization_id group by organization.id, organization.name) select orgName as orgName, projects as projects from projectCountPerOrg where projects > ?1 order by orgName"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    orgName: string
                    projects: number
                }>
            >
        >()
        expect(rows).toEqual(expected)
    })

    test('forUseAsInlineQueryValue/scalar', async () => {
        const connection = ctx.conn

        // Acme Corp is org 1, which owns projects 1 and 2 (ordered by id).
        const expected = [
            { id: 1, name: 'Marketing site' },
            { id: 2, name: 'Internal tools' },
        ]
        ctx.mockNext(expected)

        // doc-start
        const acmeId = connection
            .selectFrom(tOrganization)
            .where(tOrganization.name.equals('Acme Corp'))
            .selectOneColumn(tOrganization.id)
            .forUseAsInlineQueryValue()

        const rows = sync(
            connection
                .selectFrom(tProject)
                .where(tProject.organizationId.equals(acmeId))
                .select({ id: tProject.id, name: tProject.name })
                .orderBy('id')
                .executeSelectMany(),
        )
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, name as name from project where organization_id = (select id as result from organization where name = ?1) order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "Acme Corp",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; name: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('subSelectUsing/forUseAsInlineQueryValue/correlated', async () => {
        const connection = ctx.conn

        // Correlated issue count per project (ordered by id):
        // project 1 → 2 issues, 2 → 1, 3 → 1, 4 → 0.
        const expected = [
            { id: 1, name: 'Marketing site', count: 2 },
            { id: 2, name: 'Internal tools', count: 1 },
            { id: 3, name: 'Public API', count: 1 },
            { id: 4, name: 'Legacy app', count: 0 },
        ]
        ctx.mockNext(expected)

        // doc-start: correlated count of issues per project, inlined.
        const issueCount = connection
            .subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .selectCountAll()
            .forUseAsInlineQueryValue()

        const rows = sync(
            connection
                .selectFrom(tProject)
                .select({
                    id: tProject.id,
                    name: tProject.name,
                    count: issueCount,
                })
                .orderBy('id')
                .executeSelectMany(),
        )
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, name as name, (select count(*) as result from issue where project_id = project.id) as count from project order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    id: number
                    name: string
                    count: number
                }>
            >
        >()
        expect(rows).toEqual(expected)
    })

    test('with-clause/re-projects-value-transforming-adapter-columns-round-trip', async () => {
        // A `forUseInQueryAs(...)` CTE re-projects two VALUE-TRANSFORMING adapter
        // columns and the outer SELECT reads them from the CTE, so the adapter
        // read path must fire through the CTE's view-like column references (not
        // just the base table). `score` carries the scaled-tenth adapter (DB stores
        // ×10, app reads ÷10) and `reviewerCode` the bracket adapter (read wraps in
        // [...]). Review 1 has DB score 850 / reviewer_code 'R-7A2', so the
        // round-trip through the CTE yields score 85 and reviewerCode '[R-7A2]'.
        const connection = ctx.conn

        const expected = [{ pid: 1, score: 85, reviewerCode: '[R-7A2]' }]
        ctx.mockNext([{ pid: 1, score: 850, reviewerCode: 'R-7A2' }])

        const reviewScores = connection
            .selectFrom(tProjectReview)
            .select({
                pid: tProjectReview.projectId,
                score: tProjectReview.score,
                reviewerCode: tProjectReview.reviewerCode,
            })
            .forUseInQueryAs('reviewScores')

        const rows = sync(
            connection
                .selectFrom(reviewScores)
                .where(reviewScores.pid.equals(1))
                .select({
                    pid: reviewScores.pid,
                    score: reviewScores.score,
                    reviewerCode: reviewScores.reviewerCode,
                })
                .orderBy('pid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with reviewScores as (select project_id as pid, score as score, reviewer_code as reviewerCode from project_review) select pid as pid, score as score, reviewerCode as reviewerCode from reviewScores where pid = ?1 order by pid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    pid: number
                    score: number
                    reviewerCode: string
                }>
            >
        >()
        expect(rows).toEqual(expected)
    })

    test('with-clause/inline-subquery-over-the-outer-cte-emits-it-once', async () => {
        // The CTE the outer query reads from is also the FROM of an inline
        // subquery; the WITH clause lists it once. Issues 1 and 3 are open.
        const expected = [
            { id: 1, openCount: 2 },
            { id: 3, openCount: 2 },
        ]
        ctx.mockNext(expected)
        const openIssues = ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.status.equals('open'))
            .select({ id: tIssue.id, title: tIssue.title })
            .forUseInQueryAs('open_issues')
        const rows = sync(
            ctx.conn
                .selectFrom(openIssues)
                .select({
                    id: openIssues.id,
                    openCount: ctx.conn.selectFrom(openIssues).selectCountAll().forUseAsInlineQueryValue(),
                })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with open_issues as (select id as id, title as title from issue where status = ?1) select id as id, (select count(*) as result from open_issues) as openCount from open_issues order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "open",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; openCount: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('with-clause/inline-subquery-using-the-outer-cte-emits-it-once', async () => {
        // The inline subquery correlates with the outer CTE through
        // `subSelectUsing`; the WITH clause lists it once. Open issue 1 has two
        // worklogs, open issue 3 none.
        const expected = [
            { id: 1, worklogs: 2 },
            { id: 3, worklogs: 0 },
        ]
        ctx.mockNext(expected)
        const openIssues = ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.status.equals('open'))
            .select({ id: tIssue.id, title: tIssue.title })
            .forUseInQueryAs('open_issues')
        const worklogs = ctx.conn
            .subSelectUsing(openIssues)
            .from(tIssueWorklog)
            .where(tIssueWorklog.issueId.equals(openIssues.id))
            .selectCountAll()
            .forUseAsInlineQueryValue()
        const rows = sync(ctx.conn.selectFrom(openIssues).select({ id: openIssues.id, worklogs }).orderBy('id').executeSelectMany())
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with open_issues as (select id as id, title as title from issue where status = ?1) select id as id, (select count(*) as result from issue_worklog where issue_id = open_issues.id) as worklogs from open_issues order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "open",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; worklogs: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('with-clause/select-the-whole-cte-object-with-a-nested-group', async () => {
        // `.select(cte)` gives the CTE object itself as the projection. The CTE
        // projects the project with its issue as a nested group, and the issue
        // body is optional: the nested group keeps its shape, and `body` is an
        // optional key inside the required object. Project 1 has issue 1 (no
        // body) and issue 2 ('Use new tokens'); a NULL body leaves the key out.
        const expected = [
            { id: 1, name: 'Marketing site', issue: { id: 1, title: 'Update hero copy' } },
            { id: 1, name: 'Marketing site', issue: { id: 2, title: 'Redesign navbar', body: 'Use new tokens' } },
        ]
        ctx.mockNext([
            { id: 1, name: 'Marketing site', 'issue.id': 1, 'issue.title': 'Update hero copy', 'issue.body': null },
            { id: 1, name: 'Marketing site', 'issue.id': 2, 'issue.title': 'Redesign navbar', 'issue.body': 'Use new tokens' },
        ])
        const connection = ctx.conn

        const projectIssues = connection
            .selectFrom(tProject)
            .innerJoin(tIssue)
            .on(tIssue.projectId.equals(tProject.id))
            .where(tProject.id.equals(1))
            .select({
                id: tProject.id,
                name: tProject.name,
                issue: { id: tIssue.id, title: tIssue.title, body: tIssue.body },
            })
            .forUseInQueryAs('project_issues')

        const result = sync(connection.selectFrom(projectIssues).select(projectIssues).orderBy('issue.id').executeSelectMany())

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with project_issues as (select project.id as id, project.name as name, issue.id as "issue.id", issue.title as "issue.title", issue.body as "issue.body" from project inner join issue on issue.project_id = project.id where project.id = ?1) select id as id, name as name, "issue.id" as "issue.id", "issue.title" as "issue.title", "issue.body" as "issue.body" from project_issues order by "issue.id""`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof result,
                Array<{
                    id: number
                    name: string
                    issue: { id: number; title: string; body?: string }
                }>
            >
        >()
        expect(result).toEqual(expected)
    })
})
