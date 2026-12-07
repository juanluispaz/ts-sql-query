// Coverage of `UPDATE … FROM other-table`: the SET clause references a
// column of the joined-in table.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssue, tOrganization, tProject } from '../../domain/connection.js'
import { ctx } from './setup.js'

// Every test in this cell is commented out (see the blocks below); these
// sentinels satisfy noUnusedLocals while the imports stay for cross-cell symmetry.
void expect
void test
void assertType
void tIssue
void tOrganization
void tProject
void function (_exact: Exact<unknown, unknown>) {}

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — Oracle multi-table UPDATE…FROM / DELETE…USING
    // requires Oracle Database 23ai; earlier Oracle (this cell) rejects the FROM/USING keyword
    // at the parser (ORA-00933). Emission is the same standard form on all versions by design.
    /*
    test('update-from-other-table', async () => {
        // Acme Corp is the only `pro` org; its projects are 1 and 2.
        const updatedProjects = [
            { id: 1, name: 'Marketing site / Acme Corp' },
            { id: 2, name: 'Internal tools / Acme Corp' },
        ]
        ctx.mockNext(2)               // affected rows from the UPDATE
        ctx.mockNext(updatedProjects) // rows from the verification SELECT

        await ctx.withRollback(async () => {
            // Append the organization name to each project's name where
            // the organization's plan = 'pro'.
            const affected = await ctx.conn.update(tProject)
                .from(tOrganization)
                .set({
                    name: tProject.name.concat(' / ').concat(tOrganization.name),
                })
                .where(tProject.organizationId.equals(tOrganization.id))
                .where(tOrganization.plan.equals('pro'))
                .executeUpdate()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"update project set project.name = project.name || :0 || "organization".name from "organization" where project.organization_id = "organization".id and "organization"."plan" = :1"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                " / ",
                "pro",
              ]
            `)
            assertType<Exact<typeof affected, number>>()
            // oracledb's affected-row count for the emulated UPDATE … FROM is
            // not reliably 2, so under a real DB only assert it is numeric.
            if (ctx.realDbEnabled) {
                expect(typeof affected).toBe('number')
            } else {
                expect(affected).toBe(2)
            }
            const projects = await ctx.conn.selectFrom(tProject)
                .where(tProject.organizationId.equals(1))
                .select({ id: tProject.id, name: tProject.name })
                .orderBy('id')
                .executeSelectMany()
            expect(projects).toEqual(updatedProjects)
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — Oracle multi-table UPDATE…FROM / DELETE…USING
    // requires Oracle Database 23ai; earlier Oracle (this cell) rejects the FROM/USING keyword
    // at the parser (ORA-00933). Emission is the same standard form on all versions by design.
    /*
    test('update-from-returning-a-from-table-column-nested', async () => {
        // A plain `update(t).from(j)` (no JOIN) whose RETURNING folds a column of the
        // FROM-joined table (`organization.name` / `organization.plan`) into a nested
        // `audit` sub-object — the returning of the update from-table-qualification
        // path (distinct from returning the target's own columns). Rename project 1
        // by appending its organization's name, and read the org columns back.
        const expected = { id: 1, audit: { org: 'Acme Corp', plan: 'pro' } }
        ctx.mockNext({ id: 1, 'audit.org': 'Acme Corp', 'audit.plan': 'pro' })
        await ctx.withRollback(async () => {
            const row = await ctx.conn.update(tProject)
                .from(tOrganization)
                .set({ name: tProject.name.concat(' / ').concat(tOrganization.name) })
                .where(tProject.organizationId.equals(tOrganization.id))
                    .where(tProject.id.equals(1))
                .returning({
                    id:    tProject.id,
                    audit: { org: tOrganization.name, plan: tOrganization.plan },
                })
                .executeUpdateOne()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"update project set project.name = project.name || :0 || "organization".name from "organization" where project.organization_id = "organization".id and project.id = :1 returning project.id, "organization".name, "organization"."plan" into :2, :3, :4"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                " / ",
                1,
                {
                  "as": "id",
                  "dir": 3003,
                },
                {
                  "as": "audit.org",
                  "dir": 3003,
                },
                {
                  "as": "audit.plan",
                  "dir": 3003,
                },
              ]
            `)
            assertType<Exact<typeof row, {
                id:    number
                audit: { org: string; plan: string }
            }>>()
            expect(row).toEqual(expected)
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — Oracle multi-table UPDATE…FROM / DELETE…USING
    // requires Oracle Database 23ai; earlier Oracle (this cell) rejects the FROM/USING keyword
    // at the parser (ORA-00933). Emission is the same standard form on all versions by design.
    /*
    test('update-from-minmax-poison-case-qualifies-operands', async () => {
        // A minValue/maxValue poison CASE in an UPDATE … FROM SET value: because a FROM
        // table is present, the target's own columns are TABLE-QUALIFIED, so the poison
        // CASE guards `issue.assignee_id` / `issue.parent_id`. assignee_id is set to the both-optional
        // `maxValue(parentId)` over issue 1 (project 1); parent_id is NULL → the SET
        // poisons to NULL, which we read back.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            const affected = await ctx.conn.update(tIssue)
                .from(tProject)
                .set({ assigneeId: tIssue.assigneeId.maxValue(tIssue.parentId) })
                .where(tIssue.projectId.equals(tProject.id))
                    .where(tIssue.id.equals(1))
                .executeUpdate()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"update issue set issue.assignee_id = least(issue.assignee_id, issue.parent_id) from project where issue.project_id = project.id and issue.id = :0"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<Exact<typeof affected, number>>()
            expect(affected).toBe(1)

            ctx.mockNext({ id: 1 })
            const row = await ctx.conn.selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({ id: tIssue.id, assigneeId: tIssue.assigneeId })
                .executeSelectOne()
            expect(row).toEqual({ id: 1 })
            expect('assigneeId' in row).toBe(false)
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — Oracle multi-table UPDATE…FROM / DELETE…USING
    /*
    test('update-from-returning-new-value-expression-and-from-table-column', async () => {
        // An update ... from whose returning computes over the NEW value of the
        // updated column and reads a column of the from table. Project 1 (of
        // Acme Corp) is renamed 'Website'; the returning gives the new name
        // joined with its organization's name, the length of the new name and
        // the organization's plan. The row read back has the new name.
        ctx.mockNext({ id: 1, tag: 'Website/Acme Corp', nameLength: 7, plan: 'pro' })
        ctx.mockNext({ id: 1, name: 'Website' })
        await ctx.withRollback(async () => {
            const row = await ctx.conn.update(tProject)
                .from(tOrganization)
                .set({ name: 'Website' })
                .where(tProject.organizationId.equals(tOrganization.id))
                    .where(tProject.id.equals(1))
                .returning({
                    id:         tProject.id,
                    tag:        tProject.name.concat('/').concat(tOrganization.name),
                    nameLength: tProject.name.length(),
                    plan:       tOrganization.plan,
                })
                .executeUpdateOne()

            expect(ctx.lastSql).toMatchInlineSnapshot(`"update project set project.name = :0 from "organization" where project.organization_id = "organization".id and project.id = :1 returning project.id, project.name || :2 || "organization".name, length(project.name), "organization"."plan" into :3, :4, :5, :6"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "Website",
                1,
                "/",
                {
                  "as": "id",
                  "dir": 3003,
                },
                {
                  "as": "tag",
                  "dir": 3003,
                },
                {
                  "as": "nameLength",
                  "dir": 3003,
                },
                {
                  "as": "plan",
                  "dir": 3003,
                },
              ]
            `)
            assertType<Exact<typeof row, { id: number; tag: string; nameLength: number; plan: string }>>()
            expect(row).toEqual({ id: 1, tag: 'Website/Acme Corp', nameLength: 7, plan: 'pro' })

            const project = await ctx.conn.selectFrom(tProject)
                .where(tProject.id.equals(1))
                .select({ id: tProject.id, name: tProject.name })
                .executeSelectOne()
            expect(project).toEqual({ id: 1, name: 'Website' })
        })
    })
    */
})
