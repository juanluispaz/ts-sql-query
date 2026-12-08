// The `any`, the casts and the `instanceof` of each module of src/, counted on its syntax: the ratchet of
// AnyAsBaseline.test.ts, which keeps them from growing back. Run on its own with `--write` it lowers the baseline to the counts of today
// (`bun test/runners/lib/anyAsCounts.ts --write`), and refuses to write when a module has more than its line: raising
// a line needs `--raise <module>` for that module (its path relative to src/, one flag per module), and a reason
// written in the commit.

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as ts from 'typescript/ast'
import { openTsApi, parseSourceFiles } from '../../lib/tsApi.js'
import { modulesIn, ROOT, SRC, srcPath } from './srcModules.js'

export const BASELINE = join(ROOT, 'test', 'runners', 'general', 'anyAsBaseline.json')

export interface Counts {
    /** Every `any` written as a type: an annotation, a type argument, `any[]`, `Record<K, any>`, `as any` */
    readonly any: number
    /** Every cast (`x as T`, `<T>x`), but `as const` */
    readonly as: number
    /** Every `x instanceof C` */
    readonly instanceof: number
}

export type CountsByFile = Record<string, Counts>

function isAsConst(type: ts.TypeNode): boolean {
    return ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName) && type.typeName.text === 'const'
}

/** The counts of one parsed module */
export function countsOf(source: ts.SourceFile): Counts {
    let any = 0
    let as = 0
    let instanceOf = 0
    const visit = (node: ts.Node): void => {
        if (node.kind === ts.SyntaxKind.AnyKeyword) {
            any++
        } else if ((ts.isAsExpression(node) || ts.isTypeAssertion(node)) && !isAsConst(node.type)) {
            as++
        } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword) {
            instanceOf++
        }
        node.forEachChild(visit)
    }
    visit(source)
    return { any, as, instanceof: instanceOf }
}

/** The counts of the modules of src/ that have any of them, by their path relative to src/, sorted */
export async function countsOfSrc(): Promise<CountsByFile> {
    const files = modulesIn(SRC).sort()
    const api = await openTsApi()
    const sources = await parseSourceFiles(api, files).finally(() => api.close())
    const result: CountsByFile = {}
    for (let i = 0; i < files.length; i++) {
        const counts = countsOf(sources[i]!)
        if (counts.any > 0 || counts.as > 0 || counts.instanceof > 0) {
            result[srcPath(files[i]!)] = counts
        }
    }
    return result
}

export function readBaseline(): CountsByFile {
    return JSON.parse(readFileSync(BASELINE, 'utf8')) as CountsByFile
}

export function writeBaseline(counts: CountsByFile): void {
    const lines = Object.entries(counts).map(
        ([file, counted]) => `    ${JSON.stringify(file)}: { "any": ${counted.any}, "as": ${counted.as}, "instanceof": ${counted.instanceof} }`,
    )
    writeFileSync(BASELINE, '{\n' + lines.join(',\n') + '\n}\n')
}

function grows(now: Counts, before: Counts): boolean {
    return now.any > before.any || now.as > before.as || now.instanceof > before.instanceof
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
    const none: Counts = { any: 0, as: 0, instanceof: 0 }
    const refused: string[] = []
    const raised: string[] = []
    for (const [file, now] of Object.entries(counts)) {
        const before = baseline[file] ?? none
        if (grows(now, before)) {
            const change = `${file}: any ${before.any} -> ${now.any}, as ${before.as} -> ${now.as}, instanceof ${before.instanceof} -> ${now.instanceof}`
            if (raises.includes(file)) {
                raised.push(change)
            } else {
                refused.push(change)
            }
        }
    }
    const unusedRaises = raises.filter((file) => !grows(counts[file] ?? none, baseline[file] ?? none))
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
            'Nothing written. Write the type it has instead of an any or a cast, ask with the question of the family or the helper of src/CONVENTIONS.md §5 instead of an instanceof, or raise its line with --raise <module>.',
        )
        process.exit(1)
    }
    writeBaseline(next.baseline)
    console.log('Written ' + BASELINE)
}
