// OracleDBQueryRunner over a single oracledb connection.

import oracledb from 'oracledb'
import { OracleDBQueryRunner } from '#ts-sql-query/oracle/oracledb'
import { isRealDbEnabled } from '../../lib/backends.js'
import { acquireRunnerTestDatabase } from '../../db/oracle/runners.js'
import { oracleDialect } from '../lib/dialects.js'
import { describeRunnerContract } from '../lib/runnerContract.js'

describeRunnerContract({
    label: 'OracleDBQueryRunner',
    severalStatements: 'refused by the driver',
    dialect: oracleDialect,
    selectAsAMutation: 'zero',
    nativeExecute: (connection, sql) => connection.execute(sql),
    runnerClass: OracleDBQueryRunner,
    realEnabled: isRealDbEnabled('oracle', 'docker', 'newest', 'oracledb'),
    timeoutMs: 300_000,
    endWithoutTransaction: true,
    clientTimeout: true,
    errorFields: ['code', 'errorNum', 'offset', 'isRecoverable'],
    async create(failure) {
        const db = await acquireRunnerTestDatabase(failure)
        const connection = await oracledb.getConnection({ user: db.user, password: db.password, connectString: db.connectString })
        if (failure === 'client timeout') connection.callTimeout = 300
        return {
            runner: new OracleDBQueryRunner(connection),
            close: async () => {
                await connection.close()
                await db.release()
            },
        }
    },
})
