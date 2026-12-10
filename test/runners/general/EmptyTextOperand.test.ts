// An empty text known when the query is built ('' or a constant '') as an operand of a text operation is written as what
// it means, whatever allowEmptyString says (without it, an empty text the query sends is null): concat and
// concatIgnoringNull write the literal '' (Oracle, where '' is null, writes the other operand alone); contains,
// startsWith, endsWith, their not and Insensitive forms write `like '%'` (`not like '%'`), true for every text and null
// for a null one; replaceAll and replaceAllInsensitive write the literal '' as the replacement, and with an empty text to
// look for put the replacement at every position, or are rejected where the database has no way (MySQL before 8.0 and SQL
// Server before 2025, whose replace gives the text as it is). On Oracle, a text to look for or a replacement that can be null when the query runs writes a case that gives null,
// as on the other databases, unless ignoreNullInConcat keeps the native replace.

import { describe, expect, test } from '../../lib/testRunner.js'
import { MariaDBConnection } from '#ts-sql-query/mariadb'
import { MySqlConnection } from '#ts-sql-query/mysql'
import { OracleConnection } from '#ts-sql-query/oracle'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { SqlServerConnection } from '#ts-sql-query/sqlserver'
import { SqliteConnection } from '#ts-sql-query/sqlite'
import { MockQueryRunner, type QueryRunner } from '#ts-sql-query'

class PostgreSqlDB extends PostgreSqlConnection<'PostgreSqlDB'> {
    constructor(queryRunner: QueryRunner, allowEmptyString: boolean) {
        super(queryRunner)
        this.allowEmptyString = allowEmptyString
    }
}
class MySqlDB extends MySqlConnection<'MySqlDB'> {
    constructor(queryRunner: QueryRunner, allowEmptyString: boolean, compatibilityVersion = Number.POSITIVE_INFINITY) {
        super(queryRunner)
        this.allowEmptyString = allowEmptyString
        this.compatibilityVersion = compatibilityVersion
    }
}
class MariaDB extends MariaDBConnection<'MariaDB'> {
    constructor(queryRunner: QueryRunner, allowEmptyString: boolean) {
        super(queryRunner)
        this.allowEmptyString = allowEmptyString
    }
}
class OracleDB extends OracleConnection<'OracleDB'> {
    constructor(queryRunner: QueryRunner, allowEmptyString: boolean, mode: 'default' | 'ignoreNullInConcat' | 'libraryFunctions') {
        super(queryRunner)
        this.allowEmptyString = allowEmptyString
        this.ignoreNullInConcat = mode === 'ignoreNullInConcat'
        this.libraryFunctions = mode === 'libraryFunctions' ? 'installed' : 'not installed'
    }
}
class SqlServerDB extends SqlServerConnection<'SqlServerDB'> {
    constructor(queryRunner: QueryRunner, allowEmptyString: boolean, compatibilityVersion = Number.POSITIVE_INFINITY) {
        super(queryRunner)
        this.allowEmptyString = allowEmptyString
        this.compatibilityVersion = compatibilityVersion
    }
}
class SqliteDB extends SqliteConnection<'SqliteDB'> {
    constructor(queryRunner: QueryRunner, allowEmptyString: boolean, libraryFunctions: boolean) {
        super(queryRunner)
        this.allowEmptyString = allowEmptyString
        this.libraryFunctions = libraryFunctions ? 'installed' : 'not installed'
    }
}

const runner = () => new MockQueryRunner(() => [])

type Built = { query(): string; params(): unknown[] }

// Each operation with '' and with a constant '': both write the same SQL with the same params
function sqlOf(forms: Built[]): [string, unknown[]] {
    const first: [string, unknown[]] = [forms[0]!.query(), forms[0]!.params()]
    for (let i = 1; i < forms.length; i++) {
        expect([forms[i]!.query(), forms[i]!.params()]).toEqual(first)
    }
    return first
}

function sqlOfAll(operations: Record<string, Built[]>): Record<string, [string, unknown[]]> {
    const result: Record<string, [string, unknown[]]> = {}
    for (const name of Object.keys(operations)) {
        result[name] = sqlOf(operations[name]!)
    }
    return result
}

const affixes = ['contains', 'startsWith', 'endsWith', 'containsInsensitive', 'startsWithInsensitive', 'endsWithInsensitive'] as const
const notAffixes = ['notContains', 'notStartsWith', 'notEndsWith', 'notContainsInsensitive', 'notStartsWithInsensitive', 'notEndsWithInsensitive'] as const

// The expected SQL of each operation over the text 'abc', with the placeholder of the first and the second parameter
function expectedOf(
    select: (expression: string, params: unknown[]) => [string, unknown[]],
    p1: string,
    p2: string,
    sql: {
        concat: string
        receiverConcat: string
        concatIgnoringNull: string
        receiverConcatIgnoringNull: string
        like: string
        notLike: string
        deleteMatches: string
        deleteMatchesInsensitive: string
        /** undefined where it is rejected */
        emptyFind: string | undefined
        emptyFindParams: unknown[]
    },
): Record<string, [string, unknown[]]> {
    const result: Record<string, [string, unknown[]]> = {
        concat: select(sql.concat, ['abc']),
        receiverConcat: select(sql.receiverConcat, ['abc']),
        concatIgnoringNull: select(sql.concatIgnoringNull, ['abc']),
        receiverConcatIgnoringNull: select(sql.receiverConcatIgnoringNull, ['abc']),
        replaceAllDeletes: select(sql.deleteMatches.replace('$1', p1).replace('$2', p2), ['abc', 'b']),
        replaceAllInsensitiveDeletes: select(sql.deleteMatchesInsensitive.replace('$1', p1).replace('$2', p2), ['abc', 'b']),
    }
    if (sql.emptyFind !== undefined) {
        result['replaceAllEmptyFind'] = select(sql.emptyFind, sql.emptyFindParams)
        result['replaceAllInsensitiveEmptyFind'] = select(sql.emptyFind, sql.emptyFindParams)
    }
    for (const name of affixes) {
        result[name] = select(sql.like, ['abc'])
    }
    for (const name of notAffixes) {
        result[name] = select(sql.notLike, ['abc'])
    }
    return result
}

describe('EmptyTextOperand', () => {
    test('postgresql', () => {
        for (const allowEmptyString of [false, true]) {
            const conn = new PostgreSqlDB(runner(), allowEmptyString)
            const q = () => conn.selectFromNoTable()
            const t = conn.const('abc', 'string')
            const e = conn.const('', 'string')
            const expected = expectedOf(
                (expression: string, params: unknown[]): [string, unknown[]] => ['select ' + expression + ' as v', params],
                '$1',
                '$2',
                {
                    concat: "$1 || ''",
                    receiverConcat: "'' || $1",
                    concatIgnoringNull: "$1 || ''",
                    receiverConcatIgnoringNull: "'' || $1",
                    like: "$1 like '%'",
                    notLike: "$1 not like '%'",
                    deleteMatches: "replace($1, $2, '')",
                    deleteMatchesInsensitive: "regexp_replace($1, $2, '', 'gi')",
                    emptyFind: "regexp_replace($1, '', $2, 'g')",
                    emptyFindParams: ['abc', 'X'],
                },
            )
            expect(
                sqlOfAll({
                    concat: [q().select({ v: t.concat('') }), q().select({ v: t.concat(e) })],
                    receiverConcat: [q().select({ v: e.concat(t) })],
                    concatIgnoringNull: [q().select({ v: t.concatIgnoringNull('') }), q().select({ v: t.concatIgnoringNull(e) })],
                    receiverConcatIgnoringNull: [q().select({ v: e.concatIgnoringNull(t) })],
                    contains: [q().select({ v: t.contains('') }), q().select({ v: t.contains(e) })],
                    startsWith: [q().select({ v: t.startsWith('') }), q().select({ v: t.startsWith(e) })],
                    endsWith: [q().select({ v: t.endsWith('') }), q().select({ v: t.endsWith(e) })],
                    containsInsensitive: [q().select({ v: t.containsInsensitive('') }), q().select({ v: t.containsInsensitive(e) })],
                    startsWithInsensitive: [q().select({ v: t.startsWithInsensitive('') }), q().select({ v: t.startsWithInsensitive(e) })],
                    endsWithInsensitive: [q().select({ v: t.endsWithInsensitive('') }), q().select({ v: t.endsWithInsensitive(e) })],
                    notContains: [q().select({ v: t.notContains('') }), q().select({ v: t.notContains(e) })],
                    notStartsWith: [q().select({ v: t.notStartsWith('') }), q().select({ v: t.notStartsWith(e) })],
                    notEndsWith: [q().select({ v: t.notEndsWith('') }), q().select({ v: t.notEndsWith(e) })],
                    notContainsInsensitive: [q().select({ v: t.notContainsInsensitive('') }), q().select({ v: t.notContainsInsensitive(e) })],
                    notStartsWithInsensitive: [q().select({ v: t.notStartsWithInsensitive('') }), q().select({ v: t.notStartsWithInsensitive(e) })],
                    notEndsWithInsensitive: [q().select({ v: t.notEndsWithInsensitive('') }), q().select({ v: t.notEndsWithInsensitive(e) })],
                    replaceAllDeletes: [q().select({ v: t.replaceAll('b', '') }), q().select({ v: t.replaceAll('b', e) })],
                    replaceAllInsensitiveDeletes: [q().select({ v: t.replaceAllInsensitive('b', '') }), q().select({ v: t.replaceAllInsensitive('b', e) })],
                    replaceAllEmptyFind: [q().select({ v: t.replaceAll('', 'X') }), q().select({ v: t.replaceAll(e, 'X') })],
                    replaceAllInsensitiveEmptyFind: [q().select({ v: t.replaceAllInsensitive('', 'X') }), q().select({ v: t.replaceAllInsensitive(e, 'X') })],
                }),
            ).toEqual(expected)
        }
    })
    test('mysql', () => {
        for (const allowEmptyString of [false, true]) {
            const conn = new MySqlDB(runner(), allowEmptyString)
            const q = () => conn.selectFromNoTable()
            const t = conn.const('abc', 'string')
            const e = conn.const('', 'string')
            const expected = expectedOf((expression: string, params: unknown[]): [string, unknown[]] => ['select ' + expression + ' as v', params], '?', '?', {
                concat: "concat(?, '')",
                receiverConcat: "concat('', ?)",
                concatIgnoringNull: "concat_ws('', ?, '')",
                receiverConcatIgnoringNull: "concat_ws('', '', ?)",
                like: "? like '%'",
                notLike: "? not like '%'",
                deleteMatches: "replace(?, ?, '')",
                deleteMatchesInsensitive: "regexp_replace(?, ?, '')",
                emptyFind: "concat(?, regexp_replace(?, '(?s)(.)', concat('$1', ?)))",
                emptyFindParams: ['X', 'abc', 'X'],
            })
            expect(
                sqlOfAll({
                    concat: [q().select({ v: t.concat('') }), q().select({ v: t.concat(e) })],
                    receiverConcat: [q().select({ v: e.concat(t) })],
                    concatIgnoringNull: [q().select({ v: t.concatIgnoringNull('') }), q().select({ v: t.concatIgnoringNull(e) })],
                    receiverConcatIgnoringNull: [q().select({ v: e.concatIgnoringNull(t) })],
                    contains: [q().select({ v: t.contains('') }), q().select({ v: t.contains(e) })],
                    startsWith: [q().select({ v: t.startsWith('') }), q().select({ v: t.startsWith(e) })],
                    endsWith: [q().select({ v: t.endsWith('') }), q().select({ v: t.endsWith(e) })],
                    containsInsensitive: [q().select({ v: t.containsInsensitive('') }), q().select({ v: t.containsInsensitive(e) })],
                    startsWithInsensitive: [q().select({ v: t.startsWithInsensitive('') }), q().select({ v: t.startsWithInsensitive(e) })],
                    endsWithInsensitive: [q().select({ v: t.endsWithInsensitive('') }), q().select({ v: t.endsWithInsensitive(e) })],
                    notContains: [q().select({ v: t.notContains('') }), q().select({ v: t.notContains(e) })],
                    notStartsWith: [q().select({ v: t.notStartsWith('') }), q().select({ v: t.notStartsWith(e) })],
                    notEndsWith: [q().select({ v: t.notEndsWith('') }), q().select({ v: t.notEndsWith(e) })],
                    notContainsInsensitive: [q().select({ v: t.notContainsInsensitive('') }), q().select({ v: t.notContainsInsensitive(e) })],
                    notStartsWithInsensitive: [q().select({ v: t.notStartsWithInsensitive('') }), q().select({ v: t.notStartsWithInsensitive(e) })],
                    notEndsWithInsensitive: [q().select({ v: t.notEndsWithInsensitive('') }), q().select({ v: t.notEndsWithInsensitive(e) })],
                    replaceAllDeletes: [q().select({ v: t.replaceAll('b', '') }), q().select({ v: t.replaceAll('b', e) })],
                    replaceAllInsensitiveDeletes: [q().select({ v: t.replaceAllInsensitive('b', '') }), q().select({ v: t.replaceAllInsensitive('b', e) })],
                    replaceAllEmptyFind: [q().select({ v: t.replaceAll('', 'X') }), q().select({ v: t.replaceAll(e, 'X') })],
                    replaceAllInsensitiveEmptyFind: [q().select({ v: t.replaceAllInsensitive('', 'X') }), q().select({ v: t.replaceAllInsensitive(e, 'X') })],
                }),
            ).toEqual(expected)
        }
    })
    test('mysql-5.7', () => {
        for (const allowEmptyString of [false, true]) {
            const conn = new MySqlDB(runner(), allowEmptyString, 5_007_000)
            const q = () => conn.selectFromNoTable()
            const t = conn.const('abc', 'string')
            const e = conn.const('', 'string')
            const expected = expectedOf((expression: string, params: unknown[]): [string, unknown[]] => ['select ' + expression + ' as v', params], '?', '?', {
                concat: "concat(?, '')",
                receiverConcat: "concat('', ?)",
                concatIgnoringNull: "concat_ws('', ?, '')",
                receiverConcatIgnoringNull: "concat_ws('', '', ?)",
                like: "? like '%'",
                notLike: "? not like '%'",
                deleteMatches: "replace(?, ?, '')",
                deleteMatchesInsensitive: "regexp_replace(?, ?, '')",
                emptyFind: undefined,
                emptyFindParams: [],
            })
            expect(
                sqlOfAll({
                    concat: [q().select({ v: t.concat('') }), q().select({ v: t.concat(e) })],
                    receiverConcat: [q().select({ v: e.concat(t) })],
                    concatIgnoringNull: [q().select({ v: t.concatIgnoringNull('') }), q().select({ v: t.concatIgnoringNull(e) })],
                    receiverConcatIgnoringNull: [q().select({ v: e.concatIgnoringNull(t) })],
                    contains: [q().select({ v: t.contains('') }), q().select({ v: t.contains(e) })],
                    startsWith: [q().select({ v: t.startsWith('') }), q().select({ v: t.startsWith(e) })],
                    endsWith: [q().select({ v: t.endsWith('') }), q().select({ v: t.endsWith(e) })],
                    containsInsensitive: [q().select({ v: t.containsInsensitive('') }), q().select({ v: t.containsInsensitive(e) })],
                    startsWithInsensitive: [q().select({ v: t.startsWithInsensitive('') }), q().select({ v: t.startsWithInsensitive(e) })],
                    endsWithInsensitive: [q().select({ v: t.endsWithInsensitive('') }), q().select({ v: t.endsWithInsensitive(e) })],
                    notContains: [q().select({ v: t.notContains('') }), q().select({ v: t.notContains(e) })],
                    notStartsWith: [q().select({ v: t.notStartsWith('') }), q().select({ v: t.notStartsWith(e) })],
                    notEndsWith: [q().select({ v: t.notEndsWith('') }), q().select({ v: t.notEndsWith(e) })],
                    notContainsInsensitive: [q().select({ v: t.notContainsInsensitive('') }), q().select({ v: t.notContainsInsensitive(e) })],
                    notStartsWithInsensitive: [q().select({ v: t.notStartsWithInsensitive('') }), q().select({ v: t.notStartsWithInsensitive(e) })],
                    notEndsWithInsensitive: [q().select({ v: t.notEndsWithInsensitive('') }), q().select({ v: t.notEndsWithInsensitive(e) })],
                    replaceAllDeletes: [q().select({ v: t.replaceAll('b', '') }), q().select({ v: t.replaceAll('b', e) })],
                    replaceAllInsensitiveDeletes: [q().select({ v: t.replaceAllInsensitive('b', '') }), q().select({ v: t.replaceAllInsensitive('b', e) })],
                }),
            ).toEqual(expected)
            for (const v of [t.replaceAll('', 'X'), t.replaceAll(e, 'X'), t.replaceAllInsensitive('', 'X'), t.replaceAllInsensitive(e, 'X')]) {
                expect(() => q().select({ v }).query()).toThrow('need a database with regexp_replace')
            }
        }
    })
    test('mariadb', () => {
        for (const allowEmptyString of [false, true]) {
            const conn = new MariaDB(runner(), allowEmptyString)
            const q = () => conn.selectFromNoTable()
            const t = conn.const('abc', 'string')
            const e = conn.const('', 'string')
            const expected = expectedOf((expression: string, params: unknown[]): [string, unknown[]] => ['select ' + expression + ' as v', params], '?', '?', {
                concat: "concat(?, '')",
                receiverConcat: "concat('', ?)",
                concatIgnoringNull: "concat_ws('', ?, '')",
                receiverConcatIgnoringNull: "concat_ws('', '', ?)",
                like: "? like '%'",
                notLike: "? not like '%'",
                deleteMatches: "replace(?, ?, '')",
                deleteMatchesInsensitive: "regexp_replace(?, ?, '')",
                emptyFind: "concat(?, regexp_replace(?, '(?s)(.)', concat('\\\\1', ?)))",
                emptyFindParams: ['X', 'abc', 'X'],
            })
            expect(
                sqlOfAll({
                    concat: [q().select({ v: t.concat('') }), q().select({ v: t.concat(e) })],
                    receiverConcat: [q().select({ v: e.concat(t) })],
                    concatIgnoringNull: [q().select({ v: t.concatIgnoringNull('') }), q().select({ v: t.concatIgnoringNull(e) })],
                    receiverConcatIgnoringNull: [q().select({ v: e.concatIgnoringNull(t) })],
                    contains: [q().select({ v: t.contains('') }), q().select({ v: t.contains(e) })],
                    startsWith: [q().select({ v: t.startsWith('') }), q().select({ v: t.startsWith(e) })],
                    endsWith: [q().select({ v: t.endsWith('') }), q().select({ v: t.endsWith(e) })],
                    containsInsensitive: [q().select({ v: t.containsInsensitive('') }), q().select({ v: t.containsInsensitive(e) })],
                    startsWithInsensitive: [q().select({ v: t.startsWithInsensitive('') }), q().select({ v: t.startsWithInsensitive(e) })],
                    endsWithInsensitive: [q().select({ v: t.endsWithInsensitive('') }), q().select({ v: t.endsWithInsensitive(e) })],
                    notContains: [q().select({ v: t.notContains('') }), q().select({ v: t.notContains(e) })],
                    notStartsWith: [q().select({ v: t.notStartsWith('') }), q().select({ v: t.notStartsWith(e) })],
                    notEndsWith: [q().select({ v: t.notEndsWith('') }), q().select({ v: t.notEndsWith(e) })],
                    notContainsInsensitive: [q().select({ v: t.notContainsInsensitive('') }), q().select({ v: t.notContainsInsensitive(e) })],
                    notStartsWithInsensitive: [q().select({ v: t.notStartsWithInsensitive('') }), q().select({ v: t.notStartsWithInsensitive(e) })],
                    notEndsWithInsensitive: [q().select({ v: t.notEndsWithInsensitive('') }), q().select({ v: t.notEndsWithInsensitive(e) })],
                    replaceAllDeletes: [q().select({ v: t.replaceAll('b', '') }), q().select({ v: t.replaceAll('b', e) })],
                    replaceAllInsensitiveDeletes: [q().select({ v: t.replaceAllInsensitive('b', '') }), q().select({ v: t.replaceAllInsensitive('b', e) })],
                    replaceAllEmptyFind: [q().select({ v: t.replaceAll('', 'X') }), q().select({ v: t.replaceAll(e, 'X') })],
                    replaceAllInsensitiveEmptyFind: [q().select({ v: t.replaceAllInsensitive('', 'X') }), q().select({ v: t.replaceAllInsensitive(e, 'X') })],
                }),
            ).toEqual(expected)
        }
    })
    test('oracle', () => {
        for (const allowEmptyString of [false, true]) {
            for (const mode of ['default', 'ignoreNullInConcat', 'libraryFunctions'] as const) {
                const conn = new OracleDB(runner(), allowEmptyString, mode)
                const q = () => conn.selectFromNoTable()
                const t = conn.const('abc', 'string')
                const e = conn.const('', 'string')
                const caseOf = (condition: string) => 'case when ' + condition + ' then 1 else 0 end'
                const expected = expectedOf(
                    (expression: string, params: unknown[]): [string, unknown[]] => ['select ' + expression + ' as "v" from dual', params],
                    ':0',
                    ':1',
                    {
                        concat: ':0',
                        receiverConcat: ':0',
                        concatIgnoringNull: ":0 || ''",
                        receiverConcatIgnoringNull: "'' || :0",
                        like: caseOf(":0 like '%'"),
                        notLike: caseOf(":0 not like '%'"),
                        deleteMatches: "replace(:0 collate BINARY, :1 collate BINARY, '') collate USING_NLS_COMP",
                        deleteMatchesInsensitive: "replace(:0 collate BINARY_CI, :1 collate BINARY_CI, '') collate USING_NLS_COMP",
                        emptyFind: "regexp_replace(:0, '()', :1)",
                        emptyFindParams: ['abc', 'X'],
                    },
                )
                expect(
                    sqlOfAll({
                        concat: [q().select({ v: t.concat('') }), q().select({ v: t.concat(e) })],
                        receiverConcat: [q().select({ v: e.concat(t) })],
                        concatIgnoringNull: [q().select({ v: t.concatIgnoringNull('') }), q().select({ v: t.concatIgnoringNull(e) })],
                        receiverConcatIgnoringNull: [q().select({ v: e.concatIgnoringNull(t) })],
                        contains: [q().select({ v: t.contains('') }), q().select({ v: t.contains(e) })],
                        startsWith: [q().select({ v: t.startsWith('') }), q().select({ v: t.startsWith(e) })],
                        endsWith: [q().select({ v: t.endsWith('') }), q().select({ v: t.endsWith(e) })],
                        containsInsensitive: [q().select({ v: t.containsInsensitive('') }), q().select({ v: t.containsInsensitive(e) })],
                        startsWithInsensitive: [q().select({ v: t.startsWithInsensitive('') }), q().select({ v: t.startsWithInsensitive(e) })],
                        endsWithInsensitive: [q().select({ v: t.endsWithInsensitive('') }), q().select({ v: t.endsWithInsensitive(e) })],
                        notContains: [q().select({ v: t.notContains('') }), q().select({ v: t.notContains(e) })],
                        notStartsWith: [q().select({ v: t.notStartsWith('') }), q().select({ v: t.notStartsWith(e) })],
                        notEndsWith: [q().select({ v: t.notEndsWith('') }), q().select({ v: t.notEndsWith(e) })],
                        notContainsInsensitive: [q().select({ v: t.notContainsInsensitive('') }), q().select({ v: t.notContainsInsensitive(e) })],
                        notStartsWithInsensitive: [q().select({ v: t.notStartsWithInsensitive('') }), q().select({ v: t.notStartsWithInsensitive(e) })],
                        notEndsWithInsensitive: [q().select({ v: t.notEndsWithInsensitive('') }), q().select({ v: t.notEndsWithInsensitive(e) })],
                        replaceAllDeletes: [q().select({ v: t.replaceAll('b', '') }), q().select({ v: t.replaceAll('b', e) })],
                        replaceAllInsensitiveDeletes: [q().select({ v: t.replaceAllInsensitive('b', '') }), q().select({ v: t.replaceAllInsensitive('b', e) })],
                        replaceAllEmptyFind: [q().select({ v: t.replaceAll('', 'X') }), q().select({ v: t.replaceAll(e, 'X') })],
                        replaceAllInsensitiveEmptyFind: [
                            q().select({ v: t.replaceAllInsensitive('', 'X') }),
                            q().select({ v: t.replaceAllInsensitive(e, 'X') }),
                        ],
                    }),
                ).toEqual(expected)
            }
        }
    })
    test('sqlserver', () => {
        for (const allowEmptyString of [false, true]) {
            const conn = new SqlServerDB(runner(), allowEmptyString)
            const q = () => conn.selectFromNoTable()
            const t = conn.const('abc', 'string')
            const e = conn.const('', 'string')
            const caseOf = (condition: string) => 'cast(case when ' + condition + ' then 1 else 0 end as bit)'
            const expected = expectedOf(
                (expression: string, params: unknown[]): [string, unknown[]] => ['select ' + expression + ' as v', params],
                '@0',
                '@1',
                {
                    concat: "@0 + ''",
                    receiverConcat: "'' + @0",
                    concatIgnoringNull: "concat(@0, '')",
                    receiverConcatIgnoringNull: "concat('', @0)",
                    like: caseOf("@0 like '%'"),
                    notLike: caseOf("@0 not like '%'"),
                    deleteMatches: "replace(@0 collate Latin1_General_BIN2, @1 collate Latin1_General_BIN2, '') collate DATABASE_DEFAULT",
                    deleteMatchesInsensitive: "replace(@0, @1, '')",
                    emptyFind: "regexp_replace(@0, '(?:)', @1)",
                    emptyFindParams: ['abc', 'X'],
                },
            )
            expect(
                sqlOfAll({
                    concat: [q().select({ v: t.concat('') }), q().select({ v: t.concat(e) })],
                    receiverConcat: [q().select({ v: e.concat(t) })],
                    concatIgnoringNull: [q().select({ v: t.concatIgnoringNull('') }), q().select({ v: t.concatIgnoringNull(e) })],
                    receiverConcatIgnoringNull: [q().select({ v: e.concatIgnoringNull(t) })],
                    contains: [q().select({ v: t.contains('') }), q().select({ v: t.contains(e) })],
                    startsWith: [q().select({ v: t.startsWith('') }), q().select({ v: t.startsWith(e) })],
                    endsWith: [q().select({ v: t.endsWith('') }), q().select({ v: t.endsWith(e) })],
                    containsInsensitive: [q().select({ v: t.containsInsensitive('') }), q().select({ v: t.containsInsensitive(e) })],
                    startsWithInsensitive: [q().select({ v: t.startsWithInsensitive('') }), q().select({ v: t.startsWithInsensitive(e) })],
                    endsWithInsensitive: [q().select({ v: t.endsWithInsensitive('') }), q().select({ v: t.endsWithInsensitive(e) })],
                    notContains: [q().select({ v: t.notContains('') }), q().select({ v: t.notContains(e) })],
                    notStartsWith: [q().select({ v: t.notStartsWith('') }), q().select({ v: t.notStartsWith(e) })],
                    notEndsWith: [q().select({ v: t.notEndsWith('') }), q().select({ v: t.notEndsWith(e) })],
                    notContainsInsensitive: [q().select({ v: t.notContainsInsensitive('') }), q().select({ v: t.notContainsInsensitive(e) })],
                    notStartsWithInsensitive: [q().select({ v: t.notStartsWithInsensitive('') }), q().select({ v: t.notStartsWithInsensitive(e) })],
                    notEndsWithInsensitive: [q().select({ v: t.notEndsWithInsensitive('') }), q().select({ v: t.notEndsWithInsensitive(e) })],
                    replaceAllDeletes: [q().select({ v: t.replaceAll('b', '') }), q().select({ v: t.replaceAll('b', e) })],
                    replaceAllInsensitiveDeletes: [q().select({ v: t.replaceAllInsensitive('b', '') }), q().select({ v: t.replaceAllInsensitive('b', e) })],
                    replaceAllEmptyFind: [q().select({ v: t.replaceAll('', 'X') }), q().select({ v: t.replaceAll(e, 'X') })],
                    replaceAllInsensitiveEmptyFind: [q().select({ v: t.replaceAllInsensitive('', 'X') }), q().select({ v: t.replaceAllInsensitive(e, 'X') })],
                }),
            ).toEqual(expected)
        }
    })
    test('sqlserver-2022', () => {
        for (const allowEmptyString of [false, true]) {
            const conn = new SqlServerDB(runner(), allowEmptyString, 16_000_000)
            const q = () => conn.selectFromNoTable()
            const t = conn.const('abc', 'string')
            const e = conn.const('', 'string')
            const caseOf = (condition: string) => 'cast(case when ' + condition + ' then 1 else 0 end as bit)'
            const expected = expectedOf(
                (expression: string, params: unknown[]): [string, unknown[]] => ['select ' + expression + ' as v', params],
                '@0',
                '@1',
                {
                    concat: "@0 + ''",
                    receiverConcat: "'' + @0",
                    concatIgnoringNull: "concat(@0, '')",
                    receiverConcatIgnoringNull: "concat('', @0)",
                    like: caseOf("@0 like '%'"),
                    notLike: caseOf("@0 not like '%'"),
                    deleteMatches: "replace(@0 collate Latin1_General_BIN2, @1 collate Latin1_General_BIN2, '') collate DATABASE_DEFAULT",
                    deleteMatchesInsensitive: "replace(@0, @1, '')",
                    emptyFind: undefined,
                    emptyFindParams: [],
                },
            )
            expect(
                sqlOfAll({
                    concat: [q().select({ v: t.concat('') }), q().select({ v: t.concat(e) })],
                    receiverConcat: [q().select({ v: e.concat(t) })],
                    concatIgnoringNull: [q().select({ v: t.concatIgnoringNull('') }), q().select({ v: t.concatIgnoringNull(e) })],
                    receiverConcatIgnoringNull: [q().select({ v: e.concatIgnoringNull(t) })],
                    contains: [q().select({ v: t.contains('') }), q().select({ v: t.contains(e) })],
                    startsWith: [q().select({ v: t.startsWith('') }), q().select({ v: t.startsWith(e) })],
                    endsWith: [q().select({ v: t.endsWith('') }), q().select({ v: t.endsWith(e) })],
                    containsInsensitive: [q().select({ v: t.containsInsensitive('') }), q().select({ v: t.containsInsensitive(e) })],
                    startsWithInsensitive: [q().select({ v: t.startsWithInsensitive('') }), q().select({ v: t.startsWithInsensitive(e) })],
                    endsWithInsensitive: [q().select({ v: t.endsWithInsensitive('') }), q().select({ v: t.endsWithInsensitive(e) })],
                    notContains: [q().select({ v: t.notContains('') }), q().select({ v: t.notContains(e) })],
                    notStartsWith: [q().select({ v: t.notStartsWith('') }), q().select({ v: t.notStartsWith(e) })],
                    notEndsWith: [q().select({ v: t.notEndsWith('') }), q().select({ v: t.notEndsWith(e) })],
                    notContainsInsensitive: [q().select({ v: t.notContainsInsensitive('') }), q().select({ v: t.notContainsInsensitive(e) })],
                    notStartsWithInsensitive: [q().select({ v: t.notStartsWithInsensitive('') }), q().select({ v: t.notStartsWithInsensitive(e) })],
                    notEndsWithInsensitive: [q().select({ v: t.notEndsWithInsensitive('') }), q().select({ v: t.notEndsWithInsensitive(e) })],
                    replaceAllDeletes: [q().select({ v: t.replaceAll('b', '') }), q().select({ v: t.replaceAll('b', e) })],
                    replaceAllInsensitiveDeletes: [q().select({ v: t.replaceAllInsensitive('b', '') }), q().select({ v: t.replaceAllInsensitive('b', e) })],
                }),
            ).toEqual(expected)
            for (const v of [t.replaceAll('', 'X'), t.replaceAll(e, 'X'), t.replaceAllInsensitive('', 'X'), t.replaceAllInsensitive(e, 'X')]) {
                expect(() => q().select({ v }).query()).toThrow('need a database with regexp_replace')
            }
        }
    })
    test('sqlite', () => {
        for (const allowEmptyString of [false, true]) {
            for (const libraryFunctions of [false, true]) {
                const conn = new SqliteDB(runner(), allowEmptyString, libraryFunctions)
                const q = () => conn.selectFromNoTable()
                const t = conn.const('abc', 'string')
                const e = conn.const('', 'string')
                const expected = expectedOf(
                    (expression: string, params: unknown[]): [string, unknown[]] => ['select ' + expression + ' as v', params],
                    '?1',
                    '?2',
                    {
                        concat: "?1 || ''",
                        receiverConcat: "'' || ?1",
                        concatIgnoringNull: "?1 || ''",
                        receiverConcatIgnoringNull: "'' || ?1",
                        like: "?1 like '%'",
                        notLike: "?1 not like '%'",
                        deleteMatches: "replace(?1, ?2, '')",
                        deleteMatchesInsensitive: libraryFunctions
                            ? "tsq_ci_replace(?1, ?2, '')"
                            : "(with recursive _replaced_1_(_text_, _find_, _replacement_, _result_) as (select ?1, ?2, '', '' union all select substr(_text_, instr(lower(_text_), lower(_find_)) + length(_find_)), _find_, _replacement_, _result_ || substr(_text_, 1, instr(lower(_text_), lower(_find_)) - 1) || _replacement_ from _replaced_1_ where instr(lower(_text_), lower(_find_)) > 0) select _result_ || _text_ from _replaced_1_ where instr(lower(_text_), lower(_find_)) = 0)",
                        emptyFind: libraryFunctions
                            ? "tsq_ci_replace(?1, '', ?2)"
                            : "(with recursive _replaced_1_(_text_, _replacement_, _result_) as (select ?1, ?2, '' union all select substr(_text_, 2), _replacement_, _result_ || _replacement_ || substr(_text_, 1, 1) from _replaced_1_ where _text_ <> '') select _result_ || _replacement_ from _replaced_1_ where _text_ = '')",
                        emptyFindParams: ['abc', 'X'],
                    },
                )
                expect(
                    sqlOfAll({
                        concat: [q().select({ v: t.concat('') }), q().select({ v: t.concat(e) })],
                        receiverConcat: [q().select({ v: e.concat(t) })],
                        concatIgnoringNull: [q().select({ v: t.concatIgnoringNull('') }), q().select({ v: t.concatIgnoringNull(e) })],
                        receiverConcatIgnoringNull: [q().select({ v: e.concatIgnoringNull(t) })],
                        contains: [q().select({ v: t.contains('') }), q().select({ v: t.contains(e) })],
                        startsWith: [q().select({ v: t.startsWith('') }), q().select({ v: t.startsWith(e) })],
                        endsWith: [q().select({ v: t.endsWith('') }), q().select({ v: t.endsWith(e) })],
                        containsInsensitive: [q().select({ v: t.containsInsensitive('') }), q().select({ v: t.containsInsensitive(e) })],
                        startsWithInsensitive: [q().select({ v: t.startsWithInsensitive('') }), q().select({ v: t.startsWithInsensitive(e) })],
                        endsWithInsensitive: [q().select({ v: t.endsWithInsensitive('') }), q().select({ v: t.endsWithInsensitive(e) })],
                        notContains: [q().select({ v: t.notContains('') }), q().select({ v: t.notContains(e) })],
                        notStartsWith: [q().select({ v: t.notStartsWith('') }), q().select({ v: t.notStartsWith(e) })],
                        notEndsWith: [q().select({ v: t.notEndsWith('') }), q().select({ v: t.notEndsWith(e) })],
                        notContainsInsensitive: [q().select({ v: t.notContainsInsensitive('') }), q().select({ v: t.notContainsInsensitive(e) })],
                        notStartsWithInsensitive: [q().select({ v: t.notStartsWithInsensitive('') }), q().select({ v: t.notStartsWithInsensitive(e) })],
                        notEndsWithInsensitive: [q().select({ v: t.notEndsWithInsensitive('') }), q().select({ v: t.notEndsWithInsensitive(e) })],
                        replaceAllDeletes: [q().select({ v: t.replaceAll('b', '') }), q().select({ v: t.replaceAll('b', e) })],
                        replaceAllInsensitiveDeletes: [q().select({ v: t.replaceAllInsensitive('b', '') }), q().select({ v: t.replaceAllInsensitive('b', e) })],
                        replaceAllEmptyFind: [q().select({ v: t.replaceAll('', 'X') }), q().select({ v: t.replaceAll(e, 'X') })],
                        replaceAllInsensitiveEmptyFind: [
                            q().select({ v: t.replaceAllInsensitive('', 'X') }),
                            q().select({ v: t.replaceAllInsensitive(e, 'X') }),
                        ],
                    }),
                ).toEqual(expected)
            }
        }
    })
    test('the-text-of-a-uuid-keeps-its-conversion', () => {
        const uuid = '6f1f5a7e-1c2d-4e3f-9a8b-7c6d5e4f3a2b'
        const sqlServer = new SqlServerDB(runner(), false)
        expect([
            sqlServer
                .selectFromNoTable()
                .select({ v: sqlServer.const(uuid, 'uuid').asString().concat('') })
                .query(),
            sqlServer
                .selectFromNoTable()
                .select({ v: sqlServer.const('', 'string').concat(sqlServer.const(uuid, 'uuid').asString()) })
                .query(),
        ]).toEqual(["select lower(convert(nvarchar(36), @0)) + '' as v", "select '' + lower(convert(nvarchar(36), @0)) as v"])
        const mariaDB = new MariaDB(runner(), false)
        expect(
            mariaDB
                .selectFromNoTable()
                .select({ v: mariaDB.const(uuid, 'uuid').asString().concat('') })
                .query(),
        ).toEqual("select concat(?, '') as v")
        const oracle = new OracleDB(runner(), false, 'default')
        expect(
            oracle
                .selectFromNoTable()
                .select({ v: oracle.const(uuid, 'uuid').asString().concat('') })
                .query(),
        ).toEqual('select raw_to_uuid(uuid_to_raw(:0)) as "v" from dual')
    })
    test('oracle-a-text-to-look-for-or-a-replacement-that-can-be-null', () => {
        for (const mode of ['default', 'ignoreNullInConcat', 'libraryFunctions'] as const) {
            const conn = new OracleDB(runner(), false, mode)
            const q = () => conn.selectFromNoTable()
            const t = conn.const('abc', 'string')
            const optional = conn.optionalConst('b', 'string').toLowerCase()
            expect([
                q()
                    .select({ v: t.replaceAll(optional, 'X') })
                    .query(),
                q()
                    .select({ v: t.replaceAllInsensitive('b', optional) })
                    .query(),
                q()
                    .select({ v: t.replaceAll(optional, optional) })
                    .query(),
                // An empty text is never checked: it isn't null when the query runs
                q()
                    .select({ v: t.replaceAll(optional, '') })
                    .query(),
                q()
                    .select({ v: t.replaceAll('', optional) })
                    .query(),
                q()
                    .select({ v: t.replaceAll(conn.optionalConst(null, 'string'), 'X') })
                    .query(),
                q()
                    .select({ v: t.replaceAll('b', 'X') })
                    .query(),
            ]).toEqual(
                mode === 'ignoreNullInConcat'
                    ? [
                          'select replace(:0 collate BINARY, lower(:1) collate BINARY, :2) collate USING_NLS_COMP as "v" from dual',
                          'select replace(:0 collate BINARY_CI, :1 collate BINARY_CI, lower(:2)) collate USING_NLS_COMP as "v" from dual',
                          'select replace(:0 collate BINARY, lower(:1) collate BINARY, lower(:2)) collate USING_NLS_COMP as "v" from dual',
                          `select replace(:0 collate BINARY, lower(:1) collate BINARY, '') collate USING_NLS_COMP as "v" from dual`,
                          `select regexp_replace(:0, '()', replace(lower(:1), '\\', '\\\\')) as "v" from dual`,
                          'select replace(:0 collate BINARY, :1 collate BINARY, :2) collate USING_NLS_COMP as "v" from dual',
                          'select replace(:0 collate BINARY, :1 collate BINARY, :2) collate USING_NLS_COMP as "v" from dual',
                      ]
                    : [
                          'select case when lower(:0) is null then null else replace(:1 collate BINARY, lower(:2) collate BINARY, :3) collate USING_NLS_COMP end as "v" from dual',
                          'select case when lower(:0) is null then null else replace(:1 collate BINARY_CI, :2 collate BINARY_CI, lower(:3)) collate USING_NLS_COMP end as "v" from dual',
                          'select case when lower(:0) is null or lower(:1) is null then null else replace(:2 collate BINARY, lower(:3) collate BINARY, lower(:4)) collate USING_NLS_COMP end as "v" from dual',
                          `select case when lower(:0) is null then null else replace(:1 collate BINARY, lower(:2) collate BINARY, '') collate USING_NLS_COMP end as "v" from dual`,
                          `select case when lower(:0) is null then null else regexp_replace(:1, '()', replace(lower(:2), '\\', '\\\\')) end as "v" from dual`,
                          'select null as "v" from dual',
                          'select replace(:0 collate BINARY, :1 collate BINARY, :2) collate USING_NLS_COMP as "v" from dual',
                      ],
            )
        }
    })
})
