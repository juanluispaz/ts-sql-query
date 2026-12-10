// The query runner of Bun SQL on MySQL over a pool of one connection gives the connection it reserved back, also the
// one it reserves for a transaction with an isolation level. MySQL rolls back the whole transaction of the victim of a
// deadlock: the rollback that follows sends nothing and gives the connection back.

import { mysql2Authentication } from '../../lib/mysql2Authentication.js'
import mysql2Promise from 'mysql2/promise'
import type { QueryRunner } from '#ts-sql-query'
import { isRealDbEnabled } from '../../lib/backends.js'
import { expect } from '../../lib/testRunner.js'
import { acquireRunnerTestDatabase } from '../../db/mysql/runners.js'
import { describeReservedConnectionBack } from '../lib/reservedConnectionBack.js'
import { waitForTheEngine } from '../lib/errorScenarios.js'
import { rejectionOf } from '../lib/runnerContract.js'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'

/** Makes the transaction of runner the victim of a deadlock with other, which changed more rows */
async function deadlockTheRunner(runner: QueryRunner, other: (sql: string) => Promise<any>): Promise<void> {
    await other('delete from rt_reserved_back')
    await other('insert into rt_reserved_back values (1, 0), (2, 0)')
    await runner.executeQuery('update', 'update rt_reserved_back set v = 1 where id = 1', [], queryContextWithoutConnection())
    const runnerConnection = Number(await runner.executeQuery('selectOneColumnOneRow', 'select connection_id()', [], queryContextWithoutConnection()))
    await other('start transaction')
    await other('insert into rt_reserved_back values (100, 0), (101, 0), (102, 0)')
    await other('update rt_reserved_back set v = 1 where id = 2')
    const waiting = rejectionOf(runner.executeQuery('update', 'update rt_reserved_back set v = 2 where id = 2', [], queryContextWithoutConnection()))
    // InnoDB refreshes what innodb_trx shows only when nobody has read it for 100 ms
    await waitForTheEngine(
        'the update of the runner waiting for a lock',
        async () =>
            Number(
                (
                    await other(
                        `select count(*) n from information_schema.innodb_trx where trx_mysql_thread_id = ${runnerConnection} and trx_state = 'LOCK WAIT'`,
                    )
                )[0].n,
            ) === 1,
        150,
    )
    await other('update rt_reserved_back set v = 2 where id = 1')
    const failure = await waiting
    await other('rollback')
    expect(runner.getErrorReason(failure)).toMatchObject({ reason: 'TRANSACTION_ERROR', transactionErrorType: 'deadlock' })
    expect(runner.isTransactionActive()).toBe(true)
}

describeReservedConnectionBack({
    label: 'BunSqlMySqlQueryRunner (MySQL)',
    realEnabled: typeof globalThis.Bun !== 'undefined' && isRealDbEnabled('mysql', 'docker', 'newest', 'bun_sql_mysql'),
    isolationLevelReserves: true,
    async create() {
        const { BunSqlMySqlQueryRunner } = await import('#ts-sql-query/mysql/bun-sql')
        const { SQL } = await import('bun')
        const db = await acquireRunnerTestDatabase()
        const sql = new SQL({
            adapter: 'mysql',
            hostname: db.host,
            port: db.port,
            username: db.user,
            password: db.password,
            database: db.database,
            foundRows: true,
            allowPublicKeyRetrieval: true,
            max: 1,
        })
        const otherConnection = await mysql2Promise.createConnection({
            ...mysql2Authentication,
            host: db.host,
            port: db.port,
            user: db.user,
            password: db.password,
            database: db.database,
        })
        const other = async (statement: string): Promise<any> => (await otherConnection.query(statement))[0]
        await other('drop table if exists rt_reserved_back')
        await other('create table rt_reserved_back (id int primary key, v int)')
        const runner = new BunSqlMySqlQueryRunner(sql)
        return {
            runner,
            rollBackInTheDatabase: () => deadlockTheRunner(runner, other),
            close: async () => {
                await other('drop table if exists rt_reserved_back')
                await otherConnection.end()
                await sql.close()
                await db.release()
            },
        }
    },
})
