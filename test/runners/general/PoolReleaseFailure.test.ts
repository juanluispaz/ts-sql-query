// A query runner over a pool gives each connection back to the pool when the query ends. When the driver fails to take
// it back (its promise rejects), the query has already ended: its result stays, and the failure is not left as a
// rejection nobody handles, which Node.js treats as fatal. Listening to the unhandled rejections changes what the
// process does with them, so the runners run in a process of their own (ownProcess/poolReleaseFailure.ts).

import { fileURLToPath } from 'node:url'
import { describe, expect, test } from '../../lib/testRunner.js'
import { resultOfOwnProcess } from '../../lib/ownProcess.js'

const script = fileURLToPath(new URL('./ownProcess/poolReleaseFailure.ts', import.meta.url))
let result: Record<string, { rows: unknown; unhandled: string[] }> | undefined
const resultOf = (name: string) => (result ??= resultOfOwnProcess<Record<string, { rows: unknown; unhandled: string[] }>>(script))[name]

describe('PoolReleaseFailure', () => {
    test('the-process-sees-a-rejection-left-unhandled', () => {
        expect(resultOf('control')).toEqual({ unhandled: ['left unhandled'] })
    }, 60_000)

    for (const name of ['OracleDBPoolQueryRunner', 'OracleDBPoolPromiseQueryRunner', 'MariaDBPoolQueryRunner']) {
        test(
            name + '/a-connection-that-fails-to-go-back-to-the-pool-leaves-no-unhandled-rejection',
            () => {
                expect(resultOf(name)).toEqual({ rows: [{ value: 1 }], unhandled: [] })
            },
            60_000,
        )
    }
})
