/// <reference types="bun-types" preserve="true" />
import { TsSqlError, TsSqlProcessingError } from '../../errors/TsSqlError.js'
import type { QueryContext } from '../QueryContext.js'
import type { TsSqlErrorReason } from '../../errors/TsSqlErrorReason.js'
import { AbstractBunSqlQueryRunner } from '../AbstractBunSqlQueryRunner.js'
import { countOf } from '../AbstractReservingSqlQueryRunner.js'
import type { SQL, TransactionSQL } from 'bun'
import { getBunSqlSqliteErrorReason, isBunSqlSqliteError } from './errorMappers/BunSqlSqliteErrorMapper.js'
import { queryRunnerParamBindings } from '../queryRunnerParams.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'
import { propertyOf } from '../../objects/plainObjects.js'
import { nothing } from '../ManagedTransactionQueryRunner.js'
import { hasSeveralSqliteStatements, severalSqliteStatementsError, severalSqliteStatementsReadError } from './sqliteStatements.js'

/**
 * The query runner of SQLite through Bun SQL, over a `SQL` created with the `sqlite` adapter.
 */
export class BunSqlSqliteQueryRunner extends AbstractBunSqlQueryRunner {
    constructor(connection: SQL) {
        super(connection, 'sqlite')
        const adapter = connection.options.adapter
        if (adapter !== 'sqlite') {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_CONFIGURATION', name: 'adapter', value: adapter },
                'BunSqlSqliteQueryRunner only supports Bun.SQL connections using the sqlite adapter',
            )
        }
    }
    // SQLite has a single connection, which Bun SQL doesn't reserve: the transaction begun with beginTransaction runs
    // on it
    override getCurrentNativeConnection(): SQL | TransactionSQL | undefined {
        return this.transaction || (this.isTransactionActive() ? this.connection : undefined)
    }
    override execute<RESULT>(fn: (connection: unknown) => Promise<RESULT>): Promise<RESULT> {
        return fn(this.transaction || this.connection)
    }
    protected override executeQueryReturning(query: string, params: readonly unknown[], context: QueryContext): Promise<unknown[]> {
        // Bun SQL gives the rows of the first statement, also when another one ran after it
        if (hasSeveralSqliteStatements(query)) {
            return this.createRejectedPromise(severalSqliteStatementsReadError('BunSqlSqliteQueryRunner'))
        }
        return super.executeQueryReturning(query, params, context)
    }
    protected override executeMutation(query: string, params: readonly unknown[], context: QueryContext): Promise<number> {
        // Bun SQL runs every statement and gives the sum of the rows they changed
        if (hasSeveralSqliteStatements(query)) {
            return this.createRejectedPromise(severalSqliteStatementsError('BunSqlSqliteQueryRunner'))
        }
        return super.executeMutation(query, params, context)
    }
    protected override executeWithoutCount(query: string, params: readonly unknown[], context: QueryContext): Promise<void> {
        return super.executeMutation(query, params, context).then(nothing)
    }
    protected override executeBeginTransactionQuery(query: string, params: readonly unknown[], _context: QueryContext): Promise<number> {
        if (this.givenConnection === 'transaction') {
            return this.createRejectedPromise(
                new TsSqlProcessingError(
                    { reason: 'NESTED_TRANSACTION_NOT_SUPPORTED' },
                    "BunSqlSqliteQueryRunner was created with a transaction of Bun SQL, and a transaction can't begin inside it",
                ),
            )
        }
        return this.connection.unsafe(query, params).then(countOf)
    }
    protected override executeCommitQuery(query: string, params: readonly unknown[], _context: QueryContext): Promise<number> {
        return this.connection.unsafe(query, params).then(countOf)
    }
    protected override executeRollbackQuery(query: string, params: readonly unknown[], _context: QueryContext): Promise<number> {
        return this.connection.unsafe(query, params).then(countOf)
    }
    protected override executeInsertReturningLastInsertedId(query: string, params: readonly unknown[], context: QueryContext): Promise<unknown> {
        if (this.containsInsertReturningClause(query, context)) {
            return super.executeInsertReturningLastInsertedId(query, params, context)
        }
        // Bun SQL gives the sum of the rows the statements changed
        if (hasSeveralSqliteStatements(query)) {
            return this.createRejectedPromise(severalSqliteStatementsError('BunSqlSqliteQueryRunner'))
        }

        return (
            this.rejectWhenRolledBackByTheDatabase() ||
            this.getSql().unsafe(query, this.driverParams(params, context)).then(insertIdOf, this.statementOfTheTransactionFailed)
        )
    }
    override addParam(params: unknown[], value: unknown, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        return queryRunnerParamBindings.BunSqlSqliteQueryRunner(params, value, type, context)
    }
    override getErrorReason(error: unknown): TsSqlErrorReason {
        return BunSqlSqliteQueryRunner.getErrorReason(error)
    }
    override isSqlError(error: unknown): boolean {
        return BunSqlSqliteQueryRunner.isSqlError(error)
    }

    static getErrorReason(error: unknown): TsSqlErrorReason {
        if (error instanceof TsSqlError) {
            return error.errorReason
        }
        return getBunSqlSqliteErrorReason(error)
    }

    static isSqlError(error: unknown): boolean {
        return error instanceof TsSqlError || isBunSqlSqliteError(error)
    }
}

/**
 * The id the insert generated, or null when it inserted no row: after a suppressed `on conflict do nothing`,
 * `lastInsertRowid` still holds the id of the statement before (null is the same absence the RETURNING path reports)
 */
function insertIdOf(result: unknown): unknown {
    return propertyOf(result, 'count') === 0 ? null : propertyOf(result, 'lastInsertRowid')
}
