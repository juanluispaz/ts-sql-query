// `groupBy('<alias>')` groups by a selected column without writing its
// expression again. When the expression carries a parameter (`priority + 1`),
// the grouping must still be the same expression the select list computes.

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

    test('group-by-alias-of-an-expression-with-a-parameter', async () => {
        // Priorities 2, 1, 3, 2 shifted by one: level 2 has one issue, level 3
        // two, level 4 one.
        const expected = [
            { level: 2, issues: 1 },
            { level: 3, issues: 2 },
            { level: 4, issues: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    level: tIssue.priority.add(1),
                    issues: connection.countAll(),
                })
                .groupBy('level')
                .orderBy('level')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select priority + ?1 as level, count(*) as issues from issue group by priority + ?1 order by level"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ level: number; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('group-by-alias-of-an-expression-with-a-parameter-and-a-plain-column', async () => {
        // Per project, the issues of each shifted priority: project 1 has
        // priorities 2 and 1, project 2 has 3, project 3 has 2.
        const expected = [
            { projectId: 1, level: 2, issues: 1 },
            { projectId: 1, level: 3, issues: 1 },
            { projectId: 2, level: 4, issues: 1 },
            { projectId: 3, level: 3, issues: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    projectId: tIssue.projectId,
                    level: tIssue.priority.add(1),
                    issues: connection.countAll(),
                })
                .groupBy('projectId', 'level')
                .orderBy('projectId')
                .orderBy('level')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project_id as projectId, priority + ?1 as level, count(*) as issues from issue group by project_id, priority + ?1 order by projectId, level"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ projectId: number; level: number; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('group-by-alias-named-like-a-column-groups-by-the-expression', async () => {
        // The alias is also the name of a column of the table (`priority`): the
        // grouping is still the selected expression, priority modulo 2 —
        // priorities 2 and 2 give 0, priorities 1 and 3 give 1.
        const expected = [
            { priority: 0, issues: 2 },
            { priority: 1, issues: 2 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    priority: tIssue.priority.modulo(2),
                    issues: connection.countAll(),
                })
                .groupBy('priority')
                .orderBy('priority')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select priority % ?1 as priority, count(*) as issues from issue group by priority % ?1 order by priority"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ priority: number; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('group-by-alias-of-an-expression-with-a-parameter-and-a-where-parameter', async () => {
        // The where carries its own parameter between the select list and the group
        // by. Issues 2, 3 and 4 have priorities 1, 3 and 2: shifted by ten, one issue
        // per level.
        const expected = [
            { level: 11, issues: 1 },
            { level: 12, issues: 1 },
            { level: 13, issues: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .where(tIssue.id.greaterThan(1))
                .select({
                    level: tIssue.priority.add(10),
                    issues: connection.countAll(),
                })
                .groupBy('level')
                .orderBy('level')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select priority + ?1 as level, count(*) as issues from issue where id > ?2 group by priority + ?1 order by level"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            10,
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ level: number; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-column-of-the-select-in-a-fragment', async () => {
        // Priorities 2, 1, 3, 2 shifted by ten, taken from the columns of the select and doubled inside a fragment of
        // the having: 24 and 26 are greater than 23, 22 isn't
        const expected = [
            { level: 12, issues: 2 },
            { level: 13, issues: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    level: tIssue.priority.add(10),
                    issues: connection.countAll(),
                })
                .groupBy('level')
                .having((columns) => connection.fragmentWithType('int', 'required').sql`(${columns.level}) * 2`.greaterThan(23))
                .orderBy('level')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select priority + ?1 as level, count(*) as issues from issue group by priority + ?1 having (((priority + ?1)) * 2) > ?2 order by level"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            10,
            23,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ level: number; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-count-of-the-select-in-a-fragment', async () => {
        // The issues of each priority, taken from the columns of the select inside a boolean fragment of the having:
        // only priority 2 has more than one
        const expected = [{ priority: 2, issues: 2 }]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    priority: tIssue.priority,
                    issues: connection.countAll(),
                })
                .groupBy('priority')
                .having((columns) => connection.fragmentWithType('boolean', 'required').sql`${columns.issues} > 1`)
                .orderBy('priority')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select priority as priority, count(*) as issues from issue group by priority having count(*) > 1 order by priority"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ priority: number; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('group-by-an-expression-with-a-parameter-given-again', async () => {
        // Priorities 2, 1, 3, 2 shifted by ten, the same expression given again to the group by and the order by, and to
        // the having through its column: level 11 has one issue, level 12 two, level 13 one
        const expected = [
            { level: 11, issues: 1 },
            { level: 12, issues: 2 },
            { level: 13, issues: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const level = tIssue.priority.add(10)
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    level,
                    issues: connection.countAll(),
                })
                .groupBy(level)
                .having((columns) => columns.level.lessThan(100))
                .orderBy(level)
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select priority + ?1 as level, count(*) as issues from issue group by priority + ?1 having (priority + ?1) < ?2 order by level"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            10,
            100,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ level: number; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-column-of-the-select-in-an-aggregate', async () => {
        // The title of each issue under the name of the column status, its greatest value compared inside the having:
        // only the titles Document /v2/users and Migrate to ESM sort before N (the statuses would keep the issues 2
        // and 4 instead)
        const expected = [
            { status: 'Document /v2/users', issues: 1 },
            { status: 'Migrate to ESM', issues: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.title,
                    issues: connection.countAll(),
                })
                .groupBy('status')
                .having((columns) => connection.max(columns.status).lessThan('N'))
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select title as status, count(*) as issues from issue group by title having max(title) < ?1 order by status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "N",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ status: string; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-column-of-the-select-with-a-parameter-in-an-aggregate', async () => {
        // Priorities 2, 1, 3, 2 shifted by ten under the name of the column priority, taken from the columns of the
        // select, multiplied by the numbers 1, 2, 1, 1 and summed per group: 22, 24 and 13 are all greater than 12 (the
        // column priority would give 2, 4 and 3)
        const expected = [
            { priority: 11, issues: 1 },
            { priority: 12, issues: 2 },
            { priority: 13, issues: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    priority: tIssue.priority.add(10),
                    issues: connection.countAll(),
                })
                .groupBy('priority')
                .having((columns) => connection.sum(columns.priority.multiply(tIssue.number)).greaterThan(12))
                .orderBy('priority')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select priority + ?1 as priority, count(*) as issues from issue group by priority + ?1 having sum((priority + ?1) * number) > ?2 order by priority"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            10,
            12,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ priority: number; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-column-of-the-select-named-like-a-grouped-optional-column', async () => {
        // The title under the name of the column priority, which is grouped too (as an optional value, with another
        // name): the having compares the title, so the issue Migrate to ESM is left out (no priority is that text)
        const expected = [
            { priority: 'Document /v2/users', level: 2 },
            { priority: 'Redesign navbar', level: 1 },
            { priority: 'Update hero copy', level: 2 },
        ]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .select({
                    priority: tIssue.title,
                    level: tIssue.priority.asOptional(),
                })
                .groupBy('priority', 'level')
                .having((columns) => columns.priority.notEquals('Migrate to ESM'))
                .orderBy('priority')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select title as priority, priority as level from issue group by title, priority having title <> ?1 order by priority"`,
        )
        expect(ctx.lastParams).toEqual(['Migrate to ESM'])
        assertType<Exact<typeof rows, Array<{ priority: string; level?: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-column-of-the-select-in-an-aggregate-fragment', async () => {
        // The title under the name of the column status, inside an aggregate written as a fragment: only the titles
        // Document /v2/users and Migrate to ESM sort before N (the statuses would keep the issues 2 and 4 instead)
        const expected = [
            { status: 'Document /v2/users', issues: 1 },
            { status: 'Migrate to ESM', issues: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.title,
                    issues: connection.countAll(),
                })
                .groupBy('status')
                .having((columns) => connection.aggregateFragmentWithType('string', 'required').sql`max(${columns.status})`.lessThan('N'))
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select title as status, count(*) as issues from issue group by title having (max(title)) < ?1 order by status"`,
        )
        expect(ctx.lastParams).toEqual(['N'])
        assertType<Exact<typeof rows, Array<{ status: string; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('group-by-an-expression-with-a-parameter-ordered-with-nulls-first', async () => {
        // Priorities 2, 1, 3, 2 shifted by ten, the same expression given to the group by and to the order by with
        // nulls first: none is null, the highest level comes first
        const expected = [
            { level: 13, issues: 1 },
            { level: 12, issues: 2 },
            { level: 11, issues: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const level = tIssue.priority.add(10)
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    level,
                    issues: connection.countAll(),
                })
                .groupBy(level)
                .orderBy(level, 'desc nulls first')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select priority + ?1 as level, count(*) as issues from issue group by priority + ?1 order by priority + ?1 is not null, level desc"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            10,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ level: number; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('group-by-a-select-that-refers-to-the-outer-query-ordered-insensitive', async () => {
        // The name of the project of each issue, grouped by the select and ordered by it without regard to case:
        // Internal tools (issue 3), Marketing site (issues 1 and 2), Public API (issue 4)
        const expected = [
            { projectName: 'Internal tools', issues: 1 },
            { projectName: 'Marketing site', issues: 2 },
            { projectName: 'Public API', issues: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const projectName = connection
            .subSelectUsing(tIssue)
            .from(tProject)
            .where(tProject.id.equals(tIssue.projectId))
            .selectOneColumn(tProject.name)
            .forUseAsInlineQueryValue()
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    projectName,
                    issues: connection.countAll(),
                })
                .groupBy(projectName)
                .orderBy(projectName, 'asc insensitive')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select (select name as result from project where id = issue.project_id) as projectName, count(*) as issues from issue group by (select name as result from project where id = issue.project_id) order by lower((select name as result from project where id = issue.project_id)) asc"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ projectName?: string; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('group-by-a-select-that-refers-to-the-outer-query-with-a-name-of-the-library', async () => {
        // The name of the project of each issue, from a compound whose order is written over a select with a name of the
        // library: the term of the group by is the same expression as the column of the select, with the same name
        const expected = [
            { projectName: 'Internal tools', issues: 1 },
            { projectName: 'Marketing site', issues: 2 },
            { projectName: 'Public API', issues: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const nameOfTheProject = connection.subSelectUsing(tIssue).from(tProject).where(tProject.id.equals(tIssue.projectId)).selectOneColumn(tProject.name)
        const projectName = nameOfTheProject.union(nameOfTheProject).orderBy('result', 'asc insensitive').forUseAsInlineQueryValue()
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    projectName,
                    issues: connection.countAll(),
                })
                .groupBy(projectName)
                .orderBy('projectName')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select (select * from (select name as result from project where id = issue.project_id union select name as result from project where id = issue.project_id) as _sorted_1_ order by lower(result) asc) as projectName, count(*) as issues from issue group by (select * from (select name as result from project where id = issue.project_id union select name as result from project where id = issue.project_id) as _sorted_1_ order by lower(result) asc) order by projectName"`,
        )
        expect(ctx.lastParams).toEqual([])
        assertType<Exact<typeof rows, Array<{ projectName?: string; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('group-by-a-select-that-refers-to-the-outer-query-used-in-a-fragment', async () => {
        // The organization of the project of each issue, 1 (issues 1, 2 and 3) and 2 (issue 4), multiplied by ten in a
        // fragment, where it is a number and not a condition
        const expected = [
            { organization: 10, issues: 3 },
            { organization: 20, issues: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const organizationId = connection
            .subSelectUsing(tIssue)
            .from(tProject)
            .where(tProject.id.equals(tIssue.projectId))
            .selectOneColumn(tProject.organizationId)
            .forUseAsInlineQueryValue()
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    organization: connection.fragmentWithType('int', 'optional').sql`${organizationId} * 10`,
                    issues: connection.countAll(),
                })
                .groupBy(organizationId)
                .orderBy('organization')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select (select organization_id as result from project where id = issue.project_id) * 10 as organization, count(*) as issues from issue group by (select organization_id as result from project where id = issue.project_id) order by organization"`,
        )
        expect(ctx.lastParams).toEqual([])
        assertType<Exact<typeof rows, Array<{ organization?: number; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('group-by-a-select-used-in-a-select-that-reads-the-same-table', async () => {
        // The organization of the project of each issue: 1 (issues 1, 2 and 3) and 2 (issue 4). Inside the select of
        // the having, which reads the issues too, it is the one of its issue, so the select gives 1, 2 and 3 for every
        // group: the 3 issues of one and the 1 of the other are among them (with the organization of the group, the
        // select would give nothing for the second one)
        const expected = [
            { organizationId: 1, issues: 3 },
            { organizationId: 2, issues: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const organizationId = connection
            .subSelectUsing(tIssue)
            .from(tProject)
            .where(tProject.id.equals(tIssue.projectId))
            .selectOneColumn(tProject.organizationId)
            .forUseAsInlineQueryValue()
        const issuesOfTheFirst = connection.selectFrom(tIssue).where(organizationId.equals(1)).selectOneColumn(tIssue.id)
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    organizationId,
                    issues: connection.countAll(),
                })
                .groupBy(organizationId)
                .having(connection.countAll().in(issuesOfTheFirst))
                .orderBy('organizationId')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select (select organization_id as result from project where id = issue.project_id) as organizationId, count(*) as issues from issue group by (select organization_id as result from project where id = issue.project_id) having count(*) in (select id as result from issue where (select organization_id as result from project where id = issue.project_id) = ?1) order by organizationId"`,
        )
        expect(ctx.lastParams).toEqual([1])
        assertType<Exact<typeof rows, Array<{ organizationId?: number; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('group-by-an-expression-ordered-insensitive', async () => {
        // The issues of each status in upper case, ordered by it without the case
        const expected = [
            { status: 'CLOSED', issues: 1 },
            { status: 'IN_PROGRESS', issues: 1 },
            { status: 'OPEN', issues: 2 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status.toUpperCase(),
                    issues: connection.countAll(),
                })
                .groupBy('status')
                .orderBy('status', 'insensitive')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select upper(status) as status, count(*) as issues from issue group by upper(status) order by lower(upper(status))"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ status: string; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('group-by-an-optional-expression-ordered-with-nulls-last', async () => {
        // The issues of each body in upper case, the issues without a body last
        const expected = [{ body: 'SEE ADR-014', issues: 1 }, { body: 'USE NEW TOKENS', issues: 1 }, { issues: 2 }]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    body: tIssue.body.toUpperCase(),
                    issues: connection.countAll(),
                })
                .groupBy('body')
                .orderBy('body', 'asc nulls last')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select upper(body) as body, count(*) as issues from issue group by upper(body) order by upper(body) is null, body asc"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ body?: string; issues: number }>>>()
        expect(rows).toEqual(expected)
    })
})
