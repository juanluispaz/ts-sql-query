import type { TsSqlErrorReason } from '../errors/TsSqlErrorReason.js'
import type { QueryRunner, DatabaseType, BeginTransactionOpts, CommitOpts, RollbackOpts, ExecutableQueryType, QueryResultOf } from './QueryRunner.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../typeSystem/dataTypeNames.js'
import type { QueryContext } from './QueryContext.js'

/**
 * A query runner that passes everything to another one, queryRunner: the base of a query runner that wraps another to
 * add something of its own (log the queries, intercept them), overriding only what it changes.
 */
export class ChainedQueryRunner<T extends QueryRunner> implements QueryRunner {
    /** The query runner this one wraps */
    readonly queryRunner: T

    constructor(queryRunner: T) {
        this.queryRunner = queryRunner
    }

    get database(): DatabaseType {
        return this.queryRunner.database
    }
    useDatabase(database: DatabaseType): void {
        return this.queryRunner.useDatabase(database)
    }
    getNativeRunner(): unknown {
        return this.queryRunner.getNativeRunner()
    }
    getCurrentNativeConnection(): unknown {
        return this.queryRunner.getCurrentNativeConnection()
    }
    execute<RESULT>(fn: (connection: unknown) => Promise<RESULT>): Promise<RESULT> {
        return this.queryRunner.execute(fn)
    }
    executeQuery<TYPE extends ExecutableQueryType>(
        queryType: TYPE,
        query: string,
        params: readonly unknown[],
        context: QueryContext,
    ): Promise<QueryResultOf<TYPE>> {
        return this.queryRunner.executeQuery(queryType, query, params, context)
    }
    executeBeginTransaction(opts: BeginTransactionOpts = [], context: QueryContext): Promise<void> {
        return this.queryRunner.executeBeginTransaction(opts, context)
    }
    executeCommit(opts: CommitOpts = [], context: QueryContext): Promise<void> {
        return this.queryRunner.executeCommit(opts, context)
    }
    executeRollback(opts: RollbackOpts = [], context: QueryContext): Promise<void> {
        return this.queryRunner.executeRollback(opts, context)
    }
    executeInTransaction<T>(fn: () => Promise<T>, outermostQueryRunner: QueryRunner, opts: BeginTransactionOpts = [], context: QueryContext): Promise<T> {
        return this.queryRunner.executeInTransaction(fn, outermostQueryRunner, opts, context)
    }
    isTransactionActive(): boolean {
        return this.queryRunner.isTransactionActive()
    }
    addParam(params: unknown[], value: unknown, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        return this.queryRunner.addParam(params, value, type, context)
    }
    addOutParam(params: unknown[], name: string, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        return this.queryRunner.addOutParam(params, name, type, context)
    }
    addResultColumn(name: string, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        return this.queryRunner.addResultColumn(name, type, context)
    }
    createResolvedPromise<RESULT>(result: RESULT | PromiseLike<RESULT>): Promise<RESULT> {
        return this.queryRunner.createResolvedPromise(result)
    }
    createRejectedPromise<RESULT = never>(error: unknown): Promise<RESULT> {
        return this.queryRunner.createRejectedPromise(error)
    }
    executeCombined<R1, R2>(fn1: () => Promise<R1>, fn2: () => Promise<R2>): Promise<[R1, R2]> {
        return this.queryRunner.executeCombined(fn1, fn2)
    }
    get isMocked(): boolean {
        return this.queryRunner.isMocked
    }
    get lowLevelTransactionManagementSupported(): boolean {
        return this.queryRunner.lowLevelTransactionManagementSupported
    }
    get executeInTransactionCallsBeginAndCommit(): boolean {
        return this.queryRunner.executeInTransactionCallsBeginAndCommit
    }
    get nestedTransactionsSupported(): boolean {
        return this.queryRunner.nestedTransactionsSupported
    }
    get losesTheParamsOfValues(): boolean {
        return !!this.queryRunner.losesTheParamsOfValues
    }
    getErrorReason(error: unknown): TsSqlErrorReason {
        return this.queryRunner.getErrorReason(error)
    }
    isSqlError(error: unknown): boolean {
        return this.queryRunner.isSqlError(error)
    }
}
