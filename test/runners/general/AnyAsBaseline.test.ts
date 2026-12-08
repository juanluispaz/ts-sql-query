// A ratchet on the `any`, the casts, the `instanceof`, the type predicates and the calls to a generic bridge of src/: each module has at most the counts of
// anyAsBaseline.json next to this file (by its path relative to src/; a module that isn't listed has none). A module with
// more fails: write the type it has instead, or ask with the question of the family or the helper of
// src/CONVENTIONS.md §5 (an instanceof is watched above all where the bits of the families answer). A module with fewer fails too, asking to lower its line of the baseline
// (`bun test/runners/lib/anyAsCounts.ts --write`), so the line follows every step down; `--write` refuses to raise a
// line unless `--raise <module>` names it, and the raise needs a reason written in the commit. What is counted, on the
// syntax of each module: every `any` written as a type (an annotation, a type argument, `any[]`, `Record<K, any>`,
// `as any`), every cast (`x as T`, `<T>x`) but `as const`, every `x instanceof C` and every type predicate (`x is T`,
// `asserts x is T`, `asserts x`: what a function says of its value, unchecked); and, with the checker, every call to a
// generic bridge, a function of src/ with a type parameter in its return type and in none of its parameters
// (`asPublicValueSource<VS>(node): VS`: the caller chooses what it gives, a cast without `as` in the call).

import { join } from 'node:path'
import { openProgramOverTexts, openTsApi, parseSourceText } from '../../lib/tsApi.js'
import { beforeAll, describe, expect, test } from '../../lib/testRunner.js'
import { type Counts, type CountsByFile, bridgeCallsOf, countsOf, countsOfSrc, KINDS, NONE, nextBaseline, readBaseline } from '../lib/anyAsCounts.js'
import { ROOT, SRC } from '../lib/srcModules.js'

let counts: CountsByFile
let baseline: CountsByFile

beforeAll(async () => {
    counts = await countsOfSrc()
    baseline = readBaseline()
}, 120_000)

function differences(grown: boolean): string[] {
    const result: string[] = []
    const files = [...new Set([...Object.keys(counts), ...Object.keys(baseline)])].sort()
    for (const file of files) {
        const now = counts[file] ?? NONE
        const before = baseline[file] ?? NONE
        for (const of of KINDS) {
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

/** The counts of a fixture, with only the kinds given */
function countsWith(given: Partial<Counts>): Counts {
    return { ...NONE, ...given }
}

describe('The any, the casts, the instanceof, the predicates and the generic bridges of src/ do not grow', () => {
    test('no-module-has-more-than-its-baseline', () => {
        expect(differences(true)).toEqual([])
    })

    test('the-baseline-follows-every-step-down', () => {
        // Lower the baseline: bun test/runners/lib/anyAsCounts.ts --write
        expect(differences(false)).toEqual([])
    })

    test('write-lowers-and-refuses-to-raise-without-its-flag', () => {
        const before: CountsByFile = {
            'a.ts': countsWith({ any: 2, as: 1 }),
            'b.ts': countsWith({ any: 1, as: 1, instanceof: 2, predicate: 1, bridgeCall: 3 }),
            'gone.ts': countsWith({ any: 1 }),
        }
        const lower: CountsByFile = { 'a.ts': countsWith({ any: 1, as: 1 }), 'b.ts': countsWith({ any: 1, as: 1, instanceof: 1, predicate: 1, bridgeCall: 2 }) }
        expect(nextBaseline(before, lower, [])).toEqual({ baseline: lower, refused: [], raised: [], unusedRaises: [] })

        const grown: CountsByFile = {
            'a.ts': countsWith({ any: 1, as: 2 }),
            'b.ts': countsWith({ any: 1, as: 1, instanceof: 3, predicate: 2, bridgeCall: 3 }),
            'new.ts': countsWith({ bridgeCall: 1 }),
        }
        const changeOfA = 'a.ts: any 2 -> 1, as 1 -> 2, instanceof 0 -> 0, predicate 0 -> 0, bridgeCall 0 -> 0'
        const changeOfB = 'b.ts: any 1 -> 1, as 1 -> 1, instanceof 2 -> 3, predicate 1 -> 2, bridgeCall 3 -> 3'
        const changeOfNew = 'new.ts: any 0 -> 0, as 0 -> 0, instanceof 0 -> 0, predicate 0 -> 0, bridgeCall 0 -> 1'
        expect(nextBaseline(before, grown, [])).toEqual({ baseline: undefined, refused: [changeOfA, changeOfB, changeOfNew], raised: [], unusedRaises: [] })
        expect(nextBaseline(before, grown, ['a.ts', 'b.ts'])).toEqual({
            baseline: undefined,
            refused: [changeOfNew],
            raised: [changeOfA, changeOfB],
            unusedRaises: [],
        })
        expect(nextBaseline(before, grown, ['a.ts', 'b.ts', 'new.ts'])).toEqual({
            baseline: grown,
            refused: [],
            raised: [changeOfA, changeOfB, changeOfNew],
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
                'function isText(v: unknown): v is string { return true }',
                'function check(v: unknown): asserts v is string {}',
                'function ok(v: unknown): asserts v {}',
                'class A { isA(): this is A { return true } }',
            ].join('\n'),
        )
        // any: the annotation, any[], Record, Map, as any; as: as string, <number>, as any, as unknown, as Date;
        // instanceof: Date, Error, RangeError; predicate: v is string, asserts v is string, asserts v, this is A
        expect(counted).toEqual({ any: 5, as: 5, instanceof: 3, predicate: 4, bridgeCall: 0 })
    })

    test('the-calls-to-a-generic-bridge-are-counted-with-the-checker', async () => {
        const bridges = join(SRC, 'anyAsBaselineFixtureBridges.ts')
        const file = join(SRC, 'anyAsBaselineFixture.ts')
        const texts = new Map([
            [
                bridges,
                [
                    'export function bridge<T>(v: object): T { return v as T }',
                    'export function checked<T>(v: T): T { return v }',
                    'export function many<T>(v: object): T[] { return [v as T] }',
                    'export class Holder { static of: <T>(name: string) => Box<T> = () => ({}) as never; read<T>(): T { return undefined as T } }',
                    'export interface Box<T> { value?: T }',
                    'export function inferred<T>(v: object) { return v as T }',
                ].join('\n'),
            ],
            [
                file,
                [
                    "import { bridge, checked, many, Holder, inferred, bridge as renamed } from './anyAsBaselineFixtureBridges.js'",
                    'const a: string = bridge({})',
                    'const b = bridge<number>({})',
                    'const c = checked(1)',
                    'const d: Date[] = many({})',
                    "const e = Holder.of<string>('x')",
                    'const f: number = new Holder().read()',
                    "function own<T>(): T { return JSON.parse('1') }",
                    'const g = own()',
                    'const h = JSON.parse("1")',
                    'const i: string = inferred({})',
                    'const j: string = renamed({})',
                    'const held = bridge',
                    'const k: string = held({})',
                    'export { a, b, c, d, e, f, g, h, i, j, k }',
                ].join('\n'),
            ],
        ])
        const api = await openTsApi()
        try {
            const { program, checker, dispose } = await openProgramOverTexts(api, join(ROOT, 'tsconfig.json'), [bridges, file], texts)
            try {
                // bridge twice, many, Holder.of, read, own, inferred (its return isn't written), bridge renamed and held in
                // a variable; not checked (T is its parameter) nor JSON.parse
                expect(await bridgeCallsOf(program, checker, [bridges, file])).toEqual(new Map([[file, 9]]))
            } finally {
                await dispose()
            }
        } finally {
            await api.close()
        }
    }, 120_000)
})
