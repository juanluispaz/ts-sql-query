// Coverage of the inline-aggregate wrapped path — reached when an
// inline aggregate subquery (`forUseAsInlineAggregatedArrayValue()`)
// also carries `group by`, `having`, or a compound operator, forcing the
// builder to wrap the inner select with the "select aggregate from
// (subquery)" form.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssue, tOrganization, tProject, tProjectRelease, type ReleaseChannel, tAppUser } from '../../domain/connection.js'
import { ctx } from './setup.js'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-of-object-with-group-by', async () => {
        // Inline aggregate carrying its own `group by` — forces the
        // wrap (`group by` ≠ identity over the subquery), so the builder
        // wraps the grouped select with the dialect's aggregate-over-
        // subquery form.
        const expected = {
            id: 1, name: 'Acme Corp',
            projectStats: [
                { id: 1, count: 2 },
                { id: 2, count: 1 },
            ],
        }
        ctx.mockNext({
            id: 1, name: 'Acme Corp',
            projectStats: JSON.stringify([
                { id: 1, count: 2 },
                { id: 2, count: 1 },
            ]),
        })
        const projectStats = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .innerJoin(tIssue).on(tIssue.projectId.equals(tProject.id))
            .where(tProject.organizationId.equals(tOrganization.id))
            .select({
                id:    tProject.id,
                count: ctx.conn.count(tIssue.id),
            })
            .groupBy('id')
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({
                id:           tOrganization.id,
                name:         tOrganization.name,
                projectStats,
            })
            .executeSelectOne()
        assertType<Exact<typeof row, {
            id:           number
            name:         string
            projectStats: Array<{ id: number; count: number }>
        }>>()
        // json_arrayagg order is not guaranteed; sort by id before comparing.
        row.projectStats.sort((a, b) => a.id - b.id)
        expect(row).toEqual(expected)
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, \`name\` as \`name\`, cast((select json_arrayagg(json_object('id', a_1_.id, 'count', a_1_.count)) from (select project.id as id, count(issue.id) as count from project inner join issue on issue.project_id = project.id where project.organization_id = \`organization\`.id group by project.id) as a_1_) as char) as projectStats from \`organization\` where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-of-object-with-having', async () => {
        // `having` is one of the wrap triggers in
        // the wrapper of an aggregate as array. A `group by` is required before
        // a `having` clause, so the query carries both.
        const expected = {
            id: 1, name: 'Acme Corp',
            busyProjects: [{ id: 1, count: 2 }],
        }
        ctx.mockNext({
            id: 1, name: 'Acme Corp',
            busyProjects: JSON.stringify([{ id: 1, count: 2 }]),
        })
        const busyProjects = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .innerJoin(tIssue).on(tIssue.projectId.equals(tProject.id))
            .where(tProject.organizationId.equals(tOrganization.id))
            .select({
                id:    tProject.id,
                count: ctx.conn.count(tIssue.id),
            })
            .groupBy('id')
            .having(ctx.conn.count(tIssue.id).greaterThan(1))
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({
                id:           tOrganization.id,
                name:         tOrganization.name,
                busyProjects,
            })
            .executeSelectOne()
        assertType<Exact<typeof row, {
            id:           number
            name:         string
            busyProjects: Array<{ id: number; count: number }>
        }>>()
        // json_arrayagg order is not guaranteed; sort by id before comparing.
        row.busyProjects.sort((a, b) => a.id - b.id)
        expect(row).toEqual(expected)
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, \`name\` as \`name\`, cast((select json_arrayagg(json_object('id', a_1_.id, 'count', a_1_.count)) from (select project.id as id, count(issue.id) as count from project inner join issue on issue.project_id = project.id where project.organization_id = \`organization\`.id group by project.id having count(issue.id) > ?) as a_1_) as char) as busyProjects from \`organization\` where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            1,
          ]
        `)
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-use-empty-array-for-no-value-explicit', async () => {
        // `forUseAsInlineAggregatedArrayValue()` already defaults to a
        // required array; `useEmptyArrayForNoValue()` on the inline value
        // source is the explicit form. SQL is
        // unchanged — the modifier only pins the result shape.
        ctx.mockNext({
            id: 1, name: 'Acme Corp',
            projects: JSON.stringify([
                { id: 1, name: 'Marketing site' },
                { id: 2, name: 'Internal tools' },
            ]),
        })
        const orgProjects = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .select({ id: tProject.id, name: tProject.name })
            .orderBy('id')
            .forUseAsInlineAggregatedArrayValue()
            .useEmptyArrayForNoValue()

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({
                id:       tOrganization.id,
                name:     tOrganization.name,
                projects: orgProjects,
            })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, \`name\` as \`name\`, cast((select json_arrayagg(json_object('id', a_1_.id, 'name', a_1_.\`name\`)) from (select id as id, \`name\` as \`name\` from project where organization_id = \`organization\`.id order by id limit 2147483647) as a_1_) as char) as projects from \`organization\` where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, {
            id:       number
            name:     string
            projects: Array<{ id: number; name: string }>
        }>>()
        expect(row).toEqual({
            id: 1, name: 'Acme Corp',
            projects: [
                { id: 1, name: 'Marketing site' },
                { id: 2, name: 'Internal tools' },
            ],
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-as-optional-non-empty-array', async () => {
        // `asOptionalNonEmptyArray()` on the inline value source
        // → `projects?: ...` — when the
        // subquery aggregates no rows, `projects` is absent.
        ctx.mockNext({
            id: 1, name: 'Acme Corp',
            projects: JSON.stringify([
                { id: 1, name: 'Marketing site' },
                { id: 2, name: 'Internal tools' },
            ]),
        })
        const orgProjects = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .select({ id: tProject.id, name: tProject.name })
            .orderBy('id')
            .forUseAsInlineAggregatedArrayValue()
            .asOptionalNonEmptyArray()

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({
                id:       tOrganization.id,
                name:     tOrganization.name,
                projects: orgProjects,
            })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, \`name\` as \`name\`, cast((select json_arrayagg(json_object('id', a_1_.id, 'name', a_1_.\`name\`)) from (select id as id, \`name\` as \`name\` from project where organization_id = \`organization\`.id order by id limit 2147483647) as a_1_) as char) as projects from \`organization\` where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, {
            id:        number
            name:      string
            projects?: Array<{ id: number; name: string }>
        }>>()
        expect(row).toEqual({
            id: 1, name: 'Acme Corp',
            projects: [
                { id: 1, name: 'Marketing site' },
                { id: 2, name: 'Internal tools' },
            ],
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-only-when-or-null-true-is-passthrough', async () => {
        // `onlyWhenOrNull(true)` returns `this`;
        // the type signature still widens to optional so the call is a
        // type-only pass-through. SQL is unchanged.
        ctx.mockNext({
            id: 1, name: 'Acme Corp',
            projects: JSON.stringify([
                { id: 1, name: 'Marketing site' },
                { id: 2, name: 'Internal tools' },
            ]),
        })
        const orgProjects = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .select({ id: tProject.id, name: tProject.name })
            .orderBy('id')
            .forUseAsInlineAggregatedArrayValue()
            .onlyWhenOrNull(true)

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({
                id:       tOrganization.id,
                name:     tOrganization.name,
                projects: orgProjects,
            })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, \`name\` as \`name\`, cast((select json_arrayagg(json_object('id', a_1_.id, 'name', a_1_.\`name\`)) from (select id as id, \`name\` as \`name\` from project where organization_id = \`organization\`.id order by id limit 2147483647) as a_1_) as char) as projects from \`organization\` where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, {
            id:        number
            name:      string
            projects?: Array<{ id: number; name: string }>
        }>>()
        expect(row).toEqual({
            id: 1, name: 'Acme Corp',
            projects: [
                { id: 1, name: 'Marketing site' },
                { id: 2, name: 'Internal tools' },
            ],
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-ignore-when-as-null-false-is-passthrough', async () => {
        // `ignoreWhenAsNull(false)` returns `this`
        // Type widens to optional; SQL is
        // unchanged.
        ctx.mockNext({
            id: 1, name: 'Acme Corp',
            projects: JSON.stringify([
                { id: 1, name: 'Marketing site' },
                { id: 2, name: 'Internal tools' },
            ]),
        })
        const orgProjects = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .select({ id: tProject.id, name: tProject.name })
            .orderBy('id')
            .forUseAsInlineAggregatedArrayValue()
            .ignoreWhenAsNull(false)

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({
                id:       tOrganization.id,
                name:     tOrganization.name,
                projects: orgProjects,
            })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, \`name\` as \`name\`, cast((select json_arrayagg(json_object('id', a_1_.id, 'name', a_1_.\`name\`)) from (select id as id, \`name\` as \`name\` from project where organization_id = \`organization\`.id order by id limit 2147483647) as a_1_) as char) as projects from \`organization\` where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, {
            id:        number
            name:      string
            projects?: Array<{ id: number; name: string }>
        }>>()
        expect(row).toEqual({
            id: 1, name: 'Acme Corp',
            projects: [
                { id: 1, name: 'Marketing site' },
                { id: 2, name: 'Internal tools' },
            ],
        })
    })
    */

    test('null-inline-aggregate-then-use-empty-array-for-no-value', async () => {
        // `onlyWhenOrNull(false)` turns the inline aggregate into `null`;
        // chaining `useEmptyArrayForNoValue()` on it still applies. The
        // subquery collapses
        // to literal `null`; the result is the empty array.
        ctx.mockNext({ id: 1, name: 'Acme Corp', projects: null })
        const orgProjects = ctx.conn
            .subSelectUsing(tOrganization)
            .from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .select({ id: tProject.id, name: tProject.name })
            .orderBy('id')
            .forUseAsInlineAggregatedArrayValue()
            .onlyWhenOrNull(false)
            .useEmptyArrayForNoValue()

        const row = await ctx.conn
            .selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({
                id: tOrganization.id,
                name: tOrganization.name,
                projects: orgProjects,
            })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, name as name, cast(null as char) as projects from organization where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof row,
                {
                    id: number
                    name: string
                    projects: Array<{ id: number; name: string }>
                }
            >
        >()
        expect(row).toEqual({ id: 1, name: 'Acme Corp', projects: [] })
    })

    test('null-inline-aggregate-then-as-optional-non-empty-array', async () => {
        // The Null variant + `asOptionalNonEmptyArray()`
        // The subquery collapses to literal
        // `null`; `projects` is absent in the result.
        ctx.mockNext({ id: 1, name: 'Acme Corp', projects: null })
        const orgProjects = ctx.conn
            .subSelectUsing(tOrganization)
            .from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .select({ id: tProject.id, name: tProject.name })
            .orderBy('id')
            .forUseAsInlineAggregatedArrayValue()
            .onlyWhenOrNull(false)
            .asOptionalNonEmptyArray()

        const row = await ctx.conn
            .selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({
                id: tOrganization.id,
                name: tOrganization.name,
                projects: orgProjects,
            })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, name as name, cast(null as char) as projects from organization where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof row,
                {
                    id: number
                    name: string
                    projects?: Array<{ id: number; name: string }>
                }
            >
        >()
        expect(row).toEqual({ id: 1, name: 'Acme Corp' })
    })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-as-required-in-optional-object', async () => {
        // `asRequiredInOptionalObject()` on the inline-aggregate value
        // source makes the subquery the gate of an optional inner object. If the subquery
        // aggregates no rows, the array aggregate returns NULL and the inner
        // `meta` object is dropped from the row.
        ctx.mockNext([
            { pid: 3, 'meta.issues': [{ id: 4, title: 'Document /v2/users' }] },
            { pid: 4, 'meta.issues': null },
        ])
        const projectIssues = ctx.conn.subSelectUsing(tProject).from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .select({ id: tIssue.id, title: tIssue.title })
            .orderBy('id')
            .forUseAsInlineAggregatedArrayValue()
            .asRequiredInOptionalObject()

        const rows = await ctx.conn.selectFrom(tProject)
            .where(tProject.organizationId.equals(2))
            .select({
                pid: tProject.id,
                meta: { issues: projectIssues },
            })
            .orderBy('pid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as pid, cast((select json_arrayagg(json_object('id', a_1_.id, 'title', a_1_.title)) from (select id as id, title as title from issue where project_id = project.id order by id limit 2147483647) as a_1_) as char) as \`meta.issues\` from project where organization_id = ? order by pid"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        assertType<Exact<typeof rows, Array<{
            pid:   number
            meta?: { issues: Array<{ id: number; title: string }> }
        }>>>()
        expect(rows).toEqual([
            { pid: 3, meta: { issues: [{ id: 4, title: 'Document /v2/users' }] } },
            { pid: 4 },
        ])
    })
    */

    test('null-inline-aggregate-as-required-in-optional-object', async () => {
        // `onlyWhenOrNull(false)` turns the inline aggregate into `null`;
        // chaining `asRequiredInOptionalObject()` on it still applies.
        // The whole expression collapses to literal `null`, so `meta` is
        // always absent.
        ctx.mockNext([
            { pid: 3, 'meta.issues': null },
            { pid: 4, 'meta.issues': null },
        ])
        const projectIssues = ctx.conn
            .subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .select({ id: tIssue.id, title: tIssue.title })
            .orderBy('id')
            .forUseAsInlineAggregatedArrayValue()
            .onlyWhenOrNull(false)
            .asRequiredInOptionalObject()

        const rows = await ctx.conn
            .selectFrom(tProject)
            .where(tProject.organizationId.equals(2))
            .select({
                pid: tProject.id,
                meta: { issues: projectIssues },
            })
            .orderBy('pid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as pid, cast(null as char) as \`meta.issues\` from project where organization_id = ? order by pid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    pid: number
                    meta?: { issues: Array<{ id: number; title: string }> }
                }>
            >
        >()
        expect(rows).toEqual([{ pid: 3 }, { pid: 4 }])
    })
    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-order-by-asc-nulls-last', async () => {
        ctx.mockNext({
            id: 1, name: 'Acme Corp',
            projectNames: JSON.stringify(['Internal tools', 'Marketing site']),
        })
        const orgNames = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .selectOneColumn(tProject.name)
            .orderBy('result', 'asc nulls last')
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({
                id:           tOrganization.id,
                projectNames: orgNames,
            })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(a_1_.result) from (select \`name\` as result from project where organization_id = \`organization\`.id order by result is null, result asc limit 2147483647) as a_1_) as char) as projectNames from \`organization\` where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, {
            id:           number
            projectNames: string[]
        }>>()
        expect(row).toEqual({ id: 1, projectNames: ['Internal tools', 'Marketing site'] })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-order-by-desc-nulls-first', async () => {
        ctx.mockNext({
            id: 1, name: 'Acme Corp',
            projectNames: JSON.stringify(['Marketing site', 'Internal tools']),
        })
        const orgNames = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .selectOneColumn(tProject.name)
            .orderBy('result', 'desc nulls first')
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({
                id:           tOrganization.id,
                projectNames: orgNames,
            })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(a_1_.result) from (select \`name\` as result from project where organization_id = \`organization\`.id order by result is not null, result desc limit 2147483647) as a_1_) as char) as projectNames from \`organization\` where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, {
            id:           number
            projectNames: string[]
        }>>()
        expect(row).toEqual({ id: 1, projectNames: ['Marketing site', 'Internal tools'] })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-order-by-asc-insensitive', async () => {
        ctx.mockNext({
            id: 1, name: 'Acme Corp',
            projectNames: JSON.stringify(['Internal tools', 'Marketing site']),
        })
        const orgNames = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .selectOneColumn(tProject.name)
            .orderBy('result', 'asc insensitive')
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({
                id:           tOrganization.id,
                projectNames: orgNames,
            })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(a_1_.result) from (select \`name\` as result from project where organization_id = \`organization\`.id order by lower(result) asc limit 2147483647) as a_1_) as char) as projectNames from \`organization\` where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, {
            id:           number
            projectNames: string[]
        }>>()
        expect(row).toEqual({ id: 1, projectNames: ['Internal tools', 'Marketing site'] })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-order-by-asc-nulls-last-insensitive', async () => {
        ctx.mockNext({
            id: 1, name: 'Acme Corp',
            projectNames: JSON.stringify(['Internal tools', 'Marketing site']),
        })
        const orgNames = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .selectOneColumn(tProject.name)
            .orderBy('result', 'asc nulls last insensitive')
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({
                id:           tOrganization.id,
                projectNames: orgNames,
            })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(a_1_.result) from (select \`name\` as result from project where organization_id = \`organization\`.id order by result is null, lower(result) asc limit 2147483647) as a_1_) as char) as projectNames from \`organization\` where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, {
            id:           number
            projectNames: string[]
        }>>()
        expect(row).toEqual({ id: 1, projectNames: ['Internal tools', 'Marketing site'] })
    })
    */

    test('inline-aggregate-of-one-column-keeps-the-branded-element-type', async () => {
        // forUseAsInlineAggregatedArrayValue() over a single BRANDED column keeps
        // the brand on the array element type. Project 1's releases have channels
        // {stable, beta} (a custom 'ReleaseChannel'); the aggregated array is
        // ReleaseChannel[], not a widened string[]. The inner aggregate has no
        // order by, so sort before comparing.
        ctx.mockNext({ id: 1, channels: JSON.stringify(['stable', 'beta']) })
        const channels = ctx.conn
            .subSelectUsing(tProject)
            .from(tProjectRelease)
            .where(tProjectRelease.projectId.equals(tProject.id))
            .selectOneColumn(tProjectRelease.channel)
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tProject).where(tProject.id.equals(1)).select({ id: tProject.id, channels }).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, cast((select json_arrayagg(channel) from project_release where project_id = project.id) as char) as channels from project where id = ?"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; channels: ReleaseChannel[] }>>()
        expect({ ...row, channels: [...row.channels].sort() }).toEqual({ id: 1, channels: ['beta', 'stable'] })
    })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-of-compound-union', async () => {
        // A compound (UNION) select used as the inline aggregated array. The
        // compound is one of the wrap triggers, so the builder wraps it with the
        // aggregate-over-subquery form. The two arms (the org's active and
        // archived projects) union back to all of the org's projects. The inner
        // select has no order by, so sort before comparing.
        ctx.mockNext({
            id: 1, name: 'Acme Corp',
            projects: JSON.stringify([
                { id: 1, name: 'Marketing site' },
                { id: 2, name: 'Internal tools' },
            ]),
        })
        const orgProjects = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id)).and(tProject.archivedAt.isNull())
            .select({ id: tProject.id, name: tProject.name })
            .union(
                ctx.conn.subSelectUsing(tOrganization).from(tProject)
                    .where(tProject.organizationId.equals(tOrganization.id)).and(tProject.archivedAt.isNotNull())
                    .select({ id: tProject.id, name: tProject.name }),
            )
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({
                id:       tOrganization.id,
                name:     tOrganization.name,
                projects: orgProjects,
            })
            .executeSelectOne()
        assertType<Exact<typeof row, {
            id:       number
            name:     string
            projects: Array<{ id: number; name: string }>
        }>>()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, \`name\` as \`name\`, cast((select json_arrayagg(json_object('id', a_1_.id, 'name', a_1_.\`name\`)) from (select id as id, \`name\` as \`name\` from project where organization_id = \`organization\`.id and archived_at is null union select id as id, \`name\` as \`name\` from project where organization_id = \`organization\`.id and archived_at is not null) as a_1_) as char) as projects from \`organization\` where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        expect({ ...row, projects: [...row.projects].sort((a, b) => a.id - b.id) }).toEqual({
            id: 1, name: 'Acme Corp',
            projects: [
                { id: 1, name: 'Marketing site' },
                { id: 2, name: 'Internal tools' },
            ],
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-of-compound-union-with-order-by', async () => {
        // A compound (UNION) with its own `orderBy`, used as the inline aggregated
        // array: the order by stays inside the derived table the JSON aggregate
        // reads, so the array keeps that order. Org 2 has project 3 'Public API'
        // (active, first arm) and project 4 'Legacy app' (archived, second arm);
        // ordered by name the array is project 4 then project 3, which is neither
        // the id order nor the order of the arms. The order is what this test
        // proves, so the array is compared as returned.
        ctx.mockNext({
            id: 2, name: 'Globex Ltd',
            projects: JSON.stringify([
                { id: 4, name: 'Legacy app' },
                { id: 3, name: 'Public API' },
            ]),
        })
        const orgProjects = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id)).and(tProject.archivedAt.isNull())
            .select({ id: tProject.id, name: tProject.name })
            .union(
                ctx.conn.subSelectUsing(tOrganization).from(tProject)
                    .where(tProject.organizationId.equals(tOrganization.id)).and(tProject.archivedAt.isNotNull())
                    .select({ id: tProject.id, name: tProject.name }),
            )
            .orderBy('name')
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(2))
            .select({
                id:       tOrganization.id,
                name:     tOrganization.name,
                projects: orgProjects,
            })
            .executeSelectOne()
        assertType<Exact<typeof row, {
            id:       number
            name:     string
            projects: Array<{ id: number; name: string }>
        }>>()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, name as name, cast((select json_arrayagg(json_object('id', a_1_.id, 'name', a_1_.name)) from (select id as id, name as name from project where organization_id = organization.id and archived_at is null union select id as id, name as name from project where organization_id = organization.id and archived_at is not null order by name limit 2147483647) as a_1_) as char) as projects from organization where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
        expect(row).toEqual({
            id: 2, name: 'Globex Ltd',
            projects: [
                { id: 4, name: 'Legacy app' },
                { id: 3, name: 'Public API' },
            ],
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-of-one-column-compound-union-with-order-by', async () => {
        // The one-column form: each arm selects the expression `name || ' / ' ||
        // slug`, and the union is ordered by its `result` column inside the
        // derived table. Org 2's active project 3 ('Public API / public-api', first
        // arm) and archived project 4 ('Legacy app / legacy', second arm) come back
        // in alphabetical order, the reverse of the arms. The array is compared as
        // returned.
        ctx.mockNext({
            id: 2,
            projects: JSON.stringify(['Legacy app / legacy', 'Public API / public-api']),
        })
        const orgProjects = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id)).and(tProject.archivedAt.isNull())
            .selectOneColumn(tProject.name.concat(' / ').concat(tProject.slug))
            .union(
                ctx.conn.subSelectUsing(tOrganization).from(tProject)
                    .where(tProject.organizationId.equals(tOrganization.id)).and(tProject.archivedAt.isNotNull())
                    .selectOneColumn(tProject.name.concat(' / ').concat(tProject.slug)),
            )
            .orderBy('result')
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(2))
            .select({
                id:       tOrganization.id,
                projects: orgProjects.useEmptyArrayForNoValue(),
            })
            .executeSelectOne()
        assertType<Exact<typeof row, {
            id:       number
            projects: string[]
        }>>()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(a_1_.result) from (select concat(name, ?, slug) as result from project where organization_id = organization.id and archived_at is null union select concat(name, ?, slug) as result from project where organization_id = organization.id and archived_at is not null order by result limit 2147483647) as a_1_) as char) as projects from organization where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            " / ",
            " / ",
            2,
          ]
        `)
        expect(row).toEqual({
            id: 2,
            projects: ['Legacy app / legacy', 'Public API / public-api'],
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — recursive queries require MySQL 8.0.1+ (recursive WITH); below it the library refuses to emit them (UNSUPPORTED_QUERY), and MySQL 5.7 has no recursive CTE.
    /*
    test('inline-aggregate-of-correlated-recursive-select-over-a-chain-of-ancestors', async () => {
        // A recursive select correlated with the outer issue, used as an inline
        // aggregated array: it starts at the outer issue's parent and walks up the
        // parent chain. Inside the rollback issue 2's parent becomes issue 3 and
        // issue 3's parent becomes issue 4 (which has no parent), so issue 2 gets
        // two ancestors, the second found by the recursive step. Issue 4's NULL
        // parent_id inside its JSON element leaves `parentId` absent. The
        // recursive select has no order by, so the elements are sorted by id.
        ctx.mockNext(1)
        ctx.mockNext(1)
        ctx.mockNext({
            id: 2, parentId: 3,
            ancestors: JSON.stringify([
                { id: 3, title: 'Migrate to ESM', parentId: 4 },
                { id: 4, title: 'Document /v2/users', parentId: null },
            ]),
        })
        await ctx.withRollback(async () => {
            await ctx.conn.update(tIssue).set({ parentId: 3 }).where(tIssue.id.equals(2)).executeUpdate()
            await ctx.conn.update(tIssue).set({ parentId: 4 }).where(tIssue.id.equals(3)).executeUpdate()

            const parentIssue = tIssue.as('parentIssue')
            const ancestors = ctx.conn.subSelectUsing(tIssue)
                .from(parentIssue)
                .where(parentIssue.id.equals(tIssue.parentId))
                .select({
                    id:       parentIssue.id,
                    title:    parentIssue.title,
                    parentId: parentIssue.parentId,
                })
                .recursiveUnionAllOn((child) => child.parentId.equals(parentIssue.id))
                .forUseAsInlineAggregatedArrayValue()

            const row = await ctx.conn.selectFrom(tIssue)
                .where(tIssue.id.equals(2))
                .select({
                    id:       tIssue.id,
                    parentId: tIssue.parentId,
                    ancestors,
                })
                .executeSelectOne()

            expect(ctx.lastSql).toMatchInlineSnapshot()
            expect(ctx.lastParams).toMatchInlineSnapshot()
            assertType<Exact<typeof row, {
                id:        number
                parentId?: number
                ancestors: Array<{ id: number; title: string; parentId?: number }>
            }>>()
            expect({ ...row, ancestors: [...row.ancestors].sort((a, b) => a.id - b.id) }).toEqual({
                id: 2, parentId: 3,
                ancestors: [
                    { id: 3, title: 'Migrate to ESM', parentId: 4 },
                    { id: 4, title: 'Document /v2/users' },
                ],
            })
            expect('parentId' in row.ancestors.find((a) => a.id === 4)!).toBe(false)
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — recursive queries require MySQL 8.0.1+ (recursive WITH); below it the library refuses to emit them (UNSUPPORTED_QUERY), and MySQL 5.7 has no recursive CTE.
    /*
    test('inline-aggregate-of-uncorrelated-recursive-select-over-a-chain-of-ancestors', async () => {
        // The uncorrelated form: the recursive select starts at a fixed issue
        // (issue 3) and walks up its parent chain; the outer query only places
        // the array on issue 2. Inside the rollback issue 2's parent becomes
        // issue 3 and issue 3's parent becomes issue 4 (which has no parent), so
        // the array holds issue 3 and, from the recursive step, issue 4, whose
        // NULL parent_id leaves `parentId` absent. The recursive select has no
        // order by, so the elements are sorted by id.
        ctx.mockNext(1)
        ctx.mockNext(1)
        ctx.mockNext({
            id: 2, parentId: 3,
            ancestors: JSON.stringify([
                { id: 3, title: 'Migrate to ESM', parentId: 4 },
                { id: 4, title: 'Document /v2/users', parentId: null },
            ]),
        })
        await ctx.withRollback(async () => {
            await ctx.conn.update(tIssue).set({ parentId: 3 }).where(tIssue.id.equals(2)).executeUpdate()
            await ctx.conn.update(tIssue).set({ parentId: 4 }).where(tIssue.id.equals(3)).executeUpdate()

            const parentIssue = tIssue.as('parentIssue')
            const ancestors = ctx.conn.selectFrom(parentIssue)
                .where(parentIssue.id.equals(3))
                .select({
                    id:       parentIssue.id,
                    title:    parentIssue.title,
                    parentId: parentIssue.parentId,
                })
                .recursiveUnionAllOn((child) => child.parentId.equals(parentIssue.id))
                .forUseAsInlineAggregatedArrayValue()

            const row = await ctx.conn.selectFrom(tIssue)
                .where(tIssue.id.equals(2))
                .select({
                    id:       tIssue.id,
                    parentId: tIssue.parentId,
                    ancestors,
                })
                .executeSelectOne()

            expect(ctx.lastSql).toMatchInlineSnapshot()
            expect(ctx.lastParams).toMatchInlineSnapshot()
            assertType<Exact<typeof row, {
                id:        number
                parentId?: number
                ancestors: Array<{ id: number; title: string; parentId?: number }>
            }>>()
            expect({ ...row, ancestors: [...row.ancestors].sort((a, b) => a.id - b.id) }).toEqual({
                id: 2, parentId: 3,
                ancestors: [
                    { id: 3, title: 'Migrate to ESM', parentId: 4 },
                    { id: 4, title: 'Document /v2/users' },
                ],
            })
            expect('parentId' in row.ancestors.find((a) => a.id === 4)!).toBe(false)
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — recursive queries require MySQL 8.0.1+ (recursive WITH); below it the library refuses to emit them (UNSUPPORTED_QUERY), and MySQL 5.7 has no recursive CTE.
    /*
    test('inline-aggregate-of-recursive-select-whose-recursive-part-refers-to-the-outer-query', async () => {
        // The recursive select starts at issue 2 and walks up its parent chain,
        // and its recursive part keeps only the ancestors of the outer project.
        // Inside the rollback issue 2's parent becomes issue 3 (project 2) and
        // issue 3's parent becomes issue 4 (project 3), so project 2 gets issues
        // 2 and 3, and every other project only issue 2: its parent isn't of
        // that project. The elements are sorted by id.
        ctx.mockNext(1)
        ctx.mockNext(1)
        ctx.mockNext([
            { id: 1, chain: JSON.stringify([{ id: 2, parentId: 3 }]) },
            {
                id: 2,
                chain: JSON.stringify([
                    { id: 2, parentId: 3 },
                    { id: 3, parentId: 4 },
                ]),
            },
            { id: 3, chain: JSON.stringify([{ id: 2, parentId: 3 }]) },
            { id: 4, chain: JSON.stringify([{ id: 2, parentId: 3 }]) },
        ])
        await ctx.withRollback(async () => {
            await ctx.conn.update(tIssue).set({ parentId: 3 }).where(tIssue.id.equals(2)).executeUpdate()
            await ctx.conn.update(tIssue).set({ parentId: 4 }).where(tIssue.id.equals(3)).executeUpdate()

            const parentIssue = tIssue.as('parentIssue')
            const chain = ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(2))
                .select({ id: tIssue.id, parentId: tIssue.parentId })
                .recursiveUnionAll((child) =>
                    ctx.conn
                        .subSelectUsing(tProject)
                        .from(parentIssue)
                        .join(child)
                        .on(child.parentId.equals(parentIssue.id))
                        .where(parentIssue.projectId.equals(tProject.id))
                        .select({ id: parentIssue.id, parentId: parentIssue.parentId }),
                )
                .forUseAsInlineAggregatedArrayValue()

            const result = await ctx.conn.selectFrom(tProject).select({ id: tProject.id, chain }).orderBy('id').executeSelectMany()

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select id as id, cast((with recursive recursive_select_1 as (select id as id, parent_id as parentId from issue where id = ? union all select parentIssue.id as id, parentIssue.parent_id as parentId from issue as parentIssue join recursive_select_1 on recursive_select_1.parentId = parentIssue.id where parentIssue.project_id = project.id) select json_arrayagg(json_object('id', id, 'parentId', parentId)) from recursive_select_1) as char) as chain from project order by id"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot()
            assertType<Exact<typeof result, Array<{ id: number; chain: Array<{ id: number; parentId?: number }> }>>>()
            expect(result.map((row) => ({ ...row, chain: [...row.chain].sort((a, b) => a.id - b.id) }))).toEqual([
                { id: 1, chain: [{ id: 2, parentId: 3 }] },
                {
                    id: 2,
                    chain: [
                        { id: 2, parentId: 3 },
                        { id: 3, parentId: 4 },
                    ],
                },
                { id: 3, chain: [{ id: 2, parentId: 3 }] },
                { id: 4, chain: [{ id: 2, parentId: 3 }] },
            ])
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    //     test('inline-aggregate-of-compound-union-with-customize-query-survives-in-derived-table', async () => {
    //         // A compound (UNION) consumed via `forUseAsInlineAggregatedArrayValue()` that
    //         // also carries `.customizeQuery({...})`. The compound is wrapped in a derived
    //         // table `(...) as a_1_`, and the compound’s `beforeQuery` / `afterQuery` hooks
    //         // land INSIDE that derived table, bracketing the union. The union returns the
    //         // org’s active + archived projects; the inner select has no order by, so sort
    //         // before comparing.
    //         ctx.mockNext({
    //             id: 1, name: 'Acme Corp',
    //             projects: JSON.stringify([
    //                 { id: 1, name: 'Marketing site' },
    //                 { id: 2, name: 'Internal tools' },
    //             ]),
    //         })
    //         const orgProjects = ctx.conn.subSelectUsing(tOrganization).from(tProject)
    //             .where(tProject.organizationId.equals(tOrganization.id)).and(tProject.archivedAt.isNull())
    //             .select({ id: tProject.id, name: tProject.name })
    //             .union(
    //                 ctx.conn.subSelectUsing(tOrganization).from(tProject)
    //                     .where(tProject.organizationId.equals(tOrganization.id)).and(tProject.archivedAt.isNotNull())
    //                     .select({ id: tProject.id, name: tProject.name }),
    //             )
    //             .customizeQuery({
    //                 beforeQuery: ctx.conn.rawFragment`/* agg-head */ `,
    //                 afterQuery:  ctx.conn.rawFragment` /* agg-tail */`,
    //             })
    //             .forUseAsInlineAggregatedArrayValue()
    //
    //         const row = await ctx.conn.selectFrom(tOrganization)
    //             .where(tOrganization.id.equals(1))
    //             .select({
    //                 id:       tOrganization.id,
    //                 name:     tOrganization.name,
    //                 projects: orgProjects,
    //             })
    //             .executeSelectOne()
    //         assertType<Exact<typeof row, {
    //             id:       number
    //             name:     string
    //             projects: Array<{ id: number; name: string }>
    //         }>>()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, \`name\` as \`name\`, cast((select json_arrayagg(json_object('id', a_1_.id, 'name', a_1_.\`name\`)) from (/* agg-head */  select id as id, \`name\` as \`name\` from project where organization_id = \`organization\`.id and archived_at is null union select id as id, \`name\` as \`name\` from project where organization_id = \`organization\`.id and archived_at is not null  /* agg-tail */) as a_1_) as char) as projects from \`organization\` where id = ?"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             1,
    //           ]
    //         `)
    //         expect({ ...row, projects: [...row.projects].sort((a, b) => a.id - b.id) }).toEqual({
    //             id: 1, name: 'Acme Corp',
    //             projects: [
    //                 { id: 1, name: 'Marketing site' },
    //                 { id: 2, name: 'Internal tools' },
    //             ],
    //         })
    //     })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-of-distinct-one-column', async () => {
        // A `select distinct` source consumed via forUseAsInlineAggregatedArrayValue().
        // `distinct` is a wrap trigger (like group by / having / compound), so the
        // builder wraps the inner select in the aggregate-over-derived-table form:
        // json_agg(...) from (select distinct ...) as a_1_. Project 1 has issue 1
        // (open) and issue 2 (in_progress); the distinct statuses are
        // {open, in_progress}. The inner aggregate has no order by, so sort before
        // comparing.
        ctx.mockNext({ id: 1, statuses: JSON.stringify(['open', 'in_progress']) })
        const distinctStatuses = ctx.conn.subSelectDistinctUsing(tProject).from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .selectOneColumn(tIssue.status)
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tProject)
            .where(tProject.id.equals(1))
            .select({ id: tProject.id, statuses: distinctStatuses })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(a_1_.result) from (select distinct \`status\` as result from issue where project_id = project.id) as a_1_) as char) as statuses from project where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; statuses: string[] }>>()
        expect({ ...row, statuses: [...row.statuses].sort() }).toEqual({ id: 1, statuses: ['in_progress', 'open'] })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-of-distinct-object', async () => {
        // The distinct-source wrap with a multi-column projection → object array.
        // Project 1's issues have {status, priority} pairs {(open, 2), (in_progress,
        // 1)}, both distinct. The inner aggregate is unordered, so sort before
        // comparing.
        ctx.mockNext({
            id: 1,
            issueKinds: JSON.stringify([
                { status: 'in_progress', priority: 1 },
                { status: 'open', priority: 2 },
            ]),
        })
        const distinctKinds = ctx.conn.subSelectDistinctUsing(tProject).from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .select({ status: tIssue.status, priority: tIssue.priority })
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tProject)
            .where(tProject.id.equals(1))
            .select({ id: tProject.id, issueKinds: distinctKinds })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(json_object('status', a_1_.\`status\`, 'priority', a_1_.priority)) from (select distinct \`status\` as \`status\`, priority as priority from issue where project_id = project.id) as a_1_) as char) as issueKinds from project where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, {
            id:         number
            issueKinds: Array<{ status: string; priority: number }>
        }>>()
        expect({ ...row, issueKinds: [...row.issueKinds].sort((a, b) => a.priority - b.priority) }).toEqual({
            id: 1,
            issueKinds: [
                { status: 'in_progress', priority: 1 },
                { status: 'open', priority: 2 },
            ],
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-with-group-by-projecting-optionals-as-nullable', async () => {
        // The `projectingOptionalValuesAsNullable()` marker coexists with a `group by`
        // wrap: it is applied right after `select(...)`, before `group by`, and survives
        // into the aggregate-over-derived-table wrap. The optional group key `assigneeId`
        // (a nullable column) surfaces present-as-null for the unassigned group instead of
        // being dropped. Org 1 owns issues 1 (assignee 1), 2 (assignee 2), 3 (assignee
        // NULL) → three groups each of count 1; the inner aggregate is unordered, so sort
        // before comparing.
        ctx.mockNext({
            id: 1, name: 'Acme Corp',
            byAssignee: JSON.stringify([
                { assigneeId: 1, count: 1 },
                { assigneeId: 2, count: 1 },
                { assigneeId: null, count: 1 },
            ]),
        })
        const byAssignee = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .innerJoin(tIssue).on(tIssue.projectId.equals(tProject.id))
            .where(tProject.organizationId.equals(tOrganization.id))
            .select({ assigneeId: tIssue.assigneeId, count: ctx.conn.count(tIssue.id) })
            .projectingOptionalValuesAsNullable()
            .groupBy('assigneeId')
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({ id: tOrganization.id, name: tOrganization.name, byAssignee })
            .executeSelectOne()
        assertType<Exact<typeof row, {
            id:         number
            name:       string
            byAssignee: Array<{ assigneeId: number | null; count: number }>
        }>>()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, \`name\` as \`name\`, cast((select json_arrayagg(json_object('assigneeId', a_1_.assigneeId, 'count', a_1_.count)) from (select issue.assignee_id as assigneeId, count(issue.id) as count from project inner join issue on issue.project_id = project.id where project.organization_id = \`organization\`.id group by issue.assignee_id) as a_1_) as char) as byAssignee from \`organization\` where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        expect({ ...row, byAssignee: [...row.byAssignee].sort((a, b) => (a.assigneeId ?? -1) - (b.assigneeId ?? -1)) }).toEqual({
            id: 1, name: 'Acme Corp',
            byAssignee: [
                { assigneeId: null, count: 1 },
                { assigneeId: 1, count: 1 },
                { assigneeId: 2, count: 1 },
            ],
        })
        // The unassigned group's `assigneeId` is PRESENT as null (not absent).
        const nullGroup = row.byAssignee.find(g => g.assigneeId === null)!
        expect('assigneeId' in nullGroup).toBe(true)
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-with-having-projecting-optionals-as-nullable', async () => {
        // The nullable marker coexisting with a `having` wrap (a `group by` is required
        // before `having`). `having count(...) > 0` keeps every group, and the optional
        // group key `assigneeId` still surfaces present-as-null for the unassigned group
        // through the wrap. Same org-1 grouping; the inner aggregate is unordered.
        ctx.mockNext({
            id: 1, name: 'Acme Corp',
            byAssignee: JSON.stringify([
                { assigneeId: 1, count: 1 },
                { assigneeId: 2, count: 1 },
                { assigneeId: null, count: 1 },
            ]),
        })
        const byAssignee = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .innerJoin(tIssue).on(tIssue.projectId.equals(tProject.id))
            .where(tProject.organizationId.equals(tOrganization.id))
            .select({ assigneeId: tIssue.assigneeId, count: ctx.conn.count(tIssue.id) })
            .projectingOptionalValuesAsNullable()
            .groupBy('assigneeId')
            .having(ctx.conn.count(tIssue.id).greaterThan(0))
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({ id: tOrganization.id, name: tOrganization.name, byAssignee })
            .executeSelectOne()
        assertType<Exact<typeof row, {
            id:         number
            name:       string
            byAssignee: Array<{ assigneeId: number | null; count: number }>
        }>>()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, \`name\` as \`name\`, cast((select json_arrayagg(json_object('assigneeId', a_1_.assigneeId, 'count', a_1_.count)) from (select issue.assignee_id as assigneeId, count(issue.id) as count from project inner join issue on issue.project_id = project.id where project.organization_id = \`organization\`.id group by issue.assignee_id having count(issue.id) > ?) as a_1_) as char) as byAssignee from \`organization\` where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            1,
          ]
        `)
        expect({ ...row, byAssignee: [...row.byAssignee].sort((a, b) => (a.assigneeId ?? -1) - (b.assigneeId ?? -1)) }).toEqual({
            id: 1, name: 'Acme Corp',
            byAssignee: [
                { assigneeId: null, count: 1 },
                { assigneeId: 1, count: 1 },
                { assigneeId: 2, count: 1 },
            ],
        })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-of-distinct-object-projecting-optionals-as-nullable', async () => {
        // The nullable marker coexisting with a `select distinct` wrap. The distinct
        // (status, body) pairs of project 1's issues surface the optional `body` leaf
        // present-as-null for the null-body row. Issues 1 (open, body NULL) and 2
        // (in_progress, 'Use new tokens') give two distinct pairs; the inner aggregate is
        // unordered, so sort before comparing.
        ctx.mockNext({
            id: 1,
            kinds: JSON.stringify([
                { status: 'open', body: null },
                { status: 'in_progress', body: 'Use new tokens' },
            ]),
        })
        const kinds = ctx.conn.subSelectDistinctUsing(tProject).from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .select({ status: tIssue.status, body: tIssue.body })
            .projectingOptionalValuesAsNullable()
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tProject)
            .where(tProject.id.equals(1))
            .select({ id: tProject.id, kinds })
            .executeSelectOne()

        assertType<Exact<typeof row, {
            id:    number
            kinds: Array<{ status: string; body: string | null }>
        }>>()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(json_object('status', a_1_.\`status\`, 'body', a_1_.body)) from (select distinct \`status\` as \`status\`, body as body from issue where project_id = project.id) as a_1_) as char) as kinds from project where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        expect({ ...row, kinds: [...row.kinds].sort((a, b) => a.status.localeCompare(b.status)) }).toEqual({
            id: 1,
            kinds: [
                { status: 'in_progress', body: 'Use new tokens' },
                { status: 'open', body: null },
            ],
        })
        // The null-body distinct row surfaces `body` present-as-null (not absent).
        const openRow = row.kinds.find(k => k.status === 'open')!
        expect('body' in openRow).toBe(true)
        expect(openRow.body).toBe(null)
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — recursive queries require MySQL 8.0.1+ (recursive WITH); below it the library refuses to emit them (UNSUPPORTED_QUERY), and MySQL 5.7 has no recursive CTE.
    /*
    test('inline-aggregate-of-recursive-union-projecting-optionals-as-nullable', async () => {
        // The nullable marker coexisting with a recursive-union wrap: the marker is applied
        // on the anchor select (before `recursiveUnionAllOn`) and is copied onto the
        // recursive builder, so the optional `body` leaf surfaces present-as-null through
        // the recursive CTE consumed as an inline aggregate. Every seeded issue has a NULL
        // parent_id, so the traversal from issue 1 yields a one-element array; issue 1's
        // body is NULL → present as null.
        const expected = { id: 1, tree: [{ id: 1, title: 'Update hero copy', body: null }] }
        ctx.mockNext(expected)
        const tree = ctx.conn.selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .select({ id: tIssue.id, title: tIssue.title, body: tIssue.body })
            .projectingOptionalValuesAsNullable()
            .recursiveUnionAllOn((child) => tIssue.parentId.equals(child.id))
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tProject)
            .where(tProject.id.equals(1))
            .select({ id: tProject.id, tree })
            .executeSelectOne()

        assertType<Exact<typeof row, {
            id:   number
            tree: Array<{ id: number; title: string; body: string | null }>
        }>>()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"with recursive recursive_select_1 as (select id as id, title as title, body as body from issue where id = ? union all select issue.id as id, issue.title as title, issue.body as body from issue join recursive_select_1 on issue.parent_id = recursive_select_1.id) select id as id, cast((select json_arrayagg(json_object('id', id, 'title', title, 'body', body)) from recursive_select_1) as char) as tree from project where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            1,
          ]
        `)
        expect(row).toEqual(expected)
        // Issue 1's null body is PRESENT as null through the recursive wrap.
        expect('body' in row.tree[0]!).toBe(true)
        expect(row.tree[0]!.body).toBe(null)
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-of-compound-union-projecting-optionals-as-nullable', async () => {
        // The nullable marker applied on BOTH arms BEFORE `.union(...)`, consumed as an
        // inline aggregated array. The compound builder inherits the arms' nullable-
        // projection flag, so an optional `body` leaf surfaces present-as-null (rather than
        // being dropped) through the union wrap. Arm 1 = project 1's issue 1 (body NULL);
        // arm 2 = its issue 2 (body 'Use new tokens'). The inner aggregate is unordered, so
        // sort before comparing.
        ctx.mockNext({
            pid: 1,
            issues: JSON.stringify([
                { title: 'Update hero copy', body: null },
                { title: 'Redesign navbar', body: 'Use new tokens' },
            ]),
        })
        const issues = ctx.conn.subSelectUsing(tProject).from(tIssue)
            .where(tIssue.projectId.equals(tProject.id)).and(tIssue.id.equals(1))
            .select({ title: tIssue.title, body: tIssue.body })
            .projectingOptionalValuesAsNullable()
            .union(
                ctx.conn.subSelectUsing(tProject).from(tIssue)
                    .where(tIssue.projectId.equals(tProject.id)).and(tIssue.id.equals(2))
                    .select({ title: tIssue.title, body: tIssue.body })
                    .projectingOptionalValuesAsNullable(),
            )
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tProject)
            .where(tProject.id.equals(1))
            .select({ pid: tProject.id, issues })
            .executeSelectOne()
        assertType<Exact<typeof row, {
            pid:    number
            issues: Array<{ title: string; body: string | null }>
        }>>()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as pid, cast((select json_arrayagg(json_object('title', a_2_.title, 'body', a_2_.body)) from (select title as title, body as body from issue where project_id = project.id and id = ? union select title as title, body as body from issue where project_id = project.id and id = ?) as a_2_) as char) as issues from project where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            2,
            1,
          ]
        `)
        expect({ ...row, issues: [...row.issues].sort((a, b) => a.title.localeCompare(b.title)) }).toEqual({
            pid: 1,
            issues: [
                { title: 'Redesign navbar', body: 'Use new tokens' },
                { title: 'Update hero copy', body: null },
            ],
        })
        // Issue 1's null body is present as null even though the marker was applied on the
        // arms before the union.
        const issue1 = row.issues.find(i => i.title === 'Update hero copy')!
        expect('body' in issue1).toBe(true)
        expect(issue1.body).toBe(null)
    })
    */

    test('inline-aggregate-of-compound-union-rule2-left-join-leaf-projecting-optionals-as-nullable', async () => {
        // A compound (union) consumed as an inline aggregated array whose element-top
        // leaf is a RULE-2 leaf from a LEFT-JOINED table (`name` = the issue's assignee
        // full name), tagged `.projectingOptionalValuesAsNullable()` on BOTH arms before
        // the union. The compound preserves the arms' nullable projection, so on a join
        // miss the inline aggregate keeps the element and surfaces `name` PRESENT-null
        // rather than dropping the element. Arm 1 = issue 2 (assignee Grace Hopper →
        // present); arm 2 = issue 3 (assignee NULL → left-join miss → null). The inner
        // aggregate is unordered, so sort before comparing.
        ctx.mockNext({ names: JSON.stringify([{ name: 'Grace Hopper' }, { name: null }]) })
        const tAssignee = tAppUser.forUseInLeftJoin()
        const names = ctx.conn
            .selectFrom(tIssue)
            .leftJoin(tAssignee)
            .on(tAssignee.id.equals(tIssue.assigneeId))
            .where(tIssue.id.equals(2))
            .select({ name: tAssignee.fullName })
            .projectingOptionalValuesAsNullable()
            .union(
                ctx.conn
                    .selectFrom(tIssue)
                    .leftJoin(tAssignee)
                    .on(tAssignee.id.equals(tIssue.assigneeId))
                    .where(tIssue.id.equals(3))
                    .select({ name: tAssignee.fullName })
                    .projectingOptionalValuesAsNullable(),
            )
            .forUseAsInlineAggregatedArrayValue()
        const row = await ctx.conn.selectFromNoTable().select({ names }).executeSelectOne()

        assertType<
            Exact<
                typeof row,
                {
                    names: Array<{ name: string | null }>
                }
            >
        >()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select cast((select json_arrayagg(json_object('name', _array_1_.name)) from (select app_user.full_name as name from issue left join app_user on app_user.id = issue.assignee_id where issue.id = ? union select app_user.full_name as name from issue left join app_user on app_user.id = issue.assignee_id where issue.id = ?) as _array_1_) as char) as names"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
            3,
          ]
        `)
        expect({ names: [...row.names].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '')) }).toEqual({
            names: [{ name: null }, { name: 'Grace Hopper' }],
        })
        // The join-miss element is PRESENT with `name === null` through the union wrap.
        const missRow = row.names.find((n) => n.name === null)!
        expect('name' in missRow).toBe(true)
        expect(missRow.name).toBe(null)
    })

    test('inline-aggregate-of-compound-union-rule1-gate-leaf-projecting-optionals-as-nullable', async () => {
        // A compound (union) consumed as an inline aggregated array with a RULE-1 gate
        // leaf: both arms project `ref = tIssue.body.asRequiredInOptionalObject()` (a
        // requiredInOptionalObject gate) plus an optional `assigneeId` sibling, tagged
        // `.projectingOptionalValuesAsNullable()` before the union. The inline aggregate
        // keeps the gate-null element and, under the nullable projector, surfaces the
        // gate `ref` PRESENT-null (typed `string | null`, not the dropping
        // `aggregateAsArray` non-null shape). Arm 1 = issue 1 (body NULL → gate miss);
        // arm 2 = issue 2 (body 'Use new tokens'). Unordered inner aggregate → sort
        // before comparing.
        ctx.mockNext({
            items: JSON.stringify([
                { ref: null, assigneeId: 1 },
                { ref: 'Use new tokens', assigneeId: 2 },
            ]),
        })
        const items = ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .select({ ref: tIssue.body.asRequiredInOptionalObject(), assigneeId: tIssue.assigneeId })
            .projectingOptionalValuesAsNullable()
            .union(
                ctx.conn
                    .selectFrom(tIssue)
                    .where(tIssue.id.equals(2))
                    .select({ ref: tIssue.body.asRequiredInOptionalObject(), assigneeId: tIssue.assigneeId })
                    .projectingOptionalValuesAsNullable(),
            )
            .forUseAsInlineAggregatedArrayValue()
        const row = await ctx.conn.selectFromNoTable().select({ items }).executeSelectOne()

        assertType<
            Exact<
                typeof row,
                {
                    items: Array<{ ref: string | null; assigneeId: number | null }>
                }
            >
        >()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select cast((select json_arrayagg(json_object('ref', _array_1_.ref, 'assigneeId', _array_1_.assigneeId)) from (select body as ref, assignee_id as assigneeId from issue where id = ? union select body as ref, assignee_id as assigneeId from issue where id = ?) as _array_1_) as char) as items"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            2,
          ]
        `)
        expect({ items: [...row.items].sort((a, b) => a.assigneeId! - b.assigneeId!) }).toEqual({
            items: [
                { ref: null, assigneeId: 1 },
                { ref: 'Use new tokens', assigneeId: 2 },
            ],
        })
        // The gate-null element is KEPT with `ref === null` present (non-dropping inline
        // runtime), through the union wrap.
        const gateNull = row.items.find((i) => i.assigneeId === 1)!
        expect('ref' in gateNull).toBe(true)
        expect(gateNull.ref).toBe(null)
    })

    test('inline-aggregate-nested-inside-inline-aggregate-element', async () => {
        // A nested aggregate-of-aggregate: an inline aggregated-array element (`projects`,
        // one per project of the org) that ITSELF contains a nested inline aggregated
        // array leaf (`issues`, one per issue of that project). The runtime recursion
        // over the nested `forUseAsInlineAggregatedArrayValue()` builds a nested
        // `json_agg(... json_agg(...) ...)` scalar subquery. Org 1 owns project 1
        // (issues 1, 2) and project 2 (issue 3); json_agg order is engine-defined, so
        // both array levels are sorted before comparing.
        ctx.mockNext({
            orgId: 1,
            projects: JSON.stringify([
                { pid: 1, issues: [{ iid: 1 }, { iid: 2 }] },
                { pid: 2, issues: [{ iid: 3 }] },
            ]),
        })
        const projects = ctx.conn
            .subSelectUsing(tOrganization)
            .from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .select({
                pid: tProject.id,
                issues: ctx.conn
                    .subSelectUsing(tProject)
                    .from(tIssue)
                    .where(tIssue.projectId.equals(tProject.id))
                    .select({ iid: tIssue.id })
                    .forUseAsInlineAggregatedArrayValue(),
            })
            .forUseAsInlineAggregatedArrayValue()
        const row = await ctx.conn.selectFrom(tOrganization).where(tOrganization.id.equals(1)).select({ orgId: tOrganization.id, projects }).executeSelectOne()

        assertType<
            Exact<
                typeof row,
                {
                    orgId: number
                    projects: Array<{ pid: number; issues: Array<{ iid: number }> }>
                }
            >
        >()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as orgId, cast((select json_arrayagg(json_object('pid', id, 'issues', (select json_arrayagg(json_object('iid', id)) from issue where project_id = project.id))) from project where organization_id = organization.id) as char) as projects from organization where id = ?"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        const sorted = {
            ...row,
            projects: [...row.projects].map((p) => ({ ...p, issues: [...p.issues].sort((a, b) => a.iid - b.iid) })).sort((a, b) => a.pid - b.pid),
        }
        expect(sorted).toEqual({
            orgId: 1,
            projects: [
                { pid: 1, issues: [{ iid: 1 }, { iid: 2 }] },
                { pid: 2, issues: [{ iid: 3 }] },
            ],
        })
    })

    test('aggregate-as-array-of-one-column-wrapping-inline-object-aggregate-projecting-nullable', async () => {
        // An OUTER `aggregateAsArrayOfOneColumn(...)` wrapping an INNER inline object-aggregate
        // built with `projectingOptionalValuesAsNullable()`. The doubly-nested element keeps its
        // optional `body` leaf present-as-`null` through the outer aggregate. Emits the inline
        // form `json_agg((select json_agg(…) …))`. Project 1 has issues 1 (body null) and 2, so
        // the single grouped row nests one inner array.
        ctx.mockNext([
            {
                pid: 1,
                nested: [
                    [
                        { id: 1, body: null },
                        { id: 2, body: 'Use new tokens' },
                    ],
                ],
            },
        ])
        const inner = ctx.conn
            .subSelectUsing(tProject)
            .from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .select({ id: tIssue.id, body: tIssue.body })
            .projectingOptionalValuesAsNullable()
            .forUseAsInlineAggregatedArrayValue()
        const nested = ctx.conn.aggregateAsArrayOfOneColumn(inner)
        const rows = await ctx.conn.selectFrom(tProject).where(tProject.id.equals(1)).select({ pid: tProject.id, nested }).groupBy('pid').executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as pid, cast(json_arrayagg((select json_arrayagg(json_object('id', id, 'body', body)) from issue where project_id = project.id)) as char) as nested from project where id = ? group by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ pid: number; nested: Array<Array<{ id: number; body: string | null }>> }>>>()
        const inners = rows[0]!.nested.map((arr) => [...arr].sort((a, b) => a.id - b.id))
        expect('body' in inners[0]![0]!).toBe(true)
        expect(rows).toEqual([
            {
                pid: 1,
                nested: [
                    [
                        { id: 1, body: null },
                        { id: 2, body: 'Use new tokens' },
                    ],
                ],
            },
        ])
    })

    // Order-by MODES on an inline aggregate, one per remaining ordering; each
    // mode's emitted SQL is pinned by the snapshot below. Org 1 owns 'Marketing
    // site' and 'Internal tools' (both non-null, distinct first letters), so the
    // nulls and insensitivity modifiers don't reorder the two elements — only
    // asc vs desc.
    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-order-by-asc', async () => {
        ctx.mockNext({ id: 1, projectNames: JSON.stringify(['Internal tools', 'Marketing site']) })
        const orgNames = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .selectOneColumn(tProject.name)
            .orderBy('result', 'asc')
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({ id: tOrganization.id, projectNames: orgNames })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(a_1_.result) from (select \`name\` as result from project where organization_id = \`organization\`.id order by result asc limit 2147483647) as a_1_) as char) as projectNames from \`organization\` where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; projectNames: string[] }>>()
        expect(row).toEqual({ id: 1, projectNames: ['Internal tools', 'Marketing site'] })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-order-by-asc-nulls-first', async () => {
        ctx.mockNext({ id: 1, projectNames: JSON.stringify(['Internal tools', 'Marketing site']) })
        const orgNames = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .selectOneColumn(tProject.name)
            .orderBy('result', 'asc nulls first')
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({ id: tOrganization.id, projectNames: orgNames })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(a_1_.result) from (select \`name\` as result from project where organization_id = \`organization\`.id order by result asc limit 2147483647) as a_1_) as char) as projectNames from \`organization\` where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; projectNames: string[] }>>()
        expect(row).toEqual({ id: 1, projectNames: ['Internal tools', 'Marketing site'] })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-order-by-desc', async () => {
        ctx.mockNext({ id: 1, projectNames: JSON.stringify(['Marketing site', 'Internal tools']) })
        const orgNames = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .selectOneColumn(tProject.name)
            .orderBy('result', 'desc')
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({ id: tOrganization.id, projectNames: orgNames })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(a_1_.result) from (select \`name\` as result from project where organization_id = \`organization\`.id order by result desc limit 2147483647) as a_1_) as char) as projectNames from \`organization\` where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; projectNames: string[] }>>()
        expect(row).toEqual({ id: 1, projectNames: ['Marketing site', 'Internal tools'] })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-order-by-desc-nulls-last', async () => {
        ctx.mockNext({ id: 1, projectNames: JSON.stringify(['Marketing site', 'Internal tools']) })
        const orgNames = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .selectOneColumn(tProject.name)
            .orderBy('result', 'desc nulls last')
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({ id: tOrganization.id, projectNames: orgNames })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(a_1_.result) from (select \`name\` as result from project where organization_id = \`organization\`.id order by result desc limit 2147483647) as a_1_) as char) as projectNames from \`organization\` where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; projectNames: string[] }>>()
        expect(row).toEqual({ id: 1, projectNames: ['Marketing site', 'Internal tools'] })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-order-by-insensitive', async () => {
        ctx.mockNext({ id: 1, projectNames: JSON.stringify(['Internal tools', 'Marketing site']) })
        const orgNames = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .selectOneColumn(tProject.name)
            .orderBy('result', 'insensitive')
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({ id: tOrganization.id, projectNames: orgNames })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(a_1_.result) from (select \`name\` as result from project where organization_id = \`organization\`.id order by lower(result) limit 2147483647) as a_1_) as char) as projectNames from \`organization\` where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; projectNames: string[] }>>()
        expect(row).toEqual({ id: 1, projectNames: ['Internal tools', 'Marketing site'] })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-order-by-desc-insensitive', async () => {
        ctx.mockNext({ id: 1, projectNames: JSON.stringify(['Marketing site', 'Internal tools']) })
        const orgNames = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .selectOneColumn(tProject.name)
            .orderBy('result', 'desc insensitive')
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({ id: tOrganization.id, projectNames: orgNames })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(a_1_.result) from (select \`name\` as result from project where organization_id = \`organization\`.id order by lower(result) desc limit 2147483647) as a_1_) as char) as projectNames from \`organization\` where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; projectNames: string[] }>>()
        expect(row).toEqual({ id: 1, projectNames: ['Marketing site', 'Internal tools'] })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-order-by-desc-nulls-last-insensitive', async () => {
        ctx.mockNext({ id: 1, projectNames: JSON.stringify(['Marketing site', 'Internal tools']) })
        const orgNames = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .selectOneColumn(tProject.name)
            .orderBy('result', 'desc nulls last insensitive')
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({ id: tOrganization.id, projectNames: orgNames })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(a_1_.result) from (select \`name\` as result from project where organization_id = \`organization\`.id order by lower(result) desc limit 2147483647) as a_1_) as char) as projectNames from \`organization\` where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; projectNames: string[] }>>()
        expect(row).toEqual({ id: 1, projectNames: ['Marketing site', 'Internal tools'] })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-order-by-desc-nulls-first-insensitive', async () => {
        ctx.mockNext({ id: 1, projectNames: JSON.stringify(['Marketing site', 'Internal tools']) })
        const orgNames = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .selectOneColumn(tProject.name)
            .orderBy('result', 'desc nulls first insensitive')
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({ id: tOrganization.id, projectNames: orgNames })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(a_1_.result) from (select \`name\` as result from project where organization_id = \`organization\`.id order by result is not null, lower(result) desc limit 2147483647) as a_1_) as char) as projectNames from \`organization\` where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; projectNames: string[] }>>()
        expect(row).toEqual({ id: 1, projectNames: ['Marketing site', 'Internal tools'] })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-with-limit-and-no-order-by', async () => {
        // `limit` with no `order by` caps the element count without fixing which
        // elements come back; org 1 owns two projects, so a cap of 5 keeps both.
        // The order of the elements is unspecified, so sort before comparing.
        ctx.mockNext({ id: 1, projectNames: JSON.stringify(['Marketing site', 'Internal tools']) })
        const orgNames = ctx.conn.subSelectUsing(tOrganization).from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .selectOneColumn(tProject.name)
            .limit(5)
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({ id: tOrganization.id, projectNames: orgNames })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(a_1_.result) from (select \`name\` as result from project where organization_id = \`organization\`.id limit ?) as a_1_) as char) as projectNames from \`organization\` where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            5,
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; projectNames: string[] }>>()
        expect({ ...row, projectNames: [...row.projectNames].sort() }).toEqual({ id: 1, projectNames: ['Internal tools', 'Marketing site'] })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-order-by-value-source-then-raw-fragment', async () => {
        // Two order-by entries — a value source with an explicit mode, then a raw
        // fragment — inside the aggregated array. Project 1's issues: 1 'Update
        // hero copy' (priority 2) and 2 'Redesign navbar' (priority 1); priority
        // descending puts issue 1 first, the id is the tiebreaker.
        ctx.mockNext({ id: 1, titles: JSON.stringify(['Update hero copy', 'Redesign navbar']) })
        const titles = ctx.conn.subSelectUsing(tProject).from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .selectOneColumn(tIssue.title)
            .orderBy(tIssue.priority, 'desc')
            .orderBy(ctx.conn.rawFragment`${tIssue.id}`)
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tProject)
            .where(tProject.id.equals(1))
            .select({ id: tProject.id, titles })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(a_1_.result) from (select title as result from issue where project_id = project.id order by issue.priority desc, issue.id limit 2147483647) as a_1_) as char) as titles from project where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; titles: string[] }>>()
        expect(row).toEqual({ id: 1, titles: ['Update hero copy', 'Redesign navbar'] })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-order-by-items-hooks-without-order-by', async () => {
        // `beforeOrderByItems` / `afterOrderByItems` with no `orderBy`: the two
        // hooks alone make the order by list of the aggregated array. Project 1's
        // issues by priority descending, then id.
        ctx.mockNext({ id: 1, titles: JSON.stringify(['Update hero copy', 'Redesign navbar']) })
        const titles = ctx.conn.subSelectUsing(tProject).from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .selectOneColumn(tIssue.title)
            .customizeQuery({
                beforeOrderByItems: ctx.conn.rawFragment`${tIssue.priority} desc`,
                afterOrderByItems:  ctx.conn.rawFragment`${tIssue.id}`,
            })
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tProject)
            .where(tProject.id.equals(1))
            .select({ id: tProject.id, titles })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(a_1_.result) from (select title as result from issue where project_id = project.id order by issue.priority desc, issue.id limit 2147483647) as a_1_) as char) as titles from project where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; titles: string[] }>>()
        expect(row).toEqual({ id: 1, titles: ['Update hero copy', 'Redesign navbar'] })
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — aggregateAsArray emits json_arrayagg over a correlated derived table, which needs MySQL 8.0.14+ (outer references in derived tables); MySQL 5.7 rejects it (1054).
    /*
    test('inline-aggregate-order-by-items-hooks-around-order-by', async () => {
        // The hooks wrap the `orderBy('result')` entry: priority descending
        // first, then the title, then the id. Project 1's issues have distinct
        // priorities, so the priority decides.
        ctx.mockNext({ id: 1, titles: JSON.stringify(['Update hero copy', 'Redesign navbar']) })
        const titles = ctx.conn.subSelectUsing(tProject).from(tIssue)
            .where(tIssue.projectId.equals(tProject.id))
            .selectOneColumn(tIssue.title)
            .orderBy('result')
            .customizeQuery({
                beforeOrderByItems: ctx.conn.rawFragment`${tIssue.priority} desc`,
                afterOrderByItems:  ctx.conn.rawFragment`${tIssue.id}`,
            })
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn.selectFrom(tProject)
            .where(tProject.id.equals(1))
            .select({ id: tProject.id, titles })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast((select json_arrayagg(a_1_.result) from (select title as result from issue where project_id = project.id order by issue.priority desc, result, issue.id limit 2147483647) as a_1_) as char) as titles from project where id = ?"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; titles: string[] }>>()
        expect(row).toEqual({ id: 1, titles: ['Update hero copy', 'Redesign navbar'] })
    })
    */

    test('inline-aggregate-of-object-with-only-aggregates', async () => {
        // A select whose columns are all aggregates, without group by, gives one row: the array is built from that row
        // (an array of one element), without writing its aggregates inside the aggregate of the array.
        // org 1 owns projects 1 and 2: 2 projects, the highest id 2.
        ctx.mockNext({ id: 1, projectStats: JSON.stringify([{ projects: 2, highestId: 2 }]) })
        const projectStats = ctx.conn
            .subSelectUsing(tOrganization)
            .from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .select({
                projects: ctx.conn.count(tProject.id),
                highestId: ctx.conn.max(tProject.id),
            })
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn
            .selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({
                id: tOrganization.id,
                projectStats,
            })
            .executeSelectOne()
        assertType<
            Exact<
                typeof row,
                {
                    id: number
                    projectStats: Array<{ projects: number; highestId?: number }>
                }
            >
        >()
        expect(row).toEqual({ id: 1, projectStats: [{ projects: 2, highestId: 2 }] })
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, cast((select json_array(json_object('projects', count(id), 'highestId', max(id))) from project where organization_id = organization.id) as char) as projectStats from organization where id = ?"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
    })

    test('inline-aggregate-of-one-column-with-only-an-aggregate', async () => {
        // The one-column form: the count of the projects of org 1, alone in the array.
        ctx.mockNext({ id: 1, projectCounts: JSON.stringify([2]) })
        const projectCounts = ctx.conn
            .subSelectUsing(tOrganization)
            .from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .selectOneColumn(ctx.conn.count(tProject.id))
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn
            .selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({
                id: tOrganization.id,
                projectCounts,
            })
            .executeSelectOne()
        assertType<Exact<typeof row, { id: number; projectCounts: number[] }>>()
        expect(row).toEqual({ id: 1, projectCounts: [2] })
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, cast((select json_array(count(id)) from project where organization_id = organization.id) as char) as projectCounts from organization where id = ?"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
    })

    test('inline-aggregate-of-object-with-an-aggregate-without-value', async () => {
        // The select of aggregates over no rows still gives its one row: the count is 0 and the max has no value, so
        // the element of the array has no highestId. Org 1 has no project with an id over 100.
        ctx.mockNext({ id: 1, projectStats: JSON.stringify([{ projects: 0, highestId: null }]) })
        const projectStats = ctx.conn
            .subSelectUsing(tOrganization)
            .from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .where(tProject.id.greaterThan(100))
            .select({
                projects: ctx.conn.count(tProject.id),
                highestId: ctx.conn.max(tProject.id),
            })
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn
            .selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({
                id: tOrganization.id,
                projectStats,
            })
            .executeSelectOne()
        assertType<
            Exact<
                typeof row,
                {
                    id: number
                    projectStats: Array<{ projects: number; highestId?: number }>
                }
            >
        >()
        expect(row).toEqual({ id: 1, projectStats: [{ projects: 0 }] })
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, cast((select json_array(json_object('projects', count(id), 'highestId', max(id))) from project where organization_id = organization.id and id > ?) as char) as projectStats from organization where id = ?"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            100,
            1,
          ]
        `)
    })

    test('inline-aggregate-of-one-column-with-an-aggregate-without-value', async () => {
        // The one-column form over no rows: the max has no value, and an array of values leaves it out, so the
        // array is empty. Org 1 has no project with an id over 100.
        ctx.mockNext({ id: 1, highestIds: JSON.stringify([null]) })
        const highestIds = ctx.conn
            .subSelectUsing(tOrganization)
            .from(tProject)
            .where(tProject.organizationId.equals(tOrganization.id))
            .where(tProject.id.greaterThan(100))
            .selectOneColumn(ctx.conn.max(tProject.id))
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn
            .selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({
                id: tOrganization.id,
                highestIds,
            })
            .executeSelectOne()
        assertType<Exact<typeof row, { id: number; highestIds: number[] }>>()
        expect(row).toEqual({ id: 1, highestIds: [] })
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, cast((select json_array(max(id)) from project where organization_id = organization.id and id > ?) as char) as highestIds from organization where id = ?"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            100,
            1,
          ]
        `)
    })

    test('inline-aggregate-of-uncorrelated-select-with-only-aggregates', async () => {
        // The same without referring to the outer query: the 4 projects of every organization.
        ctx.mockNext({ id: 1, projectStats: JSON.stringify([{ projects: 4 }]) })
        const projectStats = ctx.conn
            .selectFrom(tProject)
            .select({ projects: ctx.conn.count(tProject.id) })
            .forUseAsInlineAggregatedArrayValue()

        const row = await ctx.conn
            .selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({
                id: tOrganization.id,
                projectStats,
            })
            .executeSelectOne()
        assertType<Exact<typeof row, { id: number; projectStats: Array<{ projects: number }> }>>()
        expect(row).toEqual({ id: 1, projectStats: [{ projects: 4 }] })
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, cast((select json_array(json_object('projects', count(id))) from project) as char) as projectStats from organization where id = ?"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
    })
})
