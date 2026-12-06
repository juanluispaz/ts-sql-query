// The functions the library registers in SQLite, called through SQL: an in-memory
// @sqlite.org/sqlite-wasm OO1 database with registerSqliteFunctions, and
// `select <name>(?, …)` with the arguments bound as parameters, so each value
// goes in and out through SQLite as it does in a query. sqlite-wasm runs the
// same under Bun and Node.

import sqlite3InitModule, { type SqlValue } from '@sqlite.org/sqlite-wasm'
import { registerSqliteFunctions } from '#ts-sql-query/sqlite/sqlite-wasm'

const sqlite3 = await sqlite3InitModule()
const db = new sqlite3.oo1.DB(':memory:', 'c')
registerSqliteFunctions(db, sqlite3)

/**
 * The function `name` of the library, called with SQL. An error the function raises is thrown with its message, as
 * the function wrote it.
 */
export function sqlFn(name: string): (...args: unknown[]) => unknown {
    return (...args) => {
        const placeholders = args.map(() => '?').join(', ')
        // sqlite-wasm warns on the console of every statement that fails; here the failure is the result
        const warn = sqlite3.config.warn
        sqlite3.config.warn = () => {}
        try {
            const value = db.selectValue('select ' + name + '(' + placeholders + ')', args as SqlValue[])
            // sqlite-wasm keeps an integral number a function returns as an integer of SQLite, and gives one beyond
            // the safe integers back as a BigInt: Number() gives back the number the function returned
            return typeof value === 'bigint' ? Number(value) : value
        } catch (e) {
            throw new Error(messageOf(e), { cause: e })
        } finally {
            sqlite3.config.warn = warn
        }
    }
}

// sqlite-wasm writes the message as `SQLITE_ERROR: sqlite3 result code 1: Error: <message of the function>`
function messageOf(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error)
    return message.replace(/^SQLITE_[A-Z_]+: sqlite3 result code \d+: Error: /, '')
}
