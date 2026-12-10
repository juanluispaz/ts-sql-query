// A select used as a value inside the order by of a query that the library wraps (a compound select ordered by a value,
// a select ordered insensitive by an expression) orders by its own columns: the aliases of the wrapper are not its own.

import { describe, expect, test } from '../../lib/testRunner.js'
import { MockQueryRunner, Table } from '#ts-sql-query'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'

class DBConnection extends PostgreSqlConnection<'DBConnection'> {}

const tCustomer = new (class TCustomer extends Table<DBConnection, 'TCustomer'> {
    id = this.primaryKey('id', 'int')
    firstName = this.column('first_name', 'string')
    constructor() {
        super('customer')
    }
})()

let lastQuery = ''
const conn = new DBConnection(
    new MockQueryRunner((_type, query) => {
        lastQuery = query
        return []
    }),
)

describe('OrderByOfWrapper', () => {
    test('a-select-in-the-order-by-of-a-compound-select-orders-by-its-own-columns', async () => {
        const firstName = conn.selectFrom(tCustomer).selectOneColumn(tCustomer.firstName).orderBy('result', 'insensitive').limit(1).forUseAsInlineQueryValue()
        await conn
            .selectFrom(tCustomer)
            .select({ id: tCustomer.id })
            .union(conn.selectFrom(tCustomer).select({ id: tCustomer.id }))
            // A select that refers to no row of the query is the same in every row and adds nothing to the order:
            // with a random value it orders
            .orderBy(conn.fragmentWithType('string', 'required').sql`${firstName} || ${conn.random()}`)
            .executeSelectMany()
        expect(lastQuery).toContain('(select first_name as result from customer order by lower(first_name) limit $1)')
    })
})
