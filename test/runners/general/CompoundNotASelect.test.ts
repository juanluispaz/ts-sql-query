// A compound select (union, intersect, except, minus…) takes a select of the library, which its types say. Another
// value, which only code without types (or a value read from JSON) can give, is an invalid value when the compound is
// made, never an error of the platform.

import { describe, expect, test } from '../../lib/testRunner.js'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { MockQueryRunner, Table, TsSqlError } from '#ts-sql-query'

class DBConnection extends PostgreSqlConnection<'DBConnection'> {}

const tThing = new (class TThing extends Table<DBConnection, 'TThing'> {
    id = this.column('id', 'int')
    constructor() {
        super('thing')
    }
})()

function messageOf(run: () => unknown): string | undefined {
    try {
        run()
        return undefined
    } catch (e) {
        return e instanceof TsSqlError ? e.message : String(e)
    }
}

describe('CompoundNotASelect', () => {
    test('a-value-that-is-not-a-select-is-an-invalid-value', () => {
        const conn = new DBConnection(new MockQueryRunner(() => []))
        const message = messageOf(() => conn.selectFrom(tThing).select({ id: tThing.id }).union(JSON.parse('{"id":1}')).query())
        expect(message).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE: Invalid query to compound with, which must be a select: {"id":1}')
    })

    test('a-select-is-taken', () => {
        const conn = new DBConnection(new MockQueryRunner(() => []))
        const query = conn
            .selectFrom(tThing)
            .select({ id: tThing.id })
            .union(conn.selectFrom(tThing).select({ id: tThing.id }))
            .query()
        expect(query).toBe('select id as id from thing union select id as id from thing')
    })
})
