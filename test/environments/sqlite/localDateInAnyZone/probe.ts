// Run by LocalDateInAnyZone.test.ts in a process of its own, because the zone must be set when the process starts. For
// every date and time format it writes a localDate, reads it back, reads the texts of a day written by another program,
// and prints as JSON what isn't the day written. An empty list means every format keeps the day.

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

const useWasm = process.argv[2] === 'wasm'

interface Driver {
    exec(sql: string): void
    runner: QueryRunner
}

async function createDriver(): Promise<Driver> {
    if (useWasm) {
        const { default: sqlite3InitModule } = await import('@sqlite.org/sqlite-wasm')
        const { Sqlite3WasmOO1QueryRunner } = await import('#ts-sql-query/sqlite/sqlite-wasm')
        const sqlite3 = await sqlite3InitModule()
        const db = new sqlite3.oo1.DB(':memory:', 'c')
        return {
            exec: (sql) => {
                db.exec(sql)
            },
            runner: new Sqlite3WasmOO1QueryRunner(db),
        }
    }
    if (typeof globalThis.Bun !== 'undefined') {
        const { Database } = await import('bun:sqlite')
        const { BunSqliteQueryRunner } = await import('#ts-sql-query/sqlite/bun-sqlite')
        const db = new Database(':memory:')
        return {
            exec: (sql) => {
                db.run(sql)
            },
            runner: new BunSqliteQueryRunner(db),
        }
    }
    const { default: BetterSqlite3 } = await import('better-sqlite3')
    const { BetterSqlite3QueryRunner } = await import('#ts-sql-query/sqlite/better-sqlite3')
    const db = new BetterSqlite3(':memory:')
    return {
        exec: (sql) => {
            db.exec(sql)
        },
        runner: new BetterSqlite3QueryRunner(db),
    }
}

const driver = await createDriver()
driver.exec('create table day_value(id integer primary key, on_date)')

class DBConnection extends SqliteConnection<'DBConnection'> {
    format: SqliteDateTimeFormat = 'localdate milliseconds as text'
    protected override getDateTimeFormat(): SqliteDateTimeFormat {
        return this.format
    }
}

class TDayValue extends Table<DBConnection, 'TDayValue'> {
    id = this.primaryKey('id', 'int')
    onDate = this.column('on_date', 'localDate')
    constructor() {
        super('day_value')
    }
}
const tDayValue = new TDayValue()

// A day in winter and one in summer, as the library reads a localDate: 10:00 UTC of the day
const days = [
    { text: '2024-01-15', read: Date.UTC(2024, 0, 15, 10) },
    { text: '2024-07-15', read: Date.UTC(2024, 6, 15, 10) },
]

// Texts of a day another program may write: without the zeros of the month and the day, with spaces around it
const otherTexts = [
    { text: '2024-1-5', read: Date.UTC(2024, 0, 5, 10) },
    { text: '2024-7-5', read: Date.UTC(2024, 6, 5, 10) },
    { text: '2024-01-15 ', read: Date.UTC(2024, 0, 15, 10) },
    { text: ' 2024-07-15', read: Date.UTC(2024, 6, 15, 10) },
]

const mismatches: string[] = []
function check(what: string, read: Date, expected: number) {
    if (read.getTime() !== expected) {
        mismatches.push(`${what}: ${read.toISOString()} / ${new Date(expected).toISOString()}`)
    }
}

const connection = new DBConnection(driver.runner)

for (const format of formats) {
    connection.format = format
    for (const day of days) {
        driver.exec('delete from day_value')
        await connection
            .insertInto(tDayValue)
            .set({ id: 1, onDate: new Date(day.read) })
            .executeInsert()
        const written = await connection.selectFrom(tDayValue).selectOneColumn(tDayValue.onDate).executeSelectOne()
        check(`${format} ${day.text} written and read`, written, day.read)

        // The text of a day without time, as another program writes it
        driver.exec(`update day_value set on_date = '${day.text}'`)
        const text = await connection.selectFrom(tDayValue).selectOneColumn(tDayValue.onDate).executeSelectOne()
        check(`${format} ${day.text} read from its text`, text, day.read)
    }
    for (const other of otherTexts) {
        driver.exec(`update day_value set on_date = '${other.text}'`)
        const text = await connection.selectFrom(tDayValue).selectOneColumn(tDayValue.onDate).executeSelectOne()
        check(`${format} '${other.text}' read from its text`, text, other.read)
    }
}

process.stdout.write(JSON.stringify(mismatches))
