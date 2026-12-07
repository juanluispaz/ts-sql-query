// The query runners of Bun SQL give a connection they reserved back to the pool with release(), whose types say it
// returns a Promise<void>. Bun resolves it every time, right away: these tests don't reproduce a known failure, they pin
// that the runner handles the promise the driver types, as the pool runners handle the one of mariadb and oracledb.
// When it rejects, what ran on the connection keeps its outcome and no rejection is left unhandled. Listening to the
// unhandled rejections changes what the process does with them, so the cases run in a process of their own
// (ownProcess/reservedReleaseFailure.ts).

import { fileURLToPath } from 'node:url'
import { describe, expect, test } from '../../lib/testRunner.js'
import { resultOfOwnProcess } from '../../lib/ownProcess.js'

const script = fileURLToPath(new URL('./ownProcess/reservedReleaseFailure.ts', import.meta.url))
let result: Record<string, { value?: unknown; unhandled: string[] }> | undefined
const resultOf = (name: string) => (result ??= resultOfOwnProcess<Record<string, { value?: unknown; unhandled: string[] }>>(script))[name]

// Only on Bun: the runners of Bun SQL import the module `bun`, which a process of Node can't load
describe.skipIf(typeof globalThis.Bun === 'undefined')('ReservedReleaseFailure', () => {
    test('the-process-sees-a-rejection-left-unhandled', () => {
        expect(resultOf('control')).toEqual({ unhandled: ['left unhandled'] })
    }, 60_000)

    test('BunSqlPostgresQueryRunner/execute-on-a-connection-whose-release-rejects-keeps-its-result', () => {
        expect(resultOf('execute')).toEqual({ value: [{ value: 1 }], unhandled: [] })
    }, 60_000)

    test('BunSqlPostgresQueryRunner/a-commit-whose-connection-release-rejects-ends-the-transaction', () => {
        expect(resultOf('commit')).toEqual({ value: false, unhandled: [] })
    }, 60_000)

    test('BunSqlMySqlQueryRunner/a-transaction-with-an-isolation-level-whose-connection-release-rejects-keeps-its-result', () => {
        expect(resultOf('isolation-level')).toEqual({ value: 'done', unhandled: [] })
    }, 60_000)
})
