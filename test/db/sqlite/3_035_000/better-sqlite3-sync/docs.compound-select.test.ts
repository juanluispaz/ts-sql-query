// Documentation snippets for the page of the compound select (docs/queries/compound-select.md).

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tOrganization, tProject } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { EnumType, sync } from '#ts-sql-query'

// The data types of the values of the user, each one a class of the family of its values
abstract class OrgOrProjectType extends EnumType<'organization' | 'project', 'orgOrProject'> {
    static override readonly type = 'orgOrProject'
    static override readonly values = ['organization', 'project'] as const
}

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('docs:compound-select/compound-operator', async () => {
        // Section "Combining two selects" — `unionAll` glues two compatible selects into one.
        // Real seed: 2 organizations + 4 projects = 6 rows.
        const expected = [
            { id: 1, name: 'Acme Corp', kind: 'organization' as const },
            { id: 2, name: 'Globex Ltd', kind: 'organization' as const },
            { id: 1, name: 'Marketing site', kind: 'project' as const },
            { id: 2, name: 'Internal tools', kind: 'project' as const },
            { id: 3, name: 'Public API', kind: 'project' as const },
            { id: 4, name: 'Legacy app', kind: 'project' as const },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn

        // doc-start
        const allNamed = sync(
            connection
                .selectFrom(tOrganization)
                .select({
                    id: tOrganization.id,
                    name: tOrganization.name,
                    kind: connection.const('organization', OrgOrProjectType),
                })
                .unionAll(
                    connection.selectFrom(tProject).select({
                        id: tProject.id,
                        name: tProject.name,
                        kind: connection.const('project', OrgOrProjectType),
                    }),
                )
                .executeSelectMany(),
        )
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, name as name, ?1 as kind from organization union all select id as id, name as name, ?2 as kind from project"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "organization",
            "project",
          ]
        `)
        assertType<
            Exact<
                typeof allNamed,
                Array<{
                    id: number
                    name: string
                    kind: 'organization' | 'project'
                }>
            >
        >()
        expect(allNamed).toEqual(expected)
    })

    test('docs:compound-select/ordering-the-combined-result', async () => {
        // Section "Ordering the combined result": the order by and the limit apply to
        // the rows of both selects.
        const expected = [
            { id: 1, name: 'Acme Corp' },
            { id: 2, name: 'Globex Ltd' },
            { id: 2, name: 'Internal tools' },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn

        // doc-start
        const firstNames = sync(
            connection
                .selectFrom(tOrganization)
                .select({ id: tOrganization.id, name: tOrganization.name })
                .unionAll(connection.selectFrom(tProject).select({ id: tProject.id, name: tProject.name }))
                .orderBy('name')
                .limit(3)
                .executeSelectMany(),
        )
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, name as name from organization union all select id as id, name as name from project order by name limit ?1"`,
        )
        expect(firstNames).toEqual(expected)
        assertType<Exact<typeof firstNames, Array<{ id: number; name: string }>>>()
    })

    test('docs:compound-select/a-select-that-refers-to-the-outer-query', async () => {
        // Section "A select that refers to the outer query": the second select of
        // the union refers to the organization of the outer query. Projects 1 and
        // 3 are published, organization 1 has projects 1 and 2 and organization 2
        // projects 3 and 4: each organization counts three projects (1, 2 and 3;
        // 1, 3 and 4), where without the reference both would count four.
        const expected = [
            { id: 1, name: 'Acme Corp', projectCount: 3 },
            { id: 2, name: 'Globex Ltd', projectCount: 3 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn

        // doc-start
        const ofTheOrganizationOrPublished = connection
            .selectFrom(tProject)
            .where(tProject.published)
            .selectOneColumn(tProject.id)
            .union(connection.subSelectUsing(tOrganization).from(tProject).where(tProject.organizationId.equals(tOrganization.id)).selectOneColumn(tProject.id))

        const organizations = sync(
            connection
                .selectFrom(tOrganization)
                .select({
                    id: tOrganization.id,
                    name: tOrganization.name,
                    projectCount: connection
                        .subSelectUsing(tOrganization)
                        .from(tProject)
                        .where(tProject.id.in(ofTheOrganizationOrPublished))
                        .selectCountAll()
                        .forUseAsInlineQueryValue(),
                })
                .orderBy('id')
                .executeSelectMany(),
        )
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, name as name, (select count(*) as result from project where id in (select id as result from project where published = 't' union select id as result from project where organization_id = organization.id)) as projectCount from organization order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof organizations, Array<{ id: number; name: string; projectCount: number }>>>()
        expect(organizations).toEqual(expected)
    })
})
