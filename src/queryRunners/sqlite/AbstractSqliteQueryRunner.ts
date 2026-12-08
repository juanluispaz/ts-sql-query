import type { DatabaseType, PromiseProvider } from '../QueryRunner.js'
import type { QueryContext } from '../QueryContext.js'
import { SqlTransactionQueryRunner } from '../SqlTransactionQueryRunner.js'
import { nothing } from '../ManagedTransactionQueryRunner.js'
import { hasSeveralSqliteStatements, severalSqliteStatementsError, severalSqliteStatementsReadError } from './sqliteStatements.js'

/** The options every query runner of a synchronous SQLite driver has */
export interface SqliteQueryRunnerOptions {
    /**
     * The provider of the promises, like `SynchronousPromise`, to run the queries without deferring; the global
     * `Promise` by default
     */
    promise?: PromiseProvider | undefined
    /** The connection is in a transaction that something else began, and that something else ends: none begins on it */
    forUseInTransaction?: boolean | undefined
}

/**
 * The base of the query runners of a synchronous SQLite driver, over its database: the connection, the provider of the
 * promises given in the options (with `SynchronousPromise` the whole query runs without deferring, see `sync`), and a
 * connection for a transaction something else manages (forUseInTransaction).
 */
export abstract class AbstractSqliteQueryRunner<CONNECTION> extends SqlTransactionQueryRunner {
    readonly database: DatabaseType
    /** The database of the driver the query runner was created with */
    readonly connection: CONNECTION
    private readonly config?: SqliteQueryRunnerOptions | undefined

    constructor(connection: CONNECTION, config: SqliteQueryRunnerOptions | undefined) {
        super()
        this.connection = connection
        this.database = 'sqlite'
        if (config?.promise) {
            this.promise = config.promise
        }
        this.config = config
    }

    getNativeRunner(): CONNECTION {
        return this.connection
    }

    getCurrentNativeConnection(): CONNECTION | undefined {
        return this.isTransactionActive() ? this.connection : undefined
    }

    execute<RESULT>(fn: (connection: unknown) => Promise<RESULT>): Promise<RESULT> {
        return fn(this.connection)
    }

    protected override isForUseInTransaction(): boolean {
        return !!this.config?.forUseInTransaction
    }
}

/** What the query runner uses of the database of a driver that prepares statements: a script run whole */
export interface SqliteExecConnection {
    exec(sql: string): unknown
}

/** The result of running a statement, as a driver that prepares statements gives it */
export interface SqliteRunResult {
    changes: number | bigint
    lastInsertRowid: number | bigint
}

/**
 * The base of the query runners of a synchronous SQLite driver that prepares each statement (better-sqlite3,
 * node:sqlite, bun:sqlite): a subclass gives the rows of a query (queryRows) and the result of running a statement
 * (runStatement), each with the params as its driver binds them. Inside a transaction a statement isn't sent after the
 * database rolled the transaction back, and one that fails asks the driver whether the transaction is still open
 * (isTransactionOpenInTheDatabase).
 */
export abstract class AbstractSqliteStatementQueryRunner<CONNECTION extends SqliteExecConnection> extends AbstractSqliteQueryRunner<CONNECTION> {
    /** The rows of the query, with its params */
    protected abstract queryRows(query: string, params: readonly unknown[]): unknown[]
    /** Runs the statement with its params */
    protected abstract runStatement(query: string, params: readonly unknown[]): SqliteRunResult

    protected executeQueryReturning(query: string, params: readonly unknown[], _context: QueryContext): Promise<unknown[]> {
        // A prepared statement rejects more than one (better-sqlite3), or runs only the first one and ignores the rest
        // without an error (node:sqlite, bun:sqlite)
        if (hasSeveralSqliteStatements(query)) {
            return this.createRejectedPromise(severalSqliteStatementsReadError(this.constructor.name))
        }
        const rejected = this.rejectWhenRolledBackByTheDatabase()
        if (rejected) {
            return rejected
        }
        try {
            const rows = this.queryRows(query, params)
            return this.promise.resolve(rows)
        } catch (e) {
            return this.statementOfTheTransactionFailed(e)
        }
    }
    protected override executeDatabaseSchemaModification(query: string, params: readonly unknown[], context: QueryContext): Promise<void> {
        // A script of several statements, without params, runs whole with exec: a prepared statement rejects more than
        // one (better-sqlite3), or runs only the first one and ignores the rest without an error (node:sqlite, bun:sqlite)
        if (params.length > 0) {
            return super.executeDatabaseSchemaModification(query, params, context)
        }
        const rejected = this.rejectWhenRolledBackByTheDatabase()
        if (rejected) {
            return rejected
        }
        try {
            this.connection.exec(query)
            return this.promise.resolve(undefined)
        } catch (e) {
            return this.statementOfTheTransactionFailed(e)
        }
    }
    protected executeMutation(query: string, params: readonly unknown[], _context: QueryContext): Promise<number> {
        // A prepared statement rejects more than one (better-sqlite3), or runs only the first one and ignores the rest
        // without an error (node:sqlite, bun:sqlite)
        if (hasSeveralSqliteStatements(query)) {
            return this.createRejectedPromise(severalSqliteStatementsError(this.constructor.name))
        }
        return this.runMutation(query, params)
    }
    protected override executeWithoutCount(query: string, params: readonly unknown[], _context: QueryContext): Promise<void> {
        return this.runMutation(query, params).then(nothing)
    }
    private runMutation(query: string, params: readonly unknown[]): Promise<number> {
        const rejected = this.rejectWhenRolledBackByTheDatabase()
        if (rejected) {
            return rejected
        }
        try {
            return this.promise.resolve(Number(this.runStatement(query, params).changes))
        } catch (e) {
            return this.statementOfTheTransactionFailed(e)
        }
    }
    protected override executeInsertReturningLastInsertedId(query: string, params: readonly unknown[], context: QueryContext): Promise<unknown> {
        if (this.containsInsertReturningClause(query, context)) {
            return super.executeInsertReturningLastInsertedId(query, params, context)
        }
        if (hasSeveralSqliteStatements(query)) {
            return this.createRejectedPromise(severalSqliteStatementsError(this.constructor.name))
        }

        const rejected = this.rejectWhenRolledBackByTheDatabase()
        if (rejected) {
            return rejected
        }
        try {
            const result = this.runStatement(query, params)
            // A suppressed `on conflict do nothing` inserts no row; `lastInsertRowid`
            // then still holds the previous statement's id, so fall back to null (the
            // same absence the RETURNING path reports) when nothing was inserted.
            return this.promise.resolve(Number(result.changes) === 0 ? null : result.lastInsertRowid)
        } catch (e) {
            return this.statementOfTheTransactionFailed(e)
        }
    }
}
