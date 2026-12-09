// Documentation snippets for the page of the CTE and subqueries (docs/queries/cte-subqueries.md).

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tOrganization, tProject, tIssue, tAppUser } from '../../domain/connection.js'
import { ctx } from './setup.js'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('docs:cte-subqueries/subquery-and-dynamic-order-by', async () => {
        // Section "Subquery in a condition" — uses
        // `.in(connection.selectFrom(...).selectOneColumn(...))` as a
        // subquery in WHERE and `orderByFromString` for dynamic ORDER BY.
        ctx.mockNext([
            { projectId: 1, projectName: 'Marketing site', projectSlug: 'mktg-site' },
            { projectId: 2, projectName: 'Internal tools', projectSlug: 'tools' },
        ])
        const connection = ctx.conn

        // doc-start
        const orderBy = 'projectName asc nulls first, projectSlug'

        const projectsInAcme = await connection
            .selectFrom(tProject)
            .where(
                tProject.organizationId.in(connection.selectFrom(tOrganization).where(tOrganization.name.contains('Acme')).selectOneColumn(tOrganization.id)),
            )
            .select({
                projectId: tProject.id,
                projectName: tProject.name,
                projectSlug: tProject.slug,
            })
            .orderByFromString(orderBy)
            .executeSelectMany()
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as projectId, name as projectName, slug as projectSlug from project where organization_id in (select id as result from organization where name like concat('%', ?, '%')) order by projectName asc, projectSlug"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "Acme",
          ]
        `)
        assertType<
            Exact<
                typeof projectsInAcme,
                Array<{
                    projectId: number
                    projectName: string
                    projectSlug: string
                }>
            >
        >()
        expect(projectsInAcme.length).toBeGreaterThan(0)
    })

    test('docs:cte-subqueries/exists', async () => {
        // Section "Subquery checking that rows exist": projects 1, 2 and 3 have issues.
        const expected = [
            { id: 1, name: 'Marketing site' },
            { id: 2, name: 'Internal tools' },
            { id: 3, name: 'Public API' },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn

        // doc-start
        const projectsWithIssues = await connection
            .selectFrom(tProject)
            .where(connection.exists(connection.subSelectUsing(tProject).from(tIssue).where(tIssue.projectId.equals(tProject.id)).selectOneColumn(tIssue.id)))
            .select({
                id: tProject.id,
                name: tProject.name,
            })
            .orderBy('id')
            .executeSelectMany()
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, name as name from project where exists(select id as result from issue where project_id = project.id) order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<
            Exact<
                typeof projectsWithIssues,
                Array<{
                    id: number
                    name: string
                }>
            >
        >()
        expect(projectsWithIssues).toEqual(expected)
    })

    test('docs:cte-subqueries/same-table-in-the-subquery', async () => {
        // Section "Inline subquery referencing outer query": issues 1 and 2 share a
        // project; issues 3 and 4 are alone in theirs.
        const expected = [
            { id: 1, otherIssuesOfTheProject: 1 },
            { id: 2, otherIssuesOfTheProject: 1 },
            { id: 3, otherIssuesOfTheProject: 0 },
            { id: 4, otherIssuesOfTheProject: 0 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn

        // doc-start
        const otherIssue = tIssue.as('otherIssue')

        const issuesWithOthersOfTheProject = await connection
            .selectFrom(tIssue)
            .select({
                id: tIssue.id,
                otherIssuesOfTheProject: connection
                    .subSelectUsing(tIssue)
                    .from(otherIssue)
                    .where(otherIssue.projectId.equals(tIssue.projectId))
                    .where(otherIssue.id.notEquals(tIssue.id))
                    .selectCountAll()
                    .forUseAsInlineQueryValue(),
            })
            .orderBy('id')
            .executeSelectMany()
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, (select count(*) as result from issue as otherIssue where otherIssue.project_id = issue.project_id and otherIssue.id <> issue.id) as otherIssuesOfTheProject from issue order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<
            Exact<
                typeof issuesWithOthersOfTheProject,
                Array<{
                    id: number
                    otherIssuesOfTheProject: number
                }>
            >
        >()
        expect(issuesWithOthersOfTheProject).toEqual(expected)
    })

    test('docs:cte-subqueries/inline-subquery-as-value', async () => {
        // Section "Inline subquery as value" — `.forUseAsInlineQueryValue()`
        // promotes a single-column select into a value usable in another
        // query.
        const expected = [
            { id: 1, name: 'Marketing site' },
            { id: 2, name: 'Internal tools' },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn

        // doc-start
        const acmeOrgId = connection
            .selectFrom(tOrganization)
            .where(tOrganization.name.equals('Acme Corp'))
            .selectOneColumn(tOrganization.id)
            .forUseAsInlineQueryValue()

        const acmeProjects = await connection
            .selectFrom(tProject)
            .where(tProject.organizationId.equals(acmeOrgId))
            .select({
                id: tProject.id,
                name: tProject.name,
            })
            .orderBy('id')
            .executeSelectMany()
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, name as name from project where organization_id = (select id as result from organization where name = ?) order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "Acme Corp",
          ]
        `)
        assertType<Exact<typeof acmeProjects, Array<{ id: number; name: string }>>>()
        expect(acmeProjects).toEqual(expected)
    })

    test('docs:cte-subqueries/inline-subquery-referencing-outer', async () => {
        // Section "Inline subquery referencing outer query" — `subSelectUsing`
        // takes the outer tables and produces a correlated subquery, then
        // `forUseAsInlineQueryValue` exposes the resulting scalar.
        const expected = [
            { id: 1, name: 'Acme Corp', projectCount: 2 },
            { id: 2, name: 'Globex Ltd', projectCount: 2 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn

        // doc-start
        const projectCount = connection
            .subSelectUsing(tOrganization)
            .from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .selectCountAll()
            .forUseAsInlineQueryValue()

        const organizationsWithProjectCount = await connection
            .selectFrom(tOrganization)
            .select({
                id: tOrganization.id,
                name: tOrganization.name,
                projectCount: projectCount,
            })
            .orderBy('id')
            .executeSelectMany()
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, name as name, (select count(*) as result from project where organization_id = organization.id) as projectCount from organization order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<
            Exact<
                typeof organizationsWithProjectCount,
                Array<{
                    id: number
                    name: string
                    projectCount: number
                }>
            >
        >()
        expect(organizationsWithProjectCount).toEqual(expected)
    })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('docs:cte-subqueries/inline-subquery-distinct', async () => {
        ctx.mockNext([
            { id: 1, name: 'Acme Corp',  projectNames: JSON.stringify(['Marketing site', 'Internal tools']) },
            { id: 2, name: 'Globex Ltd', projectNames: JSON.stringify(['Public API', 'Legacy app']) },
        ])
        const connection = ctx.conn

        // doc-start
        const namesOfTheProjects = connection
            .subSelectDistinctUsing(tOrganization)
            .from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .selectOneColumn(tProject.name)
            .forUseAsInlineAggregatedArrayValue()

        const organizationsWithTheNamesOfTheirProjects = await connection.selectFrom(tOrganization)
            .select({
                id:           tOrganization.id,
                name:         tOrganization.name,
                projectNames: namesOfTheProjects,
            })
            .executeSelectMany()
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, \`name\` as \`name\`, cast((select json_arrayagg(a_1_.result) from (select distinct \`name\` as result from project where organization_id = \`organization\`.id) as a_1_) as char) as projectNames from \`organization\`"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof organizationsWithTheNamesOfTheirProjects, Array<{
            id:           number
            name:         string
            projectNames: string[]
        }>>>()
        // Neither the rows nor the aggregated array have an order by.
        const sorted = organizationsWithTheNamesOfTheirProjects
            .map((row) => ({ ...row, projectNames: [...row.projectNames].sort() }))
            .sort((a, b) => a.id - b.id)
        expect(sorted).toEqual([
            { id: 1, name: 'Acme Corp',  projectNames: ['Internal tools', 'Marketing site'] },
            { id: 2, name: 'Globex Ltd', projectNames: ['Legacy app', 'Public API'] },
        ])
    })
    */

    test('docs:cte-subqueries/with-clause', async () => {
        // Section "Using a select as a view in another select query (SQL
        // with clause)" — `forUseInQueryAs` returns a view-like
        // representation that emits a top-level WITH clause.
        const expected = [{ acmeOrgId: 1, acmeOrgName: 'Acme Corp', acmeProjectCount: 2 }]
        ctx.mockNext(expected)
        const connection = ctx.conn

        // doc-start
        const projectCountPerOrgWith = connection
            .selectFrom(tOrganization)
            .innerJoin(tProject)
            .on(tProject.organizationId.equals(tOrganization.id))
            .select({
                organizationId: tOrganization.id,
                organizationName: tOrganization.name,
                projectCount: connection.count(tProject.id),
            })
            .groupBy('organizationId', 'organizationName')
            .forUseInQueryAs('projectCountPerOrg')

        const acmeOrganizations = await connection
            .selectFrom(projectCountPerOrgWith)
            .where(projectCountPerOrgWith.organizationName.containsInsensitive('Acme'))
            .select({
                acmeOrgId: projectCountPerOrgWith.organizationId,
                acmeOrgName: projectCountPerOrgWith.organizationName,
                acmeProjectCount: projectCountPerOrgWith.projectCount,
            })
            .executeSelectMany()
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select projectCountPerOrg.organizationId as acmeOrgId, projectCountPerOrg.organizationName as acmeOrgName, projectCountPerOrg.projectCount as acmeProjectCount from (select organization.id as organizationId, organization.name as organizationName, count(project.id) as projectCount from organization inner join project on project.organization_id = organization.id group by organization.id, organization.name) as projectCountPerOrg where lower(projectCountPerOrg.organizationName) like concat('%', lower(?), '%')"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "Acme",
          ]
        `)
        assertType<
            Exact<
                typeof acmeOrganizations,
                Array<{
                    acmeOrgId: number
                    acmeOrgName: string
                    acmeProjectCount: number
                }>
            >
        >()
        expect(acmeOrganizations).toEqual(expected)
    })

    test('docs:cte-subqueries/with-nested-object', async () => {
        // Section "The columns of the view": a nested object keeps its shape in the view.
        const raw = [
            { id: 1, 'organization.id': 1, 'organization.name': 'Acme Corp' },
            { id: 2, 'organization.id': 1, 'organization.name': 'Acme Corp' },
        ]
        const expected = [
            { id: 1, organization: { id: 1, name: 'Acme Corp' } },
            { id: 2, organization: { id: 1, name: 'Acme Corp' } },
        ]
        ctx.mockNext(raw)
        const connection = ctx.conn

        // doc-start
        const projectWithOrganization = connection
            .selectFrom(tProject)
            .innerJoin(tOrganization)
            .on(tOrganization.id.equals(tProject.organizationId))
            .select({
                id: tProject.id,
                organization: {
                    id: tOrganization.id,
                    name: tOrganization.name,
                },
            })
            .forUseInQueryAs('projectWithOrganization')

        const projectsOfAcme = await connection
            .selectFrom(projectWithOrganization)
            .where(projectWithOrganization.organization.name.contains('Acme'))
            .select({
                id: projectWithOrganization.id,
                organization: projectWithOrganization.organization,
            })
            .orderBy('id')
            .executeSelectMany()
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select projectWithOrganization.id as id, projectWithOrganization.\`organization.id\` as \`organization.id\`, projectWithOrganization.\`organization.name\` as \`organization.name\` from (select project.id as id, organization.id as \`organization.id\`, organization.name as \`organization.name\` from project inner join organization on organization.id = project.organization_id) as projectWithOrganization where projectWithOrganization.\`organization.name\` like concat('%', ?, '%') order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "Acme",
          ]
        `)
        assertType<
            Exact<
                typeof projectsOfAcme,
                Array<{
                    id: number
                    organization: { id: number; name: string }
                }>
            >
        >()
        expect(projectsOfAcme).toEqual(expected)
    })

    test('docs:cte-subqueries/with-left-join-objects', async () => {
        // Section "Left joins and objects in the view": the assignee of an issue comes from a left join inside the
        // view (the favourite customer of a company in the page). Issue 3 has no assignee: `assignee` is absent and
        // `card` is there without the name of the assignee.
        const raw = [
            {
                id: 1,
                'assignee.id': 1,
                'assignee.fullName': 'Ada Lovelace',
                'assignee.email': 'ada@acme.test',
                'card.title': 'Update hero copy',
                'card.assigneeName': 'Ada Lovelace',
            },
            {
                id: 2,
                'assignee.id': 2,
                'assignee.fullName': 'Grace Hopper',
                'assignee.email': 'grace@acme.test',
                'card.title': 'Redesign navbar',
                'card.assigneeName': 'Grace Hopper',
            },
            { id: 3, 'assignee.id': null, 'assignee.fullName': null, 'assignee.email': null, 'card.title': 'Migrate to ESM', 'card.assigneeName': null },
            {
                id: 4,
                'assignee.id': 3,
                'assignee.fullName': 'Alan Turing',
                'assignee.email': 'alan@globex.test',
                'card.title': 'Document /v2/users',
                'card.assigneeName': 'Alan Turing',
            },
        ]
        const expected = [
            { id: 1, assignee: { id: 1, fullName: 'Ada Lovelace', email: 'ada@acme.test' }, card: { title: 'Update hero copy', assigneeName: 'Ada Lovelace' } },
            {
                id: 2,
                assignee: { id: 2, fullName: 'Grace Hopper', email: 'grace@acme.test' },
                card: { title: 'Redesign navbar', assigneeName: 'Grace Hopper' },
            },
            { id: 3, card: { title: 'Migrate to ESM' } },
            {
                id: 4,
                assignee: { id: 3, fullName: 'Alan Turing', email: 'alan@globex.test' },
                card: { title: 'Document /v2/users', assigneeName: 'Alan Turing' },
            },
        ]
        ctx.mockNext(raw)
        const connection = ctx.conn

        // doc-start
        const assignee = tAppUser.forUseInLeftJoinAs('assignee')

        const issueWithAssignee = connection
            .selectFrom(tIssue)
            .leftJoin(assignee)
            .on(assignee.id.equals(tIssue.assigneeId))
            .select({
                id: tIssue.id,
                title: tIssue.title,
                assignee: {
                    id: assignee.id,
                    fullName: assignee.fullName,
                    email: assignee.email,
                },
            })
            .forUseInQueryAs('issueWithAssignee')

        const issues = await connection
            .selectFrom(issueWithAssignee)
            .select({
                id: issueWithAssignee.id,
                assignee: issueWithAssignee.assignee,
                card: {
                    title: issueWithAssignee.title,
                    assigneeName: issueWithAssignee.assignee.fullName,
                },
            })
            .orderBy('id')
            .executeSelectMany()
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issueWithAssignee.id as id, issueWithAssignee.\`assignee.id\` as \`assignee.id\`, issueWithAssignee.\`assignee.fullName\` as \`assignee.fullName\`, issueWithAssignee.\`assignee.email\` as \`assignee.email\`, issueWithAssignee.title as \`card.title\`, issueWithAssignee.\`assignee.fullName\` as \`card.assigneeName\` from (select issue.id as id, issue.title as title, assignee.id as \`assignee.id\`, assignee.full_name as \`assignee.fullName\`, assignee.email as \`assignee.email\` from issue left join app_user as assignee on assignee.id = issue.assignee_id) as issueWithAssignee order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<
            Exact<
                typeof issues,
                Array<{
                    id: number
                    assignee?: { id: number; fullName: string; email: string }
                    card: { title: string; assigneeName?: string }
                }>
            >
        >()
        expect(issues).toEqual(expected)
    })

    test('docs:cte-subqueries/with-left-join', async () => {
        // Section "Left join with a view": project 4 has no issues, so the left join
        // gives it no count.
        const expected = [
            { id: 1, name: 'Marketing site', issueCount: 2 },
            { id: 2, name: 'Internal tools', issueCount: 1 },
            { id: 3, name: 'Public API', issueCount: 1 },
            { id: 4, name: 'Legacy app', issueCount: 0 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn

        // doc-start
        const issueCountPerProject = connection
            .selectFrom(tIssue)
            .select({
                projectId: tIssue.projectId,
                issueCount: connection.count(tIssue.id),
            })
            .groupBy('projectId')
            .forUseInQueryAs('issueCountPerProject')
            .forUseInLeftJoin()

        const projectsWithIssueCount = await connection
            .selectFrom(tProject)
            .leftJoin(issueCountPerProject)
            .on(issueCountPerProject.projectId.equals(tProject.id))
            .select({
                id: tProject.id,
                name: tProject.name,
                issueCount: issueCountPerProject.issueCount.valueWhenNull(0),
            })
            .orderBy('id')
            .executeSelectMany()
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as id, project.name as name, ifnull(issueCountPerProject.issueCount, ?) as issueCount from project left join (select project_id as projectId, count(id) as issueCount from issue group by project_id) as issueCountPerProject on issueCountPerProject.projectId = project.id order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
          ]
        `)
        assertType<
            Exact<
                typeof projectsWithIssueCount,
                Array<{
                    id: number
                    name: string
                    issueCount: number
                }>
            >
        >()
        expect(projectsWithIssueCount).toEqual(expected)
    })

    test('docs:cte-subqueries/with-used-twice', async () => {
        // Section "Using a view more than once": each organization has two projects.
        const expected = [
            { projectId: 1, otherProjectId: 2 },
            { projectId: 3, otherProjectId: 4 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn

        // doc-start
        const projectOfOrganization = connection
            .selectFrom(tProject)
            .select({
                id: tProject.id,
                organizationId: tProject.organizationId,
            })
            .forUseInQueryAs('projectOfOrganization')

        const otherProjectOfOrganization = projectOfOrganization.as('otherProjectOfOrganization')

        const pairsOfProjects = await connection
            .selectFrom(projectOfOrganization)
            .innerJoin(otherProjectOfOrganization)
            .on(otherProjectOfOrganization.organizationId.equals(projectOfOrganization.organizationId))
            .on(otherProjectOfOrganization.id.greaterThan(projectOfOrganization.id))
            .select({
                projectId: projectOfOrganization.id,
                otherProjectId: otherProjectOfOrganization.id,
            })
            .orderBy('projectId')
            .executeSelectMany()
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select projectOfOrganization.id as projectId, otherProjectOfOrganization.id as otherProjectId from (select id as id, organization_id as organizationId from project) as projectOfOrganization inner join (select id as id, organization_id as organizationId from project) as otherProjectOfOrganization on otherProjectOfOrganization.organizationId = projectOfOrganization.organizationId and otherProjectOfOrganization.id > projectOfOrganization.id order by projectId"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<
            Exact<
                typeof pairsOfProjects,
                Array<{
                    projectId: number
                    otherProjectId: number
                }>
            >
        >()
        expect(pairsOfProjects).toEqual(expected)
    })

    test('docs:cte-subqueries/with-reads-another-with', async () => {
        // Section "A view that reads from another view": both organizations have two projects.
        const expected = [{ organizationId: 1 }, { organizationId: 2 }]
        ctx.mockNext(expected)
        const connection = ctx.conn

        // doc-start
        const projectCountPerOrganization = connection
            .selectFrom(tProject)
            .select({
                organizationId: tProject.organizationId,
                projectCount: connection.count(tProject.id),
            })
            .groupBy('organizationId')
            .forUseInQueryAs('projectCountPerOrganization')

        const bigOrganization = connection
            .selectFrom(projectCountPerOrganization)
            .where(projectCountPerOrganization.projectCount.greaterOrEqual(2))
            .select({
                organizationId: projectCountPerOrganization.organizationId,
            })
            .forUseInQueryAs('bigOrganization')

        const bigOrganizations = await connection
            .selectFrom(bigOrganization)
            .select({
                organizationId: bigOrganization.organizationId,
            })
            .orderBy('organizationId')
            .executeSelectMany()
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select bigOrganization.organizationId as organizationId from (select projectCountPerOrganization.organizationId as organizationId from (select organization_id as organizationId, count(id) as projectCount from project group by organization_id) as projectCountPerOrganization where projectCountPerOrganization.projectCount >= ?) as bigOrganization order by organizationId"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        assertType<Exact<typeof bigOrganizations, Array<{ organizationId: number }>>>()
        expect(bigOrganizations).toEqual(expected)
    })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MySQL 5.7 has no with, so the correlated CTE is written as a derived table that refers to the outer query, which needs MySQL 8.0.14+; MySQL 5.7 rejects it (1054).
    /*
    test('docs:cte-subqueries/with-refers-to-the-outer-query', async () => {
        // Section "A view that refers to the outer query": the view holds the
        // issues of the outer project; the select that reads it also names the
        // project. Project 1 has two issues, projects 2 and 3 one each, project 4
        // none (and so no first issue).
        const expected = [
            { id: 1, name: 'Marketing site', issueCount: 2, firstIssueTitle: 'Update hero copy' },
            { id: 2, name: 'Internal tools', issueCount: 1, firstIssueTitle: 'Migrate to ESM' },
            { id: 3, name: 'Public API', issueCount: 1, firstIssueTitle: 'Document /v2/users' },
            { id: 4, name: 'Legacy app', issueCount: 0 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn

        // doc-start
        const issuesOfTheProject = connection
            .subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .select({
                projectId: tIssue.projectId,
                number: tIssue.number,
                title: tIssue.title,
            })
            .forUseInQueryAs('issuesOfTheProject')

        const projects = await connection
            .selectFrom(tProject)
            .select({
                id: tProject.id,
                name: tProject.name,
                issueCount: connection.selectFrom(issuesOfTheProject).selectCountAll().forUseAsInlineQueryValue(),
                firstIssueTitle: connection
                    .selectFrom(issuesOfTheProject)
                    .where(issuesOfTheProject.projectId.equals(tProject.id))
                    .where(issuesOfTheProject.number.equals(1))
                    .selectOneColumn(issuesOfTheProject.title)
                    .forUseAsInlineQueryValue(),
            })
            .orderBy('id')
            .executeSelectMany()
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, name as name, (select count(*) as result from (select project_id as projectId, number as number, title as title from issue where project_id = project.id) as issuesOfTheProject) as issueCount, (select issuesOfTheProject.title as result from (select project_id as projectId, number as number, title as title from issue where project_id = project.id) as issuesOfTheProject where issuesOfTheProject.projectId = project.id and issuesOfTheProject.number = ?) as firstIssueTitle from project order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof projects, Array<{ id: number; name: string; issueCount: number; firstIssueTitle?: string }>>>()
        expect(projects).toEqual(expected)
    })
    */
})
