// Behavioral coverage of joins: innerJoin (already in select.basic but
// repeated for depth), leftJoin, multiple-table join, and join-with-alias.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tAppUser, tIssue, tOrganization, tProject } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { sync } from '#ts-sql-query'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('inner-join-with-where', async () => {
        const expected = [
            { id: 1, projectName: 'Marketing site' },
            { id: 2, projectName: 'Marketing site' },
        ]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .innerJoin(tProject)
                .on(tProject.id.equals(tIssue.projectId))
                .where(tProject.organizationId.equals(1))
                .where(tIssue.projectId.equals(1))
                .select({
                    id: tIssue.id,
                    projectName: tProject.name,
                })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as id, project.name as projectName from issue inner join project on project.id = issue.project_id where project.organization_id = ?1 and issue.project_id = ?2 order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            1,
          ]
        `)
        assertType<
            Exact<
                typeof result,
                Array<{
                    id: number
                    projectName: string
                }>
            >
        >()
        expect(result).toEqual(expected)
    })

    test('left-join-may-be-null', async () => {
        // Issue 3 (Migrate to ESM) has assignee_id = NULL. The library
        // strips null-valued optional columns from the result object, so
        // the row comes back as `{ id: 3 }` (no `assigneeName` key) rather
        // than `{ id: 3, assigneeName: null }`.
        const expected = [{ id: 3 }]
        ctx.mockNext([{ id: 3, assigneeName: null }])
        const assignee = tAppUser.forUseInLeftJoin()
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .leftJoin(assignee)
                .on(assignee.id.equals(tIssue.assigneeId))
                .where(tIssue.assigneeId.isNull())
                .select({
                    id: tIssue.id,
                    assigneeName: assignee.fullName,
                })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as id, app_user.full_name as assigneeName from issue left join app_user on app_user.id = issue.assignee_id where issue.assignee_id is null order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<
            Exact<
                typeof result,
                Array<{
                    id: number
                    assigneeName?: string
                }>
            >
        >()
        expect(result).toEqual(expected)
    })

    test('three-table-join', async () => {
        const expected = [
            { issueId: 1, projectName: 'Marketing site', orgName: 'Acme Corp' },
            { issueId: 2, projectName: 'Marketing site', orgName: 'Acme Corp' },
            { issueId: 3, projectName: 'Internal tools', orgName: 'Acme Corp' },
            { issueId: 4, projectName: 'Public API', orgName: 'Globex Ltd' },
        ]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .innerJoin(tProject)
                .on(tProject.id.equals(tIssue.projectId))
                .innerJoin(tOrganization)
                .on(tOrganization.id.equals(tProject.organizationId))
                .select({
                    issueId: tIssue.id,
                    projectName: tProject.name,
                    orgName: tOrganization.name,
                })
                .orderBy('issueId')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as issueId, project.name as projectName, organization.name as orgName from issue inner join project on project.id = issue.project_id inner join organization on organization.id = project.organization_id order by issueId"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<
            Exact<
                typeof result,
                Array<{
                    issueId: number
                    projectName: string
                    orgName: string
                }>
            >
        >()
        expect(result).toEqual(expected)
    })

    test('join-with-alias', async () => {
        // Self-join on parent_id. No seeded issue has a parent_id, so the
        // inner join matches nothing.
        const expected: Array<{ id: number; child: string }> = []
        ctx.mockNext(expected)
        const parent = tIssue.as('parent')
        const child = tIssue.as('child')
        const result = sync(
            ctx.conn
                .selectFrom(parent)
                .innerJoin(child)
                .on(child.parentId.equals(parent.id))
                .select({
                    id: parent.id,
                    child: child.title,
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select parent.id as id, child.title as child from issue as parent inner join issue as child on child.parent_id = parent.id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<
            Exact<
                typeof result,
                Array<{
                    id: number
                    child: string
                }>
            >
        >()
        expect(result).toEqual(expected)
    })

    test('left-join-with-on-condition-built-in-a-variable', async () => {
        // The condition of the left join is built in a variable with
        // `dynamicBooleanExpressionUsing`, which receives the table of the left
        // join, and one `and`. Issue 1 is assigned to app_user 1 (Ada
        // Lovelace), so the join matches.
        const expected = { id: 1, assigneeName: 'Ada Lovelace' }
        ctx.mockNext(expected)
        const assignee = tAppUser.forUseInLeftJoin()
        let joinCondition = ctx.conn.dynamicBooleanExpressionUsing(tIssue, assignee)
        joinCondition = joinCondition.and(assignee.id.equals(tIssue.assigneeId))
        const row = sync(
            ctx.conn
                .selectFrom(tIssue)
                .leftJoin(assignee)
                .on(joinCondition)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    assigneeName: assignee.fullName,
                })
                .executeSelectOne(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as id, app_user.full_name as assigneeName from issue left join app_user on app_user.id = issue.assignee_id where issue.id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; assigneeName?: string }>>()
        expect(row).toEqual(expected)
    })
    test('left-join-with-or-in-on-condition', async () => {
        // The on of a left join with two conditions joined with `or`. The
        // second one (`assignee.id = 0`) never matches any seeded app_user, so
        // the join behaves like the plain assignee match: issue 1 is assigned
        // to app_user 1 (Ada Lovelace).
        const expected = { id: 1, assigneeName: 'Ada Lovelace' }
        ctx.mockNext(expected)
        const assignee = tAppUser.forUseInLeftJoin()
        const row = sync(
            ctx.conn
                .selectFrom(tIssue)
                .leftJoin(assignee)
                .on(assignee.id.equals(tIssue.assigneeId).or(assignee.id.equals(0)))
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    assigneeName: assignee.fullName,
                })
                .executeSelectOne(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as id, app_user.full_name as assigneeName from issue left join app_user on app_user.id = issue.assignee_id or app_user.id = ?1 where issue.id = ?2"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; assigneeName?: string }>>()
        expect(row).toEqual(expected)
    })

    test('select-cross-join-comma-from', async () => {
        // `.from(t2)` after `selectFrom(t1)` adds the second table to the
        // FROM as a comma-join (cross join), correlated by the WHERE
        // predicate. Project 1 (Marketing site) belongs to organization 1
        // (Acme Corp).
        const expected = { projectName: 'Marketing site', orgName: 'Acme Corp' }
        ctx.mockNext(expected)
        const row = sync(
            ctx.conn
                .selectFrom(tProject)
                .from(tOrganization)
                .where(tProject.organizationId.equals(tOrganization.id))
                .where(tProject.id.equals(1))
                .select({
                    projectName: tProject.name,
                    orgName: tOrganization.name,
                })
                .executeSelectOne(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.name as projectName, organization.name as orgName from project, organization where project.organization_id = organization.id and project.id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { projectName: string; orgName: string }>>()
        expect(row).toEqual(expected)
    })

    test('select-cross-join-comma-from-three-tables', async () => {
        // Two chained `.from(...)` calls after `selectFrom(t1)` — the second
        // `.from(...)` overload — add a third table to the comma-join (cross
        // join), all correlated by the WHERE predicate. project 1 (Marketing
        // site) belongs to organization 1 (Acme Corp) and owns issue 1 (Update
        // hero copy).
        const expected = { projectName: 'Marketing site', orgName: 'Acme Corp', issueTitle: 'Update hero copy' }
        ctx.mockNext(expected)
        const row = sync(
            ctx.conn
                .selectFrom(tProject)
                .from(tOrganization)
                .from(tIssue)
                .where(tProject.organizationId.equals(tOrganization.id))
                .where(tIssue.projectId.equals(tProject.id))
                .where(tProject.id.equals(1))
                .where(tIssue.id.equals(1))
                .select({
                    projectName: tProject.name,
                    orgName: tOrganization.name,
                    issueTitle: tIssue.title,
                })
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.name as projectName, organization.name as orgName, issue.title as issueTitle from project, organization, issue where project.organization_id = organization.id and issue.project_id = project.id and project.id = ?1 and issue.id = ?2"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            1,
          ]
        `)
        assertType<Exact<typeof row, { projectName: string; orgName: string; issueTitle: string }>>()
        expect(row).toEqual(expected)
    })

    test('plain-join-emits-bare-join-keyword', async () => {
        // The bare `.join(...)` fluent method (NOT `.innerJoin(...)`) emits a
        // plain ` join ` keyword — SQL's inner-join synonym. Filtered to
        // organization 1 (Acme Corp), whose projects are 1 (Marketing site)
        // and 2 (Internal tools): issues 1 and 2 belong to project 1, issue 3
        // to project 2. Issue 4 (project 3, organization 2) is excluded.
        const expected = [
            { id: 1, projectName: 'Marketing site' },
            { id: 2, projectName: 'Marketing site' },
            { id: 3, projectName: 'Internal tools' },
        ]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .join(tProject)
                .on(tProject.id.equals(tIssue.projectId))
                .where(tProject.organizationId.equals(1))
                .select({
                    id: tIssue.id,
                    projectName: tProject.name,
                })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as id, project.name as projectName from issue join project on project.id = issue.project_id where project.organization_id = ?1 order by id"`,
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
                    projectName: string
                }>
            >
        >()
        expect(result).toEqual(expected)
    })

    test('inner-join-with-repeated-on-joins-conditions-with-and', async () => {
        // Two `on` calls on the same inner join: their conditions are joined
        // with `and`. Issue 1 belongs to project 1 (Marketing site), of
        // organization 1.
        const expected = { id: 1, projectName: 'Marketing site' }
        ctx.mockNext(expected)
        const row = sync(
            ctx.conn
                .selectFrom(tIssue)
                .innerJoin(tProject)
                .on(tProject.id.equals(tIssue.projectId))
                .on(tProject.organizationId.equals(1))
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    projectName: tProject.name,
                })
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as id, project.name as projectName from issue inner join project on project.id = issue.project_id and project.organization_id = ?1 where issue.id = ?2"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; projectName: string }>>()
        expect(row).toEqual(expected)
    })

    test('inner-join-with-on-condition-built-in-a-variable-starting-with-or', async () => {
        // The condition of the inner join is built in a variable with
        // `dynamicBooleanExpressionUsing`; a first `or` on the empty condition
        // gives the bare condition. Issue 1 belongs to project 1 (Marketing site).
        const expected = { id: 1, projectName: 'Marketing site' }
        ctx.mockNext(expected)
        let joinCondition = ctx.conn.dynamicBooleanExpressionUsing(tIssue, tProject)
        joinCondition = joinCondition.or(tProject.id.equals(tIssue.projectId))
        const row = sync(
            ctx.conn
                .selectFrom(tIssue)
                .innerJoin(tProject)
                .on(joinCondition)
                .where(tIssue.id.equals(1))
                .select({ id: tIssue.id, projectName: tProject.name })
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as id, project.name as projectName from issue inner join project on project.id = issue.project_id where issue.id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; projectName: string }>>()
        expect(row).toEqual(expected)
    })

    test('optional-join-emitted-when-column-referenced', async () => {
        // The INCLUDED branch of `optionalJoin(other).on(...)` — the docs test covers
        // the elided branch (no column of `other` referenced); here a column of the
        // optionally-joined table IS selected, so the join is emitted. Issue 1 belongs
        // to project 1 (Marketing site).
        const expected = { id: 1, projectName: 'Marketing site' }
        ctx.mockNext(expected)
        const row = sync(
            ctx.conn
                .selectFrom(tIssue)
                .optionalJoin(tProject)
                .on(tProject.id.equals(tIssue.projectId))
                .where(tIssue.id.equals(1))
                .select({ id: tIssue.id, projectName: tProject.name })
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as id, project.name as projectName from issue join project on project.id = issue.project_id where issue.id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; projectName: string }>>()
        expect(row).toEqual(expected)
    })

    test('optional-join-kept-when-only-having-references-it', async () => {
        // The required-table discovery loop runs only when a query carries an
        // `optional*Join`, and it seeds the required set from the projection, the
        // WHERE, the GROUP BY, the HAVING, the non-optional joins and the
        // customization. No test in the matrix combines an optional join with a
        // HAVING, so the HAVING seeding has never run. Here `assignee` is referenced
        // ONLY from the HAVING: the projection and GROUP BY are pure `tIssue`, so if
        // HAVING stopped seeding, the LEFT JOIN would be dropped from FROM while
        // `count(app_user.id)` stayed in the HAVING (invalid SQL). Seed: issues 1, 2
        // (project 1) are assigned; issue 3 (project 2) has a NULL assignee so its
        // group counts 0 and is filtered; issue 4 (project 3) is assigned.
        const expected = [
            { projectId: 1, total: 2 },
            { projectId: 3, total: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const assignee = tAppUser.forUseInLeftJoin()

        const result = sync(
            connection
                .selectFrom(tIssue)
                .optionalLeftJoin(assignee)
                .on(assignee.id.equals(tIssue.assigneeId))
                .select({
                    projectId: tIssue.projectId,
                    total: connection.count(tIssue.id),
                })
                .groupBy('projectId')
                .having(connection.count(assignee.id).greaterThan(0))
                .orderBy('projectId')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.project_id as projectId, count(issue.id) as total from issue left join app_user on app_user.id = issue.assignee_id group by issue.project_id having count(app_user.id) > ?1 order by projectId"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
          ]
        `)
        assertType<Exact<typeof result, Array<{ projectId: number; total: number }>>>()
        expect(result).toEqual(expected)
    })

    test('optional-join-discovery-skips-a-join-with-no-on-condition', () => {
        // The discovery loop walks the NON-optional joins to seed the required set,
        // but a join never given an `on` has no condition — the walk must skip it
        // instead of dereferencing an absent value source. Only `optionalJoin`-carrying queries run the loop, so the
        // ON-less join is paired with an optional left join whose column IS projected
        // (that join must still be kept).
        //
        // The ON-less join is emitted with an always-true condition (a cross join).
        // The query is BUILT, never executed: the subject is the discovery loop's
        // emission decision. Reading `query()` / `params()` captures the emission
        // without dispatching anything. A regression that dropped the empty-`on`
        // guard would throw here instead of returning the snapshot.
        const connection = ctx.conn
        const assignee = tAppUser.forUseInLeftJoin()

        const built = connection
            .selectFrom(tIssue)
            .join(tProject)
            .optionalLeftJoin(assignee)
            .on(assignee.id.equals(tIssue.assigneeId))
            .where(tIssue.id.equals(1))
            .select({
                id: tIssue.id,
                assigneeName: assignee.fullName,
            })

        const sql = built.query()
        expect(sql).toMatchInlineSnapshot(
            `"select issue.id as id, app_user.full_name as assigneeName from issue join project on 1 left join app_user on app_user.id = issue.assignee_id where issue.id = ?1"`,
        )
        expect(built.params()).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof sql, string>>()
    })

    test('optional-join-kept-when-only-a-customize-query-fragment-references-it', async () => {
        // The last seeding source of the discovery loop: the `customizeQuery`
        // fragments. No test in the matrix combines an optional join with a
        // `customizeQuery`, so that branch has never run. `assignee` is referenced
        // ONLY from the `afterOrderByItems` fragment — the projection and WHERE are
        // pure `tIssue` — so if the customization stopped seeding, the LEFT JOIN
        // would be elided from FROM while `app_user.full_name` stayed in the ORDER BY.
        // Issues 1 and 2 are both assigned, so the join adds no rows and the
        // `orderBy('id')` primary key keeps the value deterministic.
        const expected = [{ id: 1 }, { id: 2 }]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const assignee = tAppUser.forUseInLeftJoin()

        const result = sync(
            connection
                .selectFrom(tIssue)
                .optionalLeftJoin(assignee)
                .on(assignee.id.equals(tIssue.assigneeId))
                .where(tIssue.id.in([1, 2]))
                .select({ id: tIssue.id })
                .orderBy('id')
                .customizeQuery({
                    afterOrderByItems: connection.rawFragment`${assignee.fullName} asc`,
                })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as id from issue left join app_user on app_user.id = issue.assignee_id where issue.id in (?1, ?2) order by id, app_user.full_name asc"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            2,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number }>>>()
        expect(result).toEqual(expected)
    })

    test('join-on-an-if-value-condition-without-value-emits-on-true', async () => {
        // Candidate members for project 1, optionally narrowed to one user. With no
        // user given, the `equalsIfValue` condition renders nothing and the ON is the
        // constant true: every user pairs with the project (three seeded users).
        const userFilter: number | undefined = undefined
        const expected = [
            { project: 'Marketing site', email: 'ada@acme.test' },
            { project: 'Marketing site', email: 'alan@globex.test' },
            { project: 'Marketing site', email: 'grace@acme.test' },
        ]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tProject)
                .join(tAppUser)
                .on(tAppUser.id.equalsIfValue(userFilter))
                .where(tProject.id.equals(1))
                .select({ project: tProject.name, email: tAppUser.email })
                .orderBy('email')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.name as project, app_user.email as email from project join app_user on 1 where project.id = ?1 order by email"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ project: string; email: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('join-with-an-on-condition-in-a-variable-whose-only-condition-has-no-value-emits-on-true', async () => {
        // The same candidate list with the condition of the join built in a
        // variable with `dynamicBooleanExpressionUsing`: the only condition added
        // has no value, so the condition is empty and the ON renders as true.
        const userFilter: number | undefined = undefined
        const expected = [
            { project: 'Marketing site', email: 'ada@acme.test' },
            { project: 'Marketing site', email: 'alan@globex.test' },
            { project: 'Marketing site', email: 'grace@acme.test' },
        ]
        ctx.mockNext(expected)
        let joinCondition = ctx.conn.dynamicBooleanExpressionUsing(tAppUser)
        joinCondition = joinCondition.and(tAppUser.id.equalsIfValue(userFilter))
        const rows = sync(
            ctx.conn
                .selectFrom(tProject)
                .join(tAppUser)
                .on(joinCondition)
                .where(tProject.id.equals(1))
                .select({ project: tProject.name, email: tAppUser.email })
                .orderBy('email')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.name as project, app_user.email as email from project join app_user on 1 where project.id = ?1 order by email"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ project: string; email: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('optional-join-kept-when-select-one-column-reads-it', async () => {
        // An optional join is emitted only when something reads its table. Here
        // the one column of `selectOneColumn` is the project name, so the join
        // stays, as a plain `join`. The four issues belong to projects 1, 1, 2
        // and 3; ordered by name.
        const expected = ['Internal tools', 'Marketing site', 'Marketing site', 'Public API']
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .optionalJoin(tProject)
                .on(tProject.id.equals(tIssue.projectId))
                .selectOneColumn(tProject.name)
                .orderBy('result')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select project.name as result from issue join project on project.id = issue.project_id order by result"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, string[]>>()
        expect(result).toEqual(expected)
    })

    test('optional-left-join-not-read-is-dropped-from-the-data-and-the-count-of-a-page', async () => {
        // `executeSelectPage` runs two queries: the rows and the count. The
        // optional left join of the assignee is read by nothing, so neither query
        // has it. Project 1 has issues 1 and 2: the page holds both and the count
        // is 2.
        const dataRows = [
            { id: 1, title: 'Update hero copy' },
            { id: 2, title: 'Redesign navbar' },
        ]
        ctx.mockNext(dataRows)
        ctx.mockNext(2)
        const assignee = tAppUser.forUseInLeftJoin()
        const page = sync(
            ctx.conn
                .selectFrom(tIssue)
                .optionalLeftJoin(assignee)
                .on(assignee.id.equals(tIssue.assigneeId))
                .where(tIssue.projectId.equals(1))
                .select({ id: tIssue.id, title: tIssue.title })
                .orderBy('id')
                .executeSelectPage(),
        )

        expect(ctx.history.length).toBe(2)
        expect(ctx.history[0]!.sql).toMatchInlineSnapshot(`"select id as id, title as title from issue where project_id = ?1 order by id"`)
        expect(ctx.history[0]!.params).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        expect(ctx.history[1]!.sql).toMatchInlineSnapshot(`"select count(*) from issue where project_id = ?1"`)
        expect(ctx.history[1]!.params).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof page,
                {
                    data: Array<{ id: number; title: string }>
                    count: number
                }
            >
        >()
        expect(page).toEqual({ data: dataRows, count: 2 })
    })
})
