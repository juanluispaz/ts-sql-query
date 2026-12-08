// BunSqlMySqlQueryRunner over Bun SQL's mariadb adapter, against MariaDB. Bun only.

import { isRealDbEnabled } from '../../lib/backends.js'
import { acquireRunnerTestDatabase } from '../../db/mariadb/runners.js'
import { mariadbDialect } from '../lib/dialects.js'
import { describeRunnerContract } from '../lib/runnerContract.js'
import { ofDatabase } from '../../lib/ofDatabase.js'

const isBun = typeof globalThis.Bun !== 'undefined'

describeRunnerContract({
    label: 'BunSqlMySqlQueryRunner (MariaDB)',
    dialect: mariadbDialect,
    selectAsAMutation: 'zero',
    nativeExecute: (connection, sql) => connection.unsafe(sql),
    realEnabled: isBun && isRealDbEnabled('mariadb', 'docker', 'newest', 'bun_sql_mysql'),
    errorFields: ['code', 'errno', 'sqlState'],
    async create(failure) {
        const { BunSqlMySqlQueryRunner } = await import('#ts-sql-query/mariadb/bun-sql')
        const db = await acquireRunnerTestDatabase(failure)
        const { SQL } = await import('bun')
        const sql = new SQL({
            adapter: 'mysql',
            hostname: db.host,
            port: db.port,
            username: db.user,
            password: db.password,
            database: db.database,
            foundRows: true,
            max: 2,
        })
        return {
            runnerClass: BunSqlMySqlQueryRunner,
            runner: ofDatabase(new BunSqlMySqlQueryRunner(sql), 'mariaDB'),
            close: async () => {
                await sql.close()
                await db.release()
            },
        }
    },
})
