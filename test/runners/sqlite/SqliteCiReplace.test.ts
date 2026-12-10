// tsq_ci_replace, the case-insensitive replace registerSqliteFunctions registers for replaceAllInsensitive, gives what
// SQLite's replace gives but for the case: a null operand gives null, and the replacement and the text looked for are
// literal. An empty text to look for puts the replacement at every position, as String.prototype.replaceAll does
// (between the characters, as the other databases do), where replace gives the text as it is; replaceAll with an empty
// text writes the same with tsq_ci_replace. Without the functions of the library, a recursive query gives the same.

import { describe, expect, test } from '../../lib/testRunner.js'
import { isRealDbEnabled } from '../../lib/backends.js'
import { sqlFn } from '../../lib/sqliteFunctions.js'
import { SqliteConnection } from '#ts-sql-query/sqlite'
import { MockQueryRunner } from '#ts-sql-query'

const isBun = typeof globalThis.Bun !== 'undefined'

const ciReplace = sqlFn('tsq_ci_replace')

// Each case: the operands, what tsq_ci_replace gives with them, and what replace gives
const cases: { source: string | null; find: string | null; replacement: string | null; expected: string | null; sensitive: string | null }[] = [
    { source: 'aBcb', find: 'b', replacement: 'X', expected: 'aXcX', sensitive: 'aBcX' },
    { source: 'abc', find: null, replacement: 'X', expected: null, sensitive: null },
    { source: 'abc', find: 'b', replacement: null, expected: null, sensitive: null },
    { source: null, find: 'b', replacement: 'X', expected: null, sensitive: null },
    { source: 'a.c abc', find: 'a.c', replacement: '$&$1\\', expected: '$&$1\\ abc', sensitive: '$&$1\\ abc' },
    { source: 'A.C abc', find: 'a.c', replacement: '$&', expected: '$& abc', sensitive: 'A.C abc' },
]

// Each case: the text, the replacement, and the text with the replacement at every position
const emptyFindCases: { source: string | null; replacement: string; expected: string | null }[] = [
    { source: 'aBcb', replacement: 'X', expected: 'XaXBXcXbX' },
    { source: '', replacement: 'X', expected: 'X' },
    { source: 'a\nb', replacement: '$&\\', expected: '$&\\a$&\\\n$&\\b$&\\' },
    { source: 'a\u{1F600}b', replacement: '-', expected: '-a-\u{1F600}-b-' },
    { source: null, replacement: 'X', expected: null },
]

class SqliteDB extends SqliteConnection<'SqliteDB'> {
    protected override allowEmptyString = true
}
class SqliteFunctionsDB extends SqliteDB {
    protected override libraryFunctions = 'installed' as const
}

/** The params of these queries, texts or null, as bun:sqlite binds them */
function textsOf(params: unknown[]): (string | null)[] {
    return params.map((param) => {
        if (typeof param !== 'string' && param !== null) {
            throw new Error('Not a text: ' + typeof param)
        }
        return param
    })
}

describe('SqliteCiReplace', () => {
    test('the-function-gives-what-replace-gives-but-for-the-case', () => {
        expect(cases.map((c) => ciReplace(c.source, c.find, c.replacement))).toEqual(cases.map((c) => c.expected))
        // The same text to look for in the next call, after another one
        expect([ciReplace('xYx', 'y', '-'), ciReplace('xYx', 'x', '-'), ciReplace('xYx', 'y', '-')]).toEqual(['x-x', '-Y-', 'x-x'])
    })

    test('an-empty-text-to-look-for-puts-the-replacement-at-every-position', () => {
        expect(emptyFindCases.map((c) => ciReplace(c.source, '', c.replacement))).toEqual(emptyFindCases.map((c) => c.expected))
    })

    test.skipIf(!(isBun && isRealDbEnabled('sqlite', 'native', 'newest', 'bun_sqlite')))(
        'on-bun-sqlite-replace-all-with-an-empty-text-to-look-for',
        async () => {
            const { Database } = await import('bun:sqlite')
            const { registerSqliteFunctions } = await import('#ts-sql-query/sqlite/bun-sqlite')
            const db = new Database(':memory:')
            try {
                registerSqliteFunctions(db)
                const withFunctions = new SqliteFunctionsDB(new MockQueryRunner(() => []))
                const withoutFunctions = new SqliteDB(new MockQueryRunner(() => []))
                const rows = emptyFindCases.map((c) => {
                    const functions = withFunctions
                        .selectFromNoTable()
                        .select({ v: withFunctions.optionalConst(c.source, 'string').replaceAll('', c.replacement) })
                    const inline = withoutFunctions
                        .selectFromNoTable()
                        .select({ v: withoutFunctions.optionalConst(c.source, 'string').replaceAll('', c.replacement) })
                    return [db.query(functions.query()).get(...textsOf(functions.params())), db.query(inline.query()).get(...textsOf(inline.params()))]
                })
                expect(rows).toEqual(emptyFindCases.map((c) => [{ v: c.expected }, { v: c.expected }]))
            } finally {
                db.close()
            }
        },
    )

    test.skipIf(!(isBun && isRealDbEnabled('sqlite', 'native', 'newest', 'bun_sqlite')))('on-bun-sqlite-as-replace', async () => {
        const { Database } = await import('bun:sqlite')
        const { registerSqliteFunctions } = await import('#ts-sql-query/sqlite/bun-sqlite')
        const db = new Database(':memory:')
        try {
            registerSqliteFunctions(db)
            const query = db.query('select tsq_ci_replace(?1, ?2, ?3) as insensitive, replace(?1, ?2, ?3) as sensitive')
            const rows = cases.map((c) => query.get(c.source, c.find, c.replacement))
            expect(rows).toEqual(cases.map((c) => ({ insensitive: c.expected, sensitive: c.sensitive })))
        } finally {
            db.close()
        }
    })

    test.skipIf(!(isBun && isRealDbEnabled('sqlite', 'native', 'newest', 'bun_sqlite')))(
        'on-bun-sqlite-the-recursive-query-gives-what-the-function-gives',
        async () => {
            const { Database } = await import('bun:sqlite')
            const { registerSqliteFunctions } = await import('#ts-sql-query/sqlite/bun-sqlite')
            const db = new Database(':memory:')
            try {
                registerSqliteFunctions(db)
                const all = [
                    ...cases,
                    { source: 'aBcb', find: '', replacement: 'X' },
                    { source: '', find: '', replacement: 'X' },
                    { source: '', find: 'b', replacement: 'X' },
                    { source: 'abc', find: 'z', replacement: null },
                    { source: 'aAaAa', find: 'aa', replacement: 'aa' },
                    { source: 'a\u{1F600}B\nb', find: 'B', replacement: '\u{1F600}' },
                ]
                const gives = (connection: SqliteDB, literals: boolean) =>
                    all.map((c) => {
                        const text = connection.optionalConst(c.source, 'string')
                        const find = connection.optionalConst(c.find, 'string')
                        const replacement = connection.optionalConst(c.replacement, 'string')
                        // As a value of the query, and as texts where they have a value
                        const value =
                            literals && c.find !== null && c.replacement !== null
                                ? text.replaceAllInsensitive(c.find, c.replacement)
                                : text.replaceAllInsensitive(find.concat(''), replacement.concat(''))
                        const query = connection.selectFromNoTable().select({ v: value })
                        return db.query(query.query()).get(...textsOf(query.params()))
                    })
                const expected = gives(new SqliteFunctionsDB(new MockQueryRunner(() => [])), false)
                expect(gives(new SqliteDB(new MockQueryRunner(() => [])), false)).toEqual(expected)
                expect(gives(new SqliteDB(new MockQueryRunner(() => [])), true)).toEqual(expected)
            } finally {
                db.close()
            }
        },
    )
})
