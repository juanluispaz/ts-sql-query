// PgLiteQueryRunner over an in-memory PGlite, with and without nested
// transactions.

import { PgLiteQueryRunner } from '#ts-sql-query/postgresql/pglite'
import { isRealDbEnabled } from '../../lib/backends.js'
import { postgresDialect } from '../lib/dialects.js'
import { describeRunnerContract } from '../lib/runnerContract.js'

for (const nested of [false, true]) {
    describeRunnerContract({
        label: nested ? 'PgLiteQueryRunner (allowNestedTransactions)' : 'PgLiteQueryRunner',
        severalStatements: 'refused by the driver',
        errorScenarios: !nested,
        sharedDatabase: false,
        dialect: postgresDialect,
        selectAsAMutation: 'its rows',
        nativeExecute: (connection, sql) => connection.query(sql),
        runnerClass: PgLiteQueryRunner,
        realEnabled: isRealDbEnabled('postgres', 'wasm', 'newest', 'pglite'),
        nestedTransactions: nested,
        errorFields: ['message'],
        async create() {
            const { PGlite } = await import('@electric-sql/pglite')
            const db = await PGlite.create('memory://')
            return {
                runner: new PgLiteQueryRunner(db, { allowNestedTransactions: nested }),
                close: async () => {
                    await db.close()
                },
            }
        },
    })
}
