// tsq_ci_replace, the case-insensitive replace registerSqliteFunctions registers for replaceAllInsensitive, gives what
// SQLite's replace gives but for the case: a null operand gives null, an empty text to look for leaves the text as it
// is, and the replacement and the text looked for are literal.

import { describe, expect, test } from '../../lib/testRunner.js'
import { isRealDbEnabled } from '../../lib/backends.js'
import { sqliteScalarFunctions } from '../../../src/utils/sqlite/sqliteFunctions.js'

const isBun = typeof globalThis.Bun !== 'undefined'

const ciReplace = sqliteScalarFunctions.find(fn => fn.name === 'tsq_ci_replace')!.fn

// Each case: the operands, what tsq_ci_replace gives with them, and what replace gives
const cases: { source: string | null, find: string | null, replacement: string | null, expected: string | null, sensitive: string | null }[] = [
    { source: 'aBcb', find: 'b', replacement: 'X', expected: 'aXcX', sensitive: 'aBcX' },
    { source: 'abc', find: '', replacement: 'X', expected: 'abc', sensitive: 'abc' },
    { source: 'abc', find: null, replacement: 'X', expected: null, sensitive: null },
    { source: 'abc', find: 'b', replacement: null, expected: null, sensitive: null },
    { source: null, find: 'b', replacement: 'X', expected: null, sensitive: null },
    { source: 'a.c abc', find: 'a.c', replacement: '$&$1\\', expected: '$&$1\\ abc', sensitive: '$&$1\\ abc' },
    { source: 'A.C abc', find: 'a.c', replacement: '$&', expected: '$& abc', sensitive: 'A.C abc' },
]

describe('SqliteCiReplace', () => {
    test('the-function-gives-what-replace-gives-but-for-the-case', () => {
        expect(cases.map(c => ciReplace(c.source, c.find, c.replacement))).toEqual(cases.map(c => c.expected))
        // The same text to look for in the next call, after another one
        expect([ciReplace('xYx', 'y', '-'), ciReplace('xYx', 'x', '-'), ciReplace('xYx', 'y', '-')]).toEqual(['x-x', '-Y-', 'x-x'])
    })

    test.skipIf(!(isBun && isRealDbEnabled('sqlite', 'native', 'newest', 'bun_sqlite')))('on-bun-sqlite-as-replace', async () => {
        const { Database } = await import('bun:sqlite')
        const { registerSqliteFunctions } = await import('../../../src/exports/v2/sqlite/bun-sqlite.js')
        const db = new Database(':memory:')
        try {
            registerSqliteFunctions(db)
            const query = db.query('select tsq_ci_replace(?1, ?2, ?3) as insensitive, replace(?1, ?2, ?3) as sensitive')
            const rows = cases.map(c => query.get(c.source, c.find, c.replacement))
            expect(rows).toEqual(cases.map(c => ({ insensitive: c.expected, sensitive: c.sensitive })))
        } finally {
            db.close()
        }
    })
})
