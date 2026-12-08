// MariaDBQueryRunner over a single mariadb connection.

import mariadb from 'mariadb'
import { MariaDBQueryRunner } from '#ts-sql-query/mariadb/mariadb'
import { isRealDbEnabled } from '../../lib/backends.js'
import { acquireRunnerTestDatabase } from '../../db/mariadb/runners.js'
import { mariadbDialect } from '../lib/dialects.js'
import { describeRunnerContract } from '../lib/runnerContract.js'
import { describeSeveralStatements } from '../lib/severalStatements.js'

describeRunnerContract({
    label: 'MariaDBQueryRunner',
    severalStatements: 'refused by the driver',
    schemaScriptRejected: true,
    dialect: mariadbDialect,
    nativeExecute: (connection, sql) => connection.query(sql),
    runnerClass: MariaDBQueryRunner,
    realEnabled: isRealDbEnabled('mariadb', 'docker', 'newest', 'mariadb'),
    errorFields: ['code', 'errno', 'sqlState', 'sqlMessage', 'fatal'],
    async create(failure) {
        const db = await acquireRunnerTestDatabase(failure)
        const connection = await mariadb.createConnection({ host: db.host, port: db.port, user: db.user, password: db.password, database: db.database })
        // A fatal error (a killed statement) closes the connection and is also emitted
        connection.on('error', () => undefined)
        return {
            runner: new MariaDBQueryRunner(connection),
            close: async () => {
                await connection.end()
                await db.release()
            },
        }
    },
})

describeSeveralStatements('MariaDBQueryRunner', isRealDbEnabled('mariadb', 'docker', 'newest', 'mariadb'), async () => {
    const db = await acquireRunnerTestDatabase()
    const connection = await mariadb.createConnection({
        host: db.host,
        port: db.port,
        user: db.user,
        password: db.password,
        database: db.database,
        multipleStatements: true,
    })
    return {
        runner: new MariaDBQueryRunner(connection),
        close: async () => {
            await connection.end()
            await db.release()
        },
    }
})
