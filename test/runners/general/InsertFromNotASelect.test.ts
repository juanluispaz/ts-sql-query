// An insert from a select takes a select of the library, which its types say. Another value, which only code without
// types (or a value read from JSON) can give, is an invalid value when from is called, never an insert without its rows.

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

describe('InsertFromNotASelect', () => {
    test('a-value-that-is-not-a-select-is-an-invalid-value', () => {
        const conn = new DBConnection(new MockQueryRunner(() => []))
        const message = messageOf(() => conn.insertInto(tThing).from(JSON.parse('{"id":1}')).query())
        expect(message).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE: Invalid query to insert from, which must be a select: {"id":1}')
    })

    test('a-select-is-taken', () => {
        const conn = new DBConnection(new MockQueryRunner(() => []))
        const query = conn
            .insertInto(tThing)
            .from(conn.selectFrom(tThing).select({ id: tThing.id }))
            .query()
        expect(query).toBe('insert into thing (id) select id as id from thing')
    })
})
