// Coverage of `UPDATE … FROM other-table`: the SET clause references a
// column of the joined-in table.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssue, tOrganization, tProject } from '../../domain/connection.js'
import { ctx } from './setup.js'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('update-from-other-table', async () => {
        // Acme Corp is the only `pro` org; its projects are 1 and 2.
        const updatedProjects = [
            { id: 1, name: 'Marketing site / Acme Corp' },
            { id: 2, name: 'Internal tools / Acme Corp' },
        ]
        ctx.mockNext(2) // affected rows from the UPDATE
        ctx.mockNext(updatedProjects) // rows from the verification SELECT

        await ctx.withRollback(async () => {
            // Append the organization name to each project's name where
            // the organization's plan = 'pro'.
            const affected = await ctx.conn
                .update(tProject)
                .from(tOrganization)
                .set({
                    name: tProject.name.concat(' / ').concat(tOrganization.name),
                })
                .where(tProject.organizationId.equals(tOrganization.id))
                .where(tOrganization.plan.equals('pro'))
                .executeUpdate()

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"update project, organization set project.name = concat(project.name, ?, organization.name) where project.organization_id = organization.id and organization.plan = ?"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                " / ",
                "pro",
              ]
            `)
            assertType<Exact<typeof affected, number>>()
            expect(affected).toBe(2)
            const projects = await ctx.conn
                .selectFrom(tProject)
                .where(tProject.organizationId.equals(1))
                .select({ id: tProject.id, name: tProject.name })
                .orderBy('id')
                .executeSelectMany()
            expect(projects).toEqual(updatedProjects)
        })
    })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB rejects RETURNING on a multi-table UPDATE (ER_NOT_SUPPORTED_YET 1235, verified on 13.0.2); single-table UPDATE ... RETURNING works.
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

            expect(ctx.lastSql).toMatchInlineSnapshot(`"update project, organization set project.name = concat(project.name, ?, organization.name) where project.organization_id = organization.id and project.id = ? returning project.id as id, organization.name as \`audit.org\`, organization.plan as \`audit.plan\`"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                " / ",
                1,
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

    test('update-from-minmax-poison-case-qualifies-operands', async () => {
        // A minValue/maxValue poison CASE in an UPDATE … FROM SET value: because a FROM
        // table is present, the target's own columns are TABLE-QUALIFIED, so the poison
        // CASE guards `issue.assignee_id` / `issue.parent_id`. assignee_id is set to the both-optional
        // `maxValue(parentId)` over issue 1 (project 1); parent_id is NULL → the SET
        // poisons to NULL, which we read back.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            const affected = await ctx.conn
                .update(tIssue)
                .from(tProject)
                .set({ assigneeId: tIssue.assigneeId.maxValue(tIssue.parentId) })
                .where(tIssue.projectId.equals(tProject.id))
                .where(tIssue.id.equals(1))
                .executeUpdate()

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"update issue, project set issue.assignee_id = least(issue.assignee_id, issue.parent_id) where issue.project_id = project.id and issue.id = ?"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<Exact<typeof affected, number>>()
            expect(affected).toBe(1)

            ctx.mockNext({ id: 1 })
            const row = await ctx.conn.selectFrom(tIssue).where(tIssue.id.equals(1)).select({ id: tIssue.id, assigneeId: tIssue.assigneeId }).executeSelectOne()
            expect(row).toEqual({ id: 1 })
            expect('assigneeId' in row).toBe(false)
        })
    })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB rejects RETURNING on a multi-table UPDATE (ER_NOT_SUPPORTED_YET 1235, verified on 13.0.2); single-table UPDATE ... RETURNING works.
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

            expect(ctx.lastSql).toMatchInlineSnapshot(`"update project, organization set project.name = ? where project.organization_id = organization.id and project.id = ? returning project.id as id, concat(project.name, ?, organization.name) as tag, char_length(project.name) as nameLength, organization.plan as plan"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "Website",
                1,
                "/",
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
