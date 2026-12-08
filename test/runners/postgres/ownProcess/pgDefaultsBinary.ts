// The process of the case of pg.defaults.binary of DriverConfiguration.test.ts: it sets the global setting of pg in its
// own process after a PgPoolQueryRunner accepted the pool (the setting reaches only the clients the pool creates), and
// prints the reason of the rejection of the first query and what a query of the pool gives after it (with max: 1, it
// works only if the client was given back). The database is the one of the argument.

import pg from 'pg'
import { PgPoolQueryRunner } from '#ts-sql-query/postgresql/pg'
import { TsSqlError } from '#ts-sql-query'
import { printResult } from '../../../lib/ownProcess.js'
import { queryContextWithoutConnection } from '../../../lib/queryContextWithoutConnection.js'

const pool = new pg.Pool({ connectionString: process.argv[2], max: 1 })
try {
    const runner = new PgPoolQueryRunner(pool)
    const defaults = pg.defaults as { binary?: boolean | undefined }
    defaults.binary = true
    let reason = 'no error'
    try {
        await runner.executeQuery('selectOneRow', 'select 1 as one', [], queryContextWithoutConnection())
    } catch (error) {
        reason = error instanceof TsSqlError ? error.errorReason.reason : String(error)
    }
    defaults.binary = false
    printResult({ reason, afterwards: (await pool.query('select 1 as one')).rows[0] })
} finally {
    await pool.end()
}
