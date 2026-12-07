import { propertyOf } from '../objects/plainObjects.js'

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
