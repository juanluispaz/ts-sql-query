// A query runner over a pool gives each connection back to the pool when the query ends. When the driver fails to take
// it back (its promise rejects), the query has already ended: its result stays, and the failure is not left as a
// rejection nobody handles, which Node.js treats as fatal.

import { afterEach, beforeEach, describe, expect, test } from '../../lib/testRunner.js'
import type { Connection as MariaDBConnection, Pool as MariaDBPool } from 'mariadb'
import type { Connection as OracleConnection, Pool as OraclePool } from 'oracledb'
import { MariaDBPoolQueryRunner } from '../../../src/queryRunners/MariaDBPoolQueryRunner.js'
import { OracleDBPoolQueryRunner } from '../../../src/queryRunners/OracleDBPoolQueryRunner.js'
import { OracleDBPoolPromiseQueryRunner } from '../../../src/queryRunners/OracleDBPoolPromiseQueryRunner.js'
import type { QueryRunner } from '../../../src/queryRunners/QueryRunner.js'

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
    ['OracleDBPoolPromiseQueryRunner', () => new OracleDBPoolPromiseQueryRunner(Promise.resolve({ getConnection: () => Promise.resolve(oracleConnection()) } as unknown as OraclePool))],
    ['MariaDBPoolQueryRunner', () => new MariaDBPoolQueryRunner({ getConnection: () => Promise.resolve(mariaDBConnection()) } as unknown as MariaDBPool)],
]

describe('PoolReleaseFailure', () => {
    let unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => { unhandled.push(reason) }
    beforeEach(() => {
        unhandled = []
        process.on('unhandledRejection', onUnhandled)
    })
    afterEach(() => {
        process.off('unhandledRejection', onUnhandled)
    })

    for (const [name, create] of runners) {
        test(name + '/a-connection-that-fails-to-go-back-to-the-pool-leaves-no-unhandled-rejection', async () => {
            const runner = create()
            const rows = await runner.executeQuery('selectManyRows', 'select 1 as value', [])
            await new Promise(resolve => setTimeout(resolve, 20))
            expect(rows).toEqual([{ value: 1 }])
            expect(unhandled).toEqual([])
        })
    }
})
