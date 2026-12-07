// The scopes of the coverage (`--coverage-scope library | runners | mappers`) split src/ in three, the same way
// in the four places that write them: bunfig.toml (library), write_scoped_bunfig of scripts/_test-common.sh
// (runners and mappers under bun), vitest.config.ts and mcr.config.mjs. No file of src/ is in two scopes, and
// every one is in a scope but those of src/undistributed/, which no scope measures.
//
// The files of the folders of the databases under src/queryRunners/ (not a runner, not an error mapper) are
// the library's when the library reaches them through its imports without going through a runner: a list the
// configurations write by hand, derived here from the imports of src/.

import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, matchesGlob, normalize, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import * as ts from 'typescript/ast'
import { afterAll, describe, expect, test } from '../../lib/testRunner.js'
import { closeSharedTsApi, parseSourceFiles, sharedTsApi } from '../../lib/tsApi.js'

const ROOT = normalize(join(import.meta.dirname, '..', '..', '..'))

type Scope = 'library' | 'runners' | 'mappers'
const SCOPES: readonly Scope[] = ['library', 'runners', 'mappers']

function walk(dir: string): string[] {
    const out: string[] = []
    for (const name of readdirSync(join(ROOT, dir)).sort()) {
        const rel = `${dir}/${name}`
        if (statSync(join(ROOT, rel)).isDirectory()) out.push(...walk(rel))
        else if (name.endsWith('.ts')) out.push(rel)
    }
    return out
}

const SRC = walk('src')
const UNDISTRIBUTED = SRC.filter((f) => f.startsWith('src/undistributed/'))
const MEASURED = SRC.filter((f) => !f.startsWith('src/undistributed/'))

afterAll(closeSharedTsApi)

// Read by the parser: a text that looks like an import inside a comment (`@deprecated Import it from '…'`) is none.
const PARSED = new Map(
    (
        await parseSourceFiles(
            await sharedTsApi(),
            MEASURED.map((f) => join(ROOT, f)),
        )
    ).map((sf, i) => [MEASURED[i]!, sf]),
)

/** The files of `known` a file imports or re-exports from, where it runs: `import type` and `export type` load nothing. */
function importsOf(file: string, known: ReadonlySet<string>): string[] {
    const out: string[] = []
    for (const st of PARSED.get(file)!.statements) {
        let spec: ts.Expression | undefined
        if (ts.isImportDeclaration(st)) spec = st.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword ? undefined : st.moduleSpecifier
        else if (ts.isExportDeclaration(st)) spec = st.isTypeOnly ? undefined : st.moduleSpecifier
        if (!spec || !ts.isStringLiteral(spec) || !spec.text.startsWith('.')) continue
        const target = relative(ROOT, join(ROOT, dirname(file), spec.text)).replace(/\.js$/, '.ts')
        if (known.has(target)) out.push(target)
    }
    return out
}

/** The scope a file of src/ goes to, from what it is and the imports of src/. */
function derivedScopes(): Map<string, Scope> {
    const known = new Set(MEASURED)
    const isMapper = (f: string): boolean => f.includes('/errorMappers/')
    const isRunner = (f: string): boolean =>
        f.startsWith('src/queryRunners/') && (f.endsWith('QueryRunner.ts') || f.startsWith('src/queryRunners/sqlite/functions/'))
    const inDatabaseFolder = (f: string): boolean => f.startsWith('src/queryRunners/') && f.split('/').length > 3
    // What runs on every query: the files outside src/queryRunners/ and those of its root that aren't a runner
    // (QueryContextImpl, queryRunnerParams…), and what they import, never through a runner nor a mapper.
    const library = new Set<string>()
    const pending = MEASURED.filter((f) => !isMapper(f) && !isRunner(f) && !inDatabaseFolder(f))
    while (pending.length) {
        const f = pending.pop()!
        if (library.has(f)) continue
        library.add(f)
        for (const i of importsOf(f, known)) if (!isMapper(i) && !isRunner(i) && !library.has(i)) pending.push(i)
    }
    const scopes = new Map<string, Scope>()
    for (const f of MEASURED) scopes.set(f, isMapper(f) ? 'mappers' : library.has(f) ? 'library' : 'runners')
    return scopes
}

/** The files of src/ a list of ignore patterns of bun leaves in. */
function keptByBun(patterns: readonly string[]): Set<string> {
    return new Set(SRC.filter((f) => !patterns.some((p) => matchesGlob(f, p))))
}

function ignorePatternsOf(bunfig: string): string[] {
    const line = /^coveragePathIgnorePatterns = (\[.*\])$/m.exec(bunfig)
    if (!line) throw new Error('no coveragePathIgnorePatterns in the bunfig')
    return JSON.parse(line[1]!) as string[]
}

function scopedBunfig(scope: Scope): string {
    if (scope === 'library') return readFileSync(join(ROOT, 'bunfig.toml'), 'utf8')
    const run = spawnSync('bash', ['-c', 'source scripts/_test-common.sh && write_scoped_bunfig "$1"', 'bash', scope], { cwd: ROOT, encoding: 'utf8' })
    if (run.status !== 0) throw new Error(`write_scoped_bunfig ${scope} failed: ${run.stderr}`)
    return readFileSync(run.stdout.trim(), 'utf8')
}

/** A configuration read in a process of its own with TS_SQL_QUERY_COVERAGE_SCOPE set: it decides the scope when
 *  it is loaded, once per process (a module isn't evaluated twice in the same one). */
function loadWithScope<T>(file: string, scope: Scope, pick: string): T {
    const script = `const c = (await import(${JSON.stringify(pathToFileURL(join(ROOT, file)).href)})).default; process.stdout.write(JSON.stringify(c${pick}))`
    const args = process.versions['bun'] ? ['-e', script] : ['--input-type=module', '-e', script]
    const run = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', env: { ...process.env, TS_SQL_QUERY_COVERAGE_SCOPE: scope } })
    if (run.status !== 0) throw new Error(`loading ${file} with the scope ${scope} failed: ${run.stderr}`)
    return JSON.parse(run.stdout) as T
}

function keptByVitest(scope: Scope): Set<string> {
    const { include = ['**'], exclude = [] } = loadWithScope<{ include?: string[]; exclude?: string[] }>('vitest.config.ts', scope, '.test.coverage')
    return new Set(SRC.filter((f) => include.some((p) => matchesGlob(f, p)) && !exclude.some((p) => matchesGlob(f, p))))
}

// The filter of monocart-coverage-reports: the first pattern that matches decides.
function keptByMonocart(scope: Scope): Set<string> {
    const entries = Object.entries(loadWithScope<Record<string, boolean>>('mcr.config.mjs', scope, '.sourceFilter'))
    return new Set(SRC.filter((f) => entries.find(([p]) => matchesGlob(f, p))?.[1] === true))
}

function sorted(files: Iterable<string>): string[] {
    return [...files].sort()
}

describe('CoveragePartition', () => {
    const derived = derivedScopes()
    const expected = (scope: Scope): string[] => sorted(MEASURED.filter((f) => derived.get(f) === scope))

    test('the-imports-are-read-by-the-parser-not-in-the-comments', () => {
        // Its names are all types, each with a comment that says `… from 'ts-sql-query'`: `export { type … }` still
        // loads the module under verbatimModuleSyntax
        expect(importsOf('src/exports/v1/Connection.ts', new Set(MEASURED))).toEqual(['src/exports/v2/index.ts'])
        expect(importsOf('src/exports/v2/index.ts', new Set(MEASURED)).length).toBeGreaterThan(10)
    })

    test('the-imports-give-each-scope-files', () => {
        for (const scope of SCOPES) expect(expected(scope).length).toBeGreaterThan(0)
        // What every query runs through stays in the library even though only the runners import it.
        expect(derived.get('src/queryRunners/queryRunnerParams.ts')).toBe('library')
        expect(derived.get('src/queryRunners/postgreSql/postgreSqlParamTypes.ts')).toBe('library')
        expect(derived.get('src/queryRunners/postgreSql/pgConfiguration.ts')).toBe('runners')
    })

    const sources: { name: string; kept: (scope: Scope) => Set<string> }[] = [
        { name: 'bun', kept: (scope) => keptByBun(ignorePatternsOf(scopedBunfig(scope))) },
        { name: 'vitest', kept: keptByVitest },
        { name: 'monocart', kept: keptByMonocart },
    ]

    for (const source of sources) {
        test(`${source.name}-splits-src-in-the-scopes-the-imports-give`, () => {
            const kept = new Map<Scope, Set<string>>()
            for (const scope of SCOPES) kept.set(scope, source.kept(scope))
            for (const scope of SCOPES) expect({ scope, files: sorted(kept.get(scope)!) }).toEqual({ scope, files: expected(scope) })
        })

        test(`${source.name}-puts-each-file-of-src-in-one-scope-and-src-undistributed-in-none`, () => {
            const count = new Map<string, Scope[]>()
            for (const scope of SCOPES) for (const f of source.kept(scope)) count.set(f, [...(count.get(f) ?? []), scope])
            expect(sorted([...count].filter(([, s]) => s.length > 1).map(([f, s]) => `${f}: ${s.join(', ')}`))).toEqual([])
            expect(sorted(MEASURED.filter((f) => !count.has(f)))).toEqual([])
            expect(sorted(UNDISTRIBUTED.filter((f) => count.has(f)))).toEqual([])
        })
    }
})
