// In the object of a left join, a value that tells whether the join found a row (`isNull()`, `isNotNull()` or
// `valueWhenNull(…)` of a column required in its table, and what is computed from them) or a value of the group
// (`count`, `countAll`, `aggregateAsArray…`) keeps the object when the join finds no row; the columns of the join are
// optional in it. Every other value of the join (its columns, a comparison like `is(…)`, the default of an optional
// column, a constant) is the row, and goes with it.
//
// The query reads the issues with the assignee's left join. Rows of the seed:
//
//   issue 1: assignee Ada Lovelace (1)
//   issue 2: assignee Grace Hopper (2)
//   issue 3: no assignee
//   issue 4: assignee Alan Turing (3)
//
// No issue has a parent, so the parent's left join never finds a row. The mocks give the raw rows the database
// returns.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import {
    TsSqlError,
    type BooleanType,
    type IfValueSource,
    type IntType,
    type OptionalityOf,
    type StringType,
    type ValueSource,
    dynamicPickPaths,
} from '#ts-sql-query'
import { tAppUser, tIssue, tProject } from '../../domain/connection.js'
import { ctx } from './setup.js'

function reasonOf(e: unknown): string | undefined {
    if (e instanceof TsSqlError) return e.errorReason.reason
    return undefined
}

function messageOf(e: unknown): string | undefined {
    if (e instanceof Error) return e.message
    return undefined
}

function columnPathOf(e: unknown): string | undefined {
    if (e instanceof TsSqlError && e.errorReason.reason === 'MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE') return e.errorReason.columnPath
    return undefined
}

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    function source() {
        const connection = ctx.conn
        const user = tAppUser.forUseInLeftJoin()
        const q = connection.selectFrom(tIssue).leftJoin(user).on(user.id.equals(tIssue.assigneeId))
        return { connection, user, q }
    }

    test('value-when-null-of-a-required-column-keeps-the-object', async () => {
        // The name with a default for the issue without assignee: the object is there for issue 3, with the default
        // and without the id
        const { user, q } = source()
        ctx.mockNext([
            { iid: 1, 'x.n': 'Ada Lovelace', 'x.a': 1 },
            { iid: 2, 'x.n': 'Grace Hopper', 'x.a': 2 },
            { iid: 3, 'x.n': 'Unassigned', 'x.a': null },
            { iid: 4, 'x.n': 'Alan Turing', 'x.a': 3 },
        ])
        const result = await q
            .select({ iid: tIssue.id, x: { n: user.fullName.valueWhenNull('Unassigned'), a: user.id } })
            .orderBy('iid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, ifnull(app_user.full_name, ?) as \`x.n\`, app_user.id as \`x.a\` from issue left join app_user on app_user.id = issue.assignee_id order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "Unassigned",
          ]
        `)
        assertType<Exact<typeof result, Array<{ iid: number; x: { n: string; a?: number } }>>>()
        expect(result).toEqual([
            { iid: 1, x: { n: 'Ada Lovelace', a: 1 } },
            { iid: 2, x: { n: 'Grace Hopper', a: 2 } },
            { iid: 3, x: { n: 'Unassigned' } },
            { iid: 4, x: { n: 'Alan Turing', a: 3 } },
        ])
    })

    test('is-not-null-of-a-required-column-keeps-the-object', async () => {
        // Whether the join found the assignee, next to its name: for issue 3 the object says it didn't
        const { user, q } = source()
        ctx.mockNext([
            { iid: 1, 'x.found': true, 'x.name': 'Ada Lovelace' },
            { iid: 2, 'x.found': true, 'x.name': 'Grace Hopper' },
            { iid: 3, 'x.found': false, 'x.name': null },
            { iid: 4, 'x.found': true, 'x.name': 'Alan Turing' },
        ])
        const result = await q
            .select({ iid: tIssue.id, x: { found: user.id.isNotNull(), name: user.fullName } })
            .orderBy('iid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, app_user.id is not null as \`x.found\`, app_user.full_name as \`x.name\` from issue left join app_user on app_user.id = issue.assignee_id order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ iid: number; x: { found: boolean; name?: string } }>>>()
        expect(result).toEqual([
            { iid: 1, x: { found: true, name: 'Ada Lovelace' } },
            { iid: 2, x: { found: true, name: 'Grace Hopper' } },
            { iid: 3, x: { found: false } },
            { iid: 4, x: { found: true, name: 'Alan Turing' } },
        ])
    })

    test('a-value-computed-from-is-null-keeps-the-object', async () => {
        // The name with a default, followed by a text, and whether the assignee is missing: both are computed from a
        // value about the row, so they keep the object for issue 3
        const { user, q } = source()
        ctx.mockNext([
            { iid: 1, 'x.label': 'Ada Lovelace!', 'x.missing': false, 'x.id': 1 },
            { iid: 2, 'x.label': 'Grace Hopper!', 'x.missing': false, 'x.id': 2 },
            { iid: 3, 'x.label': '-!', 'x.missing': true, 'x.id': null },
            { iid: 4, 'x.label': 'Alan Turing!', 'x.missing': false, 'x.id': 3 },
        ])
        const result = await q
            .select({
                iid: tIssue.id,
                x: { label: user.fullName.valueWhenNull('-').concat('!'), missing: user.id.isNotNull().negate(), id: user.id },
            })
            .orderBy('iid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, concat(ifnull(app_user.full_name, ?), ?) as \`x.label\`, not (app_user.id is not null) as \`x.missing\`, app_user.id as \`x.id\` from issue left join app_user on app_user.id = issue.assignee_id order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "-",
            "!",
          ]
        `)
        assertType<Exact<typeof result, Array<{ iid: number; x: { label: string; missing: boolean; id?: number } }>>>()
        expect(result).toEqual([
            { iid: 1, x: { label: 'Ada Lovelace!', missing: false, id: 1 } },
            { iid: 2, x: { label: 'Grace Hopper!', missing: false, id: 2 } },
            { iid: 3, x: { label: '-!', missing: true } },
            { iid: 4, x: { label: 'Alan Turing!', missing: false, id: 3 } },
        ])
    })

    test('count-and-count-all-keep-the-object', async () => {
        // The count of the assignee's id and the rows of the issue, next to the id: values of the group, so the object
        // is there for issue 3, with a count of 0 and one row
        const { connection, user, q } = source()
        ctx.mockNext([
            { iid: 1, 'x.c': 1, 'x.all': 1, 'x.id': 1 },
            { iid: 2, 'x.c': 1, 'x.all': 1, 'x.id': 2 },
            { iid: 3, 'x.c': 0, 'x.all': 1, 'x.id': null },
            { iid: 4, 'x.c': 1, 'x.all': 1, 'x.id': 3 },
        ])
        const result = await q
            .select({ iid: tIssue.id, x: { c: connection.count(user.id), all: connection.countAll(), id: user.id } })
            .groupByNonAggregatedColumns()
            .orderBy('iid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, count(app_user.id) as \`x.c\`, count(*) as \`x.all\`, app_user.id as \`x.id\` from issue left join app_user on app_user.id = issue.assignee_id group by issue.id, app_user.id order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ iid: number; x: { c: number; all: number; id?: number } }>>>()
        expect(result).toEqual([
            { iid: 1, x: { c: 1, all: 1, id: 1 } },
            { iid: 2, x: { c: 1, all: 1, id: 2 } },
            { iid: 3, x: { c: 0, all: 1 } },
            { iid: 4, x: { c: 1, all: 1, id: 3 } },
        ])
    })

    test('a-value-of-the-row-goes-with-the-row', async () => {
        // A comparison and a constant don't tell whether the join found a row: the object is missing for issue 3
        const { connection, user, q } = source()
        ctx.mockNext([
            { iid: 1, 'x.isAda': true, 'x.k': '-', 'x.a': 1 },
            { iid: 2, 'x.isAda': false, 'x.k': '-', 'x.a': 2 },
            { iid: 3, 'x.isAda': false, 'x.k': '-', 'x.a': null },
            { iid: 4, 'x.isAda': false, 'x.k': '-', 'x.a': 3 },
        ])
        const result = await q
            .select({ iid: tIssue.id, x: { isAda: user.fullName.is('Ada Lovelace'), k: connection.const('-', 'string'), a: user.id } })
            .orderBy('iid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, app_user.full_name <=> ? as \`x.isAda\`, ? as \`x.k\`, app_user.id as \`x.a\` from issue left join app_user on app_user.id = issue.assignee_id order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "Ada Lovelace",
            "-",
          ]
        `)
        assertType<Exact<typeof result, Array<{ iid: number; x?: { isAda: boolean; k: string; a: number } }>>>()
        expect(result).toEqual([
            { iid: 1, x: { isAda: true, k: '-', a: 1 } },
            { iid: 2, x: { isAda: false, k: '-', a: 2 } },
            { iid: 3 },
            { iid: 4, x: { isAda: false, k: '-', a: 3 } },
        ])
    })

    test('value-when-null-of-an-optional-column-goes-with-the-row', async () => {
        // The body of the parent is optional in its table: its default describes a parent found without a body, so
        // the object goes with the row, and no issue has a parent
        const { connection } = source()
        const parent = tIssue.forUseInLeftJoinAs('parent')
        ctx.mockNext([
            { iid: 1, 'x.body': '-', 'x.title': null },
            { iid: 2, 'x.body': '-', 'x.title': null },
            { iid: 3, 'x.body': '-', 'x.title': null },
            { iid: 4, 'x.body': '-', 'x.title': null },
        ])
        const result = await connection
            .selectFrom(tIssue)
            .leftJoin(parent)
            .on(parent.id.equals(tIssue.parentId))
            .select({ iid: tIssue.id, x: { body: parent.body.valueWhenNull('-'), title: parent.title } })
            .orderBy('iid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, ifnull(parent.body, ?) as \`x.body\`, parent.title as \`x.title\` from issue left join issue as parent on parent.id = issue.parent_id order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "-",
          ]
        `)
        assertType<Exact<typeof result, Array<{ iid: number; x?: { body: string; title: string } }>>>()
        expect(result).toEqual([{ iid: 1 }, { iid: 2 }, { iid: 3 }, { iid: 4 }])
    })

    test('as-required-in-optional-object-keeps-the-object-of-the-row', async () => {
        // The id marked with asRequiredInOptionalObject: the object is the row again, missing for issue 3 with its
        // default
        const { user, q } = source()
        ctx.mockNext([
            { iid: 1, 'x.n': 'Ada Lovelace', 'x.a': 1 },
            { iid: 2, 'x.n': 'Grace Hopper', 'x.a': 2 },
            { iid: 3, 'x.n': 'Unassigned', 'x.a': null },
            { iid: 4, 'x.n': 'Alan Turing', 'x.a': 3 },
        ])
        const result = await q
            .select({ iid: tIssue.id, x: { n: user.fullName.valueWhenNull('Unassigned'), a: user.id.asRequiredInOptionalObject() } })
            .orderBy('iid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, ifnull(app_user.full_name, ?) as \`x.n\`, app_user.id as \`x.a\` from issue left join app_user on app_user.id = issue.assignee_id order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "Unassigned",
          ]
        `)
        assertType<Exact<typeof result, Array<{ iid: number; x?: { n: string; a: number } }>>>()
        expect(result).toEqual([
            { iid: 1, x: { n: 'Ada Lovelace', a: 1 } },
            { iid: 2, x: { n: 'Grace Hopper', a: 2 } },
            { iid: 3 },
            { iid: 4, x: { n: 'Alan Turing', a: 3 } },
        ])
    })

    test('projecting-optional-values-as-nullable-keeps-the-object', async () => {
        // With every property there, the object of issue 3 has the default and a null id
        const { user, q } = source()
        ctx.mockNext([
            { iid: 1, 'x.n': 'Ada Lovelace', 'x.a': 1 },
            { iid: 2, 'x.n': 'Grace Hopper', 'x.a': 2 },
            { iid: 3, 'x.n': 'Unassigned', 'x.a': null },
            { iid: 4, 'x.n': 'Alan Turing', 'x.a': 3 },
        ])
        const result = await q
            .select({ iid: tIssue.id, x: { n: user.fullName.valueWhenNull('Unassigned'), a: user.id } })
            .projectingOptionalValuesAsNullable()
            .orderBy('iid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, ifnull(app_user.full_name, ?) as \`x.n\`, app_user.id as \`x.a\` from issue left join app_user on app_user.id = issue.assignee_id order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "Unassigned",
          ]
        `)
        assertType<Exact<typeof result, Array<{ iid: number; x: { n: string; a: number | null } }>>>()
        expect(result).toEqual([
            { iid: 1, x: { n: 'Ada Lovelace', a: 1 } },
            { iid: 2, x: { n: 'Grace Hopper', a: 2 } },
            { iid: 3, x: { n: 'Unassigned', a: null } },
            { iid: 4, x: { n: 'Alan Turing', a: 3 } },
        ])
    })

    test('a-compound-select-keeps-the-object', async () => {
        // The issues up to 2 and from 3 on, joined with union all: the object of issue 3 is there, as in the select
        // written alone
        const { user, q } = source()
        ctx.mockNext([
            { iid: 1, 'x.n': 'Ada Lovelace', 'x.a': 1 },
            { iid: 2, 'x.n': 'Grace Hopper', 'x.a': 2 },
            { iid: 3, 'x.n': 'Unassigned', 'x.a': null },
            { iid: 4, 'x.n': 'Alan Turing', 'x.a': 3 },
        ])
        const result = await q
            .where(tIssue.id.lessOrEqual(2))
            .select({ iid: tIssue.id, x: { n: user.fullName.valueWhenNull('Unassigned'), a: user.id } })
            .unionAll(q.where(tIssue.id.greaterOrEqual(3)).select({ iid: tIssue.id, x: { n: user.fullName.valueWhenNull('Unassigned'), a: user.id } }))
            .orderBy('iid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, ifnull(app_user.full_name, ?) as \`x.n\`, app_user.id as \`x.a\` from issue left join app_user on app_user.id = issue.assignee_id where issue.id <= ? union all select issue.id as iid, ifnull(app_user.full_name, ?) as \`x.n\`, app_user.id as \`x.a\` from issue left join app_user on app_user.id = issue.assignee_id where issue.id >= ? order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "Unassigned",
            2,
            "Unassigned",
            3,
          ]
        `)
        assertType<Exact<typeof result, Array<{ iid: number; x: { n: string; a?: number } }>>>()
        expect(result).toEqual([
            { iid: 1, x: { n: 'Ada Lovelace', a: 1 } },
            { iid: 2, x: { n: 'Grace Hopper', a: 2 } },
            { iid: 3, x: { n: 'Unassigned' } },
            { iid: 4, x: { n: 'Alan Turing', a: 3 } },
        ])
    })

    test('a-compound-select-takes-a-required-value-in-its-other-select', async () => {
        // A count in the first select and a constant in the second: both are required, so they compile together, in
        // both orders
        const { connection, user, q } = source()
        ctx.mockNext([
            { iid: 3, c: 0 },
            { iid: 9, c: 9 },
        ])
        const result = await q
            .where(tIssue.id.equals(3))
            .select({ iid: tIssue.id, c: connection.count(user.id) })
            .groupByNonAggregatedColumns()
            .unionAll(connection.selectFromNoTable().select({ iid: connection.const(9, 'int'), c: connection.const(9, 'int') }))
            .orderBy('iid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, count(app_user.id) as c from issue left join app_user on app_user.id = issue.assignee_id where issue.id = ? group by issue.id union all select ? as iid, ? as c order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
            9,
            9,
          ]
        `)
        assertType<Exact<typeof result, Array<{ iid: number; c: number }>>>()
        expect(result).toEqual([
            { iid: 3, c: 0 },
            { iid: 9, c: 9 },
        ])

        ctx.mockNext([
            { iid: 3, c: 0 },
            { iid: 9, c: 9 },
        ])
        const reversed = await connection
            .selectFromNoTable()
            .select({ iid: connection.const(9, 'int'), c: connection.const(9, 'int') })
            .unionAll(
                q
                    .where(tIssue.id.equals(3))
                    .select({ iid: tIssue.id, c: connection.count(user.id) })
                    .groupByNonAggregatedColumns(),
            )
            .orderBy('iid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select ? as iid, ? as c union all select issue.id as iid, count(app_user.id) as c from issue left join app_user on app_user.id = issue.assignee_id where issue.id = ? group by issue.id order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            9,
            9,
            3,
          ]
        `)
        assertType<Exact<typeof reversed, Array<{ iid: number; c: number }>>>()
        expect(reversed).toEqual([
            { iid: 3, c: 0 },
            { iid: 9, c: 9 },
        ])
    })

    test('a-with-keeps-the-object', async () => {
        // The object read back from a with is the one of the select written without it
        const { connection, user, q } = source()
        const w = q
            .select({ iid: tIssue.id, x: { n: user.fullName.valueWhenNull('Unassigned'), a: user.id }, d: { found: user.id.isNotNull(), name: user.fullName } })
            .forUseInQueryAs('w')
        ctx.mockNext([
            { iid: 1, 'x.n': 'Ada Lovelace', 'x.a': 1, 'd.found': true, 'd.name': 'Ada Lovelace' },
            { iid: 2, 'x.n': 'Grace Hopper', 'x.a': 2, 'd.found': true, 'd.name': 'Grace Hopper' },
            { iid: 3, 'x.n': 'Unassigned', 'x.a': null, 'd.found': false, 'd.name': null },
            { iid: 4, 'x.n': 'Alan Turing', 'x.a': 3, 'd.found': true, 'd.name': 'Alan Turing' },
        ])
        const result = await connection.selectFrom(w).select({ iid: w.iid, x: w.x, d: w.d }).orderBy('iid').executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with w as (select issue.id as iid, ifnull(app_user.full_name, ?) as \`x.n\`, app_user.id as \`x.a\`, app_user.id is not null as \`d.found\`, app_user.full_name as \`d.name\` from issue left join app_user on app_user.id = issue.assignee_id) select iid as iid, \`x.n\` as \`x.n\`, \`x.a\` as \`x.a\`, \`d.found\` as \`d.found\`, \`d.name\` as \`d.name\` from w order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "Unassigned",
          ]
        `)
        assertType<Exact<typeof result, Array<{ iid: number; x: { n: string; a?: number }; d: { found: boolean; name?: string } }>>>()
        expect(result).toEqual([
            { iid: 1, x: { n: 'Ada Lovelace', a: 1 }, d: { found: true, name: 'Ada Lovelace' } },
            { iid: 2, x: { n: 'Grace Hopper', a: 2 }, d: { found: true, name: 'Grace Hopper' } },
            { iid: 3, x: { n: 'Unassigned' }, d: { found: false } },
            { iid: 4, x: { n: 'Alan Turing', a: 3 }, d: { found: true, name: 'Alan Turing' } },
        ])
    })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('an-element-of-aggregate-as-array-with-a-value-outside-the-row-stays', async () => {
        // The assignee of each issue as an array of one element: for issue 3 the element is there, with the default
        const { connection, user, q } = source()
        ctx.mockNext([
            { iid: 1, list: [{ n: 'Ada Lovelace', a: 1 }] },
            { iid: 2, list: [{ n: 'Grace Hopper', a: 2 }] },
            { iid: 3, list: [{ n: 'Unassigned', a: null }] },
            { iid: 4, list: [{ n: 'Alan Turing', a: 3 }] },
        ])
        const result = await q
            .select({ iid: tIssue.id, list: connection.aggregateAsArray({ n: user.fullName.valueWhenNull('Unassigned'), a: user.id }) })
            .groupBy('iid')
            .orderBy('iid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, cast(json_arrayagg(json_object('n', ifnull(app_user.full_name, ?), 'a', app_user.id)) as char) as list from issue left join app_user on app_user.id = issue.assignee_id group by issue.id order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "Unassigned",
          ]
        `)
        assertType<Exact<typeof result, Array<{ iid: number; list: Array<{ n: string; a?: number }> }>>>()
        expect(result).toEqual([
            { iid: 1, list: [{ n: 'Ada Lovelace', a: 1 }] },
            { iid: 2, list: [{ n: 'Grace Hopper', a: 2 }] },
            { iid: 3, list: [{ n: 'Unassigned' }] },
            { iid: 4, list: [{ n: 'Alan Turing', a: 3 }] },
        ])
    })
    */

    test('value-when-null-of-an-empty-text-without-allow-empty-string-rejects', async () => {
        // Without allowEmptyString an empty text is sent as null, so the default of issue 3 arrives null where its
        // type promises a text: reading it rejects with its own message
        const { user, q } = source()
        ctx.mockNext([{ iid: 3, n: null }])
        let caught: unknown
        try {
            await q
                .where(tIssue.id.equals(3))
                .select({ iid: tIssue.id, n: user.fullName.valueWhenNull('') })
                .executeSelectMany()
        } catch (e) {
            caught = e
        }
        expect(reasonOf(caught)).toBe('MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE')
        expect(messageOf(caught)).toContain("valueWhenNull('') gives no value on a connection without allowEmptyString")
    })

    test('value-when-null-of-an-empty-text-with-allow-empty-string', async () => {
        // With allowEmptyString the empty text arrives
        const conn = ctx.withAllowEmptyString()
        const user = tAppUser.forUseInLeftJoin()
        ctx.mockNext([{ iid: 3, n: '' }])
        const result = await conn
            .selectFrom(tIssue)
            .leftJoin(user)
            .on(user.id.equals(tIssue.assigneeId))
            .where(tIssue.id.equals(3))
            .select({ iid: tIssue.id, n: user.fullName.valueWhenNull('') })
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, ifnull(app_user.full_name, ?) as n from issue left join app_user on app_user.id = issue.assignee_id where issue.id = ?"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "",
            3,
          ]
        `)
        assertType<Exact<typeof result, Array<{ iid: number; n: string }>>>()
        expect(result).toEqual([{ iid: 3, n: '' }])
    })

    test('an-object-its-rule-leaves-out-reads-no-mandatory-value', async () => {
        // The body of the parent with an empty text as its default, next to its title: no issue has a parent, so the
        // object is left out, and its default, null without allowEmptyString, isn't required there
        const { connection } = source()
        const parent = tIssue.forUseInLeftJoinAs('parent')
        ctx.mockNext([
            { iid: 1, 'x.body': null, 'x.title': null },
            { iid: 2, 'x.body': null, 'x.title': null },
        ])
        const result = await connection
            .selectFrom(tIssue)
            .leftJoin(parent)
            .on(parent.id.equals(tIssue.parentId))
            .where(tIssue.id.lessOrEqual(2))
            .select({ iid: tIssue.id, x: { body: parent.body.valueWhenNull(''), title: parent.title } })
            .orderBy('iid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, ifnull(parent.body, ?) as \`x.body\`, parent.title as \`x.title\` from issue left join issue as parent on parent.id = issue.parent_id where issue.id <= ? order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            null,
            2,
          ]
        `)
        assertType<Exact<typeof result, Array<{ iid: number; x?: { body: string; title: string } }>>>()
        expect(result).toEqual([{ iid: 1 }, { iid: 2 }])
    })

    test('an-object-inside-an-object-its-rule-leaves-out-reads-no-mandatory-value', async () => {
        // The body of the parent with an empty text as its default, in an object inside the one of the parent's id: no
        // issue has a parent, so the outer object is left out, and with it the inner one, whose default, null without
        // allowEmptyString, isn't required there
        const { connection } = source()
        const parent = tIssue.forUseInLeftJoinAs('parent')
        ctx.mockNext([
            { iid: 1, 'x.a': null, 'x.y.b': null },
            { iid: 2, 'x.a': null, 'x.y.b': null },
        ])
        const result = await connection
            .selectFrom(tIssue)
            .leftJoin(parent)
            .on(parent.id.equals(tIssue.parentId))
            .where(tIssue.id.lessOrEqual(2))
            .select({ iid: tIssue.id, x: { a: parent.id, y: { b: parent.body.valueWhenNull('') } } })
            .orderBy('iid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, parent.id as \`x.a\`, ifnull(parent.body, ?) as \`x.y.b\` from issue left join issue as parent on parent.id = issue.parent_id where issue.id <= ? order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            null,
            2,
          ]
        `)
        assertType<Exact<typeof result, Array<{ iid: number; x?: { a: number; y: { b: string } } }>>>()
        expect(result).toEqual([{ iid: 1 }, { iid: 2 }])
    })

    test('an-object-inside-an-object-its-rule-keeps-rejects-a-missing-mandatory-value', async () => {
        // The same inner object next to the title of the issue, which keeps the outer object: the default of the body,
        // null without allowEmptyString, is required there, and reading it rejects with the path of the inner value
        const { connection } = source()
        const parent = tIssue.forUseInLeftJoinAs('parent')
        ctx.mockNext([{ iid: 1, 'x.t': 'Login page returns 500', 'x.y.b': null }])
        let caught: unknown
        try {
            await connection
                .selectFrom(tIssue)
                .leftJoin(parent)
                .on(parent.id.equals(tIssue.parentId))
                .where(tIssue.id.equals(1))
                .select({ iid: tIssue.id, x: { t: tIssue.title, y: { b: parent.body.valueWhenNull('') } } })
                .executeSelectMany()
        } catch (e) {
            caught = e
        }

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, issue.title as \`x.t\`, ifnull(parent.body, ?) as \`x.y.b\` from issue left join issue as parent on parent.id = issue.parent_id where issue.id = ?"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            null,
            1,
          ]
        `)
        expect(reasonOf(caught)).toBe('MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE')
        expect(columnPathOf(caught)).toBe('x.y.b')
        expect(messageOf(caught)).toContain("valueWhenNull('') gives no value")
    })

    test('a-pick-of-a-value-outside-the-row-keeps-the-object', async () => {
        // The assignee's id, always picked, and whether the assignee is missing, picked by the caller: when it is
        // picked, the object is there for issue 3 without the id, so the id is optional in the type
        const { user, q } = source()
        const availableFields = { iid: tIssue.id, x: { a: user.id, missing: user.id.isNull() } }
        ctx.mockNext([
            { iid: 1, 'x.a': 1, 'x.missing': false },
            { iid: 2, 'x.a': 2, 'x.missing': false },
            { iid: 3, 'x.a': null, 'x.missing': true },
            { iid: 4, 'x.a': 3, 'x.missing': false },
        ])
        const result = await q
            .select(dynamicPickPaths(availableFields, ['x.missing'], ['iid', 'x.a']))
            .orderBy('iid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, app_user.id as \`x.a\`, app_user.id is null as \`x.missing\` from issue left join app_user on app_user.id = issue.assignee_id order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ iid: number; x?: { a?: number; missing?: boolean } }>>>()
        expect(result).toEqual([
            { iid: 1, x: { a: 1, missing: false } },
            { iid: 2, x: { a: 2, missing: false } },
            { iid: 3, x: { missing: true } },
            { iid: 4, x: { a: 3, missing: false } },
        ])

        // Without it, the object is the row of the assignee, missing for issue 3
        ctx.mockNext([
            { iid: 1, 'x.a': 1 },
            { iid: 2, 'x.a': 2 },
            { iid: 3, 'x.a': null },
            { iid: 4, 'x.a': 3 },
        ])
        const withoutIt = await q
            .select(dynamicPickPaths(availableFields, [], ['iid', 'x.a']))
            .orderBy('iid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, app_user.id as \`x.a\` from issue left join app_user on app_user.id = issue.assignee_id order by iid"`,
        )
        assertType<Exact<typeof withoutIt, Array<{ iid: number; x?: { a?: number; missing?: boolean } }>>>()
        expect(withoutIt).toEqual([{ iid: 1, x: { a: 1 } }, { iid: 2, x: { a: 2 } }, { iid: 3 }, { iid: 4, x: { a: 3 } }])
    })

    test('in-a-select-of-a-count-is-of-the-row', async () => {
        // Whether the parent's assignee, 0 when it has none, is in the number of projects: the count is of the group of
        // the select inside the in, not of the parent, so the object is the parent's row, and no issue has a parent
        const { connection } = source()
        const parent = tIssue.forUseInLeftJoinAs('parent')
        ctx.mockNext([
            { iid: 1, 'x.t': null, 'x.k': false },
            { iid: 2, 'x.t': null, 'x.k': false },
        ])
        const result = await connection
            .selectFrom(tIssue)
            .leftJoin(parent)
            .on(parent.id.equals(tIssue.parentId))
            .where(tIssue.id.lessOrEqual(2))
            .select({
                iid: tIssue.id,
                x: { t: parent.title, k: parent.assigneeId.valueWhenNull(0).in(connection.selectFrom(tProject).selectOneColumn(connection.countAll())) },
            })
            .orderBy('iid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, parent.title as \`x.t\`, ifnull(parent.assignee_id, ?) in (select count(*) as result from project) as \`x.k\` from issue left join issue as parent on parent.id = issue.parent_id where issue.id <= ? order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            2,
          ]
        `)
        assertType<Exact<typeof result, Array<{ iid: number; x?: { t: string; k: boolean } }>>>()
        expect(result).toEqual([{ iid: 1 }, { iid: 2 }])
    })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('an-element-of-aggregate-as-array-with-value-when-null-of-an-empty-text-rejects', async () => {
        // The element of issue 3 has the default of the name, an empty text, which arrives null without
        // allowEmptyString where its type promises a text: reading it rejects with its own message
        const { connection, user, q } = source()
        ctx.mockNext([{ iid: 3, list: [{ n: null, a: null }] }])
        let caught: unknown
        try {
            await q
                .where(tIssue.id.equals(3))
                .select({ iid: tIssue.id, list: connection.aggregateAsArray({ n: user.fullName.valueWhenNull(''), a: user.id }) })
                .groupBy('iid')
                .executeSelectMany()
        } catch (e) {
            caught = e
        }

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, cast(json_arrayagg(json_object('n', ifnull(app_user.full_name, ?), 'a', app_user.id)) as char) as list from issue left join app_user on app_user.id = issue.assignee_id where issue.id = ? group by issue.id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            null,
            3,
          ]
        `)
        expect(reasonOf(caught)).toBe('MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE')
        expect(messageOf(caught)).toContain("valueWhenNull('') gives no value")
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('an-aggregate-as-array-inside-an-object-its-rule-leaves-out-reads-no-mandatory-value', async () => {
        // The names of the assignees, with an empty text as their default, next to the parent's id: issue 3 has no
        // parent, so the object is left out, and with it the array, whose element of issue 3, without an assignee, has
        // its default, null without allowEmptyString, which isn't required there
        const { connection, user, q } = source()
        const parent = tIssue.forUseInLeftJoinAs('parent')
        ctx.mockNext([{ iid: 3, 'x.a': null, 'x.list': [{ n: null }] }])
        const result = await q
            .leftJoin(parent)
            .on(parent.id.equals(tIssue.parentId))
            .where(tIssue.id.equals(3))
            .select({
                iid: tIssue.id,
                x: { a: parent.id.asRequiredInOptionalObject(), list: connection.aggregateAsArray({ n: user.fullName.valueWhenNull('') }) },
            })
            .groupBy('iid', 'x.a')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, parent.id as \`x.a\`, cast(json_arrayagg(json_object('n', ifnull(app_user.full_name, ?))) as char) as \`x.list\` from issue left join app_user on app_user.id = issue.assignee_id left join issue as parent on parent.id = issue.parent_id where issue.id = ? group by issue.id, parent.id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot()
        assertType<Exact<typeof result, Array<{ iid: number; x?: { a: number; list: Array<{ n: string }> } }>>>()
        expect(result).toEqual([{ iid: 3 }])
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('an-aggregate-as-array-inside-an-object-its-rule-keeps-rejects-a-missing-mandatory-value', async () => {
        // The same array next to the title of the issue, which keeps the object: the default of the name, null without
        // allowEmptyString, is required there, and reading it rejects with the path of the value in the array
        const { connection, user, q } = source()
        ctx.mockNext([{ iid: 3, 'x.t': 'Migrate to ESM', 'x.list': [{ n: null }] }])
        let caught: unknown
        try {
            await q
                .where(tIssue.id.equals(3))
                .select({ iid: tIssue.id, x: { t: tIssue.title, list: connection.aggregateAsArray({ n: user.fullName.valueWhenNull('') }) } })
                .groupBy('iid', 'x.t')
                .executeSelectMany()
        } catch (e) {
            caught = e
        }

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, issue.title as \`x.t\`, cast(json_arrayagg(json_object('n', ifnull(app_user.full_name, ?))) as char) as \`x.list\` from issue left join app_user on app_user.id = issue.assignee_id where issue.id = ? group by issue.id, issue.title"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot()
        expect(reasonOf(caught)).toBe('MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE')
        expect(columnPathOf(caught)).toBe('x.list[0].n')
        expect(messageOf(caught)).toContain("valueWhenNull('') gives no value")
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('an-aggregate-as-array-of-values-inside-an-object-its-rule-leaves-out-reads-no-mandatory-value', async () => {
        // The names of the assignees as values, with an empty text as their default, next to the parent's id: issue 3
        // has no parent, so the object is left out, and with it the array, whose value of issue 3, without an
        // assignee, is its default, null without allowEmptyString, which isn't required there
        const { connection, user, q } = source()
        const parent = tIssue.forUseInLeftJoinAs('parent')
        ctx.mockNext([{ iid: 3, 'x.a': null, 'x.list': [null] }])
        const result = await q
            .leftJoin(parent)
            .on(parent.id.equals(tIssue.parentId))
            .where(tIssue.id.equals(3))
            .select({
                iid: tIssue.id,
                x: { a: parent.id.asRequiredInOptionalObject(), list: connection.aggregateAsArrayOfOneColumn(user.fullName.valueWhenNull('')) },
            })
            .groupBy('iid', 'x.a')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, parent.id as \`x.a\`, cast(json_arrayagg(ifnull(app_user.full_name, ?)) as char) as \`x.list\` from issue left join app_user on app_user.id = issue.assignee_id left join issue as parent on parent.id = issue.parent_id where issue.id = ? group by issue.id, parent.id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            null,
            3,
          ]
        `)
        assertType<Exact<typeof result, Array<{ iid: number; x?: { a: number; list: Array<string> } }>>>()
        expect(result).toEqual([{ iid: 3 }])
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('an-aggregate-as-array-of-values-inside-an-object-its-rule-keeps-rejects-a-missing-mandatory-value', async () => {
        // The same array of values next to the title of the issue, which keeps the object: the default of the name,
        // null without allowEmptyString, is required there, and reading it rejects with the path of the value
        const { connection, user, q } = source()
        ctx.mockNext([{ iid: 3, 'x.t': 'Migrate to ESM', 'x.list': [null] }])
        let caught: unknown
        try {
            await q
                .where(tIssue.id.equals(3))
                .select({ iid: tIssue.id, x: { t: tIssue.title, list: connection.aggregateAsArrayOfOneColumn(user.fullName.valueWhenNull('')) } })
                .groupBy('iid', 'x.t')
                .executeSelectMany()
        } catch (e) {
            caught = e
        }

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, issue.title as \`x.t\`, cast(json_arrayagg(ifnull(app_user.full_name, ?)) as char) as \`x.list\` from issue left join app_user on app_user.id = issue.assignee_id where issue.id = ? group by issue.id, issue.title"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            null,
            3,
          ]
        `)
        expect(reasonOf(caught)).toBe('MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE')
        expect(columnPathOf(caught)).toBe('x.list[0]')
        expect(messageOf(caught)).toContain("valueWhenNull('') gives no value")
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('an-aggregate-as-array-two-objects-deep-rejects-with-the-path-from-the-outer-object', async () => {
        // The array of objects inside an object inside the object kept by the title: the default of the name of issue
        // 3 rejects with the path from the outer object
        const { connection, user, q } = source()
        ctx.mockNext([{ iid: 3, 'x.t': 'Migrate to ESM', 'x.y.list': [{ n: null }] }])
        let caught: unknown
        try {
            await q
                .where(tIssue.id.equals(3))
                .select({ iid: tIssue.id, x: { t: tIssue.title, y: { list: connection.aggregateAsArray({ n: user.fullName.valueWhenNull('') }) } } })
                .groupBy('iid', 'x.t')
                .executeSelectMany()
        } catch (e) {
            caught = e
        }

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, issue.title as \`x.t\`, cast(json_arrayagg(json_object('n', ifnull(app_user.full_name, ?))) as char) as \`x.y.list\` from issue left join app_user on app_user.id = issue.assignee_id where issue.id = ? group by issue.id, issue.title"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            null,
            3,
          ]
        `)
        expect(reasonOf(caught)).toBe('MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE')
        expect(columnPathOf(caught)).toBe('x.y.list[0].n')
        expect(messageOf(caught)).toContain("valueWhenNull('') gives no value")
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('an-inline-aggregated-array-of-a-select-inside-an-object-its-rule-leaves-out-reads-no-mandatory-value', async () => {
        // The body of the issue, with an empty text as its default, read as the objects of a select, next to the
        // parent's id: issue 3 has no parent and no body, so the object is left out, and with it the array
        const { connection, q } = source()
        const parent = tIssue.forUseInLeftJoinAs('parent')
        const other = tIssue.as('other')
        const bodies = connection
            .subSelectUsing(tIssue)
            .from(other)
            .where(other.id.equals(tIssue.id))
            .select({ b: other.body.valueWhenNull('') })
            .forUseAsInlineAggregatedArrayValue()
        ctx.mockNext([{ iid: 3, 'x.a': null, 'x.list': [{ b: null }] }])
        const result = await q
            .leftJoin(parent)
            .on(parent.id.equals(tIssue.parentId))
            .where(tIssue.id.equals(3))
            .select({ iid: tIssue.id, x: { a: parent.id.asRequiredInOptionalObject(), list: bodies } })
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, parent.id as \`x.a\`, cast((select json_arrayagg(json_object('b', ifnull(other.body, ?))) from issue as other where other.id = issue.id) as char) as \`x.list\` from issue left join app_user on app_user.id = issue.assignee_id left join issue as parent on parent.id = issue.parent_id where issue.id = ?"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            null,
            3,
          ]
        `)
        assertType<Exact<typeof result, Array<{ iid: number; x?: { a: number; list: Array<{ b: string }> } }>>>()
        expect(result).toEqual([{ iid: 3 }])
    })
    */

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — json_arrayagg (aggregateAsArray / JSON array projection) requires MariaDB 10.5+; earlier releases have no json_arrayagg function.
    /*
    test('an-inline-aggregated-array-of-a-select-inside-an-object-its-rule-keeps-rejects-a-missing-mandatory-value', async () => {
        // The same array next to the title of the issue, which keeps the object: the default of the body of issue 3,
        // null without allowEmptyString, rejects with the path of the value in the array
        const { connection, q } = source()
        const other = tIssue.as('other')
        const bodies = connection
            .subSelectUsing(tIssue)
            .from(other)
            .where(other.id.equals(tIssue.id))
            .select({ b: other.body.valueWhenNull('') })
            .forUseAsInlineAggregatedArrayValue()
        ctx.mockNext([{ iid: 3, 'x.t': 'Migrate to ESM', 'x.list': [{ b: null }] }])
        let caught: unknown
        try {
            await q
                .where(tIssue.id.equals(3))
                .select({ iid: tIssue.id, x: { t: tIssue.title, list: bodies } })
                .executeSelectMany()
        } catch (e) {
            caught = e
        }

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, issue.title as \`x.t\`, cast((select json_arrayagg(json_object('b', ifnull(other.body, ?))) from issue as other where other.id = issue.id) as char) as \`x.list\` from issue left join app_user on app_user.id = issue.assignee_id where issue.id = ?"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            null,
            3,
          ]
        `)
        expect(reasonOf(caught)).toBe('MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE')
        expect(columnPathOf(caught)).toBe('x.list[0].b')
        expect(messageOf(caught)).toContain("valueWhenNull('') gives no value")
    })
    */

    test('value-when-null-of-a-value-is-never-null-in-the-sql', async () => {
        // The body of each issue with a default: never null, so the operations on it write no null handling. Issues 1
        // and 3 have no body
        const { connection } = source()
        const body = tIssue.body.valueWhenNull('ESM')
        ctx.mockNext([
            { iid: 1, same: true, other: false, joined: 'Update hero copyESM', starts: false, ends: false, has: false, replaced: 'Update hero copy' },
            { iid: 2, same: false, other: true, joined: 'Redesign navbarUse new tokens', starts: false, ends: false, has: false, replaced: 'Redesign navbar' },
            { iid: 3, same: true, other: false, joined: 'Migrate to ESMESM', starts: false, ends: true, has: true, replaced: 'Migrate to x' },
            {
                iid: 4,
                same: false,
                other: true,
                joined: 'Document /v2/usersSee ADR-014',
                starts: false,
                ends: false,
                has: false,
                replaced: 'Document /v2/users',
            },
        ])
        const result = await connection
            .selectFrom(tIssue)
            .select({
                iid: tIssue.id,
                same: body.is('ESM'),
                other: body.isNot('ESM'),
                joined: tIssue.title.concatIgnoringNull(body),
                starts: tIssue.title.startsWith(body),
                ends: tIssue.title.endsWith(body),
                has: tIssue.title.contains(body),
                replaced: tIssue.title.replaceAll(body, 'x'),
            })
            .orderBy('iid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as iid, ifnull(body, ?) <=> ? as same, not (ifnull(body, ?) <=> ?) as other, concat_ws('', title, ifnull(body, ?)) as joined, title like concat(replace(replace(replace(ifnull(body, ?), '\\\\', '\\\\\\\\'), '%', '\\\\%'), '_', '\\\\_'), '%') as starts, title like concat('%', replace(replace(replace(ifnull(body, ?), '\\\\', '\\\\\\\\'), '%', '\\\\%'), '_', '\\\\_')) as ends, title like concat('%', replace(replace(replace(ifnull(body, ?), '\\\\', '\\\\\\\\'), '%', '\\\\%'), '_', '\\\\_'), '%') as has, replace(title, ifnull(body, ?), ?) as replaced from issue order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "ESM",
            "ESM",
            "ESM",
            "ESM",
            "ESM",
            "ESM",
            "ESM",
            "ESM",
            "ESM",
            "x",
          ]
        `)
        assertType<
            Exact<
                typeof result,
                Array<{ iid: number; same: boolean; other: boolean; joined: string; starts: boolean; ends: boolean; has: boolean; replaced: string }>
            >
        >()
        expect(result).toEqual([
            { iid: 1, same: true, other: false, joined: 'Update hero copyESM', starts: false, ends: false, has: false, replaced: 'Update hero copy' },
            { iid: 2, same: false, other: true, joined: 'Redesign navbarUse new tokens', starts: false, ends: false, has: false, replaced: 'Redesign navbar' },
            { iid: 3, same: true, other: false, joined: 'Migrate to ESMESM', starts: false, ends: true, has: true, replaced: 'Migrate to x' },
            {
                iid: 4,
                same: false,
                other: true,
                joined: 'Document /v2/usersSee ADR-014',
                starts: false,
                ends: false,
                has: false,
                replaced: 'Document /v2/users',
            },
        ])
    })

    test('a-with-in-a-left-join-is-the-row-of-the-with', async () => {
        // The number of issues of each user, from a with, joined to the issues by their assignee: the count is a value
        // of the group inside the with, but through the left join it is a column of the with's row, missing for issue 3
        const { connection } = source()
        const assigned = tIssue.forUseInLeftJoinAs('assigned')
        const perUser = connection
            .selectFrom(tAppUser)
            .leftJoin(assigned)
            .on(assigned.assigneeId.equals(tAppUser.id))
            .select({ uid: tAppUser.id, c: connection.count(assigned.id) })
            .groupBy('uid')
            .forUseInQueryAs('per_user')
        const w = perUser.forUseInLeftJoin()
        ctx.mockNext([
            { iid: 1, 'x.uid': 1, 'x.c': 1 },
            { iid: 2, 'x.uid': 2, 'x.c': 1 },
            { iid: 3, 'x.uid': null, 'x.c': null },
            { iid: 4, 'x.uid': 3, 'x.c': 1 },
        ])
        const result = await connection
            .selectFrom(tIssue)
            .leftJoin(w)
            .on(w.uid.equals(tIssue.assigneeId))
            .select({ iid: tIssue.id, x: { uid: w.uid, c: w.c } })
            .orderBy('iid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with per_user as (select app_user.id as uid, count(assigned.id) as c from app_user left join issue as assigned on assigned.assignee_id = app_user.id group by app_user.id) select issue.id as iid, per_user.uid as \`x.uid\`, per_user.c as \`x.c\` from issue left join per_user on per_user.uid = issue.assignee_id order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ iid: number; x?: { uid: number; c: number } }>>>()
        expect(result).toEqual([{ iid: 1, x: { uid: 1, c: 1 } }, { iid: 2, x: { uid: 2, c: 1 } }, { iid: 3 }, { iid: 4, x: { uid: 3, c: 1 } }])
    })

    test('a-value-outside-the-row-five-levels-deep-keeps-its-objects', async () => {
        // The name with a default in the deepest object a projection has: every object around it is there for issue 3
        const { user, q } = source()
        ctx.mockNext([
            { iid: 1, 'x1.x2.x3.x4.n': 'Ada Lovelace', 'x1.x2.x3.x4.a': 1 },
            { iid: 2, 'x1.x2.x3.x4.n': 'Grace Hopper', 'x1.x2.x3.x4.a': 2 },
            { iid: 3, 'x1.x2.x3.x4.n': 'Unassigned', 'x1.x2.x3.x4.a': null },
            { iid: 4, 'x1.x2.x3.x4.n': 'Alan Turing', 'x1.x2.x3.x4.a': 3 },
        ])
        const result = await q
            .select({ iid: tIssue.id, x1: { x2: { x3: { x4: { n: user.fullName.valueWhenNull('Unassigned'), a: user.id } } } } })
            .orderBy('iid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, ifnull(app_user.full_name, ?) as \`x1.x2.x3.x4.n\`, app_user.id as \`x1.x2.x3.x4.a\` from issue left join app_user on app_user.id = issue.assignee_id order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "Unassigned",
          ]
        `)
        assertType<Exact<typeof result, Array<{ iid: number; x1: { x2: { x3: { x4: { n: string; a?: number } } } } }>>>()
        expect(result).toEqual([
            { iid: 1, x1: { x2: { x3: { x4: { n: 'Ada Lovelace', a: 1 } } } } },
            { iid: 2, x1: { x2: { x3: { x4: { n: 'Grace Hopper', a: 2 } } } } },
            { iid: 3, x1: { x2: { x3: { x4: { n: 'Unassigned' } } } } },
            { iid: 4, x1: { x2: { x3: { x4: { n: 'Alan Turing', a: 3 } } } } },
        ])
    })

    test('value-when-null-of-an-empty-text-rejects-in-select-one-and-page', async () => {
        // The default of the name of issue 3, an empty text, arrives null without allowEmptyString: reading one row or
        // a page rejects as reading many does
        const { user, q } = source()
        const query = q.where(tIssue.id.equals(3)).select({ iid: tIssue.id, n: user.fullName.valueWhenNull('') })

        ctx.mockNext({ iid: 3, n: null })
        let caughtOne: unknown
        try {
            await query.executeSelectOne()
        } catch (e) {
            caughtOne = e
        }
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, ifnull(app_user.full_name, ?) as n from issue left join app_user on app_user.id = issue.assignee_id where issue.id = ?"`,
        )
        expect(reasonOf(caughtOne)).toBe('MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE')
        expect(messageOf(caughtOne)).toContain("valueWhenNull('') gives no value")

        ctx.mockNext([{ iid: 3, n: null }])
        ctx.mockNext(1)
        let caughtPage: unknown
        try {
            await query.orderBy('iid').executeSelectPage()
        } catch (e) {
            caughtPage = e
        }
        expect(reasonOf(caughtPage)).toBe('MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE')
        expect(messageOf(caughtPage)).toContain("valueWhenNull('') gives no value")
    })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — UPDATE ... RETURNING is only supported on MariaDB 13.0.1+ (MDEV-5092), newer than this tier's engine.
    /*
    test('value-when-null-of-an-empty-text-rejects-in-returning', async () => {
        // The priority of issue 3 changed, returning its body with an empty text as its default: the issue has no
        // body, and the default arrives null without allowEmptyString
        const { connection } = source()
        ctx.mockNext([{ id: 3, b: null }])
        let caught: unknown
        await ctx.withRollback(async () => {
            try {
                await connection
                    .update(tIssue)
                    .set({ priority: 9 })
                    .where(tIssue.id.equals(3))
                    .returning({ id: tIssue.id, b: tIssue.body.valueWhenNull('') })
                    .executeUpdateMany()
            } catch (e) {
                caught = e
            }
            expect(ctx.lastSql).toMatchInlineSnapshot()
            expect(ctx.lastParams).toMatchInlineSnapshot()
        })
        expect(reasonOf(caught)).toBe('MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE')
        expect(messageOf(caught)).toContain("valueWhenNull('') gives no value")
    })
    */

    test('functions-of-the-user-take-these-values-by-their-optionality', async () => {
        // A function of the user that takes a value that keeps the object of a left join names its optionality,
        // 'requiredOutsideRow', next to 'required'
        const { connection, user, q } = source()
        function text<SOURCE extends string>(value: ValueSource<SOURCE, StringType, 'required' | 'requiredOutsideRow'>) {
            return value
        }
        function int<SOURCE extends string>(value: ValueSource<SOURCE, IntType, 'required' | 'requiredOutsideRow'>) {
            return value
        }
        function bool<SOURCE extends string>(value: ValueSource<SOURCE, BooleanType, 'required' | 'requiredOutsideRow'>) {
            return value
        }
        function condition<SOURCE extends string>(value: IfValueSource<SOURCE, 'required' | 'requiredOutsideRow'>) {
            return value
        }
        assertType<Exact<OptionalityOf<ReturnType<typeof connection.countAll>>, 'requiredOutsideRow'>>()
        assertType<Exact<OptionalityOf<ReturnType<typeof user.id.isNull>>, 'requiredOutsideRow'>>()

        ctx.mockNext([
            { iid: 1, n: 'Ada Lovelace', missing: false, found: true, c: 1, all: 1, more: 2, named: false },
            { iid: 2, n: 'Grace Hopper', missing: false, found: true, c: 1, all: 1, more: 2, named: false },
            { iid: 3, n: '-', missing: true, found: false, c: 0, all: 1, more: 1, named: true },
            { iid: 4, n: 'Alan Turing', missing: false, found: true, c: 1, all: 1, more: 2, named: false },
        ])
        const result = await q
            .select({
                iid: tIssue.id,
                n: text(user.fullName.valueWhenNull('-')),
                missing: bool(user.id.isNull()),
                found: bool(user.id.isNotNull()),
                c: int(connection.count(user.id)),
                all: int(connection.countAll()),
                more: int(connection.count(user.id).add(connection.const(1, 'int'))),
                named: bool(user.fullName.valueWhenNull('-').equals('-')),
            })
            .where(condition(user.fullName.valueWhenNull('-').notEqualsIfValue('x')))
            .groupByNonAggregatedColumns()
            .orderBy('iid')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, ifnull(app_user.full_name, ?) as n, app_user.id is null as missing, app_user.id is not null as found, count(app_user.id) as c, count(*) as \`all\`, count(app_user.id) + ? as more, ifnull(app_user.full_name, ?) = ? as named from issue left join app_user on app_user.id = issue.assignee_id where ifnull(app_user.full_name, ?) <> ? group by issue.id, 2, app_user.id is null, app_user.id is not null, 8 order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "-",
            1,
            "-",
            "-",
            "-",
            "x",
          ]
        `)
        assertType<
            Exact<typeof result, Array<{ iid: number; n: string; missing: boolean; found: boolean; c: number; all: number; more: number; named: boolean }>>
        >()
        expect(result).toEqual([
            { iid: 1, n: 'Ada Lovelace', missing: false, found: true, c: 1, all: 1, more: 2, named: false },
            { iid: 2, n: 'Grace Hopper', missing: false, found: true, c: 1, all: 1, more: 2, named: false },
            { iid: 3, n: '-', missing: true, found: false, c: 0, all: 1, more: 1, named: true },
            { iid: 4, n: 'Alan Turing', missing: false, found: true, c: 1, all: 1, more: 2, named: false },
        ])
    })
})
