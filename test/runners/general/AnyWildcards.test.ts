// The lint rule any-only-as-wildcard accepts `any` as the argument of a type (`ValueSource<any, …>`, a wildcard), but
// not of a type that gives it back as the type of a value: a container (`any[]`, `Promise<any>`) or a type that is
// its argument (`Readonly<any>`, `NonNullable<any>`, `type Id<T> = T` of the same module). It reads one file at a time,
// without types, so it can't see an alias of that kind imported from another module, nor one that isn't written as its
// parameter alone. This test does it with the checker: no reference to a type with `any` among its arguments, in a
// module of src/ (but src/undistributed/, not distributed), is itself any. The fixture below checks that the detection
// finds the imported alias and leaves a wildcard alone.

import { join } from 'node:path'
import * as ts from 'typescript/ast'
import { type API, type Checker, type Program, TypeFlags } from 'typescript/async'
import { openProgram, openProgramOverTexts, openTsApi } from '../../lib/tsApi.js'
import { afterAll, beforeAll, describe, expect, test } from '../../lib/testRunner.js'
import { ROOT, SRC, modulesIn } from '../lib/srcModules.js'

const TSCONFIG = join(ROOT, 'tsconfig.json')

/** The references to a type with any as an argument that are any, as `file: text` */
async function referencesThatAreAny(program: Program, checker: Checker, files: readonly string[]): Promise<string[]> {
    const result: string[] = []
    for (const file of files) {
        const source = await program.getSourceFile(file)
        if (!source) {
            result.push(file + ': not in the program')
            continue
        }
        const references: ts.TypeReferenceNode[] = []
        const visit = (node: ts.Node): void => {
            if (ts.isTypeReferenceNode(node) && node.typeArguments?.some((argument) => argument.kind === ts.SyntaxKind.AnyKeyword)) {
                references.push(node)
            }
            node.forEachChild(visit)
        }
        visit(source)
        if (references.length === 0) {
            continue
        }
        const types = await checker.getTypeAtLocation(references)
        for (let i = 0; i < references.length; i++) {
            if ((types[i]!.flags & TypeFlags.Any) !== 0) {
                result.push(file.slice(ROOT.length + 1) + ': ' + references[i]!.getText(source).replace(/\s+/g, ' '))
            }
        }
    }
    return result
}

describe('AnyWildcards', () => {
    let api: API
    let found: string[]

    beforeAll(async () => {
        api = await openTsApi()
        const { program, checker } = await openProgram(api, TSCONFIG)
        const files = modulesIn(SRC).filter((file) => !file.includes(join('src', 'undistributed')))
        found = await referencesThatAreAny(program, checker, files)
    }, 120_000)

    afterAll(async () => {
        await api.close()
    })

    test('no-wildcard-argument-is-the-type-of-a-value', () => {
        expect(found).toEqual([])
    })

    test('the-detection-finds-a-type-that-gives-back-its-any', async () => {
        const aliases = join(SRC, 'anyWildcardsFixtureAliases.ts')
        const file = join(SRC, 'anyWildcardsFixture.ts')
        const texts = new Map([
            [aliases, 'export type Id<T> = T\nexport type Box<T> = { value: T }\nexport type Pick1<T> = T extends string ? T : T'],
            [
                file,
                [
                    "import type { Id, Box, Pick1 } from './anyWildcardsFixtureAliases.js'",
                    'export let a: Id<any>',
                    'export let b: Box<any>',
                    'export let c: Pick1<any>',
                    'export let d: NonNullable<any>',
                ].join('\n'),
            ],
        ])
        const { program, checker, dispose } = await openProgramOverTexts(api, TSCONFIG, [aliases, file], texts)
        try {
            expect(await referencesThatAreAny(program, checker, [file])).toEqual([
                'src/anyWildcardsFixture.ts: Id<any>',
                'src/anyWildcardsFixture.ts: Pick1<any>',
                'src/anyWildcardsFixture.ts: NonNullable<any>',
            ])
        } finally {
            await dispose()
        }
    }, 120_000)
})
