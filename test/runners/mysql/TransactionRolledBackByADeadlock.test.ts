// MySQL rolls back the whole transaction of a deadlock victim.

import { mysql2Authentication } from '../../lib/mysql2Authentication.js'
import mysql2 from 'mysql2'
import mysql2Promise from 'mysql2/promise'
import { MySql2QueryRunner, MySql2PoolQueryRunner } from '#ts-sql-query/mysql/mysql2'
import { isRealDbEnabled } from '../../lib/backends.js'
import { acquireRunnerTestDatabase } from '../../db/mysql/runners.js'
import { describeDeadlockRollback } from '../lib/deadlockRollback.js'

for (const pool of [false, true]) {
    describeDeadlockRollback(pool ? 'MySql2PoolQueryRunner' : 'MySql2QueryRunner', isRealDbEnabled('mysql', 'docker', 'newest', 'mysql2'), async () => {
        const db = await acquireRunnerTestDatabase()
        const config = { ...mysql2Authentication, host: db.host, port: db.port, user: db.user, password: db.password, database: db.database }
        const native = pool ? mysql2.createPool({ ...config, connectionLimit: 2 }) : mysql2.createConnection(config)
        const other = await mysql2Promise.createConnection(config)
        return {
            runner: pool ? new MySql2PoolQueryRunner(native as mysql2.Pool) : new MySql2QueryRunner(native as mysql2.Connection),
            other: async (sql) => (await other.query(sql))[0],
            close: async () => {
                await other.end()
                await new Promise<void>((resolve) => native.end(() => resolve()))
                await db.release()
            },
        }
    })
}

describeDeadlockRollback(
    'BunSqlMySqlQueryRunner (MySQL)',
    typeof globalThis.Bun !== 'undefined' && isRealDbEnabled('mysql', 'docker', 'newest', 'bun_sql_mysql'),
    async () => {
        const { BunSqlMySqlQueryRunner } = await import('#ts-sql-query/mysql/bun-sql')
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
            allowPublicKeyRetrieval: true,
            max: 2,
        })
        const other = await mysql2Promise.createConnection({
            ...mysql2Authentication,
            host: db.host,
            port: db.port,
            user: db.user,
            password: db.password,
            database: db.database,
        })
        return {
            runner: new BunSqlMySqlQueryRunner(sql),
            other: async (statement) => (await other.query(statement))[0],
            close: async () => {
                await other.end()
                await sql.close()
                await db.release()
            },
        }
    },
)
