// MySql2QueryRunner over a single mysql2 connection.

import { mysql2Authentication } from '../../lib/mysql2Authentication.js'
import mysql2 from 'mysql2'
import { MySql2QueryRunner } from '#ts-sql-query/mysql/mysql2'
import { isRealDbEnabled } from '../../lib/backends.js'
import { acquireRunnerTestDatabase } from '../../db/mysql/runners.js'
import { mysqlDialect } from '../lib/dialects.js'
import { describeRunnerContract } from '../lib/runnerContract.js'
import { describeSeveralStatements } from '../lib/severalStatements.js'

describeRunnerContract({
    label: 'MySql2QueryRunner',
    severalStatements: 'refused by the driver',
    schemaScriptRejected: true,
    dialect: mysqlDialect,
    nativeExecute: (connection, sql) =>
        new Promise((resolve, reject) => connection.query(sql, (error: unknown, result: unknown) => (error ? reject(error) : resolve(result)))),
    realEnabled: isRealDbEnabled('mysql', 'docker', 'newest', 'mysql2'),
    errorFields: ['code', 'errno', 'sqlState', 'sqlMessage'],
    async create(failure) {
        const db = await acquireRunnerTestDatabase(failure)
        const connection = mysql2.createConnection({
            ...mysql2Authentication,
            host: db.host,
            port: db.port,
            user: db.user,
            password: db.password,
            database: db.database,
        })
        return {
            runner: new MySql2QueryRunner(connection),
            close: async () => {
                await new Promise<void>((resolve) => connection.end(() => resolve()))
                await db.release()
            },
        }
    },
})

describeSeveralStatements('MySql2QueryRunner', isRealDbEnabled('mysql', 'docker', 'newest', 'mysql2'), async () => {
    const db = await acquireRunnerTestDatabase()
    const connection = mysql2.createConnection({
        ...mysql2Authentication,
        host: db.host,
        port: db.port,
        user: db.user,
        password: db.password,
        database: db.database,
        multipleStatements: true,
    })
    return {
        runner: new MySql2QueryRunner(connection),
        close: async () => {
            await new Promise<void>((resolve) => connection.end(() => resolve()))
            await db.release()
        },
    }
})
