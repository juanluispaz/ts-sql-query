// The process of the ConsoleLogQueryRunner cases of LoggingQueryRunner.test.ts: it replaces console.log of its own
// process with one that keeps the arguments of each call, runs each case over a MockQueryRunner, and prints, for each
// case, what was written (an error as `{ isError: true, name, message }`).

import { NoopQueryRunner, ConsoleLogQueryRunner, type ConsoleLogQueryRunnerOpts, MockQueryRunner, type QueryRunner, TsSqlError } from '#ts-sql-query'
import { QUERY_CALLS, sampleResult } from '../../lib/queryRunnerCalls.js'
import { printResult } from '../../../lib/ownProcess.js'
import { queryContextWithoutConnection } from '../../../lib/queryContextWithoutConnection.js'
import { ofDatabase } from '../../../lib/ofDatabase.js'

const failure = new Error('database failure')

function mock(fail = false): MockQueryRunner {
    const shapes = new Map(QUERY_CALLS.map((c) => [c.type, c.shape]))
    return ofDatabase(
        new MockQueryRunner((type) => {
            if (fail) throw failure
            const shape = shapes.get(type)
            return shape ? sampleResult(shape) : undefined
        }, {}),
        'postgreSql',
    )
}

function described(value: unknown): unknown {
    if (value instanceof Error) return { isError: true, name: value.name, message: value.message }
    if (Array.isArray(value)) return value.map(described)
    if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, described(inner)]))
    return value
}

let logged: unknown[][] = []
console.log = (...args: unknown[]) => {
    logged.push(args.map<unknown>(described))
}

async function run(opts: ConsoleLogQueryRunnerOpts | undefined, fail = false): Promise<unknown[][]> {
    logged = []
    const runner: QueryRunner = new ConsoleLogQueryRunner(mock(fail), opts)
    try {
        await runner.executeQuery('selectOneRow', 'select 1', [7], queryContextWithoutConnection())
    } catch (error) {
        if (error !== failure) throw error
    }
    return logged
}

const result: Record<string, unknown> = {}
result['logs-the-query'] = await run(undefined)
result['logs-the-result'] = await run({ logResults: true })
result['logs-the-result-as-an-object'] = await run({ logResults: true, paramsAsObject: true })
result['logs-the-end-without-the-result'] = await run({ logDurations: true, includeLogPhase: true })
result['logs-the-end-without-the-result-as-an-object'] = await run({ logTimestamps: true, paramsAsObject: true, timeGranularity: 'us' })
result['logs-the-error'] = await run({ logDurations: true, logTimestamps: true, timeGranularity: 'ns', includeLogPhase: true }, true)
result['logs-the-error-as-an-object'] = await run({ logResults: true, paramsAsObject: true }, true)

logged = []
const overNoop = new ConsoleLogQueryRunner(new NoopQueryRunner())
let reason: string | undefined
try {
    reason = overNoop.database
} catch (error) {
    reason = error instanceof TsSqlError ? error.errorReason.reason : String(error)
}
const rows = await overNoop.executeQuery('selectManyRows', 'select 1', [], queryContextWithoutConnection())
result['console-log-over-a-noop-query-runner'] = {
    reason,
    rows,
    database: new ConsoleLogQueryRunner(ofDatabase(new NoopQueryRunner(), 'sqlite')).database,
    logged,
}

printResult(result)
