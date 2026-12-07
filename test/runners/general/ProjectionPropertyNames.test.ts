// A property of a projection can have any name, also one that every object inherits (constructor, toString, valueOf,
// hasOwnProperty): it is a column of the result like any other, in a select, a compound select and its order by.

import { describe, expect, test } from '../../lib/testRunner.js'
import { MockQueryRunner, Table } from '#ts-sql-query'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'

class DBConnection extends PostgreSqlConnection<'DBConnection'> {}

const tItem = new (class TItem extends Table<DBConnection, 'TItem'> {
    id = this.primaryKey('id', 'int')
    name = this.column('name', 'string')
    constructor() {
        super('item')
    }
})()

let lastQuery = ''
const conn = new DBConnection(
    new MockQueryRunner((_type, query) => {
        lastQuery = query
        return [{ constructor: 1, toString: 'a', 'valueOf.hasOwnProperty': 'b' }]
    }),
)

describe('ProjectionPropertyNames', () => {
    test('a-property-named-as-one-every-object-inherits-is-a-column', async () => {
        const result = await conn
            .selectFrom(tItem)
            .select({ constructor: tItem.id, toString: tItem.name, valueOf: { hasOwnProperty: tItem.name } })
            .executeSelectMany()
        expect(result).toEqual([{ constructor: 1, toString: 'a', valueOf: { hasOwnProperty: 'b' } }])
        expect(lastQuery).toBe('select id as constructor, name as "toString", name as "valueOf.hasOwnProperty" from item')
    })

    test('a-property-named-as-one-every-object-inherits-in-a-compound-select-and-its-order-by', async () => {
        const result = await conn
            .selectFrom(tItem)
            .select({ constructor: tItem.id })
            .union(conn.selectFrom(tItem).select({ constructor: tItem.id }))
            .orderBy('constructor')
            .executeSelectMany()
        expect(result).toEqual([{ constructor: 1 }])
        expect(lastQuery).toBe('select id as constructor from item union select id as constructor from item order by constructor')
    })
})
