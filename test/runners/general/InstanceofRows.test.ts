// Each instanceof of src/ answers one of the questions of src/CONVENTIONS.md §5, by the class it compares with. The
// lint rule one-spelling reads names (a class whose name ends with Type); this test reads, with the checker, the class
// each comparison resolves to, whatever its name or the way it arrives (an alias, `types.IntType`, a variable), in
// every module of src/ (but src/undistributed/, not distributed):
// - `x instanceof C`, `x.constructor === C`, `C.prototype.isPrototypeOf(x)` (also through `.call` or `.apply`, the
//   prototype being its first argument), `Object.getPrototypeOf(x) === C.prototype` and the class itself compared
//   (`x === C`, `C !== x`, `case C:`, `Object.is(x, C)`, `[C, D].includes(x)`, `new Set([C]).has(x)`) with a class of a
//   data type (one that extends BaseType) only where the bits of the families are computed (DATA_TYPE_SITES), in the
//   public `static is`, and in the `allow` of the lint rule one-spelling in .oxlintrc.json, one list for both, with
//   their reason (the lint, by names, sees the cheap forms: instanceof, the constructor, the class compared);
// - every comparison with a class is of a row of the table of §5 (ROWS below), by the classes its class extends: one
//   that fits no row is fixed, or the row it answers is added to the table with its reason. Object and Function answer
//   no row (every object is an Object). A class the checker can't resolve (a value typed Function) is in SITES, by the
//   function it is in, with its row and its reason; a `x === y` whose sides are no class is no comparison of a class.
//   Every form fails when it fits no row, `instanceof` or not.
// The fixture at the end checks that the detection finds a class of a data type through an alias and a variable, in
// each form, and a class that fits no row.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as ts from 'typescript/ast'
import type { API, Checker, Program, Type } from 'typescript/async'
import { openProgram, openProgramOverTexts, openTsApi } from '../../lib/tsApi.js'
import { afterAll, beforeAll, describe, expect, test } from '../../lib/testRunner.js'
import { ROOT, SRC, modulesIn } from '../lib/srcModules.js'

const TSCONFIG = join(ROOT, 'tsconfig.json')

/** A class by the module that declares it (its path in lower case: the server of the API may give it so) and its name */
interface ClassOf {
    readonly file: string
    readonly name: string
}

const DATA_TYPE_BASE: ClassOf = { file: 'src/typesystem/base.ts', name: 'BaseType' }

interface Row {
    readonly row: string
    /** The classes that put a class in the row when it is one of them or extends one of them */
    readonly classes?: readonly ClassOf[]
    /** Or a class declared in the lib of TypeScript (the platform), optionally only these names and what extends them */
    readonly platform?: readonly string[] | true
}

// The rows of the table of src/CONVENTIONS.md §5, in the order they are asked: the first that fits is the row
const ROWS: readonly Row[] = [
    { row: 'a class of a data type', classes: [DATA_TYPE_BASE] },
    { row: 'the data of a select (selectDataOf)', classes: [{ file: 'src/nodes/querydata.ts', name: 'SelectQueryData' }] },
    {
        row: 'an object of the library: its root, the class of its impl, a part of a query',
        classes: [
            { file: 'src/nodes/querypart.ts', name: 'LibraryObject' },
            { file: 'src/nodes/querypart.ts', name: 'QueryPart' },
        ],
    },
    {
        row: 'a type adapter, or our implementation of a public interface',
        classes: [
            { file: 'src/typeadapters/typeadapter.ts', name: 'CustomBooleanTypeAdapter' },
            { file: 'src/nodes/adaptedtypeclass.ts', name: 'ComputedTextAdapter' },
            { file: 'src/sqlbuilders/oracle/oracledateastimestamptypeadapter.ts', name: 'OracleDateAsTimestampTypeAdapter' },
            { file: 'src/sqlbuilders/typeadaptercontextimpl.ts', name: 'TypeAdapterContextImpl' },
            { file: 'src/queryrunners/querycontextimpl.ts', name: 'QueryContextImpl' },
            { file: 'src/queryrunners/querycontextimpl.ts', name: 'QueryResultColumnImpl' },
            { file: 'src/queryrunners/abstractqueryrunner.ts', name: 'AbstractQueryRunner' },
        ],
    },
    { row: 'our error', classes: [{ file: 'src/errors/tssqlerror.ts', name: 'TsSqlError' }] },
    { row: 'an Error', platform: ['Error'] },
    { row: 'a value of the platform (Date, Uint8Array, a value of Temporal)', platform: true },
]

/** The instanceof whose class the checker can't resolve, by the function they are in, with their row and reason */
const SITES: readonly { readonly file: string; readonly function: string; readonly row: string; readonly reason: string }[] = [
    {
        file: 'src/queryRunners/bunSqlDriver.ts',
        function: 'isBunSqlErrorOf',
        row: 'a class of the runtime (Bun)',
        reason: 'A class of the errors of Bun SQL, read from the global Bun when it is used (src/queryRunners/README.md, "The types of Bun")',
    },
    {
        file: 'src/queryRunners/sqlite/errorMappers/BunSqliteErrorMapper.ts',
        function: 'isBunSqliteEngineError',
        row: 'a class of the runtime (Bun)',
        reason: 'The SQLiteError of bun:sqlite, read from the module of the runtime when it is used (src/queryRunners/README.md, "The types of Bun")',
    },
]

/** The `allow` of the lint rule one-spelling in .oxlintrc.json (its comments are whole lines): the comparisons by identity that stay */
function oneSpellingAllowed(): { readonly file: string; readonly function: string; readonly reason: string }[] {
    const text = readFileSync(join(ROOT, '.oxlintrc.json'), 'utf8')
        .split('\n')
        .filter((line) => !line.trim().startsWith('//'))
        .join('\n')
    const config = JSON.parse(text) as { overrides: { rules?: Record<string, unknown> }[] }
    for (const override of config.overrides) {
        const rule = override.rules?.['ts-sql-query/one-spelling']
        if (Array.isArray(rule)) {
            return (rule[1] as { allow: { file: string; function: string; reason: string }[] }).allow
        }
    }
    return []
}

/**
 * Where a class of a data type may be compared: where the bits are computed (the prototype of a class against
 * another, which the lint doesn't report), and the comparisons by identity the lint allows
 */
const DATA_TYPE_SITES: readonly { readonly file: string; readonly function: string; readonly reason: string }[] = [
    {
        file: 'src/typeSystem/familyQuestions.ts',
        function: 'extendsClass',
        reason: 'The bits of the families are computed here, once per class: the prototype of the class against the class of the family',
    },
    ...oneSpellingAllowed(),
]

/** Where the data of a select is asked by its class */
const SELECT_DATA_SITES: readonly { readonly file: string; readonly function: string; readonly reason: string }[] = [
    { file: 'src/nodes/inlineSelect.ts', function: 'selectDataOf', reason: 'The one spelling of the question (src/CONVENTIONS.md §5)' },
    {
        file: 'src/queryBuilders/SelectQueryBuilder.ts',
        function: 'AbstractSelectData.compound',
        reason: 'selectDataOf gives the data as its light shape (InlineSelectData); the compound keeps the class of the data of a select, which it copies',
    },
]

/** The name of the declaration a node is in: `name`, `Class.member`, or `<module>`; and whether it is a static `is` */
function declarationOf(node: ts.Node): { name: string; staticIs: boolean } {
    for (let current = node.parent; current; current = current.parent) {
        if (ts.isFunctionDeclaration(current) && current.name) {
            return { name: current.name.text, staticIs: false }
        }
        if (
            ts.isMethodDeclaration(current) ||
            ts.isPropertyDeclaration(current) ||
            ts.isConstructorDeclaration(current) ||
            ts.isGetAccessorDeclaration(current)
        ) {
            const owner = current.parent
            const className = (ts.isClassDeclaration(owner) || ts.isClassExpression(owner)) && owner.name ? owner.name.text : '<class>'
            const member = ts.isConstructorDeclaration(current)
                ? 'constructor'
                : current.name && ts.isIdentifier(current.name)
                  ? current.name.text
                  : '<computed>'
            const isStatic = !!current.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.StaticKeyword)
            return { name: className + '.' + member, staticIs: isStatic && member === 'is' && ts.isMethodDeclaration(current) }
        }
        if (
            (ts.isFunctionExpression(current) || ts.isArrowFunction(current)) &&
            ts.isVariableDeclaration(current.parent) &&
            ts.isIdentifier(current.parent.name)
        ) {
            return { name: current.parent.name.text, staticIs: false }
        }
    }
    return { name: '<module>', staticIs: false }
}

/** The expressions of the classes a module compares a value with, with how each is written */
function comparisonsOf(source: ts.SourceFile): { readonly site: ts.Node; readonly classExpression: ts.Expression; readonly form: string }[] {
    const result: { site: ts.Node; classExpression: ts.Expression; form: string }[] = []
    const unwrap = (expression: ts.Expression): ts.Expression => (ts.isParenthesizedExpression(expression) ? unwrap(expression.expression) : expression)
    const prototypeOwner = (expression: ts.Expression): ts.Expression | undefined => {
        const current = unwrap(expression)
        return ts.isPropertyAccessExpression(current) && current.name.text === 'prototype' ? current.expression : undefined
    }
    const isPrototypeOfMember = (expression: ts.Expression): boolean => ts.isPropertyAccessExpression(expression) && expression.name.text === 'isPrototypeOf'
    const visit = (node: ts.Node): void => {
        if (ts.isBinaryExpression(node)) {
            const operator = node.operatorToken.kind
            if (operator === ts.SyntaxKind.InstanceOfKeyword) {
                result.push({ site: node, classExpression: node.right, form: 'instanceof' })
            } else if (
                operator === ts.SyntaxKind.EqualsEqualsEqualsToken ||
                operator === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
                operator === ts.SyntaxKind.EqualsEqualsToken ||
                operator === ts.SyntaxKind.ExclamationEqualsToken
            ) {
                const sides = [unwrap(node.left), unwrap(node.right)]
                let found = false
                for (let i = 0; i < 2; i++) {
                    const side = sides[i]!
                    const other = sides[1 - i]!
                    if (ts.isPropertyAccessExpression(side) && side.name.text === 'constructor') {
                        result.push({ site: node, classExpression: other, form: '.constructor ===' })
                        found = true
                    } else if (ts.isCallExpression(side) && /^(Object|Reflect)\.getPrototypeOf$/.test(side.expression.getText(source))) {
                        const owner = prototypeOwner(other)
                        if (owner) {
                            result.push({ site: node, classExpression: owner, form: 'getPrototypeOf ===' })
                            found = true
                        }
                    }
                }
                // The class itself on either side (`unadapted === IntType`): a side that names a value, which is a
                // class when the checker gives it a construct signature
                if (!found) {
                    for (const side of sides) {
                        if (ts.isIdentifier(side) || ts.isPropertyAccessExpression(side) || ts.isElementAccessExpression(side)) {
                            result.push({ site: node, classExpression: side, form: '=== C' })
                        }
                    }
                }
            }
        } else if (ts.isCaseClause(node)) {
            // `case C:` compares by identity, as `x === C`
            const tested = unwrap(node.expression)
            if (ts.isIdentifier(tested) || ts.isPropertyAccessExpression(tested) || ts.isElementAccessExpression(tested)) {
                result.push({ site: node.expression, classExpression: tested, form: '=== C' })
            }
        } else if (ts.isCallExpression(node) && /^Object\.is$/.test(node.expression.getText(source))) {
            // `Object.is(x, C)`, the comparison by identity under another name
            for (const argument of node.arguments) {
                const side = unwrap(argument)
                if (ts.isIdentifier(side) || ts.isPropertyAccessExpression(side) || ts.isElementAccessExpression(side)) {
                    result.push({ site: node, classExpression: side, form: '=== C' })
                }
            }
        } else if (
            ts.isCallExpression(node) &&
            ts.isPropertyAccessExpression(node.expression) &&
            ['includes', 'indexOf', 'has'].includes(node.expression.name.text)
        ) {
            // `[A, B].includes(x)`, `new Set([A]).has(x)`: the comparison with each element of a list written there
            let list = unwrap(node.expression.expression)
            if (ts.isNewExpression(list) && ts.isIdentifier(list.expression) && list.expression.text === 'Set' && list.arguments?.[0]) {
                list = unwrap(list.arguments[0])
            }
            if (ts.isArrayLiteralExpression(list)) {
                for (const element of list.elements) {
                    const side = unwrap(element)
                    if (ts.isIdentifier(side) || ts.isPropertyAccessExpression(side) || ts.isElementAccessExpression(side)) {
                        result.push({ site: node, classExpression: side, form: '=== C' })
                    }
                }
            }
        } else if (ts.isCallExpression(node) && isPrototypeOfMember(node.expression)) {
            const owner = prototypeOwner((node.expression as ts.PropertyAccessExpression).expression)
            if (owner) {
                result.push({ site: node, classExpression: owner, form: 'isPrototypeOf' })
            }
        } else if (
            ts.isCallExpression(node) &&
            ts.isPropertyAccessExpression(node.expression) &&
            (node.expression.name.text === 'call' || node.expression.name.text === 'apply') &&
            isPrototypeOfMember(node.expression.expression) &&
            node.arguments[0]
        ) {
            // `C.prototype.isPrototypeOf.call(C.prototype, x)`, `Object.prototype.isPrototypeOf.call(C.prototype, x)`:
            // the prototype asked is the first argument
            const owner = prototypeOwner(node.arguments[0])
            result.push(
                owner
                    ? { site: node, classExpression: owner, form: 'isPrototypeOf.call' }
                    : { site: node, classExpression: node.arguments[0], form: 'isPrototypeOf.call of an unknown prototype' },
            )
        }
        node.forEachChild(visit)
    }
    visit(source)
    return result
}

/** The classes a class extends, itself first, by the module that declares each one and its name */
async function chainOf(checker: Checker, instance: Type): Promise<ClassOf[]> {
    const chain: ClassOf[] = []
    let current: Type | undefined = instance
    for (let depth = 0; current && depth < 30; depth++) {
        const symbol = await current.getSymbol()
        const declaration = symbol?.declarations[0]
        if (!symbol || !declaration) {
            break
        }
        chain.push({ file: declaration.path.toLowerCase(), name: symbol.name })
        // The class as declared, also when the instance is of a generic class with its type arguments
        const declared: Type = await checker.getDeclaredTypeOfSymbol(symbol)
        current = declared.isClassOrInterface() ? (await declared.getBaseTypes())?.[0] : undefined
    }
    return chain
}

function isOfTheLibOfTypeScript(file: string): boolean {
    return /\/lib\.[a-z0-9.]+\.d\.ts$/.test(file)
}

function rowOf(chain: readonly ClassOf[]): string | undefined {
    for (const row of ROWS) {
        if (row.classes?.some((wanted) => chain.some((found) => found.name === wanted.name && found.file.endsWith(wanted.file)))) {
            return row.row
        }
        // Object and Function are no answer: every object is an Object and every class a Function
        if (row.platform && chain.length > 0 && isOfTheLibOfTypeScript(chain[0]!.file) && chain[0]!.name !== 'Object' && chain[0]!.name !== 'Function') {
            if (
                row.platform === true ||
                chain.some((found) => isOfTheLibOfTypeScript(found.file) && (row.platform as readonly string[]).includes(found.name))
            ) {
                return row.row
            }
        }
    }
    return undefined
}

/** The rows of the classes an expression of a class can be: one for each member of a union of classes */
async function rowsOf(checker: Checker, classExpression: ts.Expression): Promise<(string | undefined)[] | undefined> {
    const type = await checker.getTypeAtLocation(classExpression)
    const members: readonly Type[] = type.isUnionType() ? await type.getTypes() : [type]
    const rows: (string | undefined)[] = []
    for (const member of members) {
        const signatures = await member.getConstructSignatures()
        if (signatures.length === 0) {
            return undefined
        }
        const chain = await chainOf(checker, await signatures[0]!.getReturnType())
        if (chain.length === 0) {
            return undefined
        }
        rows.push(rowOf(chain))
    }
    return rows
}

/** What doesn't follow the table, as `file function: written :: why` */
async function comparisonsOutsideTheirRow(program: Program, checker: Checker, files: readonly string[]): Promise<string[]> {
    const result: string[] = []
    const usedSites = new Set<string>()
    for (const file of files) {
        const source = await program.getSourceFile(file)
        if (!source) {
            result.push(file + ': not in the program')
            continue
        }
        const relative = file.slice(ROOT.length + 1)
        for (const { site, classExpression, form } of comparisonsOf(source)) {
            const declaration = declarationOf(site)
            const where = relative + ' ' + declaration.name + ': ' + site.getText(source).replace(/\s+/g, ' ')
            const listed = SITES.find((entry) => entry.file === relative && entry.function === declaration.name)
            if (form === 'isPrototypeOf.call of an unknown prototype') {
                result.push(where + ' :: the prototype asked is not written as `C.prototype`: ask with instanceof of the class')
                continue
            }
            let rows = await rowsOf(checker, classExpression)
            if (rows === undefined) {
                if (form === '=== C') {
                    // A value compared that isn't a class
                    continue
                }
                if (listed) {
                    usedSites.add(listed.file + '#' + listed.function)
                    rows = [listed.row]
                } else {
                    result.push(where + ' :: the class can not be resolved: add the site to SITES with its row and reason')
                    continue
                }
            }
            for (const row of rows) {
                if (row === undefined) {
                    result.push(where + ' :: of no row of the table of src/CONVENTIONS.md §5: fix it, or add its row to ROWS with its reason')
                    continue
                }
                if (row === 'a class of a data type') {
                    const allowed = declaration.staticIs || DATA_TYPE_SITES.some((entry) => entry.file === relative && entry.function === declaration.name)
                    if (!allowed) {
                        result.push(where + ' :: a class of a data type: ask the family bits of its class (isIntClass(classOf(vs)))')
                    }
                } else if (row === 'the data of a select (selectDataOf)') {
                    if (!SELECT_DATA_SITES.some((entry) => entry.file === relative && entry.function === declaration.name)) {
                        result.push(where + ' :: the data of a select is asked with selectDataOf')
                    }
                }
            }
        }
    }
    for (const entry of SITES) {
        if (files.some((file) => file.endsWith(entry.file)) && !usedSites.has(entry.file + '#' + entry.function)) {
            result.push(entry.file + ' ' + entry.function + ' :: an entry of SITES without an instanceof the checker can not resolve: remove it')
        }
    }
    return result
}

describe('InstanceofRows', () => {
    let api: API
    let found: string[]

    beforeAll(async () => {
        api = await openTsApi()
        const { program, checker } = await openProgram(api, TSCONFIG)
        const files = modulesIn(SRC).filter((file) => !file.includes(join('src', 'undistributed')))
        found = await comparisonsOutsideTheirRow(program, checker, files)
    }, 120_000)

    afterAll(async () => {
        await api.close()
    })

    test('each-instanceof-answers-a-row-of-the-table', () => {
        expect(found).toEqual([])
    })

    test('the-detection-finds-a-class-of-a-data-type-however-it-arrives', async () => {
        const file = join(SRC, 'instanceofRowsFixture.ts')
        const text = [
            "import { IntType } from './typeSystem/number.js'",
            "import * as types from './typeSystem/number.js'",
            'type IntClass = typeof IntType',
            'const Alias: IntClass = IntType',
            'class Mine {}',
            'export function f(value: unknown, prototype: object): boolean {',
            '    return (',
            '        value instanceof types.IntType ||',
            '        value instanceof Alias ||',
            '        (value as object).constructor === IntType ||',
            '        IntType.prototype.isPrototypeOf(value as object) ||',
            '        value instanceof Mine ||',
            '        value instanceof Date ||',
            '        value === Alias ||',
            '        types.IntType !== value ||',
            '        IntType.prototype.isPrototypeOf.call(IntType.prototype, value) ||',
            '        Object.prototype.isPrototypeOf.call(Alias.prototype, value) ||',
            '        Object.prototype.isPrototypeOf.call(prototype, value) ||',
            '        value === Mine ||',
            '        value instanceof Object ||',
            '        (value as object).constructor === Function ||',
            "        value === 'text'",
            '    )',
            '}',
            'export function g(value: unknown): boolean {',
            '    switch (value) {',
            '        case Alias:',
            '            return true',
            '    }',
            '    return Object.is(value, IntType) || [IntType].includes(value as IntClass) || new Set<unknown>([Mine]).has(value)',
            '}',
        ].join('\n')
        const { program, checker, dispose } = await openProgramOverTexts(api, TSCONFIG, [file], new Map([[file, text]]))
        try {
            const reports = await comparisonsOutsideTheirRow(program, checker, [file])
            expect(reports.map((report) => report.replace(/^src\/instanceofRowsFixture\.ts [fg]: /, ''))).toEqual([
                'value instanceof types.IntType :: a class of a data type: ask the family bits of its class (isIntClass(classOf(vs)))',
                'value instanceof Alias :: a class of a data type: ask the family bits of its class (isIntClass(classOf(vs)))',
                '(value as object).constructor === IntType :: a class of a data type: ask the family bits of its class (isIntClass(classOf(vs)))',
                'IntType.prototype.isPrototypeOf(value as object) :: a class of a data type: ask the family bits of its class (isIntClass(classOf(vs)))',
                'value instanceof Mine :: of no row of the table of src/CONVENTIONS.md §5: fix it, or add its row to ROWS with its reason',
                'value === Alias :: a class of a data type: ask the family bits of its class (isIntClass(classOf(vs)))',
                'types.IntType !== value :: a class of a data type: ask the family bits of its class (isIntClass(classOf(vs)))',
                'IntType.prototype.isPrototypeOf.call(IntType.prototype, value) :: a class of a data type: ask the family bits of its class (isIntClass(classOf(vs)))',
                'Object.prototype.isPrototypeOf.call(Alias.prototype, value) :: a class of a data type: ask the family bits of its class (isIntClass(classOf(vs)))',
                'Object.prototype.isPrototypeOf.call(prototype, value) :: the prototype asked is not written as `C.prototype`: ask with instanceof of the class',
                'value === Mine :: of no row of the table of src/CONVENTIONS.md §5: fix it, or add its row to ROWS with its reason',
                'value instanceof Object :: of no row of the table of src/CONVENTIONS.md §5: fix it, or add its row to ROWS with its reason',
                '(value as object).constructor === Function :: of no row of the table of src/CONVENTIONS.md §5: fix it, or add its row to ROWS with its reason',
                'Alias :: a class of a data type: ask the family bits of its class (isIntClass(classOf(vs)))',
                'Object.is(value, IntType) :: a class of a data type: ask the family bits of its class (isIntClass(classOf(vs)))',
                '[IntType].includes(value as IntClass) :: a class of a data type: ask the family bits of its class (isIntClass(classOf(vs)))',
                'new Set<unknown>([Mine]).has(value) :: of no row of the table of src/CONVENTIONS.md §5: fix it, or add its row to ROWS with its reason',
            ])
        } finally {
            await dispose()
        }
    }, 120_000)
})
