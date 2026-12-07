// Documentation snippets for the Metadata of a query and its parameters page (docs/advanced/metadata.md): a type
// adapter marks each parameter of a column of personal data, and the query, and a logger hides the marked values.
// organization.name holds the personal data here; organization 1 is 'Acme Corp'.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { Table, type TypeAdapter, sync } from '#ts-sql-query'
import { DBConnection } from '../../domain/connection.js'
import { ctx } from './setup.js'

// The key of this adapter: a symbol of its own
const personalData = Symbol('personalData')

// Marks each parameter of the column, and the query
const personalDataAdapter: TypeAdapter = {
    transformValueFromDB(value, context, next) {
        return next.transformValueFromDB(value, context)
    },
    transformValueToDB(value, context, next) {
        context.setMetadata(personalData, true)
        context.setQueryMetadata(personalData, true)
        return next.transformValueToDB(value, context)
    },
    transformProjection(sql, context, next) {
        context.setMetadata(personalData, true)
        return next.transformProjection(sql, context)
    },
}

// What the logger of the page writes of the last query: its params without the values marked as personal data, and a
// note
function logged() {
    const context = ctx.lastContext
    const shown = ctx.lastParams.map((value, index) => (context.getParam(index)?.getMetadata(personalData) ? '***' : value))
    const note = context.getMetadata(personalData) ? '(with personal data)' : ''
    return { shown, note }
}

const tOrganizationPersonal = new (class TOrganizationPersonal extends Table<DBConnection, 'TOrganizationPersonal'> {
    id = this.primaryKey('id', 'int')
    name = this.column('name', 'string', personalDataAdapter)
    constructor() {
        super('organization')
    }
})()

// What the logger of the page writes of the rows of the last query: the values of the columns marked as personal data
// hidden
function loggedRows(rows: readonly { id: number; name: string }[]) {
    const context = ctx.lastContext
    return rows.map((row) =>
        Object.fromEntries(Object.entries(row).map(([key, value]) => [key, context.getResultColumn(key)?.getMetadata?.(personalData) ? '***' : value])),
    )
}

// What the logger of the page writes of the values of the last query of one column: hidden when its column is marked
// as personal data
function loggedValues(values: readonly unknown[]) {
    const marked = ctx.lastContext.resultColumns?.[0]?.getMetadata?.(personalData)
    return values.map((value) => (marked ? '***' : value))
}

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('docs:metadata/personal-data-out-of-the-logs', async () => {
        ctx.mockNext([{ id: 1 }])
        const connection = ctx.conn
        // doc-start
        const organizations = sync(
            connection
                .selectFrom(tOrganizationPersonal)
                .where(tOrganizationPersonal.name.equals('Acme Corp'))
                .select({
                    id: tOrganizationPersonal.id,
                })
                .executeSelectMany(),
        )
        // doc-end
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from organization where name = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "Acme Corp",
          ]
        `)
        assertType<Exact<typeof organizations, { id: number }[]>>()
        expect(organizations).toEqual([{ id: 1 }])
        expect(logged()).toEqual({ shown: ['***'], note: '(with personal data)' })
    })

    test('docs:metadata/personal-data-out-of-the-logged-rows', async () => {
        ctx.mockNext([{ id: 1, name: 'Acme Corp' }])
        const connection = ctx.conn
        // doc-start
        const organizations = sync(
            connection
                .selectFrom(tOrganizationPersonal)
                .where(tOrganizationPersonal.id.equals(1))
                .select({
                    id: tOrganizationPersonal.id,
                    name: tOrganizationPersonal.name,
                })
                .executeSelectMany(),
        )
        // doc-end
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, name as name from organization where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof organizations, { id: number; name: string }[]>>()
        expect(organizations).toEqual([{ id: 1, name: 'Acme Corp' }])
        // The column of the personal data is marked, the other isn't
        expect(loggedRows(organizations)).toEqual([{ id: 1, name: '***' }])
        expect(ctx.lastContext.getResultColumn('id')?.getMetadata?.(personalData)).toBeUndefined()
    })

    test('docs:metadata/personal-data-out-of-a-logged-column', async () => {
        ctx.mockNext(['Acme Corp'])
        const connection = ctx.conn
        // doc-start
        const names = sync(
            connection
                .selectFrom(tOrganizationPersonal)
                .where(tOrganizationPersonal.id.equals(1))
                .selectOneColumn(tOrganizationPersonal.name)
                .executeSelectMany(),
        )
        // doc-end
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select name as result from organization where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof names, string[]>>()
        expect(names).toEqual(['Acme Corp'])
        expect(ctx.lastType).toBe('selectOneColumnManyRows')
        expect(loggedValues(names)).toEqual(['***'])

        // A value inside an aggregated array isn't a column of the result: the column of the array has no mark
        ctx.mockNext([{ id: 1, names: '["Acme Corp"]' }])
        const aggregated = sync(
            connection
                .selectFrom(tOrganizationPersonal)
                .where(tOrganizationPersonal.id.equals(1))
                .select({
                    id: tOrganizationPersonal.id,
                    names: connection.aggregateAsArrayOfOneColumn(tOrganizationPersonal.name),
                })
                .groupBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, json_group_array(name) as names from organization where id = ?1 group by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof aggregated, { id: number; names: string[] }[]>>()
        expect(aggregated).toEqual([{ id: 1, names: ['Acme Corp'] }])
        expect(ctx.lastContext.getResultColumn('names')?.getMetadata?.(personalData)).toBeUndefined()
    })

    test('docs:metadata/a-query-without-the-column-has-no-mark', async () => {
        ctx.mockNext([{ id: 1 }])
        const organizations = sync(
            ctx.conn
                .selectFrom(tOrganizationPersonal)
                .where(tOrganizationPersonal.id.equals(1))
                .select({
                    id: tOrganizationPersonal.id,
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from organization where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof organizations, { id: number }[]>>()
        expect(organizations).toEqual([{ id: 1 }])
        expect(logged()).toEqual({ shown: [1], note: '' })
    })
})
