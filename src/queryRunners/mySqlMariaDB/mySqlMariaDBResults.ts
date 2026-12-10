import { TsSqlProcessingError } from '../../errors/TsSqlError.js'
import { isPlainObject, propertyOf } from '../../objects/plainObjects.js'
import { oneColumnOfOneRowOf, severalStatementsReadError } from '../ManagedTransactionQueryRunner.js'

/**
 * The rows of a query, as mysql2 and mariadb give them: an object per row. SQL of several statements (written by hand,
 * with `multipleStatements`) gives the result of each one: it rejects, once it ran
 */
export function mySqlMariaDBRowsOf<RESULT>(result: RESULT): RESULT {
    if (hasSeveralResults(result)) {
        throw severalStatementsReadError()
    }
    return result
}

/**
 * The number of rows a statement changed, as mysql2, mariadb and Bun SQL give it (`affectedRows`). SQL of several
 * statements (written by hand, with `multipleStatements` on mysql2 and mariadb) gives the result of each one: the count
 * is the one of the last statement. A last statement that gives no count (a select on mysql2 and mariadb) rejects: the
 * statements ran, and no count of the last one can be given
 */
export function mySqlMariaDBAffectedRowsOf(result: unknown): number {
    return affectedRowsOfTheStatement(lastStatementOf(result))
}

/**
 * The id the insert generated, read from the property of the result the driver gives it in (mysql2 and mariadb
 * `insertId`, Bun SQL `lastInsertRowid`), or null when it inserted no row: a suppressed `insert ignore` reports insert
 * id 0 (null is the same absence the RETURNING path reports). SQL of several statements gives the one of the last
 * statement, and a last statement that gives no count rejects, as mySqlMariaDBAffectedRowsOf. An insert of one statement
 * written by hand with a returning gives rows: the id is the only column of its row
 */
export function mySqlMariaDBInsertIdOf(result: unknown, idProperty: 'insertId' | 'lastInsertRowid'): unknown {
    if (hasSeveralResults(result)) {
        return insertIdOfTheStatement(result[result.length - 1], idProperty)
    }
    // Bun SQL gives an empty array with its count for an insert without rows
    if (Array.isArray(result) && (result.length > 0 || propertyOf(result, 'affectedRows') === undefined)) {
        return oneColumnOfOneRowOf(result) ?? null
    }
    return insertIdOfTheStatement(result, idProperty)
}

function insertIdOfTheStatement(statement: unknown, idProperty: 'insertId' | 'lastInsertRowid'): unknown {
    return affectedRowsOfTheStatement(statement) === 0 ? null : propertyOf(statement, idProperty)
}

/** The result of the last statement: the result itself, or the last one of the results of several statements */
function lastStatementOf(result: unknown): unknown {
    return hasSeveralResults(result) ? result[result.length - 1] : result
}

/**
 * The number of rows the statement changed: what a statement without rows gives (an object of a class of the driver)
 * has `affectedRows`, and so does the array of rows Bun SQL gives; the rows of a select on mysql2 and mariadb (an array
 * of rows, never read as a count) don't, and reject
 */
function affectedRowsOfTheStatement(statement: unknown): number {
    const affectedRows = propertyOf(statement, 'affectedRows')
    if (typeof affectedRows !== 'number') {
        throw new TsSqlProcessingError(
            { reason: 'UNSUPPORTED_QUERY' },
            'The SQL was executed, but the driver gave no number of changed rows for its last statement (a select gives rows, not a count): execute as an insert, an update or a delete only SQL whose last statement changes rows',
        )
    }
    return affectedRows
}

/**
 * Whether the driver gave the result of several statements: an array of the result of each one, the rows of a select
 * (an array) or what a statement without rows gives (an object of a class of the driver; for Bun SQL an array with its
 * count), where the result of one select is an array of plain objects (mysql2 and mariadb) or an array with its count
 * (Bun SQL)
 */
function hasSeveralResults(result: unknown): result is readonly unknown[] {
    return Array.isArray(result) && result.length > 0 && propertyOf(result, 'affectedRows') === undefined && !isPlainObject(result[0])
}
