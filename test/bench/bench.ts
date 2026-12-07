// The bench of the hot path of the library: building queries, converting values and reading results, on a
// MockQueryRunner, without a database. Run it with `bun run bench` or `npm run bench`; see README.md.

import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { measureAllocationInChild, measureAllocationInChildProcess } from './allocation.js'
import { cases, type BenchCase } from './cases.js'
import { createProbe, now, type Probe, type RuntimeName } from './measure.js'

const HELP = `Usage: bench.ts [options]

Measures the time, the bytes allocated and the passes of the GC per operation of each case.

Options:
  --filter <regex>     Only the cases whose name matches
  --rounds <n>         Measured rounds per case (default 11; --quick: 3)
  --round-ms <ms>      Target duration of a round (default 100; --quick: 10)
  --quick              Few iterations, to try the bench (results are noisy)
  --json <file>        Where to write the results (default .bench/last.json)
  --save-baseline      Also write the results as .bench/baseline.<runtime>.json
  --no-compare         Don't compare with the baseline of this runtime
  --list               List the cases and exit
  -h, --help           This help
`

interface Options {
    filter: RegExp | undefined
    rounds: number
    roundMs: number
    quick: boolean
    json: string
    saveBaseline: boolean
    compare: boolean
    list: boolean
    allocationChild: string | undefined
}

interface Stats {
    median: number
    min: number
    max: number
}

interface CaseResult {
    name: string
    description: string
    skipped?: string | undefined
    opsPerRound?: number | undefined
    nsPerOp?: Stats | undefined
    bytesPerOp?: Stats | undefined
    bytesSource?: string | undefined
    gcPerRound?: { count: Stats; ms: Stats } | undefined
    /** A retain.* case: the bytes of the heap still alive after each operation, and its limit */
    retained?: { bytesPerOp: Stats; ops: number; maxBytesPerOp: number; exceeded: boolean } | undefined
}

interface BenchReport {
    runtime: RuntimeName
    runtimeVersion: string
    platform: string
    date: string
    rounds: number
    roundMs: number
    quick: boolean
    results: CaseResult[]
}

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const BENCH_DIR = resolve(REPO, '.bench')

function fail(message: string): never {
    process.stderr.write('bench: ' + message + '\n')
    process.exit(2)
}

function parseArgs(argv: string[]): Options {
    const options: Options = {
        filter: undefined,
        rounds: 0,
        roundMs: 0,
        quick: false,
        json: resolve(BENCH_DIR, 'last.json'),
        saveBaseline: false,
        compare: true,
        list: false,
        allocationChild: undefined,
    }
    const value = (i: number, flag: string): string => {
        const next = argv[i + 1]
        if (next === undefined) {
            fail(flag + ' needs a value')
        }
        return next
    }
    const positive = (text: string, flag: string): number => {
        const n = Number(text)
        if (!Number.isFinite(n) || n <= 0) {
            fail(flag + ' needs a positive number, got ' + text)
        }
        return n
    }
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i]!
        switch (arg) {
            case '-h':
            case '--help':
                process.stdout.write(HELP)
                process.exit(0)
            case '--filter':
                options.filter = new RegExp(value(i++, arg))
                break
            case '--rounds':
                options.rounds = Math.floor(positive(value(i++, arg), arg))
                break
            case '--round-ms':
                options.roundMs = positive(value(i++, arg), arg)
                break
            case '--quick':
                options.quick = true
                break
            case '--json':
                options.json = resolve(value(i++, arg))
                break
            case '--save-baseline':
                options.saveBaseline = true
                break
            case '--no-compare':
                options.compare = false
                break
            case '--list':
                options.list = true
                break
            case '--allocation-child':
                options.allocationChild = value(i++, arg)
                break
            default:
                fail('unknown option ' + arg + ' (see --help)')
        }
    }
    if (!options.rounds) {
        options.rounds = options.quick ? 3 : 11
    }
    if (!options.roundMs) {
        options.roundMs = options.quick ? 10 : 100
    }
    return options
}

function stats(values: readonly number[]): Stats {
    const sorted = [...values].sort((a, b) => a - b)
    const middle = sorted.length >> 1
    const median = sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
    return { median, min: sorted[0]!, max: sorted[sorted.length - 1]! }
}

/** Half of the range of the rounds, in % of the median */
function spread(value: Stats): number {
    return value.median ? ((value.max - value.min) / value.median) * 50 : 0
}

const sink: { value: unknown } = { value: undefined }

async function runOps(op: () => unknown, isAsync: boolean, count: number): Promise<void> {
    if (isAsync) {
        for (let i = 0; i < count; i++) {
            sink.value = await op()
        }
    } else {
        for (let i = 0; i < count; i++) {
            sink.value = op()
        }
    }
}

async function runFor(op: () => unknown, isAsync: boolean, ms: number): Promise<number> {
    const start = now()
    let ops = 0
    let batch = 1
    while (now() - start < ms) {
        await runOps(op, isAsync, batch)
        ops += batch
        batch = Math.min(batch * 2, 1024)
    }
    return (now() - start) / ops
}

/**
 * A retain.* case: the growth of the heap still alive after a full collection, from before to after the operations of
 * a round, per operation; the case fails when the median of the rounds exceeds its limit
 */
async function measureRetained(benchCase: BenchCase, retain: NonNullable<BenchCase['retain']>, options: Options, probe: Probe): Promise<CaseResult> {
    if (probe.liveHeapBytes() === undefined) {
        return { name: benchCase.name, description: benchCase.description, skipped: "the runtime can't force a full collection (run node with --expose-gc)" }
    }
    const op = benchCase.setup()
    // A round not measured: what is created once (the code the JIT optimizes, the caches of the first query) is not
    // what each query keeps, and without it the first round on Node keeps ~6-10 B per operation more
    await runOps(op, benchCase.async, retain.ops)
    const rounds = options.quick ? 1 : 3
    const bytes: number[] = []
    const ns: number[] = []
    for (let round = 0; round < rounds; round++) {
        const before = probe.liveHeapBytes()!
        const start = now()
        await runOps(op, benchCase.async, retain.ops)
        const end = now()
        const after = probe.liveHeapBytes()!
        bytes.push((after - before) / retain.ops)
        ns.push(((end - start) * 1e6) / retain.ops)
    }
    const bytesPerOp = stats(bytes)
    return {
        name: benchCase.name,
        description: benchCase.description,
        opsPerRound: retain.ops,
        nsPerOp: stats(ns),
        retained: { bytesPerOp, ops: retain.ops, maxBytesPerOp: retain.maxBytesPerOp, exceeded: bytesPerOp.median > retain.maxBytesPerOp },
    }
}

async function measureCase(benchCase: BenchCase, options: Options, probe: Probe): Promise<CaseResult> {
    const skipped = benchCase.skipReason?.()
    if (skipped) {
        return { name: benchCase.name, description: benchCase.description, skipped }
    }
    if (benchCase.retain) {
        return measureRetained(benchCase, benchCase.retain, options, probe)
    }
    const op = benchCase.setup()
    await runFor(op, benchCase.async, options.quick ? 30 : 300)
    const msPerOp = await runFor(op, benchCase.async, options.roundMs / 2)
    const opsPerRound = Math.max(1, Math.ceil(options.roundMs / msPerOp))

    const ns: number[] = []
    const bytes: number[] = []
    const gcCount: number[] = []
    const gcMs: number[] = []
    let gcMeasured = true
    probe.startGcRecording()
    for (let round = 0; round < options.rounds; round++) {
        probe.fullGc()
        // The pass of fullGc is reported asynchronously: let it arrive before the round begins
        await probe.gcPassesBetween(0, now())
        const allocatedBefore = probe.allocatedBytes()
        const start = now()
        await runOps(op, benchCase.async, opsPerRound)
        const end = now()
        const allocatedAfter = probe.allocatedBytes()
        ns.push(((end - start) * 1e6) / opsPerRound)
        if (allocatedBefore !== undefined && allocatedAfter !== undefined) {
            bytes.push((allocatedAfter - allocatedBefore) / opsPerRound)
        }
        const passes = await probe.gcPassesBetween(start, end)
        if (passes) {
            gcCount.push(passes.count)
            gcMs.push(passes.ms)
        } else {
            gcMeasured = false
        }
    }

    const result: CaseResult = {
        name: benchCase.name,
        description: benchCase.description,
        opsPerRound,
        nsPerOp: stats(ns),
        gcPerRound: gcMeasured ? { count: stats(gcCount), ms: stats(gcMs) } : undefined,
    }
    if (bytes.length) {
        result.bytesPerOp = stats(bytes)
        result.bytesSource = 'v8 total_allocated_bytes'
    } else if (probe.runtime === 'bun') {
        const allocation = measureAllocationInChildProcess(benchCase.name, options.quick)
        if (typeof allocation === 'string') {
            process.stderr.write('bench: bytes/op of ' + benchCase.name + ' not measured: ' + allocation + '\n')
        } else {
            result.bytesPerOp = stats(allocation.bytesPerOp)
            result.bytesSource = 'jsc heapCapacity, GC off, ' + allocation.opsPerRound + ' ops/round'
        }
    }
    return result
}

function formatNs(value: number): string {
    if (value >= 1e6) {
        return (value / 1e6).toFixed(2) + ' ms'
    }
    if (value >= 1e3) {
        return (value / 1e3).toFixed(2) + ' µs'
    }
    return value.toFixed(0) + ' ns'
}

function formatBytes(value: number): string {
    if (value >= 1024 * 1024) {
        return (value / 1024 / 1024).toFixed(2) + ' MiB'
    }
    if (value >= 1024) {
        return (value / 1024).toFixed(1) + ' KiB'
    }
    return value.toFixed(0) + ' B'
}

function formatDelta(current: number, base: number, significant: boolean): string {
    if (!base) {
        return '-'
    }
    const delta = ((current - base) / base) * 100
    return (delta >= 0 ? '+' : '') + delta.toFixed(1) + '%' + (significant ? (delta > 0 ? ' ▲' : ' ▼') : '')
}

/** A time difference is out of the noise when it exceeds 10% and the spread of both runs added: between runs the
 * machine drifts more than within one (see README.md § Noise) */
function timeIsSignificant(current: Stats, base: Stats): boolean {
    const delta = (Math.abs(current.median - base.median) / base.median) * 100
    return delta > Math.max(10, spread(current) + spread(base))
}

/** A bytes difference is out of the noise when it exceeds 2%, 64 bytes and the spread of both runs added */
function bytesIsSignificant(current: Stats, base: Stats): boolean {
    const difference = Math.abs(current.median - base.median)
    const delta = base.median ? (difference / base.median) * 100 : Infinity
    return difference > 64 && delta > Math.max(2, spread(current) + spread(base))
}

function printTable(report: BenchReport, baseline: BenchReport | undefined): void {
    const baseByName = new Map((baseline?.results ?? []).map((result) => [result.name, result] as const))
    const header = ['case', 'time/op', '±%', 'bytes/op', '±%', 'GC/round', 'GC ms/round', 'ops/round']
    if (baseline) {
        header.push('Δ time', 'Δ bytes')
    }
    const rows: string[][] = [header]
    for (const result of report.results) {
        if (result.retained) {
            continue
        }
        if (result.skipped || !result.nsPerOp) {
            rows.push([result.name, 'skipped: ' + (result.skipped ?? '')])
            continue
        }
        const row = [
            result.name,
            formatNs(result.nsPerOp.median),
            spread(result.nsPerOp).toFixed(1),
            result.bytesPerOp ? formatBytes(result.bytesPerOp.median) : 'n/a',
            result.bytesPerOp ? spread(result.bytesPerOp).toFixed(1) : '',
            result.gcPerRound ? String(result.gcPerRound.count.median) : 'n/a',
            result.gcPerRound ? result.gcPerRound.ms.median.toFixed(2) : 'n/a',
            String(result.opsPerRound),
        ]
        if (baseline) {
            const base = baseByName.get(result.name)
            if (base?.nsPerOp) {
                row.push(formatDelta(result.nsPerOp.median, base.nsPerOp.median, timeIsSignificant(result.nsPerOp, base.nsPerOp)))
            } else {
                row.push('new')
            }
            if (base?.bytesPerOp && result.bytesPerOp) {
                row.push(formatDelta(result.bytesPerOp.median, base.bytesPerOp.median, bytesIsSignificant(result.bytesPerOp, base.bytesPerOp)))
            } else {
                row.push(base ? 'n/a' : 'new')
            }
        }
        rows.push(row)
    }
    const widths = header.map((_, column) => Math.max(...rows.filter((row) => row.length > 2).map((row) => (row[column] ?? '').length)))
    const line = (row: string[]) =>
        row.length <= 2 ? row.join('  ') : row.map((cell, column) => (column === 0 ? cell.padEnd(widths[column]!) : cell.padStart(widths[column]!))).join('  ')
    process.stdout.write('\n' + line(rows[0]!) + '\n' + widths.map((width) => '-'.repeat(width)).join('  ') + '\n')
    for (const row of rows.slice(1)) {
        process.stdout.write(line(row) + '\n')
    }
    if (baseline) {
        process.stdout.write(
            '\nΔ against the baseline of ' +
                baseline.date +
                ' (' +
                baseline.runtime +
                ' ' +
                baseline.runtimeVersion +
                (baseline.quick ? ', quick' : '') +
                '); ▲ ▼ = out of the noise\n',
        )
    }
}

/** The retain.* cases: the bytes each operation leaves alive, against the limit of the case */
function printRetained(report: BenchReport): void {
    const results = report.results.filter((result) => result.retained)
    if (!results.length) {
        return
    }
    const rows = [['case', 'retained/op', 'min', 'max', 'limit', 'ops/round', 'result']]
    for (const result of results) {
        const retained = result.retained!
        rows.push([
            result.name,
            retained.bytesPerOp.median.toFixed(1) + ' B',
            retained.bytesPerOp.min.toFixed(1) + ' B',
            retained.bytesPerOp.max.toFixed(1) + ' B',
            retained.maxBytesPerOp + ' B',
            String(retained.ops),
            retained.exceeded ? 'FAIL' : 'ok',
        ])
    }
    const widths = rows[0]!.map((_, column) => Math.max(...rows.map((row) => row[column]!.length)))
    const line = (row: string[]) => row.map((cell, column) => (column === 0 ? cell.padEnd(widths[column]!) : cell.padStart(widths[column]!))).join('  ')
    process.stdout.write(
        '\nRetained memory (heap alive after a full collection, per operation)\n' +
            line(rows[0]!) +
            '\n' +
            widths.map((width) => '-'.repeat(width)).join('  ') +
            '\n',
    )
    for (const row of rows.slice(1)) {
        process.stdout.write(line(row) + '\n')
    }
}

function readBaseline(path: string): BenchReport | undefined {
    if (!existsSync(path)) {
        return undefined
    }
    try {
        return JSON.parse(readFileSync(path, 'utf8')) as BenchReport
    } catch (error) {
        process.stderr.write('bench: ignoring the unreadable baseline ' + path + ': ' + String(error) + '\n')
        return undefined
    }
}

function writeJson(path: string, report: BenchReport): void {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, JSON.stringify(report, null, 2) + '\n')
}

async function main(): Promise<void> {
    const options = parseArgs(process.argv.slice(2))

    if (options.allocationChild) {
        const benchCase = cases.find((candidate) => candidate.name === options.allocationChild)
        if (!benchCase) {
            fail('unknown case ' + options.allocationChild)
        }
        await measureAllocationInChild(benchCase, options.quick)
        return
    }

    const selected = cases.filter((benchCase) => !options.filter || options.filter.test(benchCase.name))
    if (options.list) {
        for (const benchCase of selected) {
            process.stdout.write(benchCase.name.padEnd(32) + benchCase.description + '\n')
        }
        return
    }
    if (!selected.length) {
        fail('no case matches ' + String(options.filter))
    }

    const probe = createProbe()
    for (const warning of probe.warnings) {
        process.stderr.write('bench: ' + warning + '\n')
    }
    process.stdout.write(
        'bench: ' +
            probe.runtime +
            ' ' +
            probe.runtimeVersion +
            ', ' +
            selected.length +
            ' cases, ' +
            options.rounds +
            ' rounds of ~' +
            options.roundMs +
            ' ms' +
            (options.quick ? ' (quick)' : '') +
            '\n',
    )

    const results: CaseResult[] = []
    for (const benchCase of selected) {
        process.stdout.write('  ' + benchCase.name + '…\n')
        const result = await measureCase(benchCase, options, probe)
        if (result.skipped) {
            process.stderr.write('bench: ' + benchCase.name + ' skipped: ' + result.skipped + '\n')
        }
        results.push(result)
    }
    const report: BenchReport = {
        runtime: probe.runtime,
        runtimeVersion: probe.runtimeVersion,
        platform: process.platform + '-' + process.arch,
        date: new Date().toISOString(),
        rounds: options.rounds,
        roundMs: options.roundMs,
        quick: options.quick,
        results,
    }
    const baselinePath = resolve(BENCH_DIR, 'baseline.' + probe.runtime + '.json')
    const baseline = options.compare ? readBaseline(baselinePath) : undefined
    if (report.results.some((result) => !result.retained)) {
        printTable(report, baseline)
    }
    printRetained(report)

    writeJson(options.json, report)
    process.stdout.write('\nResults: ' + options.json + '\n')
    if (options.saveBaseline) {
        writeJson(baselinePath, report)
        process.stdout.write('Baseline saved: ' + baselinePath + '\n')
    }
    const exceeded = results.filter((result) => result.retained?.exceeded)
    if (exceeded.length) {
        process.stderr.write('bench: retained memory over the limit: ' + exceeded.map((result) => result.name).join(', ') + '\n')
        process.exitCode = 1
    }
}

await main()
