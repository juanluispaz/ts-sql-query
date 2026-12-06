// The server of the TypeScript API that the tools of test/ open (test/lib/tsApi.ts) dies in the middle of a
// request: the request fails with an error that says so, and the process ends with a code other than 0, on
// Node and on Bun, even when the tool catches the error.

import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, normalize } from 'node:path'
import { afterAll, describe, expect, test } from '../../lib/testRunner.js'

const ROOT = normalize(join(import.meta.dirname, '..', '..', '..'))
const work = mkdtempSync(join(tmpdir(), 'ts-sql-query-ts-api-'))
afterAll(() => rmSync(work, { recursive: true, force: true }))

// Opens the API, asks for the program of the library and kills the server before the answer.
function script(catchTheError: boolean): string {
    const file = join(work, catchTheError ? 'caught.mts' : 'uncaught.mts')
    writeFileSync(file, `
import { openProgram, openTsApi } from ${JSON.stringify(join(ROOT, 'test', 'lib', 'tsApi.ts'))}
const api = await openTsApi()
const pending = openProgram(api, ${JSON.stringify(join(ROOT, 'tsconfig.json'))})
process.kill((api as unknown as { client: { process: { pid: number } } }).client.process.pid, 'SIGKILL')
${catchTheError
        ? `try { await pending; console.log('no error') } catch (error) { console.log('caught: ' + (error as Error).message) } finally { await api.close() }`
        : 'await pending'}
`)
    return file
}

function available(command: string): boolean {
    return spawnSync(command, ['--version'], { encoding: 'utf8' }).status === 0
}

const runtimes: { name: string, command: string, args: string[] }[] = []
if (available('bun')) runtimes.push({ name: 'bun', command: 'bun', args: [] })
if (available('node')) runtimes.push({ name: 'node', command: 'node', args: ['--import', 'tsx'] })

describe('TsApiServerExit', () => {
    test('a-runtime-to-run-the-tools-is-there', () => {
        expect(runtimes.length).toBeGreaterThan(0)
    })

    for (const runtime of runtimes) {
        test(`${runtime.name}-a-request-in-flight-when-the-server-dies-fails-saying-so`, () => {
            const run = spawnSync(runtime.command, [...runtime.args, script(false)], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 })
            expect(run.status).not.toBe(0)
            expect(run.status).not.toBeNull()
            expect(run.stderr).toMatch(/The server of the TypeScript API \(tsrs, pid \d+\) exited during the work \(signal SIGKILL\)/)
        })

        test(`${runtime.name}-the-process-ends-with-an-error-code-even-when-the-tool-catches-the-error`, () => {
            const run = spawnSync(runtime.command, [...runtime.args, script(true)], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 })
            expect(run.stdout).toMatch(/^caught: The server of the TypeScript API \(tsrs, pid \d+\) exited during the work \(signal SIGKILL\); its pending requests are rejected$/m)
            expect(run.status).toBe(1)
        })
    }
})
