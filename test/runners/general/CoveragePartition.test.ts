// The scopes of the coverage (`--coverage-scope library | runners | mappers | all`) split src/ in three: no file of
// src/ is in two of library, runners and mappers, and every one is in a scope but those of src/undistributed/, which
// no scope measures. test/lib/coverage/scopes.ts writes them once for bun, vitest and monocart; bunfig.toml keeps
// the library scope as a static copy.
//
// The files of the folders of the databases under src/queryRunners/ (not a runner, not an error mapper) are the
// library's when the library reaches them through its imports without going through a runner: a list scopes.ts
// writes by hand, derived here from the imports of src/.

import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { dirname, join, matchesGlob, normalize, relative } from 'node:path'
import * as ts from 'typescript/ast'
import { bunIgnorePatterns, globsOf, scopeOf, SCOPES, vitestCoverageFiles, type Scope } from '../../lib/coverage/scopes.js'
import { afterAll, describe, expect, test } from '../../lib/testRunner.js'
import { closeSharedTsApi, parseSourceFiles, sharedTsApi } from '../../lib/tsApi.js'

const ROOT = normalize(join(import.meta.dirname, '..', '..', '..'))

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

// write_scoped_bunfig runs the module with bun: under vitest on Node bun may be missing
const BUN_ON_THE_PATH = spawnSync('bun', ['--version'], { encoding: 'utf8' }).status === 0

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
function derivedScopes(): Map<string, Exclude<Scope, 'all'>> {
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
    const scopes = new Map<string, Exclude<Scope, 'all'>>()
    for (const f of MEASURED) scopes.set(f, isMapper(f) ? 'mappers' : library.has(f) ? 'library' : 'runners')
    return scopes
}

function ignorePatternsOf(bunfig: string): string[] {
    const line = /^coveragePathIgnorePatterns = (\[.*\])$/m.exec(bunfig)
    if (!line) throw new Error('no coveragePathIgnorePatterns in the bunfig')
    return JSON.parse(line[1]!) as string[]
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
        for (const scope of ['library', 'runners', 'mappers'] as const) expect(expected(scope).length).toBeGreaterThan(0)
        // What every query runs through stays in the library even though only the runners import it.
        expect(derived.get('src/queryRunners/queryRunnerParams.ts')).toBe('library')
        expect(derived.get('src/queryRunners/postgreSql/postgreSqlParamTypes.ts')).toBe('library')
        expect(derived.get('src/queryRunners/postgreSql/pgConfiguration.ts')).toBe('runners')
    })

    test('scopes-puts-each-file-of-src-where-its-imports-put-it', () => {
        const differ = MEASURED.filter((f) => scopeOf(f) !== derived.get(f)).map((f) => `${f}: ${scopeOf(f)} instead of ${derived.get(f)}`)
        expect(differ).toEqual([])
        expect(UNDISTRIBUTED.filter((f) => scopeOf(f) !== null)).toEqual([])
    })

    test('the-globs-of-each-scope-keep-its-files-and-leave-the-others', () => {
        for (const scope of SCOPES) {
            const { kept, left } = globsOf(scope)
            const keptFiles = SRC.filter((f) => kept.some((p) => matchesGlob(f, p)))
            const leftFiles = SRC.filter((f) => left.some((p) => matchesGlob(f, p)))
            const files = scope === 'all' ? sorted(MEASURED) : expected(scope)
            expect({ scope, kept: sorted(keptFiles) }).toEqual({ scope, kept: files })
            expect({ scope, left: sorted(leftFiles) }).toEqual({ scope, left: sorted(SRC.filter((f) => !files.includes(f))) })
        }
    })

    test('bunfig-toml-is-the-copy-of-the-library-scope', () => {
        // When it fails, the line to write is `bun test/lib/coverage/scopes.ts bun-ignore library`
        expect(ignorePatternsOf(readFileSync(join(ROOT, 'bunfig.toml'), 'utf8'))).toEqual(bunIgnorePatterns('library'))
    })

    test('vitest-measures-the-library-by-exclusion-and-the-other-scopes-by-inclusion', () => {
        // Without an include, the report of the library lists only the files the tests load (`tests <coord>`)
        expect(vitestCoverageFiles('library')).toEqual({ exclude: bunIgnorePatterns('library') })
        for (const scope of ['runners', 'mappers', 'all'] as const) expect(vitestCoverageFiles(scope)).toEqual({ include: globsOf(scope).kept })
    })

    test.skipIf(!BUN_ON_THE_PATH)('write-scoped-bunfig-writes-the-ignore-patterns-of-the-scope', () => {
        const run = spawnSync('bash', ['-c', 'source scripts/_test-common.sh && write_scoped_bunfig runners'], { cwd: ROOT, encoding: 'utf8' })
        expect({ status: run.status, stderr: run.stderr }).toEqual({ status: 0, stderr: '' })
        const file = run.stdout.trim()
        try {
            const bunfig = readFileSync(file, 'utf8')
            expect(ignorePatternsOf(bunfig)).toEqual(bunIgnorePatterns('runners'))
            expect(bunfig.replace(/^coveragePathIgnorePatterns = .*$/m, '')).toBe(
                readFileSync(join(ROOT, 'bunfig.toml'), 'utf8').replace(/^coveragePathIgnorePatterns = .*$/m, ''),
            )
        } finally {
            rmSync(dirname(file), { recursive: true, force: true })
        }
    })
})
