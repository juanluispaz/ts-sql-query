// The folders of src/ follow an order of layers (src/CONVENTIONS.md, "Where each thing lives"): a module imports a
// value only from its level or a lower one, and a type from a higher level only when it is a contract (a folder of
// types only, a module that src/exports/v2/ re-exports from, or the contract of the SQL builder). This test reads the
// relative imports and re-exports of every module of src/ and fails on an import that goes up without being one of the
// exceptions listed below with their reason, on a `.ts` at the root of src/, on a folder without a level, on a
// re-export outside src/exports/ and src/undistributed/testing/, and on an import of src/undistributed/ from the
// library.

import { describe, expect, test } from '../../lib/testRunner.js'
import { modulesIn, SRC, srcPath, type Statement, statementsOf } from '../lib/srcModules.js'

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
    'errors/TsSqlError.ts -> values/plainObjects.ts':
        'the stack of an error writes a value that is not an Error with valueForMessage, and plainObjects imports nothing',
}

function folderOf(path: string): string {
    return path.split('/')[0]!
}

const modules = modulesIn(SRC).map(srcPath)
const statements = modulesIn(SRC).flatMap((path) => statementsOf(path))

const publicModules = new Set(statements.filter((statement) => statement.from.startsWith('exports/v2/')).map((statement) => statement.to))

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
        expect(modules.filter((module) => !module.includes('/'))).toEqual([])
    })

    test('every-folder-has-its-level', () => {
        const folders = [...new Set(modules.filter((module) => module.includes('/')).map(folderOf))]
        expect(folders.filter((folder) => folder !== 'undistributed' && LEVELS[folder] === undefined)).toEqual([])
    })

    test('no-import-of-a-value-goes-up', () => {
        const problems = statements.filter((statement) => statement.ofAValue && goesUp(statement) && EXCEPTIONS[keyOf(statement)] === undefined)
        expect(problems.map(keyOf)).toEqual([])
    })

    test('an-import-of-a-type-goes-up-only-to-a-contract', () => {
        const problems = statements.filter(
            (statement) => !statement.ofAValue && goesUp(statement) && !isContract(statement.to) && EXCEPTIONS[keyOf(statement)] === undefined,
        )
        expect(problems.map(keyOf)).toEqual([])
    })

    test('a-folder-of-types-only-is-imported-only-as-types', () => {
        const problems = statements.filter((statement) => statement.ofAValue && TYPES_ONLY.has(folderOf(statement.to)))
        expect(problems.map(keyOf)).toEqual([])
    })

    test('nothing-re-exports-outside-the-public-paths-and-the-helpers-of-the-tests', () => {
        const problems = statements.filter((statement) => statement.reExport && !RE_EXPORTERS.some((folder) => statement.from.startsWith(folder)))
        expect(problems.map(keyOf)).toEqual([])
    })

    test('the-library-does-not-import-undistributed', () => {
        const problems = statements.filter((statement) => folderOf(statement.to) === 'undistributed' && folderOf(statement.from) !== 'undistributed')
        expect(problems.map(keyOf)).toEqual([])
    })

    test('every-exception-is-still-needed', () => {
        const needed = new Set(statements.filter((statement) => goesUp(statement) && (statement.ofAValue || !isContract(statement.to))).map(keyOf))
        expect(Object.keys(EXCEPTIONS).filter((exception) => !needed.has(exception))).toEqual([])
    })
})
