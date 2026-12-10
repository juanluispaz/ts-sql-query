// MySql2QueryRunner on MariaDB: mysql2 names an error number with the catalog of MySQL, where a number MariaDB added
// after the fork can be another error (4025 is a failed check constraint on MariaDB). Each code the documentation of
// MariaDB lists, raised through mysql2, must get the reason of its row and the name MariaDB gives it.

import mysql2 from 'mysql2'
import { afterAll, beforeAll, describe, expect, test } from '../../lib/testRunner.js'
import { MySql2QueryRunner } from '#ts-sql-query/mariadb/mysql2'
import { isRealDbEnabled } from '../../lib/backends.js'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'
import { acquireRunnerTestDatabase } from '../../db/mariadb/runners.js'
import { raisedErrors } from '../lib/raisedErrors.js'
import { rejectionOf } from '../lib/runnerContract.js'

interface Session {
    readonly runner: MySql2QueryRunner
    close(): Promise<void>
}

describe.skipIf(!isRealDbEnabled('mariadb', 'docker', 'newest', 'mariadb'))('MySql2QueryRunner on MariaDB: the reasons of the errors', () => {
    let db: Awaited<ReturnType<typeof acquireRunnerTestDatabase>> | undefined
    let session: Session | undefined

    async function openSession(): Promise<Session> {
        const connection = mysql2.createConnection({ host: db!.host, port: db!.port, user: db!.user, password: db!.password, database: db!.database })
        // A fatal error closes the connection and is also emitted
        connection.on('error', () => undefined)
        const runner = new MySql2QueryRunner(connection)
        runner.useDatabase('mariaDB')
        return { runner, close: () => new Promise<void>((resolve) => connection.end(() => resolve())) }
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
            'create temporary table rt_err_mysql2_check (amount int, constraint rt_err_mysql2_positive check (amount > 0))',
            [],
            queryContextWithoutConnection(),
        )
        try {
            const error = await rejectionOf(runner.executeQuery('insert', 'insert into rt_err_mysql2_check values (-1)', [], queryContextWithoutConnection()))
            expect(runner.isSqlError(error)).toBe(true)
            expect(runner.getErrorReason(error)).toMatchObject({
                reason: 'SQL_CONSTRAINT_VIOLATED',
                constraintType: 'check',
                constraintName: 'rt_err_mysql2_positive',
                tableName: 'rt_err_mysql2_check',
                databaseErrorCode: 'ER_CONSTRAINT_FAILED',
                databaseErrorNumber: 4025,
            })
        } finally {
            await runner.executeQuery('executeDatabaseSchemaModification', 'drop temporary table rt_err_mysql2_check', [], queryContextWithoutConnection())
        }
    })

    for (const entry of raisedErrors('mariaDB')) {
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
