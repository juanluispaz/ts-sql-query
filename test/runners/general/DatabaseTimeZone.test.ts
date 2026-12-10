// The databaseTimeZone of a connection: a zone other than UTC is supported where the database completes the zone of a
// value without zone with its session for every date (PostgreSQL, Oracle); MariaDB and MySQL (convert_tz leaves the
// values before 1970 unconverted), SQL Server (AT TIME ZONE has only the zones of Windows, without their history) and
// SQLite reject it at the first query, before anything is sent. The SQL Oracle receives outside UTC, and the same
// queries in UTC, unchanged.

import { describe, expect, test } from '../../lib/testRunner.js'
import { MariaDBConnection } from '#ts-sql-query/mariadb'
import { MySqlConnection } from '#ts-sql-query/mysql'
import { OracleConnection, OracleDateAsTimestampTypeAdapter } from '#ts-sql-query/oracle'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { SqlServerConnection } from '#ts-sql-query/sqlserver'
import { SqliteConnection } from '#ts-sql-query/sqlite'
import { MockQueryRunner, Table } from '#ts-sql-query'
import { reasonOf } from '../lib/runnerContract.js'
import { ofDatabase } from '../../lib/ofDatabase.js'

class MariaDBMadrid extends MariaDBConnection<'MariaDBMadrid'> {
    protected override databaseTimeZone = 'Europe/Madrid'
}
class MySqlMadrid extends MySqlConnection<'MySqlMadrid'> {
    protected override databaseTimeZone = 'Europe/Madrid'
}
class SqlServerMadrid extends SqlServerConnection<'SqlServerMadrid'> {
    protected override databaseTimeZone = 'Europe/Madrid'
}
class SqliteMadrid extends SqliteConnection<'SqliteMadrid'> {
    protected override databaseTimeZone = 'Europe/Madrid'
}
class PostgreSqlMadrid extends PostgreSqlConnection<'PostgreSqlMadrid'> {
    protected override databaseTimeZone = 'Europe/Madrid'
}
class PostgreSqlEtcUtc extends PostgreSqlConnection<'PostgreSqlEtcUtc'> {
    protected override databaseTimeZone = 'Etc/UTC'
}
class OracleOfZone extends OracleConnection<'OracleOfZone'> {
    constructor(databaseTimeZone: string) {
        super(ofDatabase(new MockQueryRunner(() => 1), 'oracle'))
        this.databaseTimeZone = databaseTimeZone
    }
}
class TOracleMoment extends Table<OracleOfZone, 'TOracleMoment'> {
    id = this.primaryKey('id', 'int')
    ts = this.optionalColumn('ts', 'localDateTime')
    dx = this.optionalColumn('dx', 'localDateTime', new OracleDateAsTimestampTypeAdapter())
    t = this.optionalColumn('t', 'localTime')
    constructor() {
        super('moment')
    }
}
class TPostgreSqlMoment extends Table<PostgreSqlMadrid, 'TPostgreSqlMoment'> {
    id = this.primaryKey('id', 'int')
    ts = this.optionalColumn('ts', 'localDateTime')
    tstz = this.optionalColumn('tstz', 'localDateTime')
    t = this.optionalColumn('t', 'localTime')
    constructor() {
        super('moment')
    }
}
class PostgreSqlBadReferenceDate extends PostgreSqlConnection<'PostgreSqlBadReferenceDate'> {
    protected override databaseTimeZone = 'Europe/Madrid'
    protected override dateToConvertTimesBetweenZones = 'yesterday'
}

async function outcomeOf(execute: () => Promise<unknown>): Promise<string> {
    try {
        await execute()
        return 'executed'
    } catch (error) {
        return 'rejected: ' + reasonOf(error)
    }
}

describe('The databaseTimeZone of the connection', () => {
    test('a-zone-other-than-utc-is-rejected-where-the-database-cant-complete-it', async () => {
        const sent: string[] = []
        const runner = (database: 'mariaDB' | 'mySql' | 'sqlServer' | 'sqlite') =>
            ofDatabase(
                new MockQueryRunner((_type, query) => {
                    sent.push(query)
                    return 1
                }, {}),
                database,
            )
        const mariaDB = new MariaDBMadrid(runner('mariaDB'))
        const mySql = new MySqlMadrid(runner('mySql'))
        const sqlServer = new SqlServerMadrid(runner('sqlServer'))
        const sqlite = new SqliteMadrid(runner('sqlite'))
        expect(await outcomeOf(() => mariaDB.selectFromNoTable().selectOneColumn(mariaDB.const(1, 'int')).executeSelectOne())).toBe(
            'rejected: INVALID_CONFIGURATION',
        )
        expect(await outcomeOf(() => mySql.selectFromNoTable().selectOneColumn(mySql.const(1, 'int')).executeSelectOne())).toBe(
            'rejected: INVALID_CONFIGURATION',
        )
        expect(await outcomeOf(() => sqlServer.selectFromNoTable().selectOneColumn(sqlServer.const(1, 'int')).executeSelectOne())).toBe(
            'rejected: INVALID_CONFIGURATION',
        )
        expect(await outcomeOf(() => sqlite.selectFromNoTable().selectOneColumn(sqlite.const(1, 'int')).executeSelectOne())).toBe(
            'rejected: INVALID_CONFIGURATION',
        )
        expect(sent).toEqual([])
    })

    test('a-zone-other-than-utc-is-accepted-on-postgresql-and-oracle-and-a-name-of-utc-everywhere', async () => {
        const madrid = new PostgreSqlMadrid(ofDatabase(new MockQueryRunner(() => 1), 'postgreSql'))
        const etcUtc = new PostgreSqlEtcUtc(ofDatabase(new MockQueryRunner(() => 1), 'postgreSql'))
        const oracle = new OracleOfZone('Europe/Madrid')
        expect(await outcomeOf(() => madrid.selectFromNoTable().selectOneColumn(madrid.const(1, 'int')).executeSelectOne())).toBe('executed')
        expect(await outcomeOf(() => oracle.selectFromNoTable().selectOneColumn(oracle.const(1, 'int')).executeSelectOne())).toBe('executed')
        expect(await outcomeOf(() => etcUtc.selectFromNoTable().selectOneColumn(etcUtc.const(1, 'int')).executeSelectOne())).toBe('executed')
    })

    test('a-date-to-convert-times-between-zones-that-is-neither-a-date-nor-today-is-rejected', async () => {
        const conn = new PostgreSqlBadReferenceDate(ofDatabase(new MockQueryRunner(() => 1), 'postgreSql'))
        expect(await outcomeOf(() => conn.selectFromNoTable().selectOneColumn(conn.const(1, 'int')).executeSelectOne())).toBe('rejected: INVALID_CONFIGURATION')
    })

    test('postgresql-outside-utc-reads-the-instant-of-a-value-with-parentheses-only-where-its-node-needs-them', () => {
        // A column and a call need none, an operation does; a parameter is already sent as a timestamptz and is read
        // back as it is sent, without a second cast
        const value = new Date('2024-01-14T09:15:30.123Z')
        const conn = new PostgreSqlMadrid(ofDatabase(new MockQueryRunner(() => []), 'postgreSql'))
        const tMoment = new TPostgreSqlMoment()
        const query = conn
            .selectFrom(tMoment)
            .select({
                ts: tMoment.ts,
                t: tMoment.t,
                sent: conn.const(value, 'localDateTime'),
                either: tMoment.tstz.valueWhenNull(tMoment.ts),
                later: conn.fragmentWithType('localDateTime', 'optional').sql`${tMoment.ts} + interval '1 hour'`,
                arr: conn.aggregateAsArrayOfOneColumn(tMoment.ts),
                sentArr: conn.aggregateAsArrayOfOneColumn(conn.const(value, 'localDateTime')),
            })
            .groupBy('ts', 't', 'sent', 'either')
            .query()
        expect(query).toBe(
            "select ts::timestamptz as ts, (date '1972-01-01' + t)::timestamptz as t, $1::timestamptz as sent, " +
                "coalesce(tstz, ts)::timestamptz as either, (ts + interval '1 hour')::timestamptz as later, " +
                '(json_agg(ts::timestamptz::text))::text as arr, (json_agg($2::timestamptz::text))::text as "sentArr" ' +
                'from moment group by ts, t, $1::timestamptz, coalesce(tstz, ts)',
        )
    })

    test('oracle-outside-utc-casts-a-compared-value-to-the-type-of-the-column-and-reads-the-instant', () => {
        const value = new Date('2024-01-14T09:15:30.123Z')
        const whole = new Date('2024-01-14T09:15:30.000Z')
        const sqlOf = (conn: OracleOfZone) => {
            const tMoment = new TOracleMoment()
            return [
                conn.insertInto(tMoment).set({ id: 1, ts: value, dx: whole, t: value }).query(),
                conn.update(tMoment).set({ ts: value }).where(tMoment.id.equals(1)).query(),
                conn
                    .selectFrom(tMoment)
                    .where(tMoment.ts.equals(value))
                    .where(tMoment.dx.equals(whole))
                    .where(tMoment.dx.lessThan(value))
                    .where(tMoment.t.equals(value))
                    .select({
                        ts: tMoment.ts,
                        t: tMoment.t,
                        hours: tMoment.ts.getHours(),
                        time: tMoment.ts.getTime(),
                        dxHours: tMoment.dx.getHours(),
                        arr: conn.aggregateAsArrayOfOneColumn(tMoment.ts),
                    })
                    .query(),
                conn.insertInto(tMoment).set({ id: 1, ts: value, t: value }).returning({ ts: tMoment.ts, t: tMoment.t }).query(),
            ]
        }
        expect(sqlOf(new OracleOfZone('Europe/Madrid'))).toEqual([
            "insert into moment (id, ts, dx, t) values (:0, :1, :2, timestamp '1972-01-01 00:00:00' + (cast(:3 as timestamp) - trunc(cast(:3 as timestamp))))",
            'update moment set ts = :0 where id = :1',
            'select cast(ts as timestamp with time zone) as "ts", cast(timestamp \'1972-01-01 00:00:00\' + (t - trunc(t)) as timestamp with time zone) as "t", ' +
                'extract(hour from sys_extract_utc(cast(ts as timestamp with time zone))) as "hours", ' +
                "(trunc(sys_extract_utc(cast(ts as timestamp with time zone))) - date '1970-01-01') * 86400000 + to_number(to_char(sys_extract_utc(cast(ts as timestamp with time zone)), 'SSSSSFF3')) as \"time\", " +
                'extract(hour from sys_extract_utc(cast(dx as timestamp with time zone))) as "dxHours", ' +
                'json_arrayagg(cast(ts as timestamp with time zone)) as "arr" ' +
                "from moment where ts = cast(:0 as timestamp) and dx = cast(:1 as date) and dx < cast(:2 as timestamp) and t = timestamp '1972-01-01 00:00:00' + (cast(:3 as timestamp) - trunc(cast(:3 as timestamp)))",
            "insert into moment (id, ts, t) values (:0, :1, timestamp '1972-01-01 00:00:00' + (cast(:2 as timestamp) - trunc(cast(:2 as timestamp)))) returning cast(ts as timestamp with time zone), cast(timestamp '1972-01-01 00:00:00' + (t - trunc(t)) as timestamp with time zone) into :3, :4",
        ])
        expect(sqlOf(new OracleOfZone('UTC'))).toEqual([
            'insert into moment (id, ts, dx, t) values (:0, :1, :2, :3)',
            'update moment set ts = :0 where id = :1',
            'select ts as "ts", t as "t", extract(hour from ts) as "hours", ' +
                "(trunc(timestamp '1970-01-01 00:00:00' + (ts - timestamp '1970-01-01 00:00:00')) - date '1970-01-01') * 86400000 + to_number(to_char(timestamp '1970-01-01 00:00:00' + (ts - timestamp '1970-01-01 00:00:00'), 'SSSSSFF3')) as \"time\", " +
                'extract(hour from cast(dx as timestamp)) as "dxHours", json_arrayagg(ts) as "arr" ' +
                'from moment where ts = :0 and dx = :1 and dx < :2 and t = :3',
            'insert into moment (id, ts, t) values (:0, :1, :2) returning ts, t into :3, :4',
        ])
    })
})
