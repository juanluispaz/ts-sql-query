// The folders of src/ follow an order of layers (src/CONVENTIONS.md, "Where each thing lives"): a module imports a
// value only from its level or a lower one, and a type from a higher level only when it is a contract (a folder of
// types only, a module that src/exports/v2/ re-exports from, or the contract of the SQL builder), and two folders of
// the same level never import each other, directly or through a third folder of the level, but those of the level
// coupled on purpose. This test reads the relative imports and re-exports of every module of src/ and fails on an
// import that goes up without being one of the exceptions listed below with their reason, on a cycle between the
// folders of a level, on a `.ts` at the root of src/, on a folder without a level, on a re-export outside
// src/exports/ and src/undistributed/testing/, and on an import of src/undistributed/ from the library.

import { describe, expect, test } from '../../lib/testRunner.js'
import { modulesIn, SRC, srcPath, type Statement, statementsOf } from '../lib/srcModules.js'

const LEVELS: Readonly<Record<string, number>> = {
    objects: 0,
    errors: 1,
    vocabulary: 1,
    values: 1,
    sqlDataTypes: 2,
    typeAdapters: 2,
    typeSystem: 3,
    nodes: 3,
    tables: 3,
    queryRunners: 4,
    sqlBuilders: 5,
    complexProjections: 6,
    expressions: 6,
    queryBuilders: 6,
    connections: 7,
    dynamic: 8,
    extras: 8,
    exports: 9,
}

// The level whose folders import each other on purpose: a value source is its data type plus its node, and a table and
// its columns know each other (src/CONVENTIONS.md §7)
const COUPLED_LEVEL = 3

const TYPES_ONLY = new Set(['vocabulary', 'complexProjections', 'expressions'])
const CONTRACTS_OF_THE_SQL_BUILDER = new Set(['sqlBuilders/SqlBuilder.ts', 'sqlBuilders/SqlBuildContext.ts'])
const RE_EXPORTERS = ['exports/', 'undistributed/testing/']

// The imports that go up and stay, each with its reason; the last test fails when one is no longer needed
const EXCEPTIONS: Readonly<Record<string, string>> = {}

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

/** The groups of more than one node that reach each other through the edges (Tarjan), each sorted, by its first node */
function cyclesOf(edges: ReadonlyMap<string, ReadonlySet<string>>): string[][] {
    const index = new Map<string, number>()
    const low = new Map<string, number>()
    const stack: string[] = []
    const onStack = new Set<string>()
    const result: string[][] = []
    const visit = (node: string): void => {
        index.set(node, index.size)
        low.set(node, index.get(node)!)
        stack.push(node)
        onStack.add(node)
        for (const next of edges.get(node) ?? []) {
            if (!index.has(next)) {
                visit(next)
                low.set(node, Math.min(low.get(node)!, low.get(next)!))
            } else if (onStack.has(next)) {
                low.set(node, Math.min(low.get(node)!, index.get(next)!))
            }
        }
        if (low.get(node) === index.get(node)) {
            const group: string[] = []
            let member: string
            do {
                member = stack.pop()!
                onStack.delete(member)
                group.push(member)
            } while (member !== node)
            if (group.length > 1) {
                result.push(group.sort())
            }
        }
    }
    for (const node of [...edges.keys()].sort()) {
        if (!index.has(node)) {
            visit(node)
        }
    }
    return result.sort((a, b) => a[0]!.localeCompare(b[0]!))
}

/** The imports, of a value or of a type, between two folders of the same level, as edges between the folders */
function importsWithinALevel(): Map<string, Set<string>> {
    const edges = new Map<string, Set<string>>()
    for (const statement of statements) {
        const from = folderOf(statement.from)
        const to = folderOf(statement.to)
        const level = LEVELS[from]
        if (from === to || level === undefined || level === COUPLED_LEVEL || LEVELS[to] !== level) {
            continue
        }
        let targets = edges.get(from)
        if (targets === undefined) {
            targets = new Set()
            edges.set(from, targets)
        }
        targets.add(to)
    }
    return edges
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

    test('no-cycle-between-the-folders-of-a-level', () => {
        // Solved by moving down a level the concept both folders need, never with an exception
        expect(cyclesOf(importsWithinALevel())).toEqual([])
    })

    test('a-cycle-is-found-directly-and-through-a-third-folder', () => {
        const edges = (pairs: readonly (readonly [string, string])[]): Map<string, Set<string>> => {
            const result = new Map<string, Set<string>>()
            for (const [from, to] of pairs) {
                result.set(from, (result.get(from) ?? new Set()).add(to))
            }
            return result
        }
        expect(cyclesOf(edges([['values', 'errors']]))).toEqual([])
        expect(
            cyclesOf(
                edges([
                    ['values', 'errors'],
                    ['errors', 'values'],
                ]),
            ),
        ).toEqual([['errors', 'values']])
        expect(
            cyclesOf(
                edges([
                    ['a', 'b'],
                    ['b', 'c'],
                    ['c', 'a'],
                    ['c', 'd'],
                    ['e', 'f'],
                ]),
            ),
        ).toEqual([['a', 'b', 'c']])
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
