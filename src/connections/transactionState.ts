import type { CommitOpts, QueryRunner, RollbackOpts } from '../queryRunners/QueryRunner.js'
import type { SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import type { TransactionIsolationLevel } from './Connection.js'
import { TsSqlProcessingError, TsSqlQueryExecutionError, type QueryExecutionSource } from '../errors/TsSqlError.js'
import { callDeferredFunctions, callDeferredFunctionsStoppingOnError, callDeferredFunctionsThenThrow, isPromise } from './transactionDeferredFunctions.js'
import { executionContextOf } from '../queryBuilders/AbstractQueryBuilder.js'
import { beginTransactionOptsOfLevel } from './connectionMembers.js'

/** What the transactions call of their connection: public methods, which a connection of the user may override */
export interface ConnectionOfTheTransactions {
    isTransactionActive(): boolean
    rollback(): Promise<void>
}

/**
 * The transactions of a connection: the functions deferred to the end of the transaction that is running, and the
 * bodies of its transaction, beginTransaction, commit and rollback (see README.md, "Transactions")
 */
export class TransactionState {
    private readonly connection: ConnectionOfTheTransactions
    private readonly queryRunner: QueryRunner
    private readonly sqlBuilder: SqlBuilder

    constructor(connection: ConnectionOfTheTransactions, queryRunner: QueryRunner, sqlBuilder: SqlBuilder) {
        this.connection = connection
        this.queryRunner = queryRunner
        this.sqlBuilder = sqlBuilder
    }

    // The states of the lists: see README.md, "The deferred functions"
    private beforeCommit?: Array<() => void | Promise<void>> | null | false | undefined
    private onCommit?: Array<() => void | Promise<void>> | null | undefined
    private onRollback?: Array<() => void | Promise<void>> | null | undefined
    private transactionMetadata?: Map<unknown, unknown> | undefined
    private transactionStack?: Array<TransactionLists> | undefined

    private pushTransactionStack() {
        if (
            this.onCommit !== undefined ||
            this.onRollback !== undefined ||
            this.beforeCommit !== undefined ||
            this.transactionMetadata ||
            this.transactionStack
        ) {
            if (!this.transactionStack) {
                this.transactionStack = []
            }
            this.transactionStack.push({
                beforeCommit: this.beforeCommit,
                onCommit: this.onCommit,
                onRollback: this.onRollback,
                transactionMetadata: this.transactionMetadata || undefined,
            })
            this.beforeCommit = undefined
            this.onCommit = undefined
            this.onRollback = undefined
            this.transactionMetadata = undefined
        }
    }

    private popTransactionStack() {
        const stack = this.transactionStack
        const lists = stack ? stack.pop() : undefined
        if (stack && stack.length <= 0) {
            this.transactionStack = undefined
        }
        if (lists) {
            this.beforeCommit = lists.beforeCommit
            this.onCommit = lists.onCommit
            this.onRollback = lists.onRollback
            this.transactionMetadata = lists.transactionMetadata
        } else {
            this.beforeCommit = undefined
            this.onCommit = undefined
            this.onRollback = undefined
            this.transactionMetadata = undefined
        }
    }

    executeBeforeNextCommit(fn: () => void | Promise<void>): void {
        if (!this.connection.isTransactionActive()) {
            throw new TsSqlProcessingError({ reason: 'NOT_IN_TRANSACTION' }, 'There is no open transaction')
        }
        if (this.onRollback === null) {
            throw new TsSqlProcessingError(
                { reason: 'NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED' },
                'You cannot call executeBeforeNextCommit inside an executeAfterNextRollback',
            )
        }
        if (this.onCommit === null) {
            throw new TsSqlProcessingError(
                { reason: 'NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED' },
                'You cannot call executeBeforeNextCommit inside an executeAfterNextCommit',
            )
        }
        if (this.beforeCommit === null) {
            throw new TsSqlProcessingError(
                { reason: 'NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED' },
                'You cannot call executeBeforeNextCommit inside an executeBeforeNextCommit',
            )
        }
        if (this.beforeCommit === false) {
            throw new TsSqlProcessingError(
                { reason: 'NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED' },
                'You cannot call executeBeforeNextCommit after a commit the database rejected: the functions before the next commit already ran in it, and the transaction is still open',
            )
        }
        if (!this.beforeCommit) {
            this.beforeCommit = []
        }
        this.beforeCommit.push(fn)
    }

    executeAfterNextCommit(fn: () => void | Promise<void>): void {
        if (!this.connection.isTransactionActive()) {
            throw new TsSqlProcessingError({ reason: 'NOT_IN_TRANSACTION' }, 'There is no open transaction')
        }
        if (this.onRollback === null) {
            throw new TsSqlProcessingError(
                { reason: 'NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED' },
                'You cannot call executeAfterNextCommit inside an executeAfterNextRollback',
            )
        }
        if (this.onCommit === null) {
            throw new TsSqlProcessingError(
                { reason: 'NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED' },
                'You cannot call executeAfterNextCommit inside an executeAfterNextCommit',
            )
        }
        if (!this.onCommit) {
            this.onCommit = []
        }
        this.onCommit.push(fn)
    }

    executeAfterNextRollback(fn: () => void | Promise<void>): void {
        if (!this.connection.isTransactionActive()) {
            throw new TsSqlProcessingError({ reason: 'NOT_IN_TRANSACTION' }, 'There is no open transaction')
        }
        if (this.onRollback === null) {
            throw new TsSqlProcessingError(
                { reason: 'NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED' },
                'You cannot call executeAfterNextRollback inside an executeAfterNextRollback',
            )
        }
        if (!this.onRollback) {
            this.onRollback = []
        }
        this.onRollback.push(fn)
    }

    getTransactionMetadata(): Map<unknown, unknown> {
        if (!this.connection.isTransactionActive()) {
            throw new TsSqlProcessingError({ reason: 'NOT_IN_TRANSACTION' }, 'There is no open transaction')
        }
        if (!this.transactionMetadata) {
            this.transactionMetadata = new Map()
        }
        return this.transactionMetadata
    }

    transaction<T>(source: QueryExecutionSource, fn: () => T | Promise<T>, isolationLevel: TransactionIsolationLevel | undefined): Promise<T> {
        if (this.connection.isTransactionActive() && !this.queryRunner.nestedTransactionsSupported) {
            return this.queryRunner.createRejectedPromise(
                new TsSqlQueryExecutionError(source, { reason: 'NESTED_TRANSACTION_NOT_SUPPORTED' }, 'Nested transactions not supported'),
            )
        }
        const opts = beginTransactionOptsOfLevel(isolationLevel)
        const executionContext = executionContextOf(source, undefined, this.sqlBuilder, [])
        try {
            return this.queryRunner
                .executeInTransaction<T>(
                    () => {
                        this.pushTransactionStack()
                        try {
                            const result = this.queryRunner.createResolvedPromise(fn())
                            return result
                                .then((fnResult) => {
                                    const beforeCommit = this.beforeCommit
                                    this.beforeCommit = null
                                    return callDeferredFunctionsStoppingOnError('before next commit', beforeCommit, fnResult, source)
                                })
                                .catch((e: unknown) => {
                                    throw this.executionErrorOf(source, e, true)
                                })
                        } catch (e) {
                            // Rejects, never throws: see README.md, "`transaction(fn, isolationLevel?)`"
                            return this.queryRunner.createRejectedPromise<T>(this.executionErrorOf(source, e, true))
                        }
                    },
                    this.queryRunner,
                    opts,
                    executionContext,
                )
                .then(
                    (result) => {
                        const onCommit = this.onCommit
                        this.onCommit = null
                        try {
                            return callDeferredFunctions<T>('after next commit', onCommit, result, source)
                        } catch (e) {
                            // Rejects, never throws: SynchronousPromise would give the error to the rollback branch below
                            return this.queryRunner.createRejectedPromise<T>(e)
                        }
                    },
                    (e: unknown) => {
                        const throwError = this.executionErrorOf(source, e, true)
                        const onRollback = this.onRollback
                        this.onRollback = null
                        return callDeferredFunctionsThenThrow('after next rollback', onRollback, source, e, throwError)
                    },
                )
                .then(
                    (result) => {
                        // Not `.finally`: it swallows rejections on synchronous-promise (fluffynuts/synchronous-promise#53).
                        this.popTransactionStack()
                        return result
                    },
                    (e: unknown) => {
                        this.popTransactionStack()
                        throw e
                    },
                )
        } catch (e) {
            return this.queryRunner.createRejectedPromise(this.executionErrorOf(source, e, true))
        }
    }

    beginTransaction(source: QueryExecutionSource, isolationLevel: TransactionIsolationLevel | undefined): Promise<void> {
        if (!this.queryRunner.lowLevelTransactionManagementSupported) {
            return this.queryRunner.createRejectedPromise(
                new TsSqlQueryExecutionError(
                    source,
                    { reason: 'LOW_LEVEL_TRANSACTION_NOT_SUPPORTED' },
                    'This query runner only supports a transaction with connection.transaction(fn)',
                ),
            )
        }
        if (this.connection.isTransactionActive() && !this.queryRunner.nestedTransactionsSupported) {
            return this.queryRunner.createRejectedPromise(
                new TsSqlQueryExecutionError(source, { reason: 'NESTED_TRANSACTION_NOT_SUPPORTED' }, 'Nested transactions not supported'),
            )
        }
        const opts = beginTransactionOptsOfLevel(isolationLevel)
        const executionContext = executionContextOf(source, undefined, this.sqlBuilder, [])
        try {
            return this.queryRunner.executeBeginTransaction(opts, executionContext).then(
                (result) => {
                    this.pushTransactionStack()
                    return result
                },
                (e: unknown) => {
                    throw this.executionErrorOf(source, e, true)
                },
            )
        } catch (e) {
            return this.queryRunner.createRejectedPromise(this.executionErrorOf(source, e, true))
        }
    }

    commit(source: QueryExecutionSource): Promise<void> {
        if (!this.connection.isTransactionActive()) {
            return this.queryRunner.createRejectedPromise(
                new TsSqlQueryExecutionError(source, { reason: 'NOT_IN_TRANSACTION' }, 'There is no open transaction'),
            )
        }
        const opts: CommitOpts = []
        const executionContext = executionContextOf(source, undefined, this.sqlBuilder, [])
        // See README.md, "`beginTransaction`, `commit`, `rollback`"
        let committed = false
        const popWhenCommitted = (e: unknown) => {
            if (committed) {
                this.popTransactionStack()
            }
            throw e
        }
        const beforeCommit = this.beforeCommit
        try {
            if (beforeCommit) {
                this.beforeCommit = null
                let result
                try {
                    result = callDeferredFunctionsStoppingOnError('before next commit', beforeCommit, undefined, source)
                } catch (e) {
                    return this.rollbackAfterFailedBeforeCommit(e)
                }
                if (isPromise(result)) {
                    return result
                        .then(undefined, (e: unknown) => this.rollbackAfterFailedBeforeCommit(e))
                        .then(() => {
                            try {
                                return this.queryRunner.executeCommit(opts, executionContext).then(
                                    () => {
                                        committed = true
                                        const onCommit = this.onCommit
                                        this.onCommit = null
                                        return callDeferredFunctions('after next commit', onCommit, undefined, source)
                                    },
                                    (e: unknown) => {
                                        this.beforeCommit = false
                                        throw this.executionErrorOf(source, e, false)
                                    },
                                )
                            } catch (e) {
                                this.beforeCommit = false
                                throw this.executionErrorOf(source, e, false)
                            }
                        })
                        .then(() => {
                            this.popTransactionStack()
                        }, popWhenCommitted)
                }
            }
            return this.queryRunner
                .executeCommit(opts, executionContext)
                .then(
                    () => {
                        committed = true
                        const onCommit = this.onCommit
                        this.onCommit = null
                        return callDeferredFunctions('after next commit', onCommit, undefined, source)
                    },
                    (e: unknown) => {
                        if (beforeCommit) {
                            this.beforeCommit = false
                        }
                        throw this.executionErrorOf(source, e, false)
                    },
                )
                .then(() => {
                    this.popTransactionStack()
                }, popWhenCommitted)
        } catch (e) {
            if (beforeCommit) {
                this.beforeCommit = false
            }
            return this.queryRunner.createRejectedPromise(this.executionErrorOf(source, e, false))
        }
    }

    /**
     * The error a statement of a transaction rejects with: an error of the database becomes a query execution error
     * with the source given; `ofTransaction` marks it as one that leaves the transaction begun at that source
     */
    private executionErrorOf(source: QueryExecutionSource, e: unknown, ofTransaction: boolean): unknown {
        if (e instanceof TsSqlQueryExecutionError) {
            return ofTransaction ? e.attachTransactionSource(source) : e
        }
        if (this.queryRunner.isSqlError(e)) {
            const error = new TsSqlQueryExecutionError(source, this.sqlBuilder.queryRunner.getErrorReason(e), e)
            return ofTransaction ? error.attachTransactionSource(source) : error
        }
        return e
    }

    /**
     * A function of before next commit is part of the transaction, so when it fails the
     * transaction is rolled back, as `transaction(fn)` does.
     */
    private rollbackAfterFailedBeforeCommit(error: unknown): Promise<void> {
        return this.connection.rollback().then(
            () => {
                throw error
            },
            (rollbackError: unknown) => {
                // SynchronousPromise also calls this function when the one above throws the error
                if (rollbackError !== error && error instanceof TsSqlQueryExecutionError) {
                    if (rollbackError instanceof TsSqlQueryExecutionError && rollbackError.errorReason.reason === 'ERROR_EXECUTING_DEFERRED_IN_TRANSACTION') {
                        error.attachAdditionalError(rollbackError, 'after next rollback')
                    } else {
                        error.attachRollbackError(rollbackError)
                    }
                }
                throw error
            },
        )
    }

    rollback(source: QueryExecutionSource): Promise<void> {
        if (!this.connection.isTransactionActive()) {
            return this.queryRunner.createRejectedPromise(
                new TsSqlQueryExecutionError(source, { reason: 'NOT_IN_TRANSACTION' }, 'There is no open transaction'),
            )
        }
        const opts: RollbackOpts = []
        const executionContext = executionContextOf(source, undefined, this.sqlBuilder, [])
        try {
            return this.queryRunner
                .executeRollback(opts, executionContext)
                .then(
                    () => {
                        const onRollback = this.onRollback
                        this.onRollback = null
                        return callDeferredFunctions('after next rollback', onRollback, undefined, source)
                    },
                    (e: unknown) => {
                        const throwError = this.executionErrorOf(source, e, false)
                        const onRollback = this.onRollback
                        this.onRollback = null
                        return callDeferredFunctions('after next rollback', onRollback, undefined, source, e, throwError)
                    },
                )
                .then(
                    (result) => {
                        // Not `.finally`: it swallows rejections on synchronous-promise (fluffynuts/synchronous-promise#53).
                        this.popTransactionStack()
                        return result
                    },
                    (e: unknown) => {
                        this.popTransactionStack()
                        throw e
                    },
                )
        } catch (e) {
            return this.queryRunner.createRejectedPromise(this.executionErrorOf(source, e, false))
        }
    }
}

/** The lists of a transaction kept while a transaction begun inside it runs */
interface TransactionLists {
    beforeCommit: Array<() => void | Promise<void>> | null | false | undefined
    onCommit: Array<() => void | Promise<void>> | null | undefined
    onRollback: Array<() => void | Promise<void>> | null | undefined
    transactionMetadata: Map<unknown, unknown> | undefined
}
