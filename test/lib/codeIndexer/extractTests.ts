// Extract the test/ dimension, adapted for TEST questions: one row per
// test()/it() leaf (located in its matrix cell db × version × connector), plus
// the API names each leaf references. The test_ref ⋈ symbol/member join answers
// "which concrete tests exercise <symbol>, in which databases, saturated or
// not?" — the discovery/redundancy questions, at test() granularity.
//
// Parser only. Commented-out tests don't appear (they reference nothing at
// runtime); .skip/.todo/.fails are recorded with is_active = 0.

import * as ts from 'typescript/ast'
import { walkFiles } from './walk.js'
import { sourceFilesOf } from './resolve.js'
import type { IndexProgram, Resolver } from './resolve.js'
import type { Ids, TestBlockRow, TestRefRow } from './model.js'
import type { RowSink } from './db.js'

export interface Cell {
    db: string
    version: string
    connector: string
}

export function cellOf(relPath: string): Cell | null {
    // test/db/<db>/<version>/<connector>/<file>.test.ts
    // test/db/<db>/types.negative/<file>.test.ts
    const parts = relPath.split('/')
    if (parts[0] !== 'test' || parts[1] !== 'db') return null
    const db = parts[2]
    if (!db) return null
    if (parts[3] === 'types.negative') return { db, version: 'types.negative', connector: '' }
    const version = parts[3]
    const connector = parts[4]
    if (!version || !connector) return null
    return { db, version, connector }
}

// The tests outside the matrix: test/runners/<db>/… and test/environments/<db>/… index as blocks of
// their own suite, db = the folder (general for what is of no database), version = the suite.
export function suiteCellOf(relPath: string): Cell | null {
    const parts = relPath.split('/')
    if (parts[0] !== 'test' || (parts[1] !== 'runners' && parts[1] !== 'environments') || parts.length < 4) return null
    return { db: parts[2]!, version: parts[1], connector: '' }
}

const TEST_CALL = /^(test|it)$/
const INACTIVE_TAIL = /^(skip|todo|fails|skipIf)$/

// Resolve a test()/it()[.modifier] call: returns {name, active} or null. A modifier that takes its own
// arguments first is curried: `test.skipIf(cond)(name, fn)`, `test.each(table)(name, fn)`.
export function asTestCall(call: ts.CallExpression): { active: boolean } | null {
    let expr = call.expression
    let active = true
    if (ts.isCallExpression(expr)) expr = expr.expression
    if (ts.isPropertyAccessExpression(expr)) {
        const tail = expr.name.text
        if (INACTIVE_TAIL.test(tail)) active = false
        // unwrap chained modifiers (test.skip.each etc.) down to the head
        while (ts.isPropertyAccessExpression(expr)) expr = expr.expression
    }
    if (ts.isIdentifier(expr) && TEST_CALL.test(expr.text)) return { active }
    return null
}

export function describeName(call: ts.CallExpression): string | null {
    let expr = call.expression
    while (ts.isPropertyAccessExpression(expr)) expr = expr.expression
    if (ts.isIdentifier(expr) && expr.text === 'describe') {
        const arg = call.arguments[0]
        if (arg && ts.isStringLiteralLikeNode(arg)) return arg.text
    }
    return null
}

export function firstStringArg(call: ts.CallExpression): string | null {
    const a = call.arguments[0]
    return a && ts.isStringLiteralLikeNode(a) ? a.text : null
}

// The name of a test: its literal, or the source of the expression that builds it
// (`name + '-as-the-filter-of-a-column'`, a template literal with substitutions).
function testNameOf(call: ts.CallExpression, sf: ts.SourceFile): string | null {
    const literal = firstStringArg(call)
    if (literal !== null) return literal
    const a = call.arguments[0]
    return a && !ts.isArrowFunction(a) && !ts.isFunctionExpression(a) ? a.getText(sf) : null
}

// A helper of the suites outside the matrix that declares the tests itself (`describeRunnerContract`,
// `describeSyntheticErrors`, `describeLocalTemporalValuesInAnyZone`…): its tests have no `test()` in the
// file, so the call is the block, named after the helper and its label.
const DESCRIBE_HELPER = /^describe[A-Z]/
function describeHelperBlockName(call: ts.CallExpression, sf: ts.SourceFile): string | null {
    if (!ts.isIdentifier(call.expression) || !DESCRIBE_HELPER.test(call.expression.text)) return null
    const first = call.arguments[0]
    let label: ts.Node | undefined = first
    if (first && ts.isObjectLiteralExpression(first)) {
        const prop = first.properties.find((p) => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === 'label')
        label = prop && ts.isPropertyAssignment(prop) ? prop.initializer : undefined
    }
    const text = !label ? '' : ts.isStringLiteralLikeNode(label) ? label.text : label.getText(sf)
    return `${call.expression.text}(${text})`
}

// `import { X as Y }`: the local name Y → the name X it imports. A ref to Y is a ref to X.
export function importAliasesOf(sf: ts.SourceFile): Map<string, string> {
    const out = new Map<string, string>()
    for (const st of sf.statements) {
        if (!ts.isImportDeclaration(st)) continue
        const named = st.importClause?.namedBindings
        if (!named || !ts.isNamedImports(named)) continue
        for (const el of named.elements) if (el.propertyName) out.set(el.name.text, el.propertyName.text)
    }
    return out
}

// Collect referenced API-ish names within a node, ONE entry per OCCURRENCE with
// its 1-based line/col AND the token node (so the caller can checker-resolve it):
// bare identifiers and property-access member names (the fluent `.selectFrom`,
// `.groupBy`). Positions are taken against `sf`, so when `node` is a sub-tree of the
// whole file the coordinates are file-absolute. Filtering to real API names happens
// at query time via the join (name-based) or via the resolved FK (exact). A local alias
// of an import is recorded under the name it imports.
export interface RefPos {
    name: string
    line: number
    col: number
    node: ts.Node
}
export function collectRefPositions(node: ts.Node, sf: ts.SourceFile, knownNames?: ReadonlySet<string>): RefPos[] {
    const out: RefPos[] = []
    const aliases = importAliasesOf(sf)
    const at = (token: ts.Node, name: string): void => {
        if (knownNames && !knownNames.has(name)) return // nothing in the index has that name: no query can use the ref
        const lc = sf.getLineAndCharacterOfPosition(token.getStart(sf))
        out.push({ name, line: lc.line + 1, col: lc.character + 1, node: token })
    }
    const visit = (n: ts.Node): void => {
        if (ts.isPropertyAccessExpression(n)) {
            at(n.name, n.name.text)
            visit(n.expression)
            return
        }
        if (ts.isIdentifier(n)) at(n, aliases.get(n.text) ?? n.text)
        n.forEachChild(visit)
    }
    visit(node)
    return out
}

// The rows of one file, with the tokens of its refs to resolve.
interface FileRows {
    blocks: TestBlockRow[]
    refs: TestRefRow[]
    tokens: ts.Node[]
}

function processFile(relPath: string, sf: ts.SourceFile, ids: Ids, out: FileRows, knownNames: ReadonlySet<string>): void {
    const cell = cellOf(relPath) ?? suiteCellOf(relPath)!

    const stack: string[] = []
    const pushBlock = (node: ts.CallExpression, name: string, active: boolean, refsOf: ts.Node | undefined): void => {
        const s = sf.getLineAndCharacterOfPosition(node.getStart(sf))
        const e = sf.getLineAndCharacterOfPosition(node.getEnd())
        const blockId = ids.next()
        out.blocks.push({
            id: blockId,
            file: relPath,
            db: cell.db,
            version: cell.version,
            connector: cell.connector,
            name: [...stack, name].join(' > '),
            start_line: s.line + 1,
            end_line: e.line + 1,
            is_active: active ? 1 : 0,
        })
        if (!refsOf) return
        for (const r of collectRefPositions(refsOf, sf, knownNames)) {
            out.refs.push({ test_block_id: blockId, symbol_name: r.name, line: r.line, col: r.col, resolved_symbol_id: null, resolved_member_id: null })
            out.tokens.push(r.node)
        }
    }
    const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node)) {
            const helper = describeHelperBlockName(node, sf)
            if (helper !== null) {
                pushBlock(node, helper, true, node)
                return
            }
            const dn = describeName(node)
            if (dn !== null) {
                stack.push(dn)
                const cb = node.arguments.find((a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a))
                if (cb) cb.forEachChild(visit)
                stack.pop()
                return
            }
            const tc = asTestCall(node)
            if (tc) {
                const tname = testNameOf(node, sf)
                if (tname !== null)
                    pushBlock(
                        node,
                        tname,
                        tc.active,
                        node.arguments.find((a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a)),
                    )
                return
            }
        }
        node.forEachChild(visit)
    }
    visit(sf)
}

/**
 * Rows go to the caller's sinks as they are detected — the refs dimension is >3.5M rows and
 * grows with the matrix, so the build streams it rather than holding it all. A plain array
 * is a valid sink too (see verify.ts, which needs every row in hand).
 *
 * Per file the block is pushed before its own refs, so a sink pair that flushes blocks
 * before refs never writes a ref whose test_block parent is missing.
 */
export async function extractTests(
    ip: IndexProgram,
    resolver: Resolver,
    ids: Ids,
    testBlocks: RowSink<TestBlockRow>,
    testRefs: RowSink<TestRefRow>,
): Promise<void> {
    // The autogenerated documentation cells are a SEPARATE world (extractDocTests.ts,
    // doc_test_block/doc_test_ref) — keep them out of the hand-written matrix dimension.
    // A file the program left out as the twin of another (same database, same text) gets the
    // rows of its representative, right after them.
    const twinFiles = new Set<string>()
    for (const list of ip.twins.values()) for (const t of list) twinFiles.add(t)
    const files = [
        ...walkFiles('test/db', '.test.ts')
            .sort()
            .filter((f) => {
                const cell = cellOf(f)
                return cell !== null && cell.connector !== 'documentation' && !twinFiles.has(f)
            }),
        ...walkFiles('test/runners', '.test.ts').sort(),
        ...walkFiles('test/environments', '.test.ts').sort(),
    ]
    // A chunk of files at a time: walked in order (so the ids follow the files), their refs
    // resolved together, then handed to the sinks in order.
    const CHUNK = 32
    for (let start = 0; start < files.length; start += CHUNK) {
        const chunk = await sourceFilesOf(ip, files.slice(start, start + CHUNK))
        const rows = chunk.map(({ rel, sf }) => {
            const out: FileRows = { blocks: [], refs: [], tokens: [] }
            processFile(rel, sf, ids, out, resolver.knownNames)
            return out
        })
        const resolved = await Promise.all(rows.map((r) => resolver.resolveMany(r.tokens)))
        for (let k = 0; k < rows.length; k++) {
            const { blocks, refs } = rows[k]!
            const res = resolved[k]!
            for (const b of blocks) testBlocks.push(b)
            for (let i = 0; i < refs.length; i++) {
                const r = res[i]
                refs[i]!.resolved_symbol_id = r?.symbol_id ?? null
                refs[i]!.resolved_member_id = r?.member_id ?? null
                testRefs.push(refs[i]!)
            }
            for (const twin of ip.twins.get(chunk[k]!.rel) ?? []) {
                const cell = cellOf(twin)!
                const idOf = new Map<number, number>()
                for (const b of blocks) {
                    const id = ids.next()
                    idOf.set(b.id, id)
                    testBlocks.push({ ...b, id, file: twin, db: cell.db, version: cell.version, connector: cell.connector })
                }
                for (const r of refs) testRefs.push({ ...r, test_block_id: idOf.get(r.test_block_id)! })
            }
        }
    }
}
