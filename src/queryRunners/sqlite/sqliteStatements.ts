import { TsSqlProcessingError } from '../../errors/TsSqlError.js'

const TAB = 9
const LINE_FEED = 10
const FORM_FEED = 12
const CARRIAGE_RETURN = 13
const SPACE = 32
const DOUBLE_QUOTE = 34
const DOLLAR = 36
const SINGLE_QUOTE = 39
const ASTERISK = 42
const MINUS = 45
const SLASH = 47
const DIGIT_0 = 48
const DIGIT_9 = 57
const SEMICOLON = 59
const UPPER_A = 65
const UPPER_Z = 90
const OPENING_BRACKET = 91
const UNDERSCORE = 95
const BACKTICK = 96
const LOWER_A = 97
const LOWER_Z = 122
const FIRST_NON_ASCII = 128

// The tokens and states of sqlite3_complete, the function of SQLite that says where a statement ends: the `;` inside
// the body of a `create trigger` (between `begin` and `end`) doesn't end it
const SEMI_TOKEN = 0
const OTHER_TOKEN = 1
const EXPLAIN_TOKEN = 2
const CREATE_TOKEN = 3
const TEMP_TOKEN = 4
const TRIGGER_TOKEN = 5
const END_TOKEN = 6
const START_STATE = 0
const NORMAL_STATE = 1
const EXPLAIN_STATE = 2
const CREATE_STATE = 3
const TRIGGER_STATE = 4
const SEMI_IN_TRIGGER_STATE = 5
const END_STATE = 6

/**
 * Whether the SQL has a statement after the first one, read as SQLite separates its statements (sqlite3_complete): a
 * `;` outside a text, a quoted name, a comment and the body of a `create trigger`, followed by something else than
 * spaces, comments and more `;`
 */
export function hasSeveralSqliteStatements(sql: string): boolean {
    if (sql.indexOf(';') < 0) {
        return false
    }
    let state = START_STATE
    let oneEnded = false
    for (let i = 0, length = sql.length; i < length;) {
        const char = sql.charCodeAt(i)
        let token: number
        if (char === SPACE || char === TAB || char === LINE_FEED || char === CARRIAGE_RETURN || char === FORM_FEED) {
            i++
            continue
        } else if (char === MINUS && sql.charCodeAt(i + 1) === MINUS) {
            const end = sql.indexOf('\n', i + 2)
            i = end < 0 ? length : end + 1
            continue
        } else if (char === SLASH && sql.charCodeAt(i + 1) === ASTERISK) {
            const end = sql.indexOf('*/', i + 2)
            i = end < 0 ? length : end + 2
            continue
        } else if (char === SEMICOLON) {
            token = SEMI_TOKEN
            i++
        } else if (char === SINGLE_QUOTE || char === DOUBLE_QUOTE || char === BACKTICK || char === OPENING_BRACKET) {
            // A quote written twice inside closes and opens again, which is the same for this search
            const end = sql.indexOf(char === OPENING_BRACKET ? ']' : sql.charAt(i), i + 1)
            i = end < 0 ? length : end + 1
            token = OTHER_TOKEN
        } else if (isIdentifierChar(char)) {
            const start = i
            i++
            while (i < length && isIdentifierChar(sql.charCodeAt(i))) {
                i++
            }
            token = keywordTokenOf(sql, start, i)
        } else {
            i++
            token = OTHER_TOKEN
        }
        if (token !== SEMI_TOKEN && state === START_STATE && oneEnded) {
            return true
        }
        const next = nextState(state, token)
        if (next === START_STATE && state !== START_STATE) {
            oneEnded = true
        }
        state = next
    }
    return false
}

/** The state after the token, as in sqlite3_complete */
function nextState(state: number, token: number): number {
    switch (state) {
        case START_STATE:
            return token === SEMI_TOKEN ? START_STATE : token === EXPLAIN_TOKEN ? EXPLAIN_STATE : token === CREATE_TOKEN ? CREATE_STATE : NORMAL_STATE
        case EXPLAIN_STATE:
            return token === SEMI_TOKEN ? START_STATE : token === OTHER_TOKEN ? EXPLAIN_STATE : token === CREATE_TOKEN ? CREATE_STATE : NORMAL_STATE
        case CREATE_STATE:
            return token === SEMI_TOKEN ? START_STATE : token === TEMP_TOKEN ? CREATE_STATE : token === TRIGGER_TOKEN ? TRIGGER_STATE : NORMAL_STATE
        case TRIGGER_STATE:
            return token === SEMI_TOKEN ? SEMI_IN_TRIGGER_STATE : TRIGGER_STATE
        case SEMI_IN_TRIGGER_STATE:
            return token === SEMI_TOKEN ? SEMI_IN_TRIGGER_STATE : token === END_TOKEN ? END_STATE : TRIGGER_STATE
        case END_STATE:
            return token === SEMI_TOKEN ? START_STATE : TRIGGER_STATE
        default:
            return token === SEMI_TOKEN ? START_STATE : NORMAL_STATE
    }
}

/** Whether the character is part of a name or a keyword, as SQLite reads them */
function isIdentifierChar(char: number): boolean {
    return (
        (char >= LOWER_A && char <= LOWER_Z) ||
        (char >= UPPER_A && char <= UPPER_Z) ||
        (char >= DIGIT_0 && char <= DIGIT_9) ||
        char === UNDERSCORE ||
        char === DOLLAR ||
        char >= FIRST_NON_ASCII
    )
}

/** The token of the word between start and end: one of the keywords sqlite3_complete looks at, or another token */
function keywordTokenOf(sql: string, start: number, end: number): number {
    switch (end - start) {
        case 3:
            return isKeyword(sql, start, 'end') ? END_TOKEN : OTHER_TOKEN
        case 4:
            return isKeyword(sql, start, 'temp') ? TEMP_TOKEN : OTHER_TOKEN
        case 6:
            return isKeyword(sql, start, 'create') ? CREATE_TOKEN : OTHER_TOKEN
        case 7:
            return isKeyword(sql, start, 'trigger') ? TRIGGER_TOKEN : isKeyword(sql, start, 'explain') ? EXPLAIN_TOKEN : OTHER_TOKEN
        case 9:
            return isKeyword(sql, start, 'temporary') ? TEMP_TOKEN : OTHER_TOKEN
        default:
            return OTHER_TOKEN
    }
}

/**
 * Whether the word that starts at start is the keyword, in lower case, in any case: a letter in upper case differs
 * from its lower case only by the bit 0x20, which doesn't turn a digit, `_`, `$` or a character beyond ASCII into a
 * letter
 */
function isKeyword(sql: string, start: number, keyword: string): boolean {
    for (let i = 0, length = keyword.length; i < length; i++) {
        if ((sql.charCodeAt(start + i) | 0x20) !== keyword.charCodeAt(i)) {
            return false
        }
    }
    return true
}

/**
 * The error of SQL of several statements executed as an insert, an update or a delete with a driver of SQLite that
 * doesn't give the result of the last one (its count, the id it inserted), before anything is executed
 */
export function severalSqliteStatementsError(queryRunnerName: string): TsSqlProcessingError {
    return new TsSqlProcessingError(
        { reason: 'UNSUPPORTED_QUERY' },
        queryRunnerName +
            " can't execute SQL of several statements as an insert, an update or a delete: its driver doesn't give the result of the last one. Nothing was executed: run each statement apart",
    )
}

/**
 * The error of SQL of several statements with params with a driver of SQLite that prepares one statement, before
 * anything is executed: the driver rejects the others or ignores them
 */
export function severalSqliteStatementsWithParamsError(queryRunnerName: string): TsSqlProcessingError {
    return new TsSqlProcessingError(
        { reason: 'UNSUPPORTED_QUERY' },
        queryRunnerName +
            " can't execute SQL of several statements with params: its driver prepares only one. Nothing was executed: run each statement apart, or SQL without params",
    )
}

/**
 * The error of SQL of several statements executed as a query that reads rows with a driver of SQLite, before anything
 * is executed: the driver runs only the first one, or gives only its rows
 */
export function severalSqliteStatementsReadError(queryRunnerName: string): TsSqlProcessingError {
    return new TsSqlProcessingError(
        { reason: 'UNSUPPORTED_QUERY' },
        queryRunnerName +
            " can't execute SQL of several statements as a query that reads rows: its driver runs only the first one or gives only its rows. Nothing was executed: run each statement apart",
    )
}
