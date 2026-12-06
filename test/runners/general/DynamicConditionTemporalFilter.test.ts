// A dynamic filter takes an object of operators for each column (`{ date: { equals: … } }`). A value where that object
// goes is an error, the same for a Date and for a Temporal value: `{ date: Temporal.PlainDate.from(…) }` is rejected with
// DYNAMIC_CONDITION_INVALID_FILTER, never read as an object without operators, which would add no condition.

import { describe, expect, test } from '../../lib/testRunner.js'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { MockQueryRunner, Table, TsSqlError } from '#ts-sql-query'

class DB extends PostgreSqlConnection<'DB'> { }

class TEvent extends Table<DB, 'TEvent'> {
    id = this.column('id', 'int')
    day = this.column('day', 'plainDate')
    at = this.column('at', 'instant')
    constructor() {
        super('event')
    }
}
const tEvent = new TEvent()
const connection = new DB(new MockQueryRunner(() => []))

const fields = { id: tEvent.id, day: tEvent.day, at: tEvent.at }
const nestedFields = { event: { day: tEvent.day } }

function errorOf(run: () => unknown): TsSqlError {
    try {
        run()
    } catch (error) {
        if (error instanceof TsSqlError) {
            return error
        }
        throw error
    }
    throw new Error('No error was thrown')
}

const values: [string, () => unknown][] = [
    ['a-date', () => new Date('2020-01-01T00:00:00.000Z')],
    ['a-plain-date', () => Temporal.PlainDate.from('2020-01-01')],
    ['a-plain-time', () => Temporal.PlainTime.from('10:00')],
    ['a-plain-date-time', () => Temporal.PlainDateTime.from('2020-01-01T10:00')],
    ['a-plain-year-month', () => Temporal.PlainYearMonth.from('2020-01')],
    ['a-plain-month-day', () => Temporal.PlainMonthDay.from('01-31')],
    ['an-instant', () => Temporal.Instant.from('2020-01-01T00:00:00Z')],
    ['a-zoned-date-time', () => Temporal.ZonedDateTime.from('2020-01-01T00:00:00[UTC]')],
    ['a-duration', () => Temporal.Duration.from('PT1H')],
]

describe('A value where the operators of a dynamic filter go is an error', () => {
    for (const [name, make] of values) {
        test(name + '-as-the-filter-of-a-column', () => {
            const value = make()
            const error = errorOf(() => connection.dynamicConditionFor(fields).withValues({ day: value } as any))
            expect(error.errorReason).toEqual({ reason: 'DYNAMIC_CONDITION_INVALID_FILTER', value, path: 'day' })
        })
        test(name + '-as-the-filter-of-a-column-in-a-group', () => {
            const value = make()
            const error = errorOf(() => connection.dynamicConditionFor(nestedFields).withValues({ event: { day: value } } as any))
            expect(error.errorReason).toEqual({ reason: 'DYNAMIC_CONDITION_INVALID_FILTER', value, path: 'event.day' })
        })
        test(name + '-as-the-whole-filter', () => {
            const value = make()
            const error = errorOf(() => connection.dynamicConditionFor(fields).withValues(value as any))
            expect(error.errorReason).toEqual({ reason: 'DYNAMIC_CONDITION_INVALID_FILTER', value, path: '' })
        })
    }
})
