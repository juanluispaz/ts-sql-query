// Compile-time negative tests for the public helpers that do not belong to a query:
// the type adapters, the deep utilities, the column extractors, sync and the public
// entries. These never execute any SQL: `validate:tests` (tsc) rejects each
// `@ts-expect-error` line.

import { test, expect } from '../../../lib/testRunner.js'
import * as root from '#ts-sql-query'
import * as compat from '#ts-sql-query/v1/dynamicCondition'
import type * as BetterSqlite3QueryRunnerModule from '#ts-sql-query/sqlite/better-sqlite3'
import type * as Sqlite3WasmOO1QueryRunnerModule from '#ts-sql-query/sqlite/sqlite-wasm'
import type { Database as Sqlite3WasmDatabase } from '@sqlite.org/sqlite-wasm'
import type { DBConnection } from '../domain/connection.js'
import { tCountry } from '../domain/connection.js'
import { LocalDatesType, deepOmit, deepPick, type DeepPick, type DeepOmit, sync, extractColumnNamesFrom, extractColumnsFrom, CustomBooleanTypeAdapter, type DefaultTypeAdapter, type TypeAdapter, type ConnectionConfiguration, type QueryResultColumn, MockQueryRunner } from '#ts-sql-query'

declare const connection: DBConnection

// The data types of the values of the user, each one a class of the family of its values
abstract class ReleaseDayType extends LocalDatesType<Date, 'ReleaseDay'> { static override readonly type = 'ReleaseDay' }

// Never called: it only has to compile, so the modules of the query runners come as parameters and nothing is loaded
function _typeNegatives(betterSqlite3: typeof BetterSqlite3QueryRunnerModule, sqlite3WasmOO1: typeof Sqlite3WasmOO1QueryRunnerModule, wasmDb: Sqlite3WasmDatabase) {
    // Rule: the configuration of the connection a query runner reads has the settings of the connection, and only them.
    const configuration: ConnectionConfiguration | undefined = connection.createQueryContext().connectionConfiguration
    void configuration?.compatibilityVersion
    void configuration?.getDateTimeFormat?.('dateTime')
    // @ts-expect-error not a setting of the connection
    void configuration?.database
    if (configuration) {
        // @ts-expect-error the configuration of the connection is read-only
        configuration.compatibilityVersion = 1
    }
    // Rule: the context of SQL written by hand is made by createQueryContext of the connection, with its configuration;
    // no entry exports a function that makes one without it.
    // @ts-expect-error the context of SQL written by hand is made by its connection
    void root.createQueryContext
    // @ts-expect-error the context isn't read from the params: it is the last argument of each method of a query runner
    void root.getQueryContext
    // @ts-expect-error the readers of version 1 are not exported by the paths of version 2
    void root.getQueryExecutionName
    // Rule: the context of a query and of its parameters is read-only.
    const queryContext = connection.createQueryContext()
    // @ts-expect-error the context of a query is read-only
    queryContext.executionName = 'name'
    const paramContext = queryContext.getParam(0)
    if (paramContext) {
        // @ts-expect-error the context of a parameter is read-only
        paramContext.requestedType = 'int'
    }
    // @ts-expect-error the connection of a database is exported by the entry of that database
    void root.SqliteConnection

    // Rule: what a query runner reads of the result columns is read-only.
    const resultColumn = queryContext.getResultColumn('id')
    if (resultColumn) {
        // @ts-expect-error a result column is read-only
        resultColumn.requestedType = root.BigintType
        // @ts-expect-error the type of a result column is its class, not its name
        void (resultColumn.originalType === 'Money')
    }
    // Rule: the mock imitates a query runner of the library by the name of its class.
    new MockQueryRunner(() => undefined, { queryRunner: 'PostgresQueryRunner' })
    new MockQueryRunner(() => undefined, { queryRunner: 'MySql2QueryRunner' })
    // @ts-expect-error the database is the one of the connection that receives the mock
    new MockQueryRunner(() => undefined, { queryRunner: 'MySql2QueryRunner', database: 'mariaDB' })
    // @ts-expect-error not a query runner of the library
    new MockQueryRunner(() => undefined, { queryRunner: 'postgres' })
    // @ts-expect-error a wrapper adds no parameter of its own
    new MockQueryRunner(() => undefined, { queryRunner: 'InterceptorQueryRunner' })
    // Rule: registerSqliteFunctions takes the database of its driver (sqlite-wasm also the module the database was
    // created with), and only the module of each query runner exports it.
    // @ts-expect-error not a better-sqlite3 database
    betterSqlite3.registerSqliteFunctions({})
    // @ts-expect-error sqlite-wasm needs the module the database was created with
    sqlite3WasmOO1.registerSqliteFunctions(wasmDb)
    // @ts-expect-error the root entry doesn't export it
    void root.registerSqliteFunctions
    // Rule: both values of a custom boolean have the same data type.
    new CustomBooleanTypeAdapter(1, 0)
    new CustomBooleanTypeAdapter('yes', 'no')
    // @ts-expect-error a number and a string cannot be mixed
    new CustomBooleanTypeAdapter(1, 'no')

    // Rule: the argument of a transform is what it transforms; the types of the value are in its context, which next
    // receives.
    void ({
        transformValueFromDB(value, context, next) { return next.transformValueFromDB(value, context) },
        transformValueToDB(value, context, next) { return next.transformValueToDB(value, context) },
    } satisfies TypeAdapter)
    void ({
        // @ts-expect-error the type isn't a parameter of a transform: it is in the context
        transformValueFromDB(value: unknown, type: string, next: DefaultTypeAdapter) { return next.transformValueFromDB(value, type) },
        transformValueToDB(value, context, next) { return next.transformValueToDB(value, context) },
    } satisfies TypeAdapter)
    void ({
        transformValueFromDB(value, _context, next) {
            // @ts-expect-error next needs the context
            return next.transformValueFromDB(value)
        },
        transformValueToDB(value, context, next) { return next.transformValueToDB(value, context) },
    } satisfies TypeAdapter)
    // Rule: the original type of a value never changes; the requested one changes only with setRequestedType, which
    // takes a type as a column does: a built-in one by its name, a custom one with which type of the user it is.
    void ({
        transformValueFromDB(value, context, next) {
            context.setRequestedType('localDate')
            return next.transformValueFromDB(value, context)
        },
        transformValueToDB(value, context, next) {
            context.setRequestedType(ReleaseDayType)
            context.resetRequestedType()
            // @ts-expect-error the original type is read-only
            context.originalType = root.StringType
            // @ts-expect-error the requested type changes with setRequestedType
            context.requestedType = root.StringType
            // @ts-expect-error a type of the user is requested by its class, not by its name
            context.setRequestedType('ReleaseDay')
            // @ts-expect-error a type of the user is requested by its class, not by its type of the user
            context.setRequestedType('ownLocalDate')
            // @ts-expect-error nor by its type of the user and its name
            context.setRequestedType('ownLocalDate', 'ReleaseDay')
            // @ts-expect-error the type is its class: it is compared with the class, or by its name with .type
            void (context.requestedType === 'string')
            return next.transformValueToDB(value, context)
        },
        transformPlaceholder(placeholder, context, next) {
            // @ts-expect-error the type of a parameter is requested in transformValueToDB; the placeholder is already written
            context.setRequestedType('string')
            return next.transformPlaceholder(placeholder, context)
        },
    } satisfies TypeAdapter)
    // Rule: whether the database receives the type of a parameter is said in transformValueToDB; transformPlaceholder
    // only reads it, the placeholder is already written.
    void ({
        transformValueFromDB(value, context, next) { return next.transformValueFromDB(value, context) },
        transformValueToDB(value, context, next) {
            context.forceTypeCast = true
            return next.transformValueToDB(value, context)
        },
        transformPlaceholder(placeholder, context, next) {
            // @ts-expect-error forceTypeCast is read-only in transformPlaceholder
            context.forceTypeCast = true
            return next.transformPlaceholder(placeholder, context)
        },
    } satisfies TypeAdapter)
    // Rule: transformValueToDB doesn't know the index of the parameter: the value may be only looked at.
    void ({
        transformValueFromDB(value, context, next) { return next.transformValueFromDB(value, context) },
        transformValueToDB(value, context, next) {
            // @ts-expect-error there is no index in transformValueToDB
            void context.index
            return next.transformValueToDB(value, context)
        },
    } satisfies TypeAdapter)
    // Rule: a type adapter has four transforms; whether the database receives the type of a parameter, what is kept of
    // it and how a projection compares are said in their context, not in methods of their own.
    void ({
        transformValueFromDB(value, context, next) { return next.transformValueFromDB(value, context) },
        transformValueToDB(value, context, next) { return next.transformValueToDB(value, context) },
        // @ts-expect-error forceTypeCast is not a method of a type adapter
        forceTypeCast() { return true },
    } satisfies TypeAdapter)
    void ({
        transformValueFromDB(value, context, next) { return next.transformValueFromDB(value, context) },
        transformValueToDB(value, context, next) { return next.transformValueToDB(value, context) },
        // @ts-expect-error projectionComparison is not a method of a type adapter
        projectionComparison() { return 'value' },
    } satisfies TypeAdapter)

    // Rule: the paths of deepPick and deepOmit are the paths of the object.
    const model = { id: 1, company: { name: 'a' } }
    deepPick(model, ['company.name'])
    deepOmit(model, ['company.name'])
    // @ts-expect-error `company.id` is not a path of the object
    deepPick(model, ['company.id'])
    // @ts-expect-error `company.id` is not a path of the object
    deepOmit(model, ['company.id'])

    // Rule: deepPick, deepOmit and the column extractors take an object, never null.
    // @ts-expect-error null is not an object
    deepPick(null, [])
    // @ts-expect-error null is not an object
    deepOmit(null, [])
    // @ts-expect-error null is not an object
    extractColumnsFrom(null)
    // @ts-expect-error null is not an object
    extractColumnNamesFrom(null)

    // Rule: only a column of the object can be excluded.
    extractColumnsFrom(tCountry, ['name'])
    // @ts-expect-error `id` is not a column of the table
    extractColumnsFrom(tCountry, ['id'])

    // Rule: the paths of the deep types are not validated, an unknown path selects nothing.
    const noKeys: keyof DeepPick<typeof model, 'unknown'> extends never ? true : false = true
    const allKeys: keyof DeepOmit<typeof model, 'unknown'> extends 'id' | 'company' ? true : false = true
    void noKeys
    void allKeys

    // Rule: sync takes a promise.
    // @ts-expect-error 1 is not a promise
    sync(1)

    // Rule: IDEncrypter stays out of the root entry, it is only at its path of version 1.
    // @ts-expect-error not exported by the root entry
    void root.IDEncrypter
    // Rule: the compatibility entry only keeps the surface it had; the model helpers are at the new subpaths.
    // @ts-expect-error not exported by the compatibility entry
    void compat.deepPick
}

// Never called: the contexts of a query and of the type adapters are received, read and passed on, and SQL written by
// hand takes the context of its connection
function _contextsTheUserReceives(connection: DBConnection, runner: root.QueryRunner) {
    const context: root.QueryContext = connection.createQueryContext()
    const placeholder: string = runner.addParam([], 1, 'int', context)
    const alias: string = runner.addResultColumn('id', 'int', context)
    void runner.executeQuery('selectManyRows', 'select ' + placeholder + ' as ' + alias, [], context)
    const param: root.QueryParam | undefined = context.getParam(0)
    const column: root.QueryResultColumn | undefined = context.getResultColumn('id')
    void [param?.requestedType, column?.requestedType, context.resultColumns?.length, context.connectionConfiguration.compatibilityVersion]
    new root.MockQueryRunner((_queryType, _query, _params, _index, received) => {
        const kept: root.QueryContext = received
        return kept.executionName
    })
    class PassingInterceptor extends root.InterceptorQueryRunner<undefined> {
        override onQuery(_queryType: root.QueryType, query: string, params: readonly unknown[], received: root.QueryContext): undefined {
            void runner.executeQuery('selectManyRows', query, [...params], received)
            return undefined
        }
        override onQueryResult(_queryType: root.QueryType, _query: string, _params: readonly unknown[], _result: unknown, _payload: undefined, received: root.QueryContext): void {
            void received.getParam(0)?.originalType
        }
        override onQueryError(_queryType: root.QueryType, _query: string, _params: readonly unknown[], _error: unknown, _payload: undefined, received: root.QueryContext): void {
            void runner.executeRollback([], received)
        }
    }
    void new PassingInterceptor(runner)
    new root.LoggingQueryRunner(
        {
            onQuery(_queryType, query, params, _timestamps, received) {
                void runner.executeQuery('selectManyRows', query, [...params], received)
            },
        },
        runner,
    )
    void ({
        transformValueToDB(value, received, next) {
            const kept: root.TypeAdapterValueToDBContext = received
            return next.transformValueToDB(value, kept)
        },
        transformProjection(sql, received, next) {
            const kept: root.TypeAdapterProjectionContext = received
            return next.transformProjection(sql, kept)
        },
    } satisfies root.TypeAdapter)
}

// Never called: only the library makes a context, of a query, of its parameters and columns, or of a type adapter; an
// object or a class of the user isn't one, so a type adapter is tested through a query
function _contextsOnlyTheLibraryMakes(configuration: ConnectionConfiguration, runner: root.QueryRunner) {
    const fields = {
        executionName: undefined,
        executionMetadata: undefined,
        executionSource: undefined,
        executionStack: undefined,
        functionExecutingQuery: undefined,
        isSelectPageCount: false,
        resultColumns: undefined,
        getResultColumn: () => undefined,
        connectionConfiguration: configuration,
        getParam: () => undefined,
        getMetadata: () => undefined,
    }
    // @ts-expect-error a context of a query is made by the library
    const queryContext: root.QueryContext = fields
    // @ts-expect-error nor is a copy of one a context
    const copy: root.QueryContext = { ...fields }
    // @ts-expect-error a parameter of a context is made by the library
    const param: root.QueryParam = { originalType: undefined, requestedType: undefined, forceTypeCast: undefined, isValueForColumn: false, originalSqlDataType: undefined, requestedSqlDataType: undefined, getMetadata: () => undefined }
    // @ts-expect-error a column of the result is made by the library
    const column: QueryResultColumn = { name: 'id', path: 'id', originalType: root.IntType, requestedType: root.IntType, originalSqlDataType: undefined, requestedSqlDataType: undefined, getMetadata: () => undefined }
    // @ts-expect-error a class of the user isn't a context of a query
    class UserQueryContext implements root.QueryContext {
        readonly executionName = undefined
        readonly executionMetadata = undefined
        readonly executionSource = undefined
        readonly executionStack = undefined
        readonly functionExecutingQuery = undefined
        readonly isSelectPageCount = false
        readonly resultColumns = undefined
        readonly connectionConfiguration = configuration
        getResultColumn(_name: string): undefined {
            return undefined
        }
        getParam(_index: number): undefined {
            return undefined
        }
        getMetadata(_key: symbol): unknown {
            return undefined
        }
    }
    // @ts-expect-error a query runner receives the context of the library
    void runner.executeQuery('selectManyRows', 'select 1', [], new UserQueryContext())
    // @ts-expect-error a context of a type adapter is made by the library: an adapter is tested through a query
    const adapterContext: root.TypeAdapterContext = { connectionConfiguration: configuration, originalType: root.IntType, requestedType: root.IntType, originalSqlDataType: undefined, requestedSqlDataType: undefined }
    void [queryContext, copy, param, column, adapterContext]
}

test('public-surface-negative-types', () => {
    expect(typeof _typeNegatives).toBe('function')
    expect(typeof _contextsTheUserReceives).toBe('function')
    expect(typeof _contextsOnlyTheLibraryMakes).toBe('function')
})
