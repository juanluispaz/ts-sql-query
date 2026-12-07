// Reading the rows of a projection whose objects the user changes between two executions, uses at two places or with
// two connections: each execution reads the projection as it is when it runs.

import { describe, expect, test } from '../../lib/testRunner.js'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { MySqlConnection } from '#ts-sql-query/mysql'
import { MockQueryRunner, Table, type QueryContext } from '#ts-sql-query'

class PgConnection extends PostgreSqlConnection<'PgConnection'> {}
class MyConnection extends MySqlConnection<'MyConnection'> {}

const tPgCustomer = new (class TPgCustomer extends Table<PgConnection, 'TPgCustomer'> {
    id = this.primaryKey('id', 'int')
    name = this.column('name', 'string')
    city = this.optionalColumn('city', 'string')
    constructor() {
        super('customer')
    }
})()

const tMyCustomer = new (class TMyCustomer extends Table<MyConnection, 'TMyCustomer'> {
    id = this.primaryKey('id', 'int')
    name = this.column('name', 'string')
    constructor() {
        super('customer')
    }
})()

// The value of each path of the result, given to every column of the row under the key its SQL writes
let values: Record<string, unknown> = {}
let lastQuery = ''

function rowOf(query: string, context: QueryContext): Record<string, unknown> {
    lastQuery = query
    const row: Record<string, unknown> = {}
    const columns = context.resultColumns ?? []
    for (const column of columns) {
        row[column.name] = values[column.path]
    }
    return row
}

const pg = new PgConnection(new MockQueryRunner((_type, query, _params, _index, context) => [rowOf(query, context)]))
const my = new MyConnection(new MockQueryRunner((_type, query, _params, _index, context) => [rowOf(query, context)]))

describe('ProjectionReadAnalysis', () => {
    test('a-property-added-to-a-nested-object-is-read-in-the-next-execution', async () => {
        values = { 'info.id': 1, 'info.name': 'Ann' }
        const info: Record<string, any> = { id: tPgCustomer.id }
        expect(await pg.selectFrom(tPgCustomer).select({ info }).executeSelectMany()).toEqual([{ info: { id: 1 } }])
        info['name'] = tPgCustomer.name
        expect(await pg.selectFrom(tPgCustomer).select({ info }).executeSelectMany()).toEqual([{ info: { id: 1, name: 'Ann' } }])
        expect(lastQuery).toBe('select id as "info.id", name as "info.name" from customer')
    })

    test('a-property-removed-from-a-nested-object-is-not-read-in-the-next-execution', async () => {
        values = { 'info.id': 1, 'info.name': 'Ann' }
        const info: Record<string, any> = { id: tPgCustomer.id, name: tPgCustomer.name }
        expect(await pg.selectFrom(tPgCustomer).select({ info }).executeSelectMany()).toEqual([{ info: { id: 1, name: 'Ann' } }])
        delete info['name']
        expect(await pg.selectFrom(tPgCustomer).select({ info }).executeSelectMany()).toEqual([{ info: { id: 1 } }])
        expect(lastQuery).toBe('select id as "info.id" from customer')
    })

    test('a-column-replaced-by-a-nested-object-with-the-same-key-is-read-as-an-object', async () => {
        values = { 'info.id': 1, 'info.detail': 'Ann', 'info.detail.name': 'Ann', 'info.detail.city': 'Paris' }
        const info: Record<string, any> = { id: tPgCustomer.id, detail: tPgCustomer.name }
        expect(await pg.selectFrom(tPgCustomer).select({ info }).executeSelectMany()).toEqual([{ info: { id: 1, detail: 'Ann' } }])
        info['detail'] = { name: tPgCustomer.name, city: tPgCustomer.city }
        expect(await pg.selectFrom(tPgCustomer).select({ info }).executeSelectMany()).toEqual([{ info: { id: 1, detail: { name: 'Ann', city: 'Paris' } } }])
        expect(lastQuery).toBe('select id as "info.id", name as "info.detail.name", city as "info.detail.city" from customer')
    })

    test('the-same-nested-object-at-two-paths-of-a-projection-is-read-at-each-one', async () => {
        values = { 'first.id': 1, 'first.name': 'Ann', 'second.id': 2, 'second.name': 'Bob' }
        const person = { id: tPgCustomer.id, name: tPgCustomer.name }
        const result = await pg.selectFrom(tPgCustomer).select({ first: person, second: person }).executeSelectMany()
        expect(result).toEqual([{ first: { id: 1, name: 'Ann' }, second: { id: 2, name: 'Bob' } }])
    })

    test('the-same-nested-object-read-by-two-databases-uses-the-column-keys-of-each-one', async () => {
        const longName = 'theNameOfTheCustomerWrittenWithAVeryLongPropertyNameToPassTheLimit'
        const path = 'info.' + longName
        values = { [path]: 'Ann' }
        const info: Record<string, any> = { [longName]: tPgCustomer.name }

        expect(await pg.selectFrom(tPgCustomer).select({ info }).executeSelectMany()).toEqual([{ info: { [longName]: 'Ann' } }])
        // PostgreSQL keeps 63 bytes of an alias: a longer one is written as its beginning and a hash
        expect(lastQuery).toBe('select name as "info.theNameOfTheCustomerWrittenWithAVeryLongPrope_edec4239" from customer')

        info[longName] = tMyCustomer.name
        expect(await my.selectFrom(tMyCustomer).select({ info }).executeSelectMany()).toEqual([{ info: { [longName]: 'Ann' } }])
        expect(lastQuery).toBe('select name as `' + path + '` from customer')

        info[longName] = tPgCustomer.name
        expect(await pg.selectFrom(tPgCustomer).select({ info }).executeSelectMany()).toEqual([{ info: { [longName]: 'Ann' } }])
    })

    test('a-nested-object-of-an-aggregated-array-changed-between-two-executions-is-read-as-it-is', async () => {
        const detail: { name: typeof tPgCustomer.name; city?: typeof tPgCustomer.city } = { name: tPgCustomer.name }
        const query = () =>
            pg
                .selectFrom(tPgCustomer)
                .select({ customers: pg.aggregateAsArray({ id: tPgCustomer.id, detail }) })
                .executeSelectMany()

        values = {
            customers: JSON.stringify([
                { id: 1, 'detail.name': 'Ann' },
                { id: 2, 'detail.name': 'Bob' },
            ]),
        }
        expect(await query()).toEqual([
            {
                customers: [
                    { id: 1, detail: { name: 'Ann' } },
                    { id: 2, detail: { name: 'Bob' } },
                ],
            },
        ])

        detail.city = tPgCustomer.city
        values = {
            customers: JSON.stringify([
                { id: 1, 'detail.name': 'Ann', 'detail.city': 'Paris' },
                { id: 2, 'detail.name': 'Bob', 'detail.city': null },
            ]),
        }
        expect(await query()).toEqual([
            {
                customers: [
                    { id: 1, detail: { name: 'Ann', city: 'Paris' } },
                    { id: 2, detail: { name: 'Bob' } },
                ],
            },
        ])
        expect(lastQuery).toBe("select (json_agg(json_build_object('id', id, 'detail.name', name, 'detail.city', city)))::text as customers from customer")
    })
})
