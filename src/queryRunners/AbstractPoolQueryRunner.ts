import type { BeginTransactionOpts, CommitOpts, ExecutableQueryType, QueryRunner, RollbackOpts, QueryResultOf } from './QueryRunner.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { AbstractQueryRunner } from './AbstractQueryRunner.js'
import type { QueryContext } from './QueryContext.js'
import { hiddenOf } from '../objects/hiddenProperties.js'

/**
 * The base of a query runner over a pool of a driver. Outside a transaction, each query takes a connection of the pool
 * (getConnection), runs on the query runner of that connection (queryRunnerOf), and gives it back (releaseConnection)
 * when it ends. A transaction keeps the connection of its first statement until it ends: the transaction begins on that
 * connection with the statement, not before, so a transaction without statements takes no connection. CONNECTION is
 * the connection of the pool, and RUNNER the query runner over it.
 */
export abstract class AbstractPoolQueryRunner<CONNECTION = unknown, RUNNER extends QueryRunner = QueryRunner> extends AbstractQueryRunner {
    /** The connection the queries of this runner run on: the one of the transaction, or of the queries running outside one */
    private current?: ConnectionUse<CONNECTION, RUNNER> | undefined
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
        return this.takeConnection().then((connection) => {
            const use = this.useConnection(connection)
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
            let committed
            try {
                committed = current.queryRunner.executeCommit(opts, context)
            } catch (error) {
                committed = this.createRejectedPromise<void>(error)
            }
            // The connection is kept when the commit fails, for the rollback that follows
            return committed.then(() => {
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
            let rolledBack
            try {
                rolledBack = current.queryRunner.executeRollback(opts, context)
            } catch (error) {
                rolledBack = this.createRejectedPromise<void>(error)
            }
            return rolledBack.finally(() => {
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
        return this.currentQueryRunner()?.getCurrentNativeConnection()
    }
    /** The query runner the queries of this runner run on: the one of the transaction, or of the queries running outside one */
    protected currentQueryRunner(): RUNNER | undefined {
        return this.current?.queryRunner
    }
    /** The connection of the pool the transaction runs on, once its first statement took one */
    protected transactionConnection(): CONNECTION | undefined {
        const current = this.current
        return current !== undefined && current.queryRunner.isTransactionActive() ? current.connection : undefined
    }

    /** Takes a connection of the pool */
    protected abstract getConnection(): Promise<CONNECTION>
    /** The query runner over a connection just taken from the pool; when it throws, the connection goes back to the pool */
    protected abstract queryRunnerOf(connection: CONNECTION): RUNNER
    /**
     * Gives the connection back to the pool. When the driver does it with a promise, its failure is ignored (see
     * ignoreReleaseFailure)
     */
    protected abstract releaseConnection(connection: CONNECTION): void

    /** A connection of the pool; a driver that fails at once, without a promise, rejects it */
    private takeConnection(): Promise<CONNECTION> {
        try {
            return this.getConnection()
        } catch (error) {
            return this.createRejectedPromise(error)
        }
    }
    /**
     * The connection the query runs on: the one of the transaction, or one taken from the pool (and, inside a
     * transaction, the transaction begun on it), with the query counted on it: the caller calls its ended when it ends
     */
    private getConnectionUse(): Promise<ConnectionUse<CONNECTION, RUNNER>> {
        const current = this.current
        if (!current) {
            return this.takeConnection().then((connection) => {
                const use = this.useConnection(connection)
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
     * Makes the connection just taken from the pool, with its query runner, the current one, with the query counted on
     * it; inside a transaction, with the promise of the transaction begun on it. Throws FORBIDDEN_CONCURRENT_USAGE when
     * another query already took one
     */
    private useConnection(connection: CONNECTION): ConnectionUse<CONNECTION, RUNNER> {
        if (this.current) {
            this.releaseConnection(connection)
            throw new TsSqlProcessingError(
                { reason: 'FORBIDDEN_CONCURRENT_USAGE' },
                'Forbidden concurrent usage of the query runner was detected when it tried to get a database connection from the pool',
            )
        }
        if (this.transactionLevel > 0 && !this.transactionContext) {
            // A transaction begun without a context (only from JavaScript): the query never runs outside it
            this.releaseConnection(connection)
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: this.transactionContext, typeName: 'queryContext' },
                'The transaction of the pool has no context of its query: it was begun without one',
            )
        }
        let queryRunner
        try {
            queryRunner = this.queryRunnerOf(connection)
        } catch (error) {
            this.releaseConnection(connection)
            throw error
        }
        let use = hiddenOf<ConnectionUse<CONNECTION, RUNNER>>(queryRunner, connectionUseKey)
        // One still in use (a query outside the transaction that took it, on a pool that gives the same query runner
        // again) isn't taken: a new one counts the queries of this use
        if (use === undefined || use.poolQueryRunner !== this || !use.released || use.connection !== connection) {
            use = newConnectionUse(this, connection, queryRunner, this.connectionUseEnded)
            if (Object.isExtensible(queryRunner)) {
                Object.defineProperty(queryRunner, connectionUseKey, { value: use, writable: true, configurable: true })
            }
        } else {
            use.released = false
        }
        this.current = use
        use.queries = 1
        // A transaction of this runner always has the context of the call that began it
        const transactionContext = this.transactionContext
        if (this.transactionLevel <= 0 || !transactionContext) {
            use.begun = undefined
            return use
        }
        let begun
        try {
            begun = queryRunner.executeBeginTransaction(this.transactionOpts ?? [], transactionContext)
        } catch (error) {
            begun = this.createRejectedPromise<void>(error)
        }
        use.begun = begun.then(undefined, (error: unknown) => {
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
    private executeCountedQuery<TYPE extends ExecutableQueryType>(
        use: ConnectionUse<CONNECTION, RUNNER>,
        queryType: TYPE,
        query: string,
        params: readonly unknown[],
        context: QueryContext,
    ): Promise<QueryResultOf<TYPE>> {
        let executed
        try {
            executed = use.queryRunner.executeQuery(queryType, query, params, context)
        } catch (error) {
            executed = this.createRejectedPromise<QueryResultOf<TYPE>>(error)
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
    private readonly connectionUseEnded = (use: ConnectionUse<CONNECTION, RUNNER>): void => {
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
            this.releaseConnection(use.connection)
        }
    }
}

const connectionUseKey: unique symbol = Symbol('ts-sql-query.connectionUseKey')

/**
 * A connection taken from the pool by a pool runner, and the queries running on it, which keep it until the last one
 * ends. Kept on the query runner of the connection, to use it again when the pool gives the same connection
 */
type ConnectionUse<CONNECTION, RUNNER extends QueryRunner> = {
    readonly poolQueryRunner: object
    readonly connection: CONNECTION
    readonly queryRunner: RUNNER
    queries: number
    released: boolean
    begun: Promise<void> | undefined
    /** Called when a query on it ends (given to the `finally` of the query, once per use) */
    readonly ended: () => void
}

function newConnectionUse<CONNECTION, RUNNER extends QueryRunner>(
    poolQueryRunner: object,
    connection: CONNECTION,
    queryRunner: RUNNER,
    connectionUseEnded: (use: ConnectionUse<CONNECTION, RUNNER>) => void,
): ConnectionUse<CONNECTION, RUNNER> {
    const use: ConnectionUse<CONNECTION, RUNNER> = {
        poolQueryRunner,
        connection,
        queryRunner,
        queries: 0,
        released: false,
        begun: undefined,
        ended: () => {
            use.queries--
            connectionUseEnded(use)
        },
    }
    return use
}

/**
 * Ignores the failure of a driver to take a connection back into its pool: the query, or the transaction, already ended
 * with its own outcome, and a rejection nobody handles would end the process on Node.js and on Bun
 */
export function ignoreReleaseFailure(): void {}

const queryRunnerOfTheConnectionKey: unique symbol = Symbol('ts-sql-query.queryRunnerOfTheConnectionKey')

/** The query runner an earlier query kept on the connection of the pool with keepQueryRunnerOn */
export function queryRunnerKeptOn(connection: object): QueryRunner | undefined {
    return hiddenOf<QueryRunner>(connection, queryRunnerOfTheConnectionKey)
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
