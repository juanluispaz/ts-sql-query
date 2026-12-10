// Run by ApplicationTimeZone.test.ts in a process of its own, because the zone must be set when the process starts:
// SQLite reads it from the C library, and the suite pins UTC. It prints as JSON, for every date and time format, what
// doesn't match what JavaScript says for the same value (its local getters for a local text, its UTC getters for the
// rest, and always its instant), and the formats that keep the same value for the two instants of an hour that repeats.

import { Table, type QueryRunner } from '#ts-sql-query'
import { SqliteConnection, type SqliteDateTimeFormat } from '#ts-sql-query/sqlite'

const formats: SqliteDateTimeFormat[] = [
    'localdate seconds as text',
    'localdate milliseconds as text',
    'localdate seconds as text using T separator',
    'localdate milliseconds as text using T separator',
    'UTC seconds as text',
    'UTC milliseconds as text',
    'UTC seconds as text using T separator',
    'UTC milliseconds as text using T separator',
    'UTC seconds as text using Z timezone',
    'UTC milliseconds as text using Z timezone',
    'UTC seconds as text using T separator and Z timezone',
    'UTC milliseconds as text using T separator and Z timezone',
    'Julian day as real number',
    'Unix time seconds as integer',
    'Unix time milliseconds as integer',
]

const compatibilityVersion = Number(process.argv[2] ?? Number.POSITIVE_INFINITY)
const useWasm = process.argv[3] === 'wasm'

interface Driver {
    exec(sql: string): void
    runner: QueryRunner
}

async function createDriver(): Promise<Driver> {
    if (useWasm) {
        const { default: sqlite3InitModule } = await import('@sqlite.org/sqlite-wasm')
        const { Sqlite3WasmOO1QueryRunner, registerSqliteFunctions } = await import('#ts-sql-query/sqlite/sqlite-wasm')
        const sqlite3 = await sqlite3InitModule()
        const db = new sqlite3.oo1.DB(':memory:', 'c')
        registerSqliteFunctions(db, sqlite3)
        return {
            exec: (sql) => {
                db.exec(sql)
            },
            runner: new Sqlite3WasmOO1QueryRunner(db),
        }
    }
    if (typeof globalThis.Bun !== 'undefined') {
        const { Database } = await import('bun:sqlite')
        const { BunSqliteQueryRunner, registerSqliteFunctions } = await import('#ts-sql-query/sqlite/bun-sqlite')
        const db = new Database(':memory:')
        registerSqliteFunctions(db)
        return {
            exec: (sql) => {
                db.run(sql)
            },
            runner: new BunSqliteQueryRunner(db),
        }
    }
    const { default: BetterSqlite3 } = await import('better-sqlite3')
    const { BetterSqlite3QueryRunner, registerSqliteFunctions } = await import('#ts-sql-query/sqlite/better-sqlite3')
    const db = new BetterSqlite3(':memory:')
    registerSqliteFunctions(db)
    return {
        exec: (sql) => {
            db.exec(sql)
        },
        runner: new BetterSqlite3QueryRunner(db),
    }
}

const driver = await createDriver()
driver.exec('create table moment(id integer primary key, on_date, at_time, at, at_instant, at_zoned)')

class DBConnection extends SqliteConnection<'DBConnection'> {
    protected override compatibilityVersion = compatibilityVersion
    format: SqliteDateTimeFormat = 'localdate milliseconds as text'
    protected override getDateTimeFormat(): SqliteDateTimeFormat {
        return this.format
    }
}

class TMoment extends Table<DBConnection, 'TMoment'> {
    id = this.primaryKey('id', 'int')
    onDate = this.column('on_date', 'localDate')
    atTime = this.column('at_time', 'localTime')
    at = this.column('at', 'localDateTime')
    atInstant = this.column('at_instant', 'instant')
    atZoned = this.column('at_zoned', 'zonedDateTime')
    constructor() {
        super('moment')
    }
}
const tMoment = new TMoment()

// Close to midnight in many zones, so the day changes too, in winter and in summer
const instants = [new Date('2024-01-14T23:30:15.250Z'), new Date('2024-07-14T23:30:15.250Z')]
const onDate = new Date(2024, 0, 15)
const atTime = new Date(1970, 0, 1, 18, 30, 15, 250)

// The two instants of 02:30 in Madrid (and of 01:30 in London) on the day the clocks go back
const repeatedHour = [Temporal.Instant.from('2024-10-27T00:30:00Z'), Temporal.Instant.from('2024-10-27T01:30:00Z')] as const

const mismatches: string[] = []
const formatsWithOneValueForTheRepeatedHour: string[] = []
function check(what: string, sql: unknown, js: unknown) {
    if (sql !== js) {
        mismatches.push(`${what}: ${String(sql)} / ${String(js)}`)
    }
}

/** The parts of a Date as its local getters give them, or as its UTC getters do */
function partsOf(date: Date, local: boolean) {
    return local
        ? {
              fullYear: date.getFullYear(),
              month: date.getMonth(),
              date: date.getDate(),
              day: date.getDay(),
              hours: date.getHours(),
              minutes: date.getMinutes(),
              seconds: date.getSeconds(),
              milliseconds: date.getMilliseconds(),
          }
        : {
              fullYear: date.getUTCFullYear(),
              month: date.getUTCMonth(),
              date: date.getUTCDate(),
              day: date.getUTCDay(),
              hours: date.getUTCHours(),
              minutes: date.getUTCMinutes(),
              seconds: date.getUTCSeconds(),
              milliseconds: date.getUTCMilliseconds(),
          }
}

const connection = new DBConnection(driver.runner)

for (const format of formats) {
    connection.format = format
    const local = format.startsWith('localdate')
    const zone = local ? Temporal.Now.timeZoneId() : 'UTC'
    // The formats that only keep seconds can't compare the milliseconds
    const milliseconds = format.includes(' seconds ') ? 0 : 250
    for (const at of instants) {
        driver.exec('delete from moment')
        const atInstant = Temporal.Instant.fromEpochMilliseconds(at.getTime())
        const atZoned = atInstant.toZonedDateTimeISO('Asia/Tokyo')
        await connection.insertInto(tMoment).set({ id: 1, onDate, atTime, at, atInstant, atZoned }).executeInsert()
        const row = await connection
            .selectFrom(tMoment)
            .select({
                onDate: tMoment.onDate,
                atTime: tMoment.atTime,
                at: tMoment.at,
                dateFullYear: tMoment.onDate.getFullYear(),
                dateMonth: tMoment.onDate.getMonth(),
                dateDate: tMoment.onDate.getDate(),
                dateDay: tMoment.onDate.getDay(),
                timeHours: tMoment.atTime.getHours(),
                timeMinutes: tMoment.atTime.getMinutes(),
                timeSeconds: tMoment.atTime.getSeconds(),
                timeMilliseconds: tMoment.atTime.getMilliseconds(),
                fullYear: tMoment.at.getFullYear(),
                month: tMoment.at.getMonth(),
                date: tMoment.at.getDate(),
                day: tMoment.at.getDay(),
                hours: tMoment.at.getHours(),
                minutes: tMoment.at.getMinutes(),
                seconds: tMoment.at.getSeconds(),
                ms: tMoment.at.getMilliseconds(),
                time: tMoment.at.getTime(),
                plainDateTime: tMoment.at.toPlainDateTime(),
            })
            .executeSelectOne()
        const label = format + ' ' + at.toISOString().substring(0, 7) + ' '
        check(label + 'read at', row.at.getTime(), at.getTime() - 250 + milliseconds)
        check(label + 'read atTime', row.atTime.getTime(), atTime.getTime() - 250 + milliseconds)
        // A date is a calendar day: it's what was written, wherever the process runs
        check(label + 'date getFullYear', row.dateFullYear, 2024)
        check(label + 'date getMonth', row.dateMonth, 0)
        check(label + 'date getDate', row.dateDate, 15)
        check(label + 'date getDay', row.dateDay, 1)
        const timeParts = partsOf(row.atTime, local)
        check(label + 'time getHours', row.timeHours, timeParts.hours)
        check(label + 'time getMinutes', row.timeMinutes, timeParts.minutes)
        check(label + 'time getSeconds', row.timeSeconds, timeParts.seconds)
        check(label + 'time getMilliseconds', row.timeMilliseconds, timeParts.milliseconds)
        const parts = partsOf(row.at, local)
        check(label + 'getFullYear', row.fullYear, parts.fullYear)
        check(label + 'getMonth', row.month, parts.month)
        check(label + 'getDate', row.date, parts.date)
        check(label + 'getDay', row.day, parts.day)
        check(label + 'getHours', row.hours, parts.hours)
        check(label + 'getMinutes', row.minutes, parts.minutes)
        check(label + 'getSeconds', row.seconds, parts.seconds)
        check(label + 'getMilliseconds', row.ms, parts.milliseconds)
        check(label + 'getTime', row.time, row.at.getTime())

        // An instant is the same in any zone: its epoch and its arithmetic are the ones of Temporal
        const kept = Temporal.Instant.fromEpochMilliseconds(at.getTime() - 250 + milliseconds)
        check(label + 'toPlainDateTime', row.plainDateTime.toString(), kept.toZonedDateTimeISO(zone).toPlainDateTime().toString())
        // It is in the other half of the year: the zones that change their offset have another one
        const otherInstant = Temporal.Instant.fromEpochMilliseconds(at.getTime() + 4000 * 3_600_000)
        const instantRow = await connection
            .selectFrom(tMoment)
            .select({
                atInstant: tMoment.atInstant,
                epoch: tMoment.atInstant.epochMilliseconds(),
                constTime: connection.const(at, 'localDateTime').getTime(),
                constEpoch: connection.const(atInstant, 'instant').epochMilliseconds(),
                plusAnHour: tMoment.atInstant.add({ hours: 1 }),
                plus5000Hours: tMoment.atInstant.add({ hours: 5000 }),
                minus5000Hours: tMoment.atInstant.subtract({ hours: 5000 }),
                hour: tMoment.atInstant.round('hour'),
                ofItsEpoch: connection.instantFromEpochMilliseconds(tMoment.atInstant.epochMilliseconds()),
                untilPlusAnHour: tMoment.atInstant.add({ hours: 1 }).epochMilliseconds().subtract(tMoment.atInstant.epochMilliseconds()),
                untilOther: tMoment.atInstant.until(otherInstant, { largestUnit: 'hour', smallestUnit: 'second' }),
                plainToInstant: tMoment.atInstant.toPlainDateTime().toInstant(),
                zonedToInstant: tMoment.atZoned.toInstant(),
                zonedEpoch: tMoment.atZoned.epochMilliseconds(),
                zonedToLocalDateTime: tMoment.atZoned.toLocalDateTime(),
                zonedEquals: tMoment.atZoned.equals(atInstant.toZonedDateTimeISO('America/Lima')),
                instantEquals: tMoment.atInstant.equals(tMoment.atZoned.toInstant()),
            })
            .executeSelectOne()
        check(label + 'instant read', instantRow.atInstant.toString(), kept.toString())
        check(label + 'instant epochMilliseconds', instantRow.epoch, kept.epochMilliseconds)
        check(label + 'const getTime', instantRow.constTime, kept.epochMilliseconds)
        check(label + 'const instant epochMilliseconds', instantRow.constEpoch, kept.epochMilliseconds)
        check(label + 'instant add', instantRow.plusAnHour.toString(), kept.add({ hours: 1 }).toString())
        check(label + 'instant add 5000 hours', instantRow.plus5000Hours.toString(), kept.add({ hours: 5000 }).toString())
        check(label + 'instant subtract 5000 hours', instantRow.minus5000Hours.toString(), kept.subtract({ hours: 5000 }).toString())
        check(label + 'instant round', instantRow.hour.toString(), kept.round('hour').toString())
        check(label + 'instant of its epoch', instantRow.ofItsEpoch.toString(), kept.toString())
        check(label + 'instant plus an hour is an hour later', instantRow.untilPlusAnHour, 3_600_000)
        check(
            label + 'instant until',
            instantRow.untilOther.toString(),
            kept
                .until(Temporal.Instant.fromEpochMilliseconds(otherInstant.epochMilliseconds - 250 + milliseconds), {
                    largestUnit: 'hour',
                    smallestUnit: 'second',
                })
                .toString(),
        )
        check(label + 'instant to a plainDateTime and back', instantRow.plainToInstant.toString(), kept.toString())
        check(label + 'zonedDateTime toInstant', instantRow.zonedToInstant.toString(), kept.toString())
        check(label + 'zonedDateTime epochMilliseconds', instantRow.zonedEpoch, kept.epochMilliseconds)
        check(label + 'zonedDateTime toLocalDateTime', instantRow.zonedToLocalDateTime.getTime(), kept.epochMilliseconds)
        check(label + 'zonedDateTime equals the same instant in another zone', instantRow.zonedEquals, true)
        check(label + 'instant equals the one of a zonedDateTime', instantRow.instantEquals, true)
    }

    const now = await connection
        .selectFromNoTable()
        .select({
            instant: connection.currentInstant(),
            epoch: connection.currentInstant().epochMilliseconds(),
            time: connection.currentDateTime().getTime(),
            hours: connection.currentDateTime().getHours(),
            dateTime: connection.currentDateTime(),
            date: connection.currentDate(),
        })
        .executeSelectOne()
    check(format + ' currentInstant', Math.abs(now.instant.epochMilliseconds - Date.now()) < 60_000, true)
    check(format + ' currentInstant epochMilliseconds', now.epoch, now.instant.epochMilliseconds)
    check(format + ' currentDateTime getTime', now.time, now.instant.epochMilliseconds)
    check(format + ' currentDateTime getHours', now.hours, partsOf(now.dateTime, local).hours)
    // A date is read at 10:00 UTC of its day, which is the one of the application, or of UTC
    const today = `${now.date.getUTCFullYear()}-${now.date.getUTCMonth()}-${now.date.getUTCDate()}`
    const nowParts = partsOf(now.dateTime, local)
    check(format + ' currentDate', today, `${nowParts.fullYear}-${nowParts.month}-${nowParts.date}`)

    driver.exec('delete from moment')
    for (let i = 0; i < repeatedHour.length; i++) {
        const atInstant = repeatedHour[i]!
        await connection
            .insertInto(tMoment)
            .set({ id: i, onDate, atTime, at: new Date(atInstant.epochMilliseconds), atInstant, atZoned: atInstant.toZonedDateTimeISO('UTC') })
            .executeInsert()
    }
    const kept = await connection.selectFrom(tMoment).selectOneColumn(tMoment.atInstant).orderBy(tMoment.id).executeSelectMany()
    if (kept[0]!.equals(kept[1]!)) {
        formatsWithOneValueForTheRepeatedHour.push(format)
    }
}

process.stdout.write(JSON.stringify({ mismatches, formatsWithOneValueForTheRepeatedHour }))
