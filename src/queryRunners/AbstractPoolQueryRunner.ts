import type { BeginTransactionOpts, CommitOpts, ExecutableQueryType, QueryRunner, RollbackOpts } from './QueryRunner.js'
import { TsSqlProcessingError } from "../TsSqlError.js"
import { AbstractQueryRunner } from './AbstractQueryRunner.js'

/**
 * The base of a query runner over a pool of a driver. Outside a transaction, each query takes a connection of the pool,
 * runs on the query runner of that connection (createQueryRunner), and gives it back (releaseQueryRunner) when it
 * ends. A transaction keeps the connection of its first statement until it ends: the transaction begins on that
 * connection with the statement, not before, so a transaction without statements takes no connection.
 */
export abstract class AbstractPoolQueryRunner extends AbstractQueryRunner {
    private currentQueryRunner?: QueryRunner | undefined
    /** The queries and functions running on the current query runner, which keep it until the last one ends */
    private queriesOnCurrent = 0
    private transactionLevel = 0
    private transactionOpts?: BeginTransactionOpts | undefined

    execute<RESULT>(fn: (connection: unknown) => Promise<RESULT>): Promise<RESULT> {
        return this.getQueryRunner().then(queryRunner => {
            let executed
            try {
                executed = queryRunner.execute(fn)
            } catch (error) {
                executed = this.createRejectedPromise<RESULT>(error)
            }
            return executed.finally(this.queryEnded)
        })
    }
    executeQuery(queryType: ExecutableQueryType, query: string, params: any[]): Promise<any> {
        if (queryType === 'executeConnectionConfiguration' && !this.isTransactionActive()) {
            return this.createRejectedPromise(new TsSqlProcessingError({ reason: 'NOT_IN_TRANSACTION' }, "You are trying to configure a connection when you didn't request a dedicated connection. Begin a transaction to get a dedicated connection"))
        }
        const currentQueryRunner = this.currentQueryRunner
        if (currentQueryRunner) {
            this.queriesOnCurrent++
            return this.executeCountedQuery(currentQueryRunner, queryType, query, params)
        }
        return this.createQueryRunner().then(queryRunner => {
            const begun = this.useQueryRunner(queryRunner)
            if (begun) {
                return begun.then(() => this.executeCountedQuery(queryRunner, queryType, query, params))
            }
            return this.executeCountedQuery(queryRunner, queryType, query, params)
        })
    }
    executeBeginTransaction(opts: BeginTransactionOpts = []): Promise<void> {
        if (!this.nestedTransactionsSupported && this.transactionLevel >= 1) {
            return this.createRejectedPromise(new TsSqlProcessingError({ reason: 'NESTED_TRANSACTION_NOT_SUPPORTED' }, this.database + " doesn't support nested transactions (using " + this.constructor.name + ")"))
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
            return this.createResolvedPromise(undefined)
        } else {
            return this.getQueryRunner().then(queryRunner => {
                let begun
                try {
                    begun = queryRunner.executeBeginTransaction(opts)
                } catch (error) {
                    begun = this.createRejectedPromise<void>(error)
                }
                return begun.finally(this.queryEnded)
            }).then(() => {
                this.transactionLevel++
            })
        }
    }
    executeCommit(opts: CommitOpts = []): Promise<void> {
        if (this.transactionLevel <= 0) {
            return this.createRejectedPromise(new TsSqlProcessingError({ reason: 'NOT_IN_TRANSACTION' }, 'Not in a transaction, you cannot commit the transaction'))
        }
        if (this.currentQueryRunner) {
            return this.currentQueryRunner.executeCommit(opts).then(() => {
                this.transactionEnded()
                this.releaseIfNeeded()
            })
        }
        this.transactionEnded()
        return this.createResolvedPromise(undefined)
    }
    executeRollback(opts: RollbackOpts = []): Promise<void> {
        if (this.transactionLevel <= 0) {
            return this.createRejectedPromise(new TsSqlProcessingError({ reason: 'NOT_IN_TRANSACTION' }, 'Not in a transaction, you cannot rollback the transaction'))
        }
        if (this.currentQueryRunner) {
            return this.currentQueryRunner.executeRollback(opts).finally(() => {
                this.transactionEnded()
                this.releaseIfNeeded()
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
        }
    }

    /** The connection of the transaction, once its first statement took one from the pool */
    getCurrentNativeConnection(): unknown {
        if (!this.currentQueryRunner) {
            return undefined
        }
        return this.currentQueryRunner.getCurrentNativeConnection()
    }

    /** Takes a connection of the pool and gives the query runner over it */
    protected abstract createQueryRunner(): Promise<QueryRunner>
    /**
     * Gives the connection of the query runner back to the pool. When the driver does it with a promise, its failure is
     * ignored (see ignoreReleaseFailure)
     */
    protected abstract releaseQueryRunner(queryRunner: QueryRunner): void

    /**
     * The query runner of the connection the query runs on: the one of the transaction, or one taken from the pool
     * (and, inside a transaction, the transaction begun on it), counted in queriesOnCurrent: the caller calls
     * queryEnded when it ends
     */
    private getQueryRunner(): Promise<QueryRunner> {
        if (!this.currentQueryRunner) {
            return this.createQueryRunner().then(queryRunner => {
                const begun = this.useQueryRunner(queryRunner)
                if (begun) {
                    return begun.then(() => queryRunner)
                }
                return queryRunner
            })
        }
        this.queriesOnCurrent++
        return this.createResolvedPromise(this.currentQueryRunner)
    }
    /**
     * Makes the query runner just taken from the pool the current one; inside a transaction, the promise of the
     * transaction begun on it. Throws FORBIDDEN_CONCURRENT_USAGE when another query already took one
     */
    private useQueryRunner(queryRunner: QueryRunner): Promise<void> | undefined {
        if (this.currentQueryRunner) {
            this.releaseQueryRunner(queryRunner)
            throw new TsSqlProcessingError({ reason: 'FORBIDDEN_CONCURRENT_USAGE' }, 'Forbidden concurrent usage of the query runner was detected when it tried to get a database connection from the pool')
        }
        this.currentQueryRunner = queryRunner
        this.queriesOnCurrent++
        if (this.transactionLevel <= 0) {
            return undefined
        }
        return queryRunner.executeBeginTransaction(this.transactionOpts).then(undefined, (error) => {
            // No transaction began on this connection: give it back, so the rollback the caller issues next has
            // nothing to roll back on it
            this.queriesOnCurrent--
            if (this.currentQueryRunner === queryRunner) {
                this.currentQueryRunner = undefined
            }
            this.releaseQueryRunner(queryRunner)
            throw error
        })
    }
    /** Executes the query on the query runner, already counted in queriesOnCurrent */
    private executeCountedQuery(queryRunner: QueryRunner, queryType: ExecutableQueryType, query: string, params: any[]): Promise<any> {
        let executed
        try {
            executed = queryRunner.executeQuery(queryType, query, params)
        } catch (error) {
            executed = this.createRejectedPromise(error)
        }
        return executed.finally(this.queryEnded)
    }
    private readonly queryEnded = (): void => {
        this.queriesOnCurrent--
        this.releaseIfNeeded()
    }
    /** Outside a transaction and with no query running on it, gives the connection back to the pool */
    private releaseIfNeeded(): void {
        if (this.transactionLevel <= 0 && this.queriesOnCurrent <= 0 && this.currentQueryRunner) {
            this.releaseQueryRunner(this.currentQueryRunner)
            this.currentQueryRunner = undefined
        }
    }
}

/**
 * Ignores the failure of a driver to take a connection back into its pool: the query, or the transaction, already ended
 * with its own outcome, and a rejection nobody handles would end the process on Node.js
 */
export function ignoreReleaseFailure(): void {
}

const queryRunnerOfTheConnection = Symbol('queryRunnerOfTheConnection')

/** The query runner an earlier query kept on the connection of the pool with keepQueryRunnerOn */
export function queryRunnerKeptOn(connection: object): QueryRunner | undefined {
    return (connection as { [queryRunnerOfTheConnection]?: QueryRunner | undefined })[queryRunnerOfTheConnection]
}

/**
 * Keeps the query runner on the connection of the pool, for the next query that takes the same connection; not on a
 * connection that isn't extensible (a wrapper, a mock), which gets a new query runner each time
 */
export function keepQueryRunnerOn(connection: object, queryRunner: QueryRunner): void {
    if (Object.isExtensible(connection)) {
        Object.defineProperty(connection, queryRunnerOfTheConnection, { value: queryRunner, writable: true, configurable: true })
    }
}
