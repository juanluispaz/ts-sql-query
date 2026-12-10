// MariaDBQueryRunner on MySQL: the mariadb driver names an error number with the catalog of MariaDB, where a number
// MySQL added after the fork can be another error, or none (3819 is a failed check constraint on MySQL). Each code the
// documentation of MySQL lists, raised through the mariadb driver, must get the reason of its row and the name MySQL
// gives it.

import mariadb from 'mariadb'
import { afterAll, beforeAll, describe, expect, test } from '../../lib/testRunner.js'
import { MariaDBQueryRunner } from '#ts-sql-query/mariadb/mariadb'
import { isRealDbEnabled } from '../../lib/backends.js'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'
import { acquireRunnerTestDatabase } from '../../db/mysql/runners.js'
import { raisedErrors } from '../lib/raisedErrors.js'
import { rejectionOf } from '../lib/runnerContract.js'

interface Session {
    readonly runner: MariaDBQueryRunner
    close(): Promise<void>
}

describe.skipIf(!isRealDbEnabled('mysql', 'docker', 'newest', 'mysql2'))('MariaDBQueryRunner on MySQL: the reasons of the errors', () => {
    let db: Awaited<ReturnType<typeof acquireRunnerTestDatabase>> | undefined
    let session: Session | undefined

    async function openSession(): Promise<Session> {
        const connection = await mariadb.createConnection({
            host: db!.host,
            port: db!.port,
            user: db!.user,
            password: db!.password,
            database: db!.database,
            allowPublicKeyRetrieval: true,
        })
        // A fatal error closes the connection and is also emitted
        connection.on('error', () => undefined)
        const runner = new MariaDBQueryRunner(connection)
        runner.useDatabase('mySql')
        return { runner, close: () => connection.end() }
    }

    beforeAll(async () => {
        db = await acquireRunnerTestDatabase()
    }, 300_000)
    afterAll(async () => {
        await session?.close().catch(() => undefined)
        await db?.release()
    }, 300_000)

    test('check-constraint-violated', async () => {
        session ??= await openSession()
        const runner = session.runner
        await runner.executeQuery(
            'executeDatabaseSchemaModification',
            'create temporary table rt_err_mariadb_check (amount int, constraint rt_err_mariadb_positive check (amount > 0))',
            [],
            queryContextWithoutConnection(),
        )
        try {
            const error = await rejectionOf(runner.executeQuery('insert', 'insert into rt_err_mariadb_check values (-1)', [], queryContextWithoutConnection()))
            expect(runner.isSqlError(error)).toBe(true)
            expect(runner.getErrorReason(error)).toMatchObject({
                reason: 'SQL_CONSTRAINT_VIOLATED',
                constraintType: 'check',
                constraintName: 'rt_err_mariadb_positive',
                databaseErrorCode: 'ER_CHECK_CONSTRAINT_VIOLATED',
                databaseErrorNumber: 3819,
            })
        } finally {
            await runner.executeQuery('executeDatabaseSchemaModification', 'drop temporary table rt_err_mariadb_check', [], queryContextWithoutConnection())
        }
    })

    for (const entry of raisedErrors('mySql')) {
        test('raised.' + entry.number, async () => {
            session ??= await openSession()
            const current = session
            const error = await rejectionOf(current.runner.executeQuery('update', entry.sql, [], queryContextWithoutConnection()))
            try {
                await current.runner.executeQuery('selectManyRows', 'select 1', [], queryContextWithoutConnection())
            } catch {
                // The code broke the session: the next test opens another one
                session = undefined
                await Promise.race([current.close().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 2000))])
            }
            expect(current.runner.isSqlError(error)).toBe(true)
            expect(current.runner.getErrorReason(error)).toMatchObject({ ...entry.expected, databaseErrorCode: entry.code, databaseErrorNumber: entry.number })
        })
    }
})
