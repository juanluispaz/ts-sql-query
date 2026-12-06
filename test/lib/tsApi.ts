// The one place the tooling of test/ opens the API of TypeScript 7.1 (`typescript/async`):
// the audit, the authoring tools, the code indexer and the tests of test/runners/general.
// How it works, which server it talks to and why: test/lib/TS_API.md.

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { API } from 'typescript/async'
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
    const mod = await import(pathToFileURL(join(root, 'lib', 'getExePath.js')).href) as {
        default: (modules: object) => string
    }
    return mod.default({
        fs: await import('node:fs'), module: await import('node:module'),
        path: await import('node:path'), url: await import('node:url'),
    })
}

/** Start the server and its client. Close it with `api.close()` when done: the server is a child process. */
export async function openTsApi(server: TsServer = DEFAULT_TS_SERVER): Promise<API> {
    const tsserverPath = server === 'tsrs' ? await tsrsBinary() : undefined
    return new API(tsserverPath ? { cwd: process.cwd(), tsserverPath } : { cwd: process.cwd() })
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
export async function openProgram(api: API, tsconfig: string, keep?: (fileName: string) => boolean): Promise<{ program: Program, checker: Checker }> {
    const parsed = await api.parseConfigFile(resolve(tsconfig))
    const fileNames = keep ? parsed.fileNames.filter(keep) : parsed.fileNames
    const program = await api.createProgram(fileNames, { ...parsed.options, skipLibCheck: true, noEmit: true })
    return { program, checker: program.getProject().checker }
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
