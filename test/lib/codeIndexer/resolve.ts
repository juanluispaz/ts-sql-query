// The unified TypeScript build + the declaration→row resolver.
//
// ONE program covers src/ + test/ at once (test/tsconfig.json includes both:
// `["**/*.ts", "../src/**/*.ts"]`), so every file — the real source, the simplified
// master, the hand-written matrix tests, and the generated doc cells — is compiled
// together and references resolve ACROSS the whole tree. The program lives in the
// server of the TypeScript 7 API (test/lib/tsApi.ts); the extractors read its source
// files and ask its checker, by batches (one request per file, never one per token).
//
// A Resolver turns a name-match into a precise link. `getSymbolAtLocation` binds a
// reference token to its declaration; declMap maps that declaration NODE back to the
// symbol/member row we indexed for it. Node identity is stable within one program (a
// declaration handle resolves to the very node the extractors walked), so the mapping
// is exact — no position-key arithmetic. Tokens that don't resolve, or resolve outside
// the indexed surface (test helpers, locals, Bun globals), keep only the name-based
// fallback the ref tables still carry.

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { relative, resolve as resolvePath } from 'node:path'
import { SymbolFlags, TypeFormatFlags } from 'typescript/async'
import type { API, Symbol as TsSymbol } from 'typescript/async'
import * as ts from 'typescript/ast'
import { mapConcurrent, openProgram, type Checker, type Program } from '../tsApi.js'

/** The program the index is built from: its checker, and its files of the repository by path relative to it. */
export interface IndexProgram {
    program: Program
    checker: Checker
    /** The files of the program under the repository (src/ and test/, no `.d.ts`), relative paths, in program order. */
    relFiles: string[]
    /** The source file of a relative path, or undefined when the program doesn't hold it. */
    sourceFile(rel: string): Promise<ts.SourceFile | undefined>
    /**
     * Test files left out of the program because a file of the same database has the same text: the
     * representative (in the program) → its twins. An extractor gives a twin the rows of its representative.
     */
    twins: Map<string, string[]>
}

export interface BuildProgramOptions {
    /**
     * Newest-only build: drop the older version-tier and domain cells from the
     * program, keeping `<db>/newest/` + `<db>/types.negative/` (mirrors the
     * runner's `--run-versions newest`), plus every shared/src file. Since the
     * checker is most of this build's peak and grows with the matrix, indexing
     * only the newest set is the low-RAM variant the agent uses day-to-day
     * (`tests:index:newest`). See `isOlderTierTestFile`.
     */
    newestOnly?: boolean
}

/**
 * True for a test-matrix file that belongs to an older version tier (or the
 * domain cells) — i.e. a file under `test/db/<db>/<version>/…` whose `<version>`
 * segment is neither `newest` nor `types.negative`. Files directly under
 * `test/db/<db>/` (e.g. `runners.ts`) and everything outside `test/db/` (src,
 * lib, templates, db/general, docs) are NOT older-tier, so they stay.
 *
 * Path-shape check on the fileNames the tsconfig produces (absolute, forward-slash
 * normalised). Auto-adapts to new tiers: any newly added `<db>/<version>/` folder
 * that isn't newest/types.negative is dropped with no edit here.
 */
export function isOlderTierTestFile(fileName: string): boolean {
    const norm = fileName.replace(/\\/g, '/')
    const marker = '/test/db/'
    const at = norm.indexOf(marker)
    if (at < 0) return false
    const rest = norm.slice(at + marker.length) // e.g. "postgres/oldest/pg/select.test.ts"
    const parts = rest.split('/')
    // Need db + version + at least one more segment for it to be a versioned cell
    // file. `postgres/runners.ts` (2 parts) is db-level shared, never dropped.
    if (parts.length < 3) return false
    const version = parts[1]
    return version !== 'newest' && version !== 'types.negative'
}

// The cell files of the matrix (not the documentation cells nor types.negative) whose database already
// has a file with the same text: the program holds one of them, the representative. The cells are
// symmetric, so most files of a database are twins; the imports of a file (../../domain/…, ./setup.js)
// resolve within its database, so a twin binds as its representative does.
export function findTwins(fileNames: readonly string[]): Map<string, string[]> {
    const twins = new Map<string, string[]>()
    const repOf = new Map<string, string>()
    const cells = fileNames
        .map((f) => relative(process.cwd(), f))
        .filter((rel) => {
            const parts = rel.split('/')
            return parts[0] === 'test' && parts[1] === 'db' && parts.length >= 6 && rel.endsWith('.test.ts') && parts[4] !== 'documentation'
        })
        .sort()
    for (const rel of cells) {
        const key = rel.split('/')[2] + ' ' + createHash('sha1').update(readFileSync(rel)).digest('hex')
        const rep = repOf.get(key)
        if (rep === undefined) {
            repOf.set(key, rel)
            continue
        }
        const list = twins.get(rep) ?? []
        if (!list.length) twins.set(rep, list)
        list.push(rel)
    }
    return twins
}

// The type of the `ctx` the setup.ts of a cell exports, or a note of its absence.
async function ctxTypeOf(program: Program, checker: Checker, cellDir: string): Promise<string> {
    const sf = await program.getSourceFile(resolvePath(cellDir, 'setup.ts'))
    if (!sf) return '(no setup.ts)'
    for (const st of sf.statements) {
        if (!ts.isVariableStatement(st)) continue
        for (const d of st.declarationList.declarations) {
            if (ts.isIdentifier(d.name) && d.name.text === 'ctx') {
                return checker.typeToString(await checker.getTypeAtLocation(d.name), undefined, TypeFormatFlags.NoTruncation)
            }
        }
    }
    return '(no ctx in setup.ts)'
}

// A twin binds as its representative only if the cells of both give `ctx` the same type: the cells of a
// database export it from their setup.ts, built by the same function of its runners.ts. A cell that
// changes it would make the rows of its twins wrong, so the build stops and says which.
export async function checkTwinsShareCtx(program: Program, checker: Checker, twins: Map<string, string[]>): Promise<void> {
    const cellDir = (rel: string): string => rel.split('/').slice(0, 5).join('/')
    const cells = new Set<string>()
    for (const [rep, list] of twins) {
        cells.add(cellDir(rep))
        for (const t of list) cells.add(cellDir(t))
    }
    const dirs = [...cells]
    const types = await mapConcurrent(dirs, 16, (dir) => ctxTypeOf(program, checker, dir))
    const typeOf = new Map<string, string>()
    for (let i = 0; i < dirs.length; i++) typeOf.set(dirs[i]!, types[i]!)
    const mismatches = new Set<string>()
    for (const [rep, list] of twins) {
        for (const t of list) {
            const a = cellDir(rep),
                b = cellDir(t)
            if (typeOf.get(a) !== typeOf.get(b)) mismatches.add(`${a} (${typeOf.get(a)}) and ${b} (${typeOf.get(b)})`)
        }
    }
    if (mismatches.size) {
        throw new Error(
            'The code index resolves a test file once for every file of its database with the same text, which ' +
                'requires the setup.ts of each cell of a database to export a `ctx` of the same type (test/lib/codeIndexer/CODE_INDEXER.md). ' +
                `These cells don't:\n  ${[...mismatches].join('\n  ')}`,
        )
    }
}

/** Build the single program over src/ + test/ from test/tsconfig.json. */
export async function buildProgram(api: API, opts: BuildProgramOptions = {}): Promise<IndexProgram> {
    const parsed = await api.parseConfigFile(resolvePath('test/tsconfig.json'))
    const candidates = opts.newestOnly ? parsed.fileNames.filter((f) => !isOlderTierTestFile(f)) : parsed.fileNames
    const twins = findTwins(candidates)
    const twinAbs = new Set<string>()
    for (const list of twins.values()) for (const t of list) twinAbs.add(resolvePath(t))
    const { program, checker } = await openProgram(
        api,
        'test/tsconfig.json',
        (f) => !twinAbs.has(resolvePath(f)) && (!opts.newestOnly || !isOlderTierTestFile(f)),
    )
    await checkTwinsShareCtx(program, checker, twins)
    const relFiles: string[] = []
    const absByRel = new Map<string, string>()
    for (const abs of await program.getSourceFileNames()) {
        if (abs.endsWith('.d.ts')) continue
        const rel = relative(process.cwd(), abs)
        if (rel.startsWith('..') || rel.startsWith('node_modules/')) continue
        relFiles.push(rel)
        absByRel.set(rel, abs)
    }
    return {
        program,
        checker,
        relFiles,
        twins,
        sourceFile: (rel) => program.getSourceFile(absByRel.get(rel) ?? resolvePath(rel)),
    }
}

/** The source files of `rels` (those the program holds), fetched a few at a time, in the order given. */
export async function sourceFilesOf(ip: IndexProgram, rels: readonly string[]): Promise<{ rel: string; sf: ts.SourceFile }[]> {
    const sfs = await mapConcurrent(rels, 16, (rel) => ip.sourceFile(rel))
    const out: { rel: string; sf: ts.SourceFile }[] = []
    for (let i = 0; i < rels.length; i++) if (sfs[i]) out.push({ rel: rels[i]!, sf: sfs[i]! })
    return out
}

// A resolved reference points at the row(s) indexed for the declaration it binds to:
// the owning symbol always, plus the member when it resolves to a member.
export interface RowRef {
    symbol_id: number | null
    member_id: number | null
}

// Declaration NODE → the row(s) emitted for it. extractSrc populates this while it
// walks (every symbol and member registers its declaration node here).
export type DeclMap = Map<ts.Node, RowRef>

// Master switch for type resolution. When off (the `--no-resolve` build), the resolver
// short-circuits BEFORE touching the checker, so `getSymbolAtLocation` is never called and
// the checker's type cache never grows — a low-memory / fast build whose only cost is that
// every `resolved_*_id` FK is NULL (name-based search still works). Set once in build.ts
// before extraction.
let resolveEnabled = true
export function setResolveEnabled(on: boolean): void {
    resolveEnabled = on
}
export function isResolveEnabled(): boolean {
    return resolveEnabled
}

/**
 * Resolves reference tokens to the row(s) of the declarations they bind to, a batch at a
 * time. Aliases (re-exports / imports) are followed to the real declaration before lookup.
 * What a symbol maps to is computed once per symbol.
 */
export class Resolver {
    readonly checker: Checker
    readonly declMap: DeclMap
    /** Every name of a symbol or member of the index: a ref of another name can't join anything. */
    readonly knownNames = new Set<string>()
    private readonly indexedPaths: Set<string>
    private readonly aliasOf = new Map<number, Promise<TsSymbol>>()
    private readonly rowOf = new Map<number, Promise<RowRef | null>>()

    /** `indexedPaths`: the `path` of each source file whose declarations are in the declMap. */
    constructor(checker: Checker, declMap: DeclMap, indexedPaths: Set<string>) {
        this.checker = checker
        this.declMap = declMap
        this.indexedPaths = indexedPaths
    }

    async resolveMany(tokens: readonly ts.Node[]): Promise<(RowRef | null)[]> {
        if (!resolveEnabled || tokens.length === 0) return tokens.map(() => null)
        const syms = await this.checker.getSymbolAtLocation(tokens)
        return Promise.all(syms.map((s) => (s ? this.rowOfSymbol(s) : Promise.resolve(null))))
    }

    async resolveOne(token: ts.Node): Promise<RowRef | null> {
        return (await this.resolveMany([token]))[0] ?? null
    }

    /** The row of the declaration of a symbol the checker gave (following an alias). */
    async rowOfSymbol(sym: TsSymbol): Promise<RowRef | null> {
        let target = sym
        if (sym.flags & SymbolFlags.Alias) {
            let p = this.aliasOf.get(sym.id)
            if (!p) {
                p = this.checker.getAliasedSymbol(sym).catch(() => sym)
                this.aliasOf.set(sym.id, p)
            }
            target = await p
        }
        let r = this.rowOf.get(target.id)
        if (!r) {
            r = this.lookUp(target)
            this.rowOf.set(target.id, r)
        }
        return r
    }

    /** The id of the symbol row (not a member) a symbol is declared by, as a type's symbol is. */
    async symbolRowOf(sym: TsSymbol): Promise<number | null> {
        for (const d of sym.declarations) {
            if (!this.indexedPaths.has(d.path)) continue
            const node = await d.resolve()
            const r = node ? this.declMap.get(node) : undefined
            if (r && r.member_id === null) return r.symbol_id
        }
        return null
    }

    private async lookUp(sym: TsSymbol): Promise<RowRef | null> {
        for (const d of sym.declarations) {
            if (!this.indexedPaths.has(d.path)) continue
            const node = await d.resolve()
            const r = node ? this.declMap.get(node) : undefined
            if (r) return r
        }
        return null
    }
}
