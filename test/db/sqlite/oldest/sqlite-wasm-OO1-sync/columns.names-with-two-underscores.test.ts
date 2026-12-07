// Columns, groups of columns and keys of a projection whose names start with two underscores are names of the user
// like any other: they are read, written, filtered and copied in a `with`, and a column named like a property the
// library could keep (`__name`, `__as`) is still a column.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { type DBConnection, tIssue } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { Table } from '#ts-sql-query'
import { sync } from '#ts-sql-query'

class TIssueUnderscored extends Table<DBConnection, 'TIssueUnderscored'> {
    id = this.primaryKey('id', 'int')
    __legacy = this.column('title', 'string')
    __g = {
        status: this.column('status', 'string'),
        __priority: this.column('priority', 'int'),
    }
    __name = this.column('number', 'int')
    __as = this.column('project_id', 'int')
    // Named like the methods a walk of the query could call on a table: still columns
    __addWiths = this.column('title', 'string')
    __isAllowed = this.column('status', 'string')
    __registerRequiredColumn = this.column('priority', 'int')
    constructor() {
        super('issue')
    }
}
const tUnderscored = new TIssueUnderscored()

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('select-of-columns-and-a-group-whose-names-start-with-two-underscores', async () => {
        const expected = { id: 1, __legacy: 'Update hero copy', __g: { status: 'open', __priority: 2 }, __name: 1, __as: 1 }
        ctx.mockNext({ id: 1, __legacy: 'Update hero copy', '__g.status': 'open', '__g.__priority': 2, __name: 1, __as: 1 })
        const row = sync(
            ctx.conn
                .selectFrom(tUnderscored)
                .where(tUnderscored.id.equals(1))
                .select({ id: tUnderscored.id, __legacy: tUnderscored.__legacy, __g: tUnderscored.__g, __name: tUnderscored.__name, __as: tUnderscored.__as })
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, title as __legacy, status as "__g.status", priority as "__g.__priority", number as __name, project_id as __as from issue where id = ?1"`,
        )
        expect(ctx.lastParams).toEqual([1])
        expect(row).toEqual(expected)
        assertType<Exact<typeof row, { id: number; __legacy: string; __g: { status: string; __priority: number }; __name: number; __as: number }>>()
    })

    test('a-group-whose-name-starts-with-two-underscores-through-a-left-join', async () => {
        const joined = tUnderscored.forUseInLeftJoinAs('j')
        const expected = [{ id: 1, other: { status: 'open', __priority: 2 } }, { id: 3 }]
        ctx.mockNext([
            { id: 1, 'other.status': 'open', 'other.__priority': 2 },
            { id: 3, 'other.status': null, 'other.__priority': null },
        ])
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .leftJoin(joined)
                .on(joined.id.equals(tIssue.id).and(joined.__legacy.equals('Update hero copy')))
                .where(tIssue.id.in([1, 3]))
                .select({ id: tIssue.id, other: joined.__g })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as id, j.status as "other.status", j.priority as "other.__priority" from issue left join issue as j on j.id = issue.id and j.title = ?1 where issue.id in (?2, ?3) order by id"`,
        )
        expect(ctx.lastParams).toEqual(['Update hero copy', 1, 3])
        expect(rows).toEqual(expected)
        assertType<Exact<typeof rows, { id: number; other?: { status: string; __priority: number } }[]>>()
    })

    test('projection-key-starting-with-two-underscores', async () => {
        const expected = { id: 2, __debug: 'Redesign navbar' }
        ctx.mockNext({ id: 2, __debug: 'Redesign navbar' })
        const row = sync(ctx.conn.selectFrom(tIssue).where(tIssue.id.equals(2)).select({ id: tIssue.id, __debug: tIssue.title }).executeSelectOne())
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, title as __debug from issue where id = ?1"`)
        expect(ctx.lastParams).toEqual([2])
        expect(row).toEqual(expected)
        assertType<Exact<typeof row, { id: number; __debug: string }>>()
    })

    test('projection-key-starting-with-two-underscores-in-a-with', async () => {
        const titles = ctx.conn.selectFrom(tIssue).where(tIssue.id.equals(2)).select({ id: tIssue.id, __debug: tIssue.title }).forUseInQueryAs('titles')
        const expected = [{ id: 2, __debug: 'Redesign navbar' }]
        ctx.mockNext([{ id: 2, __debug: 'Redesign navbar' }])
        const rows = sync(ctx.conn.selectFrom(titles).select({ id: titles.id, __debug: titles.__debug }).executeSelectMany())
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with titles as (select id as id, title as __debug from issue where id = ?1) select id as id, __debug as __debug from titles"`,
        )
        expect(ctx.lastParams).toEqual([2])
        expect(rows).toEqual(expected)
        assertType<Exact<typeof rows, { id: number; __debug: string }[]>>()
    })

    test('update-of-columns-and-a-group-whose-names-start-with-two-underscores', async () => {
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            const affected = sync(
                ctx.conn
                    .update(tUnderscored)
                    .set({ __legacy: 'Renamed', __g: { status: 'closed', __priority: 5 } })
                    .where(tUnderscored.id.equals(3))
                    .executeUpdate(),
            )
            expect(ctx.lastSql).toMatchInlineSnapshot(`"update issue set title = ?1, status = ?2, priority = ?3 where id = ?4"`)
            expect(ctx.lastParams).toEqual(['Renamed', 'closed', 5, 3])
            expect(affected).toBe(1)

            const expected = { __legacy: 'Renamed', __g: { status: 'closed', __priority: 5 } }
            ctx.mockNext({ __legacy: 'Renamed', '__g.status': 'closed', '__g.__priority': 5 })
            const row = sync(
                ctx.conn
                    .selectFrom(tUnderscored)
                    .where(tUnderscored.id.equals(3))
                    .select({ __legacy: tUnderscored.__legacy, __g: tUnderscored.__g })
                    .executeSelectOne(),
            )
            expect(row).toEqual(expected)
        })
    })

    test('dynamic-condition-over-a-column-and-a-group-starting-with-two-underscores', async () => {
        const fields = { __legacy: tUnderscored.__legacy, __g: tUnderscored.__g }
        const condition = ctx.conn.dynamicConditionFor(fields).withValues({
            __legacy: { notEquals: 'Migrate to ESM' },
            __g: { __priority: { equals: 2 } },
        })
        const expected = [{ id: 1 }, { id: 4 }]
        ctx.mockNext([{ id: 1 }, { id: 4 }])
        const rows = sync(ctx.conn.selectFrom(tUnderscored).where(condition).select({ id: tUnderscored.id }).orderBy('id').executeSelectMany())
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where title <> ?1 and priority = ?2 order by id"`)
        expect(ctx.lastParams).toEqual(['Migrate to ESM', 2])
        expect(rows).toEqual(expected)
    })
})
