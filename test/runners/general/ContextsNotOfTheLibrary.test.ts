// Only the library makes a context of a query or of a type adapter. Where the library receives one of its own back (a
// parameter added by hand with its type, the next of a type adapter, the projection of a float in the JSON of SQL
// Server), anything else is rejected with INVALID_VALUE_TO_SEND_TO_DATABASE and the name of the context, instead of
// going on without what only its context has. The types reject such an object, so it comes from JavaScript: here, a
// cast.

import { describe, expect, test } from '../../lib/testRunner.js'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { SqlServerConnection } from '#ts-sql-query/sqlserver'
import {
    DoubleType,
    IntType,
    MockQueryRunner,
    Table,
    type DefaultTypeAdapter,
    type QueryContext,
    type TypeAdapter,
    type TypeAdapterPlaceholderContext,
    type TypeAdapterProjectionContext,
    type TypeAdapterValueFromDBContext,
    type TypeAdapterValueToDBContext,
} from '#ts-sql-query'

class DBConnection extends PostgreSqlConnection<'DBConnection'> {}

const tThing = new (class TThing extends Table<DBConnection, 'TThing'> {
    id = this.column('id', 'int')
    constructor() {
        super('thing')
    }
})()

/** The error of a call, or undefined when it doesn't throw */
function errorOf(call: () => unknown): unknown {
    try {
        call()
        return undefined
    } catch (error) {
        return error
    }
}

function expectContextRejected(error: unknown, typeName: string): void {
    expect(error).toBeInstanceOf(Error)
    const reason = (error as { errorReason?: { reason?: unknown; typeName?: unknown } }).errorReason
    expect(reason?.reason).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE')
    expect(reason?.typeName).toBe(typeName)
    expect((error as Error).message).toContain('Invalid context, which only the library makes')
}

// What a context of JavaScript has: the members a reader would call, and nothing of the library
const contextOfTheUser = {
    getParam: () => undefined,
    output: 'aggregatedArrayValue',
    originalType: DoubleType,
    requestedType: DoubleType,
    originalSqlDataType: undefined,
    requestedSqlDataType: undefined,
}

describe("a context that the library didn't make", () => {
    test('a parameter added by hand with its type', () => {
        const connection = new DBConnection(new MockQueryRunner(() => []))
        // The cast is the object of JavaScript the types reject
        const error = errorOf(() => connection.queryRunner.addParam([], 1, IntType, contextOfTheUser as unknown as QueryContext))
        expectContextRejected(error, 'queryContext')
    })

    test('each transformation of the next of a type adapter', async () => {
        let captured: DefaultTypeAdapter | undefined
        const capturing: TypeAdapter = {
            transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext, next: DefaultTypeAdapter): unknown {
                captured = next
                return next.transformValueToDB(value, context)
            },
        }
        const connection = new DBConnection(new MockQueryRunner(() => []))
        await connection
            .selectFrom(tThing)
            .where(tThing.id.equals(connection.const(1, 'int', capturing)))
            .select({ id: tThing.id })
            .executeSelectMany()
        const next = captured!
        expect(next).toBeDefined()
        // Each cast is the object of JavaScript the types reject
        expectContextRejected(
            errorOf(() => next.transformValueFromDB(1, contextOfTheUser as unknown as TypeAdapterValueFromDBContext)),
            'typeAdapterContext',
        )
        expectContextRejected(
            errorOf(() => next.transformValueToDB(1, contextOfTheUser as unknown as TypeAdapterValueToDBContext)),
            'typeAdapterContext',
        )
        expectContextRejected(
            errorOf(() => next.transformPlaceholder('$1', contextOfTheUser as unknown as TypeAdapterPlaceholderContext)),
            'typeAdapterContext',
        )
        expectContextRejected(
            errorOf(() => next.transformProjection('value', contextOfTheUser as unknown as TypeAdapterProjectionContext)),
            'typeAdapterContext',
        )
    })

    test('the projection of a float in the JSON of SQL Server', () => {
        class SqlServerDB extends SqlServerConnection<'SqlServerDB'> {
            projectionOf(context: TypeAdapterProjectionContext): string {
                return this.transformProjection('value', context)
            }
        }
        const connection = new SqlServerDB(new MockQueryRunner(() => []))
        // The cast is the object of JavaScript the types reject
        const error = errorOf(() => connection.projectionOf(contextOfTheUser as unknown as TypeAdapterProjectionContext))
        expectContextRejected(error, 'typeAdapterContext')
    })
})
