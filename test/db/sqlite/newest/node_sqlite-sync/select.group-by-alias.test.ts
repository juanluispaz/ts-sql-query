// `groupBy('<alias>')` groups by a selected column without writing its
// expression again. When the expression carries a parameter (`priority + 1`),
// the grouping must still be the same expression the select list computes.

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

    test('group-by-alias-of-a-constant-and-a-column', async () => {
        // A constant doesn't change the groups: one per project, with its issues
        const expected = [
            { kind: 'issue', projectId: 1, issues: 2 },
            { kind: 'issue', projectId: 2, issues: 1 },
            { kind: 'issue', projectId: 3, issues: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    kind: connection.const('issue', 'string'),
                    projectId: tIssue.projectId,
                    issues: connection.countAll(),
                })
                .groupBy('kind', 'projectId')
                .orderBy('projectId')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select ?1 as kind, project_id as projectId, count(*) as issues from issue group by ?1, project_id order by projectId"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "issue",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ kind: string; projectId: number; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('group-by-alias-of-a-constant-alone', async () => {
        // Grouped only by a constant: one group of every issue, and no group without issues
        ctx.mockNext([{ kind: 'issue', issues: 4 }])
        ctx.mockNext([])
        const connection = ctx.conn
        const byKind = (minimumPriority: number) =>
            connection
                .selectFrom(tIssue)
                .where(tIssue.priority.greaterOrEqual(minimumPriority))
                .select({
                    kind: connection.const('issue', 'string'),
                    issues: connection.countAll(),
                })
                .groupBy('kind')
                .executeSelectMany()
        const rows = sync(byKind(0))
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 as kind, count(*) as issues from issue where priority >= ?2 group by ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "issue",
            0,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ kind: string; issues: number }>>>()
        expect(rows).toEqual([{ kind: 'issue', issues: 4 }])
        const none = sync(byKind(100))
        expect(none).toEqual([])
    })

    test('group-by-a-constant-given-as-an-expression', async () => {
        // A constant given to the group by as an expression doesn't change the groups: one per project, and with
        // only the constant, one group of every issue and none without issues. An integer is not the position of a
        // column of the select (the count, first here, can't be grouped)
        const expected = [
            { issues: 2, projectId: 1 },
            { issues: 1, projectId: 2 },
            { issues: 1, projectId: 3 },
        ]
        ctx.mockNext(expected)
        ctx.mockNext([{ issues: 4 }])
        ctx.mockNext([])
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    issues: connection.countAll(),
                    projectId: tIssue.projectId,
                })
                .groupBy(connection.const(1, 'int'), tIssue.projectId)
                .orderBy('projectId')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select count(*) as issues, project_id as projectId from issue group by ?1, project_id order by projectId"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ issues: number; projectId: number }>>>()
        expect(rows).toEqual(expected)
        const total = (minimumPriority: number) =>
            connection
                .selectFrom(tIssue)
                .where(tIssue.priority.greaterOrEqual(minimumPriority))
                .select({
                    issues: connection.countAll(),
                })
                .groupBy(connection.const(1, 'int'))
                .executeSelectMany()
        const all = sync(total(0))
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select count(*) as issues from issue where priority >= ?1 group by ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            1,
          ]
        `)
        expect(all).toEqual([{ issues: 4 }])
        const none = sync(total(100))
        expect(none).toEqual([])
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
})
