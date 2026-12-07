// A duration of fields of the query (some field a value of the query, like a column) keeps each field as a number, a
// value of the query or nothing: the SQL builders read it so, and durationArgument, the one that creates it, rejects any
// other field with INVALID_VALUE_TO_SEND_TO_DATABASE. A field of another value, which only a new path that skips that
// check could give, is an internal error when the duration is created, never a field the SQL takes for 0.

import { describe, expect, test } from '../../lib/testRunner.js'
import { DurationType, TsSqlError, Table } from '#ts-sql-query'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { newDurationOfFieldsValueSource } from '#testing'

class DBConnection extends PostgreSqlConnection<'DBConnection'> {}

const tThing = new (class TThing extends Table<DBConnection, 'TThing'> {
    hours = this.column('hours', 'int')
    constructor() {
        super('thing')
    }
})()

function errorOf(run: () => unknown): unknown {
    try {
        run()
        return undefined
    } catch (e) {
        return e instanceof TsSqlError ? { reason: e.errorReason, message: e.message } : e
    }
}

describe('DurationFieldsGuard', () => {
    test('a-field-neither-a-number-nor-a-value-of-the-query-is-an-internal-error', () => {
        expect(errorOf(() => newDurationOfFieldsValueSource({ days: 1, hours: tThing.hours, minutes: '5' }, DurationType))).toEqual({
            reason: { reason: 'INTERNAL', internalErrorType: 'unexpected value' },
            message: 'INTERNAL: A field of a duration that is neither a number nor a value of the query: 5',
        })
    })

    test('numbers-values-of-the-query-and-absent-fields-are-taken', () => {
        expect(errorOf(() => newDurationOfFieldsValueSource({ days: 1, hours: tThing.hours, minutes: undefined }, DurationType))).toBe(undefined)
    })
})
