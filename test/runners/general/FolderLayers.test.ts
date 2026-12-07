// The folders of src/ follow an order of layers (src/CONVENTIONS.md, "Where each thing lives"): a module imports a
// value only from its level or a lower one, and a type from a higher level only when it is a contract (a folder of
// types only, a module that src/exports/v2/ re-exports from, or the contract of the SQL builder), and two folders of
// the same level never import each other, directly or through a third folder of the level, but the pairs of level 3
// coupled on purpose, listed below with their reason. This test reads the relative imports and re-exports of every
// module of src/ and fails on an import that goes up without being one of the exceptions listed below with their
// reason, on a cycle between the folders of a level, on a `.ts` at the root of src/, on a folder without a level, on a
// re-export outside src/exports/ and src/undistributed/testing/, and on an import of src/undistributed/ from the
// library.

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

// The pairs of folders of level 3 that import each other on purpose (src/CONVENTIONS.md §7), each with its reason; a
// cycle with any other import between the folders of a level fails, and the last test fails when a pair no longer
// imports each other both ways
const COUPLED: Readonly<Record<string, string>> = {
    'nodes <-> typeSystem': 'a value source is its data type plus its node',
    'nodes <-> tables': 'a column is a node, and a node knows the table or view of its columns',
    'tables <-> typeSystem': 'a column is created with its data type, and a value source knows the table or view it belongs to',
}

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

function pairOf(from: string, to: string): string {
    return from < to ? from + ' <-> ' + to : to + ' <-> ' + from
}

/** The imports, of a value or of a type, between two folders of the same level, as edges between the folders */
function importsWithinALevel(imports: readonly (readonly [string, string])[], levels: Readonly<Record<string, number>> = LEVELS): Map<string, Set<string>> {
    const edges = new Map<string, Set<string>>()
    for (const [from, to] of imports) {
        const level = levels[from]
        if (from === to || level === undefined || levels[to] !== level) {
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

/** The cycles between the folders of a level with an import that isn't of a coupled pair */
function forbiddenCycles(edges: ReadonlyMap<string, ReadonlySet<string>>): string[][] {
    return cyclesOf(edges).filter((group) =>
        group.some((from) => [...(edges.get(from) ?? [])].some((to) => group.includes(to) && COUPLED[pairOf(from, to)] === undefined)),
    )
}

const folderImports = statements.map((statement) => [folderOf(statement.from), folderOf(statement.to)] as const)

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
        // Solved by moving down a level the concept both folders need, never with a new coupled pair
        expect(forbiddenCycles(importsWithinALevel(folderImports))).toEqual([])
    })

    test('a-new-cycle-in-the-coupled-level-is-found', () => {
        const levels = { ...LEVELS, newFolder: 3 }
        expect(
            forbiddenCycles(
                importsWithinALevel(
                    [
                        ['nodes', 'tables'],
                        ['tables', 'nodes'],
                        ['typeSystem', 'nodes'],
                        ['nodes', 'typeSystem'],
                    ],
                    levels,
                ),
            ),
        ).toEqual([])
        expect(
            forbiddenCycles(
                importsWithinALevel(
                    [
                        ['nodes', 'newFolder'],
                        ['newFolder', 'nodes'],
                    ],
                    levels,
                ),
            ),
        ).toEqual([['newFolder', 'nodes']])
        expect(
            forbiddenCycles(
                importsWithinALevel(
                    [
                        ['nodes', 'newFolder'],
                        ['newFolder', 'tables'],
                        ['tables', 'nodes'],
                    ],
                    levels,
                ),
            ),
        ).toEqual([['newFolder', 'nodes', 'tables']])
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

    test('every-coupled-pair-still-imports-each-other', () => {
        const edges = importsWithinALevel(folderImports)
        const coupled = Object.keys(COUPLED).filter((pair) => {
            const [a = '', b = ''] = pair.split(' <-> ')
            return edges.get(a)?.has(b) === true && edges.get(b)?.has(a) === true
        })
        expect(coupled).toEqual(Object.keys(COUPLED))
    })

    test('every-exception-is-still-needed', () => {
        const needed = new Set(statements.filter((statement) => goesUp(statement) && (statement.ofAValue || !isContract(statement.to))).map(keyOf))
        expect(Object.keys(EXCEPTIONS).filter((exception) => !needed.has(exception))).toEqual([])
    })
})
