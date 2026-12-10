// A having that refers to the columns of its select (`having(columns => …)`) and reads one of them inside a select:
// the select is written over a derived table, where each column of the select is a column the select of the having
// reads. The rows are those of the query as written.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssue, tProject, tOrganization } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { sync } from '#ts-sql-query'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('having-a-column-of-the-select-in-a-select-of-the-having', async () => {
        // The id of each issue plus one, taken from the columns of the select inside a select of the having over
        // project, a table with an id and a name too: the projects 2, 3 and 4 exist, 5 doesn't, so issue 4 is left out
        const expected = [
            { name: 2, issues: 1 },
            { name: 3, issues: 1 },
            { name: 4, issues: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const nextId = tIssue.id.add(1)
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    name: nextId,
                    issues: connection.countAll(),
                })
                .groupBy(nextId, tIssue.id)
                .having((columns) =>
                    connection.exists(connection.subSelectUsing(tIssue).from(tProject).where(tProject.id.equals(columns.name)).selectOneColumn(tProject.id)),
                )
                .orderBy('name')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select _grouped_1_.name as name, _grouped_1_.issues as issues from (select id + ?1 as name, count(*) as issues from issue group by id + ?1, id) as _grouped_1_ where exists(select id as result from project where id = (_grouped_1_.name)) order by name"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ name: number; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-column-of-the-select-in-a-select-of-the-having-over-the-same-table', async () => {
        // The name of each project under the name of the column id, taken from the columns of the select inside a
        // select of the having over the projects again, as other: every project but Public API has a greater name
        const expected = [
            { id: 'Internal tools', projects: 1 },
            { id: 'Legacy app', projects: 1 },
            { id: 'Marketing site', projects: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const other = tProject.as('other')
        const rows = sync(
            connection
                .selectFrom(tProject)
                .select({
                    id: tProject.name,
                    projects: connection.countAll(),
                })
                .groupBy('id')
                .having((columns) =>
                    connection.exists(connection.subSelectUsing(tProject).from(other).where(other.name.greaterThan(columns.id)).selectOneColumn(other.id)),
                )
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select _grouped_1_.id as id, _grouped_1_.projects as projects from (select name as id, count(*) as projects from project group by name) as _grouped_1_ where exists(select other.id as result from project as other where other.name > _grouped_1_.id) order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ id: string; projects: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-column-of-the-select-named-as-a-column-of-its-table-in-a-select-of-the-having', async () => {
        // The status of each issue under the name title, a column of issue too, taken from the columns of the select
        // inside a select of the having over project: only the projects Legacy app and Marketing site have a slug before
        // a status, open
        const expected = [{ title: 'open', issues: 2 }]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    title: tIssue.status,
                    issues: connection.countAll(),
                })
                .groupBy('title')
                .having((columns) =>
                    connection.exists(
                        connection.subSelectUsing(tIssue).from(tProject).where(tProject.slug.lessThan(columns.title)).selectOneColumn(tProject.id),
                    ),
                )
                .orderBy('title')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select _grouped_1_.title as title, _grouped_1_.issues as issues from (select status as title, count(*) as issues from issue group by status) as _grouped_1_ where exists(select id as result from project where slug < _grouped_1_.title) order by title"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ title: string; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-column-of-the-select-referred-to-after-a-select-of-the-having', async () => {
        // The status of each issue with a dash under the name title, a column of issue too, referred to in the having
        // after a select of the having that doesn't use it: there it is the column of the select, only open-
        const expected = [{ title: 'open-', issues: 2 }]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    title: tIssue.status.concat('-'),
                    issues: connection.countAll(),
                })
                .groupBy('title')
                .having((columns) =>
                    connection
                        .exists(connection.selectFrom(tProject).where(tProject.slug.equals('mktg-site')).selectOneColumn(tProject.id))
                        .and(columns.title.equals('open-')),
                )
                .orderBy('title')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select status || ?1 as title, count(*) as issues from issue group by status || ?1 having exists(select id as result from project where slug = ?2) and (status || ?1) = ?3 order by title"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "-",
            "mktg-site",
            "open-",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ title: string; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-count-all-of-the-select-inside-a-select-of-the-having', async () => {
        // The count of the issues of each status compared, inside a select of the having over the project 1, with the
        // same count: every status is kept (closed 1, in_progress 1, open 2). Written there, count(*) would count the
        // rows of that select: the select is written over a derived table with its groups, and the having is its where
        const expected = [
            { id: 1, status: 'closed' },
            { id: 1, status: 'in_progress' },
            { id: 2, status: 'open' },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    id: connection.countAll(),
                    status: tIssue.status,
                })
                .groupBy('status')
                .having((columns) =>
                    columns.id.equals(
                        connection
                            .selectFrom(tProject)
                            .where(tProject.id.equals(1))
                            .selectOneColumn(columns.id.add(0))
                            .forUseAsInlineQueryValue()
                            .valueWhenNull(-1),
                    ),
                )
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select _grouped_1_.id as id, _grouped_1_.status as status from (select count(*) as id, status as status from issue group by status) as _grouped_1_ where _grouped_1_.id = ifnull((select _grouped_1_.id + ?1 as result from project where id = ?2), ?3) order by status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            1,
            -1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; status: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-the-same-count-all-object-outside-and-inside-a-select-of-the-having', async () => {
        // One countAll() is the column of the select, is compared in the having, and is the column of a select of the
        // having over the project 1, whose name isn't the status of the group: there it counts that project (1), not the
        // issues of the group. The statuses with one issue are kept (closed, in_progress); open has two
        const expected = [
            { status: 'closed', issues: 1 },
            { status: 'in_progress', issues: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const count = connection.countAll()
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    issues: count,
                })
                .groupBy('status')
                .having((columns) =>
                    count.equals(
                        connection
                            .subSelectUsing(tIssue)
                            .from(tProject)
                            .where(tProject.id.equals(1).and(tProject.name.notEquals(columns.status)))
                            .selectOneColumn(count)
                            .forUseAsInlineQueryValue()
                            .valueWhenNull(0),
                    ),
                )
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select _grouped_1_.status as status, _grouped_1_.issues as issues from (select status as status, count(*) as issues from issue group by status) as _grouped_1_ where _grouped_1_.issues = ifnull((select count(*) as result from project where id = ?1 and name <> _grouped_1_.status), ?2) order by status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            0,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ status: string; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-the-same-count-all-object-in-the-order-by-and-inside-a-select-of-the-having', async () => {
        // One countAll() orders the select, a value the derived table gives, and is the column of a select of the
        // having over the project 1, whose name isn't the status of the group: there it counts that project (1), not the
        // issues of the group. The statuses with one issue are kept (closed, in_progress); open has two
        const expected = [
            { status: 'closed', issues: 1 },
            { status: 'in_progress', issues: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const count = connection.countAll()
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    issues: connection.countAll(),
                })
                .groupBy('status')
                .having((columns) =>
                    columns.issues.equals(
                        connection
                            .subSelectUsing(tIssue)
                            .from(tProject)
                            .where(tProject.id.equals(1).and(tProject.name.notEquals(columns.status)))
                            .selectOneColumn(count)
                            .forUseAsInlineQueryValue()
                            .valueWhenNull(0),
                    ),
                )
                .orderBy(count, 'desc')
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select _grouped_1_.status as status, _grouped_1_.issues as issues from (select status as status, count(*) as issues, count(*) as _value_1_ from issue group by status) as _grouped_1_ where _grouped_1_.issues = ifnull((select count(*) as result from project where id = ?1 and name <> _grouped_1_.status), ?2) order by _grouped_1_._value_1_ desc, status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            0,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ status: string; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-count-all-of-the-select-inside-a-select-of-the-having-in-an-aggregated-array', async () => {
        // The same select, read as an aggregated array of organization 1: the count of each status compared, inside a
        // select of the having over the project 1, with the same count keeps every status (closed 1, in_progress 1, open
        // 2), also inside the select that wraps the select of the array
        const expected = [
            {
                id: 1,
                statuses: [
                    { id: 1, status: 'closed' },
                    { id: 1, status: 'in_progress' },
                    { id: 2, status: 'open' },
                ],
            },
        ]
        ctx.mockNext([{ id: 1, statuses: JSON.stringify(expected[0]!.statuses) }])
        const connection = ctx.conn
        const statuses = connection
            .selectFrom(tIssue)
            .select({
                id: connection.countAll(),
                status: tIssue.status,
            })
            .groupBy('status')
            .having((columns) =>
                columns.id.equals(
                    connection
                        .selectFrom(tProject)
                        .where(tProject.id.equals(1))
                        .selectOneColumn(columns.id.add(0))
                        .forUseAsInlineQueryValue()
                        .valueWhenNull(-1),
                ),
            )
            .orderBy('status')
            .forUseAsInlineAggregatedArrayValue()
        const rows = sync(
            connection
                .selectFrom(tOrganization)
                .where(tOrganization.id.equals(1))
                .select({
                    id: tOrganization.id,
                    statuses,
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, (select json_group_array(json_object('id', _array_1_.id, 'status', _array_1_.status)) from (select _grouped_2_.id as id, _grouped_2_.status as status from (select count(*) as id, status as status from issue group by status) as _grouped_2_ where _grouped_2_.id = ifnull((select _grouped_2_.id + ?1 as result from project where id = ?2), ?3) order by status) as _array_1_) as statuses from organization where id = ?4"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            1,
            -1,
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; statuses: Array<{ id: number; status: string }> }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-count-of-a-column-of-the-select-inside-a-select-of-the-having', async () => {
        // The count of the issues of each status, by their id, compared inside a select of the having over the project
        // 1 with the same count: every status is kept
        const expected = [
            { issues: 1, status: 'closed' },
            { issues: 1, status: 'in_progress' },
            { issues: 2, status: 'open' },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    issues: connection.count(tIssue.id),
                    status: tIssue.status,
                })
                .groupBy('status')
                .having((columns) =>
                    columns.issues.equals(
                        connection
                            .subSelectUsing(tIssue)
                            .from(tProject)
                            .where(tProject.id.equals(1))
                            .selectOneColumn(columns.issues.add(0))
                            .forUseAsInlineQueryValue()
                            .valueWhenNull(-1),
                    ),
                )
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select _grouped_1_.issues as issues, _grouped_1_.status as status from (select count(id) as issues, status as status from issue group by status) as _grouped_1_ where _grouped_1_.issues = ifnull((select _grouped_1_.issues + ?1 as result from project where id = ?2), ?3) order by status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            1,
            -1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ issues: number; status: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-count-all-inside-a-select-with-an-aggregate-of-the-tables-and-an-order-by', async () => {
        // The count of the issues of each status compared inside a select of the having with the same count (all of
        // them), and a highest priority above 1 (open 3, closed 2), by that priority from the highest: the having and
        // the order by also read the issues through an aggregate that isn't a column of the select, a column of the
        // derived table
        const expected = [
            { status: 'open', total: 2 },
            { status: 'closed', total: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const highestPriority = connection.max(tIssue.priority)
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    total: connection.countAll(),
                })
                .groupBy('status')
                .having((columns) =>
                    columns.total
                        .equals(
                            connection
                                .selectFrom(tProject)
                                .where(tProject.id.equals(1))
                                .selectOneColumn(columns.total.add(0))
                                .forUseAsInlineQueryValue()
                                .valueWhenNull(-1),
                        )
                        .and(highestPriority.greaterThan(1)),
                )
                .orderBy(highestPriority, 'desc')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select _grouped_1_.status as status, _grouped_1_.total as total from (select status as status, count(*) as total, max(priority) as _value_1_ from issue group by status) as _grouped_1_ where _grouped_1_.total = ifnull((select _grouped_1_.total + ?1 as result from project where id = ?2), ?3) and _grouped_1_._value_1_ > ?4 order by _grouped_1_._value_1_ desc"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            1,
            -1,
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ status: string; total: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-count-all-inside-a-select-in-a-page', async () => {
        // The first of the two statuses of the query before (open), and the count of all of them
        const expectedData = [{ status: 'open', total: 2 }]
        ctx.mockNext(expectedData)
        ctx.mockNext(2)
        const connection = ctx.conn
        const highestPriority = connection.max(tIssue.priority)
        const page = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    total: connection.countAll(),
                })
                .groupBy('status')
                .having((columns) =>
                    columns.total
                        .equals(
                            connection
                                .selectFrom(tProject)
                                .where(tProject.id.equals(1))
                                .selectOneColumn(columns.total.add(0))
                                .forUseAsInlineQueryValue()
                                .valueWhenNull(-1),
                        )
                        .and(highestPriority.greaterThan(1)),
                )
                .orderBy(highestPriority, 'desc')
                .limit(1)
                .executeSelectPage(),
        )
        expect(ctx.history.length).toBe(2)
        expect(ctx.history[0]!.sql).toMatchInlineSnapshot(
            `"select _grouped_1_.status as status, _grouped_1_.total as total from (select status as status, count(*) as total, max(priority) as _value_1_ from issue group by status) as _grouped_1_ where _grouped_1_.total = ifnull((select _grouped_1_.total + ?1 as result from project where id = ?2), ?3) and _grouped_1_._value_1_ > ?4 order by _grouped_1_._value_1_ desc limit ?5"`,
        )
        expect(ctx.history[0]!.params).toMatchInlineSnapshot(`
          [
            0,
            1,
            -1,
            1,
            1,
          ]
        `)
        expect(ctx.history[1]!.sql).toMatchInlineSnapshot(
            `"with _count_ as (select _grouped_1_.status as status, _grouped_1_.total as total from (select status as status, count(*) as total, max(priority) as _value_1_ from issue group by status) as _grouped_1_ where _grouped_1_.total = ifnull((select _grouped_1_.total + ?1 as result from project where id = ?2), ?3) and _grouped_1_._value_1_ > ?4) select count(*) from _count_"`,
        )
        expect(ctx.history[1]!.params).toMatchInlineSnapshot(`
          [
            0,
            1,
            -1,
            1,
          ]
        `)
        assertType<Exact<typeof page, { data: Array<{ status: string; total: number }>; count: number }>>()
        expect(page).toEqual({ data: expectedData, count: 2 })
    })

    test('having-a-count-all-inside-a-select-in-a-compound', async () => {
        // The statuses of the query before (open and closed), and the in_progress status with its count
        const expected = [
            { status: 'closed', total: 1 },
            { status: 'in_progress', total: 1 },
            { status: 'open', total: 2 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const highestPriority = connection.max(tIssue.priority)
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    total: connection.countAll(),
                })
                .groupBy('status')
                .having((columns) =>
                    columns.total
                        .equals(
                            connection
                                .selectFrom(tProject)
                                .where(tProject.id.equals(1))
                                .selectOneColumn(columns.total.add(0))
                                .forUseAsInlineQueryValue()
                                .valueWhenNull(-1),
                        )
                        .and(highestPriority.greaterThan(1)),
                )
                .union(
                    connection
                        .selectFrom(tIssue)
                        .where(tIssue.status.equals('in_progress'))
                        .select({
                            status: tIssue.status,
                            total: connection.countAll(),
                        })
                        .groupBy('status'),
                )
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select _grouped_1_.status as status, _grouped_1_.total as total from (select status as status, count(*) as total, max(priority) as _value_1_ from issue group by status) as _grouped_1_ where _grouped_1_.total = ifnull((select _grouped_1_.total + ?1 as result from project where id = ?2), ?3) and _grouped_1_._value_1_ > ?4 union select status as status, count(*) as total from issue where status = ?5 group by status order by status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            1,
            -1,
            1,
            "in_progress",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ status: string; total: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-count-all-inside-a-select-with-a-customized-query', async () => {
        // The count compared inside a select of the having, with the fragments of customizeQuery: they keep their place
        // in the query the user reads (the select of the result, and its end)
        const expected = [
            { status: 'closed', total: 1 },
            { status: 'in_progress', total: 1 },
            { status: 'open', total: 2 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    total: connection.countAll(),
                })
                .groupBy('status')
                .having((columns) =>
                    columns.total.equals(
                        connection
                            .selectFrom(tProject)
                            .where(tProject.id.equals(1))
                            .selectOneColumn(columns.total.add(0))
                            .forUseAsInlineQueryValue()
                            .valueWhenNull(-1),
                    ),
                )
                .orderBy('status')
                .customizeQuery({
                    beforeQuery: connection.rawFragment`/* before the query */`,
                    afterSelectKeyword: connection.rawFragment`/* after select */`,
                    afterQuery: connection.rawFragment`/* after the query */`,
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"/* before the query */ select /* after select */ _grouped_1_.status as status, _grouped_1_.total as total from (select status as status, count(*) as total from issue group by status) as _grouped_1_ where _grouped_1_.total = ifnull((select _grouped_1_.total + ?1 as result from project where id = ?2), ?3) order by status /* after the query */"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            1,
            -1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ status: string; total: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-count-all-inside-a-select-in-a-with', async () => {
        // The count compared inside a select of the having, in a query used as a with: every status
        const expected = [
            { status: 'closed', total: 1 },
            { status: 'in_progress', total: 1 },
            { status: 'open', total: 2 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const counts = connection
            .selectFrom(tIssue)
            .select({
                status: tIssue.status,
                total: connection.countAll(),
            })
            .groupBy('status')
            .having((columns) =>
                columns.total.equals(
                    connection
                        .selectFrom(tProject)
                        .where(tProject.id.equals(1))
                        .selectOneColumn(columns.total.add(0))
                        .forUseAsInlineQueryValue()
                        .valueWhenNull(-1),
                ),
            )
            .forUseInQueryAs('counts')
        const rows = sync(
            connection
                .selectFrom(counts)
                .select({
                    status: counts.status,
                    total: counts.total,
                })
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with counts as (select _grouped_1_.status as status, _grouped_1_.total as total from (select status as status, count(*) as total from issue group by status) as _grouped_1_ where _grouped_1_.total = ifnull((select _grouped_1_.total + ?1 as result from project where id = ?2), ?3)) select status as status, total as total from counts order by status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            1,
            -1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ status: string; total: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-an-aggregate-fragment-without-columns-inside-a-select-of-the-having', async () => {
        // An aggregate fragment that reads no column is an aggregate of the select where it is written, as count(*):
        // compared inside a select of the having with the same count, every status is kept
        const expected = [
            { status: 'closed', total: 1 },
            { status: 'in_progress', total: 1 },
            { status: 'open', total: 2 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    total: connection.aggregateFragmentWithType('int', 'required').sql`count(*)`,
                })
                .groupBy('status')
                .having((columns) =>
                    columns.total.equals(
                        connection
                            .selectFrom(tProject)
                            .where(tProject.id.equals(1))
                            .selectOneColumn(columns.total.add(0))
                            .forUseAsInlineQueryValue()
                            .valueWhenNull(-1),
                    ),
                )
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select _grouped_1_.status as status, _grouped_1_.total as total from (select status as status, count(*) as total from issue group by status) as _grouped_1_ where (_grouped_1_.total) = ifnull((select (_grouped_1_.total) + ?1 as result from project where id = ?2), ?3) order by status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            1,
            -1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ status: string; total: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-count-all-inside-a-select-in-an-insert-from-a-select', async () => {
        // An issue for each status with one issue, with that count as its priority, inserted from a select whose having
        // reads the count only inside a select over the project 1: closed and in_progress (open has two), the number of
        // each one is its highest id plus 900. Written there as count(*), it would count the row of that select, 1, and
        // insert the three statuses
        ctx.mockNext(2)
        const expected = [
            { number: 902, status: 'in_progress', priority: 1 },
            { number: 904, status: 'closed', priority: 1 },
        ]
        ctx.mockNext(expected)
        await ctx.withRollback(async () => {
            const connection = ctx.conn
            const inserted = sync(
                connection
                    .insertInto(tIssue)
                    .from(
                        connection
                            .selectFrom(tIssue)
                            .select({
                                projectId: connection.const(3, 'int'),
                                number: connection.max(tIssue.id).add(900).valueWhenNull(0),
                                title: tIssue.status,
                                status: tIssue.status,
                                priority: connection.countAll(),
                            })
                            .groupBy('status')
                            .having((columns) =>
                                connection
                                    .selectFrom(tProject)
                                    .where(tProject.id.equals(1))
                                    .selectOneColumn(columns.priority.add(0))
                                    .forUseAsInlineQueryValue()
                                    .valueWhenNull(-1)
                                    .equals(1),
                            ),
                    )
                    .executeInsert(),
            )
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"insert into issue (project_id, number, title, status, priority) select _grouped_1_.projectId as projectId, _grouped_1_.number as number, _grouped_1_.title as title, _grouped_1_.status as status, _grouped_1_.priority as priority from (select ?1 as projectId, ifnull(max(id) + ?2, ?3) as number, status as title, status as status, count(*) as priority from issue group by status) as _grouped_1_ where ifnull((select _grouped_1_.priority + ?4 as result from project where id = ?5), ?6) = ?7"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                3,
                900,
                0,
                0,
                1,
                -1,
                1,
              ]
            `)
            assertType<Exact<typeof inserted, number>>()
            expect(inserted).toBe(2)
            const rows = sync(
                connection
                    .selectFrom(tIssue)
                    .where(tIssue.number.greaterThan(900))
                    .select({
                        number: tIssue.number,
                        status: tIssue.status,
                        priority: tIssue.priority,
                    })
                    .orderBy('number')
                    .executeSelectMany(),
            )
            expect(rows).toEqual(expected)
        })
    })

    test('having-a-column-of-the-select-in-a-select-of-the-having-over-the-same-table-without-an-alias', async () => {
        // The statuses that have an issue of priority 3, looked up inside a select of the having over the issues again,
        // without an alias: only open (the issue 3). There the issue of the select of the having is the one of its rows
        const expected = [{ status: 'open', issues: 2 }]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    issues: connection.countAll(),
                })
                .groupBy('status')
                .having((columns) =>
                    connection.exists(
                        connection
                            .selectFrom(tIssue)
                            .where(tIssue.status.equals(columns.status).and(tIssue.priority.equals(3)))
                            .selectOneColumn(tIssue.id),
                    ),
                )
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select _grouped_1_.status as status, _grouped_1_.issues as issues from (select status as status, count(*) as issues from issue group by status) as _grouped_1_ where exists(select id as result from issue where status = _grouped_1_.status and priority = ?1) order by status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ status: string; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-count-of-a-column-of-the-select-in-a-select-of-the-having-over-the-same-table-without-an-alias', async () => {
        // The count of the issues of each status, by their id, compared inside a select of the having over the issue 1,
        // without an alias, with the same count: every status is kept (closed 1, in_progress 1, open 2)
        const expected = [
            { status: 'closed', issues: 1 },
            { status: 'in_progress', issues: 1 },
            { status: 'open', issues: 2 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    issues: connection.count(tIssue.id),
                })
                .groupBy('status')
                .having((columns) =>
                    columns.issues.equals(
                        connection
                            .selectFrom(tIssue)
                            .where(tIssue.id.equals(1))
                            .selectOneColumn(columns.issues.add(0))
                            .forUseAsInlineQueryValue()
                            .valueWhenNull(-1),
                    ),
                )
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select _grouped_1_.status as status, _grouped_1_.issues as issues from (select status as status, count(id) as issues from issue group by status) as _grouped_1_ where _grouped_1_.issues = ifnull((select _grouped_1_.issues + ?1 as result from issue where id = ?2), ?3) order by status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            1,
            -1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ status: string; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-sum-of-a-constant-inside-a-select-of-the-having', async () => {
        // Twice the count of the issues of each status, as a sum of 2 for each issue, compared inside a select of the
        // having over the project 1 with the same sum: every status is kept
        const expected = [
            { status: 'closed', total: 2 },
            { status: 'in_progress', total: 2 },
            { status: 'open', total: 4 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    total: connection.sum(connection.const(2, 'int')).valueWhenNull(0),
                })
                .groupBy('status')
                .having((columns) =>
                    columns.total.equals(
                        connection
                            .selectFrom(tProject)
                            .where(tProject.id.equals(1))
                            .selectOneColumn(columns.total.add(0))
                            .forUseAsInlineQueryValue()
                            .valueWhenNull(-1),
                    ),
                )
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select _grouped_1_.status as status, _grouped_1_.total as total from (select status as status, ifnull(sum(?1), ?2) as total from issue group by status) as _grouped_1_ where _grouped_1_.total = ifnull((select _grouped_1_.total + ?3 as result from project where id = ?4), ?5) order by status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
            0,
            0,
            1,
            -1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ status: string; total: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-count-all-inside-a-select-of-the-having-of-a-correlated-select', async () => {
        // The projects with an issue, by a select over their issues, grouped by status, correlated with the project: its
        // having compares the count of each status inside a select over the project 1 with the same count, which keeps
        // every status
        const expected = [{ id: 1 }, { id: 2 }, { id: 3 }]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tProject)
                .where(
                    connection.exists(
                        connection
                            .subSelectUsing(tProject)
                            .from(tIssue)
                            .where(tIssue.projectId.equals(tProject.id))
                            .select({
                                status: tIssue.status,
                                total: connection.countAll(),
                            })
                            .groupBy('status')
                            .having((columns) =>
                                columns.total.equals(
                                    connection
                                        .selectFrom(tProject)
                                        .where(tProject.id.equals(1))
                                        .selectOneColumn(columns.total.add(0))
                                        .forUseAsInlineQueryValue()
                                        .valueWhenNull(-1),
                                ),
                            ),
                    ),
                )
                .select({
                    id: tProject.id,
                })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id from project where exists(select _grouped_1_.status as status, _grouped_1_.total as total from (select status as status, count(*) as total from issue where project_id = project.id group by status) as _grouped_1_ where _grouped_1_.total = ifnull((select _grouped_1_.total + ?1 as result from project where id = ?2), ?3)) order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            1,
            -1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-an-aggregate-fragment-without-columns-inside-a-select-of-the-having-of-a-correlated-select', async () => {
        // The same with the count written as an aggregate fragment that reads no column
        const expected = [{ id: 1 }, { id: 2 }, { id: 3 }]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tProject)
                .where(
                    connection.exists(
                        connection
                            .subSelectUsing(tProject)
                            .from(tIssue)
                            .where(tIssue.projectId.equals(tProject.id))
                            .select({
                                status: tIssue.status,
                                total: connection.aggregateFragmentWithType('int', 'required').sql`count(*)`,
                            })
                            .groupBy('status')
                            .having((columns) =>
                                columns.total.equals(
                                    connection
                                        .selectFrom(tProject)
                                        .where(tProject.id.equals(1))
                                        .selectOneColumn(columns.total.add(0))
                                        .forUseAsInlineQueryValue()
                                        .valueWhenNull(-1),
                                ),
                            ),
                    ),
                )
                .select({
                    id: tProject.id,
                })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id from project where exists(select _grouped_1_.status as status, _grouped_1_.total as total from (select status as status, count(*) as total from issue where project_id = project.id group by status) as _grouped_1_ where (_grouped_1_.total) = ifnull((select (_grouped_1_.total) + ?1 as result from project where id = ?2), ?3)) order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            1,
            -1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-count-all-inside-a-select-of-the-having-of-a-select-of-the-having', async () => {
        // The statuses with one issue: the having keeps a status when a select over the projects, grouped by their
        // organization, has a group whose having finds, inside a select over the organization 2, the count of the issues
        // of that status plus one equal to 2. The count is the one of the outer select, not of the groups of projects
        // (two in each organization)
        const expected = [
            { status: 'closed', total: 1 },
            { status: 'in_progress', total: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    total: connection.countAll(),
                })
                .groupBy('status')
                .having((outer) =>
                    connection.exists(
                        connection
                            .selectFrom(tProject)
                            .select({
                                organizationId: tProject.organizationId,
                                projects: connection.count(tProject.id),
                            })
                            .groupBy('organizationId')
                            .having(() =>
                                connection
                                    .selectFrom(tOrganization)
                                    .where(tOrganization.id.equals(2))
                                    .selectOneColumn(outer.total.add(1))
                                    .forUseAsInlineQueryValue()
                                    .valueWhenNull(-1)
                                    .equals(2),
                            ),
                    ),
                )
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select _grouped_1_.status as status, _grouped_1_.total as total from (select status as status, count(*) as total from issue group by status) as _grouped_1_ where exists(select _grouped_2_.organizationId as organizationId, _grouped_2_.projects as projects from (select organization_id as organizationId, count(id) as projects from project group by organization_id) as _grouped_2_ where ifnull((select _grouped_1_.total + ?1 as result from organization where id = ?2), ?3) = ?4) order by status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            2,
            -1,
            2,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ status: string; total: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-select-over-a-table-of-the-select-that-reads-no-column-of-the-select', async () => {
        // The statuses with more than one issue, kept when there is an issue of priority 3, looked up inside a select of
        // the having over the issues that reads no column of the select: open. That select keeps the name of its table
        const expected = [{ status: 'open', issues: 2 }]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    issues: connection.countAll(),
                })
                .groupBy('status')
                .having((columns) =>
                    columns.issues
                        .greaterThan(1)
                        .and(connection.exists(connection.selectFrom(tIssue).where(tIssue.priority.equals(3)).selectOneColumn(tIssue.id))),
                )
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select status as status, count(*) as issues from issue group by status having count(*) > ?1 and exists(select id as result from issue where priority = ?2) order by status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            3,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ status: string; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-column-of-a-table-of-the-select-inside-a-select-of-the-having', async () => {
        // The count of the issues of each status, compared inside a select of the having with the same count, and a
        // select of the having that reads the status of the issues: kept when it isn't closed, in_progress (1) and open
        // (2). Over the derived table the status is a column of its own
        const expected = [{ issues: 1 }, { issues: 2 }]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    issues: connection.countAll(),
                })
                .groupBy(tIssue.status)
                .having((columns) =>
                    columns.issues
                        .equals(
                            connection
                                .selectFrom(tProject)
                                .where(tProject.id.equals(1))
                                .selectOneColumn(columns.issues.add(0))
                                .forUseAsInlineQueryValue()
                                .valueWhenNull(-1),
                        )
                        .and(
                            connection.exists(
                                connection
                                    .subSelectUsing(tIssue)
                                    .from(tProject)
                                    .where(tProject.id.equals(1).and(tIssue.status.notEquals('closed')))
                                    .selectOneColumn(tProject.id),
                            ),
                        ),
                )
                .orderBy('issues')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select _grouped_1_.issues as issues from (select count(*) as issues, status as _issue__status_ from issue group by status) as _grouped_1_ where _grouped_1_.issues = ifnull((select _grouped_1_.issues + ?1 as result from project where id = ?2), ?3) and exists(select id as result from project where id = ?4 and _grouped_1_._issue__status_ <> ?5) order by issues"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            1,
            -1,
            1,
            "closed",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-count-all-of-the-select-as-the-column-of-a-select-of-an-in', async () => {
        // The count of the issues of each status in the counts given by a select of the having over the projects 1 and
        // 2, which gives that same count for each project: every status is kept. Counted there, the count of the projects
        // (2) would keep open alone
        const expected = [
            { status: 'closed', total: 1 },
            { status: 'in_progress', total: 1 },
            { status: 'open', total: 2 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    total: connection.countAll(),
                })
                .groupBy('status')
                .having((columns) => columns.total.in(connection.selectFrom(tProject).where(tProject.id.lessThan(3)).selectOneColumn(columns.total)))
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select _grouped_1_.status as status, _grouped_1_.total as total from (select status as status, count(*) as total from issue group by status) as _grouped_1_ where _grouped_1_.total in (select _grouped_1_.total as result from project where id < ?1) order by status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ status: string; total: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-a-count-all-of-the-select-as-the-column-of-a-select-of-a-not-in', async () => {
        // The same with not in: no status is kept
        ctx.mockNext([])
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    total: connection.countAll(),
                })
                .groupBy('status')
                .having((columns) => columns.total.notIn(connection.selectFrom(tProject).where(tProject.id.lessThan(3)).selectOneColumn(columns.total)))
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select _grouped_1_.status as status, _grouped_1_.total as total from (select status as status, count(*) as total from issue group by status) as _grouped_1_ where _grouped_1_.total not in (select _grouped_1_.total as result from project where id < ?1) order by status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ status: string; total: number }>>>()
        expect(rows).toEqual([])
    })

    test('having-two-selects-of-the-having-over-a-table-of-the-select-one-inside-the-other', async () => {
        // The statuses with an issue, looked up inside a select of the having, for which an issue of another status has
        // priority 3, looked up inside a select within that one: closed and in_progress (the issue 3, open, has priority
        // 3). Both selects read the issues, the table of the select, and each one gets an alias of its own
        const expected = [
            { status: 'closed', issues: 1 },
            { status: 'in_progress', issues: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    issues: connection.countAll(),
                })
                .groupBy('status')
                .having((columns) =>
                    connection.exists(
                        connection
                            .selectFrom(tIssue)
                            .where(
                                tIssue.status.equals(columns.status).and(
                                    connection.exists(
                                        connection
                                            .selectFrom(tIssue)
                                            .where(tIssue.status.notEquals(columns.status).and(tIssue.priority.equals(3)))
                                            .selectOneColumn(tIssue.id),
                                    ),
                                ),
                            )
                            .selectOneColumn(tIssue.id),
                    ),
                )
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select _grouped_1_.status as status, _grouped_1_.issues as issues from (select status as status, count(*) as issues from issue group by status) as _grouped_1_ where exists(select id as result from issue where status = _grouped_1_.status and exists(select id as result from issue where status <> _grouped_1_.status and priority = ?1)) order by status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ status: string; issues: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('having-an-aggregate-of-the-select-as-the-column-of-a-select-of-an-in-written-by-the-user', async () => {
        // The count of the issues of each status, compared with a select over two projects whose column is that count:
        // every status
        const expectedStatuses = [
            { status: 'closed', issues: 1 },
            { status: 'in_progress', issues: 1 },
            { status: 'open', issues: 2 },
        ]
        ctx.mockNext(expectedStatuses)
        const connection = ctx.conn
        const statuses = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    issues: connection.count(tIssue.id),
                })
                .groupBy('status')
                .having(
                    connection
                        .count(tIssue.id)
                        .in(connection.subSelectUsing(tIssue).from(tProject).where(tProject.id.lessThan(3)).selectOneColumn(connection.count(tIssue.id))),
                )
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select status as status, count(id) as issues from issue group by status having count(id) in (select count(issue.id) as result from project where id < ?1) order by status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
          ]
        `)
        assertType<Exact<typeof statuses, Array<{ status: string; issues: number }>>>()
        expect(statuses).toEqual(expectedStatuses)

        // The same count compared with a select over one project whose column is that count, and the highest priority
        // of each status above 1 (open 3, closed 2) with a select whose column is that highest priority
        const expectedPriorities = [
            { status: 'closed', issues: 1 },
            { status: 'open', issues: 2 },
        ]
        ctx.mockNext(expectedPriorities)
        const priorities = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    issues: connection.count(tIssue.id),
                })
                .groupBy('status')
                .having(
                    connection
                        .count(tIssue.id)
                        .equals(
                            connection
                                .subSelectUsing(tIssue)
                                .from(tProject)
                                .where(tProject.id.equals(1))
                                .selectOneColumn(connection.count(tIssue.id))
                                .forUseAsInlineQueryValue()
                                .valueWhenNull(-1),
                        )
                        .and(
                            connection
                                .subSelectUsing(tIssue)
                                .from(tProject)
                                .where(tProject.id.equals(1))
                                .selectOneColumn(connection.max(tIssue.priority))
                                .forUseAsInlineQueryValue()
                                .valueWhenNull(-1)
                                .greaterThan(1),
                        ),
                )
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select status as status, count(id) as issues from issue group by status having count(id) = ifnull((select count(issue.id) as result from project where id = ?1), ?2) and ifnull((select max(issue.priority) as result from project where id = ?3), ?4) > ?5 order by status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            -1,
            1,
            -1,
            1,
          ]
        `)
        assertType<Exact<typeof priorities, Array<{ status: string; issues: number }>>>()
        expect(priorities).toEqual(expectedPriorities)
    })

    test('an-aggregate-of-the-select-as-the-column-of-a-select-of-an-in-in-the-select-list', async () => {
        // The count of the issues of each status, compared in the select list with a select over two projects whose
        // column is that count: true for every status
        const expectedMatches = [
            { status: 'closed', matches: true },
            { status: 'in_progress', matches: true },
            { status: 'open', matches: true },
        ]
        ctx.mockNext(expectedMatches)
        const connection = ctx.conn
        const matches = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    matches: connection
                        .count(tIssue.id)
                        .in(connection.subSelectUsing(tIssue).from(tProject).where(tProject.id.lessThan(3)).selectOneColumn(connection.count(tIssue.id))),
                })
                .groupBy('status')
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select status as status, count(id) in (select count(issue.id) as result from project where id < ?1) as matches from issue group by status order by status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
          ]
        `)
        assertType<Exact<typeof matches, Array<{ status: string; matches: boolean }>>>()
        expect(matches).toEqual(expectedMatches)
    })

    test('an-aggregate-of-the-select-inside-a-select-of-the-order-by', async () => {
        // First the status with two issues, whose count is the one of a select over two projects whose column is that
        // count; then the others by name
        const expected = [
            { status: 'open', issues: 2 },
            { status: 'closed', issues: 1 },
            { status: 'in_progress', issues: 1 },
        ]
        ctx.mockNext(expected)
        const connection = ctx.conn
        const rows = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    issues: connection.count(tIssue.id),
                })
                .groupBy('status')
                .orderBy(
                    connection
                        .count(tIssue.id)
                        .equals(2)
                        .and(
                            connection
                                .count(tIssue.id)
                                .in(
                                    connection
                                        .subSelectUsing(tIssue)
                                        .from(tProject)
                                        .where(tProject.id.lessThan(3))
                                        .selectOneColumn(connection.count(tIssue.id)),
                                ),
                        ),
                    'desc nulls last',
                )
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select status as status, count(id) as issues from issue group by status order by count(issue.id) = ?1 and count(issue.id) in (select count(issue.id) as result from project where id < ?2) desc, status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
            3,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ status: string; issues: number }>>>()
        expect(rows).toEqual(expected)

        // By ten times that count, read from a select over one project, less the highest priority of the status: closed
        // 8, in_progress 9, open 17
        const expectedByCount = [
            { status: 'closed', issues: 1 },
            { status: 'in_progress', issues: 1 },
            { status: 'open', issues: 2 },
        ]
        ctx.mockNext(expectedByCount)
        const byCount = sync(
            connection
                .selectFrom(tIssue)
                .select({
                    status: tIssue.status,
                    issues: connection.count(tIssue.id),
                })
                .groupBy('status')
                .orderBy(
                    connection
                        .subSelectUsing(tIssue)
                        .from(tProject)
                        .where(tProject.id.equals(1))
                        .selectOneColumn(connection.count(tIssue.id))
                        .forUseAsInlineQueryValue()
                        .valueWhenNull(0)
                        .multiply(10)
                        .subtract(connection.max(tIssue.priority)),
                    'asc nulls last',
                )
                .orderBy('status')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select status as status, count(id) as issues from issue group by status order by (ifnull((select count(issue.id) as result from project where id = ?1), ?2) * ?3) - max(issue.priority) is null, (ifnull((select count(issue.id) as result from project where id = ?4), ?5) * ?6) - max(issue.priority) asc, status"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            0,
            10,
            1,
            0,
            10,
          ]
        `)
        assertType<Exact<typeof byCount, Array<{ status: string; issues: number }>>>()
        expect(byCount).toEqual(expectedByCount)
    })
})
