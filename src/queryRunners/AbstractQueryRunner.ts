import type {
    QueryRunner,
    DatabaseType,
    BeginTransactionOpts,
    CommitOpts,
    RollbackOpts,
    ExecutableQueryType,
    PromiseProvider,
    QueryResultOf,
} from './QueryRunner.js'
import { TsSqlError, TsSqlProcessingError, TsSqlQueryExecutionError } from '../errors/TsSqlError.js'
import type { TsSqlErrorReason } from '../errors/TsSqlErrorReason.js'
import { databaseIsolationLevel } from './transactionIsolationLevel.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../typeSystem/dataTypeNames.js'
import type { QueryContext } from './QueryContext.js'
import { valueForMessage } from '../errors/valueForMessage.js'
import { addResultColumnOf } from './queryRunnerResultColumns.js'

/**
 * The base of every query runner of the library: what all of them do the same way. The promises of the provider
 * (`promise`, the global `Promise` unless a subclass sets another), a transaction run with the begin, commit and
 * rollback of the outermost query runner, the capabilities a query runner has by default, and the reason of an error
 * that is already a `TsSqlError`. See README.md, "The hierarchy".
 */
export abstract class AbstractQueryRunner implements QueryRunner {
    /** The provider of the promises the query runner gives; a subclass with a synchronous provider sets its own */
    protected promise: PromiseProvider

    constructor() {
        this.promise = Promise
    }

    abstract readonly database: DatabaseType
    abstract useDatabase(database: DatabaseType): void
    abstract getNativeRunner(): unknown
    abstract getCurrentNativeConnection(): unknown
    abstract execute<RESULT>(fn: (connection: unknown) => Promise<RESULT>): Promise<RESULT>
    abstract executeQuery<TYPE extends ExecutableQueryType>(
        queryType: TYPE,
        query: string,
        params: readonly unknown[],
        context: QueryContext,
    ): Promise<QueryResultOf<TYPE>>
    abstract executeBeginTransaction(opts: BeginTransactionOpts, context: QueryContext): Promise<void>
    abstract executeCommit(opts: CommitOpts, context: QueryContext): Promise<void>
    abstract executeRollback(opts: RollbackOpts, context: QueryContext): Promise<void>
    abstract isTransactionActive(): boolean
    abstract addParam(params: unknown[], value: unknown, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string

    /** Out parameters only exist on Oracle: a query runner of another database rejects them */
    addOutParam(_params: unknown[], _name: string, _type: DataTypeName | DataTypeClass | undefined, _context: QueryContext): string {
        throw new TsSqlProcessingError({ reason: 'OUT_PARAMS_NOT_SUPPORTED' }, 'Unsupported output parameters')
    }
    /** See QueryRunner: the alias quoted the way the database of the query runner quotes a name */
    addResultColumn(name: string, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        return addResultColumnOf(this.database, name, type, context)
    }

    /**
     * Begins the transaction through the outermost query runner, runs fn, and commits when its promise resolves or
     * rolls back when it rejects, or when the commit fails (the transaction is still open then). When the rollback
     * fails too, the first error is the one given, with the error of the rollback attached when it is a
     * `TsSqlQueryExecutionError`. The commit and the rollback have no options, and the context of the begin.
     */
    executeInTransaction<T>(fn: () => Promise<T>, outermostQueryRunner: QueryRunner, opts: BeginTransactionOpts = [], context: QueryContext): Promise<T> {
        return outermostQueryRunner.executeBeginTransaction(opts, context).then(() => {
            return fn()
                .then((r) => {
                    return outermostQueryRunner.executeCommit([], context).then(() => r)
                })
                .catch((e: unknown) => {
                    return outermostQueryRunner.executeRollback([], context).then(
                        () => {
                            throw e
                        },
                        (rollbackError: unknown) => {
                            // SynchronousPromise also calls this function when the one above throws e
                            if (e instanceof TsSqlQueryExecutionError && rollbackError !== e) {
                                e.attachRollbackError(rollbackError)
                            }
                            throw e
                        },
                    )
                })
        })
    }

    get isMocked(): boolean {
        return false
    }
    get lowLevelTransactionManagementSupported(): boolean {
        return true
    }
    get executeInTransactionCallsBeginAndCommit(): boolean {
        return true
    }
    get nestedTransactionsSupported(): boolean {
        return false
    }

    createResolvedPromise<RESULT>(result: RESULT | PromiseLike<RESULT>): Promise<RESULT> {
        return this.promise.resolve(result)
    }
    createRejectedPromise<RESULT = never>(error: unknown): Promise<RESULT> {
        return this.promise.reject(error)
    }
    executeCombined<R1, R2>(fn1: () => Promise<R1>, fn2: () => Promise<R2>): Promise<[R1, R2]> {
        return fn1().then((r1) => {
            return fn2().then((r2) => [r1, r2])
        })
    }

    /** The reason of a `TsSqlError`, or of an error of the driver (errorReasonOfDriver) */
    getErrorReason(error: unknown): TsSqlErrorReason {
        if (error instanceof TsSqlError) {
            return error.errorReason
        }
        return this.errorReasonOfDriver(error)
    }
    /** A `TsSqlError`, or an error of the driver (isErrorOfDriver) */
    isSqlError(error: unknown): boolean {
        return error instanceof TsSqlError || this.isErrorOfDriver(error)
    }
    /** The reason of an error that isn't a `TsSqlError`: the query runner of a driver asks the mapper of its driver */
    protected errorReasonOfDriver(_error: unknown): TsSqlErrorReason {
        return { reason: 'UNKNOWN' }
    }
    /** Whether an error that isn't a `TsSqlError` is an error of the database: any, but for the query runner of a driver */
    protected isErrorOfDriver(_error: unknown): boolean {
        return true
    }

    /**
     * The isolation level of a transaction as the database writes it, undefined for the one of the database; throws
     * when the database doesn't offer it
     */
    protected getTransactionLevel(opts: BeginTransactionOpts): string | undefined {
        return databaseIsolationLevel(this.database, opts[0])
    }
    /** The access mode of a transaction, undefined for the one of the database; throws when the database doesn't offer it */
    protected getTransactionAccessMode(opts: BeginTransactionOpts): string | undefined {
        const accessMode = opts[1]
        if (!accessMode) {
            return undefined
        }
        if (this.database !== 'sqlite' && (accessMode === 'read write' || accessMode === 'read only')) {
            return accessMode
        }
        throw new TsSqlProcessingError(
            { reason: 'TRANSACTION_ACCESS_MODE_NOT_SUPPORTED', accessMode },
            this.database + " doesn't support the transactions access mode: " + valueForMessage(accessMode),
        )
    }
}

/**
 * The error useDatabase throws for a database the query runner doesn't support: queryRunnerName and supported (the
 * databases it does support) only write its message
 */
export function unsupportedDatabaseError(database: DatabaseType, queryRunnerName: string, supported: string): TsSqlProcessingError {
    return new TsSqlProcessingError(
        { reason: 'UNSUPPORTED_DATABASE', database },
        'Unsupported database: ' + valueForMessage(database) + '. ' + queryRunnerName + ' only supports ' + supported + ' databases',
    )
}

/** Throws the error of useDatabase when the database isn't the one the query runner supports */
export function assertDatabase(database: DatabaseType, supported: DatabaseType, queryRunnerName: string): void {
    if (database !== supported) {
        throw unsupportedDatabaseError(database, queryRunnerName, supported)
    }
}
