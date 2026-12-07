// A Temporal value without zone sent to SQLite: one at the ends of its range that no instant reaches is written in a
// text format, and in a format that is a number, whose instant it can't be, is an invalid value to send; a format that
// isn't one of SQLite is an invalid configuration, as it is for a localDateTime.

import { describe, expect, test } from '../../lib/testRunner.js'
import { MockQueryRunner, Table, TsSqlError } from '#ts-sql-query'
import { SqliteConnection } from '#ts-sql-query/sqlite'
import type { SqliteDateTimeFormat } from '#ts-sql-query/sqlite'

let format: SqliteDateTimeFormat = 'localdate milliseconds as text'
let lastParams: readonly unknown[] = []

class DBConnection extends SqliteConnection<'DBConnection'> {
    protected override getDateTimeFormat(): SqliteDateTimeFormat {
        return format
    }
}

const tEvent = new (class TEvent extends Table<DBConnection, 'TEvent'> {
    id = this.primaryKey('id', 'int')
    day = this.optionalColumn('day', 'plainDate')
    time = this.optionalColumn('time', 'plainTime')
    moment = this.optionalColumn('moment', 'plainDateTime')
    localMoment = this.optionalColumn('local_moment', 'localDateTime')
    constructor() {
        super('event')
    }
})()

const conn = new DBConnection(
    new MockQueryRunner((_type, _query, params) => {
        lastParams = params
        return 1
    }),
)

type Values = { day?: Temporal.PlainDate; time?: Temporal.PlainTime; moment?: Temporal.PlainDateTime; localMoment?: Date }

/** The value sent in the format, or the reason of the error */
async function sent(dateTimeFormat: SqliteDateTimeFormat, values: Values): Promise<unknown> {
    format = dateTimeFormat
    try {
        await conn
            .insertInto(tEvent)
            .set({ id: 1, ...values })
            .executeInsert()
        return lastParams[1]
    } catch (error) {
        return error instanceof TsSqlError ? error.errorReason.reason : String(error)
    }
}

const latest = Temporal.PlainDateTime.from('+275760-09-13T12:00:00.5')
const earliest = Temporal.PlainDateTime.from('-271821-04-19T00:00:01')
const earliestDay = Temporal.PlainDate.from('-271821-04-19')

describe('SqlitePlainTemporalExtremes', () => {
    test('beyond-every-instant-in-a-text-format', async () => {
        expect(await sent('localdate milliseconds as text', { moment: latest })).toBe('275760-09-13 12:00:00.500')
        expect(await sent('UTC seconds as text using T separator and Z timezone', { moment: latest })).toBe('275760-09-13T12:00:00Z')
        expect(await sent('localdate seconds as text', { moment: earliest })).toBe('-271821-04-19 00:00:01')
        expect(await sent('UTC milliseconds as text', { day: earliestDay })).toBe('-271821-04-19')
    })

    test('beyond-every-instant-in-a-number-format', async () => {
        for (const dateTimeFormat of ['Julian day as real number', 'Unix time seconds as integer', 'Unix time milliseconds as integer'] as const) {
            expect(await sent(dateTimeFormat, { moment: latest })).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE')
            expect(await sent(dateTimeFormat, { moment: earliest })).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE')
            expect(await sent(dateTimeFormat, { day: earliestDay })).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE')
        }
        // The last and the first instant
        expect(await sent('Unix time milliseconds as integer', { moment: Temporal.PlainDateTime.from('+275760-09-13T00:00') })).toBe(8640000000000000)
        expect(await sent('Unix time milliseconds as integer', { day: Temporal.PlainDate.from('-271821-04-20') })).toBe(-8640000000000000)
    })

    test('a-format-that-is-not-one-of-sqlite', async () => {
        const invalid = 'nonsense' as SqliteDateTimeFormat
        expect(await sent(invalid, { localMoment: new Date('2021-09-25T18:00:00Z') })).toBe('INVALID_CONFIGURATION')
        expect(await sent(invalid, { moment: Temporal.PlainDateTime.from('2021-09-25T18:00') })).toBe('INVALID_CONFIGURATION')
        expect(await sent(invalid, { day: Temporal.PlainDate.from('2021-09-25') })).toBe('INVALID_CONFIGURATION')
        expect(await sent(invalid, { time: Temporal.PlainTime.from('18:00') })).toBe('INVALID_CONFIGURATION')
    })
})
