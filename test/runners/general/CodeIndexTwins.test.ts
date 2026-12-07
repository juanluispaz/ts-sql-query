// The code index resolves a test file once for all the files of its database with the same text (twins), which
// is right only when the setup.ts of their cells export a `ctx` of the same type. The build checks it and stops
// when two cells differ: here, over cells that exist only in the program (never on the disk).

import { join } from 'node:path'
import { afterAll, describe, expect, test } from '../../lib/testRunner.js'
import { checkTwinsShareCtx } from '../../lib/codeIndexer/resolve.js'
import { closeSharedTsApi, openProgramOverTexts, sharedTsApi } from '../../lib/tsApi.js'

afterAll(closeSharedTsApi)

const ROOT = join(import.meta.dirname, '..', '..', '..')
const CELLS = ['test/db/zz-twins/v1/c', 'test/db/zz-twins/v2/c', 'test/db/zz-twins/v3/c']
const TWINS = new Map([[`${CELLS[0]}/same.test.ts`, [`${CELLS[1]}/same.test.ts`, `${CELLS[2]}/same.test.ts`]]])

async function check(ctxOf: readonly string[]): Promise<void> {
    const texts = new Map(CELLS.map((cell, i) => [join(ROOT, cell, 'setup.ts'), `export const ctx = ${ctxOf[i]}\n`]))
    const { program, checker, dispose } = await openProgramOverTexts(await sharedTsApi(), join(ROOT, 'test', 'tsconfig.json'), [...texts.keys()], texts)
    try {
        await checkTwinsShareCtx(program, checker, TWINS)
    } finally {
        await dispose()
    }
}

describe('CodeIndexTwins', () => {
    test('twins-whose-cells-export-a-ctx-of-the-same-type-pass', async () => {
        await check(['{ label: "a", n: 1 }', '{ label: "b", n: 2 }', '{ label: "c", n: 3 }'])
    })

    test('twins-whose-cells-export-a-ctx-of-another-type-stop-the-build-naming-them', async () => {
        let error: unknown
        try {
            await check(['{ label: "a", n: 1 }', '{ label: "b", n: "2" }', '{ label: "c", n: 3 }'])
        } catch (e) {
            error = e
        }
        expect(error).toBeInstanceOf(Error)
        const message = (error as Error).message
        expect(message).toContain('requires the setup.ts of each cell of a database to export a `ctx` of the same type')
        expect(message).toContain('test/db/zz-twins/v1/c ({ label: string; n: number; }) and test/db/zz-twins/v2/c ({ label: string; n: string; })')
        expect(message).not.toContain('v3/c')
    })
})
