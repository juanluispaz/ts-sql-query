import { propertyOf } from '../objects/plainObjects.js'
import type { UnsafeSql } from './AbstractReservingSqlQueryRunner.js'

// What the query runners use of Bun SQL (`SQL` of `bun`), declared here instead of imported from the types of Bun: those
// declare the globals of Bun for the whole program of the library, which runs on Node too (src/queryRunners/README.md)

/** The options of a `SQL` of Bun that the query runners read */
export interface BunSqlOptions {
    readonly adapter?: string | undefined
    readonly foundRows?: boolean | undefined
}

/** A transaction of Bun SQL, as the function given to `begin` receives it */
export type BunSqlTransaction = UnsafeSql

/** A connection reserved from the pool of a `SQL` of Bun */
export interface BunSqlReserved extends UnsafeSql {
    begin<T>(callback: (transaction: BunSqlTransaction) => Promise<T>): Promise<T>
    begin<T>(options: string, callback: (transaction: BunSqlTransaction) => Promise<T>): Promise<T>
    release(): Promise<void>
}

/** A `SQL` of Bun: a pool, a connection reserved from it or a transaction begun with it */
export interface BunSql extends UnsafeSql {
    readonly options: BunSqlOptions
    begin<T>(callback: (transaction: BunSqlTransaction) => Promise<T>): Promise<T>
    begin<T>(options: string, callback: (transaction: BunSqlTransaction) => Promise<T>): Promise<T>
    reserve(): Promise<BunSqlReserved>
}

/** The classes of the errors of Bun SQL (`SQL.PostgresError`, …) */
export type BunSqlErrorClassName = 'SQLError' | 'PostgresError' | 'MySQLError' | 'SQLiteError'

/**
 * Whether the error is an instance of the class of the errors of Bun SQL of that name, read from the global `Bun` when
 * the error is mapped (`Bun.SQL` is the `SQL` of `bun`); false where there is no Bun
 */
export function isBunSqlErrorOf(error: unknown, name: BunSqlErrorClassName): boolean {
    const errorClass = propertyOf(propertyOf(propertyOf(globalThis, 'Bun'), 'SQL'), name)
    return typeof errorClass === 'function' && error instanceof errorClass
}
