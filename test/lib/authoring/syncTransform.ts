// `tests:sync-transform` — turn the asynchronous form of a test into the form of
// the `-sync` cells, where the queries run on SynchronousPromise and `sync()`
// unwraps them (see docs/advanced/running-queries/synchronous-query-runners.md):
//
//   await <query>.execute…()                    → sync(<query>.execute…())
//   expect(() => <query>.execute…())             → expect(() => sync(<query>.execute…()))
//   await expect(<p>).rejects.toThrow(<e>)       → expect(() => sync(<p>)).toThrow(<e>)
//   await expect(<p>).resolves.<matcher>(<v>)    → expect(sync(<p>)).<matcher>(<v>)
//
// A function that returns the promise of a query (`const query = (conn) => …execute…()`, the
// argument of `rejectionOf` or of `transaction`, a `return` of a method) stays as it is: whoever
// calls it unwraps the promise. So does an expectation over a call of an `async` function of the
// file: its promise is one of the runtime, which sync() can't unwrap.
//
// and add `import { sync } from '#ts-sql-query'`. The code is read with the
// compiler (the API of TypeScript 7, test/lib/tsApi.ts); the body of a commented-out test is transformed too.
// `propagate.ts` uses it on what it writes to a `-sync` cell.

import { readFileSync, writeFileSync } from 'node:fs'
import * as ts from 'typescript/ast'

import {
    abs, applyEdits, cellOfFile, isEntryPoint, isSyncCell, lastImportEnd, localName, namedImports, parseSource,
    parseTests, renderTest, resolveTestFiles, type TextEdit,
} from './testFile.js'
import { closeSharedTsApi } from '../tsApi.js'

/** Execute methods that don't return the promise of a query: the transaction hooks,
 *  and `queryRunner.execute(fn)`, which runs a function on the driver's client. */
const NOT_A_QUERY = new Set(['execute', 'executeBeforeNextCommit', 'executeAfterNextCommit', 'executeAfterNextRollback'])

function isExecuteCall(n: ts.Node): n is ts.CallExpression {
    return ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)
        && n.expression.name.text.startsWith('execute') && !NOT_A_QUERY.has(n.expression.name.text)
}

/** The names of the functions of the file declared `async` (`async function f`, `const f = async () => …`). */
function asyncFunctionNames(sf: ts.SourceFile): Set<string> {
    const names = new Set<string>()
    const isAsync = (n: ts.Node): boolean => (n.getModifiers() ?? []).some(m => m.kind === ts.SyntaxKind.AsyncKeyword)
    const visit = (n: ts.Node): void => {
        if (ts.isFunctionDeclaration(n) && n.name && isAsync(n)) names.add(n.name.text)
        else if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer
            && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer)) && isAsync(n.initializer)) names.add(n.name.text)
        n.forEachChild(visit)
    }
    visit(sf)
    return names
}

function isCallOf(n: ts.Expression, names: ReadonlySet<string>): boolean {
    return ts.isCallExpression(n) && ts.isIdentifier(n.expression) && names.has(n.expression.text)
}

/** `expect(<n>)`: the function an expectation of a synchronous throw calls. */
function isExpectArgument(n: ts.Node): boolean {
    const call = n.parent
    return ts.isCallExpression(call) && ts.isIdentifier(call.expression) && call.expression.text === 'expect' && call.arguments[0] === n
}

/** `expect(<p>).rejects|resolves.<matcher>(…)` → its parts. */
function promiseExpectation(n: ts.Expression): { promise: ts.Expression, kind: 'rejects' | 'resolves', matcher: string, args: readonly ts.Expression[] } | undefined {
    if (!ts.isCallExpression(n) || !ts.isPropertyAccessExpression(n.expression)) return undefined
    const mid = n.expression.expression
    if (!ts.isPropertyAccessExpression(mid) || (mid.name.text !== 'rejects' && mid.name.text !== 'resolves')) return undefined
    const exp = mid.expression
    if (!ts.isCallExpression(exp) || !ts.isIdentifier(exp.expression) || exp.expression.text !== 'expect' || exp.arguments.length !== 1) return undefined
    return { promise: exp.arguments[0]!, kind: mid.name.text === 'rejects' ? 'rejects' : 'resolves', matcher: n.expression.name.text, args: n.arguments }
}

export interface SyncResult {
    text: string
    /** How many expressions were rewritten. */
    rewrites: number
    warnings: string[]
}

/** Rewrite the live code of `text` (comments untouched). */
export async function toSyncCode(text: string): Promise<SyncResult> {
    const sf = await parseSource(text)
    const edits: TextEdit[] = []
    const warnings: string[] = []
    const lineOf = (n: ts.Node): number => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1
    const asyncFunctions = asyncFunctionNames(sf)
    const visit = (n: ts.Node): void => {
        if (ts.isAwaitExpression(n)) {
            const pe = promiseExpectation(n.expression)
            if (pe && isCallOf(pe.promise, asyncFunctions)) {
                // The promise of an async function of the file is a promise of the runtime, which sync() can't unwrap.
            } else if (pe) {
                const promise = pe.promise.getText(sf)
                const args = pe.args.map(a => a.getText(sf)).join(', ')
                if (pe.kind === 'rejects' && (pe.matcher === 'toThrow' || pe.matcher === 'toThrowError')) {
                    edits.push({ start: n.getStart(sf), end: n.end, text: `expect(() => sync(${promise})).${pe.matcher}(${args})` })
                    return
                }
                if (pe.kind === 'resolves') {
                    edits.push({ start: n.getStart(sf), end: n.end, text: `expect(sync(${promise})).${pe.matcher}(${args})` })
                    return
                }
                warnings.push(`line ${lineOf(n)}: \`.rejects.${pe.matcher}\` left as it is (only toThrow/toThrowError have a sync form)`)
            } else if (isExecuteCall(n.expression)) {
                edits.push({ start: n.getStart(sf), end: n.expression.getStart(sf), text: 'sync(' }, { start: n.end, end: n.end, text: ')' })
                n.expression.forEachChild(visit)
                return
            }
        } else if (isExecuteCall(n) && ts.isArrowFunction(n.parent) && n.parent.body === n && isExpectArgument(n.parent)) {
            edits.push({ start: n.getStart(sf), end: n.getStart(sf), text: 'sync(' }, { start: n.end, end: n.end, text: ')' })
        }
        n.forEachChild(visit)
    }
    visit(sf)
    // Each await/return rewrite is two edits; an expectation rewrite one.
    const rewrites = edits.filter(e => e.text !== ')').length
    return { text: applyEdits(text, edits), rewrites, warnings }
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

/** Rewrite a whole cell file: its live code, the bodies of its commented-out tests, the import. */
export async function syncFile(text: string): Promise<SyncResult> {
    const live = await toSyncCode(text)
    let rewrites = live.rewrites
    const warnings = [...live.warnings]
    const ls = live.text.split('\n')
    for (const t of parseTests(live.text).filter(x => x.form !== 'live').reverse()) {
        const r = await toSyncCode(t.inner.join('\n'))
        if (!r.rewrites) continue
        rewrites += r.rewrites
        warnings.push(...r.warnings.map(w => `commented-out test '${t.name}', ${w}`))
        ls.splice(t.start, t.end - t.start, ...renderTest({ ...t, inner: r.text.split('\n') }))
    }
    return { text: await ensureSyncImport(ls.join('\n')), rewrites, warnings }
}

const HELP = `Usage:
  tests:sync-transform <file|folder|coord>… [--dry-run] [--any-cell]
  tests:sync-transform --check [<file|folder|coord>…]

Rewrite test files of the \`-sync\` cells (sqlite/*/<connector>-sync) from the
asynchronous form to the synchronous one:

  await <query>.execute…()                  → sync(<query>.execute…())
  expect(() => <query>.execute…())          → expect(() => sync(<query>.execute…()))
  await expect(p).rejects.toThrow(e)        → expect(() => sync(p)).toThrow(e)
  await expect(p).resolves.toEqual(v)       → expect(sync(p)).toEqual(v)

and add \`import { sync } from '#ts-sql-query'\` when it is used. The
bodies of commented-out tests are rewritten too. Running it twice changes
nothing the second time. \`tests:propagate\` already does this for what it writes
into a -sync cell.

Arguments: a file, a folder (its *.test.ts), or a coord
<db>/<version>/<connector>[/<file>] with * and {a,b} (a file segment without
.ts gets .test.ts), e.g. 'sqlite/*/*-sync/docs.select'.

  --dry-run    print what would change, write nothing
  --check      write nothing and exit 1 when a file of a -sync cell would change (an
               \`await\` copied from an asynchronous cell, which passes there without
               running the query synchronously); without arguments, every -sync cell.
               \`tests:audit\` runs it.
  --any-cell   also rewrite files outside a -sync cell (skipped by default)

Left as they are, with a warning: \`.rejects.<matcher>\` other than toThrow /
toThrowError. Not rewritten: a promise kept in a variable and awaited later
(\`const p = q.executeSelectOne(); await p\`), a function that returns the promise
of a query (whoever calls it unwraps it), an expectation over a call of an
\`async\` function of the file (its promise isn't synchronous), and
\`await ctx.withRollback(...)\` and other helpers, which work unchanged on a
synchronous promise.
`

/** The files of every -sync cell. */
export const ALL_SYNC_CELLS = 'sqlite/*/*-sync'

/** How many rewrites the text of a -sync cell file still needs (0: it is in the synchronous form). */
export async function pendingRewritesOf(text: string): Promise<number> {
    const r = await syncFile(text)
    return r.text === text ? 0 : Math.max(r.rewrites, 1)
}

/** The files of `files` in a -sync cell whose text the rewrite would change. */
export async function pendingSyncRewrites(files: readonly string[]): Promise<{ file: string, rewrites: number }[]> {
    const out: { file: string, rewrites: number }[] = []
    for (const rel of files) {
        const cell = cellOfFile(rel)
        if (!(cell && isSyncCell(cell))) continue
        const rewrites = await pendingRewritesOf(readFileSync(abs(rel), 'utf8'))
        if (rewrites) out.push({ file: rel, rewrites })
    }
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
        for (const p of pending) console.log(`pending ${p.file} (${p.rewrites} rewrites)`)
        console.log(pending.length
            ? `${pending.length} file(s) of the -sync cells keep the asynchronous form; rewrite them with tests:sync-transform <file>`
            : `${files.length} files, none keeps the asynchronous form`)
        return pending.length ? 1 : 0
    }
    if (!targets.length) { process.stdout.write(HELP); return 2 }
    const files = resolveTestFiles(targets)
    let changed = 0, rewrites = 0, skipped = 0
    for (const rel of files) {
        const cell = cellOfFile(rel)
        if (!anyCell && !(cell && isSyncCell(cell))) { skipped++; continue }
        const text = readFileSync(abs(rel), 'utf8')
        const r = await syncFile(text)
        for (const w of r.warnings) console.log(`warning ${rel}: ${w}`)
        if (r.text === text) continue
        changed++
        rewrites += r.rewrites
        console.log(`${dryRun ? 'would change' : 'changed'} ${rel} (${r.rewrites} rewrites)`)
        if (!dryRun) writeFileSync(abs(rel), r.text)
    }
    console.log(`${files.length} files, ${changed} ${dryRun ? 'to change' : 'changed'}, ${rewrites} rewrites${skipped ? `, ${skipped} skipped (not in a -sync cell; --any-cell to include them)` : ''}`)
    return 0
}

if (isEntryPoint(import.meta.url, import.meta.main)) process.exit(await main(process.argv.slice(2)).finally(closeSharedTsApi))
