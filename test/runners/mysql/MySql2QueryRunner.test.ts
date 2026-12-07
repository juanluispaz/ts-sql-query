// MySql2QueryRunner over a single mysql2 connection.

import mysql2 from 'mysql2'
import { MySql2QueryRunner } from '#ts-sql-query/mysql/mysql2'
import { isRealDbEnabled } from '../../lib/backends.js'
import { acquireRunnerTestDatabase } from '../../db/mysql/runners.js'
import { mysqlDialect } from '../lib/dialects.js'
import { describeRunnerContract } from '../lib/runnerContract.js'

describeRunnerContract({
    label: 'MySql2QueryRunner',
    schemaScriptRejected: true,
    dialect: mysqlDialect,
    nativeExecute: (connection, sql) =>
        new Promise((resolve, reject) => connection.query(sql, (error: unknown, result: unknown) => (error ? reject(error) : resolve(result)))),
    runnerClass: MySql2QueryRunner,
    realEnabled: isRealDbEnabled('mysql', 'docker', 'newest', 'mysql2'),
    errorFields: ['code', 'errno', 'sqlState', 'sqlMessage'],
    async create(failure) {
        const db = await acquireRunnerTestDatabase(failure)
        const connection = mysql2.createConnection({ host: db.host, port: db.port, user: db.user, password: db.password, database: db.database })
        return {
            runner: new MySql2QueryRunner(connection),
            close: async () => {
                await new Promise<void>((resolve) => connection.end(() => resolve()))
                await db.release()
            },
        }
    },
})
