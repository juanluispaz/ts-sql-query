// The scopes of the coverage (`--coverage-scope library | runners | mappers | all`): which files of src/ each
// one measures, written once for the three tools that measure. vitest.config.ts and mcr.config.mjs import it;
// write_scoped_bunfig of scripts/_test-common.sh runs it (`bun test/lib/coverage/scopes.ts bun-ignore <scope>`)
// to write the bunfig of a scope; bunfig.toml keeps the `library` scope as a static copy, because bun reads it
// before any code runs and its parallel workers read no other. test/runners/general/CoveragePartition.test.ts
// checks the partition against the imports of src/ and the copy of bunfig.toml.
//
// mcr.config.mjs imports it with the native loader of the runtime: under Node it needs the type stripping of
// Node 22.18 or later (erasable syntax only, and no import of another .ts file).

import { readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export type Scope = 'library' | 'runners' | 'mappers' | 'all'
export const SCOPES: readonly Scope[] = ['library', 'runners', 'mappers', 'all']

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

// The files of the folders of the databases under src/queryRunners/ the library binds every parameter with
// (queryRunnerParams.ts imports them, and they import the other two): the library's, not the runners'. The
// other files of those folders are the runners'.
const LIBRARY_FILES_OF_THE_RUNNERS: ReadonlySet<string> = new Set([
    'src/queryRunners/postgreSql/postgreSqlParamTypes.ts',
    'src/queryRunners/postgreSql/postgreSqlDateTimeText.ts',
    'src/queryRunners/postgreSql/postgreSqlIdentifiers.ts',
    'src/queryRunners/mySqlMariaDB/mySqlMariaDBParamTypes.ts',
    'src/queryRunners/mySqlMariaDB/mySqlMariaDBIdentifiers.ts',
    'src/queryRunners/sqlServer/sqlServerParamTypes.ts',
    'src/queryRunners/oracle/oracleParamTypes.ts',
    'src/queryRunners/oracle/oracleParamMetadata.ts',
])

/** The scope of a file of src/ (its path from the root of the repository), or null for src/undistributed/, which no scope measures. */
export function scopeOf(file: string): Exclude<Scope, 'all'> | null {
    if (file.startsWith('src/undistributed/')) return null
    if (file.includes('/errorMappers/')) return 'mappers'
    if (!file.startsWith('src/queryRunners/')) return 'library'
    if (file.split('/').length === 3) return file.endsWith('QueryRunner.ts') ? 'runners' : 'library'
    return LIBRARY_FILES_OF_THE_RUNNERS.has(file) ? 'library' : 'runners'
}

function isIn(file: string, scope: Scope): boolean {
    const own = scopeOf(file)
    return scope === 'all' ? own !== null : own === scope
}

function filesUnder(dir: string): string[] {
    return readdirSync(join(ROOT, dir))
        .sort()
        .flatMap((name) => {
            const path = `${dir}/${name}`
            if (statSync(join(ROOT, path)).isDirectory()) return filesUnder(path)
            return name.endsWith('.ts') ? [path] : []
        })
}

/**
 * The globs of the files of src/ a scope keeps and of those it leaves out, from the tree of src/: a folder whose
 * files all go the same way is one `<folder>/**`, and so are the query runners of a folder
 * (`<folder>/*QueryRunner.ts`, so a new one needs no new glob); the rest is listed file by file.
 */
export function globsOf(scope: Scope): { kept: string[]; left: string[] } {
    const kept: string[] = []
    const left: string[] = []
    const walk = (dir: string): void => {
        const names = readdirSync(join(ROOT, dir)).sort()
        const runners = names.filter((name) => name.endsWith('QueryRunner.ts'))
        const runnersIn = runners.filter((name) => isIn(`${dir}/${name}`, scope)).length
        const runnersTogether = runners.length > 1 && (runnersIn === 0 || runnersIn === runners.length)
        if (runnersTogether) (runnersIn === 0 ? left : kept).push(`${dir}/*QueryRunner.ts`)
        for (const name of names) {
            const path = `${dir}/${name}`
            if (statSync(join(ROOT, path)).isDirectory()) {
                const files = filesUnder(path)
                if (files.length === 0) continue
                const inScope = files.filter((f) => isIn(f, scope)).length
                if (inScope === files.length) kept.push(`${path}/**`)
                else if (inScope === 0) left.push(`${path}/**`)
                else walk(path)
            } else if (name.endsWith('.ts') && !(runnersTogether && name.endsWith('QueryRunner.ts'))) {
                ;(isIn(path, scope) ? kept : left).push(path)
            }
        }
    }
    walk('src')
    return { kept, left }
}

/** The ignore patterns of bun for a scope (`coveragePathIgnorePatterns` of its bunfig). */
export function bunIgnorePatterns(scope: Scope): string[] {
    return ['test/**', ...globsOf(scope).left]
}

/**
 * The files of `test.coverage` of vitest for a scope. `library` gives `exclude` and no `include`, so its report lists
 * only the files the tests load, as bun's and monocart's do: `tests <coord>` reports on what that cell reaches. The
 * other scopes give `include`, because their files are a small part of src/.
 */
export function vitestCoverageFiles(scope: Scope): { include: string[] } | { exclude: string[] } {
    return scope === 'library' ? { exclude: bunIgnorePatterns(scope) } : { include: globsOf(scope).kept }
}

/** The filter of monocart-coverage-reports for a scope (`sourceFilter` / `entryFilter`): the first pattern that matches decides. */
export function monocartFilter(scope: Scope): Record<string, boolean> {
    return {
        '**/node_modules/**': false,
        '**/test/**': false,
        ...Object.fromEntries(globsOf(scope).kept.map((glob) => [`**/${glob}`, true])),
        '**/src/**': false,
    }
}

/** The scope the tests CLI chose (`--coverage-scope`, TS_SQL_QUERY_COVERAGE_SCOPE), `library` when none. */
export function chosenScope(): Scope {
    const scope = process.env['TS_SQL_QUERY_COVERAGE_SCOPE'] ?? 'library'
    const known = SCOPES.find((s) => s === scope)
    if (!known) throw new Error(`unknown coverage scope '${scope}': use ${SCOPES.join(', ')}`)
    return known
}

// `bun test/lib/coverage/scopes.ts bun-ignore <scope>`: the ignore patterns of the scope as a TOML array.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [command, scope] = process.argv.slice(2)
    const known = SCOPES.find((s) => s === scope)
    if (command !== 'bun-ignore' || !known) {
        console.error(`usage: scopes.ts bun-ignore <${SCOPES.join('|')}>`)
        process.exit(2)
    }
    process.stdout.write(JSON.stringify(bunIgnorePatterns(known)) + '\n')
}
