/// <reference types="bun-types" preserve="true" />
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import type { QueryContext } from './QueryContext.js'
import { assertDatabase } from './AbstractQueryRunner.js'
import { ignoreReleaseFailure } from './AbstractPoolQueryRunner.js'
import { AbstractReservingSqlQueryRunner, changedRowsOf, rowsOfOneStatement } from './AbstractReservingSqlQueryRunner.js'
import { nothing } from './ManagedTransactionQueryRunner.js'
import type { BeginTransactionOpts, DatabaseType } from './QueryRunner.js'
import type { SQL, TransactionSQL, ReservedSQL } from 'bun'
import { isObjectLike } from '../objects/plainObjects.js'
import { getGivenSqlConnection } from './givenSqlConnection.js'

/**
 * The base of the query runners of Bun SQL (`SQL` of `bun`), over a pool, a reserved connection or a transaction of
 * Bun SQL. Bun SQL begins and ends a transaction by itself in the function it receives (`begin`): executeInTransaction
 * runs the transaction there; a transaction begun with connection.beginTransaction() runs on a connection reserved
 * from the pool.
 */
export abstract class AbstractBunSqlQueryRunner extends AbstractReservingSqlQueryRunner<SQL, SQL, TransactionSQL, ReservedSQL> {
    /** The database the SQL is written for */
    protected currentDatabase: DatabaseType

    constructor(connection: SQL, database: DatabaseType) {
        super(connection, getGivenSqlConnection(connection) === 'pool' ? connection : undefined, isBunReservedSql(connection) ? connection : undefined)
        // The library reads each column of a row by its name: a transform that renames the columns of the results
        // (`transform: SQL.camel`, `SQL.toCamel`, a function, or `column.from`) can't be undone per query. The names it
        // sends (`column.to`, used only by the helpers of sql``) and `undefined` don't change what the library reads.
        // Bun turns a function given as `column` into `column.from`; a function kept as it was given is refused too.
        const options: unknown = 'options' in connection ? connection.options : undefined
        const transform = isObjectLike(options) && 'transform' in options ? options.transform : undefined
        const column = isObjectLike(transform) && 'column' in transform ? transform.column : undefined
        const columnFrom = typeof column === 'function' ? column : isObjectLike(column) && 'from' in column ? column.from : undefined
        if (columnFrom) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_CONFIGURATION', name: 'transform', value: columnFrom },
                this.constructor.name +
                    ' requires a Bun.SQL connection without a transform that renames the columns of the results (transform.column.from, SQL.camel, SQL.toCamel...): the library reads each column by its name',
            )
        }
        this.currentDatabase = database
    }
    get database(): DatabaseType {
        return this.currentDatabase
    }
    useDatabase(database: DatabaseType): void {
        assertDatabase(database, this.database, this.constructor.name)
    }
    getCurrentNativeConnection(): SQL | TransactionSQL | ReservedSQL | undefined {
        return this.transaction || this.lowLevelTransaction
    }
    /** The params as the driver receives them; the params of the query keep the value the connection handed */
    protected driverParams(params: readonly unknown[], _context: QueryContext): readonly unknown[] {
        return params
    }
    protected executeQueryReturning(query: string, params: readonly unknown[], context: QueryContext): Promise<unknown[]> {
        // then is called to ensure the query is executed
        return (
            this.rejectWhenRolledBackByTheDatabase() ||
            this.getSql().unsafe(query, this.driverParams(params, context)).then(rowsOfOneStatement, this.statementOfTheTransactionFailed)
        )
    }
    protected executeMutation(query: string, params: readonly unknown[], context: QueryContext): Promise<number> {
        // then is called to ensure the query is executed
        return (
            this.rejectWhenRolledBackByTheDatabase() ||
            this.getSql().unsafe(query, this.driverParams(params, context)).then(changedRowsOf, this.statementOfTheTransactionFailed)
        )
    }
    /** Without the count, which a statement that isn't an insert, an update or a delete may not give (a select) */
    protected override executeWithoutCount(query: string, params: readonly unknown[], context: QueryContext): Promise<void> {
        return (
            this.rejectWhenRolledBackByTheDatabase() ||
            this.getSql().unsafe(query, this.driverParams(params, context)).then(nothing, this.statementOfTheTransactionFailed)
        )
    }
    protected driverName(): string {
        return 'Bun SQL'
    }
    protected releaseReservedConnection(reserved: ReservedSQL): void {
        reserved.release().catch(ignoreReleaseFailure)
    }
    protected beginNativeTransaction<T>(
        _opts: BeginTransactionOpts,
        options: string | undefined,
        callback: (transaction: TransactionSQL) => Promise<T>,
    ): Promise<T> {
        const connection: BunSqlBegin<TransactionSQL> = this.connection
        if (options) {
            return connection.begin(options, callback)
        } else {
            return connection.begin(callback)
        }
    }
}

/** Whether the `SQL` of Bun is a connection the caller reserved (getGivenSqlConnection): it has `release` */
function isBunReservedSql(sql: SQL): sql is ReservedSQL {
    return getGivenSqlConnection(sql) === 'reserved'
}

/** The begin of a `SQL` of Bun, whose types give the result of the callback through a conditional type */
interface BunSqlBegin<TRANSACTION> {
    begin<T>(callback: (transaction: TRANSACTION) => Promise<T>): Promise<T>
    begin<T>(options: string, callback: (transaction: TRANSACTION) => Promise<T>): Promise<T>
}
