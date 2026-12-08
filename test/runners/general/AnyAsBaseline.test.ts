// A ratchet on the `any`, the casts and the `instanceof` of src/: each module has at most the counts of
// anyAsBaseline.json next to this file (by its path relative to src/; a module that isn't listed has none). A module with
// more fails: write the type it has instead, or ask with the question of the family or the helper of
// src/CONVENTIONS.md §5 (an instanceof is watched above all where the bits of the families answer). A module with fewer fails too, asking to lower its line of the baseline
// (`bun test/runners/lib/anyAsCounts.ts --write`), so the line follows every step down; `--write` refuses to raise a
// line unless `--raise <module>` names it, and the raise needs a reason written in the commit. What is counted, on the
// syntax of each module: every `any` written as a type (an annotation, a type argument, `any[]`, `Record<K, any>`,
// `as any`), every cast (`x as T`, `<T>x`) but `as const`, and every `x instanceof C`.

import { openTsApi, parseSourceText } from '../../lib/tsApi.js'
import { beforeAll, describe, expect, test } from '../../lib/testRunner.js'
import { type Counts, type CountsByFile, countsOf, countsOfSrc, nextBaseline, readBaseline } from '../lib/anyAsCounts.js'

const NONE: Counts = { any: 0, as: 0, instanceof: 0 }

let counts: CountsByFile
let baseline: CountsByFile

beforeAll(async () => {
    counts = await countsOfSrc()
    baseline = readBaseline()
}, 60_000)

function differences(grown: boolean): string[] {
    const result: string[] = []
    const files = [...new Set([...Object.keys(counts), ...Object.keys(baseline)])].sort()
    for (const file of files) {
        const now = counts[file] ?? NONE
        const before = baseline[file] ?? NONE
        for (const of of ['any', 'as', 'instanceof'] as const) {
            if (grown ? now[of] > before[of] : now[of] < before[of]) {
                result.push(`${file}: ${of} ${before[of]} -> ${now[of]}`)
            }
        }
    }
    return result
}

async function countsOfText(text: string): Promise<Counts> {
    const api = await openTsApi()
    try {
        return countsOf(await parseSourceText(api, 'fixture.ts', text))
    } finally {
        await api.close()
    }
}

describe('The any, the casts and the instanceof of src/ do not grow', () => {
    test('no-module-has-more-than-its-baseline', () => {
        expect(differences(true)).toEqual([])
    })

    test('the-baseline-follows-every-step-down', () => {
        // Lower the baseline: bun test/runners/lib/anyAsCounts.ts --write
        expect(differences(false)).toEqual([])
    })

    test('write-lowers-and-refuses-to-raise-without-its-flag', () => {
        const before: CountsByFile = {
            'a.ts': { any: 2, as: 1, instanceof: 0 },
            'b.ts': { any: 1, as: 1, instanceof: 2 },
            'gone.ts': { any: 1, as: 0, instanceof: 0 },
        }
        const lower: CountsByFile = { 'a.ts': { any: 1, as: 1, instanceof: 0 }, 'b.ts': { any: 1, as: 1, instanceof: 1 } }
        expect(nextBaseline(before, lower, [])).toEqual({ baseline: lower, refused: [], raised: [], unusedRaises: [] })

        const grown: CountsByFile = {
            'a.ts': { any: 1, as: 2, instanceof: 0 },
            'b.ts': { any: 1, as: 1, instanceof: 3 },
            'new.ts': { any: 0, as: 1, instanceof: 0 },
        }
        expect(nextBaseline(before, grown, [])).toEqual({
            baseline: undefined,
            refused: [
                'a.ts: any 2 -> 1, as 1 -> 2, instanceof 0 -> 0',
                'b.ts: any 1 -> 1, as 1 -> 1, instanceof 2 -> 3',
                'new.ts: any 0 -> 0, as 0 -> 1, instanceof 0 -> 0',
            ],
            raised: [],
            unusedRaises: [],
        })
        expect(nextBaseline(before, grown, ['a.ts', 'b.ts'])).toEqual({
            baseline: undefined,
            refused: ['new.ts: any 0 -> 0, as 0 -> 1, instanceof 0 -> 0'],
            raised: ['a.ts: any 2 -> 1, as 1 -> 2, instanceof 0 -> 0', 'b.ts: any 1 -> 1, as 1 -> 1, instanceof 2 -> 3'],
            unusedRaises: [],
        })
        expect(nextBaseline(before, grown, ['a.ts', 'b.ts', 'new.ts'])).toEqual({
            baseline: grown,
            refused: [],
            raised: [
                'a.ts: any 2 -> 1, as 1 -> 2, instanceof 0 -> 0',
                'b.ts: any 1 -> 1, as 1 -> 1, instanceof 2 -> 3',
                'new.ts: any 0 -> 0, as 0 -> 1, instanceof 0 -> 0',
            ],
            unusedRaises: [],
        })
        expect(nextBaseline(before, lower, ['b.ts'])).toEqual({ baseline: undefined, refused: [], raised: [], unusedRaises: ['b.ts'] })
    })

    test('what-is-counted', async () => {
        const counted = await countsOfText(
            [
                "import { a as b } from './m.js'",
                'export { b as c }',
                'let v: any',
                'let w: any[] = []',
                'let r: Record<string, any> = {}',
                'let m = new Map<string, any>()',
                'let x = v as string',
                'let y = <number>v',
                'let z = v as any',
                "let k = ['a'] as const",
                'let u = v as unknown as Date',
                'let d = v instanceof Date',
                'let e = !(v instanceof Error) && v instanceof RangeError',
            ].join('\n'),
        )
        // any: the annotation, any[], Record, Map, as any; as: as string, <number>, as any, as unknown, as Date;
        // instanceof: Date, Error, RangeError
        expect(counted).toEqual({ any: 5, as: 5, instanceof: 3 })
    })
})
