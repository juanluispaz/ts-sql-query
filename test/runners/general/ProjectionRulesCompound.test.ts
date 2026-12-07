// An object of a projection read from a compound select is the same object the first query of it gives, as its type
// says: the rules that decide when an object of a left join is absent give the same answer in both.

import { describe, expect, test } from '../../lib/testRunner.js'
import { assertType, type Exact } from '../../lib/assertType.js'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { MockQueryRunner, Table, getQueryContext } from '#ts-sql-query'

class PgConnection extends PostgreSqlConnection<'PgConnection'> {}

const tCustomer = new (class TCustomer extends Table<PgConnection, 'TCustomer'> {
    id = this.primaryKey('id', 'int')
    constructor() {
        super('customer')
    }
})()

const tCompany = new (class TCompany extends Table<PgConnection, 'TCompany'> {
    id = this.primaryKey('id', 'int')
    constructor() {
        super('company')
    }
})()

// The rows of the result, each one the value of each path of the projection
let rows: Record<string, unknown>[] = []

const conn = new PgConnection(
    new MockQueryRunner((_type, query, params) => {
        const columns = getQueryContext(query, params).resultColumns ?? []
        return rows.map((values) => {
            const row: Record<string, unknown> = {}
            for (const column of columns) {
                row[column.name] = values[column.path]
            }
            return row
        })
    }),
)

const a = tCompany.forUseInLeftJoinAs('a')
const b = tCompany.forUseInLeftJoinAs('b')

function fromTwoLeftJoins() {
    return conn.selectFrom(tCustomer).leftJoin(a).on(a.id.equals(tCustomer.id)).leftJoin(b).on(b.id.equals(tCustomer.id))
}

describe('ProjectionRulesCompound', () => {
    test('an-object-with-a-value-of-two-left-joins-is-kept-in-a-compound-select', async () => {
        const query = () =>
            fromTwoLeftJoins().select({
                id: tCustomer.id,
                obj: { total: a.id.add(b.id), one: conn.const(1, 'int') },
            })
        rows = [
            { id: 1, 'obj.total': null, 'obj.one': 1 },
            { id: 2, 'obj.total': 4, 'obj.one': 1 },
        ]
        const expected = [
            { id: 1, obj: { one: 1 } },
            { id: 2, obj: { total: 4, one: 1 } },
        ]

        const direct = await query().executeSelectMany()
        assertType<Exact<typeof direct, { id: number; obj: { total?: number; one: number } }[]>>()
        expect(direct).toEqual(expected)

        const compound = await query().unionAll(query()).executeSelectMany()
        assertType<Exact<typeof compound, { id: number; obj: { total?: number; one: number } }[]>>()
        expect(compound).toEqual(expected)
    })

    test('an-object-with-two-values-of-the-same-two-left-joins-is-kept-in-a-compound-select', async () => {
        const query = () =>
            fromTwoLeftJoins().select({
                id: tCustomer.id,
                obj: { total: a.id.add(b.id), product: a.id.multiply(b.id), one: conn.const(1, 'int') },
            })
        rows = [
            { id: 1, 'obj.total': null, 'obj.product': null, 'obj.one': 1 },
            { id: 2, 'obj.total': 4, 'obj.product': 4, 'obj.one': 1 },
        ]
        const expected = [
            { id: 1, obj: { one: 1 } },
            { id: 2, obj: { total: 4, product: 4, one: 1 } },
        ]

        const direct = await query().executeSelectMany()
        assertType<Exact<typeof direct, { id: number; obj: { total?: number; product?: number; one: number } }[]>>()
        expect(direct).toEqual(expected)

        const compound = await query().unionAll(query()).executeSelectMany()
        assertType<Exact<typeof compound, { id: number; obj: { total?: number; product?: number; one: number } }[]>>()
        expect(compound).toEqual(expected)
    })

    test('an-object-of-a-single-left-join-is-absent-when-the-join-finds-no-row-in-a-compound-select', async () => {
        const query = () =>
            fromTwoLeftJoins().select({
                id: tCustomer.id,
                obj: { id: a.id, one: conn.const(1, 'int') },
            })
        rows = [
            { id: 1, 'obj.id': null, 'obj.one': 1 },
            { id: 2, 'obj.id': 2, 'obj.one': 1 },
        ]
        const expected = [{ id: 1 }, { id: 2, obj: { id: 2, one: 1 } }]

        const direct = await query().executeSelectMany()
        assertType<Exact<typeof direct, { id: number; obj?: { id: number; one: number } }[]>>()
        expect(direct).toEqual(expected)

        const compound = await query().unionAll(query()).executeSelectMany()
        assertType<Exact<typeof compound, { id: number; obj?: { id: number; one: number } }[]>>()
        expect(compound).toEqual(expected)
    })
})
