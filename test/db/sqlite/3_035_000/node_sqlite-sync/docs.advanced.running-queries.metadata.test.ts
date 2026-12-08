// Documentation snippets for the Metadata of a query and its parameters page (docs/advanced/metadata.md): a type
// adapter marks each parameter of a column of personal data, and the query, and a logger hides the marked values.
// organization.name holds the personal data here; organization 1 is 'Acme Corp'.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { Table, type TypeAdapter, sync, InterceptorQueryRunner, type QueryContext, type QueryRunner, type QueryType } from '#ts-sql-query'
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

// The row, with the values of the columns marked as personal data hidden; in a query of one column, its value
function hidden<ROW>(row: ROW, queryType: QueryType, context: QueryContext): ROW | '***' | { [key: string]: string | number } {
    if (queryType.includes('OneColumn') || queryType === 'executeFunction') {
        return context.resultColumns?.[0]?.getMetadata(personalData) ? '***' : row
    }
    if (typeof row !== 'object' || row === null) {
        return row
    }
    const shown: { [key: string]: string | number } = {}
    for (const [key, value] of Object.entries(row)) {
        shown[key] = context.getResultColumn(key)?.getMetadata(personalData) ? '***' : value
    }
    return shown
}

const tOrganizationPersonal = new (class TOrganizationPersonal extends Table<DBConnection, 'TOrganizationPersonal'> {
    id = this.primaryKey('id', 'int')
    name = this.column('name', 'string', personalDataAdapter)
    constructor() {
        super('organization')
    }
})()

// What the loggers of the page log, kept as text for the assertions instead of written to the console
const logs: string[] = []

// The two loggers of the page: each query without the values marked as personal data, and its rows without the
// values of the columns marked as personal data
class HidingLoggingQueryRunner extends InterceptorQueryRunner<boolean> {
    onQuery(queryType: QueryType, query: string, params: readonly unknown[], context: QueryContext): boolean {
        const shown = params.map((value, index) => (context.getParam(index)?.getMetadata(personalData) ? '***' : value))
        const note = context.getMetadata(personalData) ? '(with personal data)' : ''
        logs.push(JSON.stringify([queryType, query, shown, note]))
        return true
    }
    onQueryResult(queryType: QueryType, _query: string, _params: readonly unknown[], result: unknown, _payload: boolean, context: QueryContext): void {
        const rows = Array.isArray(result) ? result.map((row) => hidden(row, queryType, context)) : hidden(result, queryType, context)
        logs.push(JSON.stringify([queryType, rows]))
    }
    onQueryError(): void {}
}

class HidingLoggingConnection extends DBConnection {
    constructor(queryRunner: QueryRunner, compatibilityVersion?: number) {
        super(new HidingLoggingQueryRunner(queryRunner), compatibilityVersion)
    }
}

// A function whose result is marked as personal data
class HidingLoggingFunctionConnection extends HidingLoggingConnection {
    upperName(name: string): Promise<string> {
        return this.executeFunction('upper', [this.const(name, 'string')], 'string', 'required', personalDataAdapter)
    }
}

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
        logs.length = 0
    })

    test('docs:metadata/personal-data-out-of-the-logs', async () => {
        ctx.mockNext([{ id: 1 }])
        const connection = ctx.withConnection(HidingLoggingConnection)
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
        expect(logs).toEqual([
            JSON.stringify(['selectManyRows', ctx.lastSql, ['***'], '(with personal data)']),
            JSON.stringify(['selectManyRows', [{ id: 1 }]]),
        ])
    })

    test('docs:metadata/personal-data-out-of-the-logged-rows', async () => {
        ctx.mockNext([{ id: 1, name: 'Acme Corp' }])
        const connection = ctx.withConnection(HidingLoggingConnection)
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
        expect(logs[1]).toEqual(JSON.stringify(['selectManyRows', [{ id: 1, name: '***' }]]))
        expect(ctx.lastContext.getResultColumn('id')?.getMetadata(personalData)).toBeUndefined()
    })

    test('docs:metadata/personal-data-out-of-a-logged-column', async () => {
        ctx.mockNext(['Acme Corp'])
        const connection = ctx.withConnection(HidingLoggingConnection)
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
        expect(logs[1]).toEqual(JSON.stringify(['selectOneColumnManyRows', ['***']]))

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
        // Logged as it comes, with the personal data in it
        expect(logs[3]).toEqual(JSON.stringify(['selectManyRows', [{ id: 1, names: '["Acme Corp"]' }]]))
        expect(ctx.lastContext.getResultColumn('names')?.getMetadata(personalData)).toBeUndefined()
    })

    test('docs:metadata/personal-data-out-of-a-logged-function', async () => {
        ctx.mockNext('ACME CORP')
        const name = sync(ctx.withConnection(HidingLoggingFunctionConnection).upperName('Acme Corp'))
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select upper(?1)"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "Acme Corp",
          ]
        `)
        assertType<Exact<typeof name, string>>()
        expect(name).toBe('ACME CORP')
        expect(ctx.lastType).toBe('executeFunction')
        // The value of the function is marked, the parameter isn't
        expect(logs).toEqual([JSON.stringify(['executeFunction', ctx.lastSql, ['Acme Corp'], '']), JSON.stringify(['executeFunction', '***'])])
    })

    test('docs:metadata/a-query-without-the-column-has-no-mark', async () => {
        ctx.mockNext([{ id: 1 }])
        const organizations = sync(
            ctx
                .withConnection(HidingLoggingConnection)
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
        expect(logs).toEqual([JSON.stringify(['selectManyRows', ctx.lastSql, [1], '']), JSON.stringify(['selectManyRows', [{ id: 1 }]])])
    })
})
