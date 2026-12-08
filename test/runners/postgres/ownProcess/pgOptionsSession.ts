// The process of the PGOPTIONS case of DriverConfiguration.test.ts, started with PGOPTIONS in its environment, which pg
// reads when a client is created: it prints the reason of the rejection of the first query of a PgQueryRunner over a
// client created with no options of its own (rejected before anything reaches pg: no server is needed).

import pg from 'pg'
import { PgQueryRunner } from '#ts-sql-query/postgresql/pg'
import { TsSqlError } from '#ts-sql-query'
import { printResult } from '../../../lib/ownProcess.js'
import { queryContextWithoutConnection } from '../../../lib/queryContextWithoutConnection.js'

let reason = 'no error'
try {
    await new PgQueryRunner(new pg.Client({ connectionString: 'postgres://user:pwd@127.0.0.1:1/db' })).executeQuery(
        'selectManyRows',
        'select 1',
        [],
        queryContextWithoutConnection(),
    )
} catch (error) {
    reason = error instanceof TsSqlError ? error.errorReason.reason : String(error)
}
printResult({ reason })
