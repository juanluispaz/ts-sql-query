// The folders of src/ follow an order of layers (src/CONVENTIONS.md, "Where each thing lives"): a module imports a
// value only from its level or a lower one, and a type from a higher level only when it is a contract (a folder of
// types only, a module that src/exports/v2/ re-exports from, or the contract of the SQL builder). This test reads the
// relative imports and re-exports of every module of src/ and fails on an import that goes up without being one of the
// exceptions listed below with their reason, on a `.ts` at the root of src/, on a folder without a level, on a
// re-export outside src/exports/ and src/undistributed/testing/, and on an import of src/undistributed/ from the
// library.

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, normalize, relative, sep } from 'node:path'
import { describe, expect, test } from '../../lib/testRunner.js'

const SRC = normalize(join(import.meta.dirname, '..', '..', '..', 'src'))

const LEVELS: Readonly<Record<string, number>> = {
    errors: 1,
    vocabulary: 1,
    values: 2,
    sqlDataTypes: 3,
    typeAdapters: 3,
    typeSystem: 4,
    nodes: 4,
    tables: 4,
    queryRunners: 5,
    sqlBuilders: 6,
    complexProjections: 7,
    expressions: 7,
    queryBuilders: 7,
    connections: 8,
    dynamic: 9,
    extras: 9,
    exports: 10,
}

const TYPES_ONLY = new Set(['vocabulary', 'complexProjections', 'expressions'])
const CONTRACTS_OF_THE_SQL_BUILDER = new Set(['sqlBuilders/SqlBuilder.ts', 'sqlBuilders/SqlBuildContext.ts'])
const RE_EXPORTERS = ['exports/', 'undistributed/testing/']

// The imports that go up and stay, each with its reason; the last test fails when one is no longer needed
const EXCEPTIONS: Readonly<Record<string, string>> = {
    'vocabulary/objectTypes.ts -> values/temporal/temporal.ts': 'The values a walk over a model by dotted path does not enter include the Temporal values, whose types are read from the global object in values/temporal/temporal.ts, the one module that names Temporal (PlainTemporalValues.test.ts)',
}

function modulesIn(folder: string): string[] {
    const result: string[] = []
    for (const name of readdirSync(folder)) {
        const path = join(folder, name)
        if (statSync(path).isDirectory()) {
            result.push(...modulesIn(path))
        } else if (name.endsWith('.ts') && !name.endsWith('.d.ts')) {
            result.push(path)
        }
    }
    return result
}

interface Statement {
    readonly from: string
    readonly to: string
    readonly reExport: boolean
    readonly ofAValue: boolean
}

const STATEMENT = /^(import|export)\s+(type\s+)?(?:(\*\s+as\s+\w+|\*|\w+)\s*,?\s*)?(?:\{([^}]*)\})?\s*(?:from\s+)?['"](\.[^'"]+)['"]/gm

function srcPath(path: string): string {
    return relative(SRC, path).split(sep).join('/')
}

function statementsOf(path: string): Statement[] {
    const text = readFileSync(path, 'utf8')
    const result: Statement[] = []
    for (const match of text.matchAll(STATEMENT)) {
        const names = (match[4] ?? '').split(',').map(name => name.trim()).filter(name => name !== '')
        const ofAValue = !match[2] && (match[3] !== undefined || names.length === 0 || names.some(name => !name.startsWith('type ')))
        const to = srcPath(normalize(join(dirname(path), match[5]!.replace(/\.js$/, '.ts'))))
        result.push({ from: srcPath(path), to, reExport: match[1] === 'export', ofAValue })
    }
    return result
}

function folderOf(path: string): string {
    return path.split('/')[0]!
}

const modules = modulesIn(SRC).map(srcPath)
const statements = modulesIn(SRC).flatMap(statementsOf)

const publicModules = new Set(statements.filter(statement => statement.from.startsWith('exports/v2/')).map(statement => statement.to))

function goesUp(statement: Statement): boolean {
    const from = folderOf(statement.from)
    const to = folderOf(statement.to)
    if (from === 'exports' || from === 'undistributed' || to === 'undistributed') {
        return false
    }
    return LEVELS[to]! > LEVELS[from]!
}

function isContract(module: string): boolean {
    return TYPES_ONLY.has(folderOf(module)) || publicModules.has(module) || CONTRACTS_OF_THE_SQL_BUILDER.has(module)
}

function keyOf(statement: Statement): string {
    return statement.from + ' -> ' + statement.to
}

describe('The layers of the folders of src/', () => {
    test('no-ts-file-at-the-root-of-src', () => {
        expect(modules.filter(module => !module.includes('/'))).toEqual([])
    })

    test('every-folder-has-its-level', () => {
        const folders = [...new Set(modules.filter(module => module.includes('/')).map(folderOf))]
        expect(folders.filter(folder => folder !== 'undistributed' && LEVELS[folder] === undefined)).toEqual([])
    })

    test('no-import-of-a-value-goes-up', () => {
        const problems = statements.filter(statement => statement.ofAValue && goesUp(statement) && EXCEPTIONS[keyOf(statement)] === undefined)
        expect(problems.map(keyOf)).toEqual([])
    })

    test('an-import-of-a-type-goes-up-only-to-a-contract', () => {
        const problems = statements.filter(statement => !statement.ofAValue && goesUp(statement) && !isContract(statement.to) && EXCEPTIONS[keyOf(statement)] === undefined)
        expect(problems.map(keyOf)).toEqual([])
    })

    test('nothing-re-exports-outside-the-public-paths-and-the-helpers-of-the-tests', () => {
        const problems = statements.filter(statement => statement.reExport && !RE_EXPORTERS.some(folder => statement.from.startsWith(folder)))
        expect(problems.map(keyOf)).toEqual([])
    })

    test('the-library-does-not-import-undistributed', () => {
        const problems = statements.filter(statement => folderOf(statement.to) === 'undistributed' && folderOf(statement.from) !== 'undistributed')
        expect(problems.map(keyOf)).toEqual([])
    })

    test('every-exception-is-still-needed', () => {
        const needed = new Set(statements.filter(statement => goesUp(statement) && (statement.ofAValue || !isContract(statement.to))).map(keyOf))
        expect(Object.keys(EXCEPTIONS).filter(exception => !needed.has(exception))).toEqual([])
    })
})
