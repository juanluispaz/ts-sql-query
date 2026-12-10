// The library never decides by reading SQL already written, its own or a fragment's (CLAUDE.md, src/sqlBuilders/README.md
// "The parentheses of an operand"): what it writes is decided by the node, its metadata, its position, a hook or a field
// of a context, and where none of them knows, it writes the safe form without looking. This test finds, in each module
// of src/, the forms of such a reading over a variable of SQL (`sql`, `query`, `placeholder`, `wall`, `zone`, or a name
// that ends in `Sql` or `Query`): a regular expression tested on it, a look at its characters (`startsWith`,
// `endsWith`, `includes`, `indexOf`, `charAt`, `charCodeAt`, `match`, `search`, an index), or a comparison with a piece
// of SQL (a text, the SQL a method of the SQL builder writes, or SQL kept in a field whose name ends in `Sql`, `Query`
// or `Projection`). Each line that stays is listed below with its reason;
// the test fails on a new one and on a listed one that is gone, so the list is lowered with each step.

import { readFileSync } from 'node:fs'
import { describe, expect, test } from '../../lib/testRunner.js'
import { modulesIn, SRC, srcPath } from '../lib/srcModules.js'

const IDENTIFIER = String.raw`(?:sql|query|placeholder|wall|zone|[A-Za-z_]\w*(?:Sql|Query))`
const READINGS: readonly RegExp[] = [
    new RegExp(String.raw`(?<![.\w])${IDENTIFIER}\s*\??\.\s*(?:startsWith|endsWith|includes|indexOf|lastIndexOf|charAt|charCodeAt|match|matchAll|search)\(`),
    new RegExp(String.raw`/[^/\n]+/[a-z]*\.(?:test|exec)\(\s*${IDENTIFIER}\b`),
    new RegExp(String.raw`(?<![.\w]|typeof\s)${IDENTIFIER}\s*[!=]==\s*(?:this\.\w+\(|'[^']+')`),
    new RegExp(String.raw`(?<![.\w])${IDENTIFIER}\[\s*\d`),
    // A comparison with SQL a context keeps (`=== context.jsonNumberProjection`), whatever the name of the other side
    /[!=]==\s*[\w.]*(?:\([^()]*\))?\.\w*(?:Sql|Query|Projection)\b(?!\s*\()/,
]

/** The lines that stay, by module, each with its reason */
const KEPT: Readonly<Record<string, { readonly lines: readonly string[]; readonly reason: string }>> = {
    'nodes/fragments.ts': {
        lines: ["return sql.length === 2 && sql[0] === '' && sql[1] === '' ? this.sqlParams[0] : undefined"],
        reason: 'the strings of the template of a fragment: whether it is only `${x}`, the structure of the template, not SQL',
    },
    'sqlBuilders/AbstractExpressionsSqlBuilder.ts': {
        lines: [
            'return sql[0]!',
            "const onlyValue = sqlParams.length === 1 && sql.length === 2 && sql[0] === '' && sql[1] === ''",
            'if (sql === this.trueValueForCondition()) {',
            '} else if (sql === this.falseValueForCondition()) {',
            'if (!sql || sql === this.trueValueForCondition()) {',
            'if (!sql || sql === this.falseValueForCondition()) {',
        ],
        reason: 'sql[0] and sql.length: the strings of the template of a fragment, its structure, not SQL. The comparisons with the true and false of a condition (negate, and, or): pending, with the redesign of the walks of the query, which adds the question "writes nothing" (DISENO-RECORRIDOS)',
    },
    'sqlBuilders/oracle/OracleSqlBuilder.ts': {
        lines: ['} else if (sql === this.trueValue()) {', '} else if (sql === this.falseValue()) {'],
        reason: 'the condition of a boolean written as its bit: pending, with the comparisons of AbstractExpressionsSqlBuilder',
    },
    'sqlBuilders/sqlServer/SqlServerSqlBuilder.ts': {
        lines: ['} else if (sql === this.trueValue()) {', '} else if (sql === this.falseValue()) {'],
        reason: 'the condition of a boolean written as its bit: pending, with the comparisons of AbstractExpressionsSqlBuilder',
    },
    'sqlBuilders/postgreSql/PostgreSqlSqlBuilder.ts': {
        lines: [
            `const bracketed = zone.startsWith("'") ? "'[" + zone.slice(1, -1) + "]'" : "'[' || " + zone + " || ']'"`,
            `return zone.startsWith("interval '") ? zone.slice('interval '.length) : zone`,
            `if (zone.startsWith("'") || zone.startsWith("interval '")) {`,
            `const bracketed = zone.startsWith("'") ? "'[" + zone.slice(1, -1) + "]'" : "'[' || " + zone + " || ']'"`,
            `if (!zone.startsWith("'") && !zone.startsWith("interval '") && ofWrapper) {`,
        ],
        reason: 'whether the zone is a text the library wrote (a name or an offset Temporal checked) or SQL of the query: pending, zonedTimeZoneSql should give that apart from the SQL',
    },
    'sqlBuilders/oracle/oracleInstantSql.ts': {
        lines: ['if (!sql.startsWith(start) || !sql.endsWith(end)) {'],
        reason: "the instant of a date and time in UTC, from_tz(<it>, '+00:00'), read back to give <it>: pending, the operation that ends in instantOfUtc should give its form in UTC",
    },
    'connections/oracle/OracleConnection.ts': {
        lines: ["sql === 'localtimestamp' || (sql.startsWith('cast(') && sql.endsWith(' as timestamp(9))')) ? sql : 'cast(' + sql + ' as timestamp(9))'"],
        reason: 'a value that is already a timestamp(9), not cast again: pending, the SQL builder should say it in the context of the projection',
    },
    'queryRunners/ManagedTransactionQueryRunner.ts': {
        lines: [String.raw`return /\sreturning\s/.test(query)`],
        reason: 'an insert written by hand, without the context of the library, executed as insertReturningLastInsertedId: pending, what each driver says of the statement (rows or an id)',
    },
    'queryRunners/sqlite/sqliteStatements.ts': {
        lines: [
            "if (sql.indexOf(';') < 0) {",
            'const char = sql.charCodeAt(i)',
            '} else if (char === MINUS && sql.charCodeAt(i + 1) === MINUS) {',
            "const end = sql.indexOf('\\n', i + 2)",
            '} else if (char === SLASH && sql.charCodeAt(i + 1) === ASTERISK) {',
            "const end = sql.indexOf('*/', i + 2)",
            "const end = sql.indexOf(char === OPENING_BRACKET ? ']' : sql.charAt(i), i + 1)",
            'while (i < length && isIdentifierChar(sql.charCodeAt(i))) {',
            'if ((sql.charCodeAt(start + i) | 0x20) !== keyword.charCodeAt(i)) {',
        ],
        reason: 'SQL of several statements written by hand, which Bun SQL and sqlite-wasm run whole: pending, the context for the queries of the library, the tail sqlite-wasm gives, and what Bun SQL does',
    },
}

function readingsOf(path: string): string[] {
    const found: string[] = []
    const lines = readFileSync(path, 'utf8').split('\n')
    for (const line of lines) {
        const text = line.trim()
        if (text.startsWith('//') || text.startsWith('*') || text.startsWith('/*')) {
            continue
        }
        if (READINGS.some((reading) => reading.test(line))) {
            found.push(text)
        }
    }
    return found
}

describe('The library never decides by reading SQL already written', () => {
    test('every-reading-of-sql-text-in-src-is-listed-with-its-reason', () => {
        const found: Record<string, string[]> = {}
        for (const path of modulesIn(SRC)) {
            const module = srcPath(path)
            if (module.startsWith('exports/') || module.startsWith('undistributed/')) {
                continue
            }
            const readings = readingsOf(path)
            if (readings.length > 0) {
                found[module] = readings.sort()
            }
        }
        const expected: Record<string, string[]> = {}
        for (const module in KEPT) {
            expected[module] = [...KEPT[module]!.lines].sort()
        }
        expect(found).toEqual(expected)
    })
})
