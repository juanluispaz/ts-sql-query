// The one place the tooling of test/ opens the API of TypeScript 7.1 (`typescript/async`):
// the audit, the authoring tools, the code indexer and the tests of test/runners/general.
// How it works, which server it talks to and why: test/lib/TS_API.md.

import type { ChildProcess } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { API } from 'typescript/async'
import { createFileSystemLayer } from 'typescript/fs'
import type { Checker, Program } from 'typescript/async'
import type { SourceFile } from 'typescript/ast'

export type { Checker, Program } from 'typescript/async'

/** The process that answers the API: `tsrs` (the port of TypeScript 7 to Rust) or `tsgo` (the `tsc` of `typescript`). */
export type TsServer = 'tsrs' | 'tsgo'

export const DEFAULT_TS_SERVER: TsServer = 'tsrs'

/** `--ts-server <tsrs|tsgo>` of a command line, else the default. */
export function tsServerFromArgs(argv: readonly string[]): TsServer {
    const i = argv.indexOf('--ts-server')
    if (i < 0) return DEFAULT_TS_SERVER
    const v = argv[i + 1]
    if (v !== 'tsrs' && v !== 'tsgo') throw new Error(`--ts-server takes 'tsrs' or 'tsgo', got: ${v ?? '(nothing)'}`)
    return v
}

async function tsrsBinary(): Promise<string> {
    const require = createRequire(import.meta.url)
    const root = dirname(require.resolve('tsrs/package.json'))
    const mod = (await import(pathToFileURL(join(root, 'lib', 'getExePath.js')).href)) as {
        default: (modules: object) => string
    }
    return mod.default({
        fs: await import('node:fs'),
        module: await import('node:module'),
        path: await import('node:path'),
        url: await import('node:url'),
    })
}

// The parts of the client of `typescript/async` this module reads: not public, so checked when the API
// opens, `connect` before the server starts and the rest once it runs (test/runners/general/TsApiServerExit.test.ts
// kills a server to prove the watch works).
interface ClientInternals {
    connect(): Promise<void>
    process?: ChildProcess
    connection?: { dispose(): void }
    sendRequestWithTiming(type: unknown, params: unknown): Promise<unknown>
}

const MISSING_INTERNALS = 'test/lib/tsApi.ts: the client of typescript/async no longer has the internals this module reads'

/** The client of an API not yet connected, checked before it starts the server. */
export function clientBeforeConnect(api: unknown): ClientInternals {
    const client = (api as { client?: unknown }).client as Partial<ClientInternals> | undefined
    if (typeof client !== 'object' || client === null || typeof client.connect !== 'function' || typeof client.sendRequestWithTiming !== 'function') {
        throw new Error(`${MISSING_INTERNALS} (client, client.connect, client.sendRequestWithTiming); see test/lib/TS_API.md`)
    }
    return client as ClientInternals
}

// When the server exits before `close()`, the pipe closes without rejecting the requests in flight, and a
// tool would wait for ever, or end with exit code 0 with its work half done. So the exit of the server
// disposes the connection (which rejects them) and every request fails from then on with an error that
// says what happened; a tool ends with a code other than 0 even if it swallows that error. In a worker of the
// tests (bun test --parallel, vitest) that code doesn't reach the run: the rejected request fails the test.
/** How long a request that lost its connection to the server waits for the exit of the server, by default */
const LOST_CONNECTION_WAIT_MS = 5_000

export interface OpenTsApiOptions {
    /** How long a request that lost its connection to the server waits for the exit of the server (default 5 s) */
    lostConnectionWaitMs?: number | undefined
}

/**
 * The failure of a request because the connection to the server is gone, not an answer of the server: vscode-jsonrpc
 * rejects with a ResponseError of a failed write, a failed read, a connection disposed with the request pending or
 * inactive (-32099 to -32096), or throws a ConnectionError when the connection is closed or disposed (1, 2)
 */
function isLostConnection(error: unknown): boolean {
    if (!(error instanceof Error)) return false
    const code = (error as { code?: unknown }).code
    if (typeof code !== 'number') return false
    return (code <= -32096 && code >= -32099) || (error.constructor.name === 'ConnectionError' && (code === 1 || code === 2))
}

function watchServer(api: API, server: TsServer, client: ClientInternals, lostConnectionWaitMs: number): void {
    const child = client.process
    if (!child || !client.connection) {
        throw new Error(`${MISSING_INTERNALS} once the server runs (client.process, client.connection); see test/lib/TS_API.md`)
    }
    // A write to the pipe of a server that has died (a request, or the close() a tool still calls) fails
    // with EPIPE: without a listener that error would end the process before the exit below is reported.
    child.stdin?.on('error', () => {})
    let closing = false
    let death: Error | undefined
    const die = (code: number | null, signal: NodeJS.Signals | null): void => {
        if (closing || death) return
        death = new Error(
            `The server of the TypeScript API (${server}, pid ${child.pid}) exited during the work (${signal ? `signal ${signal}` : `exit code ${code}`}); its pending requests are rejected`,
        )
        process.exitCode = 1
        console.error(death.message)
        client.connection?.dispose()
    }
    child.once('exit', die)
    // The pipe to a server that died can fail a request before its exit reaches this process (under load, a write
    // fails with EPIPE first): the request waits for the exit, counted from its failure, so that it fails with the
    // death of the server and the exit code is set before the tool handles the error. Bounded, in case the pipe
    // broke with the server still running; without waiting when the exit is already known.
    const exited = (): Promise<void> => {
        if (child.exitCode !== null || child.signalCode !== null) {
            die(child.exitCode, child.signalCode)
            return Promise.resolve()
        }
        return new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, lostConnectionWaitMs)
            timer.unref()
            child.once('exit', () => {
                clearTimeout(timer)
                resolve()
            })
        })
    }
    const send = client.sendRequestWithTiming.bind(client)
    client.sendRequestWithTiming = (type, params) =>
        death
            ? Promise.reject(death)
            : send(type, params).catch((e: unknown) => {
                  if (death || closing || !isLostConnection(e)) throw death ?? e
                  return exited().then(() => {
                      throw death ?? e
                  })
              })
    const close = api.close.bind(api)
    api.close = () => {
        closing = true
        return close()
    }
}

/** Start the server and its client. Close it with `api.close()` when done: the server is a child process. */
export async function openTsApi(server: TsServer = DEFAULT_TS_SERVER, options?: OpenTsApiOptions): Promise<API> {
    const tsserverPath = server === 'tsrs' ? await tsrsBinary() : undefined
    const api = new API(tsserverPath ? { cwd: process.cwd(), tsserverPath } : { cwd: process.cwd() })
    const client = clientBeforeConnect(api)
    await client.connect()
    try {
        watchServer(api, server, client, options?.lostConnectionWaitMs ?? LOST_CONNECTION_WAIT_MS)
    } catch (error) {
        // The server runs: without this, it would keep the process alive after the error.
        await api.close().catch(() => {})
        if (client.process && client.process.exitCode === null && client.process.signalCode === null) client.process.kill()
        throw error
    }
    return api
}

/** Run `fn` over `items` with at most `limit` calls in flight, keeping the order of the results. */
export async function mapConcurrent<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
    const out = new Array<R>(items.length)
    let next = 0
    const worker = async (): Promise<void> => {
        while (next < items.length) {
            const i = next++
            out[i] = await fn(items[i]!, i)
        }
    }
    const workers: Promise<void>[] = []
    for (let w = 0; w < Math.min(limit, items.length); w++) workers.push(worker())
    await Promise.all(workers)
    return out
}

/** Parse a text on its own, outside any program. The tree stays usable after its lease is released. */
export async function parseSourceText(api: API, fileName: string, text: string): Promise<SourceFile> {
    const retained = await api.createSourceFile(resolve(fileName), text)
    const sf = retained.sourceFile
    await retained.dispose()
    return sf
}

/** Parse each file on its own (read from disk unless `texts` gives its text), keeping the order. */
export async function parseSourceFiles(api: API, fileNames: readonly string[], texts?: readonly string[]): Promise<SourceFile[]> {
    return mapConcurrent(fileNames, 32, (f, i) => parseSourceText(api, f, texts?.[i] ?? readFileSync(f, 'utf8')))
}

/**
 * The program of a tsconfig, with its checker. The compiler options come from the server's own
 * reading of the tsconfig (`parseConfigFile`): options written by hand as text (`module: 'nodenext'`)
 * make the 7.1 RC panic. `keep` filters the root files.
 */
export async function openProgram(api: API, tsconfig: string, keep?: (fileName: string) => boolean): Promise<{ program: Program; checker: Checker }> {
    const parsed = await api.parseConfigFile(resolve(tsconfig))
    const fileNames = keep ? parsed.fileNames.filter(keep) : parsed.fileNames
    const program = await api.createProgram(fileNames, { ...parsed.options, skipLibCheck: true, noEmit: true })
    return { program, checker: program.getProject().checker }
}

/**
 * A program over `roots` with the options of a tsconfig, where the files of `texts` (absolute path → text)
 * are read from there and not from the disk: a text not yet written, or a file that doesn't exist. Dispose
 * it when done.
 */
export async function openProgramOverTexts(
    api: API,
    tsconfig: string,
    roots: readonly string[],
    texts: ReadonlyMap<string, string>,
): Promise<{ program: Program; checker: Checker; dispose: () => Promise<void> }> {
    const parsed = await api.parseConfigFile(resolve(tsconfig))
    const snapshot = await api.createSnapshot({
        createPrograms: [{ rootFiles: roots.map((f) => resolve(f)), compilerOptions: { ...parsed.options, skipLibCheck: true, noEmit: true } }],
        fileSystem: createFileSystemLayer([...texts].map(([f, t]) => [resolve(f), t] as const)),
    })
    const program = snapshot.operation.createdPrograms[0]
    if (!program) {
        await snapshot.dispose()
        throw new Error('test/lib/tsApi.ts: the server created no program')
    }
    return { program, checker: program.getProject().checker, dispose: () => snapshot.dispose() }
}

let shared: Promise<API> | undefined

/** One API for the whole process, opened on first use; a command line closes it with `closeSharedTsApi` before it exits. */
export function sharedTsApi(): Promise<API> {
    shared ??= openTsApi()
    return shared
}

export async function closeSharedTsApi(): Promise<void> {
    if (!shared) return
    const api = await shared
    shared = undefined
    await api.close()
}
