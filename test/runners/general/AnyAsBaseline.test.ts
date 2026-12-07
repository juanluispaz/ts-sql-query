// A ratchet on the `any` and the casts of src/: each module has at most the counts of anyAsBaseline.json next to this
// file (by its path relative to src/; a module that isn't listed has none). A module with more fails: write the type it
// has instead. A module with fewer fails too, asking to lower its line of the baseline
// (`bun test/runners/lib/anyAsCounts.ts --write`), so the line follows every step down; `--write` refuses to raise a
// line unless `--raise <module>` names it, and the raise needs a reason written in the commit. What is counted, on the
// syntax of each module: every `any` written as a type (an annotation, a type argument, `any[]`, `Record<K, any>`,
// `as any`) and every cast (`x as T`, `<T>x`) but `as const`.

import { openTsApi, parseSourceText } from '../../lib/tsApi.js'
import { beforeAll, describe, expect, test } from '../../lib/testRunner.js'
import { type Counts, type CountsByFile, countsOf, countsOfSrc, nextBaseline, readBaseline } from '../lib/anyAsCounts.js'

const NONE: Counts = { any: 0, as: 0 }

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
        for (const of of ['any', 'as'] as const) {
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

describe('The any and the casts of src/ do not grow', () => {
    test('no-module-has-more-than-its-baseline', () => {
        expect(differences(true)).toEqual([])
    })

    test('the-baseline-follows-every-step-down', () => {
        // Lower the baseline: bun test/runners/lib/anyAsCounts.ts --write
        expect(differences(false)).toEqual([])
    })

    test('write-lowers-and-refuses-to-raise-without-its-flag', () => {
        const before: CountsByFile = { 'a.ts': { any: 2, as: 1 }, 'b.ts': { any: 1, as: 1 }, 'gone.ts': { any: 1, as: 0 } }
        const lower: CountsByFile = { 'a.ts': { any: 1, as: 1 }, 'b.ts': { any: 1, as: 1 } }
        expect(nextBaseline(before, lower, [])).toEqual({ baseline: lower, refused: [], raised: [], unusedRaises: [] })

        const grown: CountsByFile = { 'a.ts': { any: 1, as: 2 }, 'b.ts': { any: 1, as: 1 }, 'new.ts': { any: 0, as: 1 } }
        expect(nextBaseline(before, grown, [])).toEqual({
            baseline: undefined,
            refused: ['a.ts: any 2 -> 1, as 1 -> 2', 'new.ts: any 0 -> 0, as 0 -> 1'],
            raised: [],
            unusedRaises: [],
        })
        expect(nextBaseline(before, grown, ['a.ts'])).toEqual({
            baseline: undefined,
            refused: ['new.ts: any 0 -> 0, as 0 -> 1'],
            raised: ['a.ts: any 2 -> 1, as 1 -> 2'],
            unusedRaises: [],
        })
        expect(nextBaseline(before, grown, ['a.ts', 'new.ts'])).toEqual({
            baseline: grown,
            refused: [],
            raised: ['a.ts: any 2 -> 1, as 1 -> 2', 'new.ts: any 0 -> 0, as 0 -> 1'],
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
            ].join('\n'),
        )
        // any: the annotation, any[], Record, Map, as any; as: as string, <number>, as any, as unknown, as Date
        expect(counted).toEqual({ any: 5, as: 5 })
    })
})
