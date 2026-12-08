import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { propertyOf } from '../objects/plainObjects.js'
import type { QueryContext } from './QueryContext.js'
import { SqlTransactionQueryRunner } from './SqlTransactionQueryRunner.js'
import { lastStatementIsASelectError, severalStatementsReadError } from './ManagedTransactionQueryRunner.js'
import type { GivenSqlConnection } from './givenSqlConnection.js'
import type { BeginTransactionOpts, QueryRunner } from './QueryRunner.js'

/**
 * What the query runner uses of a `Sql` of the driver: a statement with its params, as the SQL is written. The params
 * are only read by the driver (postgres.js and Bun SQL keep them in the query they build): the ones of the query, shared
 * by its executions, are given as they are
 */
export interface UnsafeSql {
    unsafe(query: string, params?: readonly unknown[]): Promise<unknown>
}

/** What the query runner uses of the `Sql` it was created with: it reserves a connection of the pool */
export interface ReservingUnsafeSql<RESERVED extends UnsafeSql> extends UnsafeSql {
    reserve(): Promise<RESERVED>
}

/**
 * The base of the query runners over a `Sql` of a driver that reserves connections from its pool and begins a
 * transaction by itself in the function it receives (`begin`): postgres.js and Bun SQL. The `Sql` given to the
 * constructor is a pool, a connection reserved from it or a transaction begun with it. executeInTransaction runs the
 * transaction in the function the driver receives; a transaction begun with executeBeginTransaction runs, with SQL, on a
 * connection reserved from the pool until it ends.
 *
 * A subclass runs the queries (on getSql) and begins the transaction of the driver (beginNativeTransaction). It gives
 * the constructor the `Sql` it was created with, and the same `Sql` as the pool or as the reserved connection it is,
 * each with its type. It doesn't declare again connection, transaction or lowLevelTransaction: a field declared in a
 * subclass is set to undefined after the constructor of the base.
 */
export abstract class AbstractReservingSqlQueryRunner<
    CONNECTION extends UnsafeSql,
    POOL extends ReservingUnsafeSql<RESERVED>,
    TRANSACTION extends UnsafeSql,
    RESERVED extends UnsafeSql,
> extends SqlTransactionQueryRunner {
    /** The `Sql` of the driver the query runner was created with: a pool, a reserved connection or a transaction */
    readonly connection: CONNECTION
    /** The transaction of the driver that executeInTransaction runs in, while it runs */
    transaction?: TRANSACTION | undefined
    /** The connection reserved from the pool for a transaction begun with executeBeginTransaction, until it ends */
    lowLevelTransaction?: RESERVED | undefined
    /** What the `Sql` given to the constructor is: a pool, a reserved connection or a transaction */
    protected readonly givenConnection: GivenSqlConnection
    /** The `Sql` the query runner was created with when it is a pool */
    protected readonly pool: POOL | undefined
    /** The `Sql` the query runner was created with when it is a connection the caller reserved */
    private readonly givenReserved: RESERVED | undefined

    /** pool and reserved: connection, when it is a pool or a reserved connection; undefined for a transaction */
    constructor(connection: CONNECTION, pool: POOL | undefined, reserved: RESERVED | undefined) {
        super()
        this.connection = connection
        this.pool = pool
        this.givenReserved = reserved
        this.givenConnection = pool !== undefined ? 'pool' : reserved !== undefined ? 'reserved' : 'transaction'
    }
    getNativeRunner(): CONNECTION {
        return this.connection
    }
    /** The `Sql` a query runs on: the one of the transaction, or the one the query runner was created with */
    protected getSql(): CONNECTION | TRANSACTION | RESERVED {
        return this.transaction || this.lowLevelTransaction || this.connection
    }
    execute<RESULT>(fn: (connection: unknown) => Promise<RESULT>): Promise<RESULT> {
        const transaction = this.transaction || this.lowLevelTransaction
        if (transaction) {
            return fn(transaction)
        }
        const pool = this.pool
        if (pool === undefined) {
            // A connection the caller reserved, or a transaction the caller began: it already is a dedicated one
            return fn(this.connection)
        }
        // Outside a transaction, a connection reserved for fn alone
        return pool.reserve().then((reserved) =>
            fn(reserved).finally(() => {
                this.releaseReservedConnection(reserved)
            }),
        )
    }
    /**
     * Gives a connection the query runner reserved back to the pool. When the driver does it with a promise, its failure
     * is ignored (see ignoreReleaseFailure)
     */
    protected abstract releaseReservedConnection(reserved: RESERVED): void
    /** The name of the driver, in the messages of the errors */
    protected abstract driverName(): string
    /** The name of the query runner in the messages of the errors executeInTransaction gives */
    protected nameInTransactionErrors(): string {
        return this.constructor.name
    }
    /**
     * Whether, once the statement that begins a transaction ran on its reserved connection, another transaction already
     * began on the query runner: a concurrent use of it
     */
    protected isOtherTransactionBegun(): boolean {
        return !!this.transaction || !!this.lowLevelTransaction
    }
    protected override executeBeginTransactionQuery(query: string, params: readonly unknown[], _context: QueryContext): Promise<void> {
        return this.reserveForTransaction().then((reserved) => {
            return reserved.unsafe(query, params).then(
                () => {
                    if (this.isOtherTransactionBegun()) {
                        const error = new TsSqlProcessingError(
                            { reason: 'FORBIDDEN_CONCURRENT_USAGE' },
                            'Forbidden concurrent usage of the query runner was detected when it tried to start a transaction',
                        )
                        const releaseAndReject = () => {
                            this.releaseReserved(reserved)
                            return this.createRejectedPromise(error)
                        }
                        return reserved.unsafe('rollback', []).then(releaseAndReject, releaseAndReject)
                    }
                    this.lowLevelTransaction = reserved
                    return undefined
                },
                (error: unknown) => {
                    this.releaseReserved(reserved)
                    return this.createRejectedPromise(error)
                },
            )
        })
    }
    protected override executeCommitQuery(query: string, params: readonly unknown[], _context: QueryContext): Promise<void> {
        const transaction = this.lowLevelTransaction
        if (!transaction) {
            return this.createRejectedPromise(
                new TsSqlProcessingError({ reason: 'NOT_IN_TRANSACTION' }, 'Not in a low level transaction, you cannot commit the transaction'),
            )
        }

        return transaction.unsafe(query, params).then((result: unknown) => {
            // The connection is kept when the commit fails, for the rollback that follows
            this.checkCommit(propertyOf(result, 'command'))
            this.lowLevelTransaction = undefined
            this.releaseReserved(transaction)
            return undefined
        })
    }
    protected override executeRollbackQuery(query: string, params: readonly unknown[], _context: QueryContext): Promise<void> {
        const transaction = this.lowLevelTransaction
        if (!transaction) {
            return this.createRejectedPromise(
                new TsSqlProcessingError({ reason: 'NOT_IN_TRANSACTION' }, 'Not in a low level transaction, you cannot rollback the transaction'),
            )
        }
        return transaction.unsafe(query, params).then(
            () => {
                this.lowLevelTransaction = undefined
                this.releaseReserved(transaction)
                return undefined
            },
            (error: unknown) => {
                this.lowLevelTransaction = undefined
                this.releaseReserved(transaction)
                return this.createRejectedPromise(error)
            },
        )
    }
    /** Checks the answer to the commit, the transaction being committed when it doesn't throw */
    protected checkCommit(_command: unknown): void {}
    protected override rollbackAlreadyDoneByTheDatabase(): void {
        const transaction = this.lowLevelTransaction
        if (transaction) {
            this.lowLevelTransaction = undefined
            this.releaseReserved(transaction)
        }
    }
    private reserveForTransaction(): Promise<RESERVED> {
        const pool = this.pool
        if (pool !== undefined) {
            return pool.reserve()
        }
        const reserved = this.givenReserved
        if (reserved !== undefined) {
            return this.createResolvedPromise(reserved)
        }
        return this.createRejectedPromise(transactionInsideGivenTransactionError(this.constructor.name, this.driverName()))
    }
    private releaseReserved(reserved: RESERVED): void {
        // A connection the caller reserved is theirs to release
        if (reserved !== this.givenReserved) {
            this.releaseReservedConnection(reserved)
        }
    }
    override isTransactionActive(): boolean {
        return !!this.transaction || !!this.lowLevelTransaction || super.isTransactionActive()
    }
    /**
     * Whether the driver begins and commits the transaction of executeInTransaction by itself, in the function it
     * receives; otherwise it goes through executeBeginTransaction and executeCommit
     */
    protected driverBeginsTheTransaction(): boolean {
        return true
    }
    override get executeInTransactionCallsBeginAndCommit(): boolean {
        return !this.driverBeginsTheTransaction()
    }
    override executeInTransaction<T>(
        fn: () => Promise<T>,
        outermostQueryRunner: QueryRunner,
        opts: BeginTransactionOpts = [],
        context: QueryContext,
    ): Promise<T> {
        if (!this.driverBeginsTheTransaction()) {
            return super.executeInTransaction(fn, outermostQueryRunner, opts, context)
        }
        if (this.transaction || this.lowLevelTransaction) {
            return this.createRejectedPromise(
                new TsSqlProcessingError(
                    { reason: 'NESTED_TRANSACTION_NOT_SUPPORTED' },
                    'Nested transactions are not supported by ' + this.nameInTransactionErrors(),
                ),
            )
        }
        if (this.givenConnection === 'transaction') {
            return this.createRejectedPromise(transactionInsideGivenTransactionError(this.nameInTransactionErrors(), this.driverName()))
        }
        let options
        try {
            options = this.createBeginTransactionOptions(opts)
        } catch (error) {
            return this.createRejectedPromise(error)
        }
        // The driver begins and commits the transaction. When one of its statements failed, the database may have rolled
        // it back by itself (PostgreSQL answers the commit with ROLLBACK; Bun SQL would commit it anyway): the
        // transaction fails with that, caused by the statement that failed, as the transactions of the other query
        // runners, and the driver rolls it back
        const callback = (transaction: TRANSACTION) => {
            if (this.transaction || this.lowLevelTransaction) {
                return this.createRejectedPromise(
                    new TsSqlProcessingError(
                        { reason: 'FORBIDDEN_CONCURRENT_USAGE' },
                        'Forbidden concurrent usage of the query runner was detected when it tried to start a transaction',
                    ),
                )
            }
            this.transaction = transaction
            const result = fn()
            return result
                .then((value) => {
                    const error = this.transactionOutcome.failureOfTheTransaction()
                    if (error) {
                        throw error
                    }
                    return value
                })
                .finally(() => {
                    this.transaction = undefined
                    this.transactionOutcome.transactionEnded()
                })
        }
        try {
            return this.beginNativeTransaction(opts, options, callback)
        } catch (error) {
            return this.createRejectedPromise(error)
        }
    }
    /**
     * Runs callback in a transaction the driver begins (`begin`), with the options of the transaction when there are
     * some
     */
    protected abstract beginNativeTransaction<T>(
        opts: BeginTransactionOpts,
        options: string | undefined,
        callback: (transaction: TRANSACTION) => Promise<T>,
    ): Promise<T>
}

function transactionInsideGivenTransactionError(queryRunnerName: string, driverName: string): TsSqlProcessingError {
    return new TsSqlProcessingError(
        { reason: 'NESTED_TRANSACTION_NOT_SUPPORTED' },
        queryRunnerName + ' was created with a transaction of ' + driverName + ", and a transaction can't begin inside it",
    )
}

/**
 * The rows of the result of a query, as the driver gives them: an array with its count. SQL of several statements
 * without params (written by hand) gives an array with the result of each one, without a count of its own: it rejects,
 * once it ran
 */
export function rowsOfOneStatement<RESULT>(result: RESULT): RESULT {
    if (Array.isArray(result) && propertyOf(result, 'count') === undefined && Array.isArray(result[0])) {
        throw severalStatementsReadError()
    }
    return result
}

/**
 * The number of rows an insert, an update or a delete changed, as the driver counts them (the count of the result of
 * unsafe); 0 for a statement whose command tag has no number (a create table), whose count postgres.js gives as null.
 * SQL of several statements without params (written by hand) gives the result of each one, without a count of its own:
 * the count is the one of the last statement, as on SQL Server. A last statement that is a select (its command, as
 * postgres.js and Bun SQL give it) rejects: the statements ran, and its count is the number of its rows, not of
 * changed rows
 */
export function changedRowsOf(result: unknown): number {
    const statement = lastStatementOf(result)
    if (propertyOf(statement, 'command') === 'SELECT') {
        throw lastStatementIsASelectError()
    }
    const count = propertyOf(statement, 'count')
    return typeof count === 'number' ? count : 0
}

/**
 * The result of the last statement: the result itself, or the last one of the results of several statements, an array
 * without a count of its own
 */
function lastStatementOf(result: unknown): unknown {
    if (Array.isArray(result) && result.length > 0 && propertyOf(result, 'count') === undefined) {
        const last: unknown = result[result.length - 1]
        if (Array.isArray(last)) {
            return last
        }
    }
    return result
}
