import type { QueryRunner, ConnectionConfiguration } from '../queryRunners/QueryRunner.js'
import type { SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import type { SqlDataType } from '../sqlDataTypes/SqlDataType.js'
import type { ProjectionOutput } from '../typeAdapters/TypeAdapter.js'
import { type HasImpl, impl } from '../nodes/impl.js'
import { TransactionState, type ConnectionOfTheTransactions } from './transactionState.js'

/** What a connection of the library is to its impl: the transactions call it, and its options are read on it */
export type ConnectionOfTheImpl = ConnectionOfTheTransactions & ConnectionConfiguration

/**
 * The state of a connection, under its `[impl]`: its SQL builder, its transactions, and the hooks a connection of a
 * database overrides in a subclass of its own (see README.md, "The state of a connection")
 */
export class ConnectionImpl {
    readonly sqlBuilder: SqlBuilder
    readonly transaction: TransactionState
    /** The connection itself, seen through its options */
    protected readonly configuration: ConnectionConfiguration

    constructor(connection: ConnectionOfTheImpl, queryRunner: QueryRunner, sqlBuilder: SqlBuilder) {
        this.sqlBuilder = sqlBuilder
        this.transaction = new TransactionState(connection, queryRunner, sqlBuilder)
        this.configuration = connection
    }

    /**
     * The text of a uuid sent to or received from the database. A database that keeps the text of a uuid as it is
     * (a uuid strategy that stores it in a text column) writes it in lower case, as the others give it.
     */
    normalizeUuidText(value: string): string {
        return value
    }
    /**
     * Whether the text of an exact decimal received from that output lacks the decimals the database gives the value,
     * so the ones of its SQL data type complete it: the database writes them in the text (MariaDB, MySQL, PostgreSQL,
     * SQL Server)
     */
    exactDecimalTextLacksTheDecimalsOfTheDatabase(_output: ProjectionOutput): boolean {
        return false
    }
    /** Whether the database keeps a duration in an interval of its own (PostgreSQL, Oracle) */
    hasNativeDurations(): boolean {
        return false
    }
    /**
     * Whether a duration is kept in an interval of the database: on PostgreSQL and Oracle, unless the SQL data type of
     * its column is a text. Otherwise it is kept as its ISO 8601 text, the text of Temporal
     */
    isDurationKeptAsInterval(sqlDataType: SqlDataType | undefined): boolean {
        return this.hasNativeDurations() && sqlDataType?.family !== 'character string'
    }
    /** Whether the databaseTimeZone isn't UTC */
    isDatabaseOutsideUtc(): boolean {
        return this.sqlBuilder._isDatabaseOutsideUtc()
    }
}

/** The class of the impl of a connection, which the connection of each database gives to the base */
export type ConnectionImplClass = new (connection: ConnectionOfTheImpl, queryRunner: QueryRunner, sqlBuilder: SqlBuilder) => ConnectionImpl

/** The impl of a connection: the public classes of the connections don't declare it (src/CONVENTIONS.md §2) */
export function connectionImplOf<I extends ConnectionImpl = ConnectionImpl>(connection: object): I {
    return (connection as HasImpl<I>)[impl]
}
