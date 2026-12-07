// The lint rule non-null-where-proven accepts `a[i]!` in an indexed loop over the same array and `o[k]!` in a for…in
// over the same object: the loop proves that the index is in range, which noUncheckedIndexedAccess doesn't know. It
// doesn't prove that the element isn't undefined: when the type of the elements admits undefined (`(T | undefined)[]`,
// `Record<string, T | undefined>`), the `!` would hide it. The rule reads no types, so this test does it with the
// checker: no `x[y]!` of src/ (but src/undistributed/, not distributed) reads an array or an object whose elements admit
// undefined (an element of type any is left alone: the `!` changes nothing of it). A property read by a symbol
// (`o[key]!`, a declared optional property) isn't an element and is left to the allow list of the rule. The fixture
// below checks that the detection finds a case and leaves the right one alone.

import { join } from 'node:path'
import * as ts from 'typescript/ast'
import { type API, type Checker, IndexKind, type Program, TypeFlags } from 'typescript/async'
import { openProgram, openProgramOverTexts, openTsApi } from '../../lib/tsApi.js'
import { afterAll, beforeAll, describe, expect, test } from '../../lib/testRunner.js'
import { ROOT, SRC, modulesIn } from '../lib/srcModules.js'

const TSCONFIG = join(ROOT, 'tsconfig.json')

/** The `x[y]!` of the files whose elements admit undefined, as `file: text :: element type` */
async function elementsThatAdmitUndefined(program: Program, checker: Checker, files: readonly string[]): Promise<string[]> {
    const undefinedType = await checker.getUndefinedType()
    const result: string[] = []
    for (const file of files) {
        const source = await program.getSourceFile(file)
        if (!source) {
            result.push(file + ': not in the program')
            continue
        }
        const sites: ts.ElementAccessExpression[] = []
        const visit = (node: ts.Node): void => {
            if (ts.isNonNullExpression(node) && ts.isElementAccessExpression(node.expression)) {
                sites.push(node.expression)
            }
            node.forEachChild(visit)
        }
        visit(source)
        for (const site of sites) {
            const indexType = await checker.getTypeAtLocation(site.argumentExpression)
            const byNumber = (indexType.flags & TypeFlags.NumberLike) !== 0
            if (!byNumber && (indexType.flags & TypeFlags.StringLike) === 0) {
                continue
            }
            const objectType = await checker.getTypeAtLocation(site.expression)
            const elementType =
                (await checker.getIndexTypeOfType(objectType, byNumber ? IndexKind.Number : IndexKind.String)) ??
                (byNumber ? await checker.getIndexTypeOfType(objectType, IndexKind.String) : undefined)
            const where = file.slice(ROOT.length + 1) + ': ' + site.getText(source)
            if (!elementType) {
                result.push(where + ' :: the type of its elements can not be read')
                continue
            }
            if ((elementType.flags & TypeFlags.Any) === 0 && (await checker.isTypeAssignableTo(undefinedType, elementType))) {
                result.push(where + ' :: ' + (await checker.typeToString(elementType)))
            }
        }
    }
    return result
}

describe('NonNullElements', () => {
    let api: API
    let found: string[]

    beforeAll(async () => {
        api = await openTsApi()
        const { program, checker } = await openProgram(api, TSCONFIG)
        const files = modulesIn(SRC).filter((file) => !file.includes(join('src', 'undistributed')))
        found = await elementsThatAdmitUndefined(program, checker, files)
    }, 120_000)

    afterAll(async () => {
        await api.close()
    })

    test('no-element-read-with-a-non-null-assertion-admits-undefined', () => {
        expect(found).toEqual([])
    })

    test('the-detection-finds-an-element-that-admits-undefined', async () => {
        const file = join(SRC, 'nonNullElementsFixture.ts')
        const text = [
            'export function f(maybe: (string | undefined)[], sure: string[], record: Record<string, number | undefined>, anything: any[]): void {',
            '    for (let i = 0, length = maybe.length; i < length; i++) {',
            '        use(maybe[i]!, sure[i]!, anything[i]!)',
            '    }',
            '    for (const key in record) {',
            '        use(record[key]!)',
            '    }',
            '}',
            'declare function use(...values: unknown[]): void',
        ].join('\n')
        const { program, checker, dispose } = await openProgramOverTexts(api, TSCONFIG, [file], new Map([[file, text]]))
        try {
            expect(await elementsThatAdmitUndefined(program, checker, [file])).toEqual([
                'src/nonNullElementsFixture.ts: maybe[i] :: string | undefined',
                'src/nonNullElementsFixture.ts: record[key] :: number | undefined',
            ])
        } finally {
            await dispose()
        }
    }, 120_000)
})
