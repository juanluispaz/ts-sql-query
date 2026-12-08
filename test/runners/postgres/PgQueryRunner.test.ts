// PgQueryRunner over a single pg Client, with and without nested transactions.

import pg from 'pg'
import { PgQueryRunner } from '#ts-sql-query/postgresql/pg'
import { isRealDbEnabled } from '../../lib/backends.js'
import { acquireRunnerTestDatabase } from '../../db/postgres/runners.js'
import { postgresDialect } from '../lib/dialects.js'
import { describeRunnerContract } from '../lib/runnerContract.js'

for (const nested of [false, true]) {
    describeRunnerContract({
        label: nested ? 'PgQueryRunner (allowNestedTransactions)' : 'PgQueryRunner',
        errorScenarios: !nested,
        dialect: postgresDialect,
        selectAsAMutation: 'its rows',
        nativeExecute: (connection, sql) => connection.query(sql),
        runnerClass: PgQueryRunner,
        realEnabled: isRealDbEnabled('postgres', 'docker', 'newest', 'pg'),
        nestedTransactions: nested,
        clientTimeout: true,
        errorFields: ['code', 'severity', 'schema', 'table', 'column', 'dataType', 'constraint'],
        // How the mapper tells a DatabaseError of pg without a SQLSTATE (pg-protocol sets them, pg doesn't document them)
        errorFieldValues: { name: 'error', length: 'typeof number' },
        async create(failure) {
            const db = await acquireRunnerTestDatabase(failure)
            const client = new pg.Client({ connectionString: db.uri, ...(failure === 'client timeout' ? { query_timeout: 300 } : {}) })
            await client.connect()
            return {
                runner: new PgQueryRunner(client, { allowNestedTransactions: nested }),
                close: async () => {
                    await client.end()
                    await db.release()
                },
            }
        },
    })
}
