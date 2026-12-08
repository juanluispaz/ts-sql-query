// The PostgreSQL runners receive the values as the library reads them, whatever the driver was configured with: what
// they set on every query (pg's types, PGlite's parsers) wins over the parsers of the user for the types the library
// reads as dates, the other parsers of the user still apply, and what can't be set per query is rejected when the
// runner is created (pg's binary mode, a postgres.js transform of the results, a session put in a zone other than the
// zone of the database, taken as UTC).

import { fileURLToPath } from 'node:url'
import pg from 'pg'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, test } from '../../lib/testRunner.js'
import { PgQueryRunner, PgPoolQueryRunner } from '#ts-sql-query/postgresql/pg'
import { PostgresQueryRunner } from '#ts-sql-query/postgresql/postgres'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { PgLiteQueryRunner } from '#ts-sql-query/postgresql/pglite'
import { isRealDbEnabled } from '../../lib/backends.js'
import { acquireRunnerTestDatabase } from '../../db/postgres/runners.js'
import { reasonOf } from '../lib/runnerContract.js'
import { resultOfOwnProcess } from '../../lib/ownProcess.js'
import { Table, TsSqlProcessingError, type QueryRunner } from '#ts-sql-query'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'

const ownProcess = (script: string): string => fileURLToPath(new URL('./ownProcess/' + script, import.meta.url))

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
    try {
        await promise
    } catch (e) {
        return e
    }
    throw new Error('Expected the promise to be rejected')
}

function errorOf(fn: () => unknown): unknown {
    try {
        fn()
    } catch (e) {
        return e
    }
    throw new Error('Expected the call to throw')
}

const SQL =
    "select '2024-01-14'::date as d, '2024-01-14 09:15:30.123'::timestamp as ts, '0099-01-14 09:15:30'::timestamp as y99, '2024-01-14 18:15:30.123+09'::timestamptz as tstz, '09:15:30.123'::time as t, 42::int8 as i8"
const EXPECTED_DATES = {
    d: new Date(Date.UTC(2024, 0, 14)),
    ts: new Date(Date.UTC(2024, 0, 14, 9, 15, 30, 123)),
    y99: new Date('0099-01-14T09:15:30.000Z'),
    tstz: new Date(Date.UTC(2024, 0, 14, 9, 15, 30, 123)),
    t: '09:15:30.123',
}

describe('PostgreSQL runners: the configuration of the driver', () => {
    test('pg-in-binary-mode-is-rejected', () => {
        // pg reads binary from the configuration of a client or a pool, which its typing doesn't declare
        const uri = 'postgres://user:pwd@127.0.0.1:1/db'
        const binary = { connectionString: uri, binary: true }
        const text = { connectionString: uri, binary: false }
        expect(reasonOf(errorOf(() => new PgQueryRunner(new pg.Client(binary))))).toBe('INVALID_CONFIGURATION')
        expect(reasonOf(errorOf(() => new PgPoolQueryRunner(new pg.Pool(binary))))).toBe('INVALID_CONFIGURATION')
        expect(new PgQueryRunner(new pg.Client(text)).database).toBe('postgreSql')
        expect(new PgPoolQueryRunner(new pg.Pool()).database).toBe('postgreSql')
    })

    test('a-postgres-js-transform-of-the-results-is-rejected', async () => {
        const uri = 'postgres://user:pwd@127.0.0.1:1/db'
        const rejected = [
            postgres(uri, { transform: postgres.camel }),
            postgres(uri, { transform: postgres.toCamel }),
            postgres(uri, { transform: { value: { from: (value: unknown) => value } } }),
            postgres(uri, { transform: { row: { from: (row: any) => row } } }),
        ]
        const accepted = [
            postgres(uri),
            postgres(uri, { transform: { undefined: null } }),
            postgres(uri, { transform: postgres.fromCamel }),
            // In UTC (the suite runs in UTC), infer reads a timestamp right
            postgres(uri, { infer: true }),
        ]
        for (const sql of rejected) {
            expect(reasonOf(errorOf(() => new PostgresQueryRunner(sql)))).toBe('INVALID_CONFIGURATION')
        }
        for (const sql of accepted) {
            expect(new PostgresQueryRunner(sql).database).toBe('postgreSql')
        }
        await Promise.all([...rejected, ...accepted].map((sql) => sql.end()))
    })

    test('a-session-in-another-zone-than-the-database-is-rejected', async () => {
        // The database is taken as UTC: a session the configuration puts in another zone is rejected, one it leaves
        // unset (in the zone of the database) or puts in UTC is accepted
        const uri = 'postgres://user:pwd@127.0.0.1:1/db'
        const madrid = '-c TimeZone=Europe/Madrid'
        const rejectedPg = [
            { connectionString: uri, options: madrid },
            { connectionString: uri, options: '-c statement_timeout=30s --timezone=Europe/Madrid' },
            { connectionString: uri + '?options=' + encodeURIComponent(madrid) },
            { connectionString: uri, options: '-c TimeZone=UTC -c timezone=Europe/Madrid' },
        ]
        const acceptedPg = [
            { connectionString: uri },
            { connectionString: uri, options: '-c TimeZone=UTC' },
            { connectionString: uri, options: '-c TimeZone=Etc/UTC' },
            { connectionString: uri, options: '-c TimeZone=+00:00' },
            { connectionString: uri, options: '-c statement_timeout=30s' },
            { connectionString: uri, options: '-c TimeZone=Europe/Madrid -c TimeZone=UTC' },
        ]
        // Rejected at the first query, which carries the databaseTimeZone of the connection (UTC without one), before
        // anything reaches pg
        for (const config of rejectedPg) {
            expect(
                reasonOf(
                    await rejectionOf(new PgQueryRunner(new pg.Client(config)).executeQuery('selectManyRows', 'select 1', [], queryContextWithoutConnection())),
                ),
            ).toBe('INVALID_CONFIGURATION')
        }
        for (const config of acceptedPg) {
            expect(new PgQueryRunner(new pg.Client(config)).database).toBe('postgreSql')
        }
        // PGOPTIONS, which pg reads when the client is created, set in the environment of a process of its own: never
        // changed in the process of the tests
        expect(resultOfOwnProcess(ownProcess('pgOptionsSession.ts'), { env: { PGOPTIONS: madrid } })).toEqual({ reason: 'INVALID_CONFIGURATION' })

        const rejected = [
            postgres(uri, { connection: { TimeZone: 'Europe/Madrid' } }),
            postgres(uri, { connection: { timezone: 'Europe/Madrid' } }),
            postgres(uri, { connection: { options: madrid } }),
            postgres(uri + '?TimeZone=Europe%2FMadrid'),
        ]
        const accepted = [
            postgres(uri, { connection: { TimeZone: 'UTC' } }),
            postgres(uri, { connection: { application_name: 'app' } }),
            postgres(uri + '?TimeZone=UTC'),
        ]
        for (const sql of rejected) {
            expect(
                reasonOf(await rejectionOf(new PostgresQueryRunner(sql).executeQuery('selectManyRows', 'select 1', [], queryContextWithoutConnection()))),
            ).toBe('INVALID_CONFIGURATION')
        }
        for (const sql of accepted) {
            expect(new PostgresQueryRunner(sql).database).toBe('postgreSql')
        }
        await Promise.all([...rejected, ...accepted].map((sql) => sql.end()))
    })
})

class MadridConnection extends PostgreSqlConnection<'MadridConnection'> {
    protected override databaseTimeZone = 'Europe/Madrid'
}
class THandMoment extends Table<MadridConnection, 'THandMoment'> {
    id = this.primaryKey('id', 'int')
    ts = this.optionalColumn('ts', 'localDateTime')
    constructor() {
        super('hand_moment')
    }
}
const tHandMoment = new THandMoment()

/**
 * A localDateTime of SQL written by hand with the context of a connection of a database in Europe/Madrid, the session in
 * that zone (a runner of one connection, which keeps the temporary table): sent as in a query of the library, stored as
 * the wall clock of Madrid of its instant, and found by the library and by SQL written by hand
 */
async function handLocalDateTimeRoundTrip(runner: QueryRunner) {
    const winter = new Date('2024-01-14T09:15:30.123Z')
    const connection = new MadridConnection(runner)
    await runner.executeQuery(
        'executeDatabaseSchemaModification',
        'create temporary table hand_moment (id int primary key, ts timestamp(3))',
        [],
        connection.createQueryContext(),
    )
    const insertContext = connection.createQueryContext()
    const insertParams: unknown[] = []
    const insert =
        'insert into hand_moment (id, ts) values (' +
        runner.addParam(insertParams, 1, 'int', insertContext) +
        ', ' +
        runner.addParam(insertParams, winter, 'localDateTime', insertContext) +
        ')'
    await runner.executeQuery('insert', insert, insertParams, insertContext)
    await connection.insertInto(tHandMoment).set({ id: 2, ts: winter }).executeInsert()
    const stored = await runner.executeQuery('selectManyRows', 'select id, ts::text as ts from hand_moment order by id', [], connection.createQueryContext())
    const read = await connection.selectFrom(tHandMoment).where(tHandMoment.id.equals(1)).selectOneColumn(tHandMoment.ts).executeSelectOne()
    const whereContext = connection.createQueryContext()
    const whereParams: unknown[] = []
    const id = runner.addResultColumn('id', 'int', whereContext)
    const where = 'select id as ' + id + ' from hand_moment where ts = ' + runner.addParam(whereParams, winter, 'localDateTime', whereContext) + ' order by id'
    const found = await runner.executeQuery('selectManyRows', where, whereParams, whereContext)
    return { insert, stored, read: read?.toISOString(), where, found }
}

describe.skipIf(!isRealDbEnabled('postgres', 'docker', 'newest', 'pg'))('pg: the zone of the session', () => {
    let db: Awaited<ReturnType<typeof acquireRunnerTestDatabase>> | undefined
    beforeAll(async () => {
        db = await acquireRunnerTestDatabase()
    }, 300_000)
    afterAll(async () => {
        await db?.release()
    }, 300_000)

    test('a-pool-whose-connection-string-puts-the-session-in-another-zone-is-rejected-at-its-first-query', async () => {
        // The options of the connection string reach only the clients of the pool: the first query is rejected, and
        // the client goes back to the pool
        const uri = db!.uri + (db!.uri.includes('?') ? '&' : '?') + 'options=' + encodeURIComponent('-c TimeZone=Europe/Madrid')
        const pool = new pg.Pool({ connectionString: uri, max: 1 })
        try {
            // The setting is real: the session of this pool is in Europe/Madrid, and the current date and time of the
            // database come in it, not in the zone of the database (UTC)
            const raw = (await pool.query("select current_setting('TimeZone') as tz, extract(timezone from now()) <> 0 as moved")).rows[0]
            expect(raw).toEqual({ tz: 'Europe/Madrid', moved: true })
            const runner = new PgPoolQueryRunner(pool)
            let error: unknown
            try {
                await runner.executeQuery('selectOneRow', 'select localtimestamp as ts', [], queryContextWithoutConnection())
            } catch (e) {
                error = e
            }
            expect(reasonOf(error)).toBe('INVALID_CONFIGURATION')
            // With max: 1, a query of the pool works only if the client was given back
            expect((await pool.query('select 1 as one')).rows[0]).toEqual({ one: 1 })
        } finally {
            await pool.end()
        }
    })

    test('a-transaction-of-a-session-in-the-zone-of-the-database-begins-and-commits', async () => {
        // A session put in the zone the connection declares (databaseTimeZone) is accepted for each statement of the
        // transaction too: the begin, the commit and the rollback read the zone of the database in the context of the
        // query, as the queries do
        const uri = db!.uri + (db!.uri.includes('?') ? '&' : '?') + 'options=' + encodeURIComponent('-c TimeZone=Europe/Madrid')
        const pool = new pg.Pool({ connectionString: uri, max: 1 })
        class MadridConnection extends PostgreSqlConnection<'MadridConnection'> {
            protected override databaseTimeZone = 'Europe/Madrid'
        }
        try {
            const connection = new MadridConnection(new PgPoolQueryRunner(pool))
            const one = connection.selectFromNoTable().select({ one: connection.const(1, 'int') })
            expect(await connection.transaction(() => one.executeSelectOne())).toEqual({ one: 1 })
            const failure = new Error('rolled back')
            expect(
                await rejectionOf(
                    connection.transaction(async () => {
                        await one.executeSelectOne()
                        throw failure
                    }),
                ),
            ).toBe(failure)
            await connection.beginTransaction()
            expect(await one.executeSelectOne()).toEqual({ one: 1 })
            await connection.commit()
        } finally {
            await pool.end()
        }
    })

    test('sql-written-by-hand-of-a-session-in-the-zone-of-the-database', async () => {
        // The same session, accepted for a query the library builds and for SQL written by hand with the context of the
        // connection, which carries its zone; an empty context, without the connection, is checked against a database in UTC
        const uri = db!.uri + (db!.uri.includes('?') ? '&' : '?') + 'options=' + encodeURIComponent('-c TimeZone=Europe/Madrid')
        const pool = new pg.Pool({ connectionString: uri, max: 1 })
        class MadridConnection extends PostgreSqlConnection<'MadridConnection'> {
            protected override databaseTimeZone = 'Europe/Madrid'
        }
        try {
            const connection = new MadridConnection(new PgPoolQueryRunner(pool))
            expect(
                await connection
                    .selectFromNoTable()
                    .select({ one: connection.const(1, 'int') })
                    .executeSelectOne(),
            ).toEqual({ one: 1 })
            const sql = "select current_setting('TimeZone') as tz"
            expect(await connection.queryRunner.executeQuery('selectOneRow', sql, [], connection.createQueryContext())).toEqual({ tz: 'Europe/Madrid' })
            const error = await rejectionOf(connection.queryRunner.executeQuery('selectOneRow', sql, [], queryContextWithoutConnection()))
            expect(error instanceof TsSqlProcessingError && error.errorReason).toEqual({
                reason: 'INVALID_CONFIGURATION',
                name: 'options',
                value: '-c TimeZone=Europe/Madrid',
            })
        } finally {
            await pool.end()
        }
    })
    test('a-local-date-time-of-sql-written-by-hand-is-sent-as-in-a-query-of-the-library', async () => {
        const uri = db!.uri + (db!.uri.includes('?') ? '&' : '?') + 'options=' + encodeURIComponent('-c TimeZone=Europe/Madrid')
        const pool = new pg.Pool({ connectionString: uri, max: 1 })
        try {
            expect(await handLocalDateTimeRoundTrip(new PgPoolQueryRunner(pool))).toEqual({
                insert: 'insert into hand_moment (id, ts) values ($1, $2::timestamptz)',
                stored: [
                    { id: 1, ts: '2024-01-14 10:15:30.123' },
                    { id: 2, ts: '2024-01-14 10:15:30.123' },
                ],
                read: '2024-01-14T09:15:30.123Z',
                where: 'select id as id from hand_moment where ts = $1::timestamptz order by id',
                found: [{ id: 1 }, { id: 2 }],
            })
        } finally {
            await pool.end()
        }
    })
})

describe.skipIf(!isRealDbEnabled('postgres', 'docker', 'newest', 'postgres'))('postgres.js: the zone of the session', () => {
    let db: Awaited<ReturnType<typeof acquireRunnerTestDatabase>> | undefined
    beforeAll(async () => {
        db = await acquireRunnerTestDatabase()
    }, 300_000)
    afterAll(async () => {
        await db?.release()
    }, 300_000)

    test('sql-written-by-hand-of-a-session-in-the-zone-of-the-database', async () => {
        // A session in the zone the connection declares: SQL written by hand with the context of the connection is
        // accepted; an empty context, without the connection, is checked against a database in UTC
        const sql = postgres(db!.uri, { connection: { TimeZone: 'Europe/Madrid' }, max: 1 })
        class MadridConnection extends PostgreSqlConnection<'MadridConnection'> {
            protected override databaseTimeZone = 'Europe/Madrid'
        }
        try {
            const connection = new MadridConnection(new PostgresQueryRunner(sql))
            const query = "select current_setting('TimeZone') as tz"
            expect(await connection.queryRunner.executeQuery('selectOneRow', query, [], connection.createQueryContext())).toEqual({ tz: 'Europe/Madrid' })
            expect(reasonOf(await rejectionOf(connection.queryRunner.executeQuery('selectOneRow', query, [], queryContextWithoutConnection())))).toBe(
                'INVALID_CONFIGURATION',
            )
        } finally {
            await sql.end()
        }
    })

    test('a-local-date-time-of-sql-written-by-hand-is-sent-as-in-a-query-of-the-library', async () => {
        const sql = postgres(db!.uri, { connection: { TimeZone: 'Europe/Madrid' }, max: 1 })
        try {
            expect(await handLocalDateTimeRoundTrip(new PostgresQueryRunner(sql))).toEqual({
                insert: 'insert into hand_moment (id, ts) values ($1, $2)',
                stored: [
                    { id: 1, ts: '2024-01-14 10:15:30.123' },
                    { id: 2, ts: '2024-01-14 10:15:30.123' },
                ],
                read: '2024-01-14T09:15:30.123Z',
                where: 'select id as id from hand_moment where ts = $1 order by id',
                found: [{ id: 1 }, { id: 2 }],
            })
        } finally {
            await sql.end()
        }
    })

    test('a-setting-postgres-js-does-not-send-leaves-the-session-in-the-zone-of-the-database', async () => {
        // postgres.js sends a setting of the session only when its value isn't falsy: an empty zone leaves
        // the session as the database has it, and the runner accepts it
        for (const connection of [{ timezone: '' }, { TimeZone: '' }, { options: '' }]) {
            const sql = postgres(db!.uri, { connection, max: 1 })
            try {
                const row = await new PostgresQueryRunner(sql).executeQuery(
                    'selectOneRow',
                    "select current_setting('TimeZone') as tz",
                    [],
                    queryContextWithoutConnection(),
                )
                expect({ connection, row }).toEqual({ connection, row: { tz: 'UTC' } })
            } finally {
                await sql.end()
            }
        }
    })
})

describe.skipIf(!isRealDbEnabled('postgres', 'docker', 'newest', 'pg'))('pg: a client in binary mode given by a pool', () => {
    let db: Awaited<ReturnType<typeof acquireRunnerTestDatabase>> | undefined
    beforeAll(async () => {
        db = await acquireRunnerTestDatabase()
    }, 300_000)
    afterAll(async () => {
        await db?.release()
    }, 300_000)

    test('a-client-in-binary-mode-a-pool-gives-is-rejected-and-given-back', () => {
        // pg.defaults.binary reaches only the clients the pool creates: the pool is accepted, its first query is
        // rejected, and the client goes back to the pool. A pool created with binary: true is rejected when the runner
        // is created, so the global setting of pg is the case: it is set in a process of its own, never in the
        // process of the tests
        expect(resultOfOwnProcess(ownProcess('pgDefaultsBinary.ts'), { args: [db!.uri] })).toEqual({ reason: 'INVALID_CONFIGURATION', afterwards: { one: 1 } })
    }, 60_000)
})

describe.skipIf(!isRealDbEnabled('postgres', 'docker', 'newest', 'pg'))('pg: the parsers of the user', () => {
    let db: Awaited<ReturnType<typeof acquireRunnerTestDatabase>> | undefined
    beforeAll(async () => {
        db = await acquireRunnerTestDatabase()
    }, 300_000)
    afterAll(async () => {
        await db?.release()
    }, 300_000)

    test('a-date-and-a-timestamp-are-read-as-utc-and-the-other-parsers-of-the-client-apply', async () => {
        const client = new pg.Client({ connectionString: db!.uri })
        await client.connect()
        try {
            client.setTypeParser(1082, () => 'USER DATE')
            client.setTypeParser(1114, () => 'USER TIMESTAMP')
            client.setTypeParser(20, (value: string) => BigInt(value))
            const row = await new PgQueryRunner(client).executeQuery('selectOneRow', SQL, [], queryContextWithoutConnection())
            expect(row).toEqual({ ...EXPECTED_DATES, i8: 42n })
            // The client keeps its parsers for its own queries
            expect((await client.query(SQL)).rows[0].ts).toBe('USER TIMESTAMP')
        } finally {
            await client.end()
        }
    })

    test('the-types-of-the-pool-apply-to-the-other-types', async () => {
        const types = {
            getTypeParser: (oid: number, format?: any): any =>
                oid === 1114 ? () => 'USER TIMESTAMP' : oid === 20 ? (value: string) => BigInt(value) : pg.types.getTypeParser(oid, format),
        }
        const pool = new pg.Pool({ connectionString: db!.uri, max: 1, types })
        try {
            const row = await new PgPoolQueryRunner(pool).executeQuery('selectOneRow', SQL, [], queryContextWithoutConnection())
            expect(row).toEqual({ ...EXPECTED_DATES, i8: 42n })
        } finally {
            await pool.end()
        }
    })
})

describe.skipIf(!isRealDbEnabled('postgres', 'wasm', 'newest', 'pglite'))('PGlite: the parsers of the database', () => {
    test('a-date-a-time-and-a-timestamp-are-read-as-the-library-reads-them-and-the-other-parsers-apply', async () => {
        const { PGlite } = await import('@electric-sql/pglite')
        const db = await PGlite.create('memory://', {
            parsers: { 1082: () => 'USER DATE', 1083: () => 'USER TIME', 1114: () => 'USER TIMESTAMP', 20: (value: string) => 'USER INT8 ' + value },
        })
        try {
            const expected = { ...EXPECTED_DATES, i8: 'USER INT8 42' }
            expect(await new PgLiteQueryRunner(db).executeQuery('selectOneRow', SQL, [], queryContextWithoutConnection())).toEqual(expected)
            // Also on the transaction PGlite gives, which takes the same options
            expect(await db.transaction((tx) => new PgLiteQueryRunner(tx).executeQuery('selectOneRow', SQL, [], queryContextWithoutConnection()))).toEqual(
                expected,
            )
            // The database keeps its parsers for its own queries
            expect((await db.query<{ ts: unknown }>(SQL)).rows[0]!.ts).toBe('USER TIMESTAMP')
        } finally {
            await db.close()
        }
    })
})
