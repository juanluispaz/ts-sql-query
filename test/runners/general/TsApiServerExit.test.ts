// The server of the TypeScript API that the tools of test/ open (test/lib/tsApi.ts) dies in the middle of a
// request: the request fails with an error that says so, and the process ends with a code other than 0, on
// Node and on Bun, even when the tool catches the error. And when the client of typescript/async lacks an
// internal the module reads, opening the API fails saying which, with no server left running.

import { spawnSync, type SpawnSyncReturns } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, normalize } from 'node:path'
import { clientBeforeConnect } from '../../lib/tsApi.js'
import { afterAll, describe, expect, test } from '../../lib/testRunner.js'

const ROOT = normalize(join(import.meta.dirname, '..', '..', '..'))
const work = mkdtempSync(join(tmpdir(), 'ts-sql-query-ts-api-'))
afterAll(() => rmSync(work, { recursive: true, force: true }))

// Opens the API, asks for the program of the library and kills the server before the answer.
function script(catchTheError: boolean): string {
    const file = join(work, catchTheError ? 'caught.mts' : 'uncaught.mts')
    writeFileSync(
        file,
        `
import { openProgram, openTsApi } from ${JSON.stringify(join(ROOT, 'test', 'lib', 'tsApi.ts'))}
const api = await openTsApi()
const pending = openProgram(api, ${JSON.stringify(join(ROOT, 'tsconfig.json'))})
process.kill((api as unknown as { client: { process: { pid: number } } }).client.process.pid, 'SIGKILL')
${
    catchTheError
        ? `try { await pending; console.log('no error') } catch (error) { console.log('caught: ' + (error as Error).message) } finally { await api.close() }`
        : 'await pending'
}
`,
    )
    return file
}

// Kills the server and makes its exit reach the process late, as under load: the next request loses its connection
// (a write that fails with EPIPE, or the connection already closed) before the process sees the exit. With
// `livedLongerThanTheWait`, the server first lives longer than the wait of a request that lost its connection
// (shortened to 1 s, so the test doesn't wait 5 s): the wait counts from the failure, not from the start of the server.
function scriptWithLateExit(livedLongerThanTheWait: boolean): string {
    const file = join(work, livedLongerThanTheWait ? 'late-exit-after-the-wait.mts' : 'late-exit.mts')
    writeFileSync(
        file,
        `
import { openProgram, openTsApi } from ${JSON.stringify(join(ROOT, 'test', 'lib', 'tsApi.ts'))}
const api = await openTsApi('tsrs', { lostConnectionWaitMs: 1_000 })
${livedLongerThanTheWait ? 'await new Promise(resolve => setTimeout(resolve, 1_500))' : ''}
const child = (api as unknown as { client: { process: { kill(signal: string): void, emit(event: string, ...args: unknown[]): boolean } } }).client.process
const emit = child.emit.bind(child)
child.emit = (event, ...args) => event === 'exit' ? (setTimeout(() => emit(event, ...args), 300), true) : emit(event, ...args)
child.kill('SIGKILL')
await new Promise(resolve => setTimeout(resolve, 100))
try { await openProgram(api, ${JSON.stringify(join(ROOT, 'tsconfig.json'))}); console.log('no error') } catch (error) { console.log('caught: ' + (error as Error).message) } finally { await api.close() }
`,
    )
    return file
}

// A client whose connection is gone once the server runs: the check after `connect` fails.
function scriptWithoutConnection(): string {
    const file = join(work, 'no-connection.mts')
    writeFileSync(
        file,
        `
import { createClient } from ${JSON.stringify(join(ROOT, 'node_modules', 'typescript', 'dist', 'api', 'async', 'client.js'))}
import { openTsApi } from ${JSON.stringify(join(ROOT, 'test', 'lib', 'tsApi.ts'))}
const proto = Object.getPrototypeOf(createClient({}))
const connect = proto.connect
let pid = 0
proto.connect = async function (this: { process: { pid: number }, connection?: unknown }) {
    await connect.call(this)
    pid = this.process.pid
    delete this.connection
}
try { await openTsApi(); console.log('opened') } catch (error) { console.log('error: ' + (error as Error).message) }
const isAlive = (): boolean => { try { process.kill(pid, 0); return true } catch { return false } }
for (let i = 0; i < 50 && isAlive(); i++) await new Promise(resolve => setTimeout(resolve, 100))
console.log('server pid: ' + pid)
console.log('server alive: ' + isAlive())
`,
    )
    return file
}

function available(command: string): boolean {
    return spawnSync(command, ['--version'], { encoding: 'utf8' }).status === 0
}

const RUNTIMES = [
    { name: 'bun', command: 'bun', args: [] as string[] },
    { name: 'node', command: 'node', args: ['--import', 'tsx'] },
].map((r) => ({ ...r, missing: !available(r.command) }))

describe('TsApiServerExit', () => {
    test('a-runtime-to-run-the-tools-is-there', () => {
        expect(RUNTIMES.some((r) => !r.missing)).toBe(true)
    })

    test('a-client-without-the-internals-read-before-connecting-is-refused-saying-which', () => {
        const message =
            /^test\/lib\/tsApi\.ts: the client of typescript\/async no longer has the internals this module reads \(client, client\.connect, client\.sendRequestWithTiming\)/
        expect(() => clientBeforeConnect({})).toThrow(message)
        expect(() => clientBeforeConnect({ client: { sendRequestWithTiming() {} } })).toThrow(message)
        expect(() => clientBeforeConnect({ client: { connect() {} } })).toThrow(message)
        const client = { connect() {}, sendRequestWithTiming() {} }
        expect(clientBeforeConnect({ client })).toBe(client)
    })

    // A runtime that isn't installed is skipped, and its name says so.
    for (const runtime of RUNTIMES) {
        const name = (what: string): string => `${runtime.name}-${what}${runtime.missing ? ` (skipped: no ${runtime.command} on the PATH)` : ''}`

        test.skipIf(runtime.missing)(name('a-request-in-flight-when-the-server-dies-fails-saying-so'), () => {
            const run = spawnSync(runtime.command, [...runtime.args, script(false)], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 })
            expect(run.status).not.toBe(0)
            expect(run.status).not.toBeNull()
            expect(run.stderr).toMatch(/The server of the TypeScript API \(tsrs, pid \d+\) exited during the work \(signal SIGKILL\)/)
        })

        test.skipIf(runtime.missing)(name('the-process-ends-with-an-error-code-even-when-the-tool-catches-the-error'), () => {
            const run = spawnSync(runtime.command, [...runtime.args, script(true)], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 })
            expect(run.stdout).toMatch(
                /^caught: The server of the TypeScript API \(tsrs, pid \d+\) exited during the work \(signal SIGKILL\); its pending requests are rejected$/m,
            )
            expect(run.status).toBe(1)
        })

        test.skipIf(runtime.missing)(name('a-request-that-loses-its-connection-before-the-exit-is-seen-fails-with-the-death-of-the-server'), () => {
            const run = spawnSync(runtime.command, [...runtime.args, scriptWithLateExit(false)], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 })
            expect(run.stdout).toMatch(
                /^caught: The server of the TypeScript API \(tsrs, pid \d+\) exited during the work \(signal SIGKILL\); its pending requests are rejected$/m,
            )
            expect(run.status).toBe(1)
        })

        test.skipIf(runtime.missing)(name('a-server-that-lived-longer-than-the-wait-still-fails-the-request-with-its-death'), () => {
            const run = spawnSync(runtime.command, [...runtime.args, scriptWithLateExit(true)], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 })
            expect(run.stdout).toMatch(
                /^caught: The server of the TypeScript API \(tsrs, pid \d+\) exited during the work \(signal SIGKILL\); its pending requests are rejected$/m,
            )
            expect(run.status).toBe(1)
        })

        // One run for the two tests below: the message and the close are checked apart, so that a change of the
        // message doesn't hide whether the server was closed
        let withoutConnection: SpawnSyncReturns<string> | undefined
        const runWithoutConnection = () =>
            (withoutConnection ??= spawnSync(runtime.command, [...runtime.args, scriptWithoutConnection()], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 }))

        test.skipIf(runtime.missing)(name('a-client-without-the-internals-read-once-the-server-runs-fails-saying-which'), () => {
            const run = runWithoutConnection()
            expect(run.stdout).toMatch(
                /^error: test\/lib\/tsApi\.ts: the client of typescript\/async no longer has the internals this module reads once the server runs \(client\.process, client\.connection\)/m,
            )
            expect(run.status).toBe(0)
        })

        test.skipIf(runtime.missing)(name('a-client-without-the-internals-read-once-the-server-runs-closes-the-server'), () => {
            const run = runWithoutConnection()
            expect(run.stdout).toMatch(/^server pid: [1-9]\d*$/m)
            expect(run.stdout).toMatch(/^server alive: false$/m)
            expect(run.status).toBe(0)
        })
    }
})
