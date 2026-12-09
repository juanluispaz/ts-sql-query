// CTE shape variants the existing `cte.chained.test.ts` and
// `select.cte.test.ts` do not exercise:
//
// `as(alias)` and the reference to the source it
// populates — exposed by calling `.as('alias')` on a CTE,
//     which creates a new `with` that points
//     back to the source. The walk of the `with`s follows the
//     reference to the source rather than registering the alias
//     itself.
// `forUseInLeftJoin` / `forUseInLeftJoinAs(alias)`
// the same path, but the new `with` is left-joinable, with every
//     CTE column optional. The outer SELECT then emits
//     `left join cte on …` (or `left join cte alias on …`).
// deduplication of the `with`s — a CTE joined against its own
//     alias must appear exactly once in the `WITH` clause.
//
// A CTE built with `subSelectUsing(outerTable)...forUseInQueryAs(name)`
//     references a column of the outer query, so it can't go in the
//     top-level `WITH`: it is declared inside the subquery that uses it
//     (`in (with name as (...) select ...)`).
//
// The others are dialect-portable (every dialect supports CTEs in SELECT
// FROM and as a left-join target). The snapshots differ only in
// boolean spelling / alias quoting; the test names are identical
// across every cell.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssue, tProject } from '../../domain/connection.js'
import { ctx } from './setup.js'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('cte-aliased-via-as-keeps-original-with-name-in-with-clause', async () => {
        // `openIssues.as('oi')` creates a renamed reference whose
        // reference points back at the source. The outer
        // SELECT must use `oi` everywhere it references the CTE, but
        // the `WITH` declaration MUST keep the source name —
        // the walk of the `with`s follows it to the source and never registers the
        // alias itself.
        ctx.mockNext([
            { id: 1, projectId: 10 },
            { id: 2, projectId: 10 },
        ])
        const connection = ctx.conn

        const openIssues = connection
            .selectFrom(tIssue)
            .where(tIssue.status.equals('open'))
            .select({ id: tIssue.id, projectId: tIssue.projectId })
            .forUseInQueryAs('open_issues')

        const oi = openIssues.as('oi')

        const result = await connection
            .selectFrom(oi)
            .where(oi.projectId.equals(10))
            .select({ id: oi.id, projectId: oi.projectId })
            .orderBy('id')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select oi.id as id, oi.projectId as projectId from (select id as id, project_id as projectId from issue where status = ?) as oi where oi.projectId = ? order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "open",
            10,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; projectId: number }>>>()
    })

    test('cte-forUseInLeftJoin-emits-left-join-and-marks-columns-optional', async () => {
        // `openIssues.forUseInLeftJoin()` makes it left-joinable
        // true` and `setColumnsForLeftJoin` widens every
        // CTE column to `optional`. The outer SELECT must emit
        // `left join open_issues on …` and the projected `openId`
        // surfaces as `number | undefined` in the typed result.
        ctx.mockNext([
            { projectName: 'Marketing site', openId: 1 },
            { projectName: 'Internal tools', openId: undefined },
        ])
        const connection = ctx.conn

        const openIssues = connection
            .selectFrom(tIssue)
            .where(tIssue.status.equals('open'))
            .select({ id: tIssue.id, projectId: tIssue.projectId })
            .forUseInQueryAs('open_issues')
            .forUseInLeftJoin()

        const result = await connection
            .selectFrom(tProject)
            .leftJoin(openIssues)
            .on(openIssues.projectId.equals(tProject.id))
            .select({
                projectName: tProject.name,
                openId: openIssues.id,
            })
            .orderBy('projectName')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.name as projectName, open_issues.id as openId from project left join (select id as id, project_id as projectId from issue where status = ?) as open_issues on open_issues.projectId = project.id order by projectName"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "open",
          ]
        `)
        assertType<Exact<typeof result, Array<{ projectName: string; openId?: number }>>>()
    })

    test('cte-forUseInLeftJoinAs-uses-alias-in-on-and-projection', async () => {
        // `forUseInLeftJoinAs('alias')` combines the two previous
        // paths: alias + left-join. The ON clause references the
        // alias; the `WITH` declaration keeps the source name.
        ctx.mockNext([
            { projectName: 'Marketing site', openId: 1 },
            { projectName: 'Internal tools', openId: undefined },
        ])
        const connection = ctx.conn

        const openIssues = connection
            .selectFrom(tIssue)
            .where(tIssue.status.equals('open'))
            .select({ id: tIssue.id, projectId: tIssue.projectId })
            .forUseInQueryAs('open_issues')
            .forUseInLeftJoinAs('oi')

        const result = await connection
            .selectFrom(tProject)
            .leftJoin(openIssues)
            .on(openIssues.projectId.equals(tProject.id))
            .select({
                projectName: tProject.name,
                openId: openIssues.id,
            })
            .orderBy('projectName')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.name as projectName, oi.id as openId from project left join (select id as id, project_id as projectId from issue where status = ?) as oi on oi.projectId = project.id order by projectName"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "open",
          ]
        `)
        assertType<Exact<typeof result, Array<{ projectName: string; openId?: number }>>>()
    })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MySQL 5.7 has no with: the with is written inline as a derived table, and a customization that reads it inside its own select (`${table}`) leaves that derived table without an alias, which MySQL 5.7 rejects (1248).
    /*
    test('cte-customized-then-aliased-keeps-the-customization', async () => {
        // A customized `with` copied by `.as('p')` keeps its customization, as a
        // table or a view does. `withMinIdFilter` with -1 writes the filter
        // `-1 >= 0`, which keeps no row: a copy without it would read every project.
        const expected: Array<{ id: number }> = []
        ctx.mockNext(expected)
        const connection = ctx.conn

        const projects = connection.selectFrom(tProject).select({ id: tProject.id }).forUseInQueryAs('some_projects')
        const p = connection.withMinIdFilter(projects, 'noProject', -1).as('p')

        const rows = await connection.selectFrom(p).select({ id: p.id }).orderBy('id').executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select p.id as id from (select * from (select id as id from project) where ? >= 0) as p order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            -1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MySQL 5.7 has no with: the with is written inline as a derived table, and a customization that reads it inside its own select (`${table}`) leaves that derived table without an alias, which MySQL 5.7 rejects (1248).
    /*
    test('cte-customized-then-forUseInLeftJoinAs-keeps-the-customization', async () => {
        // A customized `with` copied by `forUseInLeftJoinAs('p')` keeps its
        // customization. `withMinIdFilter` with -1 keeps no row of the `with`, so
        // no project finds its match in the left join.
        const expected = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]
        ctx.mockNext(expected)
        const connection = ctx.conn

        const projects = connection.selectFrom(tProject).select({ id: tProject.id }).forUseInQueryAs('some_projects')
        const p = connection.withMinIdFilter(projects, 'noProject', -1).forUseInLeftJoinAs('p')

        const rows = await connection
            .selectFrom(tProject)
            .leftJoin(p)
            .on(p.id.equals(tProject.id))
            .select({ id: tProject.id, matchedId: p.id })
            .orderBy('id')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as id, p.id as matchedId from project left join (select * from (select id as id from project) where ? >= 0) as p on p.id = project.id order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            -1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; matchedId?: number }>>>()
        expect(rows).toEqual(expected)
    })
    */

    test('cte-aliased-then-joined-against-same-cte-emits-with-once', async () => {
        // `openIssues` is registered as a CTE; the outer query joins
        // it once unaliased and once via `.as('oi2')`. The walk of the `with`s
        // bookkeeping must dedupe — the aliased reference's
        // reference points at the same `with`,
        // so the WITH clause lists the CTE exactly once even though
        // two references appear in FROM/JOIN. Combines
        // (`as`) with the deduplication of the `with`s.
        ctx.mockNext([{ projectId: 10, leftId: 1, rightId: 2 }])
        const connection = ctx.conn

        const openIssues = connection
            .selectFrom(tIssue)
            .where(tIssue.status.equals('open'))
            .select({ id: tIssue.id, projectId: tIssue.projectId })
            .forUseInQueryAs('open_issues')

        const oi2 = openIssues.as('oi2')

        const result = await connection
            .selectFrom(openIssues)
            .innerJoin(oi2)
            .on(oi2.projectId.equals(openIssues.projectId))
            .on(oi2.id.greaterThan(openIssues.id))
            .select({
                projectId: openIssues.projectId,
                leftId: openIssues.id,
                rightId: oi2.id,
            })
            .orderBy('leftId')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select open_issues.projectId as projectId, open_issues.id as leftId, oi2.id as rightId from (select id as id, project_id as projectId from issue where status = ?) as open_issues inner join (select id as id, project_id as projectId from issue where status = ?) as oi2 on oi2.projectId = open_issues.projectId and oi2.id > open_issues.id order by leftId"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "open",
            "open",
          ]
        `)
        assertType<Exact<typeof result, Array<{ projectId: number; leftId: number; rightId: number }>>>()
    })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MySQL 5.7 has no with, so the correlated CTE is written as a derived table that refers to the outer query, which needs MySQL 8.0.14+; MySQL 5.7 rejects it (1054).
    /*
    test('correlated-cte-is-declared-inside-the-in-subquery', async () => {
        // A CTE built with `subSelectUsing(tProject)` reads `project.id` of the
        // outer query: it holds the issues of the outer project. It is joined
        // inside a subquery of `project.id in (...)`, so the `with` goes inside
        // the parentheses, not at the top of the statement. The subquery keeps
        // the issues that are 'open', so the outer query lists the projects with
        // an open issue: project 1 (issue 1) and project 2 (issue 3). Projects 3
        // (only a closed issue) and 4 (no issues) are left out.
        const expected = [
            { id: 1, name: 'Marketing site' },
            { id: 2, name: 'Internal tools' },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn

        const projectIssues = connection.subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .select({ id: tIssue.id, projectId: tIssue.projectId })
            .forUseInQueryAs('project_issues')

        const result = await connection.selectFrom(tProject)
            .where(tProject.id.in(
                connection.selectFrom(tIssue)
                    .innerJoin(projectIssues).on(projectIssues.id.equals(tIssue.id))
                    .where(tIssue.status.equals('open'))
                    .selectOneColumn(projectIssues.projectId)
            ))
            .select({ id: tProject.id, name: tProject.name })
            .orderBy('id')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, name as name from project where id in (select project_issues.projectId as result from issue inner join (select id as id, project_id as projectId from issue where project_id = project.id) as project_issues on project_issues.id = issue.id where issue.status = ?) order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "open",
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; name: string }>>>()
        expect(result).toEqual(expected)
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MySQL 5.7 has no with, so the correlated CTE is written as a derived table that refers to the outer query, which needs MySQL 8.0.14+; MySQL 5.7 rejects it (1054).
    /*
    test('correlated-cte-in-exists-is-declared-only-inside-the-subquery', async () => {
        // The CTE holds the issues of the outer project, so its `with` goes
        // inside the parentheses of the `exists`, and only there: written at the
        // top of the statement too, it would refer to a project that isn't in its
        // scope. Projects 1, 2 and 3 have issues; project 4 has none.
        const expected = [{ id: 1 }, { id: 2 }, { id: 3 }]
        ctx.mockNext(expected)
        const connection = ctx.conn

        const projectIssues = connection
            .subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .select({ id: tIssue.id, projectId: tIssue.projectId })
            .forUseInQueryAs('project_issues')

        const result = await connection
            .selectFrom(tProject)
            .where(connection.exists(connection.selectFrom(projectIssues).selectOneColumn(projectIssues.id)))
            .select({ id: tProject.id })
            .orderBy('id')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id from project where exists(select project_issues.id as result from (select id as id, project_id as projectId from issue where project_id = project.id) as project_issues) order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ id: number }>>>()
        expect(result).toEqual(expected)
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MySQL 5.7 has no with, so the correlated CTE is written as a derived table that refers to the outer query, which needs MySQL 8.0.14+; MySQL 5.7 rejects it (1054).
    /*
    test('correlated-cte-read-by-a-value-of-the-outer-query', async () => {
        // The first issue of each project, read from a CTE that holds the
        // issues of the outer project: issues 1 and 2 are of project 1, issue 3
        // of project 2, issue 4 of project 3, and project 4 has none, so its
        // value is missing.
        const expected = [{ id: 1, firstIssue: 1 }, { id: 2, firstIssue: 3 }, { id: 3, firstIssue: 4 }, { id: 4 }]
        ctx.mockNext(expected)
        const connection = ctx.conn

        const projectIssues = connection
            .subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .select({ id: tIssue.id, projectId: tIssue.projectId })
            .forUseInQueryAs('project_issues')
        const firstIssue = connection.selectFrom(projectIssues).selectOneColumn(projectIssues.id).orderBy('result').limit(1).forUseAsInlineQueryValue()

        const result = await connection.selectFrom(tProject).select({ id: tProject.id, firstIssue }).orderBy('id').executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, (select project_issues.id as result from (select id as id, project_id as projectId from issue where project_id = project.id) as project_issues order by result limit ?) as firstIssue from project order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; firstIssue?: number }>>>()
        expect(result).toEqual(expected)
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MySQL 5.7 has no with, so the correlated CTE is written as a derived table that refers to the outer query, which needs MySQL 8.0.14+; MySQL 5.7 rejects it (1054).
    /*
    test('correlated-cte-keeps-the-optional-join-of-its-outer-table', async () => {
        // The project comes to the query by an optional left join that nothing
        // but the CTE uses: the CTE refers to it, so the join stays, with a row
        // per project. Acme Corp (org 1) has projects 1 (two issues) and 2 (one);
        // Globex Ltd (org 2) has projects 3 (one issue) and 4 (none).
        const expected = [
            { id: 1, issueCount: 2 },
            { id: 1, issueCount: 1 },
            { id: 2, issueCount: 1 },
            { id: 2, issueCount: 0 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn

        const project = tProject.forUseInLeftJoin()
        const projectIssues = connection
            .subSelectUsing(project)
            .from(tIssue)
            .where(tIssue.projectId.equals(project.id))
            .select({ id: tIssue.id })
            .forUseInQueryAs('project_issues')
        const issueCount = connection.selectFrom(projectIssues).selectCountAll().forUseAsInlineQueryValue()

        const result = await connection
            .selectFrom(tOrganization)
            .optionalLeftJoin(project)
            .on(project.organizationId.equals(tOrganization.id))
            .select({ id: tOrganization.id, issueCount })
            .orderBy('id')
            .orderBy('issueCount', 'desc')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select organization.id as id, (select count(*) as result from (select id as id from issue where project_id = project.id) as project_issues) as issueCount from organization left join project on project.organization_id = organization.id order by id, issueCount desc"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ id: number; issueCount: number }>>>()
        expect(result).toEqual(expected)
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MySQL 5.7 has no with, so the correlated CTE is written as a derived table that refers to the outer query, which needs MySQL 8.0.14+; MySQL 5.7 rejects it (1054).
    /*
    test('select-of-a-correlated-cte-refers-to-the-outer-table', async () => {
        // The select that reads the CTE is inside the query of the projects, so
        // it can refer to the project too, without declaring it again: it counts
        // the issues of the CTE whose project is the outer one. Project 1 has
        // two issues, projects 2 and 3 one each, and project 4 none.
        const expected = [
            { id: 1, issues: 2 },
            { id: 2, issues: 1 },
            { id: 3, issues: 1 },
            { id: 4, issues: 0 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn

        const projectIssues = connection
            .subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .select({ id: tIssue.id, projectId: tIssue.projectId })
            .forUseInQueryAs('project_issues')
        const issues = connection.selectFrom(projectIssues).where(projectIssues.projectId.equals(tProject.id)).selectCountAll().forUseAsInlineQueryValue()

        const result = await connection.selectFrom(tProject).select({ id: tProject.id, issues }).orderBy('id').executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, (select count(*) as result from (select id as id, project_id as projectId from issue where project_id = project.id) as project_issues where project_issues.projectId = project.id) as issues from project order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ id: number; issues: number }>>>()
        expect(result).toEqual(expected)
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MySQL 5.7 has no with, so the correlated CTE is written as a derived table that refers to the outer query, which needs MySQL 8.0.14+; MySQL 5.7 rejects it (1054).
    /*
    test('compound-whose-second-select-reads-a-correlated-cte', async () => {
        // The CTE refers to the project of the outer query, and the second
        // select of the union reads it; the first one doesn't. For each project
        // the union has the closed issue 4 and the issues of that project with
        // priority 1 (issue 2, of project 1). So project 1 counts two issues
        // and every other project one; without the reference to the project,
        // each would count two.
        const expected = [
            { id: 1, issues: 2 },
            { id: 2, issues: 1 },
            { id: 3, issues: 1 },
            { id: 4, issues: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn

        const urgentIssues = connection
            .subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id).and(tIssue.priority.equals(1)))
            .select({ id: tIssue.id })
            .forUseInQueryAs('urgent_issues')
        const closedOrUrgent = connection
            .selectFrom(tIssue)
            .where(tIssue.status.equals('closed'))
            .selectOneColumn(tIssue.id)
            .union(connection.selectFrom(urgentIssues).selectOneColumn(urgentIssues.id))
        const issues = connection.subSelectUsing(tProject).from(tIssue).where(tIssue.id.in(closedOrUrgent)).selectCountAll().forUseAsInlineQueryValue()

        const result = await connection.selectFrom(tProject).select({ id: tProject.id, issues }).orderBy('id').executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, (select count(*) as result from issue where id in (with urgent_issues as (select id as id from issue where project_id = project.id and priority = ?) select id as result from issue where status = ? union select id as result from urgent_issues)) as issues from project order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot()
        assertType<Exact<typeof result, Array<{ id: number; issues: number }>>>()
        expect(result).toEqual(expected)
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MySQL 5.7 has no with, so the correlated CTE is written as a derived table that refers to the outer query, which needs MySQL 8.0.14+; MySQL 5.7 rejects it (1054).

    //     test('copies-of-a-correlated-cte-refer-to-the-outer-table', async () => {
    //         // The alias, the left join and the customization of the CTE refer to
    //         // the project of the outer query as the CTE does, so each counts the
    //         // issues of the project: project 1 has two, projects 2 and 3 one
    //         // each, and project 4 none.
    //         const expected = [
    //             { id: 1, aliased: 2, leftJoined: 2, hinted: 2 },
    //             { id: 2, aliased: 1, leftJoined: 1, hinted: 1 },
    //             { id: 3, aliased: 1, leftJoined: 1, hinted: 1 },
    //             { id: 4, aliased: 0, leftJoined: 0, hinted: 0 },
    //         ]
    //         ctx.mockNext(expected)
    //         const connection = ctx.conn
    //
    //         const projectIssues = connection
    //             .subSelectUsing(tProject)
    //             .from(tIssue)
    //             .where(tIssue.projectId.equals(tProject.id))
    //             .select({ id: tIssue.id })
    //             .forUseInQueryAs('project_issues')
    //         const aliasedIssues = projectIssues.as('pi')
    //         const aliased = connection.selectFrom(aliasedIssues).selectCountAll().forUseAsInlineQueryValue()
    //         const leftJoinedIssues = projectIssues.forUseInLeftJoinAs('lpi')
    //         const leftJoined = connection
    //             .selectFrom(tIssue)
    //             .leftJoin(leftJoinedIssues)
    //             .on(leftJoinedIssues.id.equals(tIssue.id))
    //             .where(leftJoinedIssues.id.isNotNull())
    //             .selectCountAll()
    //             .forUseAsInlineQueryValue()
    //         const hintedIssues = connection.withSqlHint(projectIssues, 'hinted')
    //         const hinted = connection.selectFrom(hintedIssues).selectCountAll().forUseAsInlineQueryValue()
    //
    //         const result = await connection.selectFrom(tProject).select({ id: tProject.id, aliased, leftJoined, hinted }).orderBy('id').executeSelectMany()
    //
    //         expect(ctx.lastSql).toMatchInlineSnapshot(
    //             `"select id as id, (with project_issues as (select id as id from issue where project_id = project.id) select count(*) as result from project_issues as pi) as aliased, (with project_issues as (select id as id from issue where project_id = project.id) select count(*) as result from issue left join project_issues as lpi on lpi.id = issue.id where lpi.id is not null) as leftJoined, (with project_issues as (select id as id from issue where project_id = project.id) select count(*) as result from /*+ hint */ project_issues ) as hinted from project order by id"`,
    //         )
    //         expect(ctx.lastParams).toMatchInlineSnapshot()
    //         assertType<Exact<typeof result, Array<{ id: number; aliased: number; leftJoined: number; hinted: number }>>>()
    //         expect(result).toEqual(expected)
    //     })
    test('cte-only-referenced-by-a-pruned-optional-join-is-omitted-from-with', async () => {
        // A CTE used ONLY as the table of an optional join that ends up
        // pruned (nothing in the surviving query requires it) must NOT be
        // emitted in the WITH clause: withs are discovered over the
        // surviving query structure, so a dead optional join drops its
        // CTE along with the join itself (no `with`, no `left join`, and
        // the CTE's own parameter disappears too).
        ctx.mockNext([{ id: 10 }])
        const connection = ctx.conn

        const openIssues = connection
            .selectFrom(tIssue)
            .where(tIssue.status.equals('open'))
            .select({ id: tIssue.id, projectId: tIssue.projectId })
            .forUseInQueryAs('open_issues')
            .forUseInLeftJoin()

        const result = await connection
            .selectFrom(tProject)
            .optionalLeftJoin(openIssues)
            .on(openIssues.projectId.equals(tProject.id))
            .select({ id: tProject.id })
            .orderBy('id')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from project order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ id: number }>>>()
    })

    test('cte-behind-a-required-optional-join-is-emitted-in-with', async () => {
        // The counterpart: when the optional join survives because a
        // selected column references the CTE, both the join and its CTE
        // are emitted — discovery follows the surviving structure.
        ctx.mockNext([{ id: 10, openId: 1 }])
        const connection = ctx.conn

        const openIssues = connection
            .selectFrom(tIssue)
            .where(tIssue.status.equals('open'))
            .select({ id: tIssue.id, projectId: tIssue.projectId })
            .forUseInQueryAs('open_issues')
            .forUseInLeftJoin()

        const result = await connection
            .selectFrom(tProject)
            .optionalLeftJoin(openIssues)
            .on(openIssues.projectId.equals(tProject.id))
            .select({ id: tProject.id, openId: openIssues.id })
            .orderBy('id')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as id, open_issues.id as openId from project left join (select id as id, project_id as projectId from issue where status = ?) as open_issues on open_issues.projectId = project.id order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "open",
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; openId?: number }>>>()
    })
})
