// What a type adapter written today reads and writes in each of its contexts keeps its types: the context each method
// receives, what each of its members takes and gives, and what a query runner reads of a parameter and of a column of
// the result. Members can be added to a context; none of these can change.

import { describe, expect, test } from '../../lib/testRunner.js'
import { assertType, type Exact } from '../../lib/assertType.js'
import type {
    ConnectionConfiguration,
    DataTypeClass,
    DataTypeName,
    DefaultTypeAdapter,
    ProjectionComparison,
    ProjectionOutput,
    QueryContext,
    QueryResultColumn,
    SqlDataType,
    TypeAdapter,
    TypeAdapterPlaceholderContext,
    TypeAdapterProjectionContext,
    TypeAdapterValueFromDBContext,
    TypeAdapterValueToDBContext,
} from '#ts-sql-query'

const personal = Symbol('personal')

/** An adapter as a user writes it: every method, reading and writing what its context offers */
const adapter: TypeAdapter = {
    transformValueToDB(value, context, next) {
        assertType<Exact<typeof value, unknown>>()
        assertType<Exact<typeof context, TypeAdapterValueToDBContext>>()
        assertType<Exact<typeof next, DefaultTypeAdapter>>()
        context.setMetadata(personal, true)
        context.setQueryMetadata(personal, true)
        context.forceTypeCast = !context.forceTypeCast
        context.setRequestedType('string')
        context.setRequestedSqlDataType(context.originalSqlDataType)
        return next.transformValueToDB(value, context)
    },
    transformPlaceholder(placeholder, context, next) {
        assertType<Exact<typeof placeholder, string>>()
        assertType<Exact<typeof context, TypeAdapterPlaceholderContext>>()
        context.setMetadata(personal, context.getMetadata(personal))
        return next.transformPlaceholder(placeholder, context)
    },
    transformProjection(sql, context, next) {
        assertType<Exact<typeof sql, string>>()
        assertType<Exact<typeof context, TypeAdapterProjectionContext>>()
        context.comparison = 'value'
        context.setQueryMetadata(personal, context.getQueryMetadata(personal))
        return next.transformProjection(sql, context)
    },
    transformValueFromDB(value, context, next) {
        assertType<Exact<typeof context, TypeAdapterValueFromDBContext>>()
        context.setRequestedType('string')
        return next.transformValueFromDB(value, context)
    },
}

describe('TypeAdapterContextPins', () => {
    test('the-members-of-the-contexts-of-a-type-adapter-keep-their-types', () => {
        type Contexts = TypeAdapterValueToDBContext | TypeAdapterPlaceholderContext | TypeAdapterProjectionContext | TypeAdapterValueFromDBContext
        assertType<Exact<Contexts['connectionConfiguration'], ConnectionConfiguration>>()
        assertType<Exact<Contexts['originalType'], DataTypeClass>>()
        assertType<Exact<Contexts['requestedType'], DataTypeClass>>()
        assertType<Exact<Contexts['originalSqlDataType'], SqlDataType | undefined>>()
        assertType<Exact<Contexts['requestedSqlDataType'], SqlDataType | undefined>>()
        assertType<Exact<TypeAdapterValueToDBContext['setMetadata'], (key: symbol, value: unknown) => void>>()
        assertType<Exact<TypeAdapterValueToDBContext['getMetadata'], (key: symbol) => unknown>>()
        assertType<Exact<TypeAdapterValueToDBContext['setQueryMetadata'], (key: symbol, value: unknown) => void>>()
        assertType<Exact<TypeAdapterValueToDBContext['getQueryMetadata'], (key: symbol) => unknown>>()
        assertType<Exact<TypeAdapterValueToDBContext['forceTypeCast'], boolean>>()
        assertType<Exact<TypeAdapterPlaceholderContext['index'], number | undefined>>()
        assertType<Exact<TypeAdapterPlaceholderContext['valueSentToDB'], unknown>>()
        assertType<Exact<TypeAdapterProjectionContext['output'], ProjectionOutput>>()
        assertType<Exact<TypeAdapterProjectionContext['comparison'], ProjectionComparison>>()
        assertType<Exact<TypeAdapterProjectionContext['setQueryMetadata'], (key: symbol, value: unknown) => void>>()
        assertType<Exact<TypeAdapterValueFromDBContext['output'], ProjectionOutput>>()
        assertType<Exact<Parameters<TypeAdapterProjectionContext['setRequestedSqlDataType']>, [sqlDataType: SqlDataType | undefined]>>()
        assertType<Exact<Parameters<TypeAdapterValueFromDBContext['resetRequestedType']>, []>>()
        expect(typeof adapter.transformProjection).toBe('function')
    })

    test('what-a-query-runner-reads-of-a-parameter-and-of-a-column-keeps-its-types', () => {
        type Param = NonNullable<ReturnType<QueryContext['getParam']>>
        assertType<Exact<Param['originalType'], DataTypeClass | undefined>>()
        assertType<Exact<Param['requestedType'], DataTypeClass | undefined>>()
        assertType<Exact<Param['forceTypeCast'], boolean | undefined>>()
        assertType<Exact<Param['isValueForColumn'], boolean>>()
        assertType<Exact<Param['originalSqlDataType'], SqlDataType | undefined>>()
        assertType<Exact<Param['requestedSqlDataType'], SqlDataType | undefined>>()
        assertType<Exact<Param['getMetadata'], (key: symbol) => unknown>>()
        assertType<Exact<QueryResultColumn['name'], string>>()
        assertType<Exact<QueryResultColumn['path'], string>>()
        assertType<Exact<QueryResultColumn['originalType'], DataTypeClass>>()
        assertType<Exact<QueryResultColumn['requestedType'], DataTypeClass>>()
        assertType<Exact<NonNullable<QueryContext['resultColumns']>, readonly QueryResultColumn[]>>()
        assertType<Exact<ReturnType<QueryContext['getResultColumn']>, QueryResultColumn | undefined>>()
        assertType<Exact<Parameters<TypeAdapterValueToDBContext['setRequestedType']>[0], DataTypeName | DataTypeClass>>()
        expect(true).toBe(true)
    })
})
