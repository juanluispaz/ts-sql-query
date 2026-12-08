import { TsSqlProcessingError } from '../../errors/TsSqlError.js'
import { propertyOf } from '../../objects/plainObjects.js'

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
