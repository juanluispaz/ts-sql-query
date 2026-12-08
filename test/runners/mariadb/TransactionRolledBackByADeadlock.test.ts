// MariaDB rolls back the whole transaction of a deadlock victim.

import mariadb, { type Connection, type Pool } from 'mariadb'
import { MariaDBQueryRunner, MariaDBPoolQueryRunner } from '#ts-sql-query/mariadb/mariadb'
import { isRealDbEnabled } from '../../lib/backends.js'
import { acquireRunnerTestDatabase } from '../../db/mariadb/runners.js'
import { describeDeadlockRollback } from '../lib/deadlockRollback.js'
import { ofDatabase } from '../../lib/ofDatabase.js'

for (const pool of [false, true]) {
    describeDeadlockRollback(pool ? 'MariaDBPoolQueryRunner' : 'MariaDBQueryRunner', isRealDbEnabled('mariadb', 'docker', 'newest', 'mariadb'), async () => {
        const db = await acquireRunnerTestDatabase()
        const config = { host: db.host, port: db.port, user: db.user, password: db.password, database: db.database }
        const native = pool ? mariadb.createPool({ ...config, connectionLimit: 2, minimumIdle: 0 }) : await mariadb.createConnection(config)
        const other = await mariadb.createConnection(config)
        return {
            runner: pool ? new MariaDBPoolQueryRunner(native as Pool) : new MariaDBQueryRunner(native as Connection),
            other: (sql) => other.query(sql),
            close: async () => {
                await other.end()
                await native.end()
                await db.release()
            },
        }
    })
}

describeDeadlockRollback(
    'BunSqlMySqlQueryRunner (MariaDB)',
    typeof globalThis.Bun !== 'undefined' && isRealDbEnabled('mariadb', 'docker', 'newest', 'bun_sql_mysql'),
    async () => {
        const { BunSqlMySqlQueryRunner } = await import('#ts-sql-query/mariadb/bun-sql')
        const { SQL } = await import('bun')
        const db = await acquireRunnerTestDatabase()
        const sql = new SQL({
            adapter: 'mysql',
            hostname: db.host,
            port: db.port,
            username: db.user,
            password: db.password,
            database: db.database,
            foundRows: true,
            max: 2,
        })
        const other = await mariadb.createConnection({ host: db.host, port: db.port, user: db.user, password: db.password, database: db.database })
        return {
            runner: ofDatabase(new BunSqlMySqlQueryRunner(sql), 'mariaDB'),
            other: (statement) => other.query(statement),
            close: async () => {
                await other.end()
                await sql.close()
                await db.release()
            },
        }
    },
)
