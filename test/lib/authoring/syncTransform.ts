// `tests:sync-transform` — turn the asynchronous form of a test into the form of
// the `-sync` cells, where the queries run on SynchronousPromise and `sync()`
// unwraps them (see docs/advanced/running-queries/synchronous-query-runners.md):
//
//   await <p>                                   → sync(<p>)
//   expect(() => <p>)                            → expect(() => sync(<p>))
//   await expect(<p>).rejects.toThrow(<e>)       → expect(() => sync(<p>)).toThrow(<e>)
//   await expect(<p>).resolves.<matcher>(<v>)    → expect(sync(<p>)).<matcher>(<v>)
//
// where <p> is a promise of the connection: in a -sync cell, a SynchronousPromise that
// sync() unwraps. The checker decides it from where the value comes, not from the name of
// a method: a call of a method of the library (src/), unless an argument is an `async`
// function (`transaction(async () => …)` resolves when the native promise of its function
// does); `.then` / `.catch` / `.finally` of such a promise with no `async` function; a call
// of a function of the file that isn't `async` and returns such a promise in every
// `return`; a `const` that holds one. Never: a call of an `async` function, method or IIFE
// of the file (its promise is one of the runtime, which sync() can't unwrap: an
// `expect(() => sync(<it>)).toThrow()` would always pass), a helper of test/lib (the
// `ctx.withRollback(…)` of the cells), `Promise.all` and the other functions of the runtime,
// a parameter.
//
// It also adds `import { sync } from '#ts-sql-query'`. A commented-out test is read by the
// checker uncommented in place, in a copy of the file the program holds instead of the disk,
// and only the edited characters of its lines change: blank lines and markers stay as they are.
// A `.rejects.<matcher>` of a promise of the connection with no synchronous form is a warning,
// and `--check` counts it as pending. `propagate.ts` and `mark.ts` use it on what they write to a
// `-sync` cell. The code is read with the API of TypeScript 7 (test/lib/tsApi.ts).

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { SignatureKind, SymbolFlags } from 'typescript/async'
import type { Symbol as TsSymbol } from 'typescript/async'
import * as ts from 'typescript/ast'

import {
    abs, cellOfFile, isEntryPoint, isSyncCell, lastImportEnd, localName, namedImports, parseSource,
    parseTests, REPO_ROOT, resolveTestFiles, INDENT, type TextEdit,
} from './testFile.js'
import { closeSharedTsApi, openProgramOverTexts, sharedTsApi, type Checker } from '../tsApi.js'

/** The deepest chain of local functions and constants followed to the origin of a promise. */
const MAX_DEPTH = 5
const LIBRARY = (join(REPO_ROOT, 'src') + '/').toLowerCase()
const LINE_PREFIX = INDENT + '// '

type FunctionLike = ts.FunctionDeclaration | ts.MethodDeclaration | ts.ArrowFunction | ts.FunctionExpression

function isFunctionLike(n: ts.Node): n is FunctionLike {
    return ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n) || ts.isArrowFunction(n) || ts.isFunctionExpression(n)
}

function isAsync(n: ts.Node): boolean {
    return (n.getModifiers() ?? []).some(m => m.kind === ts.SyntaxKind.AsyncKeyword)
}

function unparenthesized(e: ts.Expression): ts.Expression {
    while (ts.isParenthesizedExpression(e)) e = e.expression
    return e
}

/** The function a declaration gives (`function f`, `const f = () => …`, `{ f() {} }`, `{ f: () => … }`). */
function functionOfDeclaration(d: ts.Node): FunctionLike | undefined {
    if (isFunctionLike(d)) return d
    if ((ts.isVariableDeclaration(d) || ts.isPropertyAssignment(d)) && d.initializer) {
        const init = unparenthesized(d.initializer)
        if (isFunctionLike(init)) return init
    }
    return undefined
}

/** The expressions of the `return`s of a function body (not of the functions nested in it), and whether a `return` has none. */
function returnedExpressions(body: ts.Node): { values: ts.Expression[], bare: boolean } {
    const values: ts.Expression[] = []
    let bare = false
    const visit = (n: ts.Node): void => {
        if (isFunctionLike(n)) return
        if (ts.isReturnStatement(n)) { if (n.expression) values.push(n.expression); else bare = true }
        n.forEachChild(visit)
    }
    body.forEachChild(visit)
    return { values, bare }
}

/** What a call works on: `connection` of `connection.selectFrom(t).where(c).executeSelectMany()`, `ctx.conn` of `ctx.conn.commit()`. */
function receiverOf(call: ts.CallExpression, sf: ts.SourceFile): string | undefined {
    let e: ts.Expression = unparenthesized(call.expression)
    if (!ts.isPropertyAccessExpression(e)) return undefined
    e = e.expression
    for (;;) {
        e = unparenthesized(e)
        if (ts.isCallExpression(e) && ts.isPropertyAccessExpression(unparenthesized(e.expression))) e = (unparenthesized(e.expression) as ts.PropertyAccessExpression).expression
        else break
    }
    return e.getText(sf)
}

/** The function of the test (the callback of `test(…)` inside the `describe`), or of a helper of the file, around `n`. */
function scopeOf(n: ts.Node): ts.Node {
    const functions: ts.Node[] = []
    for (let p: ts.Node | undefined = n.parent; p; p = p.parent) if (isFunctionLike(p)) functions.push(p)
    const outermost = functions[functions.length - 1]
    if (!outermost) return n.getSourceFile()
    const call = outermost.parent
    const inDescribe = ts.isCallExpression(call) && ts.isIdentifier(call.expression) && call.expression.text === 'describe'
    return inDescribe ? functions[functions.length - 2] ?? outermost : outermost
}

/** Where the values of a file come from, asked to the checker of a program that holds it. */
class Origins {
    private readonly symbols = new Map<ts.Node, Promise<TsSymbol | undefined>>()
    private readonly waits = new Map<ts.Node, Map<string, Promise<boolean>>>()
    constructor(private readonly checker: Checker, private readonly file: string) {}

    private symbolOf(n: ts.Node): Promise<TsSymbol | undefined> {
        let p = this.symbols.get(n)
        if (!p) {
            p = this.checker.getSymbolAtLocation(n).then(s => s && (s.flags & SymbolFlags.Alias) ? this.checker.getAliasedSymbol(s).catch(() => s) : s)
            this.symbols.set(n, p)
        }
        return p
    }

    private async declarationsOf(n: ts.Node): Promise<{ library: boolean, local: ts.Node[] }> {
        const symbol = await this.symbolOf(n)
        if (!symbol) return { library: false, local: [] }
        const library = symbol.declarations.some(d => d.path.toLowerCase().startsWith(LIBRARY))
        const local: ts.Node[] = []
        for (const d of symbol.declarations) {
            if (d.path.toLowerCase() !== this.file) continue
            const node = await d.resolve()
            if (node) local.push(node)
        }
        return { library, local }
    }

    /** Whether a call of `fn` gives a promise of the connection. */
    private async returnsConnectionPromise(fn: FunctionLike, depth: number): Promise<boolean> {
        if (isAsync(fn) || !fn.body) return false
        if (!ts.isBlock(fn.body)) return this.isConnectionPromise(fn.body, depth + 1)
        const returned = returnedExpressions(fn.body)
        if (returned.bare || !returned.values.length) return false
        const all = await Promise.all(returned.values.map(r => this.isConnectionPromise(r, depth + 1)))
        return all.every(Boolean)
    }

    private async isPromiseType(e: ts.Expression): Promise<boolean> {
        const symbol = await (await this.checker.getTypeAtLocation(e)).getSymbol()
        return symbol?.name === 'Promise'
    }

    /** Whether a function given to a call keeps its promise synchronous: not `async`, and each value it
     *  returns is a promise of the connection or no promise at all. */
    private async keepsItSynchronous(fn: FunctionLike, depth: number): Promise<boolean> {
        if (isAsync(fn)) return false
        if (!fn.body) return true
        const values = ts.isBlock(fn.body) ? returnedExpressions(fn.body).values : [fn.body]
        for (const v of values) {
            if (await this.isPromiseType(v) && !await this.isConnectionPromise(v, depth + 1)) return false
        }
        return true
    }

    /** Whether the functions a call receives keep its promise synchronous: one written there or a function
     *  of the file, followed; another one (a parameter, an import) can't be known, so it doesn't. */
    private async argumentsKeepItSynchronous(call: ts.CallExpression, depth: number): Promise<boolean> {
        for (const raw of call.arguments) {
            const a = unparenthesized(raw)
            if (isFunctionLike(a)) {
                if (!await this.keepsItSynchronous(a, depth)) return false
                continue
            }
            if (!ts.isIdentifier(a) && !ts.isPropertyAccessExpression(a)) continue
            const signatures = await this.checker.getSignaturesOfType(await this.checker.getTypeAtLocation(a), SignatureKind.Call)
            if (!signatures.length) continue
            const local = ts.isIdentifier(a) ? (await this.declarationsOf(a)).local : []
            const fn = local.length === 1 ? functionOfDeclaration(local[0]!) : undefined
            if (!fn || !await this.keepsItSynchronous(fn, depth)) return false
        }
        return true
    }

    /** Whether, in the test (or helper) around `call`, the same receiver is given an `async` function
     *  (`conn.executeBeforeNextCommit(async () => …)`): its next commit waits for it. */
    private receiverWaitsForTheRuntime(call: ts.CallExpression): Promise<boolean> {
        const sf = call.getSourceFile()
        const receiver = receiverOf(call, sf)
        if (receiver === undefined) return Promise.resolve(false)
        const scope = scopeOf(call)
        let byReceiver = this.waits.get(scope)
        if (!byReceiver) { byReceiver = new Map(); this.waits.set(scope, byReceiver) }
        let p = byReceiver.get(receiver)
        if (!p) { p = this.someCallGivesAFunctionThatWaits(scope, receiver, sf); byReceiver.set(receiver, p) }
        return p
    }

    // Only an `async` function written there or declared in the file is looked at: a call of the library given
    // a function from elsewhere is rare in a test, asking the type of every argument of every query is slow,
    // and following what a function returns would come back here.
    private async someCallGivesAFunctionThatWaits(scope: ts.Node, receiver: string, sf: ts.SourceFile): Promise<boolean> {
        const others: ts.CallExpression[] = []
        const visit = (n: ts.Node): void => {
            if (ts.isCallExpression(n) && n.arguments.some(a => isFunctionLike(unparenthesized(a)) || ts.isIdentifier(unparenthesized(a)))
                && receiverOf(n, sf) === receiver) others.push(n)
            n.forEachChild(visit)
        }
        visit(scope)
        for (const other of others) {
            const functions: FunctionLike[] = []
            for (const raw of other.arguments) {
                const a = unparenthesized(raw)
                if (isFunctionLike(a)) functions.push(a)
                else if (ts.isIdentifier(a)) {
                    const { local } = await this.declarationsOf(a)
                    const fn = local.length === 1 ? functionOfDeclaration(local[0]!) : undefined
                    if (fn) functions.push(fn)
                }
            }
            if (!functions.length) continue
            const callee = unparenthesized(other.expression)
            if (!ts.isPropertyAccessExpression(callee) || !(await this.declarationsOf(callee.name)).library) continue
            if (functions.some(isAsync)) return true
        }
        return false
    }

    /** Whether `sync` at `n` names something of the file other than the import of `sync()` (a variable, a parameter). */
    async syncIsShadowed(n: ts.Node): Promise<boolean> {
        const symbol = await this.checker.resolveName('sync', SymbolFlags.Value, n)
        if (!symbol) return false
        return symbol.declarations.some(d => d.path.toLowerCase() === this.file && d.kind !== ts.SyntaxKind.ImportSpecifier)
    }

    /** Whether `e` is a promise of the connection, by its type a `Promise` (what `sync()` takes) and by its origin. */
    async isConnectionPromiseValue(e: ts.Expression): Promise<boolean> {
        const symbol = await (await this.checker.getTypeAtLocation(e)).getSymbol()
        return symbol?.name === 'Promise' && this.isConnectionPromise(e)
    }

    /** Whether the value of `e` comes from the connection: in a -sync cell, a SynchronousPromise. */
    private async isConnectionPromise(e: ts.Expression, depth = 0): Promise<boolean> {
        if (depth > MAX_DEPTH) return false
        e = unparenthesized(e)
        if (ts.isIdentifier(e)) {
            const { local } = await this.declarationsOf(e)
            const d = local[0]
            return local.length === 1 && d !== undefined && ts.isVariableDeclaration(d) && !!d.initializer
                && (d.parent.flags & ts.NodeFlags.Const) !== 0 && this.isConnectionPromise(d.initializer, depth + 1)
        }
        if (!ts.isCallExpression(e)) return false
        const callee = unparenthesized(e.expression)
        if (isFunctionLike(callee)) return this.returnsConnectionPromise(callee, depth)
        if (ts.isPropertyAccessExpression(callee) && ['then', 'catch', 'finally'].includes(callee.name.text)
            && await this.isConnectionPromise(callee.expression, depth + 1)) return this.argumentsKeepItSynchronous(e, depth)
        const name = ts.isPropertyAccessExpression(callee) ? callee.name : ts.isIdentifier(callee) ? callee : undefined
        if (!name) return false
        const { library, local } = await this.declarationsOf(name)
        if (library) return await this.argumentsKeepItSynchronous(e, depth) && !await this.receiverWaitsForTheRuntime(e)
        if (local.length !== 1) return false
        const fn = functionOfDeclaration(local[0]!)
        return !!fn && this.returnsConnectionPromise(fn, depth)
    }
}

/** `expect(<n>)`: the function an expectation of a synchronous throw calls. */
function isExpectArgument(n: ts.Node): boolean {
    const call = n.parent
    return ts.isCallExpression(call) && ts.isIdentifier(call.expression) && call.expression.text === 'expect' && call.arguments[0] === n
}

/** `expect(<p>).rejects|resolves.<matcher>(…)` → its parts. */
function promiseExpectation(n: ts.Expression): { promise: ts.Expression, expectCall: ts.CallExpression, modifier: ts.PropertyAccessExpression, matcher: string, args: readonly ts.Expression[] } | undefined {
    if (!ts.isCallExpression(n) || !ts.isPropertyAccessExpression(n.expression)) return undefined
    const mid = n.expression.expression
    if (!ts.isPropertyAccessExpression(mid) || (mid.name.text !== 'rejects' && mid.name.text !== 'resolves')) return undefined
    const exp = mid.expression
    if (!ts.isCallExpression(exp) || !ts.isIdentifier(exp.expression) || exp.expression.text !== 'expect' || exp.arguments.length !== 1) return undefined
    return { promise: exp.arguments[0]!, expectCall: exp, modifier: mid, matcher: n.expression.name.text, args: n.arguments }
}

export interface SyncResult {
    text: string
    /** How many expressions were rewritten. */
    rewrites: number
    /** What has no synchronous form and must be rewritten by hand: `--check` counts it as pending. */
    warnings: string[]
}

/** Each rewrite is a group of edits, applied together. */
interface Found { rewrites: TextEdit[][], warnings: { at: number, message: string }[] }

/** The rewrites of the live code of a source file of a program. */
async function findRewrites(sf: ts.SourceFile, origins: Origins): Promise<Found> {
    const candidates: { value: ts.Expression, edits: () => TextEdit[] | string }[] = []
    const at = (n: ts.Node): number => n.getStart(sf)
    const wrap = (value: ts.Expression, open = 'sync('): TextEdit[] =>
        [{ start: at(value), end: at(value), text: open }, { start: value.end, end: value.end, text: ')' }]
    const visit = (n: ts.Node): void => {
        if (ts.isAwaitExpression(n)) {
            const pe = promiseExpectation(n.expression)
            if (pe) {
                candidates.push({ value: pe.promise, edits: () => {
                    const awaitKeyword = { start: at(n), end: at(pe.expectCall), text: '' }
                    const modifier = { start: pe.expectCall.end, end: pe.modifier.end, text: '' }
                    if (pe.modifier.name.text === 'resolves') return [awaitKeyword, modifier, ...wrap(pe.promise)]
                    if (pe.matcher === 'toThrow' || pe.matcher === 'toThrowError') return [awaitKeyword, modifier, ...wrap(pe.promise, '() => sync(')]
                    return `\`.rejects.${pe.matcher}\` of a promise of the connection has no synchronous form: rewrite it by hand`
                } })
                visit(pe.promise)
                for (const arg of pe.args) visit(arg)
                return
            }
            const value = n.expression
            candidates.push({ value, edits: () => ts.isParenthesizedExpression(value)
                ? [{ start: at(n), end: at(value), text: 'sync' }]
                : [{ start: at(n), end: at(value), text: 'sync(' }, { start: value.end, end: value.end, text: ')' }] })
        } else if (ts.isArrowFunction(n) && !ts.isBlock(n.body) && isExpectArgument(n)) {
            const body = n.body
            candidates.push({ value: body, edits: () => wrap(body) })
        }
        n.forEachChild(visit)
    }
    visit(sf)
    const decided = await Promise.all(candidates.map(c => origins.isConnectionPromiseValue(c.value)))
    const found: Found = { rewrites: [], warnings: [] }
    for (let i = 0; i < candidates.length; i++) {
        if (!decided[i]) continue
        const value = candidates[i]!.value
        const edits = await origins.syncIsShadowed(value)
            ? '`sync` is a name of the file here (a variable, a parameter), not the function: rename it, then run the tool again'
            : candidates[i]!.edits()
        if (typeof edits === 'string') found.warnings.push({ at: at(value), message: edits })
        else found.rewrites.push(edits)
    }
    return found
}

/** Apply non-overlapping edits (any order). */
function applyEdits(text: string, edits: readonly TextEdit[]): string {
    const sorted = [...edits].sort((a, b) => b.start - a.start || b.end - a.end)
    for (const e of sorted) text = text.slice(0, e.start) + e.text + text.slice(e.end)
    return text
}

function lineStarts(text: string): number[] {
    const out = [0]
    for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) out.push(i + 1)
    return out
}

function lineOf(starts: readonly number[], offset: number): number {
    let lo = 0, hi = starts.length - 1
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid]! <= offset) lo = mid; else hi = mid - 1 }
    return lo
}

/**
 * The file with its commented-out tests uncommented in place, line for line: a `/* … *\/` block loses
 * its `/*` and `*\/` lines (left blank), a test of `//` lines loses the prefix of each line.
 * `shift[line]` is how many characters of the original line come before the text of the probe line,
 * for the lines of a commented-out test; undefined for the others.
 */
function probeOf(text: string): { text: string, shift: (number | undefined)[] } | undefined {
    const tests = parseTests(text).filter(t => t.form !== 'live')
    if (!tests.length) return undefined
    const ls = text.split('\n')
    const shift: (number | undefined)[] = []
    for (const t of tests) {
        if (t.form === 'block') {
            for (let k = t.start; k < t.end; k++) {
                if (ls[k] === INDENT + '/*' || ls[k] === INDENT + '*/') { ls[k] = ''; continue }
                if (k >= t.start + t.pre.length) shift[k] = 0
            }
        } else {
            for (let k = t.end - t.inner.length; k < t.end; k++) {
                const line = ls[k]!
                if (line.startsWith(LINE_PREFIX)) { ls[k] = line.slice(LINE_PREFIX.length); shift[k] = LINE_PREFIX.length }
                else if (line === INDENT + '//') ls[k] = ''
            }
        }
    }
    return { text: ls.join('\n'), shift }
}

/** The path of the copy of a file with its commented-out tests uncommented, in the program only. */
function probePath(file: string): string {
    return join(dirname(file), '.sync-probe.' + file.split('/').pop()!)
}

/** Rewrite whole cell files (`rel`: their repository-relative path, which decides how their imports resolve). */
export async function syncTexts(entries: readonly { rel: string, text: string }[]): Promise<SyncResult[]> {
    const api = await sharedTsApi()
    const files = entries.map(e => abs(e.rel))
    const probes = entries.map(e => probeOf(e.text))
    const texts = new Map<string, string>()
    const roots: string[] = []
    for (let i = 0; i < entries.length; i++) {
        texts.set(files[i]!, entries[i]!.text)
        roots.push(files[i]!)
        const probe = probes[i]
        if (probe) { texts.set(probePath(files[i]!), probe.text); roots.push(probePath(files[i]!)) }
    }
    const { program, checker, dispose } = await openProgramOverTexts(api, abs('test/tsconfig.json'), roots, texts)
    try {
        return await Promise.all(entries.map(async (entry, i) => {
            const file = files[i]!
            const sf = await program.getSourceFile(file)
            if (!sf) throw new Error(`the program has no ${entry.rel}`)
            const live = await findRewrites(sf, new Origins(checker, file.toLowerCase()))
            const rewrites = [...live.rewrites]
            const starts = lineStarts(entry.text)
            const warnings = live.warnings.map(w => `line ${lineOf(starts, w.at) + 1}: ${w.message}`)
            const probe = probes[i]
            if (probe) {
                const probeFile = probePath(file)
                const psf = await program.getSourceFile(probeFile)
                if (!psf) throw new Error(`the program has no copy of ${entry.rel}`)
                const inComments = await findRewrites(psf, new Origins(checker, probeFile.toLowerCase()))
                const probeStarts = lineStarts(probe.text)
                const toOriginal = (offset: number): number | undefined => {
                    const line = lineOf(probeStarts, offset)
                    const shift = probe.shift[line]
                    return shift === undefined ? undefined : starts[line]! + shift + offset - probeStarts[line]!
                }
                // Only what lies in a commented-out test: the live code is read in the file itself.
                for (const group of inComments.rewrites) {
                    const mapped: TextEdit[] = []
                    for (const e of group) {
                        const start = toOriginal(e.start), end = toOriginal(e.end)
                        if (start === undefined || end === undefined) break
                        mapped.push({ start, end, text: e.text })
                    }
                    if (mapped.length === group.length) rewrites.push(mapped)
                }
                for (const w of inComments.warnings) {
                    const o = toOriginal(w.at)
                    if (o !== undefined) warnings.push(`line ${lineOf(starts, o) + 1} (commented-out test): ${w.message}`)
                }
            }
            const text = await ensureSyncImport(applyEdits(entry.text, rewrites.flat()))
            return { text, rewrites: rewrites.length, warnings }
        }))
    } finally {
        await dispose()
    }
}

/** Rewrite a whole cell file. */
export async function syncFile(text: string, rel: string): Promise<SyncResult> {
    return (await syncTexts([{ rel, text }]))[0]!
}

/** The import of `sync`, through the alias of the package.json `imports`. */
export const SYNC_IMPORT_LINE = "import { sync } from '#ts-sql-query'"

/** Whether the live code calls `sync(…)` (a variable named `sync` isn't a call of it). */
async function callsSync(text: string): Promise<boolean> {
    const sf = await parseSource(text)
    let found = false
    const visit = (n: ts.Node): void => {
        if (found) return
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'sync') { found = true; return }
        n.forEachChild(visit)
    }
    visit(sf)
    return found
}

/** Add the import of `sync` when the live code calls it and nothing imports it. */
export async function ensureSyncImport(text: string): Promise<string> {
    if (!(await callsSync(text))) return text
    if ((await namedImports(text)).some(d => d.elements.some(e => localName(e) === 'sync'))) return text
    const at = await lastImportEnd(text)
    return at ? text.slice(0, at) + '\n' + SYNC_IMPORT_LINE + text.slice(at) : SYNC_IMPORT_LINE + '\n' + text
}

const HELP = `Usage:
  tests:sync-transform <file|folder|coord>… [--dry-run] [--any-cell]
  tests:sync-transform --check [<file|folder|coord>…]

Rewrite test files of the \`-sync\` cells (sqlite/*/<connector>-sync) from the
asynchronous form to the synchronous one, where <p> is a promise of the
connection (a SynchronousPromise in a -sync cell):

  await <p>                                 → sync(<p>)
  await (<p>)                               → sync(<p>)
  expect(() => <p>)                         → expect(() => sync(<p>))
  await expect(<p>).rejects.toThrow(e)      → expect(() => sync(<p>)).toThrow(e)
  await expect(<p>).resolves.toEqual(v)     → expect(sync(<p>)).toEqual(v)

and add \`import { sync } from '#ts-sql-query'\` when it is used. The checker
decides what a promise of the connection is, from where the value comes: a call
of a method of the library (a query, beginTransaction, commit, rollback,
transaction(() => …)), its .then/.catch/.finally, a function of the file that
isn't async and returns one, a const that holds one. Never rewritten: an await
of a call of an async function, method or IIFE of the file, of
\`ctx.withRollback(...)\` and the other helpers of test/lib, of
\`transaction(async () => …)\`, of Promise.all and the other functions of the
runtime, of a parameter: their promise isn't one sync() can unwrap.

The bodies of commented-out tests are rewritten too, read by the checker as if
they were live; only the characters of the rewrite change. Running it twice
changes nothing the second time. \`tests:propagate\` and \`tests:mark --unmark\`
already do this for what they write into a -sync cell.

Arguments: a file, a folder (its *.test.ts), or a coord
<db>/<version>/<connector>[/<file>] with * and {a,b} (a file segment without
.ts gets .test.ts), e.g. 'sqlite/*/*-sync/docs.select'.

  --dry-run    print what would change, write nothing
  --check      write nothing and exit 1 when a file of a -sync cell would change
               (an \`await\` copied from an asynchronous cell, which passes there
               without running the query synchronously) or has a warning; without
               arguments, every -sync cell. \`tests:audit\` runs it.
  --any-cell   also rewrite files outside a -sync cell (skipped by default)

A warning, which --check counts as pending: \`.rejects.<matcher>\` other than
toThrow / toThrowError of a promise of the connection, which has no synchronous
form: rewrite it by hand.
`

/** The files of every -sync cell. */
export const ALL_SYNC_CELLS = 'sqlite/*/*-sync'

/** What is pending in the text of a -sync cell file: rewrites, and warnings (each one counts as one). 0: it is in the synchronous form. */
export async function pendingRewritesOf(text: string, rel: string): Promise<number> {
    const r = await syncFile(text, rel)
    return (r.text === text ? 0 : Math.max(r.rewrites, 1)) + r.warnings.length
}

/** The rewrites of `files`, a program per cell at a time (each holds only the files of its cell given here). */
async function syncFilesOnDisk(files: readonly string[], each: (rel: string, text: string, r: SyncResult) => void): Promise<void> {
    const byCell = new Map<string, string[]>()
    for (const rel of files) {
        const key = cellOfFile(rel)?.dir ?? dirname(rel)
        const list = byCell.get(key) ?? []
        if (!list.length) byCell.set(key, list)
        list.push(rel)
    }
    for (const list of byCell.values()) {
        const texts = list.map(rel => readFileSync(abs(rel), 'utf8'))
        const results = await syncTexts(list.map((rel, i) => ({ rel, text: texts[i]! })))
        for (let i = 0; i < list.length; i++) each(list[i]!, texts[i]!, results[i]!)
    }
}

/** The files of `files` in a -sync cell whose text the rewrite would change, or with a warning. */
export async function pendingSyncRewrites(files: readonly string[]): Promise<{ file: string, rewrites: number, warnings: string[] }[]> {
    const out: { file: string, rewrites: number, warnings: string[] }[] = []
    const inSyncCells = files.filter(rel => { const cell = cellOfFile(rel); return !!cell && isSyncCell(cell) })
    await syncFilesOnDisk(inSyncCells, (file, text, r) => {
        const rewrites = r.text === text ? 0 : Math.max(r.rewrites, 1)
        if (rewrites || r.warnings.length) out.push({ file, rewrites, warnings: r.warnings })
    })
    return out
}

async function main(argv: readonly string[]): Promise<number> {
    if (argv.includes('-h') || argv.includes('--help') || argv.length === 0) { process.stdout.write(HELP); return argv.length ? 0 : 2 }
    const dryRun = argv.includes('--dry-run')
    const check = argv.includes('--check')
    const anyCell = argv.includes('--any-cell')
    const unknown = argv.filter(a => a.startsWith('--') && a !== '--dry-run' && a !== '--any-cell' && a !== '--check')
    if (unknown.length) { console.error('unknown option ' + unknown.join(' ')); return 2 }
    const targets = argv.filter(a => !a.startsWith('--'))
    if (check) {
        const files = resolveTestFiles(targets.length ? targets : [ALL_SYNC_CELLS])
        const pending = await pendingSyncRewrites(files)
        for (const p of pending) {
            console.log(`pending ${p.file} (${p.rewrites} rewrites, ${p.warnings.length} warnings)`)
            for (const w of p.warnings) console.log(`  warning: ${w}`)
        }
        console.log(pending.length
            ? `${pending.length} file(s) of the -sync cells keep the asynchronous form or have a warning; rewrite them with tests:sync-transform <file>, or by hand`
            : `${files.length} files, none keeps the asynchronous form`)
        return pending.length ? 1 : 0
    }
    if (!targets.length) { process.stdout.write(HELP); return 2 }
    const all = resolveTestFiles(targets)
    const files = all.filter(rel => { const cell = cellOfFile(rel); return anyCell || (!!cell && isSyncCell(cell)) })
    let changed = 0, rewrites = 0, warnings = 0
    await syncFilesOnDisk(files, (rel, text, r) => {
        for (const w of r.warnings) console.log(`warning ${rel}: ${w}`)
        warnings += r.warnings.length
        if (r.text === text) return
        changed++
        rewrites += r.rewrites
        console.log(`${dryRun ? 'would change' : 'changed'} ${rel} (${r.rewrites} rewrites)`)
        if (!dryRun) writeFileSync(abs(rel), r.text)
    })
    const skipped = all.length - files.length
    console.log(`${all.length} files, ${changed} ${dryRun ? 'to change' : 'changed'}, ${rewrites} rewrites, ${warnings} warnings${skipped ? `, ${skipped} skipped (not in a -sync cell; --any-cell to include them)` : ''}`)
    return 0
}

if (isEntryPoint(import.meta.url, import.meta.main)) process.exit(await main(process.argv.slice(2)).finally(closeSharedTsApi))
