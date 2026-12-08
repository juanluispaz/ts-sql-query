// The process of PoolReleaseFailure.test.ts: it listens to the unhandled rejections of its own process, runs a query on
// each pool runner whose driver fails to take the connection back, and prints, for each runner, the rows and the
// rejections nobody handled.

import type { Connection as MariaDBConnection, Pool as MariaDBPool } from 'mariadb'
import type { Connection as OracleConnection, Pool as OraclePool } from 'oracledb'
import { MariaDBPoolQueryRunner } from '#ts-sql-query/mariadb/mariadb'
import { OracleDBPoolQueryRunner, OracleDBPoolPromiseQueryRunner } from '#ts-sql-query/oracle/oracledb'
import type { QueryRunner } from '#ts-sql-query'
import { printResult } from '../../../lib/ownProcess.js'
import { queryContextWithoutConnection } from '../../../lib/queryContextWithoutConnection.js'

const releaseFailure = new Error('the connection could not be given back')

/** A connection of oracledb that answers every query with one row and fails when it is closed */
function oracleConnection(): OracleConnection {
    return {
        execute: () => Promise.resolve({ rows: [{ value: 1 }] }),
        close: () => Promise.reject(releaseFailure),
    } as unknown as OracleConnection
}

/** A connection of mariadb that answers every query with one row and fails when it is released */
function mariaDBConnection(): MariaDBConnection {
    return {
        query: () => Promise.resolve([{ value: 1 }]),
        release: () => Promise.reject(releaseFailure),
    } as unknown as MariaDBConnection
}

const runners: Array<[string, () => QueryRunner]> = [
    ['OracleDBPoolQueryRunner', () => new OracleDBPoolQueryRunner({ getConnection: () => Promise.resolve(oracleConnection()) } as unknown as OraclePool)],
    [
        'OracleDBPoolPromiseQueryRunner',
        () => new OracleDBPoolPromiseQueryRunner(Promise.resolve({ getConnection: () => Promise.resolve(oracleConnection()) } as unknown as OraclePool)),
    ],
    ['MariaDBPoolQueryRunner', () => new MariaDBPoolQueryRunner({ getConnection: () => Promise.resolve(mariaDBConnection()) } as unknown as MariaDBPool)],
]

let unhandled: string[] = []
process.on('unhandledRejection', (reason: unknown) => {
    unhandled.push(reason instanceof Error ? reason.message : String(reason))
})

const result: Record<string, { rows: unknown; unhandled: string[] }> = {}
// The listener sees a rejection left unhandled
unhandled = []
const leftUnhandled = Promise.reject(new Error('left unhandled'))
await new Promise((resolve) => setTimeout(resolve, 20))
leftUnhandled.catch(() => undefined)
result['control'] = { rows: undefined, unhandled }
for (const [name, create] of runners) {
    unhandled = []
    const rows = await create().executeQuery('selectManyRows', 'select 1 as value', [], queryContextWithoutConnection())
    await new Promise((resolve) => setTimeout(resolve, 20))
    result[name] = { rows, unhandled }
}
printResult(result)
