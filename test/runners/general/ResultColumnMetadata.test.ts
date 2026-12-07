// What the transformProjection of a type adapter keeps for a column of the result (setMetadata) reaches the query
// runner in that column (getResultColumn(name)?.getMetadata(key)) and the transformValueFromDB of each value read of it
// (getMetadata(key)); a value inside an aggregated array isn't a column of the result, and keeps nothing. A value read
// takes what its column resolved when the query was built: reading the rows calls no transformProjection.

import { describe, expect, test } from '../../lib/testRunner.js'
import { MockQueryRunner, Table, type QueryContext, type TypeAdapter } from '#ts-sql-query'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'

const personal = Symbol('personal')

let projections = 0
const readMetadata: unknown[] = []
const personalData: TypeAdapter = {
    transformProjection(sql, context, next) {
        projections++
        context.setMetadata(personal, true)
        return next.transformProjection(sql, context)
    },
    transformValueFromDB(value, context, next) {
        readMetadata.push(context.getMetadata(personal))
        return next.transformValueFromDB(value, context)
    },
}

class DBConnection extends PostgreSqlConnection<'DBConnection'> {}

const tCustomer = new (class TCustomer extends Table<DBConnection, 'TCustomer'> {
    id = this.primaryKey('id', 'int')
    firstName = this.column('first_name', 'string', personalData)
    lastName = this.column('last_name', 'string')
    constructor() {
        super('customer')
    }
})()

function personalColumns(context: QueryContext): string[] {
    return (context.resultColumns ?? []).filter((column) => column.getMetadata?.(personal) === true).map((column) => column.name)
}

describe('ResultColumnMetadata', () => {
    test('the-metadata-of-a-column-reaches-the-query-runner-and-the-reading-of-its-values', async () => {
        const contexts: QueryContext[] = []
        const conn = new DBConnection(
            new MockQueryRunner((type, _query, _params, _index, context) => {
                contexts.push(context)
                if (type === 'selectManyRows') {
                    return [
                        { id: 1, name: 'Ann', last: 'Lee' },
                        { id: 2, name: 'Bob', last: 'Ray' },
                    ]
                }
                return type === 'insertReturningOneRow' ? { id: 3, name: 'Eve' } : []
            }),
        )
        readMetadata.length = 0
        const rows = await conn.selectFrom(tCustomer).select({ id: tCustomer.id, name: tCustomer.firstName, last: tCustomer.lastName }).executeSelectMany()
        expect(rows).toEqual([
            { id: 1, name: 'Ann', last: 'Lee' },
            { id: 2, name: 'Bob', last: 'Ray' },
        ])
        expect(personalColumns(contexts[0]!)).toEqual(['name'])
        expect(contexts[0]!.getResultColumn('last')?.getMetadata?.(personal)).toBeUndefined()
        // The value of each row of the column the adapter marked reads the mark
        expect(readMetadata).toEqual([true, true])

        readMetadata.length = 0
        await conn
            .insertInto(tCustomer)
            .set({ id: 3, firstName: 'Eve', lastName: 'Lin' })
            .returning({ id: tCustomer.id, name: tCustomer.firstName })
            .executeInsertOne()
        expect(personalColumns(contexts[1]!)).toEqual(['name'])
        expect(readMetadata).toEqual([true])
    })

    test('a-value-inside-an-aggregated-array-keeps-nothing', async () => {
        let context: QueryContext | undefined
        const conn = new DBConnection(
            new MockQueryRunner((_type, _query, _params, _index, received) => {
                context = received
                return [{ id: 1, names: '[{"name":"Ann"}]' }]
            }),
        )
        readMetadata.length = 0
        const rows = await conn
            .selectFrom(tCustomer)
            .select({ id: tCustomer.id, names: conn.aggregateAsArray({ name: tCustomer.firstName }) })
            .groupBy('id')
            .executeSelectMany()
        expect(rows).toEqual([{ id: 1, names: [{ name: 'Ann' }] }])
        expect(personalColumns(context!)).toEqual([])
        expect(readMetadata).toEqual([undefined])
    })

    test('reading-the-rows-calls-no-transform-projection', async () => {
        const conn = new DBConnection(
            new MockQueryRunner(() => [
                { id: 1, name: 'Ann' },
                { id: 2, name: 'Bob' },
                { id: 3, name: 'Cid' },
            ]),
        )
        const query = conn.selectFrom(tCustomer).select({ id: tCustomer.id, name: tCustomer.firstName })
        await query.executeSelectMany()
        const afterTheFirst = projections
        await query.executeSelectMany()
        await query.executeSelectMany()
        // The query is built once: the next executions read every row without calling transformProjection again
        expect(projections).toBe(afterTheFirst)
    })
})
