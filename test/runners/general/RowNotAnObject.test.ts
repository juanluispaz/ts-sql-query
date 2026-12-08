// A row of the result is an object whose columns are read by their name, and so is each element of an aggregated
// array of objects. A query runner of the user or the JSON of the database that gives another value is an invalid
// value received from the database, never an error of the platform.

import { describe, expect, test } from '../../lib/testRunner.js'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { MockQueryRunner, Table, TsSqlError, type QueryContext } from '#ts-sql-query'

class DBConnection extends PostgreSqlConnection<'DBConnection'> {}

const tThing = new (class TThing extends Table<DBConnection, 'TThing'> {
    id = this.column('id', 'int')
    name = this.optionalColumn('name', 'string')
    constructor() {
        super('thing')
    }
})()

/** A query runner of the user that gives as the rows of a select what it is given, as they are */
class RowsAsGivenQueryRunner extends MockQueryRunner {
    private readonly rows: unknown[]
    constructor(rows: unknown[]) {
        super(() => [])
        this.rows = rows
    }
    override executeQuery(_queryType: string, _query: string, _params: readonly unknown[], _context: QueryContext): Promise<never> {
        return this.createResolvedPromise(this.rows as never)
    }
}

function messageOf(run: () => Promise<unknown>): Promise<string | undefined> {
    return run().then(
        () => undefined,
        (e: unknown) => (e instanceof TsSqlError ? e.message : String(e)),
    )
}

describe('RowNotAnObject', () => {
    test('a-row-that-is-not-an-object-is-an-invalid-value', async () => {
        const conn = new DBConnection(new RowsAsGivenQueryRunner([5]))
        const message = await messageOf(() => conn.selectFrom(tThing).select({ id: tThing.id }).executeSelectMany())
        expect(message).toBe('INVALID_VALUE_RECEIVED_FROM_DATABASE: Invalid row received from the database, which must be an object: 5')
    })

    test('an-element-of-an-aggregated-array-of-objects-that-is-not-an-object-is-invalid-json', async () => {
        const conn = new DBConnection(new MockQueryRunner(() => [{ list: '[5]' }]))
        const message = await messageOf(() =>
            conn
                .selectFrom(tThing)
                .select({ list: conn.aggregateAsArray({ id: tThing.id }) })
                .executeSelectMany(),
        )
        expect(message).toBe(
            'INVALID_JSON_RECEIVED_FROM_DATABASE: Invalid JSON string coming from the database for the column `list` at index `0`. An object were expected as the element 0 of the array',
        )
    })

    test('a-nested-object-given-as-a-value-that-is-not-an-object-has-no-value', async () => {
        // A row with the nested object of the projection `{ a: { b } }` given as `{ a: 'xyz' }`: the column `a.b` has no
        // value, as when the row doesn't have it; its parent isn't read as its value, a 0 or a false neither
        const conn = new DBConnection(new MockQueryRunner(() => [{ a: 'xyz' }, { a: 5 }, { a: 0 }, { a: false }, { a: { b: 'abc' } }]))
        const rows = await conn
            .selectFrom(tThing)
            .select({ a: { b: tThing.name } })
            .executeSelectMany()
        expect(rows).toEqual([{}, {}, {}, {}, { a: { b: 'abc' } }])
    })

    test('the-rows-that-are-objects-are-read', async () => {
        const conn = new DBConnection(new MockQueryRunner(() => [{ id: 1, list: '[{"id":2}]' }]))
        const rows = await conn
            .selectFrom(tThing)
            .select({ id: tThing.id, list: conn.aggregateAsArray({ id: tThing.id }) })
            .groupBy('id')
            .executeSelectMany()
        expect(rows).toEqual([{ id: 1, list: [{ id: 2 }] }])
    })
})
