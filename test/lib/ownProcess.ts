// A process of its own for what can't run in the process of the tests: what needs another environment from its start
// (test/environments/), and what changes something that isn't ours to be tested (a global, an object of the runtime, a
// setting of a driver). The workers of the tests run many files one after another, and what one of them changes is seen
// through an `await` by any other work of the worker; in a child process nobody else sees it. The script of the child
// lives in an `ownProcess/` folder next to its test (the rule ts-sql-query/no-foreign-mutation lets it change what it
// needs, test/lib/lint/README.md) and prints its result with printResult.

import { spawnSync } from 'node:child_process'

/**
 * The arguments that run a probe of TypeScript in a child process of the runtime of the tests: Bun runs it as it is;
 * Node with tsx, and with Temporal from the polyfill where it has none (see test/lib/setupTemporal.ts)
 */
export function probeArguments(probe: string): string[] {
    return typeof globalThis.Bun !== 'undefined' ? [probe] : ['--import', 'tsx', '--import', 'temporal-polyfill/global', probe]
}

const RESULT_MARKER = '\n@@result of the own process@@'

/** In the child: prints its result, as JSON, after what else it printed */
export function printResult(result: unknown): void {
    process.stdout.write(RESULT_MARKER + JSON.stringify(result) + '\n')
}

export interface OwnProcessOptions {
    readonly args?: readonly string[] | undefined
    /** Variables added to the environment of the tests; undefined removes the variable */
    readonly env?: Record<string, string | undefined> | undefined
    readonly timeout?: number | undefined
}

/**
 * Runs the script in a child process of the runtime of the tests (it inherits the environment, TZ=UTC included) and
 * gives the result it printed with printResult; fails with what it printed when it printed none or ended with an error
 */
export function resultOfOwnProcess<T>(script: string, options: OwnProcessOptions = {}): T {
    const env: Record<string, string | undefined> = { ...process.env, ...options.env }
    for (const key of Object.keys(env)) {
        if (env[key] === undefined) delete env[key]
    }
    const run = spawnSync(process.execPath, [...probeArguments(script), ...(options.args ?? [])], {
        encoding: 'utf8',
        env,
        maxBuffer: 64 * 1024 * 1024,
        timeout: options.timeout ?? 60_000,
    })
    const marker = run.stdout?.lastIndexOf(RESULT_MARKER) ?? -1
    if (run.status !== 0 || marker < 0) {
        throw new Error(
            `The own process ${script} ended with ${run.error?.message ?? `status ${run.status} (signal ${run.signal})`} and ${marker < 0 ? 'no result' : 'a result'}\nstdout: ${String(run.stdout).slice(-4000)}\nstderr: ${String(run.stderr).slice(-4000)}`,
        )
    }
    return JSON.parse(run.stdout.slice(marker + RESULT_MARKER.length)) as T
}
