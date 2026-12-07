// `with` of a date or a time takes, for each field, a number (or the text of one, as Temporal reads it) or a value source
// of the query. Another object, which only code without types (or a value read from JSON) can give, is an invalid value
// of the fields, as Temporal rejects it, never an internal error of the library.

import { describe, expect, test } from '../../lib/testRunner.js'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { MockQueryRunner, Table, TsSqlError } from '#ts-sql-query'

class DBConnection extends PostgreSqlConnection<'DBConnection'> {}

const tEvent = new (class TEvent extends Table<DBConnection, 'TEvent'> {
    day = this.column('day', 'plainDate')
    month = this.column('month', 'plainYearMonth')
    constructor() {
        super('event')
    }
})()

function messageOf(run: () => unknown): string | undefined {
    try {
        run()
        return undefined
    } catch (e) {
        return e instanceof TsSqlError ? e.message : undefined
    }
}

describe('WithFieldOfAnObject', () => {
    test('an-object-in-a-field-is-an-invalid-value', () => {
        const conn = new DBConnection(new MockQueryRunner(() => []))
        const dayFromTheRequest: number = JSON.parse('{}')
        const message = messageOf(() =>
            conn
                .selectFrom(tEvent)
                .select({ day: tEvent.day.with({ day: dayFromTheRequest }) })
                .query(),
        )
        expect(message).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE: Invalid fields to put in a plainDate: {"day":{}}')
    })

    test('an-object-in-a-field-of-a-month-of-a-year-is-an-invalid-value', () => {
        const conn = new DBConnection(new MockQueryRunner(() => []))
        const monthFromTheRequest: number = JSON.parse('{}')
        const message = messageOf(() =>
            conn
                .selectFrom(tEvent)
                .select({ month: tEvent.month.with({ month: monthFromTheRequest }) })
                .query(),
        )
        expect(message).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE: Invalid fields of a month of a year: {"month":{}}')
    })
})
