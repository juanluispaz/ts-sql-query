// The rule meaningless-type of tests:audit (test/lib/audit/checks/asAny.ts): an `unknown` written in a test hides the
// shape under test, but not in the parameters of the footer `void function (…) {}` that keeps for the compiler a name
// used only by commented-out code (test/WRITING_TESTS.md, "Imports used only from commented-out blocks"): that function
// calls nothing and asserts nothing.

import { afterAll, describe, expect, test } from '../../lib/testRunner.js'
import { checkMeaninglessType } from '../../lib/audit/checks/asAny.js'
import { closeSharedTsApi, parseSourceText, sharedTsApi } from '../../lib/tsApi.js'

afterAll(closeSharedTsApi)

const FILE = 'test/db/postgres/newest/pg/meaningless-type.test.ts'

async function linesReported(text: string): Promise<number[]> {
    const sf = await parseSourceText(await sharedTsApi(), FILE, text)
    return checkMeaninglessType(sf, FILE).map((finding) => finding.line)
}

describe('tests:audit meaningless-type', () => {
    test('the-parameters-of-a-void-footer-are-not-reported', async () => {
        expect(
            await linesReported(`import type { Exact } from './x.js'
void function (_exact: Exact<unknown, unknown>) {}
void (function (_exact: Exact<unknown, unknown>, _tag: unknown) {})
`),
        ).toEqual([])
    })

    test('an-unknown-elsewhere-is-reported', async () => {
        expect(
            await linesReported(`import type { Exact } from './x.js'
const value: unknown = 1
void function (_exact: Exact<unknown, unknown>) { console.log(_exact) }
const footer = function (_exact: Exact<unknown, unknown>) {}
function named(_exact: Exact<unknown, unknown>) {}
`),
        ).toEqual([2, 3, 3, 4, 4, 5, 5])
    })

    test('a-void-function-that-is-not-the-footer-is-reported', async () => {
        expect(
            await linesReported(`import type { Exact } from './x.js'
test('a case', () => {
    void function (_exact: Exact<unknown, unknown>) {}
})
if (process.env.X) void function (_exact: Exact<unknown, unknown>) {}
`),
        ).toEqual([3, 3, 5, 5])
    })
})
