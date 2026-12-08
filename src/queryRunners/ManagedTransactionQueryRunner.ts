import { AbstractQueryRunner } from './AbstractQueryRunner.js'
import type { BeginTransactionOpts, CommitOpts, ExecutableQueryType, RollbackOpts, QueryResultOf } from './QueryRunner.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { TransactionOutcome } from './transactionOutcome.js'
import { libraryQueryContextOf } from './QueryContextImpl.js'
import type { QueryContext } from './QueryContext.js'
import { valueForMessage } from '../errors/valueForMessage.js'
import { isObjectLike } from '../objects/plainObjects.js'

/**
 * The base of a query runner over one connection of a driver. It executes each type of query with three primitives a
 * subclass gives (executeQueryReturning, the rows of a query; executeMutation, the number of rows a statement changed;
 * and, when the driver reads it apart, executeInsertReturningLastInsertedId), and gives the result the shape its type
 * asks for. It counts the transactions begun, and watches the ones the database rolls back by itself.
 *
 * A subclass begins, commits and rolls back a transaction in doBeginTransaction, doCommit and doRollback:
 * `SqlTransactionQueryRunner` with SQL, `DelegatedSetTransactionQueryRunner` with the methods of the driver.
 */
export abstract class ManagedTransactionQueryRunner extends AbstractQueryRunner {
    /** Whether the database rolled the current transaction back by itself */
    protected readonly transactionOutcome: TransactionOutcome
    private transactionLevel: number

    constructor() {
        super()
        this.transactionOutcome = this.createTransactionOutcome()
        this.transactionLevel = 0
    }
    /** What follows the transactions the database rolls back by itself: PostgreSQL checks the answer to the commit too */
    protected createTransactionOutcome(): TransactionOutcome {
        return new TransactionOutcome()
    }

    executeQuery<TYPE extends ExecutableQueryType>(
        queryType: TYPE,
        query: string,
        params: readonly unknown[],
        context: QueryContext,
    ): Promise<QueryResultOf<TYPE>>
    executeQuery(queryType: ExecutableQueryType, query: string, params: readonly unknown[], context: QueryContext): Promise<unknown> {
        // What a query runner finds wrong before it sends the query (a driverTypeOf that gives what the driver can't
        // bind) rejects the promise, as an error of the driver does: a wrapper sees it in its onQueryError
        try {
            return this.executeQueryOfType(queryType, query, params, context)
        } catch (error) {
            return this.createRejectedPromise(error)
        }
    }
    private executeQueryOfType(queryType: ExecutableQueryType, query: string, params: readonly unknown[], context: QueryContext): Promise<unknown> {
        switch (queryType) {
            case 'selectOneRow':
                return this.executeQueryReturning(query, params, context).then(oneRowOf)
            case 'selectManyRows':
                return this.executeQueryReturning(query, params, context)
            case 'selectOneColumnOneRow':
            case 'executeFunction':
                return this.executeQueryReturning(query, params, context).then(oneColumnOfOneRowOf)
            case 'selectOneColumnManyRows':
                return this.executeQueryReturning(query, params, context).then(oneColumnOfEachRowOf)
            case 'insert':
            case 'update':
            case 'delete':
                return this.executeMutation(query, params, context)
            case 'insertReturningLastInsertedId':
                return this.executeInsertReturningLastInsertedId(query, params, context)
            case 'insertReturningOneRow':
            case 'updateReturningOneRow':
            case 'deleteReturningOneRow':
                return this.executeMutationReturning(query, params, context).then(oneRowOf)
            case 'insertReturningManyRows':
            case 'updateReturningManyRows':
            case 'deleteReturningManyRows':
                return this.executeMutationReturning(query, params, context)
            case 'insertReturningOneColumnOneRow':
            case 'updateReturningOneColumnOneRow':
            case 'deleteReturningOneColumnOneRow':
                return this.executeMutationReturning(query, params, context).then(oneColumnOfOneRowOf)
            case 'insertReturningMultipleLastInsertedId':
            case 'insertReturningOneColumnManyRows':
            case 'updateReturningOneColumnManyRows':
            case 'deleteReturningOneColumnManyRows':
                return this.executeMutationReturning(query, params, context).then(oneColumnOfEachRowOf)
            case 'executeProcedure':
                return this.executeProcedure(query, params, context)
            case 'executeDatabaseSchemaModification':
                return this.executeDatabaseSchemaModification(query, params, context)
            case 'executeConnectionConfiguration':
                return this.executeWithoutCount(query, params, context)
            default:
                return this.createRejectedPromise(
                    new TsSqlProcessingError({ reason: 'UNSUPPORTED_QUERY' }, 'Unknown type of query: ' + valueForMessage(queryType)),
                )
        }
    }

    /** The rows a query gives */
    protected abstract executeQueryReturning(query: string, params: readonly unknown[], context: QueryContext): Promise<unknown[]>
    /** The number of rows a statement changed */
    protected abstract executeMutation(query: string, params: readonly unknown[], context: QueryContext): Promise<number>
    /**
     * The rows the returning of a statement gives. An outermost returning that collapsed to nothing (an empty
     * `returning({})`) leaves the SQL without the clause: it runs as a plain statement and gives no rows, because the
     * path that reads rows fails on a statement without data on some drivers (better-sqlite3), and gives the header
     * of the result instead of rows on others (mysql2, mariadb).
     */
    protected executeMutationReturning(query: string, params: readonly unknown[], context: QueryContext): Promise<unknown[]> {
        if (libraryQueryContextOf(context)?.containsMutationReturningClause === false) {
            return this.executeWithoutCount(query, params, context).then(noRows)
        }
        return this.executeQueryReturning(query, params, context)
    }
    /** The id an insert generated: by default the only column of the row its returning gives */
    protected executeInsertReturningLastInsertedId(query: string, params: readonly unknown[], context: QueryContext): Promise<unknown> {
        return this.executeMutationReturning(query, params, context).then(oneColumnOfOneRowOf)
    }
    /** Executes the call of a procedure */
    protected executeProcedure(query: string, params: readonly unknown[], context: QueryContext): Promise<void> {
        return this.executeWithoutCount(query, params, context)
    }
    /** Executes a statement that changes the schema of the database */
    protected executeDatabaseSchemaModification(query: string, params: readonly unknown[], context: QueryContext): Promise<void> {
        return this.executeWithoutCount(query, params, context)
    }
    /**
     * Executes a statement whose number of changed rows isn't read: a procedure, a change of the schema, a
     * configuration of the connection, a returning that collapsed to nothing. By default as a mutation
     */
    protected executeWithoutCount(query: string, params: readonly unknown[], context: QueryContext): Promise<void> {
        return this.executeMutation(query, params, context).then(nothing)
    }
    /**
     * Whether the insert has a returning clause the library wrote, as the context of the query says; for SQL without
     * context (written by hand and run through the query runner), whether its text has one
     */
    protected containsInsertReturningClause(query: string, context: QueryContext): boolean {
        const containsInsertReturningClause = libraryQueryContextOf(context)?.containsInsertReturningClause
        if (containsInsertReturningClause === true) {
            return true
        } else if (containsInsertReturningClause === false) {
            return false
        } else {
            return /\sreturning\s/.test(query)
        }
    }
    /**
     * The number of rows a statement changed when the driver can't tell it (Oracle's insert of several rows, a block
     * of PL/SQL), as the SQL builder recorded it; undefined when the driver's own count is the one
     */
    protected getForcedAffectedRowCount(context: QueryContext): number | undefined {
        return libraryQueryContextOf(context)?.forcedAffectedRowCount
    }

    executeBeginTransaction(opts: BeginTransactionOpts = [], context: QueryContext): Promise<void> {
        if (this.isForUseInTransaction()) {
            return this.rejectBeginInsideAManagedTransaction()
        }
        const transactionLevel = this.transactionLevel
        if (!this.nestedTransactionsSupported && this.isTransactionActive()) {
            return this.createRejectedPromise(
                new TsSqlProcessingError(
                    { reason: 'NESTED_TRANSACTION_NOT_SUPPORTED' },
                    this.database + " doesn't support nested transactions (using " + this.constructor.name + ')',
                ),
            )
        }
        let begun
        try {
            begun = this.doBeginTransaction(opts, context)
        } catch (error) {
            return this.createRejectedPromise(error)
        }
        return begun.then(() => {
            this.transactionLevel++
            if (this.transactionLevel !== transactionLevel + 1) {
                throw new TsSqlProcessingError(
                    { reason: 'FORBIDDEN_CONCURRENT_USAGE' },
                    'Forbidden concurrent usage of the query runner was detected when it tried to start a transaction.',
                )
            }
        })
    }
    executeCommit(opts: CommitOpts = [], context: QueryContext): Promise<void> {
        if (!this.isTransactionActive() && this.validateInTransaction()) {
            return this.createRejectedPromise(
                new TsSqlProcessingError({ reason: 'NOT_IN_TRANSACTION' }, 'Not in a transaction, you cannot commit the transaction'),
            )
        }
        if (this.transactionOutcome.isRolledBackByTheDatabase()) {
            return this.createRejectedPromise(this.transactionOutcome.rolledBackError())
        }
        let committed
        try {
            committed = this.doCommit(opts, context)
        } catch (error) {
            return this.createRejectedPromise(error)
        }
        return committed.then(() => {
            this.transactionOutcome.transactionEnded()
            this.transactionEnded()
        })
    }
    executeRollback(opts: RollbackOpts = [], context: QueryContext): Promise<void> {
        if (!this.isTransactionActive() && this.validateInTransaction()) {
            return this.createRejectedPromise(
                new TsSqlProcessingError({ reason: 'NOT_IN_TRANSACTION' }, 'Not in a transaction, you cannot rollback the transaction'),
            )
        }
        if (this.transactionOutcome.rollbackAlreadyDone()) {
            this.rollbackAlreadyDoneByTheDatabase()
            this.transactionEnded()
            return this.createResolvedPromise(undefined)
        }
        let rolledBack
        try {
            rolledBack = this.doRollback(opts, context)
        } catch (error) {
            rolledBack = this.createRejectedPromise<void>(error)
        }
        return rolledBack.then(
            () => {
                this.transactionEnded()
            },
            (error: unknown) => {
                // A rollback that failed ends the transaction too: nothing else can be done with it
                this.transactionEnded()
                throw error
            },
        )
    }
    isTransactionActive(): boolean {
        return this.transactionLevel > 0
    }
    private transactionEnded(): void {
        this.transactionLevel--
        if (this.transactionLevel < 0) {
            this.transactionLevel = 0
        }
    }

    /** Begins the transaction in the database; it throws, before sending anything, for an option it doesn't offer */
    protected abstract doBeginTransaction(opts: BeginTransactionOpts, context: QueryContext): Promise<void>
    /** Commits the transaction in the database */
    protected abstract doCommit(opts: CommitOpts, context: QueryContext): Promise<void>
    /** Rolls the transaction back in the database */
    protected abstract doRollback(opts: RollbackOpts, context: QueryContext): Promise<void>
    /**
     * The options of a transaction, `isolation level <level>, <access mode>`, as a statement that begins or sets a
     * transaction writes them; undefined without any. It throws for one the database doesn't offer
     */
    protected createBeginTransactionOptions(opts: BeginTransactionOpts): string | undefined {
        const level = this.getTransactionLevel(opts)
        const accessMode = this.getTransactionAccessMode(opts)
        if (!level) {
            return accessMode
        }
        if (!accessMode) {
            return 'isolation level ' + level
        }
        return 'isolation level ' + level + ', ' + accessMode
    }
    /**
     * Whether a commit or a rollback outside a transaction is rejected with `NOT_IN_TRANSACTION`; Oracle runs every
     * statement in a transaction, so it can commit without one begun
     */
    protected validateInTransaction(): boolean {
        return true
    }
    /** The rollback of a transaction the database already rolled back: nothing is sent, the transaction ends */
    protected rollbackAlreadyDoneByTheDatabase(): void {}

    /**
     * Whether the query runner was created for a transaction something else began and ends (the forUseInTransaction
     * option of a driver's query runner): no transaction begins on it
     */
    protected isForUseInTransaction(): boolean {
        return false
    }
    /** Rejects a transaction that begins on a query runner created for a transaction something else manages */
    protected rejectBeginInsideAManagedTransaction(): Promise<never> {
        return this.createRejectedPromise(
            new TsSqlProcessingError(
                { reason: 'NESTED_TRANSACTION_NOT_SUPPORTED' },
                this.constructor.name + ' runs in a transaction that something else manages: a transaction cannot begin on it',
            ),
        )
    }

    /**
     * Whether the database still has the transaction open, after the statement of the transaction that failed with
     * the error given; undefined when the query runner can't tell. Some errors make the database roll the whole
     * transaction back by itself (a deadlock, a conflict clause that rolls back): the statements that follow would run
     * outside any transaction, each one committed at once. It is answered with what the driver already gives (the
     * error, a flag of the connection), never with a query of its own: the library sends only the queries asked for.
     */
    protected isTransactionOpenInTheDatabase(_error: unknown): boolean | undefined {
        return undefined
    }
    /** Rejects a statement of a transaction the database already rolled back, before it is sent */
    protected rejectWhenRolledBackByTheDatabase(): Promise<never> | undefined {
        if (this.isTransactionActive() && this.transactionOutcome.isRolledBackByTheDatabase()) {
            return this.createRejectedPromise(this.transactionOutcome.rolledBackError())
        }
        return undefined
    }
    /** A statement failed: inside a transaction, it checks whether the database rolled the transaction back with it */
    protected readonly statementOfTheTransactionFailed = (error: unknown): Promise<never> => {
        if (this.isTransactionActive()) {
            this.transactionOutcome.statementFailed(error, true)
            let open
            try {
                open = this.isTransactionOpenInTheDatabase(error)
            } catch {
                open = undefined
            }
            if (open === false) {
                this.transactionOutcome.rolledBackByTheDatabase(error)
            }
        }
        return this.createRejectedPromise(error)
    }
}

/** A row as the driver gives it: an object with a property for each column */
type Row = Readonly<Record<string, unknown>>

/** Whether what the driver gives as a row is an object, whose columns are read by their name */
function isRow(row: unknown): row is Row {
    return isObjectLike(row)
}

/** The only row of the rows, or undefined without one; MORE_THAN_ONE_ROW with more */
function oneRowOf(rows: readonly unknown[]): unknown {
    if (rows.length > 1) {
        throw new TsSqlProcessingError({ reason: 'MORE_THAN_ONE_ROW', count: rows.length }, 'Too many rows, expected only zero or one row')
    }
    return rows[0]
}

/** The value of the only column of the only row, whatever its name, or undefined without a row */
function oneColumnOfOneRowOf(rows: readonly unknown[]): unknown {
    const row = oneRowOf(rows)
    if (!isRow(row)) {
        return undefined
    }
    const column = onlyColumnOf(row)
    return column === undefined ? undefined : row[column]
}

/** The value of the only column of each row, whatever its name */
function oneColumnOfEachRowOf(rows: readonly unknown[]): unknown[] {
    const length = rows.length
    const output: unknown[] = new Array(length)
    for (let i = 0; i < length; i++) {
        const row = rows[i]
        if (!isRow(row)) {
            output[i] = undefined
            continue
        }
        const column = onlyColumnOf(row)
        output[i] = column === undefined ? undefined : row[column]
    }
    return output
}

/** The name of the only column of the row, or undefined without columns; ONLY_ONE_COLUMN_EXPECTED with more */
function onlyColumnOf(row: object): string | undefined {
    let column: string | undefined
    for (const name in row) {
        if (!Object.hasOwn(row, name)) {
            continue
        }
        if (column !== undefined) {
            throw new TsSqlProcessingError({ reason: 'ONLY_ONE_COLUMN_EXPECTED' }, 'Too many columns, expected only one column')
        }
        column = name
    }
    return column
}

/** Gives no rows: the result of a returning without columns */
function noRows(): unknown[] {
    return []
}

/** Gives undefined: the result of a statement that gives nothing */
export function nothing(): undefined {
    return undefined
}

/**
 * The error of SQL of several statements executed as a query that reads rows, once it ran: the driver gave the result
 * of each statement, and the query reads the rows of one
 */
export function severalStatementsReadError(): TsSqlProcessingError {
    return new TsSqlProcessingError(
        { reason: 'UNSUPPORTED_QUERY' },
        'The SQL was executed, but it has several statements and the driver gave the result of each one: execute as a query that reads rows only SQL of one statement',
    )
}

/**
 * The error of SQL executed as an insert, an update or a delete whose last statement is a select, once it ran: a select
 * gives rows, not a number of changed rows
 */
export function lastStatementIsASelectError(): TsSqlProcessingError {
    return new TsSqlProcessingError(
        { reason: 'UNSUPPORTED_QUERY' },
        'The SQL was executed, but the driver gave no number of changed rows for its last statement (a select gives rows, not a count): execute as an insert, an update or a delete only SQL whose last statement changes rows',
    )
}
