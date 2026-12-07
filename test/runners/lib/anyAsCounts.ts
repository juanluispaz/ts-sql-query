// The `any` and the casts of each module of src/, counted on its syntax: the ratchet of AnyAsBaseline.test.ts, which
// keeps them from growing back. Run on its own with `--write` it writes the counts of today as the baseline
// (`bun test/runners/lib/anyAsCounts.ts --write`): lowering it is the point; raising it needs a reason written in the
// commit.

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
}

export type CountsByFile = Record<string, Counts>

function isAsConst(type: ts.TypeNode): boolean {
    return ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName) && type.typeName.text === 'const'
}

/** The counts of one parsed module */
export function countsOf(source: ts.SourceFile): Counts {
    let any = 0
    let as = 0
    const visit = (node: ts.Node): void => {
        if (node.kind === ts.SyntaxKind.AnyKeyword) {
            any++
        } else if ((ts.isAsExpression(node) || ts.isTypeAssertion(node)) && !isAsConst(node.type)) {
            as++
        }
        node.forEachChild(visit)
    }
    visit(source)
    return { any, as }
}

/** The counts of the modules of src/ that have any, by their path relative to src/, sorted */
export async function countsOfSrc(): Promise<CountsByFile> {
    const files = modulesIn(SRC).sort()
    const api = await openTsApi()
    const sources = await parseSourceFiles(api, files).finally(() => api.close())
    const result: CountsByFile = {}
    for (let i = 0; i < files.length; i++) {
        const counts = countsOf(sources[i]!)
        if (counts.any > 0 || counts.as > 0) {
            result[srcPath(files[i]!)] = counts
        }
    }
    return result
}

export function readBaseline(): CountsByFile {
    return JSON.parse(readFileSync(BASELINE, 'utf8')) as CountsByFile
}

export function writeBaseline(counts: CountsByFile): void {
    const lines = Object.entries(counts).map(([file, { any, as }]) => `    ${JSON.stringify(file)}: { "any": ${any}, "as": ${as} }`)
    writeFileSync(BASELINE, '{\n' + lines.join(',\n') + '\n}\n')
}

if (import.meta.main && process.argv.includes('--write')) {
    writeBaseline(await countsOfSrc())
    console.log('Written ' + BASELINE)
}
