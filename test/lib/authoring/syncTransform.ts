// `tests:sync-transform` — turn the asynchronous form of a test into the form of
// the `-sync` cells, where the queries run on SynchronousPromise and `sync()`
// unwraps them (see docs/advanced/running-queries/synchronous-query-runners.md):
//
//   await <p>                                   → sync(<p>)
//   expect(() => <p>)                            → expect(() => sync(<p>))
//   await expect(<p>).rejects.toThrow(<e>)       → expect(() => sync(<p>)).toThrow(<e>)
//   await expect(<p>).resolves.<matcher>(<v>)    → expect(sync(<p>)).<matcher>(<v>)
//   await <c>.transaction(async () => { await <p> }) → sync(<c>.transaction(() => { sync(<p>) }))
//
// where <p> is a promise of the connection: in a -sync cell, a SynchronousPromise that
// sync() unwraps. The checker decides it from where the value comes, not from the name of
// a method: a call of a method of the library (src/), unless an argument is an `async`
// function; the one of a `transaction(async () => …)` whose every `await` is of such a promise
// loses its `async` (otherwise the transaction resolves when the native promise of its function
// does, and stays); `.then` / `.catch` / `.finally` of such a promise with no `async` function; a call
// of a function of the file that isn't `async` and returns such a promise in every
// `return`; a `const` that holds one; any of them written `(p)`, `p as T`, `p satisfies T`
// or `p!`. `await (c ? p : q)` as a statement is `sync(c ? p : q)` when each value is such a
// promise and all have one type (sync() takes no union of promises of different types); otherwise
// each promise goes to sync() (`c ? sync(p) : sync(q)`, `c ? sync(p) : undefined`). Never: a call of an `async`
// function, method or IIFE of the file (its promise is one of the runtime, which sync()
// can't unwrap: an `expect(() => sync(<it>)).toThrow()` would always pass), a helper of
// test/lib (the `ctx.withRollback(…)` of the cells), `Promise.all` and the other functions
// of the runtime, a parameter; nor the `commit()` / `rollback()` of a connection after an
// `async` function given to `executeBeforeNextCommit`, `executeAfterNextCommit` or
// `executeAfterNextRollback`, nor a `transaction(fn)` whose `fn` gives one: they wait for it.
// The connection is known by its symbol (`const connection = ctx.conn` is `ctx.conn`).
//
// It also adds `import { sync } from '#ts-sql-query'`. A commented-out test is read by the
// checker uncommented in place, in a copy of the file the program holds instead of the disk,
// and only the edited characters of its lines change: blank lines and markers stay as they are.
// A `.rejects.<matcher>` of a promise of the connection with no synchronous form is a warning,
// and so is an `await` of a value that holds one sync() can't take as it is written (in a
// `let`, in `Promise.all([…])`, before a `.then` of an `async` function): `--check` counts
// them as pending. What it doesn't see: a hook of a commit registered inside a helper, or a
// connection held in a `let` that the hook and the commit or the rollback name apart (`let c =
// ctx.conn`, the hook on `ctx.conn`, `c.commit()`): the commit is rewritten to sync() and fails
// loudly when it runs; and two contexts of the same type share one symbol (`ctx.conn` of two
// connections), which can leave one `await` too many, harmless. `propagate.ts` and `mark.ts`
// use it on what they write to a `-sync` cell. The code is read with the API of TypeScript 7
// (test/lib/tsApi.ts).

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { SignatureKind, SymbolFlags } from 'typescript/async'
import type { Symbol as TsSymbol } from 'typescript/async'
import * as ts from 'typescript/ast'

import {
    abs,
    cellOfFile,
    formatFiles,
    isEntryPoint,
    isSyncCell,
    lastImportEnd,
    localName,
    namedImports,
    parseSource,
    parseTests,
    REPO_ROOT,
    resolveTestFiles,
    INDENT,
    type TextEdit,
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
    return (n.getModifiers() ?? []).some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)
}

function unparenthesized(e: ts.Expression): ts.Expression {
    while (ts.isParenthesizedExpression(e)) e = e.expression
    return e
}

/** The value of `e` without what changes only its type or its grouping: `(p)`, `p as T`, `p satisfies T`, `p!`. */
function transparent(e: ts.Expression): ts.Expression {
    while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isNonNullExpression(e)) e = e.expression
    return e
}

/** The values a conditional can give, through nested conditionals: `c ? p : d ? q : r` → p, q, r. */
function leavesOf(e: ts.Expression, out: ts.Expression[] = []): ts.Expression[] {
    const t = transparent(e)
    if (ts.isConditionalExpression(t)) {
        leavesOf(t.whenTrue, out)
        leavesOf(t.whenFalse, out)
    } else out.push(e)
    return out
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
function returnedExpressions(body: ts.Node): { values: ts.Expression[]; bare: boolean } {
    const values: ts.Expression[] = []
    let bare = false
    const visit = (n: ts.Node): void => {
        if (isFunctionLike(n)) return
        if (ts.isReturnStatement(n)) {
            if (n.expression) values.push(n.expression)
            else bare = true
        }
        n.forEachChild(visit)
    }
    body.forEachChild(visit)
    return { values, bare }
}

/** The expressions awaited by a function (not by the functions nested in it); undefined for a `for await`. */
function awaitedExpressions(body: ts.Node | undefined): (ts.Expression | undefined)[] {
    const out: (ts.Expression | undefined)[] = []
    const visit = (n: ts.Node): void => {
        if (isFunctionLike(n)) return
        if (ts.isAwaitExpression(n)) out.push(n.expression)
        if (ts.isForOfStatement(n) && n.awaitModifier) out.push(undefined)
        n.forEachChild(visit)
    }
    if (body) visit(body)
    return out
}

/** Whether a function is written in the call of a method `transaction`. */
function isFunctionOfATransaction(fn: ts.Node): boolean {
    const call = fn.parent
    if (!ts.isCallExpression(call) || call.arguments[0] !== fn) return false
    const callee = unparenthesized(call.expression)
    return ts.isPropertyAccessExpression(callee) && callee.name.text === 'transaction'
}

/** The function of the test (the callback of `test(…)` inside the `describe`), or of a helper of the file, around `n`. */
function scopeOf(n: ts.Node): ts.Node {
    const functions: ts.Node[] = []
    for (let p: ts.Node | undefined = n.parent; p; p = p.parent) if (isFunctionLike(p)) functions.push(p)
    const outermost = functions[functions.length - 1]
    if (!outermost) return n.getSourceFile()
    const call = outermost.parent
    const inDescribe = ts.isCallExpression(call) && ts.isIdentifier(call.expression) && call.expression.text === 'describe'
    return inDescribe ? (functions[functions.length - 2] ?? outermost) : outermost
}

/** The methods of the connection that take a function to run before or after the end of the transaction, and
 *  the end each one waits for: `commit()` waits for an `async` function of the first two, `rollback()` for one
 *  of the last; `transaction(fn)` for one given inside `fn`. */
const HOOKS: ReadonlyMap<string, 'commit' | 'rollback'> = new Map([
    ['executeBeforeNextCommit', 'commit'],
    ['executeAfterNextCommit', 'commit'],
    ['executeAfterNextRollback', 'rollback'],
])

/** A function given to a hook, in the test around it: on which connection, where, and whether it waits for the runtime. */
interface Hook {
    receiver: string
    at: number
    end: 'commit' | 'rollback'
    waits: boolean
}
/** A commit, a rollback or a transaction of a connection, in the test around it. */
interface End {
    receiver: string
    at: number
}

/** Where the values of a file come from, asked to the checker of a program that holds it. */
class Origins {
    private readonly symbols = new Map<ts.Node, Promise<TsSymbol | undefined>>()
    private readonly hooks = new Map<ts.Node, Promise<{ hooks: Hook[]; ends: End[] }>>()
    constructor(
        private readonly checker: Checker,
        private readonly file: string,
    ) {}

    private symbolOf(n: ts.Node): Promise<TsSymbol | undefined> {
        let p = this.symbols.get(n)
        if (!p) {
            p = this.checker.getSymbolAtLocation(n).then((s) => (s && s.flags & SymbolFlags.Alias ? this.checker.getAliasedSymbol(s).catch(() => s) : s))
            this.symbols.set(n, p)
        }
        return p
    }

    private async declarationsOf(n: ts.Node): Promise<{ library: boolean; local: ts.Node[] }> {
        const symbol = await this.symbolOf(n)
        if (!symbol) return { library: false, local: [] }
        const library = symbol.declarations.some((d) => d.path.toLowerCase().startsWith(LIBRARY))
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
        const all = await Promise.all(returned.values.map((r) => this.isConnectionPromise(r, depth + 1)))
        return all.every(Boolean)
    }

    private async isPromiseType(e: ts.Expression): Promise<boolean> {
        const symbol = await (await this.checker.getTypeAtLocation(e)).getSymbol()
        return symbol?.name === 'Promise'
    }

    /** Whether an `async` function written in a call of `transaction` can go without its `async`: everything it
     *  awaits is a promise of the connection, so that each `await` becomes a `sync()`. */
    private async awaitsOnlyTheConnection(fn: FunctionLike, depth: number): Promise<boolean> {
        if (!isFunctionOfATransaction(fn) || fn.type || depth > MAX_DEPTH) return false
        for (const value of awaitedExpressions(fn.body)) {
            if (!value || !(await this.isPromiseType(value)) || !(await this.isConnectionPromise(value, depth + 1))) return false
        }
        return true
    }

    /** Whether the `async` of the function written in a call of the library's `transaction` is removed. */
    async losesItsAsync(call: ts.CallExpression, fn: FunctionLike): Promise<boolean> {
        const callee = unparenthesized(call.expression) as ts.PropertyAccessExpression
        return (await this.declarationsOf(callee.name)).library && (await this.keepsItSynchronous(fn, 0)) && !(await this.waitsForAHook(call, callee.name.text))
    }

    /** Whether a function given to a call keeps its promise synchronous: not `async`, and each value it
     *  returns is a promise of the connection or no promise at all. */
    private async keepsItSynchronous(fn: FunctionLike, depth: number): Promise<boolean> {
        if (isAsync(fn) && !(await this.awaitsOnlyTheConnection(fn, depth))) return false
        if (!fn.body) return true
        const values = ts.isBlock(fn.body) ? returnedExpressions(fn.body).values : [fn.body]
        for (const v of values) {
            if ((await this.isPromiseType(v)) && !(await this.isConnectionPromise(v, depth + 1))) return false
        }
        return true
    }

    /** Whether the functions a call receives keep its promise synchronous: one written there or a function
     *  of the file, followed; another one (a parameter, an import) can't be known, so it doesn't. */
    private async argumentsKeepItSynchronous(call: ts.CallExpression, depth: number): Promise<boolean> {
        for (const raw of call.arguments) {
            const a = unparenthesized(raw)
            if (isFunctionLike(a)) {
                if (!(await this.keepsItSynchronous(a, depth))) return false
                continue
            }
            if (!ts.isIdentifier(a) && !ts.isPropertyAccessExpression(a)) continue
            const signatures = await this.checker.getSignaturesOfType(await this.checker.getTypeAtLocation(a), SignatureKind.Call)
            if (!signatures.length) continue
            const local = ts.isIdentifier(a) ? (await this.declarationsOf(a)).local : []
            const fn = local.length === 1 ? functionOfDeclaration(local[0]!) : undefined
            if (!fn || !(await this.keepsItSynchronous(fn, depth))) return false
        }
        return true
    }

    /** The connection a call works on, by its symbol: `connection` of `const connection = ctx.conn` and
     *  `ctx.conn` are the same one (the symbol of `conn`). */
    private async receiverOf(call: ts.CallExpression, depth = 0): Promise<string | undefined> {
        const callee = unparenthesized(call.expression)
        return ts.isPropertyAccessExpression(callee) ? this.originOf(callee.expression, depth) : undefined
    }

    private async originOf(e: ts.Expression, depth: number): Promise<string | undefined> {
        e = transparent(e)
        const name = ts.isPropertyAccessExpression(e) ? e.name : ts.isIdentifier(e) || e.kind === ts.SyntaxKind.ThisKeyword ? e : undefined
        if (!name) return undefined
        if (ts.isIdentifier(e) && depth < MAX_DEPTH) {
            const { local } = await this.declarationsOf(e)
            const d = local[0]
            if (
                local.length === 1 &&
                d !== undefined &&
                ts.isVariableDeclaration(d) &&
                ts.isIdentifier(d.name) &&
                d.initializer &&
                (d.parent.flags & ts.NodeFlags.Const) !== 0
            ) {
                const origin = await this.originOf(d.initializer, depth + 1)
                if (origin !== undefined) return origin
            }
        }
        const symbol = await this.symbolOf(name)
        return symbol ? 'symbol ' + symbol.id : undefined
    }

    /** Whether the function a hook is given waits for the runtime: an `async` one, or one that returns a promise
     *  that isn't a call of the library. */
    private async hookWaits(fn: FunctionLike): Promise<boolean> {
        if (isAsync(fn)) return true
        if (!fn.body) return false
        const values = ts.isBlock(fn.body) ? returnedExpressions(fn.body).values : [fn.body]
        for (const v of values) {
            if (!(await this.isPromiseType(v))) continue
            const t = transparent(v)
            const callee = ts.isCallExpression(t) ? unparenthesized(t.expression) : undefined
            const name = callee && ts.isPropertyAccessExpression(callee) ? callee.name : callee && ts.isIdentifier(callee) ? callee : undefined
            if (!name || !(await this.declarationsOf(name)).library) return true
        }
        return false
    }

    /** The calls of the library's `name` (when it is one of `names`) in `scope`. */
    private libraryCallsIn(scope: ts.Node, names: (name: string) => boolean): ts.CallExpression[] {
        const out: ts.CallExpression[] = []
        const visit = (n: ts.Node): void => {
            if (ts.isCallExpression(n)) {
                const callee = unparenthesized(n.expression)
                if (ts.isPropertyAccessExpression(callee) && names(callee.name.text)) out.push(n)
            }
            n.forEachChild(visit)
        }
        visit(scope)
        return out
    }

    // Only a function written there or declared in the file is looked at: a hook given a function from elsewhere
    // is rare in a test.
    private hooksIn(scope: ts.Node): Promise<{ hooks: Hook[]; ends: End[] }> {
        let p = this.hooks.get(scope)
        if (!p) {
            p = (async () => {
                const sf = scope.getSourceFile()
                const hooks: Hook[] = []
                for (const call of this.libraryCallsIn(scope, (name) => HOOKS.has(name))) {
                    const callee = unparenthesized(call.expression) as ts.PropertyAccessExpression
                    if (!(await this.declarationsOf(callee.name)).library) continue
                    const receiver = await this.receiverOf(call)
                    if (receiver === undefined) continue
                    let waits = false
                    for (const raw of call.arguments) {
                        const a = unparenthesized(raw)
                        let fn: FunctionLike | undefined
                        if (isFunctionLike(a)) fn = a
                        else if (ts.isIdentifier(a)) {
                            const { local } = await this.declarationsOf(a)
                            fn = local.length === 1 ? functionOfDeclaration(local[0]!) : undefined
                        }
                        if (fn && (await this.hookWaits(fn))) waits = true
                    }
                    hooks.push({ receiver, at: call.getStart(sf), end: HOOKS.get(callee.name.text)!, waits })
                }
                const ends: End[] = []
                if (hooks.length) {
                    for (const call of this.libraryCallsIn(scope, (name) => name === 'commit' || name === 'rollback' || name === 'transaction')) {
                        const callee = unparenthesized(call.expression) as ts.PropertyAccessExpression
                        if (!(await this.declarationsOf(callee.name)).library) continue
                        const receiver = await this.receiverOf(call)
                        // A transaction ends where its call does: a function given to a hook inside it is its own
                        if (receiver !== undefined) ends.push({ receiver, at: callee.name.text === 'transaction' ? call.end : call.getStart(sf) })
                    }
                }
                return { hooks, ends }
            })()
            this.hooks.set(scope, p)
        }
        return p
    }

    /** Whether a call of the library is a `commit()` or `rollback()` that waits for a function given to a hook
     *  of its connection since the end before it, or a `transaction(fn)` whose `fn` gives one. */
    private async waitsForAHook(call: ts.CallExpression, name: string): Promise<boolean> {
        if (name !== 'commit' && name !== 'rollback' && name !== 'transaction') return false
        const { hooks, ends } = await this.hooksIn(scopeOf(call))
        if (!hooks.some((h) => h.waits)) return false
        const receiver = await this.receiverOf(call)
        if (receiver === undefined) return false
        const sf = call.getSourceFile()
        const at = call.getStart(sf)
        for (const h of hooks) {
            if (!h.waits || h.receiver !== receiver) continue
            if (name === 'transaction') {
                if (h.at > at && h.at < call.end) return true
                continue
            }
            if (h.end !== name || h.at > at) continue
            if (!ends.some((e) => e.receiver === receiver && e.at > h.at && e.at < at)) return true
        }
        return false
    }

    /** Whether `sync` at `n` names something of the file other than the import of `sync()` (a variable, a parameter). */
    async syncIsShadowed(n: ts.Node): Promise<boolean> {
        const symbol = await this.checker.resolveName('sync', SymbolFlags.Value, n)
        if (!symbol) return false
        return symbol.declarations.some((d) => d.path.toLowerCase() === this.file && d.kind !== ts.SyntaxKind.ImportSpecifier)
    }

    /** Whether `e` is a promise of the connection, by its type a `Promise` (what `sync()` takes) and by its origin. */
    async isConnectionPromiseValue(e: ts.Expression): Promise<boolean> {
        return (await this.isPromiseType(e)) && this.isConnectionPromise(e)
    }

    /** The values of a conditional in parentheses to give to sync() one by one (`(c ? p : q)` → p, q), when each
     *  one that is a promise is one of the connection; undefined otherwise. */
    async connectionPromisesOfAConditional(e: ts.Expression): Promise<ts.Expression[] | undefined> {
        if (!ts.isParenthesizedExpression(e) || !ts.isConditionalExpression(e.expression)) return undefined
        const wrap: ts.Expression[] = []
        for (const leaf of leavesOf(e)) {
            if (!(await this.isPromiseType(leaf))) continue
            if (!(await this.isConnectionPromise(leaf))) return undefined
            wrap.push(leaf)
        }
        return wrap.length ? wrap : undefined
    }

    /** Whether the expressions have one type: each one's is assignable to the first one's, and the other way round. */
    async haveOneType(es: readonly ts.Expression[]): Promise<boolean> {
        const types = await this.checker.getTypeAtLocation(es)
        const first = types[0]!
        for (const type of types.slice(1)) {
            if (!(await this.checker.isTypeAssignableTo(type, first)) || !(await this.checker.isTypeAssignableTo(first, type))) return false
        }
        return true
    }

    /** Whether `e` is the global `Promise` (`Promise.all(…)`, `Promise.resolve(…)`). */
    private async isGlobalPromise(e: ts.Expression): Promise<boolean> {
        if (!ts.isIdentifier(e) || e.text !== 'Promise') return false
        const symbol = await this.symbolOf(e)
        return (
            !!symbol &&
            symbol.declarations.length > 0 &&
            symbol.declarations.every((d) => d.path.toLowerCase() !== this.file && !d.path.toLowerCase().startsWith(LIBRARY))
        )
    }

    /** Where the value of an `await` holds a promise of the connection that sync() can't take as it is written: in
     *  a `let`, in a call of `Promise`, as the receiver of a `.then` of an `async` function, in a conditional
     *  with another promise. Not in the functions written there nor in the arguments of another call: the promise
     *  is handed to them. Undefined when it holds none; '' when the form has no name of its own. */
    async connectionPromiseHeldIn(e: ts.Expression): Promise<string | undefined> {
        const pending: { n: ts.Node; form: string }[] = [{ n: e, form: '' }]
        while (pending.length) {
            const { n, form } = pending.shift()!
            if (isFunctionLike(n)) continue
            if (ts.isIdentifier(n)) {
                const { local } = await this.declarationsOf(n)
                const d = local[0]
                if (
                    local.length === 1 &&
                    d !== undefined &&
                    ts.isVariableDeclaration(d) &&
                    d.initializer &&
                    (d.parent.flags & ts.NodeFlags.Const) === 0 &&
                    (await this.isConnectionPromiseValue(d.initializer))
                )
                    return form || 'a `let`'
                continue
            }
            if (ts.isCallExpression(n)) {
                if (await this.isConnectionPromiseValue(n)) return form
                const callee = unparenthesized(n.expression)
                pending.push({ n: callee, form })
                if (ts.isPropertyAccessExpression(callee) && (await this.isGlobalPromise(callee.expression))) {
                    for (const a of n.arguments) pending.push({ n: a, form: 'in a call of Promise' })
                }
                continue
            }
            n.forEachChild((c) => {
                pending.push({ n: c, form })
            })
        }
        return undefined
    }

    /** Whether the value of `e` comes from the connection: in a -sync cell, a SynchronousPromise. */
    private async isConnectionPromise(e: ts.Expression, depth = 0): Promise<boolean> {
        if (depth > MAX_DEPTH) return false
        e = transparent(e)
        if (ts.isIdentifier(e)) {
            const { local } = await this.declarationsOf(e)
            const d = local[0]
            return (
                local.length === 1 &&
                d !== undefined &&
                ts.isVariableDeclaration(d) &&
                !!d.initializer &&
                (d.parent.flags & ts.NodeFlags.Const) !== 0 &&
                this.isConnectionPromise(d.initializer, depth + 1)
            )
        }
        if (!ts.isCallExpression(e)) return false
        const callee = unparenthesized(e.expression)
        if (isFunctionLike(callee)) return this.returnsConnectionPromise(callee, depth)
        if (
            ts.isPropertyAccessExpression(callee) &&
            ['then', 'catch', 'finally'].includes(callee.name.text) &&
            (await this.isConnectionPromise(callee.expression, depth + 1))
        )
            return this.argumentsKeepItSynchronous(e, depth)
        const name = ts.isPropertyAccessExpression(callee) ? callee.name : ts.isIdentifier(callee) ? callee : undefined
        if (!name) return false
        const { library, local } = await this.declarationsOf(name)
        if (library) return (await this.argumentsKeepItSynchronous(e, depth)) && !(await this.waitsForAHook(e, name.text))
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
function promiseExpectation(
    n: ts.Expression,
):
    | { promise: ts.Expression; expectCall: ts.CallExpression; modifier: ts.PropertyAccessExpression; matcher: string; args: readonly ts.Expression[] }
    | undefined {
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
interface Found {
    rewrites: TextEdit[][]
    warnings: { at: number; message: string }[]
}

/** The rewrites of the live code of a source file of a program. */
async function findRewrites(sf: ts.SourceFile, origins: Origins): Promise<Found> {
    // `awaited`: the value of an `await`, whose promise is a warning when it holds one of the connection sync() can't take
    const candidates: {
        value: ts.Expression
        awaited: boolean
        edits: () => TextEdit[] | string
        conditional?: (leaves: ts.Expression[], asOne: boolean) => TextEdit[]
    }[] = []
    const asyncFunctions: FunctionLike[] = []
    const at = (n: ts.Node): number => n.getStart(sf)
    const wrap = (value: ts.Expression, open = 'sync('): TextEdit[] => [
        { start: at(value), end: at(value), text: open },
        { start: value.end, end: value.end, text: ')' },
    ]
    const visit = (n: ts.Node): void => {
        if (ts.isAwaitExpression(n)) {
            const pe = promiseExpectation(n.expression)
            if (pe) {
                candidates.push({
                    value: pe.promise,
                    awaited: true,
                    edits: () => {
                        const awaitKeyword = { start: at(n), end: at(pe.expectCall), text: '' }
                        const modifier = { start: pe.expectCall.end, end: pe.modifier.end, text: '' }
                        if (pe.modifier.name.text === 'resolves') return [awaitKeyword, modifier, ...wrap(pe.promise)]
                        if (pe.matcher === 'toThrow' || pe.matcher === 'toThrowError') return [awaitKeyword, modifier, ...wrap(pe.promise, '() => sync(')]
                        return `\`.rejects.${pe.matcher}\` of a promise of the connection has no synchronous form: rewrite it by hand`
                    },
                })
                visit(pe.promise)
                for (const arg of pe.args) visit(arg)
                return
            }
            const value = n.expression
            candidates.push({
                value,
                awaited: true,
                edits: () =>
                    ts.isParenthesizedExpression(value)
                        ? [{ start: at(n), end: at(value), text: 'sync' }]
                        : [
                              { start: at(n), end: at(value), text: 'sync(' },
                              { start: value.end, end: value.end, text: ')' },
                          ],
                // As a statement whose every value is a promise of the connection of one type, `await (c ? p : q)`
                // is `sync(c ? p : q)` (sync() takes no union of promises of different types). Otherwise each
                // promise goes to sync(); a statement that began with `(` would continue the line before it
                // (`x = 1\n(c ? …)` calls 1)
                conditional: (leaves, asOne) =>
                    asOne && ts.isExpressionStatement(n.parent) && ts.isParenthesizedExpression(value)
                        ? [{ start: at(n), end: at(value), text: 'sync' }]
                        : [
                              ...(ts.isExpressionStatement(n.parent) && ts.isParenthesizedExpression(value)
                                  ? [
                                        { start: at(n), end: at(value.expression), text: '' },
                                        { start: value.end - 1, end: value.end, text: '' },
                                    ]
                                  : [{ start: at(n), end: at(value), text: '' }]),
                              ...leaves.flatMap((l) => wrap(l)),
                          ],
            })
        } else if (isFunctionLike(n) && isAsync(n) && isFunctionOfATransaction(n)) {
            asyncFunctions.push(n)
        } else if (ts.isArrowFunction(n) && !ts.isBlock(n.body) && isExpectArgument(n)) {
            const body = n.body
            candidates.push({ value: body, awaited: false, edits: () => wrap(body) })
        }
        n.forEachChild(visit)
    }
    visit(sf)
    const decided = await Promise.all(
        candidates.map(async (c): Promise<TextEdit[] | string | undefined> => {
            if (await origins.isConnectionPromiseValue(c.value)) return c.edits()
            const leaves = c.conditional && (await origins.connectionPromisesOfAConditional(c.value))
            if (leaves) return c.conditional!(leaves, leaves.length === leavesOf(c.value).length && (await origins.haveOneType(leaves)))
            if (!c.awaited) return undefined
            const form = await origins.connectionPromiseHeldIn(c.value)
            return form === undefined
                ? undefined
                : `an \`await\` of a value that holds a promise of the connection where sync() can't take it${form ? ` (${form})` : ''}: rewrite it by hand`
        }),
    )
    const found: Found = { rewrites: [], warnings: [] }
    for (let i = 0; i < candidates.length; i++) {
        const decision = decided[i]
        if (decision === undefined) continue
        const value = candidates[i]!.value
        const edits =
            typeof decision !== 'string' && (await origins.syncIsShadowed(value))
                ? '`sync` is a name of the file here (a variable, a parameter), not the function: rename it, then run the tool again'
                : decision
        if (typeof edits === 'string') found.warnings.push({ at: at(value), message: edits })
        else found.rewrites.push(edits)
    }
    for (const fn of asyncFunctions) {
        if (!(await origins.losesItsAsync(fn.parent as ts.CallExpression, fn))) continue
        const start = at(fn)
        const keyword = /^async\s*/.exec(sf.text.slice(start))
        if (keyword) found.rewrites.push([{ start, end: start + keyword[0].length, text: '' }])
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
    let lo = 0,
        hi = starts.length - 1
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1
        if (starts[mid]! <= offset) lo = mid
        else hi = mid - 1
    }
    return lo
}

/**
 * The file with its commented-out tests uncommented in place, line for line: a `/* … *\/` block loses
 * its `/*` and `*\/` lines (left blank), a test of `//` lines loses the prefix of each line.
 * `shift[line]` is how many characters of the original line come before the text of the probe line,
 * for the lines of a commented-out test; undefined for the others.
 */
function probeOf(text: string): { text: string; shift: (number | undefined)[] } | undefined {
    const tests = parseTests(text).filter((t) => t.form !== 'live')
    if (!tests.length) return undefined
    const ls = text.split('\n')
    const shift: (number | undefined)[] = []
    for (const t of tests) {
        if (t.form === 'block') {
            for (let k = t.start; k < t.end; k++) {
                if (ls[k] === INDENT + '/*' || ls[k] === INDENT + '*/') {
                    ls[k] = ''
                    continue
                }
                if (k >= t.start + t.pre.length) shift[k] = 0
            }
        } else {
            for (let k = t.end - t.inner.length; k < t.end; k++) {
                const line = ls[k]!
                if (line.startsWith(LINE_PREFIX)) {
                    ls[k] = line.slice(LINE_PREFIX.length)
                    shift[k] = LINE_PREFIX.length
                } else if (line === INDENT + '//') ls[k] = ''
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
export async function syncTexts(entries: readonly { rel: string; text: string }[]): Promise<SyncResult[]> {
    const api = await sharedTsApi()
    const files = entries.map((e) => abs(e.rel))
    const probes = entries.map((e) => probeOf(e.text))
    const texts = new Map<string, string>()
    const roots: string[] = []
    for (let i = 0; i < entries.length; i++) {
        texts.set(files[i]!, entries[i]!.text)
        roots.push(files[i]!)
        const probe = probes[i]
        if (probe) {
            texts.set(probePath(files[i]!), probe.text)
            roots.push(probePath(files[i]!))
        }
    }
    const { program, checker, dispose } = await openProgramOverTexts(api, abs('test/tsconfig.json'), roots, texts)
    try {
        return await Promise.all(
            entries.map(async (entry, i) => {
                const file = files[i]!
                const sf = await program.getSourceFile(file)
                if (!sf) throw new Error(`the program has no ${entry.rel}`)
                const live = await findRewrites(sf, new Origins(checker, file.toLowerCase()))
                const rewrites = [...live.rewrites]
                const starts = lineStarts(entry.text)
                const warnings = live.warnings.map((w) => `line ${lineOf(starts, w.at) + 1}: ${w.message}`)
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
                            const start = toOriginal(e.start),
                                end = toOriginal(e.end)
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
            }),
        )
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
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'sync') {
            found = true
            return
        }
        n.forEachChild(visit)
    }
    visit(sf)
    return found
}

/** Add the import of `sync` when the live code calls it and nothing imports it. */
export async function ensureSyncImport(text: string): Promise<string> {
    if (!(await callsSync(text))) return text
    if ((await namedImports(text)).some((d) => d.elements.some((e) => localName(e) === 'sync'))) return text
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
  await <c>.transaction(async () => {       → sync(<c>.transaction(() => {
      await <p>                                   sync(<p>)
  })                                          }))

and add \`import { sync } from '#ts-sql-query'\` when it is used. The checker
decides what a promise of the connection is, from where the value comes: a call
of a method of the library (a query, beginTransaction, commit, rollback,
transaction(() => …)), its .then/.catch/.finally, a function of the file that
isn't async and returns one, a const that holds one. Never rewritten: an await
of a call of an async function, method or IIFE of the file, of
\`ctx.withRollback(...)\` and the other helpers of test/lib, of
a \`transaction(async () => …)\` that awaits one of these, of Promise.all and the
other functions of the runtime, of a parameter: their promise isn't one sync() can unwrap. Nor the
commit() / rollback() of a connection after an async function given to
executeBeforeNextCommit / executeAfterNextCommit / executeAfterNextRollback,
nor a transaction(fn) whose fn gives one: they wait for it. \`(p)\`, \`p as T\`,
\`p satisfies T\` and \`p!\` are p; \`await (c ? p : q)\` gives each value to sync().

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
form; an \`await\` of a value that holds a promise of the connection sync() can't
take as it is written (in a \`let\`, in \`Promise.all([…])\`, before a .then of an
async function): rewrite it by hand.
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
        const texts = list.map((rel) => readFileSync(abs(rel), 'utf8'))
        const results = await syncTexts(list.map((rel, i) => ({ rel, text: texts[i]! })))
        for (let i = 0; i < list.length; i++) each(list[i]!, texts[i]!, results[i]!)
    }
}

/** The files of `files` in a -sync cell whose text the rewrite would change, or with a warning. */
export async function pendingSyncRewrites(files: readonly string[]): Promise<{ file: string; rewrites: number; warnings: string[] }[]> {
    const out: { file: string; rewrites: number; warnings: string[] }[] = []
    const inSyncCells = files.filter((rel) => {
        const cell = cellOfFile(rel)
        return !!cell && isSyncCell(cell)
    })
    await syncFilesOnDisk(inSyncCells, (file, text, r) => {
        const rewrites = r.text === text ? 0 : Math.max(r.rewrites, 1)
        if (rewrites || r.warnings.length) out.push({ file, rewrites, warnings: r.warnings })
    })
    return out
}

async function main(argv: readonly string[]): Promise<number> {
    if (argv.includes('-h') || argv.includes('--help') || argv.length === 0) {
        process.stdout.write(HELP)
        return argv.length ? 0 : 2
    }
    const dryRun = argv.includes('--dry-run')
    const check = argv.includes('--check')
    const anyCell = argv.includes('--any-cell')
    const unknown = argv.filter((a) => a.startsWith('--') && a !== '--dry-run' && a !== '--any-cell' && a !== '--check')
    if (unknown.length) {
        console.error('unknown option ' + unknown.join(' '))
        return 2
    }
    const targets = argv.filter((a) => !a.startsWith('--'))
    if (check) {
        const files = resolveTestFiles(targets.length ? targets : [ALL_SYNC_CELLS])
        const pending = await pendingSyncRewrites(files)
        for (const p of pending) {
            console.log(`pending ${p.file} (${p.rewrites} rewrites, ${p.warnings.length} warnings)`)
            for (const w of p.warnings) console.log(`  warning: ${w}`)
        }
        console.log(
            pending.length
                ? `${pending.length} file(s) of the -sync cells keep the asynchronous form or have a warning; rewrite them with tests:sync-transform <file>, or by hand`
                : `${files.length} files, none keeps the asynchronous form`,
        )
        return pending.length ? 1 : 0
    }
    if (!targets.length) {
        process.stdout.write(HELP)
        return 2
    }
    const all = resolveTestFiles(targets)
    const files = all.filter((rel) => {
        const cell = cellOfFile(rel)
        return anyCell || (!!cell && isSyncCell(cell))
    })
    const written: string[] = []
    let changed = 0,
        rewrites = 0,
        warnings = 0
    await syncFilesOnDisk(files, (rel, text, r) => {
        for (const w of r.warnings) console.log(`warning ${rel}: ${w}`)
        warnings += r.warnings.length
        if (r.text === text) return
        changed++
        rewrites += r.rewrites
        console.log(`${dryRun ? 'would change' : 'changed'} ${rel} (${r.rewrites} rewrites)`)
        if (!dryRun) {
            writeFileSync(abs(rel), r.text)
            written.push(rel)
        }
    })
    formatFiles(written)
    const skipped = all.length - files.length
    console.log(
        `${all.length} files, ${changed} ${dryRun ? 'to change' : 'changed'}, ${rewrites} rewrites, ${warnings} warnings${skipped ? `, ${skipped} skipped (not in a -sync cell; --any-cell to include them)` : ''}`,
    )
    return 0
}

if (isEntryPoint(import.meta.url, import.meta.main)) process.exit(await main(process.argv.slice(2)).finally(closeSharedTsApi))
