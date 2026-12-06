import type { HasSource } from './sources.js'
import type { NGetDBTypeFrom } from './sourceName.js'
import type { source } from './symbols.js'

/*
 * The type of a member that the query can't use there: calling it, or using it as a value, is a compile error whose
 * text is MESSAGE. The member stays in the autocompletion with the message as its type, so the user reads why it isn't
 * available, and how to write it, instead of "Type 'never' has no call signatures".
 *
 * Written through `extends infer` so the error shows the object with the message, not the name of this alias: with
 * the alias, TypeScript prints `CompileError<…>` and the parts computed from the query (the name of the database) stay
 * unresolved in the text. A union of messages gives one object with a key per message (the `[MESSAGE]` keeps the
 * union together), so the error lists all of them.
 */
export type CompileError<MESSAGE extends string> = [MESSAGE] extends [infer M extends string] ? { [K in M]: never } : never

interface DatabaseNames {
    mariaDB: 'MariaDB'
    mySql: 'MySQL'
    noopDB: 'NoopDB'
    oracle: 'Oracle'
    postgreSql: 'PostgreSQL'
    sqlite: 'SQLite'
    sqlServer: 'SQL Server'
}

/** The name the user knows the database of the query by */
export type DatabaseNameOf<T extends HasSource<any>> = DatabaseNames[NGetDBTypeFrom<T[typeof source]>]

/**
 * A member the database of the query doesn't have: `<WHAT> is not available on <database>; it is on <AVAILABLE_ON>`,
 * followed by HINT when there is another way to write it
 */
export type NotOnThisDatabase<T extends HasSource<any>, WHAT extends string, AVAILABLE_ON extends string, HINT extends string = ''> =
    CompileError<`${WHAT} is not available on ${DatabaseNameOf<T>}; it is on ${AVAILABLE_ON}${HINT extends '' ? '' : `. ${HINT}`}`>

/**
 * A member that the fluent interface of a statement offers only in a later state, a compile error in this one; `any`
 * where the interface is instantiated with `any` (the classes that implement the fluent interfaces), so the method of
 * the class implements it
 */
export type CompileErrorInThisState<T, MESSAGE extends string> = unknown extends T ? (0 extends (1 & T) ? any : CompileError<MESSAGE>) : CompileError<MESSAGE>

/** A method of an update or a delete that needs its where first */
export type NeedsWhere<T, WHAT extends string, STATEMENT extends 'update' | 'delete'> =
    CompileErrorInThisState<T, `${WHAT} needs a where first: add where(...), or start with ${STATEMENT extends 'update' ? 'updateAllowingNoWhere' : 'deleteAllowingNoWhereFrom'}(...) to ${STATEMENT} every row`>

/**
 * A method of an insert that needs a value for every required column: one message per column missing, MISSING_COLUMNS
 * being the names (of the columns, or of the shape when the insert is shaped), and per required column of the table
 * that the shape doesn't have, MISSING_IN_SHAPE
 */
export type NeedsRequiredColumns<T, WHAT extends string, MISSING_COLUMNS, MISSING_IN_SHAPE = never> =
    CompileErrorInThisState<T,
        | `${WHAT} needs a value for the required column ${MISSING_COLUMNS & string}: give it with set(...)`
        | `${WHAT} needs the required column ${MISSING_IN_SHAPE & string}, which the shape doesn't have: add it with extendShape(...)`
    >
