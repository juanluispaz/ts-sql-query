import type { HasSource } from './ITableOrView.js'
import type { NGetDBTypeFrom } from './sourceName.js'
import type { source } from './symbols.js'

/*
 * The type of a member that the query can't use there: calling it, or using it as a value, is a compile error whose
 * text is MESSAGE. The member stays in the autocompletion with the message as its type, so the user reads why it isn't
 * available, and how to write it, instead of "Type 'never' has no call signatures".
 *
 * Written through `extends infer` so the error shows the object with the message, not the name of this alias: with
 * the alias, TypeScript prints `CompileError<…>` and the parts computed from the query (the name of the database) stay
 * unresolved in the text.
 */
export type CompileError<MESSAGE extends string> = MESSAGE extends infer M extends string ? { [K in M]: never } : never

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
