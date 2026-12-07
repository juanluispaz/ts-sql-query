// A localDate, a localTime or a localDateTime that SQLite gives as a text in blank is not a date: reading it fails as on
// the other databases, it is never the first instant of 1970. An empty text is no value, unless the connection allows
// empty strings, which makes it a text in blank too.

import { describe, expect, test } from '../../lib/testRunner.js'
import { MockQueryRunner, Table, TsSqlQueryExecutionError } from '#ts-sql-query'
import { SqliteConnection } from '#ts-sql-query/sqlite'

class DBConnection extends SqliteConnection<'DBConnection'> {}
class AllowingEmptyStrings extends SqliteConnection<'AllowingEmptyStrings'> {
    protected override allowEmptyString = true
}

const tEvent = new (class TEvent extends Table<DBConnection, 'TEvent'> {
    id = this.primaryKey('id', 'int')
    day = this.optionalColumn('day', 'localDate')
    time = this.optionalColumn('time', 'localTime')
    moment = this.optionalColumn('moment', 'localDateTime')
    constructor() {
        super('event')
    }
})()

const tAllowedEvent = new (class TAllowedEvent extends Table<AllowingEmptyStrings, 'TAllowedEvent'> {
    id = this.primaryKey('id', 'int')
    day = this.optionalColumn('day', 'localDate')
    time = this.optionalColumn('time', 'localTime')
    moment = this.optionalColumn('moment', 'localDateTime')
    constructor() {
        super('event')
    }
})()

/** The rows a mock gives: one, with the text received in every column */
function receiving(text: string) {
    return new MockQueryRunner(() => [{ day: text, time: text, moment: text }])
}

async function resultOf(run: () => Promise<unknown>): Promise<unknown> {
    try {
        return await run()
    } catch (e) {
        if (e instanceof TsSqlQueryExecutionError) {
            return e.message.split(':')[0]
        }
        throw e
    }
}

describe('SqliteBlankDateText', () => {
    test('a-text-in-blank-is-an-invalid-value', async () => {
        const conn = new DBConnection(receiving('  '))
        expect(await resultOf(() => conn.selectFrom(tEvent).select({ day: tEvent.day }).executeSelectMany())).toBe('INVALID_VALUE_RECEIVED_FROM_DATABASE')
        expect(await resultOf(() => conn.selectFrom(tEvent).select({ time: tEvent.time }).executeSelectMany())).toBe('INVALID_VALUE_RECEIVED_FROM_DATABASE')
        expect(await resultOf(() => conn.selectFrom(tEvent).select({ moment: tEvent.moment }).executeSelectMany())).toBe('INVALID_VALUE_RECEIVED_FROM_DATABASE')
    })

    test('an-empty-text-is-no-value', async () => {
        const conn = new DBConnection(receiving(''))
        expect(await resultOf(() => conn.selectFrom(tEvent).select({ day: tEvent.day, time: tEvent.time, moment: tEvent.moment }).executeSelectMany())).toEqual(
            [{}],
        )
    })

    test('an-empty-text-allowing-empty-strings-is-an-invalid-value', async () => {
        const conn = new AllowingEmptyStrings(receiving(''))
        expect(await resultOf(() => conn.selectFrom(tAllowedEvent).select({ day: tAllowedEvent.day }).executeSelectMany())).toBe(
            'INVALID_VALUE_RECEIVED_FROM_DATABASE',
        )
        expect(await resultOf(() => conn.selectFrom(tAllowedEvent).select({ time: tAllowedEvent.time }).executeSelectMany())).toBe(
            'INVALID_VALUE_RECEIVED_FROM_DATABASE',
        )
        expect(await resultOf(() => conn.selectFrom(tAllowedEvent).select({ moment: tAllowedEvent.moment }).executeSelectMany())).toBe(
            'INVALID_VALUE_RECEIVED_FROM_DATABASE',
        )
    })
})
