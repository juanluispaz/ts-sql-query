// A number inside an aggregated array reaches the conversion as its text, so that no digit is lost, whenever someone
// other than the data types of the library converts it: the conversion of a data type of the user, the
// transformValueFromDB of a connection of the user, and a string, whose conversion reads the text of a number of the
// database (a numeric value read as a string). Over a MockQueryRunner that returns the JSON of the array.

import { fileURLToPath } from 'node:url'
import { describe, expect, test } from '../../lib/testRunner.js'
import { resultOfOwnProcess } from '../../lib/ownProcess.js'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { SqliteConnection } from '#ts-sql-query/sqlite'
import { IntegersType, IntType, Table, MockQueryRunner, type DefaultTypeAdapter, type TypeAdapterValueFromDBContext } from '#ts-sql-query'

// What each conversion of the user received: its JavaScript type and the value
const received: string[] = []

// An object is written as its JSON, not as [object Object]
function described(value: unknown): string {
    return typeof value + ' ' + (typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value))
}

abstract class UnitsType extends IntegersType<number, 'Units'> {
    static override readonly type = 'Units'

    static override transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext, next: DefaultTypeAdapter): unknown {
        received.push(described(value))
        return next.transformValueFromDB(value, context)
    }
}

class DBConnection extends PostgreSqlConnection<'DBConnection'> {}

class ConnectionThatConverts extends PostgreSqlConnection<'DBConnection'> {
    protected override transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext): unknown {
        if (context.requestedType === IntType && value !== null && value !== undefined) {
            received.push(described(value))
        }
        return super.transformValueFromDB(value, context)
    }
}

class SqliteDBConnection extends SqliteConnection<'DBConnection'> {}

class SqliteConnectionThatConverts extends SqliteConnection<'DBConnection'> {
    protected override transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext): unknown {
        if (context.requestedType === IntType && value !== null && value !== undefined) {
            received.push(described(value))
        }
        return super.transformValueFromDB(value, context)
    }
}

const tThing = new (class TThing extends Table<DBConnection, 'TThing'> {
    id = this.column('id', 'int')
    units = this.column('units', UnitsType)
    name = this.column('name', 'string')
    birthday = this.column('birthday', 'localDate')
    constructor() {
        super('thing')
    }
})()

const tSqliteThing = new (class TSqliteThing extends Table<SqliteDBConnection, 'TSqliteThing'> {
    id = this.column('id', 'int')
    birthday = this.column('birthday', 'localDate')
    constructor() {
        super('thing')
    }
})()

function connectionReturning<CONNECTION>(Connection: new (queryRunner: MockQueryRunner) => CONNECTION, json: string): CONNECTION {
    return new Connection(new MockQueryRunner(() => [{ id: 1, things: json }]))
}

// Whether JSON.parse was given a reviver: JSON.parse is replaced in a process of its own, never in the process of the
// tests (ownProcess/aggregatedArrayReviver.ts)
const reviverScript = fileURLToPath(new URL('./ownProcess/aggregatedArrayReviver.ts', import.meta.url))
let reviverResult: Record<string, boolean[]> | undefined
const parsedWithAReviver = (name: string): boolean[] | undefined => (reviverResult ??= resultOfOwnProcess<Record<string, boolean[]>>(reviverScript))[name]

describe('AggregatedArrayNumberText', () => {
    test('an-array-of-data-types-of-the-library-whose-numbers-read-the-same-as-their-text-is-parsed-without-a-reviver', () => {
        expect(parsedWithAReviver('library data types')).toEqual([false])
        // SqliteConnection overrides transformValueFromDB, and it is the library's
        expect(parsedWithAReviver('library data types on sqlite')).toEqual([false])
    }, 60_000)

    test('an-array-with-a-string-or-a-data-type-of-the-user-is-parsed-with-a-reviver', () => {
        expect(parsedWithAReviver('a string')).toEqual([true])
        expect(parsedWithAReviver('a data type of the user')).toEqual([true])
    }, 60_000)

    test('an-array-read-by-a-connection-of-the-user-that-converts-is-parsed-with-a-reviver', () => {
        expect(parsedWithAReviver('a connection of the user that converts')).toEqual([true])
    }, 60_000)

    test('a-data-type-of-the-user-receives-the-text-of-a-number', async () => {
        received.length = 0
        const conn = connectionReturning(DBConnection, '[{"id":1,"units":7}]')
        const rows = await conn
            .selectFrom(tThing)
            .select({ id: tThing.id, things: conn.aggregateAsArray({ id: tThing.id, units: tThing.units }) })
            .groupBy('id')
            .executeSelectMany()
        expect(rows).toEqual([{ id: 1, things: [{ id: 1, units: 7 }] }])
        expect(received).toEqual(['string 7'])
    })

    test('the-transform-value-from-db-of-a-connection-of-the-user-receives-the-text-of-a-number', async () => {
        received.length = 0
        const conn = connectionReturning(ConnectionThatConverts, '[{"id":2}]')
        const rows = await conn
            .selectFrom(tThing)
            .select({ id: tThing.id, things: conn.aggregateAsArray({ id: tThing.id }) })
            .groupBy('id')
            .executeSelectMany()
        expect(rows).toEqual([{ id: 1, things: [{ id: 2 }] }])
        // The id of the row is read as the driver gives it; the one of the array, as its text
        expect(received).toEqual(['number 1', 'string 2'])
    })

    test('the-transform-value-from-db-of-a-sqlite-connection-of-the-user-receives-the-text-of-a-number', async () => {
        received.length = 0
        const conn = connectionReturning(SqliteConnectionThatConverts, '[{"id":2}]')
        const rows = await conn
            .selectFrom(tSqliteThing)
            .select({ id: tSqliteThing.id, things: conn.aggregateAsArray({ id: tSqliteThing.id }) })
            .groupBy('id')
            .executeSelectMany()
        expect(rows).toEqual([{ id: 1, things: [{ id: 2 }] }])
        expect(received).toEqual(['number 1', 'string 2'])
    })

    test('a-string-over-a-number-of-the-database-keeps-every-digit', async () => {
        const conn = connectionReturning(DBConnection, '[{"id":1,"name":12345678901234567890.123456789}]')
        const rows = await conn
            .selectFrom(tThing)
            .select({ id: tThing.id, things: conn.aggregateAsArray({ id: tThing.id, name: tThing.name }) })
            .groupBy('id')
            .executeSelectMany()
        expect(rows).toEqual([{ id: 1, things: [{ id: 1, name: '12345678901234567890.123456789' }] }])
    })

    test('a-string-over-a-number-of-the-database-keeps-every-digit-in-an-array-of-one-column', async () => {
        const conn = connectionReturning(DBConnection, '[12345678901234567890.123456789, 0.1]')
        const rows = await conn
            .selectFrom(tThing)
            .select({ id: tThing.id, things: conn.aggregateAsArrayOfOneColumn(tThing.name) })
            .groupBy('id')
            .executeSelectMany()
        expect(rows).toEqual([{ id: 1, things: ['12345678901234567890.123456789', '0.1'] }])
    })
})
