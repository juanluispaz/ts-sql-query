import { TsSqlProcessingError } from '../../errors/TsSqlError.js'
import { isPlainObject, propertyOf } from '../../objects/plainObjects.js'
import { severalStatementsReadError } from '../ManagedTransactionQueryRunner.js'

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
 * is the one of the last statement. A last statement without a count (a select) rejects: the statements ran, and no
 * count of the last one can be given
 */
export function mySqlMariaDBAffectedRowsOf(result: unknown): number {
    let affectedRows = propertyOf(result, 'affectedRows')
    if (affectedRows === undefined && Array.isArray(result)) {
        const last: unknown = result[result.length - 1]
        affectedRows = propertyOf(last, 'affectedRows')
    }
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
