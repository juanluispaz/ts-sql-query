// Coverage of `createTableOrViewCustomization` — the public surface
// that produces a wrapper TABLE / VIEW with a custom emission
// template. The template is built from `rawFragment` and may embed
// `${table}` (the wrapped table-or-view's name) and `${alias}` (the
// `AS <name>` suffix). Each of those reaches the SqlBuilder via
// the name of a table in a raw fragment and the alias of a table in a raw fragment
// neither of which is otherwise exercised by the suite.
//
// The customization itself lives on `DBConnection.withSqlHint` in the
// shared domain — the realistic pattern documented in
// [docs/queries/sql-fragments.md](../../../../../docs/queries/sql-fragments.md#table-or-view-customization),
// where users define customizations as fields on their connection
// subclass at construction time. The template prepends a SQL comment
// (valid on every dialect) so the test runs end-to-end against the
// real DB.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tOrganization, tProject, vProjectOverview } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { sync } from '#ts-sql-query'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('table-customization: unaliased wrapper emits table name + empty alias slot', async () => {
        const tOrgCustom = ctx.conn.withSqlHint(tOrganization, 'tOrgCustom')
        ctx.mockNext([])
        sync(ctx.conn.selectFrom(tOrgCustom).select({ id: tOrgCustom.id }).executeSelectMany())
        // `${alias}` collapses to the empty string when the wrapped
        // table has no `.as(...)` — the SQL keeps the trailing space
        // that came from the template literal.
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from /*+ hint */ organization "`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
    })

    test('table-customization: aliased wrapper emits table name + "as <alias>"', async () => {
        const tOrgAliased = tOrganization.as('o')
        const tOrgCustom = ctx.conn.withSqlHint(tOrgAliased, 'tOrgCustomAliased')
        ctx.mockNext([])
        sync(ctx.conn.selectFrom(tOrgCustom).select({ id: tOrgCustom.id }).executeSelectMany())
        // `${alias}` resolves to `as "o"` — the dialect-specific
        // alias emitter on the alias of a table in a raw fragment.
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select o.id as id from /*+ hint */ organization as o"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
    })
    test('table-customization: customized table joined with a plain table keeps the hint on the customized side only', async () => {
        // A customized table is joinable like any table/view. The hint comment is
        // rendered only on the customized (organization) side of the JOIN; the
        // plain joined `project` table stays unadorned.
        const tOrgCustom = ctx.conn.withSqlHint(tOrganization.as('o'), 'tOrgCustomJoin')
        ctx.mockNext([])
        sync(
            ctx.conn
                .selectFrom(tOrgCustom)
                .innerJoin(tProject)
                .on(tProject.organizationId.equals(tOrgCustom.id))
                .select({ orgId: tOrgCustom.id, projectId: tProject.id })
                .orderBy('projectId')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select o.id as orgId, project.id as projectId from /*+ hint */ organization as o inner join project on project.organization_id = o.id order by projectId"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
    })

    test('table-customization: parameterized customization threads a runtime param into the raw fragment', async () => {
        // `withMinIdFilter` is the PARAMETERIZED overload of
        // `createTableOrViewCustomization` — its factory takes a runtime `minId`
        // number and threads it into the raw fragment via `this.const(minId,
        // 'int')`, so the param rides as a real bound placeholder. Distinct from
        // `withSqlHint` above, whose factory takes no extra params. The fragment
        // wraps the table as a derived table with a constant-true filter
        // (`<minId> >= 0`, keeping every row), so the SQL is portable and the
        // param is outside any comment — it binds correctly on every dialect.
        // A derived table needs an alias, so the customization is aliased.
        const expected = [{ id: 1 }, { id: 2 }]
        ctx.mockNext(expected)
        const tOrgFiltered = ctx.conn.withMinIdFilter(tOrganization.as('o'), 'tOrgFiltered', 0)
        const rows = sync(ctx.conn.selectFrom(tOrgFiltered).select({ id: tOrgFiltered.id }).orderBy('id').executeSelectMany())
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select o.id as id from (select * from organization where ?1 >= 0) as o order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
          ]
        `)
        expect(rows).toEqual(expected)
    })

    test('table-customization: parameterized customization as an INNER JOIN target threads its bound param', async () => {
        // The parameterized `withMinIdFilter` customization composed beyond a plain
        // `.as()` selectFrom: the customized+aliased organization is the target of an
        // INNER JOIN, so its derived-table wrapper AND its bound `minId` param must
        // render inside the JOIN clause (the param rides ahead of the WHERE param).
        // The filter (`0 >= 0`) keeps every organization, so each of the two seeded
        // projects of org 1 pairs with Acme Corp. Ordered by project id.
        const expected = [
            { projectId: 1, orgName: 'Acme Corp' },
            { projectId: 2, orgName: 'Acme Corp' },
        ]
        ctx.mockNext(expected)
        const tOrgFiltered = ctx.conn.withMinIdFilter(tOrganization.as('o'), 'tOrgFiltered', 0)
        const rows = sync(
            ctx.conn
                .selectFrom(tProject)
                .innerJoin(tOrgFiltered)
                .on(tOrgFiltered.id.equals(tProject.organizationId))
                .where(tProject.organizationId.equals(1))
                .select({ projectId: tProject.id, orgName: tOrgFiltered.name })
                .orderBy('projectId')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as projectId, o.name as orgName from project inner join (select * from organization where ?1 >= 0) as o on o.id = project.organization_id where project.organization_id = ?2 order by projectId"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ projectId: number; orgName: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('table-customization: withSqlHint applied to a VIEW emits the hint on the view name', async () => {
        // `createTableOrViewCustomization` wraps a VIEW as readily as a table.
        // The hint comment renders on the view's name.
        // project_overview row for project 1: name 'Marketing site'.
        const vProjCustom = ctx.conn.withSqlHint(vProjectOverview.as('v'), 'vProjCustom')
        const expected = [{ id: 1, name: 'Marketing site' }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(vProjCustom)
                .where(vProjCustom.id.equals(1))
                .select({ id: vProjCustom.id, name: vProjCustom.name })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select v.id as id, v.name as name from /*+ hint */ project_overview as v where v.id = ?1 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; name: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('table-customization: withSqlHint applied to a WITH emits the hint on the name of the with', async () => {
        // The columns of a customized with are read through the name of the with, so the from names it, also where
        // the with is written inline as a derived table
        const orgs = ctx.conn.selectFrom(tOrganization).select({ id: tOrganization.id, name: tOrganization.name }).forUseInQueryAs('orgs')
        const orgsCustom = ctx.conn.withSqlHint(orgs, 'orgsCustom')
        const expected = [
            { id: 1, name: 'Acme Corp' },
            { id: 2, name: 'Globex Ltd' },
        ]
        ctx.mockNext(expected)
        const rows = sync(ctx.conn.selectFrom(orgsCustom).select({ id: orgsCustom.id, name: orgsCustom.name }).orderBy('id').executeSelectMany())
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with orgs as (select id as id, name as name from organization) select id as id, name as name from /*+ hint */ orgs  order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ id: number; name: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('table-customization: two-param customization threads two bound params', async () => {
        // `withTwoParams` is the two-parameter overload of createTableOrViewCustomization
        // (withSqlHint takes none, withMinIdFilter takes one). Its factory takes two
        // runtime ints and threads each into the derived-table predicate as a
        // real bound placeholder (`<pN> >= 0`, constant-true, keeping every row),
        // so both params ride ahead of any outer WHERE param.
        const expected = [{ id: 1 }, { id: 2 }]
        ctx.mockNext(expected)
        const tOrgFiltered = ctx.conn.withTwoParams(tOrganization.as('o'), 'tOrgFiltered', 0, 0)
        const rows = sync(ctx.conn.selectFrom(tOrgFiltered).select({ id: tOrgFiltered.id }).orderBy('id').executeSelectMany())
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select o.id as id from (select * from organization where ?1 >= 0 and ?2 >= 0) as o order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            0,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('table-customization: three-param customization threads three bound params', async () => {
        // `withThreeParams` is the three-parameter overload of createTableOrViewCustomization
        // (withSqlHint takes none, withMinIdFilter takes one). Its factory takes three
        // runtime ints and threads each into the derived-table predicate as a
        // real bound placeholder (`<pN> >= 0`, constant-true, keeping every row),
        // so all three params ride ahead of any outer WHERE param.
        const expected = [{ id: 1 }, { id: 2 }]
        ctx.mockNext(expected)
        const tOrgFiltered = ctx.conn.withThreeParams(tOrganization.as('o'), 'tOrgFiltered', 0, 0, 0)
        const rows = sync(ctx.conn.selectFrom(tOrgFiltered).select({ id: tOrgFiltered.id }).orderBy('id').executeSelectMany())
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select o.id as id from (select * from organization where ?1 >= 0 and ?2 >= 0 and ?3 >= 0) as o order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            0,
            0,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('table-customization: four-param customization threads four bound params', async () => {
        // Four bound int params in the derived-table predicate.
        const expected = [{ id: 1 }, { id: 2 }]
        ctx.mockNext(expected)
        const tOrgFiltered = ctx.conn.withFourParams(tOrganization.as('o'), 'tOrgFiltered', 0, 0, 0, 0)
        const rows = sync(ctx.conn.selectFrom(tOrgFiltered).select({ id: tOrgFiltered.id }).orderBy('id').executeSelectMany())
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select o.id as id from (select * from organization where ?1 >= 0 and ?2 >= 0 and ?3 >= 0 and ?4 >= 0) as o order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            0,
            0,
            0,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('table-customization: five-param customization threads five bound params', async () => {
        // Five bound int params in the derived-table predicate.
        const expected = [{ id: 1 }, { id: 2 }]
        ctx.mockNext(expected)
        const tOrgFiltered = ctx.conn.withFiveParams(tOrganization.as('o'), 'tOrgFiltered', 0, 0, 0, 0, 0)
        const rows = sync(ctx.conn.selectFrom(tOrgFiltered).select({ id: tOrgFiltered.id }).orderBy('id').executeSelectMany())
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select o.id as id from (select * from organization where ?1 >= 0 and ?2 >= 0 and ?3 >= 0 and ?4 >= 0 and ?5 >= 0) as o order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            0,
            0,
            0,
            0,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })
})
