// MySql2PoolQueryRunner over a mysql2 pool.

import { mysql2Authentication } from '../../lib/mysql2Authentication.js'
import mysql2 from 'mysql2'
import { MySql2PoolQueryRunner } from '#ts-sql-query/mysql/mysql2'
import { isRealDbEnabled } from '../../lib/backends.js'
import { acquireRunnerTestDatabase } from '../../db/mysql/runners.js'
import { mysqlDialect } from '../lib/dialects.js'
import { describeRunnerContract } from '../lib/runnerContract.js'

describeRunnerContract({
    label: 'MySql2PoolQueryRunner',
    severalStatements: 'refused by the driver',
    schemaScriptRejected: true,
    pool: true,
    dialect: mysqlDialect,
    nativeExecute: (connection, sql) =>
        new Promise((resolve, reject) => connection.query(sql, (error: unknown, result: unknown) => (error ? reject(error) : resolve(result)))),
    realEnabled: isRealDbEnabled('mysql', 'docker', 'newest', 'mysql2'),
    errorFields: ['code', 'errno', 'sqlState', 'sqlMessage'],
    async create(failure) {
        const db = await acquireRunnerTestDatabase(failure)
        const pool = mysql2.createPool({
            ...mysql2Authentication,
            host: db.host,
            port: db.port,
            user: db.user,
            password: db.password,
            database: db.database,
            connectionLimit: 2,
        })
        return {
            runner: new MySql2PoolQueryRunner(pool),
            close: async () => {
                await new Promise<void>((resolve) => pool.end(() => resolve()))
                await db.release()
            },
        }
    },
})
