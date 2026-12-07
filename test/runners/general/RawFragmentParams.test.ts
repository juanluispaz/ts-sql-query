// A raw fragment takes value sources and queries of the library, which its types say. A value of another kind, which
// only code without types (or a value read from JSON) can give, is a mistake of who calls it, reported as an invalid
// value when the raw fragment is created, never as an internal error of the library. So is a value given where a raw
// fragment goes (a customization of a query), when the query is written.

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

function errorOf(run: () => unknown): TsSqlError | undefined {
    try {
        run()
        return undefined
    } catch (e) {
        return e instanceof TsSqlError ? e : undefined
    }
}

describe('RawFragmentParams', () => {
    test('a-value-that-is-not-of-the-library-is-an-invalid-value', () => {
        const conn = new DBConnection(new MockQueryRunner(() => []))
        const error = errorOf(() => conn.rawFragment`id = ${JSON.parse('5')}`)
        expect(error?.errorReason).toEqual({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: 5, typeName: 'rawFragment' })
        expect(error?.message).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE: Invalid value in a raw fragment, which takes only value sources and queries: 5')
    })

    test('a-customization-that-is-not-a-raw-fragment-is-an-invalid-value', () => {
        const conn = new DBConnection(new MockQueryRunner(() => []))
        const beforeQuery = JSON.parse('{"sql": "x"}')
        const error = errorOf(() => conn.selectFrom(tThing).select({ id: tThing.id }).customizeQuery({ beforeQuery }).query())
        expect(error?.errorReason).toEqual({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: { sql: 'x' }, typeName: 'rawFragment' })
        expect(error?.message).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE: Invalid raw fragment, which only rawFragment of the connection makes: {"sql":"x"}')
    })

    test('a-value-source-is-taken', () => {
        const conn = new DBConnection(new MockQueryRunner(() => []))
        const query = conn
            .selectFrom(tThing)
            .select({ id: tThing.id })
            .orderBy(conn.rawFragment`abs(${tThing.id})`)
            .query()
        expect(query).toBe('select id as id from thing order by abs(thing.id)')
    })
})
