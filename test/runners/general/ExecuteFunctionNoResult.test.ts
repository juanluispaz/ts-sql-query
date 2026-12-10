// A function the database answers without a row is NO_RESULT, whatever its type adapter does with a missing value: the
// result is missing before there is a value to convert.

import { describe, expect, test } from '../../lib/testRunner.js'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { MockQueryRunner, TsSqlError, type TypeAdapter } from '#ts-sql-query'

// An adapter that accepts only a number
const strict: TypeAdapter = {
    transformValueFromDB(value: unknown): unknown {
        if (typeof value !== 'number') {
            throw new Error('Not a number: ' + String(value))
        }
        return value
    },
    transformValueToDB(value: unknown): unknown {
        return value
    },
}

class DB extends PostgreSqlConnection<'DB'> {
    total(): Promise<number> {
        return this.executeFunction('total', [], 'int', 'required', strict)
    }
    maybeTotal(): Promise<number | null> {
        return this.executeFunction('total', [], 'int', 'optional', strict)
    }
}

async function reasonOf(execute: () => Promise<unknown>): Promise<string | undefined> {
    try {
        await execute()
        return undefined
    } catch (e) {
        return e instanceof TsSqlError ? e.errorReason.reason : String(e)
    }
}

describe('ExecuteFunctionNoResult', () => {
    test('a-missing-result-is-no-result-with-a-strict-type-adapter', async () => {
        const conn = new DB(new MockQueryRunner(() => undefined))
        expect([await reasonOf(() => conn.total()), await reasonOf(() => conn.maybeTotal())]).toEqual(['NO_RESULT', 'NO_RESULT'])
    })

    test('a-null-reaches-the-type-adapter', async () => {
        const conn = new DB(new MockQueryRunner(() => null))
        expect(await reasonOf(() => conn.total())).toBe('INVALID_VALUE_RECEIVED_FROM_DATABASE')
    })
})
