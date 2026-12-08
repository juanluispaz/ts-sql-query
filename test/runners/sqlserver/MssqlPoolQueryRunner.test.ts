// MssqlPoolQueryRunner over an mssql ConnectionPool, and MssqlPoolPromiseQueryRunner
// over a promise of one.

import { afterAll, beforeAll, describe, expect, test } from '../../lib/testRunner.js'
import type { QueryRunner } from '#ts-sql-query'
import { Table, TsSqlProcessingError, TsSqlQueryExecutionError } from '#ts-sql-query'
import { SqlServerConnection } from '#ts-sql-query/sqlserver'
import { MssqlPoolQueryRunner, MssqlPoolPromiseQueryRunner } from '#ts-sql-query/sqlserver/mssql'
import { isRealDbEnabled } from '../../lib/backends.js'
import { acquireRunnerTestDatabase } from '../../db/sqlserver/runners.js'
import { sqlServerDialect } from '../lib/dialects.js'
import { describeRunnerContract, rejectionOf } from '../lib/runnerContract.js'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'

for (const promisePool of [false, true]) {
    describeRunnerContract({
        label: promisePool ? 'MssqlPoolPromiseQueryRunner' : 'MssqlPoolQueryRunner',
        pool: promisePool,
        readsTheOnlySetOfRows: true,
        selectAsAMutation: 'its rows',
        dialect: sqlServerDialect,
        nativeExecute: (connection, sql) => connection.request().query(sql),
        runnerClass: promisePool ? MssqlPoolPromiseQueryRunner : MssqlPoolQueryRunner,
        realEnabled: isRealDbEnabled('sqlserver', 'docker', 'newest', 'mssql'),
        timeoutMs: 300_000,
        clientTimeout: true,
        errorFields: ['code', 'number', 'originalError'],
        async create(failure) {
            const db = await acquireRunnerTestDatabase(failure)
            const pool = new db.mssql.ConnectionPool({
                ...db.config,
                ...(failure === 'client timeout' ? { requestTimeout: 300 } : {}),
                pool: { max: 2, min: 0 },
            })
            const connected = pool.connect()
            const runner = promisePool ? new MssqlPoolPromiseQueryRunner(connected) : new MssqlPoolQueryRunner(await connected)
            return {
                runner,
                close: async () => {
                    await (await connected).close()
                    await db.release()
                },
            }
        },
    })
}

// SQL Server keeps a transaction's isolation level on the session; with a
// one-connection pool every query reuses the connection the transaction ran on.
for (const promisePool of [false, true]) {
    describe.skipIf(!isRealDbEnabled('sqlserver', 'docker', 'newest', 'mssql'))(
        promisePool ? 'MssqlPoolPromiseQueryRunner: isolation level' : 'MssqlPoolQueryRunner: isolation level',
        () => {
            let db: Awaited<ReturnType<typeof acquireRunnerTestDatabase>> | undefined
            let pool: import('mssql').ConnectionPool | undefined
            let runner: QueryRunner | undefined
            const sessionLevel = 'select transaction_isolation_level from sys.dm_exec_sessions where session_id = @@spid'
            beforeAll(async () => {
                db = await acquireRunnerTestDatabase()
                const connected = new db.mssql.ConnectionPool({ ...db.config, pool: { max: 1, min: 0 } }).connect()
                pool = await connected
                runner = promisePool ? new MssqlPoolPromiseQueryRunner(connected) : new MssqlPoolQueryRunner(pool)
            }, 300_000)
            afterAll(async () => {
                await pool?.close()
                await db?.release()
            }, 300_000)

            test('does-not-outlive-a-committed-transaction', async () => {
                const r = runner!
                expect(await r.executeQuery('selectOneColumnOneRow', sessionLevel, [], queryContextWithoutConnection())).toBe(2)
                await r.executeBeginTransaction(['serializable'], queryContextWithoutConnection())
                expect(await r.executeQuery('selectOneColumnOneRow', sessionLevel, [], queryContextWithoutConnection())).toBe(4)
                await r.executeCommit([], queryContextWithoutConnection())
                expect(await r.executeQuery('selectOneColumnOneRow', sessionLevel, [], queryContextWithoutConnection())).toBe(2)
            })

            test('does-not-outlive-a-rolled-back-transaction', async () => {
                const r = runner!
                await r.executeBeginTransaction(['repeatable read'], queryContextWithoutConnection())
                expect(await r.executeQuery('selectOneColumnOneRow', sessionLevel, [], queryContextWithoutConnection())).toBe(3)
                await r.executeRollback([], queryContextWithoutConnection())
                expect(await r.executeQuery('selectOneColumnOneRow', sessionLevel, [], queryContextWithoutConnection())).toBe(2)
            })

            test('does-not-outlive-a-doomed-transaction', async () => {
                // XACT_ABORT plus a caught error leaves the transaction uncommittable:
                // the server rolls it back at the end of the batch (error 3998).
                const r = runner!
                await r.executeBeginTransaction(['serializable'], queryContextWithoutConnection())
                const doom = 'set xact_abort on; begin try select 1/0 end try begin catch end catch'
                expect(r.isSqlError(await rejectionOf(r.executeQuery('selectManyRows', doom, [], queryContextWithoutConnection())))).toBe(true)
                await r.executeRollback([], queryContextWithoutConnection()).catch(() => undefined)
                expect(r.isTransactionActive()).toBe(false)
                expect(await r.executeQuery('selectOneColumnOneRow', sessionLevel, [], queryContextWithoutConnection())).toBe(2)
            })

            test('a-level-that-cannot-be-put-back-discards-the-connection', async () => {
                // A SET that fails on a healthy connection can't be provoked, so the
                // transaction's requests are made to fail (injected) once the
                // transaction has done its work: the level can't be put back, the
                // connection is discarded — and the transaction still commits.
                const r = runner!
                const connectionId = 'select cast(connection_id as nvarchar(36)) as id from sys.dm_exec_connections where session_id = @@spid'
                await r.executeBeginTransaction(['serializable'], queryContextWithoutConnection())
                const id = await r.executeQuery('selectOneColumnOneRow', connectionId, [], queryContextWithoutConnection())
                const transaction = r.getCurrentNativeConnection() as any
                expect(transaction).toBeDefined()
                transaction.request = () => ({ batch: () => Promise.reject(new Error('injected SET failure')) })
                await r.executeCommit([], queryContextWithoutConnection())
                expect(r.isTransactionActive()).toBe(false)
                expect(await r.executeQuery('selectOneColumnOneRow', connectionId, [], queryContextWithoutConnection())).not.toBe(id)
                expect(await r.executeQuery('selectOneColumnOneRow', sessionLevel, [], queryContextWithoutConnection())).toBe(2)
            })

            test('the-mssql-internals-the-aborted-transaction-fix-relies-on', async () => {
                // MssqlPoolQueryRunner.discardConnectionIfAborted uses two mssql
                // internals: a transaction's `_acquiredConnection`, and the pool not
                // lending out again a connection flagged `hasError`. If this fails
                // after an mssql upgrade, the fix silently stops working (the
                // aborted-transaction test below then fails too): update
                // discardConnectionIfAborted to whatever mssql offers now.
                const transaction = pool!.transaction()
                await transaction.begin()
                const nativeConnection = (transaction as any)._acquiredConnection
                expect(nativeConnection).toBeDefined()
                // connection_id identifies the physical connection (a session id is reused)
                const connectionId = 'select cast(connection_id as nvarchar(36)) as id from sys.dm_exec_connections where session_id = @@spid'
                const id = (await transaction.request().query(connectionId)).recordset[0].id
                await transaction.rollback()
                expect((await pool!.request().query(connectionId)).recordset[0].id).toBe(id)
                nativeConnection.hasError = true
                expect((await pool!.request().query(connectionId)).recordset[0].id).not.toBe(id)
            })

            test('does-not-outlive-a-transaction-the-server-aborted', async () => {
                // The test database has no ALLOW_SNAPSHOT_ISOLATION: reading a table
                // dooms a snapshot transaction, and the server rolls it back itself.
                const r = runner!
                await r.executeBeginTransaction(['snapshot'], queryContextWithoutConnection())
                expect(
                    r.isSqlError(
                        await rejectionOf(r.executeQuery('selectOneColumnOneRow', 'select count(*) from organization', [], queryContextWithoutConnection())),
                    ),
                ).toBe(true)
                await r.executeRollback([], queryContextWithoutConnection()).catch(() => undefined)
                expect(r.isTransactionActive()).toBe(false)
                expect(await r.executeQuery('selectOneColumnOneRow', sessionLevel, [], queryContextWithoutConnection())).toBe(2)
            })
        },
    )
}

class DBConnection extends SqlServerConnection<'DBConnection'> {}
class TRowsChanged extends Table<DBConnection, 'TRowsChanged'> {
    id = this.primaryKey('id', 'int')
    v = this.column('v', 'int')
    constructor() {
        super('rt_rows_changed')
    }
}
const tRowsChanged = new TRowsChanged()

// mssql gives in rowsAffected the count of each statement that reports one, the
// statements of a trigger before the one that fired it
describe.skipIf(!isRealDbEnabled('sqlserver', 'docker', 'newest', 'mssql'))('MssqlPoolQueryRunner: rows affected', () => {
    let db: Awaited<ReturnType<typeof acquireRunnerTestDatabase>> | undefined
    let pool: import('mssql').ConnectionPool | undefined
    beforeAll(async () => {
        db = await acquireRunnerTestDatabase()
        pool = await new db.mssql.ConnectionPool({ ...db.config, pool: { max: 1, min: 0 } }).connect()
        await pool.request().batch('create table rt_rows_changed (id int primary key, v int); create table rt_rows_logged (id int identity primary key, n int)')
        await pool.request().batch('insert into rt_rows_changed values (1, 0), (2, 0), (3, 0)')
        await pool
            .request()
            .batch(
                'create trigger rt_rows_changed_log on rt_rows_changed after update as begin insert into rt_rows_logged (n) select i.id from inserted i cross join (values (1), (2), (3), (4), (5)) x(k) end',
            )
        await pool.request().batch('create view rt_rows_view as select id, v from rt_rows_changed')
        // An INSTEAD OF trigger that writes other rows before making the change itself
        await pool
            .request()
            .batch(
                'create trigger rt_rows_view_update on rt_rows_view instead of update as begin insert into rt_rows_logged (n) select i.id from inserted i cross join (values (1), (2), (3), (4), (5)) x(k); update t set v = i.v from rt_rows_changed t join inserted i on i.id = t.id end',
            )
        await pool
            .request()
            .batch(
                'create trigger rt_rows_view_delete on rt_rows_view instead of delete as begin insert into rt_rows_logged (n) select d.id from deleted d cross join (values (1), (2), (3), (4), (5)) x(k) end',
            )
        await pool.request().batch('create procedure rt_rows_without_count as begin set nocount on; update rt_rows_changed set v = v end')
        await pool.request().batch('create table rt_rows_quiet (id int primary key, v int)')
        // The most common trigger: it begins with SET NOCOUNT ON, which ends with it
        await pool
            .request()
            .batch(
                'create trigger rt_rows_quiet_log on rt_rows_quiet after insert, update, delete as begin set nocount on; insert into rt_rows_logged (n) select 100 + x.id from (select id from inserted union all select id from deleted) x cross join (values (1), (2), (3)) y(k) end',
            )
    }, 300_000)
    afterAll(async () => {
        await pool
            ?.request()
            .batch(
                'drop procedure rt_rows_without_count; drop view rt_rows_view; drop table rt_rows_quiet; drop table rt_rows_changed; drop table rt_rows_logged',
            )
        await pool?.close()
        await db?.release()
    }, 300_000)

    test('an-update-gives-the-rows-it-changed-not-the-ones-its-trigger-changed', async () => {
        const runner = new MssqlPoolQueryRunner(pool!)
        expect(await runner.executeQuery('update', 'update rt_rows_changed set v = 1 where id <= 2', [], queryContextWithoutConnection())).toBe(2)
        expect(await runner.executeQuery('update', 'update rt_rows_changed set v = 1 where id = -1', [], queryContextWithoutConnection())).toBe(0)
    })

    test('a-statement-over-a-view-with-an-instead-of-trigger-gives-the-rows-of-the-statement', async () => {
        const runner = new MssqlPoolQueryRunner(pool!)
        // The trigger reports first its own counts, then the one of the statement it replaced
        expect(await runner.executeQuery('update', 'update rt_rows_view set v = 2 where id <= 2', [], queryContextWithoutConnection())).toBe(2)
        expect(await runner.executeQuery('delete', 'delete from rt_rows_view where id = 1', [], queryContextWithoutConnection())).toBe(1)
        expect(await runner.executeQuery('selectOneColumnOneRow', 'select count(*) from rt_rows_changed', [], queryContextWithoutConnection())).toBe(3)
    })

    test('a-statement-under-nocount-in-its-batch-is-rejected-after-it-ran', async () => {
        const runner = new MssqlPoolQueryRunner(pool!)
        const error = await rejectionOf(
            runner.executeQuery('update', 'set nocount on; update rt_rows_changed set v = 3 where id = 3', [], queryContextWithoutConnection()),
        )
        expect(error).toBeInstanceOf(TsSqlProcessingError)
        expect(error instanceof TsSqlProcessingError && error.errorReason).toEqual({ reason: 'INVALID_CONFIGURATION', name: 'NOCOUNT', value: 'on' })
        expect(await runner.executeQuery('selectOneColumnOneRow', 'select v from rt_rows_changed where id = 3', [], queryContextWithoutConnection())).toBe(3)
    })

    test('a-statement-under-nocount-in-the-session-is-rejected-after-it-ran', async () => {
        const runner = new MssqlPoolQueryRunner(pool!)
        // The pool has one connection: the session keeps the option between requests. Set through a batch, because
        // mssql runs a query with sp_executesql, whose SET doesn't outlive it
        await pool!.request().batch('set nocount on')
        try {
            const error = await rejectionOf(runner.executeQuery('insert', 'insert into rt_rows_logged (n) values (4)', [], queryContextWithoutConnection()))
            expect(error instanceof TsSqlProcessingError && error.errorReason).toEqual({ reason: 'INVALID_CONFIGURATION', name: 'NOCOUNT', value: 'on' })
            expect(
                await runner.executeQuery('selectOneColumnOneRow', 'select count(*) from rt_rows_logged where n = 4', [], queryContextWithoutConnection()),
            ).toBe(1)
        } finally {
            await pool!.request().batch('set nocount off')
        }
    })

    test('a-trigger-that-sets-nocount-on-gives-the-count-of-the-statement', async () => {
        const runner = new MssqlPoolQueryRunner(pool!)
        expect(await runner.executeQuery('insert', 'insert into rt_rows_quiet values (1, 0), (2, 0), (3, 0)', [], queryContextWithoutConnection())).toBe(3)
        expect(await runner.executeQuery('update', 'update rt_rows_quiet set v = 1 where id <= 2', [], queryContextWithoutConnection())).toBe(2)
        expect(await runner.executeQuery('delete', 'delete from rt_rows_quiet where id = 3', [], queryContextWithoutConnection())).toBe(1)
        expect(await runner.executeQuery('update', 'update rt_rows_quiet set v = 1 where id = -1', [], queryContextWithoutConnection())).toBe(0)
        // The trigger ran each time: 3 rows for each row it saw (an updated row is in inserted and in deleted)
        expect(
            await runner.executeQuery('selectOneColumnOneRow', 'select count(*) from rt_rows_logged where n > 100', [], queryContextWithoutConnection()),
        ).toBe((3 + 2 * 2 + 1) * 3)
    })

    test('an-update-of-the-connection-under-nocount-rejects-with-the-error-of-the-runner-in-its-cause', async () => {
        const connection = new DBConnection(new MssqlPoolQueryRunner(pool!))
        await pool!.request().batch('set nocount on')
        try {
            const error = await rejectionOf(connection.update(tRowsChanged).set({ v: 5 }).where(tRowsChanged.id.equals(2)).executeUpdate())
            expect(error).toBeInstanceOf(TsSqlQueryExecutionError)
            expect(error instanceof TsSqlQueryExecutionError && error.errorReason).toEqual({ reason: 'INVALID_CONFIGURATION', name: 'NOCOUNT', value: 'on' })
            const cause = error instanceof TsSqlQueryExecutionError ? error.cause : undefined
            expect(cause).toBeInstanceOf(TsSqlProcessingError)
            expect(cause instanceof TsSqlProcessingError && cause.errorReason).toEqual({ reason: 'INVALID_CONFIGURATION', name: 'NOCOUNT', value: 'on' })
            expect(await connection.selectFrom(tRowsChanged).where(tRowsChanged.id.equals(2)).selectOneColumn(tRowsChanged.v).executeSelectOne()).toBe(5)
        } finally {
            await pool!.request().batch('set nocount off')
        }
    })

    test('a-procedure-under-nocount-runs-without-a-count', async () => {
        const runner = new MssqlPoolQueryRunner(pool!)
        expect(await runner.executeQuery('executeProcedure', 'exec rt_rows_without_count', [], queryContextWithoutConnection())).toBeUndefined()
    })
})
