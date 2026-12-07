// An isolation level that is `null`, as JavaScript without types or TypeScript without `strictNullChecks` can give it,
// begins the transaction as no isolation level does: the runner receives no options.

import { describe, expect, test } from '../../lib/testRunner.js'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { MockQueryRunner } from '#ts-sql-query'

class DBConnection extends PostgreSqlConnection<'DBConnection'> {}

function connectionOf(statements: Array<[string, readonly unknown[]]>): DBConnection {
    return new DBConnection(
        new MockQueryRunner((type, _query, params) => {
            statements.push([type, params])
            return undefined
        }),
    )
}

/** `null` where the types ask for an isolation level, as a value of JavaScript */
const NULL_LEVEL = JSON.parse('null')

describe('an isolation level that is null', () => {
    test('beginTransaction gives the runner no options', async () => {
        const statements: Array<[string, readonly unknown[]]> = []
        const conn = connectionOf(statements)
        await conn.beginTransaction(NULL_LEVEL)
        await conn.commit()
        expect(statements).toEqual([
            ['beginTransaction', []],
            ['commit', []],
        ])
    })

    test('transaction gives the runner no options', async () => {
        const statements: Array<[string, readonly unknown[]]> = []
        const conn = connectionOf(statements)
        await conn.transaction(() => 1, NULL_LEVEL)
        expect(statements).toEqual([
            ['beginTransaction', []],
            ['commit', []],
        ])
    })
})
