// `UPDATE … FROM …` combined with `oldValues()` and a RETURNING
// projection that references **multiple** columns of the joined-in
// table forces the synthesised `old.` subquery to order its extra
// column list by `(tableName, columnName)` so the emitted SQL is
// deterministic. With only one extra column the ordering never matters;
// this file extracts two columns from the same FROM table (exercising
// the column-name tiebreak) and one from a second FROM table
// (exercising the table-name comparison).

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tAppUser, tIssue, tOrganization, tProject } from '../../domain/connection.js'
import { ctx } from './setup.js'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('update-from-old-values-with-two-columns-from-same-from-table-sorts-by-column-name', async () => {
        // RETURNING references both `organization.name` and
        // `organization.plan` from the same FROM table; the synthesised
        // `old.` subquery orders extra columns by column name, so `name`
        // precedes `plan` in the emitted SQL.
        // project 1 → org 1 (Acme Corp, plan='pro' per seed).
        const expectedRow = {
            id: 1,
            oldName: 'Marketing site',
            newName: 'Marketing site / Acme',
            orgName: 'Acme Corp',
            orgPlan: 'pro',
        }
        ctx.mockNext(expectedRow)

        await ctx.withRollback(async () => {
            const oldProject = tProject.oldValues()
            const row = await ctx.conn
                .update(tProject)
                .from(tOrganization)
                .set({
                    name: tProject.name.concat(' / Acme'),
                })
                .where(tProject.id.equals(1))
                .where(tProject.organizationId.equals(tOrganization.id))
                .returning({
                    id: tProject.id,
                    oldName: oldProject.name,
                    newName: tProject.name,
                    orgName: tOrganization.name,
                    orgPlan: tOrganization.plan,
                })
                .executeUpdateOne()

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"update project as _new_ set name = _new_.name || $1 from (select _old_.*, organization.name as _organization__name_, organization.plan as _organization__plan_ from project as _old_, organization where _old_.id = $2 and _old_.organization_id = organization.id for no key update of _old_) as _old_ where _new_.id = _old_.id returning _new_.id as id, _old_.name as "oldName", _new_.name as "newName", _old_._organization__name_ as "orgName", _old_._organization__plan_ as "orgPlan""`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                " / Acme",
                1,
              ]
            `)
            assertType<
                Exact<
                    typeof row,
                    {
                        id: number
                        oldName: string
                        newName: string
                        orgName: string
                        orgPlan: string
                    }
                >
            >()
            expect(row).toEqual(expectedRow)
        })
    })

    test('update-from-old-values-with-columns-from-two-from-tables-sorts-by-table-then-column', async () => {
        // RETURNING references columns from TWO joined-in tables —
        // `organization.name` and `app_user.full_name`. Extra columns
        // are ordered by table name first (`app_user` before
        // `organization`), then by column name within each table.
        // issue 1: title='Update hero copy', assignee 1 (Ada Lovelace),
        // project 1 → org 1 (Acme Corp).
        const expectedRow = {
            id: 1,
            oldTitle: 'Update hero copy',
            newTitle: 'Update hero copy / Ada @ Acme',
            assignee: 'Ada Lovelace',
            orgName: 'Acme Corp',
        }
        ctx.mockNext(expectedRow)

        await ctx.withRollback(async () => {
            const oldIssue = tIssue.oldValues()
            const row = await ctx.conn
                .update(tIssue)
                .from(tAppUser)
                .from(tOrganization)
                .from(tProject)
                .set({
                    title: tIssue.title.concat(' / Ada @ Acme'),
                })
                .where(tIssue.id.equals(1))
                .where(tIssue.assigneeId.equals(tAppUser.id))
                .where(tIssue.projectId.equals(tProject.id))
                .where(tProject.organizationId.equals(tOrganization.id))
                .returning({
                    id: tIssue.id,
                    oldTitle: oldIssue.title,
                    newTitle: tIssue.title,
                    assignee: tAppUser.fullName,
                    orgName: tOrganization.name,
                })
                .executeUpdateOne()

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"update issue as _new_ set title = _new_.title || $1 from (select _old_.*, app_user.full_name as _app_user__full_name_, organization.name as _organization__name_ from issue as _old_, app_user, organization, project where _old_.id = $2 and _old_.assignee_id = app_user.id and _old_.project_id = project.id and project.organization_id = organization.id for no key update of _old_) as _old_ where _new_.id = _old_.id returning _new_.id as id, _old_.title as "oldTitle", _new_.title as "newTitle", _old_._app_user__full_name_ as assignee, _old_._organization__name_ as "orgName""`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                " / Ada @ Acme",
                1,
              ]
            `)
            assertType<
                Exact<
                    typeof row,
                    {
                        id: number
                        oldTitle: string
                        newTitle: string
                        assignee: string
                        orgName: string
                    }
                >
            >()
            expect(row).toEqual(expectedRow)
        })
    })
})
