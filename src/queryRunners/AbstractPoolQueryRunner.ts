import type { BeginTransactionOpts, CommitOpts, ExecutableQueryType, QueryRunner, RollbackOpts, QueryResultOf } from './QueryRunner.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { AbstractQueryRunner } from './AbstractQueryRunner.js'
import { createQueryContext, type QueryContext } from './QueryContext.js'

/**
 * The base of a query runner over a pool of a driver. Outside a transaction, each query takes a connection of the pool,
 * runs on the query runner of that connection (createQueryRunner), and gives it back (releaseQueryRunner) when it
 * ends. A transaction keeps the connection of its first statement until it ends: the transaction begins on that
 * connection with the statement, not before, so a transaction without statements takes no connection.
 */
export abstract class AbstractPoolQueryRunner extends AbstractQueryRunner {
    /** The connection the queries of this runner run on: the one of the transaction, or of the queries running outside one */
    private current?: ConnectionUse | undefined
    private transactionLevel: number
    private transactionOpts?: BeginTransactionOpts | undefined
    /** The context of the begin of the transaction, for the begin on the connection its first statement takes */
    private transactionContext?: QueryContext | undefined

    constructor() {
        super()
        this.current = undefined
        this.transactionLevel = 0
        this.transactionOpts = undefined
        this.transactionContext = undefined
    }

    execute<RESULT>(fn: (connection: unknown) => Promise<RESULT>): Promise<RESULT> {
        return this.getConnectionUse().then((use) => {
            let executed
            try {
                executed = use.queryRunner.execute(fn)
            } catch (error) {
                executed = this.createRejectedPromise<RESULT>(error)
            }
            return executed.finally(use.ended)
        })
    }
    executeQuery<TYPE extends ExecutableQueryType>(
        queryType: TYPE,
        query: string,
        params: readonly unknown[],
        context: QueryContext,
    ): Promise<QueryResultOf<TYPE>> {
        if (queryType === 'executeConnectionConfiguration' && !this.isTransactionActive()) {
            return this.createRejectedPromise(
                new TsSqlProcessingError(
                    { reason: 'NOT_IN_TRANSACTION' },
                    "You are trying to configure a connection when you didn't request a dedicated connection. Begin a transaction to get a dedicated connection",
                ),
            )
        }
        const current = this.current
        if (current) {
            current.queries++
            return this.executeCountedQuery(current, queryType, query, params, context)
        }
        return this.createQueryRunner().then((queryRunner) => {
            const use = this.useQueryRunner(queryRunner)
            const begun = use.begun
            if (begun) {
                return begun.then(() => this.executeCountedQuery(use, queryType, query, params, context))
            }
            return this.executeCountedQuery(use, queryType, query, params, context)
        })
    }
    executeBeginTransaction(opts: BeginTransactionOpts = [], context: QueryContext): Promise<void> {
        if (!this.nestedTransactionsSupported && this.transactionLevel >= 1) {
            return this.createRejectedPromise(
                new TsSqlProcessingError(
                    { reason: 'NESTED_TRANSACTION_NOT_SUPPORTED' },
                    this.database + " doesn't support nested transactions (using " + this.constructor.name + ')',
                ),
            )
        }
        if (this.transactionLevel <= 0) {
            // The transaction begins on the connection the first query takes from the pool; the options are
            // validated now so an unsupported one fails here, like on the other query runners
            try {
                this.getTransactionLevel(opts)
                this.getTransactionAccessMode(opts)
            } catch (error) {
                return this.createRejectedPromise(error)
            }
            this.transactionLevel = 1
            this.transactionOpts = opts
            this.transactionContext = context
            // A connection still running queries begun outside the transaction never runs its statements: it goes
            // back to the pool when they end, and the transaction takes a connection of its own
            this.detachCurrent()
            return this.createResolvedPromise(undefined)
        } else {
            return this.getConnectionUse()
                .then((use) => {
                    let begun
                    try {
                        begun = use.queryRunner.executeBeginTransaction(opts, context)
                    } catch (error) {
                        begun = this.createRejectedPromise<void>(error)
                    }
                    return begun.finally(use.ended)
                })
                .then(() => {
                    this.transactionLevel++
                })
        }
    }
    executeCommit(opts: CommitOpts = [], context: QueryContext): Promise<void> {
        if (this.transactionLevel <= 0) {
            return this.createRejectedPromise(
                new TsSqlProcessingError({ reason: 'NOT_IN_TRANSACTION' }, 'Not in a transaction, you cannot commit the transaction'),
            )
        }
        const current = this.current
        if (current) {
            return current.queryRunner.executeCommit(opts, context).then(() => {
                this.transactionEnded()
                this.connectionUseEnded(current)
            })
        }
        this.transactionEnded()
        return this.createResolvedPromise(undefined)
    }
    executeRollback(opts: RollbackOpts = [], context: QueryContext): Promise<void> {
        if (this.transactionLevel <= 0) {
            return this.createRejectedPromise(
                new TsSqlProcessingError({ reason: 'NOT_IN_TRANSACTION' }, 'Not in a transaction, you cannot rollback the transaction'),
            )
        }
        const current = this.current
        if (current) {
            return current.queryRunner.executeRollback(opts, context).finally(() => {
                this.transactionEnded()
                this.connectionUseEnded(current)
            })
        }
        this.transactionEnded()
        return this.createResolvedPromise(undefined)
    }
    isTransactionActive(): boolean {
        return this.transactionLevel > 0
    }
    private transactionEnded(): void {
        this.transactionLevel--
        if (this.transactionLevel <= 0) {
            this.transactionLevel = 0
            this.transactionOpts = undefined
            this.transactionContext = undefined
        }
    }

    /** The connection of the transaction, once its first statement took one from the pool */
    getCurrentNativeConnection(): unknown {
        if (!this.current) {
            return undefined
        }
        return this.current.queryRunner.getCurrentNativeConnection()
    }

    /** Takes a connection of the pool and gives the query runner over it */
    protected abstract createQueryRunner(): Promise<QueryRunner>
    /**
     * Gives the connection of the query runner back to the pool. When the driver does it with a promise, its failure is
     * ignored (see ignoreReleaseFailure)
     */
    protected abstract releaseQueryRunner(queryRunner: QueryRunner): void

    /**
     * The connection the query runs on: the one of the transaction, or one taken from the pool (and, inside a
     * transaction, the transaction begun on it), with the query counted on it: the caller calls its ended when it ends
     */
    private getConnectionUse(): Promise<ConnectionUse> {
        const current = this.current
        if (!current) {
            return this.createQueryRunner().then((queryRunner) => {
                const use = this.useQueryRunner(queryRunner)
                const begun = use.begun
                if (begun) {
                    return begun.then(() => use)
                }
                return use
            })
        }
        current.queries++
        return this.createResolvedPromise(current)
    }
    /**
     * Makes the query runner just taken from the pool the current one, with the query counted on it; inside a
     * transaction, with the promise of the transaction begun on it. Throws FORBIDDEN_CONCURRENT_USAGE when another
     * query already took one
     */
    private useQueryRunner(queryRunner: QueryRunner): ConnectionUse {
        if (this.current) {
            this.releaseQueryRunner(queryRunner)
            throw new TsSqlProcessingError(
                { reason: 'FORBIDDEN_CONCURRENT_USAGE' },
                'Forbidden concurrent usage of the query runner was detected when it tried to get a database connection from the pool',
            )
        }
        let use = (queryRunner as { [connectionUseKey]?: ConnectionUse | undefined })[connectionUseKey]
        // One still in use (a query outside the transaction that took it, on a pool that gives the same query runner
        // again) isn't taken: a new one counts the queries of this use
        if (use === undefined || use.poolQueryRunner !== this || !use.released) {
            use = new ConnectionUse(this, queryRunner, this.connectionUseEnded)
            if (Object.isExtensible(queryRunner)) {
                Object.defineProperty(queryRunner, connectionUseKey, { value: use, writable: true, configurable: true })
            }
        } else {
            use.released = false
        }
        this.current = use
        use.queries = 1
        if (this.transactionLevel <= 0) {
            use.begun = undefined
            return use
        }
        use.begun = queryRunner
            .executeBeginTransaction(this.transactionOpts ?? [], this.transactionContext ?? createQueryContext())
            .then(undefined, (error: unknown) => {
                // No transaction began on this connection: it goes back to the pool (when the other queries already on it
                // end), so the rollback the caller issues next has nothing to roll back on it
                if (this.current === use) {
                    this.current = undefined
                }
                use.queries--
                this.connectionUseEnded(use)
                throw error
            })
        return use
    }
    /** Executes the query on the connection, already counted on it */
    private executeCountedQuery(
        use: ConnectionUse,
        queryType: ExecutableQueryType,
        query: string,
        params: readonly unknown[],
        context: QueryContext,
    ): Promise<any> {
        let executed
        try {
            executed = use.queryRunner.executeQuery(queryType, query, params, context)
        } catch (error) {
            executed = this.createRejectedPromise(error)
        }
        return executed.finally(use.ended)
    }
    /** The current connection goes back to the pool when the queries running on it end */
    private detachCurrent(): void {
        const current = this.current
        if (current) {
            this.current = undefined
            this.connectionUseEnded(current)
        }
    }
    /**
     * Gives the connection back to the pool when no query runs on it and, if it is the current one, outside a
     * transaction
     */
    private readonly connectionUseEnded = (use: ConnectionUse): void => {
        if (use.queries > 0) {
            return
        }
        if (use === this.current) {
            if (this.transactionLevel > 0) {
                return
            }
            this.current = undefined
        }
        if (!use.released) {
            use.released = true
            this.releaseQueryRunner(use.queryRunner)
        }
    }
}

const connectionUseKey: unique symbol = Symbol('ts-sql-query.connectionUseKey')

/**
 * A connection taken from the pool by a pool runner, and the queries running on it, which keep it until the last one
 * ends. Kept on the query runner of the connection, to use it again when the pool gives the same connection
 */
class ConnectionUse {
    readonly poolQueryRunner: AbstractPoolQueryRunner
    readonly queryRunner: QueryRunner
    queries: number
    released: boolean
    begun: Promise<void> | undefined
    readonly ended: () => void

    constructor(poolQueryRunner: AbstractPoolQueryRunner, queryRunner: QueryRunner, connectionUseEnded: (use: ConnectionUse) => void) {
        this.poolQueryRunner = poolQueryRunner
        this.queryRunner = queryRunner
        this.queries = 0
        this.released = false
        this.begun = undefined
        this.ended = () => {
            this.queries--
            connectionUseEnded(this)
        }
    }
}

/**
 * Ignores the failure of a driver to take a connection back into its pool: the query, or the transaction, already ended
 * with its own outcome, and a rejection nobody handles would end the process on Node.js and on Bun
 */
export function ignoreReleaseFailure(): void {}

const queryRunnerOfTheConnectionKey: unique symbol = Symbol('ts-sql-query.queryRunnerOfTheConnectionKey')

/** The query runner an earlier query kept on the connection of the pool with keepQueryRunnerOn */
export function queryRunnerKeptOn(connection: object): QueryRunner | undefined {
    return (connection as { [queryRunnerOfTheConnectionKey]?: QueryRunner | undefined })[queryRunnerOfTheConnectionKey]
}

/**
 * Keeps the query runner on the connection of the pool, for the next query that takes the same connection; not on a
 * connection that isn't extensible (a wrapper, a mock), which gets a new query runner each time
 */
export function keepQueryRunnerOn(connection: object, queryRunner: QueryRunner): void {
    if (Object.isExtensible(connection)) {
        Object.defineProperty(connection, queryRunnerOfTheConnectionKey, { value: queryRunner, writable: true, configurable: true })
    }
}
