// The rules of the plugin of the linter (test/lib/lint/plugin.ts): each one with code it accepts and code it reports.
// The cases run through the oxlint of the repository, one run for each rule: its RuleTester doesn't run on Bun.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, normalize } from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from '../../lib/testRunner.js'

const ROOT = normalize(join(import.meta.dirname, '..', '..', '..'))
const PLUGIN = join(ROOT, 'test', 'lib', 'lint', 'plugin.ts')
const OXLINT = join(ROOT, 'node_modules', 'oxlint', 'bin', 'oxlint')

interface Case {
    readonly code: string
    readonly filename?: string
    readonly options?: readonly unknown[]
    readonly errors?: number
}

interface Cases {
    readonly valid: readonly (string | Case)[]
    readonly invalid: readonly Case[]
}

interface Diagnostic {
    readonly filename: string
    readonly code: string
}

const work = mkdtempSync(join(tmpdir(), 'ts-sql-query-lint-'))
afterAll(() => rmSync(work, { recursive: true, force: true }))

/** Lints each case with only the rule on, each with its options, and gives the number of reports of the rule in each */
function reportsOf(rule: string, cases: readonly Case[]): number[] {
    const groups = new Map<string, number[]>()
    for (let i = 0; i < cases.length; i++) {
        const key = JSON.stringify(cases[i]!.options ?? [])
        groups.set(key, [...(groups.get(key) ?? []), i])
    }
    const counts = cases.map(() => 0)
    let group = 0
    for (const [options, indexes] of groups) {
        const folder = join(work, rule, String(group++))
        const files = indexes.map((index) => {
            const file = join(folder, cases[index]!.filename ?? `case${index}.ts`)
            if (existsSync(file)) {
                throw new Error(`Two cases with the same options write ${file}: give one another filename`)
            }
            mkdirSync(dirname(file), { recursive: true })
            writeFileSync(file, cases[index]!.code)
            return file
        })
        const config = join(folder, '.oxlintrc.json')
        writeFileSync(
            config,
            JSON.stringify({ jsPlugins: [PLUGIN], categories: { correctness: 'off' }, rules: { ['ts-sql-query/' + rule]: ['error', ...JSON.parse(options)] } }),
        )
        let output: string
        try {
            output = execFileSync(process.execPath, [OXLINT, '-c', config, '-f', 'json', ...files], { cwd: folder, encoding: 'utf8' })
        } catch (error) {
            output = (error as { stdout: string }).stdout
        }
        const diagnostics = (JSON.parse(output) as { diagnostics: Diagnostic[] }).diagnostics
        for (const diagnostic of diagnostics) {
            const index = indexes[files.findIndex((file) => file.endsWith(diagnostic.filename))]
            if (index === undefined || diagnostic.code !== `ts-sql-query(${rule})`) {
                throw new Error('Unexpected diagnostic: ' + JSON.stringify(diagnostic))
            }
            counts[index]!++
        }
    }
    return counts
}

function run(rule: string, cases: Cases): void {
    const all: Case[] = [...cases.valid.map((valid) => (typeof valid === 'string' ? { code: valid } : valid)), ...cases.invalid]
    const expected = all.map((item, index) => (index < cases.valid.length ? 0 : (item.errors ?? 1)))
    describe(rule, () => {
        let counts: number[] = []
        beforeAll(() => {
            counts = reportsOf(rule, all)
        })
        for (let i = 0; i < all.length; i++) {
            test(`${i < cases.valid.length ? 'accepts' : 'reports'}: ${all[i]!.code.split('\n')[0]}`, () => {
                expect({ code: all[i]!.code, reports: counts[i] }).toEqual({ code: all[i]!.code, reports: expected[i] })
            })
        }
    })
}

run('no-export-all', {
    valid: [`export { a, type B } from './a.js'`, `export const x = 1`],
    invalid: [
        { code: `export * from './a.js'`, errors: 1 },
        { code: `export * as a from './a.js'`, errors: 1 },
    ],
})

run('no-array-callback', {
    valid: [
        `for (let i = 0, length = a.length; i < length; i++) { f(a[i]) }`,
        `a.map(toText)`,
        `promise.then(value => value)`,
        `a.sort((x, y) => x - y)`,
        `Array.from(m)`,
        `Array.from(m, toEntry)`,
    ],
    invalid: [
        { code: `a.map(x => x + 1)`, errors: 1 },
        { code: `a.filter(function (x) { return x })`, errors: 1 },
        { code: `a.some(x => x)`, errors: 1 },
        { code: `a.every(x => x)`, errors: 1 },
        { code: `a.find(x => x)`, errors: 1 },
        { code: `a.findIndex(x => x)`, errors: 1 },
        { code: `a.reduce((sum, x) => sum + x, 0)`, errors: 1 },
        { code: `a.forEach(x => f(x))`, errors: 1 },
        { code: `a.flatMap(x => [x])`, errors: 1 },
        { code: `a.filter(x => x).map(x => x)`, errors: 2 },
        { code: `new Map(Array.from(m, ([k, v]) => [v, k]))`, errors: 1 },
        { code: `Array.from({ length: 3 }, function (_, i) { return i })`, errors: 1 },
    ],
})

run('indexed-loops', {
    valid: [
        `const m = new Map<string, number>(); for (const [k, v] of m) { f(k, v) }`,
        `const s = new Set<string>(); for (const v of s) { f(v) }`,
        `for (const v of m.values()) { f(v) }`,
        `for (const match of text.matchAll(/a/g)) { f(match) }`,
        `function g(name: string) { for (const char of name) { f(char) } }`,
        `function g(items: Iterable<number>) { for (const v of items) { f(v) } }`,
        `for (const v of this.items) { f(v) }`,
    ],
    invalid: [
        { code: `for (const v of [1, 2]) { f(v) }`, errors: 1 },
        { code: `for (const k of Object.keys(o)) { f(k) }`, errors: 1 },
        { code: `for (const [k, v] of Object.entries(o)) { f(k, v) }`, errors: 1 },
        { code: `const a = [1, 2]; for (const v of a) { f(v) }`, errors: 1 },
        { code: `function g(a: number[]) { for (const v of a) { f(v) } }`, errors: 1 },
        { code: `function g(a: readonly number[]) { for (const v of a) { f(v) } }`, errors: 1 },
        { code: `function g(a: ReadonlyArray<number>) { for (const v of a) { f(v) } }`, errors: 1 },
        { code: `const a: Array<number> = g(); for (const v of a) { f(v) }`, errors: 1 },
    ],
})

run('no-temporary-spread', {
    valid: [`const x = { ...a, b }`, `const x = [...a, b]`, `f(...args)`],
    invalid: [
        { code: `const x = { ...(c ? { b } : {}) }`, errors: 1 },
        { code: `const x = { ...(c ? { b } : undefined) }`, errors: 1 },
        { code: `const x = { ...(c && { b }) }`, errors: 1 },
        { code: `const x = { ...{ b } }`, errors: 1 },
        { code: `const x = [...(c ? [b] : [])]`, errors: 1 },
    ],
})

run('module-without-side-effects', {
    valid: [
        `import { a } from './a.js'
         export const x = 1
         const y = Symbol('ts-sql-query.y')
         const m = new Map<string, number>([['a', 1]])
         const s = new Set([1, 2])
         const o = { a: 1, b: [2, 3], c: () => 1 }
         const e = Object.create(null)
         const p = Object.setPrototypeOf({ a: 1 }, null)
         const f = Array.from(m, ([k, v]) => [v, k])
         const k = new Set(m.keys())
         export function g() { return process.env.X }
         export class C { static readonly a = 1; static { Object.defineProperty(this, 'b', { value: 2 }) } }
         class D { static { D.prototype.x = 1 } }
         class E extends D {}
         class F extends (D) {}
         void function (_a: number) {}
         export type T = number
         declare const mark: unique symbol`,
        {
            code: `import { reservedWordsOf } from '../reservedWords.js'\nconst words = reservedWordsOf({ select: true })`,
            filename: 'src/sqlBuilders/postgreSql/words.ts',
            options: [{ allowCalls: ['src/sqlBuilders/reservedWords.ts#reservedWordsOf'] }],
        },
        {
            code: `import { reversedMap as reversed } from '../../errorMappers/errorReasonUtils.js'\nconst numbers = reversed(new Map([['a', 1]]))`,
            filename: 'src/queryRunners/sqlite/errorMappers/codes.ts',
            options: [{ allowCalls: ['src/queryRunners/errorMappers/errorReasonUtils.ts#reversedMap'] }],
        },
        {
            code: `function build(a: number) { return new Map([[a, 1]]) }\nconst built = build(1)`,
            filename: 'src/x/build.ts',
            options: [{ allowCalls: ['src/x/build.ts#build'] }],
        },
        { code: `import { mixin } from './m.js'\nclass C extends mixin(Base) {}`, filename: 'src/x/c.ts', options: [{ allowCalls: ['src/x/m.ts#mixin'] }] },
    ],
    invalid: [
        { code: `register('a')`, errors: 1 },
        { code: `import { register } from './r.js'\nconst x = register('a')`, errors: 1 },
        { code: `const zone = process.env.TZ`, errors: 1 },
        { code: `const zone = globalThis.Temporal`, errors: 1 },
        { code: `if (a) { b() }`, errors: 1 },
        { code: `Other.prototype.x = 1`, errors: 1 },
        { code: `const x = Object.freeze({ a: 1 })`, errors: 1 },
        { code: `import { Other } from './o.js'\nconst x = new Other()`, errors: 1 },
        { code: `class C { static { register(this) } }`, errors: 1 },
        { code: `import { Other } from './o.js'\nclass C { static { Other.x = 1 } }`, errors: 1 },
        { code: `class C { static readonly x = compute() }`, errors: 1 },
        { code: `const x = await f()`, errors: 1 },
        { code: `function build() { register('a'); return 1 }\nconst built = build()`, errors: 1 },
        { code: `const build = () => 1\nexport const built = build()`, errors: 1 },
        { code: `import { mixin } from './m.js'\nclass C extends mixin(Base) {}`, errors: 1 },
        { code: `import { mixin } from './m.js'\nexport const C = class extends mixin(Base) {}`, errors: 1 },
        { code: `import { Base } from './b.js'\nclass C extends Base.configure() {}`, errors: 1 },
        {
            code: `import { reversedMap } from './other.js'\nconst numbers = reversedMap(new Map([['a', 1]]))`,
            filename: 'src/x/codes.ts',
            options: [{ allowCalls: ['src/queryRunners/errorMappers/errorReasonUtils.ts#reversedMap'] }],
            errors: 1,
        },
        {
            code: `function reversedMap(m: Map<string, number>) { register(m); return m }\nconst numbers = reversedMap(new Map([['a', 1]]))`,
            filename: 'src/x/localCodes.ts',
            options: [{ allowCalls: ['src/queryRunners/errorMappers/errorReasonUtils.ts#reversedMap'] }],
            errors: 1,
        },
        {
            code: `const words = reservedWordsOf({ select: true })`,
            filename: 'src/x/words.ts',
            options: [{ allowCalls: ['src/sqlBuilders/reservedWords.ts#reservedWordsOf'] }],
            errors: 1,
        },
        {
            code: `import { build } from 'some-package'\nconst built = build(1)`,
            filename: 'src/x/built.ts',
            options: [{ allowCalls: ['src/x/build.ts#build'] }],
            errors: 1,
        },
    ],
})

run('no-field-initializer', {
    valid: [
        `class C { x: number; constructor() { this.x = 1 } }`,
        `class C { static readonly x = 1 }`,
        `class C { declare x: number }`,
        { code: `class C { private readonly ended = (use: number): void => { f(use) } }`, options: [{ allowBoundFunctions: true }] },
        { code: `class C { protected option: boolean = false }`, options: [{ allowProtected: true }] },
        `class C { accessor x: number; static accessor y = 1 }`,
    ],
    invalid: [
        { code: `class C { x = 1 }`, errors: 1 },
        { code: `class C { private readonly x: number[] = [] }`, errors: 1 },
        { code: `class C { protected option: boolean = false }`, errors: 1 },
        { code: `class C { private option: boolean = false }`, options: [{ allowProtected: true }], errors: 1 },
        { code: `class C { private readonly ended = (use: number): void => { f(use) } }`, errors: 1 },
        { code: `class C { accessor x = 1 }`, errors: 1 },
        { code: `class C { private accessor x: number[] = [] }`, errors: 1 },
    ],
})

run('no-hash-private', {
    valid: [`class C { private x = 1; protected y(): void {} }`],
    invalid: [
        { code: `class C { #x = 1 }`, errors: 1 },
        { code: `class C { #m(): void {} }`, errors: 1 },
    ],
})

run('no-prefixed-names', {
    valid: [
        `function isIntClass() {}`,
        `const x = { __proto__: null }`,
        `const words = { _FILENAME: true }`,
        `class C { [impl]: number }`,
        `function f(_unused: number) {}`,
        `class C { m(_context: Context): void {} }`,
        `type T<_TABLE> = number`,
    ],
    invalid: [
        { code: `function __isIntClass() {}`, errors: 1 },
        { code: `function _isIntClass() {}`, errors: 1 },
        { code: `const __x = 1`, errors: 1 },
        { code: `const _x = 1`, errors: 1 },
        { code: `class C { __x = 1; __m(): void {} }`, errors: 2 },
        { code: `class C { private _x = 1; protected _m(): void {} }`, errors: 2 },
        { code: `class C { _equals(): string { return '' } }`, errors: 1 },
        { code: `interface I { __x: number; __m(): void }`, errors: 2 },
        { code: `interface I { _x: number; _m(): void }`, errors: 2 },
        { code: `type __T = number`, errors: 1 },
        { code: `type _T = number`, errors: 1 },
        { code: `class __C {}`, errors: 1 },
        { code: `class _C {}`, errors: 1 },
    ],
})

run('typed-operation-names', {
    valid: [
        `const operation: keyof SqlOperation = 'concat'`,
        `const scalar = new Set<keyof SqlOperation>(['multiply', 'divide'])`,
        `function f(node: Node): OperationName | undefined { return node.operationName() }`,
        `const name = node.operationName()`,
        `const text = value as string`,
        `const key = name as keyof Row`,
    ],
    invalid: [
        { code: `const operation = 'aggregateValueAsArray' as keyof SqlOperation`, errors: 1 },
        { code: `const operation = name as keyof SqlBuilder`, errors: 1 },
        { code: `const operation = name as (keyof SqlOperation)`, errors: 1 },
        { code: `const operation = <keyof SqlOperation>name`, errors: 1 },
        { code: `const operation = node.operationName() as string`, errors: 1 },
        { code: `const operation = node.operationName() as string | undefined`, errors: 1 },
        { code: `const operation = node.operationName() as OperationName`, errors: 1 },
    ],
})

run('impl-written-in-constructor', {
    valid: [
        `class C { constructor(node: N) { this[impl] = node } }`,
        `class C { constructor(value: V) { Object.defineProperty(this, impl, { value }) } }`,
        `const QueryOf = function QueryOf(this: Q, data: D) { this[impl] = data }`,
        `const x = this[impl]`,
        `import { impl as i } from './utils/symbols.js'\nclass C { constructor(node: N) { this[i] = node } }`,
        `import * as symbols from './utils/symbols.js'\nclass C { constructor(node: N) { this[symbols.impl] = node } }`,
        `import * as symbols from './utils/symbols.js'\nconst x = this[symbols.impl]`,
    ],
    invalid: [
        { code: `class C { set(node: N) { this[impl] = node } }`, errors: 1 },
        { code: `function f(o: O, node: N) { o[impl] = node }`, errors: 1 },
        { code: `class C { constructor() { setTimeout(() => { this[impl] = 1 }) } }`, errors: 1 },
        { code: `function f(o: O) { Object.defineProperty(o, impl, { value: 1 }) }`, errors: 1 },
        { code: `class C { constructor(other: C, node: N) { other[impl] = node } }`, errors: 1 },
        { code: `class C { constructor(other: C) { Object.defineProperty(other, impl, { value: 1 }) } }`, errors: 1 },
        { code: `const QueryOf = function QueryOf(this: Q, other: Q, data: D) { other[impl] = data }`, errors: 1 },
        { code: `import { impl as i } from './utils/symbols.js'\nfunction f(o: O, node: N) { o[i] = node }`, errors: 1 },
        { code: `import { impl as i } from './utils/symbols.js'\nclass C { set(node: N) { Object.defineProperty(this, i, { value: node }) } }`, errors: 1 },
        { code: `import * as symbols from './utils/symbols.js'\nfunction f(o: O, node: N) { o[symbols.impl] = node }`, errors: 1 },
        { code: `import * as symbols from './utils/symbols.js'\nclass C { set(node: N) { this[symbols.impl] = node } }`, errors: 1 },
        {
            code: `import * as symbols from './utils/symbols.js'\nclass C { constructor(other: C) { Object.defineProperty(other, symbols.impl, { value: 1 }) } }`,
            errors: 1,
        },
    ],
})

run('no-underscore-import', {
    valid: [`import { a, type B } from './a.js'`, `import * as path from 'node:path'`],
    invalid: [
        { code: `import { a as _a } from './a.js'`, errors: 1 },
        { code: `import _a from './a.js'`, errors: 1 },
        { code: `import type { A as _A } from './a.js'`, errors: 1 },
        { code: `import * as _path from 'node:path'`, errors: 1 },
    ],
})

const allowedInARunner = [
    { allow: [{ file: 'src/queryRunners/sqlite/Sqlite3WasmOO1QueryRunner.ts', sql: 'select last_insert_rowid()', reason: 'the one way' }] },
]

run('sql-literal-in-runner', {
    valid: [
        `const queryType = 'insert'`,
        `const message = 'Invalid result of the mock for the query ' + queryType + ' with index ' + index`,
        `runner.execute('begin transaction')`,
        `runner.execute('commit')`,
        `runner.execute('rollback')`,
        `runner.execute('set transaction isolation level serializable')`,
        `runner.execute('start transaction read only')`,
        `type T = 'insert' | 'update' | 'delete'`,
        { code: `db.selectValue('select last_insert_rowid()')`, filename: 'src/queryRunners/sqlite/Sqlite3WasmOO1QueryRunner.ts', options: allowedInARunner },
        `const message = "Set the session to UTC or leave it unset"`,
        `const message = 'Select a connection first'`,
        `runner.execute('set transaction isolation level ' + level + '; start transaction')`,
        `runner.execute('BEGIN; COMMIT')`,
        `const text = \`\${queryType} of the table\``,
        `const text = \`\${name} with index \${index}\``,
        `runner.execute(\`\${level}commit\`)`,
    ],
    invalid: [
        { code: `runner.execute('select @@in_transaction')`, errors: 1 },
        { code: `runner.execute(\`select changes()\`)`, errors: 1 },
        { code: `runner.execute('do 0')`, errors: 1 },
        { code: `runner.execute('pragma foreign_keys')`, errors: 1 },
        { code: `db.selectValue('select last_insert_rowid()')`, filename: 'src/queryRunners/sqlite/OtherQueryRunner.ts', options: allowedInARunner, errors: 1 },
        { code: `runner.execute('SELECT @@trancount')`, errors: 1 },
        { code: `runner.execute('select ' + column + ' from t')`, errors: 1 },
        { code: `runner.execute(\`select \${column} from t\`)`, errors: 1 },
        { code: `runner.execute(\`select\${columns}\`)`, errors: 1 },
        { code: `runner.execute('\\n    select changes()')`, errors: 1 },
        { code: `runner.execute('begin; select @@in_transaction')`, errors: 1 },
        { code: `runner.execute('commit;\\nselect 1')`, errors: 1 },
        { code: `runner.execute(\`\${prefix}select changes()\`)`, errors: 1 },
        { code: `runner.execute(\`\${comment}\\n    select @@in_transaction\`)`, errors: 1 },
        { code: `runner.execute(\`\${level}begin; select \${column}\`)`, errors: 1 },
    ],
})

run('no-void-call', {
    valid: [
        `function f(query: string) { void query }`,
        `function f(query: string) { void (query) }`,
        `void function (_a: T) {}`,
        `void ((_a: T) => null)`,
        `promise.then(undefined, ignoreReleaseFailure)`,
        `type T = () => void`,
    ],
    invalid: [
        { code: `void reserved.release()`, errors: 1 },
        { code: `void f()`, errors: 1 },
        { code: `void (a as Runner).close()`, errors: 1 },
        { code: `void a?.end()`, errors: 1 },
        { code: `void new Worker()`, errors: 1 },
        { code: 'void sql`select 1`', errors: 1 },
        { code: `void import('./a.js')`, errors: 1 },
        { code: `void (c ? f() : g)`, errors: 1 },
        { code: `void (a, f())`, errors: 1 },
        { code: `void runner.database`, errors: 1 },
        { code: `void p.x`, errors: 1 },
        { code: `void (0, p)`, errors: 1 },
        { code: `void [f()]`, errors: 1 },
        { code: `void { a: f() }`, errors: 1 },
        { code: 'void `${f()}`', errors: 1 },
        { code: `void !f()`, errors: 1 },
        { code: `void (x = f())`, errors: 1 },
        { code: `void (query as string)`, errors: 1 },
        { code: `void 0`, errors: 1 },
        { code: `void (function () {})()`, errors: 1 },
        { code: `void (async () => { await f() })()`, errors: 1 },
    ],
})

run('no-foreign-mutation', {
    valid: [
        `const logger: { onQuery?: () => void } = {}\nlogger.onQuery = () => {}`,
        `class R { x = 0; set() { this.x = 1 } }`,
        `import pg from 'pg'\nconst client = new pg.Client()\nclient.setTypeParser(1082, String)`,
        `import pg from 'pg'\nconst pool = new pg.Pool()\npool.options.max = 1`,
        `function f(transaction: { request: unknown }) { transaction.request = null }`,
        `import { thing } from './thing.js'\nthing.x = 1`,
        `import { thing } from '#testing'\nthing.x = 1`,
        `const env = { ...process.env }\nenv.TZ = 'UTC'\ndelete env.TZ`,
        `let result: number[] | undefined = undefined\nresult = [1]\nresult[0] = 2`,
        `const o = {}\nObject.defineProperty(o, 'x', { value: 1 })\nReflect.set(o, 'y', 2)`,
        `process.on('exit', () => {})\nprocess.on('beforeExit', () => {})`,
        `const parse = JSON.parse\nconst value = parse('1')`,
        { code: `process.exitCode = 1`, filename: 'allowed.ts', options: [{ allow: ['process.exitCode'] }] },
        `import pg from 'pg'\nlet defaults = pg.defaults\ndefaults = { ...defaults }\ndefaults.binary = true`,
        `class Own { x = 0 }\nconst own = new Own()\nown.x = 1\nObject.setPrototypeOf(own, null)\nconst o: { __proto__?: object } = {}\no.__proto__ = {}`,
        `class Own {}\nOwn.prototype.toString = () => 'own'`,
        `import pg from 'pg'\nconst client = new pg.Client()\nclient.on('error', () => {})\nclient.setTypeParser(1082, String)`,
        `import { Database } from 'bun:sqlite'\nconst db = new Database(':memory:')\ndb.loadExtension('x')`,
        `const emitter = { on(_event: string, _listener: () => void) {} }\nemitter.on('unhandledRejection', () => {})`,
        `process.on('exit', () => {})\nconst p = process\np.on('beforeExit', () => {})`,
    ],
    invalid: [
        { code: `JSON.parse = (text: string) => text`, errors: 1 },
        { code: `console.log = () => {}`, errors: 1 },
        { code: `process.env.PGOPTIONS = '-c TimeZone=Europe/Madrid'`, errors: 1 },
        { code: `process.env['TZ'] = 'UTC'`, errors: 1 },
        { code: `delete process.env['PGOPTIONS']`, errors: 1 },
        { code: `process.exitCode = 1`, errors: 1 },
        { code: `(globalThis as { gc?: () => void }).gc ??= () => {}`, errors: 1 },
        { code: `globalThis.counter++`, errors: 1 },
        { code: `Reflect.deleteProperty(globalThis, 'Temporal')`, errors: 1 },
        { code: `Object.defineProperty(globalThis, 'Temporal', {})`, errors: 1 },
        { code: `Object.assign(process.env, { TZ: 'UTC' })`, errors: 1 },
        { code: `Object.setPrototypeOf(Array.prototype, null)`, errors: 1 },
        { code: `import oracledb from 'oracledb'\noracledb.maxRows = 1`, errors: 1 },
        { code: `import * as fs from 'node:fs'\n(fs as any).readFileSync = () => ''`, errors: 1 },
        { code: `import { defaults } from 'pg'\ndefaults.binary = true`, errors: 1 },
        { code: `import pg from 'pg'\nconst defaults = pg.defaults as { binary?: boolean }\ndefaults.binary = true`, errors: 1 },
        { code: `import pg from 'pg'\nconst { defaults } = pg\ndefaults.binary = true`, errors: 1 },
        { code: `const env = process.env\nenv.TZ = 'UTC'`, errors: 1 },
        { code: `process.on('unhandledRejection', () => {})`, errors: 1 },
        { code: `process.once('uncaughtException', () => {})`, errors: 1 },
        { code: `process.prependListener('unhandledRejection', () => {})`, errors: 1 },
        { code: `process.exitCode = 1\nprocess.env.TZ = 'UTC'`, filename: 'allowed-only-exit-code.ts', options: [{ allow: ['process.exitCode'] }], errors: 1 },
        // An alias in a `let` or a `var` that nothing assigns again is an alias as much as a `const`
        { code: `import pg from 'pg'\nlet defaults = pg.defaults\ndefaults.binary = true`, errors: 1 },
        { code: `var env = process.env\nenv.TZ = 'UTC'`, errors: 1 },
        { code: `let json = JSON\ndelete json.parse`, errors: 1 },
        // The prototype of a class reached from an instance: every value of the class shares it
        { code: `const list: any = []\nlist.__proto__.last = 1`, errors: 1 },
        { code: `Object.getPrototypeOf(new Map()).extra = 1`, errors: 1 },
        { code: `Reflect.getPrototypeOf(new Map())!.extra = 1`, errors: 1 },
        { code: `const date: any = new Date()\ndate.constructor.prototype.extra = 1`, errors: 1 },
        { code: `const date: any = new Date()\ndate.constructor.prototype = {}`, errors: 1 },
        { code: `const proto = Object.getPrototypeOf(new Set())\nproto.extra = 1`, errors: 1 },
        { code: `Object.defineProperty(Object.getPrototypeOf(new Map()), 'extra', { value: 1 })`, errors: 1 },
        // A method that changes a setting of a driver for the whole process
        { code: `import pg from 'pg'\npg.types.setTypeParser(1082, String)`, errors: 1 },
        { code: `import { types } from 'pg'\ntypes.setTypeParser(1082, String)`, errors: 1 },
        { code: `import * as pg from 'pg'\nconst { types } = pg\ntypes.setTypeParser(1082, String)`, errors: 1 },
        { code: `import pg from 'pg'\nconst parsers = pg.types\nparsers.setTypeParser(1082, String)`, errors: 1 },
        { code: `import pgTypes from 'pg-types'\npgTypes.setTypeParser(1082, String)`, errors: 1 },
        { code: `import mysql from 'mysql2'\nmysql.setMaxParserCache(1)\nmysql.clearParserCache()`, errors: 2 },
        { code: `import { clearParserCache } from 'mysql2/promise'\nclearParserCache()`, errors: 1 },
        { code: `import sql from 'mssql'\nsql.map.register(String, sql.NVarChar)`, errors: 1 },
        {
            code: `import sql from 'mssql'\nsql.valueHandler.set(sql.TYPES.Int, (value: number) => value + 1)\nsql.valueHandler.delete(sql.TYPES.Int)\nsql.valueHandler.clear()`,
            errors: 3,
        },
        { code: `import { valueHandler } from 'mssql'\nvalueHandler.clear()`, errors: 1 },
        { code: `import oracledb from 'oracledb'\noracledb.initOracleClient()\noracledb.registerProcessConfigurationHook(() => {})`, errors: 2 },
        {
            code: `import oracledb from 'oracledb'\noracledb.registerConfigurationProviderHook('x', () => {})\noracledb.traceHandler.setTraceInstance()`,
            errors: 2,
        },
        { code: `import { Database } from 'bun:sqlite'\nDatabase.setCustomSQLite('/lib/libsqlite3.dylib')`, errors: 1 },
        {
            code: `import { SynchronousPromise } from 'synchronous-promise'\nSynchronousPromise.installGlobally(() => {})\nSynchronousPromise.uninstallGlobally()`,
            errors: 2,
        },
        // The process through an alias or an import, and what changes how its unhandled errors end it
        { code: `const p = process\np.on('unhandledRejection', () => {})`, errors: 1 },
        { code: `globalThis.process.on('uncaughtException', () => {})`, errors: 1 },
        { code: `import proc from 'node:process'\nproc.once('unhandledRejection', () => {})`, errors: 1 },
        { code: `import { on } from 'node:process'\non('uncaughtException', () => {})`, errors: 1 },
        { code: `process.setUncaughtExceptionCaptureCallback(() => {})`, errors: 1 },
        { code: `const p = process\np.setUncaughtExceptionCaptureCallback(null)`, errors: 1 },
    ],
})

run('no-focused-tests', {
    valid: [
        `import { test } from '../../lib/testRunner.js'\ntest('a', () => {})`,
        `test.skip('a', () => {})`,
        `const config = { only: 1 }\nconfig.only = 2`,
        `helper.only('a')`,
    ],
    invalid: [
        { code: `import { test } from '../../lib/testRunner.js'\ntest.only('a', () => {})`, errors: 1 },
        { code: `import { describe } from '../../lib/testRunner.js'\ndescribe.only('a', () => {})`, errors: 1 },
        { code: `it.only('a', () => {})`, errors: 1 },
        { code: `test.only.each([1])('a', () => {})`, errors: 1 },
        { code: `test['only']('a', () => {})`, errors: 1 },
        { code: "describe[`only`]('a', () => {})", errors: 1 },
    ],
})

run('valid-expect', {
    valid: [
        `import { expect } from '../../lib/testRunner.js'\nexpect(1).toBe(1)`,
        `expect(1).not.toBe(2)`,
        `async function f() { await expect(p).rejects.toThrow() }`,
        `function f() { return expect(p).resolves.toBe(1) }`,
        `const f = () => expect(p).resolves.toBe(1)`,
        `expect.assertions(1)`,
        `expect(value).toEqual(expect.any(Number))`,
        `async function f() { await Promise.all([expect(p).resolves.toBe(1), expect(q).rejects.toThrow()]) }`,
        `function f() { return Promise.allSettled([expect(p).resolves.toBe(1)]) }`,
    ],
    invalid: [
        { code: `import { expect } from '../../lib/testRunner.js'\nexpect(1)`, errors: 1 },
        { code: `expect(1).toBe`, errors: 1 },
        { code: `expect(1).not`, errors: 1 },
        { code: `async function f() { await expect(p).rejects }`, errors: 1 },
        { code: `expect(p).resolves.toBe(1)`, errors: 1 },
        { code: `async function f() { expect(p).rejects.toThrow() }`, errors: 1 },
        { code: `async function f() { Promise.all([expect(p).resolves.toBe(1)]) }`, errors: 1 },
        { code: `async function f() { await other([expect(p).resolves.toBe(1)]) }`, errors: 1 },
    ],
})

run('no-global-promise', {
    valid: [
        `queryRunner.createResolvedPromise(1)`,
        `promise.then((value) => value)`,
        `type R = typeof Promise.resolve`,
        `import { Promise } from './promises.js'\nnew Promise(() => {})`,
        `function f(Promise: PromiseConstructor) { return Promise.resolve(1) }`,
        `const P = SynchronousPromise\nP.resolve(1)`,
        `globalThis.other.resolve(1)`,
    ],
    invalid: [
        { code: `new Promise((resolve) => resolve(1))`, errors: 1 },
        { code: `Promise.resolve(1)`, errors: 1 },
        { code: `Promise.reject(new Error('x'))`, errors: 1 },
        { code: `Promise.all([a, b])`, errors: 1 },
        { code: `const { resolve, promise } = Promise.withResolvers()`, errors: 1 },
        { code: `new globalThis.Promise(() => {})`, errors: 1 },
        { code: `globalThis.Promise.resolve(1)`, errors: 1 },
        { code: `globalThis['Promise'].all([a])`, errors: 1 },
        { code: `Promise['resolve'](1)`, errors: 1 },
        { code: `const P = Promise\nP.resolve(1)`, errors: 1 },
        { code: `const P = globalThis.Promise\nnew P(() => {})`, errors: 1 },
        { code: `const { resolve } = Promise`, errors: 1 },
    ],
})

run('library-errors-only', {
    valid: [
        `throw new TsSqlProcessingError({ reason: 'INTERNAL' }, 'x')`,
        `if (error instanceof Error) { f() }`,
        `class Error {}\nthrow new Error()`,
        `throw Reflect.construct(TsSqlProcessingError, [reason, 'x'])`,
    ],
    invalid: [
        { code: `throw new Error('x')`, errors: 1 },
        { code: `throw new TypeError('x')`, errors: 1 },
        { code: `throw RangeError('x')`, errors: 1 },
        { code: `reject(new Error('x'))`, errors: 1 },
        { code: `throw new globalThis.Error('x')`, errors: 1 },
        { code: `throw globalThis['TypeError']('x')`, errors: 1 },
        { code: `throw Reflect.construct(Error, ['x'])`, errors: 1 },
        { code: `const E = RangeError\nthrow new E('x')`, errors: 1 },
    ],
})

run('marks-in-vocabulary', {
    valid: [
        { code: `export declare const sourceKind: unique symbol`, filename: 'src/vocabulary/marks.ts' },
        `import type { sourceKind } from '../vocabulary/marks.js'`,
        `import { type sourceKind, type queryState } from '../vocabulary/marks.js'`,
        `export const impl: unique symbol = Symbol('ts-sql-query.impl')`,
        `declare const value: string`,
        `class A { static readonly key: unique symbol = Symbol('ts-sql-query.key') }`,
        `class A { declare readonly value: string }`,
    ],
    invalid: [
        { code: `declare const notCallable: unique symbol`, errors: 1 },
        { code: `export declare const mark: unique symbol`, filename: 'src/typeSystem/marks.ts', errors: 1 },
        { code: `import { sourceKind } from '../vocabulary/marks.js'`, errors: 1 },
        { code: `import { type sourceKind, queryState } from '../vocabulary/marks.js'`, errors: 1 },
        { code: `class A { declare static readonly notCallable: unique symbol }`, errors: 1 },
    ],
})

run('one-spelling', {
    valid: [
        `if (isObjectLike(value)) { f() }`,
        `if (typeof value === 'object' && other !== null) { f() }`,
        `if (typeof value === 'string' && value !== null) { f() }`,
        {
            code: `export function isObjectLike(value: unknown) { return typeof value === 'object' && value !== null }\nconst p = Object.getPrototypeOf(value) === Object.prototype`,
            filename: 'src/objects/plainObjects.ts',
        },
        `if (value instanceof Date) { f() }`,
        `if (error instanceof TsSqlError) { f() }`,
        `if (typeClass.prototype instanceof base) { f() }`,
        `if (value && typeof value === 'string') { f() }`,
        `if (other && typeof value === 'object') { f() }`,
        `if (typeof value === 'object' || value !== null) { f() }`,
        `if (value.constructor === Object) { f() }`,
        `if (Object.getPrototypeOf(value) === Base.prototype) { f() }`,
        `if (value === Other) { f() }`,
        `if (Object.prototype.isPrototypeOf.call(base.prototype, value)) { f() }`,
        `switch (c) { case Other: f() }`,
        `if (Object.is(c, other)) { f() }`,
        `if ([a, b].includes(c) || new Set([a]).has(c)) { f() }`,
        {
            // A class compared by identity where the question is the class, in the allow list
            code: `export function f(c: unknown) { return c === IntType || c === DoubleType }`,
            filename: 'src/a/Identity.ts',
            options: [{ allow: [{ file: 'src/a/Identity.ts', function: 'f', count: 2, reason: 'r' }] }],
        },
    ],
    invalid: [
        { code: `if (typeof value === 'object' && value !== null) { f() }`, errors: 1 },
        { code: `if (value !== null && 'object' === typeof value) { f() }`, errors: 1 },
        { code: `if (typeof this.value === 'object' && this.value !== null) { f() }`, errors: 1 },
        { code: `if (Object.getPrototypeOf(value) === Object.prototype) { f() }`, errors: 1 },
        { code: `const plain = prototype === Object.prototype || prototype === null`, errors: 1 },
        { code: `if (valueSource instanceof DoubleType) { f() }`, errors: 1 },
        { code: `if (!(type instanceof ScaledBigIntsType)) { f() }`, errors: 1 },
        // A class of a data type reached through a namespace, and the other spellings of the same question
        { code: `if (valueSource instanceof types.IntType) { f() }`, errors: 1 },
        { code: `if (valueSource instanceof types['IntType']) { f() }`, errors: 1 },
        { code: `if (valueSource.constructor === IntType) { f() }`, errors: 1 },
        { code: `if (types.UuidType !== value.constructor) { f() }`, errors: 1 },
        { code: `if (Object.getPrototypeOf(value) === IntType.prototype) { f() }`, errors: 1 },
        { code: `if (IntType.prototype.isPrototypeOf(value)) { f() }`, errors: 1 },
        // The class itself compared, and isPrototypeOf through call or apply
        { code: `if (types.IntType === other) { f() }`, errors: 1 },
        { code: `if (unadapted !== IntType) { f() }`, errors: 1 },
        { code: `if (IntType.prototype.isPrototypeOf.call(IntType.prototype, value)) { f() }`, errors: 1 },
        { code: `if (Object.prototype.isPrototypeOf.call(types.IntType.prototype, value)) { f() }`, errors: 1 },
        { code: `if (Object.prototype.isPrototypeOf.apply(IntType.prototype, [value])) { f() }`, errors: 1 },
        // The comparison by identity under other forms: a case, Object.is, a list or a set of classes
        { code: `switch (c) { case IntType: f() }`, errors: 1 },
        { code: `if (Object.is(c, IntType)) { f() }`, errors: 1 },
        { code: `if ([IntType, DoubleType].includes(c)) { f() }`, errors: 1 },
        { code: `if (new Set([types.IntType]).has(c)) { f() }`, errors: 1 },
        {
            // One more than the count of its entry, and an entry with nothing left
            code: `export function f(c: unknown) { return c === IntType || c === DoubleType }`,
            filename: 'src/a/More.ts',
            options: [
                {
                    allow: [
                        { file: 'src/a/More.ts', function: 'f', reason: 'r' },
                        { file: 'src/a/More.ts', function: 'g', reason: 'r' },
                    ],
                },
            ],
            errors: 2,
        },
        // Inside a chain of &&, and the truthy form, which is the same question
        { code: `if (typeof value === 'object' && ok && value !== null) { f() }`, errors: 1 },
        { code: `if (a && (b && typeof value === 'object') && value !== null) { f() }`, errors: 1 },
        { code: `if (value && typeof value === 'object') { f() }`, errors: 1 },
        { code: `if (typeof this.value === 'object' && !!this.value) { f() }`, errors: 1 },
        { code: `if (a && b && typeof a === 'object' && typeof b === 'object') { f() }`, errors: 1 },
    ],
})

run('no-object-create', {
    valid: [`function emptyDictionary<T>(): { [key: string]: T } { return Object.create(null) as { [key: string]: T } }`],
    invalid: [
        { code: `const dictionary = Object.create(null)`, errors: 1 },
        { code: `const x = Object.create(null) as Record<string, number>`, errors: 1 },
        { code: `const copy = Object.create(Object.getPrototypeOf(node))`, errors: 1 },
        { code: `const marked = Object.create(sqlBuilder)`, errors: 1 },
        { code: `const empty = Object.create({})`, errors: 1 },
        { code: `const copy = Object['create'](node)`, errors: 1 },
    ],
})

run('non-null-where-proven', {
    valid: [
        `for (let i = 0, length = items.length; i < length; i++) { use(items[i]!) }`,
        `for (let i = 0; i < items.length; i++) { use(items[i]!) }`,
        `for (let i = 1, length = this.items.length; i < length; i++) { use(this.items[i]!) }`,
        `for (let i = 0, length = items.length; ok && i < length; i++) { use(items[i]!) }`,
        `const length = items.length\nfor (let i = 0; i < length; i++) { use(items[i]!) }`,
        `for (const key in object) { use(object[key]!) }`,
        `for (let i = 0, length = items.length; i < length; i += 2) { use(items[i]!) }`,
        {
            code: `const value = map.get(key)!`,
            filename: 'src/x/Allowed.ts',
            options: [{ allow: [{ file: 'src/x/Allowed.ts', function: '<module>', expression: 'map.get(key)', reason: 'r' }] }],
        },
        {
            code: `function f() { return map.get(key)! }`,
            filename: 'src/x/AllowedInF.ts',
            options: [{ allow: [{ file: 'src/x/AllowedInF.ts', function: 'f', expression: 'map.get(key)', reason: 'r' }] }],
        },
        `const length = items.length\nuse(items)\nfor (let i = 0; i < length; i++) { use(items[i]!) }`,
    ],
    invalid: [
        // What changes the array or the object in the loop, or between the length read and the loop
        { code: `for (let i = 0, length = items.length; i < length; i++) { delete items[0]; use(items[i]!) }` },
        { code: `for (const key in object) { delete object[key]; use(object[key]!) }` },
        { code: `for (const key in this.object) { this.object = {}; use(this.object[key]!) }` },
        { code: `for (let i = 0, length = this.items.length; i < length; i++) { this.items = []; use(this.items[i]!) }` },
        { code: `const length = items.length\nitems.pop()\nfor (let i = 0; i < length; i++) { use(items[i]!) }` },
        { code: `const length = this.items.length\nthis.items = other\nfor (let i = 0; i < length; i++) { use(this.items[i]!) }` },
        { code: `const length = items.length\nif (ok) { items.length = 0; for (let i = 0; i < length; i++) { use(items[i]!) } }` },
        {
            // Allowed in another function: the ! is reported, and the entry has no ! left
            code: `function g() { return map.get(key)! }`,
            filename: 'src/x/AllowedInF2.ts',
            options: [{ allow: [{ file: 'src/x/AllowedInF2.ts', function: 'f', expression: 'map.get(key)', reason: 'r' }] }],
            errors: 2,
        },
        {
            code: `function f() { return map.get(key) }`,
            filename: 'src/x/Stale.ts',
            options: [{ allow: [{ file: 'src/x/Stale.ts', function: 'f', expression: 'map.get(key)', reason: 'r' }] }],
        },
        { code: `const value = map.get(key)!` },
        { code: `const first = items[0]!` },
        { code: `for (let i = 0, length = items.length; i < length; i++) { use(others[i]!) }` },
        { code: `for (let i = 0, length = items.length; i < length; i++) { i++; use(items[i]!) }` },
        { code: `for (let i = 0, length = items.length; i < length; i++) { items.pop(); use(items[i]!) }` },
        { code: `for (let i = 0, length = items.length; i < length; i++) { items = other; use(items[i]!) }` },
        { code: `for (let i = 0, length = items.length; i <= length; i++) { use(items[i]!) }` },
        { code: `for (let i = start, length = items.length; i < length; i++) { use(items[i]!) }` },
        { code: `for (let i = 0, length = items.length; i < length; i--) { use(items[i]!) }` },
        { code: `for (let i = 0, length = items.length; i < length; i++) { later(() => items[i]!) }` },
        { code: `for (const key in object) { use(other[key]!) }` },
        { code: `let length = items.length\nfor (let i = 0; i < length; i++) { use(items[i]!) }` },
        {
            code: `const value = map.get(key)!`,
            filename: 'src/x/Other.ts',
            options: [{ allow: [{ file: 'src/x/Allowed.ts', function: '<module>', expression: 'map.get(key)', reason: 'r' }] }],
        },
    ],
})

run('casts-only-in-bridges', {
    valid: [
        `const x = value as unknown`,
        `const k = ['a', 'b'] as const`,
        `function f(a: any) { return a }`,
        `function f(v: object) { const u: unknown = v; return typeof u === 'string' ? u : undefined }`,
        // An implementation of overloads that computes what it gives
        `function f(v: string): string\nfunction f(v: number): number\nfunction f(v: unknown): unknown { return String(v) }`,
        // A function without overloads that gives back its parameter
        `function f(v: unknown): unknown { return v }`,
        // The return of a function written inside is its own
        `function f(v: string): string\nfunction f(v: unknown): unknown { const g = () => { return v }; return String(g()) }`,
        {
            // An implementation of overloads in its bridge
            code: `export function expand(v: string): Row\nexport function expand(v: unknown): unknown { return v }`,
            filename: 'src/dynamic/Expand.ts',
            options: [{ bridges: [{ file: 'src/dynamic/Expand.ts', function: 'expand', reason: 'r' }] }],
        },
        {
            code: `export function nodeOf(v: object) { return (v as unknown as Node).impl }`,
            filename: 'src/nodes/Bridge.ts',
            options: [{ bridges: [{ file: 'src/nodes/Bridge.ts', function: 'nodeOf', reason: 'r' }] }],
        },
        {
            code: `class A { m(v: object) { return [v].map((x) => x as any) } }`,
            filename: 'src/nodes/Method.ts',
            options: [{ bridges: [{ file: 'src/nodes/Method.ts', function: 'A.m', reason: 'r' }] }],
        },
        {
            // A bridge with two casts, its count
            code: `export function nodeOf(v: object, w: object) { return [v as any, w as unknown as Node] }`,
            filename: 'src/nodes/Counted.ts',
            options: [{ bridges: [{ file: 'src/nodes/Counted.ts', function: 'nodeOf', count: 2, reason: 'r' }] }],
        },
    ],
    invalid: [
        {
            // A cast at the top level of a module is never a bridge, and the entry is left without a cast
            code: `const Root = Base as unknown as abstract new () => object`,
            filename: 'src/nodes/Module.ts',
            options: [{ bridges: [{ file: 'src/nodes/Module.ts', function: '<module>', reason: 'r' }] }],
            errors: 2,
        },
        { code: `const x = value as any` },
        { code: `const x = <any>value` },
        { code: `const x = value as unknown as Row` },
        { code: `function f(v: object) { return v as unknown as Row }` },
        {
            // The cast outside the bridge, and the bridge without a cast
            code: `export function other(v: object) { return v as unknown as Node }`,
            filename: 'src/nodes/Other.ts',
            options: [{ bridges: [{ file: 'src/nodes/Other.ts', function: 'nodeOf', reason: 'r' }] }],
            errors: 2,
        },
        {
            code: `class A { n(v: object) { return v as any } }`,
            filename: 'src/nodes/Method2.ts',
            options: [{ bridges: [{ file: 'src/nodes/Method2.ts', function: 'A.m', reason: 'r' }] }],
            errors: 2,
        },
        { code: `const x = value as any[]` },
        { code: `const x = value as Record<string, any>` },
        {
            code: `export function nodeOf(v: object) { return v }`,
            filename: 'src/nodes/Stale.ts',
            options: [{ bridges: [{ file: 'src/nodes/Stale.ts', function: 'nodeOf', reason: 'r' }] }],
        },
        { code: `const x = value as readonly any[]` },
        { code: `const x = value as Map<string, any>` },
        { code: `function f(v: object) { const u: unknown = v; return u as Row }` },
        { code: `function f(v: object) { const u: unknown = v; return (u) as Row }` },
        { code: `f(a as any, b as any)`, errors: 2 },
        {
            // A second cast in a bridge of one
            code: `export function nodeOf(v: object, w: object) { return [v as any, w as unknown as Node] }`,
            filename: 'src/nodes/Second.ts',
            options: [{ bridges: [{ file: 'src/nodes/Second.ts', function: 'nodeOf', reason: 'r' }] }],
        },
        {
            // Fewer casts than the count of the bridge
            code: `export function nodeOf(v: object, w: object) { return [v as any, w as unknown as Node] }`,
            filename: 'src/nodes/Fewer.ts',
            options: [{ bridges: [{ file: 'src/nodes/Fewer.ts', function: 'nodeOf', count: 3, reason: 'r' }] }],
        },
        // Every cast, not only those that turn the compiler off
        { code: `const x = value as string` },
        { code: `const x = <string>value` },
        { code: `const x = value as Record<string, unknown>` },
        { code: `const x = value as { [key: string]: number }` },
        { code: `const x = value as ValueSource<any, BooleanType, any>` },
        { code: `function f(v: object) { const u: object = v; return u as Row }` },
        { code: `type Row = { a: number }\nconst x = value as Row` },
        { code: `type Rows<T> = T[]\nconst x = value as Rows<number>` },
        { code: `const x = value as HasImpl<QueryPart>` },
        // A downcast to a class of the library, and a cast to a type parameter
        { code: `const node = part as ColumnNode` },
        { code: `const data = impl as WithSelectImpl | ValuesImpl` },
        { code: `function f<T>(v: object): T { return v as T }` },
        { code: `class A<T> { m(v: object): T { return v as T } }` },
        // A parameter declared unknown and then cast
        { code: `function f(u: unknown) { return u as Row }` },
        { code: `const f = (u: unknown) => u as Row` },
        // as never passes any check: reported also in a bridge
        { code: `const x = value as never` },
        { code: `const x = <never>value` },
        {
            code: `export function nodeOf(v: object) { return v as never }`,
            filename: 'src/nodes/Never.ts',
            options: [{ bridges: [{ file: 'src/nodes/Never.ts', function: 'nodeOf', reason: 'r' }] }],
            errors: 2,
        },
        {
            // Also through an alias of never of the module
            code: `type N = never\nexport function nodeOf(v: object) { return v as N }`,
            filename: 'src/nodes/NeverAlias.ts',
            options: [{ bridges: [{ file: 'src/nodes/NeverAlias.ts', function: 'nodeOf', reason: 'r' }] }],
            errors: 2,
        },
        // Containers of any and unions with any
        { code: `const x = value as Set<any>` },
        { code: `const x = value as Promise<any>` },
        { code: `const x = value as any | undefined` },
        { code: `const x = value as (any)[]` },
        // The implementation of overloads that gives back a parameter as it is: a cast without as
        { code: `function f(v: string): string\nfunction f(v: number): number\nfunction f(v: unknown): unknown { return v }` },
        { code: `export function f(v: string): string\nexport function f(_a: unknown, v: unknown): unknown { return (v) }` },
        { code: `class A { m(v: string): string\n m(v: unknown): unknown { return v } }` },
        // Also in a block, and as an operand or a branch of what it returns
        { code: `function f(v: string): string\nfunction f(v: unknown): unknown { if (v) { return v } return 1 }` },
        { code: `function f(v: string): string\nfunction f(v: unknown): unknown { for (;;) { return (v) } }` },
        { code: `function f(v: string): string\nfunction f(v: unknown): unknown { return v ?? 1 }` },
        { code: `function f(v: string): string\nfunction f(v: unknown, c: boolean): unknown { return c ? 1 : v }` },
        { code: `class A { m(v: string): string\n m(v: unknown): unknown { try { return v } finally { g() } } }` },
        // An alias of the module that is any, or a container of any, also through another alias
        { code: `type Anything = any\nconst x = value as Anything` },
        { code: `export type Anything = Record<string, any>\nconst x = value as Anything` },
        { code: `type A = any\ntype B = A\nconst x = value as B[]` },
        { code: `type A = any\nconst x = value as Map<string, A>` },
    ],
})

run('any-only-as-wildcard', {
    valid: [
        // The argument of a type: any instantiation
        `let x: ValueSource<any, BooleanType, any>`,
        `class A extends Base<any> {}`,
        `interface A extends B<any> {}`,
        `function f<T extends ValueSourceLike<any>>(v: T): T { return v }`,
        // The branch of a conditional that detects any
        `type A<T> = 0 extends 1 & T ? any : T`,
        `type A<T> = IsAny<T> extends true ? any : T`,
        `type A<T> = 'any' extends T ? any : T`,
        // A pattern: what a conditional compares with, the constraint of a type parameter
        `type F<T> = T extends (...args: infer P) => any ? P : never`,
        `type F<T> = T extends (value?: any) => infer R ? R : never`,
        `type F<T> = T extends { as(as: any): any } ? T : never`,
        `type F<R extends { data: any[] }> = R`,
        `interface I { m<R extends { data: any }>(r: R): R }`,
        `declare function f<R extends { data: any }>(r: R): R`,
        // An alias of the module that gives back another of its arguments
        `type Second<A, B> = B\nlet x: Second<any, string>`,
        // A hole of a template literal type
        `type N<DB extends string> = \`\${DB}\${any}\``,
        // A cast is the rule of casts-only-in-bridges
        `const x = value as any`,
        // The implementation of overloads is the rule of overload-implementation-unknown
        `function f(v: string): string\nfunction f(v: any): any { return v }`,
        {
            code: `export function f(v: any): void { use(v) }`,
            filename: 'src/a/Listed.ts',
            options: [{ allow: [{ file: 'src/a/Listed.ts', function: 'f', reason: 'r' }] }],
        },
        {
            code: `export interface A { params(): any[]; other: any }`,
            filename: 'src/a/Counted.ts',
            options: [
                {
                    allow: [
                        { file: 'src/a/Counted.ts', function: 'A.params', reason: 'r' },
                        { file: 'src/a/Counted.ts', function: 'A.other', reason: 'r' },
                    ],
                },
            ],
        },
    ],
    invalid: [
        { code: `let x: any` },
        { code: `function f(v: any) {}` },
        { code: `function f(): any { return 1 }` },
        { code: `class A { field: any }` },
        { code: `const f = (v: number): any => v` },
        { code: `let x: any[] = []` },
        { code: `let x: Array<any> = []` },
        { code: `let x: Promise<any>` },
        { code: `let x: Record<string, any> = {}` },
        { code: `let x: { [key: string]: any } = {}` },
        { code: `let f: (v: string) => any` },
        { code: `let f: ValueSource<(v: any) => void>` },
        { code: `type A<T> = T extends string ? any : never` },
        { code: `type A<T> = 0 extends 1 & T ? T : any` },
        { code: `type Anything = any` },
        { code: `db.aggregate<any>('f', {})` },
        { code: `let x: [string, any]` },
        // A type that gives back its argument: a type of TypeScript, an alias of the module
        { code: `let x: Readonly<any>` },
        { code: `let x: NonNullable<any>` },
        { code: `let x: Awaited<any>` },
        { code: `let x: Exclude<any, null>` },
        { code: `type Id<T> = T\nlet x: Id<any>` },
        { code: `export type Id<T> = (T)\nfunction f(v: Id<any>) {}` },
        // A container in an extends or an implements: what the class or the interface reads of it is any
        { code: `class A extends Array<any> {}` },
        { code: `interface A extends Map<string, any> {}` },
        { code: `class A implements Iterable<any> {}` },
        // The constraint of a type parameter of a function or a class types its values: r.data is any
        { code: `function f<R extends { data: any }>(r: R): number { return r.data }` },
        { code: `function f<R extends { data: any[] }>(r: R): R { return r }` },
        { code: `const f = <F extends (v: string) => any>(f: F) => f('a')` },
        { code: `class A<T extends { a: any }> {}` },
        { code: `let x: string | any` },
        {
            // One more than the count of its entry, and an entry without any left
            code: `export function f(v: any, w: any): void { use(v, w) }`,
            filename: 'src/a/More.ts',
            options: [
                {
                    allow: [
                        { file: 'src/a/More.ts', function: 'f', reason: 'r' },
                        { file: 'src/a/More.ts', function: 'g', reason: 'r' },
                    ],
                },
            ],
            errors: 2,
        },
        {
            // Fewer than the count of its entry
            code: `export function f(v: any): void { use(v) }`,
            filename: 'src/a/Fewer.ts',
            options: [{ allow: [{ file: 'src/a/Fewer.ts', function: 'f', count: 2, reason: 'r' }] }],
        },
    ],
})

run('overload-implementation-unknown', {
    valid: [
        `function f(v: string): string\nfunction f(v: number): number\nfunction f(v: unknown): unknown { return String(v) }`,
        `class A { m(v: string): string\n m(v: unknown): unknown { return v } }`,
        `class A { m(v: string): any\n m(v: unknown): unknown { return v } }`,
        // Not an implementation of overloads
        `function f(v: any): any { return v }`,
        {
            code: `export class A { m(v: string): string\n m(v: any): unknown { return this.n(v) } }`,
            filename: 'src/a/Listed.ts',
            options: [{ allow: [{ file: 'src/a/Listed.ts', function: 'A.m', reason: 'r' }] }],
        },
    ],
    invalid: [
        { code: `function f(v: string): string\nfunction f(v: any): unknown { return v }` },
        { code: `function f(v: string): string\nfunction f(v: unknown): any { return v }` },
        { code: `export function f(v: string): string\nexport function f(v: any[]): unknown { return v }` },
        { code: `class A { m(v: string): string\n m(v: any): unknown { return v } }` },
        { code: `class A { static m(v: string): string\n static m(...v: any[]): unknown { return v } }` },
        { code: `function f(v: string): string\nfunction f(v: Record<string, any>): unknown { return v }` },
    ],
})

run('never-only-as-empty', {
    valid: [
        // The rest of the top type of a function or a constructor in a constraint, a conditional or an alias
        `function f<F extends (...args: never) => unknown>(f: F) {}`,
        `type IsFunction<T> = T extends (...args: never) => unknown ? true : false`,
        `type AnyClass = abstract new (...args: never) => object`,
        // A parameter that takes any constructor: a rest of never[] takes no argument of its own
        `function hidden(root: abstract new (...args: never[]) => object) {}`,
        // A signature that gives never can't be called
        `interface Of { (typeName: never, ...options: never[]): never }`,
        `function fail(_v: never): never { throw new Error() }`,
        // A rest of never[] and a return of never
        `function of(name: string, ...options: never[]): void {}`,
        `function f(v: unknown): never { throw v }`,
    ],
    invalid: [
        { code: `function f(v: never) {}` },
        { code: `const f = (v: never) => v` },
        { code: `class A { m(v: string): string\n m(v: never): unknown { return v } }`, errors: 1 },
        { code: `function f(fn: (fragment: never) => number) {}` },
        { code: `class A { m(fn: (fragment: never) => unknown): unknown { return fn } }` },
        { code: `declare function f(...v: never): void` },
        { code: `let f: (v: never) => void` },
        { code: `interface I { m(v: never): void }` },
        // Only the rest is the top type: one parameter never in an alias or a constraint is not
        { code: `type F = (x: never) => Foo\nfunction g(f: F) {}` },
        { code: `function f<F extends (rule: never) => unknown>(f: F) {}` },
        // never under an alias of the module, an array of never and a tuple with a never
        { code: `type N = never\nfunction f(v: N) {}` },
        { code: `function f(v: never[]) {}` },
        { code: `function f(v: [never]) {}` },
    ],
})

const ALIASES = [
    {
        aliases: [
            { type: 'LogicalValueSourceLike<any, any>', alias: 'LogicalOperand', file: 'src/typeSystem/base.ts', exported: true },
            {
                type: 'SqliteAggregateFunction<any>',
                alias: 'AnySqliteAggregateFunction',
                file: 'src/queryRunners/sqlite/functions/sqliteFunctions.ts',
                exported: false,
            },
        ],
    },
]

run('wildcard-alias', {
    valid: [
        { code: `function f(c: LogicalOperand) {}`, options: ALIASES },
        { code: `function f(c: LogicalValueSourceLike<NSource, any>) {}`, options: ALIASES },
        // The declaration of the alias itself
        { code: `export type LogicalOperand = LogicalValueSourceLike<any, any>`, filename: 'src/typeSystem/base.ts', options: ALIASES },
        // An alias that isn't exported is asked for only in its module
        { code: `let f: SqliteAggregateFunction<any>`, filename: 'src/queryRunners/Other.ts', options: ALIASES },
        // Another type under the same name, and a namespace that isn't imported
        {
            code: `import type { Other as LogicalValueSourceLike } from './o.js'\nlet f: LogicalValueSourceLike<any, any>`,
            filename: 'case-other.ts',
            options: ALIASES,
        },
        { code: `let f: base.LogicalValueSourceLike<any, any>`, filename: 'case-namespace.ts', options: ALIASES },
    ],
    invalid: [
        { code: `function f(c: LogicalValueSourceLike<any, any>) {}`, options: ALIASES },
        { code: `function f(c: LogicalValueSourceLike<any,any>) {}`, filename: 'case-spaces.ts', options: ALIASES },
        { code: `type R<T> = (rule: T) => LogicalValueSourceLike<\n    any,\n    any\n>`, filename: 'case-lines.ts', options: ALIASES },
        {
            code: `type AnySqliteAggregateFunction = SqliteAggregateFunction<any>\nlet f: SqliteAggregateFunction<any>`,
            filename: 'src/queryRunners/sqlite/functions/sqliteFunctions.ts',
            options: ALIASES,
        },
        // Imported under another name, read from a namespace imported, with a comment among the arguments
        { code: `import type { LogicalValueSourceLike as L } from './base.js'\nlet f: L<any, any>`, filename: 'case-renamed.ts', options: ALIASES },
        {
            code: `import type * as base from './base.js'\nlet f: base.LogicalValueSourceLike<any, any>`,
            filename: 'case-imported-namespace.ts',
            options: ALIASES,
        },
        { code: `let f: LogicalValueSourceLike<any, /* x */ any>`, filename: 'case-comment.ts', options: ALIASES },
        { code: `let f: LogicalValueSourceLike<(any), any>`, filename: 'case-parentheses.ts', options: ALIASES },
    ],
})
