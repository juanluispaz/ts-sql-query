import type { BeginTransactionOpts, CommitOpts, ExecutableQueryType, QueryRunner, QueryType, RollbackOpts, QueryResultOf } from './QueryRunner.js'
import { ChainedQueryRunner } from './ChainedQueryRunner.js'
import type { QueryContext } from './QueryContext.js'

/**
 * A query runner that wraps another and calls your code around each query and each statement of a transaction:
 * onQuery before it runs, and onQueryResult or onQueryError when it ends. What onQuery returns, the payload, reaches
 * the other two, so data of a query (like when it began) goes from one call to the next without being kept anywhere
 * else. A statement of a transaction has an empty query, and its options as the params. Each call receives the
 * context of the query last: what the library knows of it (where it was executed, the name and metadata given to it,
 * the types of its params and of the columns of its result).
 *
 * When the driver begins and ends a transaction by itself (executeInTransactionCallsBeginAndCommit is false), the
 * begin, the commit and the rollback are shown as if they had run: onQuery and onQueryResult one after the other.
 */
export abstract class InterceptorQueryRunner<PAYLOAD, T extends QueryRunner = QueryRunner> extends ChainedQueryRunner<T> {
    /** Called before the query runs; what it returns reaches onQueryResult or onQueryError */
    abstract onQuery(queryType: QueryType, query: string, params: readonly unknown[], context: QueryContext): PAYLOAD
    /** Called when the query ends, with its result, as executeQuery of the query runner gives it */
    abstract onQueryResult(queryType: QueryType, query: string, params: readonly unknown[], result: unknown, payload: PAYLOAD, context: QueryContext): void
    /** Called when the query fails, with its error; the error reaches the caller afterwards */
    abstract onQueryError(queryType: QueryType, query: string, params: readonly unknown[], error: unknown, payload: PAYLOAD, context: QueryContext): void

    override executeQuery<TYPE extends ExecutableQueryType>(
        queryType: TYPE,
        query: string,
        params: readonly unknown[],
        context: QueryContext,
    ): Promise<QueryResultOf<TYPE>> {
        const payload = this.onQuery(queryType, query, params, context)
        return intercepted(this, queryType, query, params, context, payload, this.queryRunner.executeQuery(queryType, query, params, context))
    }
    override executeBeginTransaction(opts: BeginTransactionOpts = [], context: QueryContext): Promise<void> {
        const payload = this.onQuery('beginTransaction', '', opts, context)
        return intercepted(this, 'beginTransaction', '', opts, context, payload, this.queryRunner.executeBeginTransaction(opts, context))
    }
    override executeCommit(opts: CommitOpts = [], context: QueryContext): Promise<void> {
        const payload = this.onQuery('commit', '', opts, context)
        return intercepted(this, 'commit', '', opts, context, payload, this.queryRunner.executeCommit(opts, context))
    }
    override executeRollback(opts: RollbackOpts = [], context: QueryContext): Promise<void> {
        const payload = this.onQuery('rollback', '', opts, context)
        return intercepted(this, 'rollback', '', opts, context, payload, this.queryRunner.executeRollback(opts, context))
    }
    override executeInTransaction<R>(
        fn: () => Promise<R>,
        outermostQueryRunner: QueryRunner,
        opts: BeginTransactionOpts = [],
        context: QueryContext,
    ): Promise<R> {
        if (this.queryRunner.executeInTransactionCallsBeginAndCommit) {
            return this.queryRunner.executeInTransaction(fn, outermostQueryRunner, opts, context)
        }
        let begun = false
        return this.queryRunner
            .executeInTransaction(
                () => {
                    begun = true
                    this.statementShown('beginTransaction', opts, context)
                    return fn()
                },
                outermostQueryRunner,
                opts,
                context,
            )
            .then(
                (r) => {
                    try {
                        this.statementShown('commit', [], context)
                    } catch {
                        // The transaction already ended as it did
                    }
                    return r
                },
                (e: unknown) => {
                    if (!begun) {
                        // The transaction was refused: there is nothing to roll back
                        throw e
                    }
                    try {
                        this.statementShown('rollback', [], context)
                    } catch {
                        // The error of the transaction is the one given
                    }
                    throw e
                },
            )
    }
    /** A statement of a transaction the driver ran by itself, shown as if it had run through this query runner */
    private statementShown(queryType: 'beginTransaction' | 'commit' | 'rollback', params: readonly unknown[], context: QueryContext): void {
        const payload = this.onQuery(queryType, '', params, context)
        this.onQueryResult(queryType, '', params, undefined, payload, context)
    }
}

function intercepted<PAYLOAD, R>(
    runner: InterceptorQueryRunner<PAYLOAD, QueryRunner>,
    queryType: QueryType,
    query: string,
    params: readonly unknown[],
    context: QueryContext,
    payload: PAYLOAD,
    execution: Promise<R>,
): Promise<R> {
    return execution.then(
        (r) => {
            try {
                runner.onQueryResult(queryType, query, params, r, payload, context)
            } catch (e) {
                // Rejects, never throws: SynchronousPromise would give the error to onQueryError below
                return runner.createRejectedPromise<R>(e)
            }
            return r
        },
        (e: unknown) => {
            runner.onQueryError(queryType, query, params, e, payload, context)
            throw e
        },
    )
}
