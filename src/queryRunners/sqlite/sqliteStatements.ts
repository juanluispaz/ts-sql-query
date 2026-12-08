import { TsSqlProcessingError } from '../../errors/TsSqlError.js'

const TAB = 9
const LINE_FEED = 10
const FORM_FEED = 12
const CARRIAGE_RETURN = 13
const SPACE = 32
const DOUBLE_QUOTE = 34
const SINGLE_QUOTE = 39
const ASTERISK = 42
const MINUS = 45
const SLASH = 47
const SEMICOLON = 59
const OPENING_BRACKET = 91
const BACKTICK = 96

/**
 * Whether the SQL has a statement after the first one, read as SQLite separates its statements: a `;` outside a text,
 * a quoted name and a comment, followed by something else than spaces, comments and more `;`. The body of a
 * `create trigger`, whose statements end with `;` too, counts as several statements
 */
export function hasSeveralSqliteStatements(sql: string): boolean {
    if (sql.indexOf(';') < 0) {
        return false
    }
    let afterTheFirst = false
    for (let i = 0, length = sql.length; i < length;) {
        const char = sql.charCodeAt(i)
        if (char === SPACE || char === TAB || char === LINE_FEED || char === CARRIAGE_RETURN || char === FORM_FEED) {
            i++
        } else if (char === MINUS && sql.charCodeAt(i + 1) === MINUS) {
            const end = sql.indexOf('\n', i + 2)
            i = end < 0 ? length : end + 1
        } else if (char === SLASH && sql.charCodeAt(i + 1) === ASTERISK) {
            const end = sql.indexOf('*/', i + 2)
            i = end < 0 ? length : end + 2
        } else if (char === SEMICOLON) {
            afterTheFirst = true
            i++
        } else if (afterTheFirst) {
            return true
        } else if (char === SINGLE_QUOTE || char === DOUBLE_QUOTE || char === BACKTICK || char === OPENING_BRACKET) {
            // A quote written twice inside closes and opens again, which is the same for this search
            const end = sql.indexOf(char === OPENING_BRACKET ? ']' : sql.charAt(i), i + 1)
            i = end < 0 ? length : end + 1
        } else {
            i++
        }
    }
    return false
}

/**
 * The error of SQL of several statements executed as an insert, an update or a delete with a driver of SQLite that
 * doesn't give the number of rows the last one changed, before anything is executed
 */
export function severalSqliteStatementsError(queryRunnerName: string): TsSqlProcessingError {
    return new TsSqlProcessingError(
        { reason: 'UNSUPPORTED_QUERY' },
        queryRunnerName +
            " can't execute SQL of several statements as an insert, an update or a delete: its driver doesn't give the number of rows the last one changed. Nothing was executed: run each statement apart",
    )
}
