// An object the user builds for a query, a projection or the definition of a dynamic condition, works the same made
// with an object literal or without prototype (`Object.create(null)`, as a parser or a merge may build it): the library
// tells a plain object by its prototype, never by its `constructor`.

import { describe, expect, test } from '../../lib/testRunner.js'
import { assertType, type Exact } from '../../lib/assertType.js'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { MockQueryRunner, Table } from '#ts-sql-query'

class DB extends PostgreSqlConnection<'DB'> {}

class TItem extends Table<DB, 'TItem'> {
    id = this.column('id', 'int')
    name = this.column('name', 'string')
    constructor() {
        super('item')
    }
}
class TOwner extends Table<DB, 'TOwner'> {
    id = this.column('id', 'int')
    name = this.column('name', 'string')
    constructor() {
        super('owner')
    }
}
const tItem = new TItem()
const tOwner = new TOwner()

let lastQuery = ''
let lastParams: unknown[] = []
let nextRows: unknown[] = []
const connection = new DB(
    new MockQueryRunner((_type, query, params) => {
        lastQuery = query
        lastParams = [...params]
        return nextRows
    }),
)

function withoutPrototype<T extends object>(value: T): T {
    return Object.assign(Object.create(null) as object, value) as T
}

describe('An object without prototype works as an object literal', () => {
    test('a-projection-with-a-table-inside-an-object-without-prototype', async () => {
        nextRows = [{ id: 1, 'info.owner.id': 2, 'info.owner.name': 'Ann' }]
        const literal = await connection
            .selectFrom(tItem)
            .innerJoin(tOwner)
            .on(tOwner.id.equals(tItem.id))
            .select({ id: tItem.id, info: { owner: tOwner } })
            .executeSelectMany()
        const literalQuery = lastQuery
        const projection = { id: tItem.id, info: withoutPrototype({ owner: tOwner }) }
        const rows = await connection.selectFrom(tItem).innerJoin(tOwner).on(tOwner.id.equals(tItem.id)).select(projection).executeSelectMany()
        expect(lastQuery).toBe(
            'select item.id as id, owner.id as "info.owner.id", owner.name as "info.owner.name" from item inner join owner on owner.id = item.id',
        )
        expect(lastQuery).toBe(literalQuery)
        assertType<Exact<typeof rows, typeof literal>>()
        expect(rows).toEqual([{ id: 1, info: { owner: { id: 2, name: 'Ann' } } }])
    })

    test('a-dynamic-definition-with-a-table-inside-a-group-without-prototype', async () => {
        nextRows = []
        const fields = withoutPrototype({ item: withoutPrototype({ owner: tOwner }) })
        await connection
            .selectFrom(tItem)
            .innerJoin(tOwner)
            .on(tOwner.id.equals(tItem.id))
            .where(connection.dynamicConditionFor(fields).withValues({ item: { owner: { name: { equals: 'Ann' } } } }))
            .select({ id: tItem.id })
            .executeSelectMany()
        expect(lastQuery).toBe('select item.id as id from item inner join owner on owner.id = item.id where owner.name = $1')
        expect(lastParams).toEqual(['Ann'])
    })
})
