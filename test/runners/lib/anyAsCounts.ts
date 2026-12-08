// The `any`, the casts, the `instanceof`, the type predicates and the calls to a generic bridge of each module of src/:
// the ratchet of AnyAsBaseline.test.ts, which keeps them from growing back. Run on its own with `--write` it lowers the
// baseline to the counts of today (`bun test/runners/lib/anyAsCounts.ts --write`), and refuses to write when a module
// has more than its line: raising a line needs `--raise <module>` for that module (its path relative to src/, one flag
// per module), and a reason written in the commit.

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as ts from 'typescript/ast'
import type { Checker, Program } from 'typescript/async'
import { openProgram, openTsApi } from '../../lib/tsApi.js'
import { modulesIn, ROOT, SRC, srcPath } from './srcModules.js'

export const BASELINE = join(ROOT, 'test', 'runners', 'general', 'anyAsBaseline.json')

export interface Counts {
    /** Every `any` written as a type: an annotation, a type argument, `any[]`, `Record<K, any>`, `as any` */
    readonly any: number
    /** Every cast (`x as T`, `<T>x`), but `as const` */
    readonly as: number
    /** Every `x instanceof C` */
    readonly instanceof: number
    /** Every type predicate (`x is T`, `asserts x is T`, `asserts x`): a function that says what its value is, unchecked */
    readonly predicate: number
    /**
     * Every call to a function of src/ with a type parameter that appears in its return type and in none of its
     * parameters (`asPublicValueSource<VS>(node): VS`): the caller chooses what it gives, a cast without `as` in the call
     */
    readonly bridgeCall: number
}

export type CountsByFile = Record<string, Counts>

export const KINDS = ['any', 'as', 'instanceof', 'predicate', 'bridgeCall'] as const

export const NONE: Counts = { any: 0, as: 0, instanceof: 0, predicate: 0, bridgeCall: 0 }

function isAsConst(type: ts.TypeNode): boolean {
    return ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName) && type.typeName.text === 'const'
}

/** The counts of one parsed module that its syntax gives: all but the calls to a generic bridge */
export function countsOf(source: ts.SourceFile): Counts {
    let any = 0
    let as = 0
    let instanceOf = 0
    let predicate = 0
    const visit = (node: ts.Node): void => {
        if (node.kind === ts.SyntaxKind.AnyKeyword) {
            any++
        } else if ((ts.isAsExpression(node) || ts.isTypeAssertion(node)) && !isAsConst(node.type)) {
            as++
        } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword) {
            instanceOf++
        } else if (ts.isTypePredicateNode(node)) {
            predicate++
        }
        node.forEachChild(visit)
    }
    visit(source)
    return { any, as, instanceof: instanceOf, predicate, bridgeCall: 0 }
}

/** The names of the types a type written refers to by a plain name (`T`, `Promise<T>`, `{ a: T }`) */
function typeNamesIn(node: ts.Node | undefined, names: Set<string>): void {
    if (!node) {
        return
    }
    const visit = (current: ts.Node): void => {
        if (ts.isTypeReferenceNode(current) && ts.isIdentifier(current.typeName)) {
            names.add(current.typeName.text)
        }
        current.forEachChild(visit)
    }
    visit(node)
}

/**
 * The type parameters of a signature (a function, a method, a function type, a call signature) that appear in its
 * return type and in none of its parameters: what the caller chooses and nothing it passes checks. Without a return
 * type written, every type parameter that no parameter has: the return the compiler infers is where it can be (an
 * unused one is an error of noUnusedParameters)
 */
export function returnOnlyTypeParameters(node: ts.Node): string[] {
    if (!ts.isFunctionLike(node) || !node.typeParameters) {
        return []
    }
    const inParameters = new Set<string>()
    for (const parameter of node.parameters) {
        if (ts.isParameterDeclaration(parameter)) {
            typeNamesIn(parameter.type, inParameters)
        }
    }
    const inReturn = new Set<string>()
    typeNamesIn(node.type, inReturn)
    const result: string[] = []
    for (const parameter of node.typeParameters) {
        if (ts.isTypeParameterDeclaration(parameter) && !inParameters.has(parameter.name.text) && (!node.type || inReturn.has(parameter.name.text))) {
            result.push(parameter.name.text)
        }
    }
    return result
}

/**
 * The names a module calls a generic bridge by, besides its own: an import under another name
 * (`import { bridge as b }`) and a variable that holds it (`const b = bridge`, `const b = Holder.of`)
 */
function localNamesOf(source: ts.SourceFile, names: ReadonlySet<string>): Set<string> {
    const result = new Set(names)
    const visit = (node: ts.Node): void => {
        if (ts.isImportSpecifier(node) && node.propertyName && ts.isIdentifier(node.propertyName) && names.has(node.propertyName.text)) {
            result.add(node.name.text)
        } else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
            const initializer = node.initializer
            const held = ts.isIdentifier(initializer) ? initializer.text : ts.isPropertyAccessExpression(initializer) ? initializer.name.text : undefined
            if (held !== undefined && names.has(held)) {
                result.add(node.name.text)
            }
        }
        node.forEachChild(visit)
    }
    visit(source)
    return result
}

/** The name a signature is called by: its own, or the one of the declaration whose type it is (`static of: <T>(…) => …`) */
function calledName(node: ts.Node): string | undefined {
    for (let current: ts.Node | undefined = node; current; current = current.parent) {
        const name = (current as { name?: ts.Node }).name
        if (name && (ts.isIdentifier(name) || ts.isPrivateIdentifier(name))) {
            return name.text
        }
        if (ts.isSourceFile(current)) {
            return undefined
        }
    }
    return undefined
}

/** The name a call calls: `f(…)`, `x.f(…)` */
function calleeName(call: ts.CallExpression): string | undefined {
    const callee = call.expression
    return ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : undefined
}

/**
 * The calls to a generic bridge of each module: a call whose resolved signature, declared in src/, has a type parameter
 * only in its return type. Only the calls by a name some such signature has are asked to the checker
 */
export async function bridgeCallsOf(program: Program, checker: Checker, files: readonly string[]): Promise<Map<string, number>> {
    const sources: ts.SourceFile[] = []
    for (const file of files) {
        const source = await program.getSourceFile(file)
        if (!source) {
            throw new Error(file + ': not in the program')
        }
        sources.push(source)
    }
    const names = new Set<string>()
    for (const source of sources) {
        const visit = (node: ts.Node): void => {
            if (returnOnlyTypeParameters(node).length > 0) {
                const name = calledName(node)
                if (name !== undefined) {
                    names.add(name)
                }
            }
            node.forEachChild(visit)
        }
        visit(source)
    }
    const srcFolder = SRC.toLowerCase() + '/'
    const result = new Map<string, number>()
    for (let i = 0; i < files.length; i++) {
        const calls: ts.CallExpression[] = []
        const namesInFile = localNamesOf(sources[i]!, names)
        const visit = (node: ts.Node): void => {
            if (ts.isCallExpression(node)) {
                const name = calleeName(node)
                if (name !== undefined && namesInFile.has(name)) {
                    calls.push(node)
                }
            }
            node.forEachChild(visit)
        }
        visit(sources[i]!)
        let count = 0
        for (const call of calls) {
            const handle = (await checker.getResolvedSignature(call)).declaration
            if (!handle || !handle.path.toLowerCase().startsWith(srcFolder)) {
                continue
            }
            const declaration = await handle.resolve()
            if (declaration && returnOnlyTypeParameters(declaration).length > 0) {
                count++
            }
        }
        if (count > 0) {
            result.set(files[i]!, count)
        }
    }
    return result
}

/** The counts of the modules of src/ that have any of them, by their path relative to src/, sorted */
export async function countsOfSrc(): Promise<CountsByFile> {
    const files = modulesIn(SRC).sort()
    const api = await openTsApi()
    try {
        const { program, checker } = await openProgram(api, join(ROOT, 'tsconfig.json'))
        const bridgeCalls = await bridgeCallsOf(program, checker, files)
        const result: CountsByFile = {}
        for (const file of files) {
            const counts = { ...countsOf((await program.getSourceFile(file))!), bridgeCall: bridgeCalls.get(file) ?? 0 }
            if (KINDS.some((kind) => counts[kind] > 0)) {
                result[srcPath(file)] = counts
            }
        }
        return result
    } finally {
        await api.close()
    }
}

export function readBaseline(): CountsByFile {
    const read = JSON.parse(readFileSync(BASELINE, 'utf8')) as Record<string, Partial<Counts>>
    const result: CountsByFile = {}
    for (const [file, counts] of Object.entries(read)) {
        result[file] = { ...NONE, ...counts }
    }
    return result
}

export function writeBaseline(counts: CountsByFile): void {
    const lines = Object.entries(counts).map(
        ([file, counted]) => `    ${JSON.stringify(file)}: { ${KINDS.map((kind) => `"${kind}": ${counted[kind]}`).join(', ')} }`,
    )
    writeFileSync(BASELINE, '{\n' + lines.join(',\n') + '\n}\n')
}

function grows(now: Counts, before: Counts): boolean {
    return KINDS.some((kind) => now[kind] > before[kind])
}

export interface NextBaseline {
    /** The baseline to write: the counts of today, or undefined when a module grows without its `--raise` */
    readonly baseline: CountsByFile | undefined
    /** The modules that grow without a `--raise`, with their counts before and now */
    readonly refused: readonly string[]
    /** The modules that grow with their `--raise` */
    readonly raised: readonly string[]
    /** The `--raise` of a module that doesn't grow: an error too, so a flag can't wait for a later growth */
    readonly unusedRaises: readonly string[]
}

/** The baseline `--write` writes: the counts of today when no module grows, or grows only with its `--raise` */
export function nextBaseline(baseline: CountsByFile, counts: CountsByFile, raises: readonly string[]): NextBaseline {
    const refused: string[] = []
    const raised: string[] = []
    for (const [file, now] of Object.entries(counts)) {
        const before = baseline[file] ?? NONE
        if (grows(now, before)) {
            const change = `${file}: ` + KINDS.map((kind) => `${kind} ${before[kind]} -> ${now[kind]}`).join(', ')
            if (raises.includes(file)) {
                raised.push(change)
            } else {
                refused.push(change)
            }
        }
    }
    const unusedRaises = raises.filter((file) => !grows(counts[file] ?? NONE, baseline[file] ?? NONE))
    const ok = refused.length === 0 && unusedRaises.length === 0
    return { baseline: ok ? counts : undefined, refused, raised, unusedRaises }
}

function raisesOf(argv: readonly string[]): string[] {
    const result: string[] = []
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--raise') {
            const file = argv[i + 1]
            if (file === undefined || file.startsWith('--')) {
                throw new Error('--raise needs a module of src/, its path relative to src/')
            }
            result.push(file.replace(/^src\//, ''))
            i++
        }
    }
    return result
}

if (import.meta.main && process.argv.includes('--raise') && !process.argv.includes('--write')) {
    console.error('--raise only goes with --write: nothing is written without it.')
    process.exit(1)
}

if (import.meta.main && process.argv.includes('--write')) {
    const next = nextBaseline(readBaseline(), await countsOfSrc(), raisesOf(process.argv))
    for (const change of next.raised) {
        console.log('Raised (write its reason in the commit) ' + change)
    }
    if (next.baseline === undefined) {
        for (const change of next.refused) {
            console.error('Grows without --raise: ' + change)
        }
        for (const file of next.unusedRaises) {
            console.error('--raise ' + file + ': its counts do not grow')
        }
        console.error(
            'Nothing written. Write the type it has instead of an any, a cast, a type predicate or a call to a generic bridge, ask with the question of the family or the helper of src/CONVENTIONS.md §5 instead of an instanceof, or raise its line with --raise <module>.',
        )
        process.exit(1)
    }
    writeBaseline(next.baseline)
    console.log('Written ' + BASELINE)
}
