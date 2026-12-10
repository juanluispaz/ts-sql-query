// What the group by receives is written as it is: a fragment with a column in its `${...}`, and a select used as a value
// even when it doesn't refer to the outer query. A constant, the same in every row, doesn't compile there.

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

    test('group-by-a-fragment-with-a-column-in-its-values', async () => {
        // A column given to a fragment in a `${...}` is read from each row: the fragment is a term of the group by,
        // one group per project
        const expected = [
            { projectId: 1, issues: 2 },
            { projectId: 2, issues: 1 },
            { projectId: 3, issues: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = await connection
            .selectFrom(tIssue)
            .select({
                projectId: connection.fragmentWithType('int', 'required').sql`abs(${tIssue.projectId})`,
                issues: connection.countAll(),
            })
            .groupBy(connection.fragmentWithType('int', 'required').sql`abs(${tIssue.projectId})`)
            .orderBy('projectId')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select abs(project_id) as "projectId", count(*) as "issues" from issue group by abs(project_id) order by "projectId""`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ projectId: number; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — Oracle rejects a select in the group by (ORA-22818), even one that does not refer to the outer query
    /*
    test('group-by-a-select-that-reads-no-row-of-the-query', async () => {
        // A select used as a value isn't known to be the same in every row: it is written, and it doesn't change the
        // groups, one per project
        const expected = [
            { projectId: 1, issues: 2 },
            { projectId: 2, issues: 1 },
            { projectId: 3, issues: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const firstProjectName = connection.selectFrom(tProject).where(tProject.id.equals(1)).selectOneColumn(tProject.name).forUseAsInlineQueryValue()
        const rows = await connection
            .selectFrom(tIssue)
            .select({
                projectId: tIssue.projectId,
                issues: connection.countAll(),
            })
            .groupBy(firstProjectName, tIssue.projectId)
            .orderBy('projectId')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project_id as "projectId", count(*) as "issues" from issue group by (select name as "result" from project where id = :0), project_id order by "projectId""`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ projectId: number; issues: number }>>>()
        expect(rows).toEqual(expected)
    })
    */
})
