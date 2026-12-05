// Bytes allocated per operation under Bun. JSC has no counter of allocated bytes, and the size of its heap only changes
// when it collects. With the GC turned off (BUN_JSC_useGC=0) nothing is ever freed, so the growth of the capacity of
// the heap during a run of N operations is what they allocated, to the 16 KiB block. Without GC the process only grows,
// so each case is measured in a child process of its own, with a bounded number of operations.

import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import type { BenchCase } from './cases.js'

export interface AllocationResult {
    bytesPerOp: number[]
    opsPerRound: number
}

const TARGET_BYTES_PER_ROUND = 4 * 1024 * 1024
const MARKER = 'ALLOCATION-RESULT '

async function runOps(op: () => unknown, isAsync: boolean, count: number): Promise<unknown> {
    let sink: unknown
    if (isAsync) {
        for (let i = 0; i < count; i++) {
            sink = await op()
        }
    } else {
        for (let i = 0; i < count; i++) {
            sink = op()
        }
    }
    return sink
}

/** Runs in the child process, started with BUN_JSC_useGC=0; prints the result on stdout */
export async function measureAllocationInChild(benchCase: BenchCase, quick: boolean): Promise<void> {
    const { heapStats } = await import('bun:jsc')
    const capacity = () => heapStats().heapCapacity
    const op = benchCase.setup()
    // The low tiers of the JIT allocate bigger objects for a constructor with a long chain of classes: warm the case
    // up for a while (bounded, the garbage collector is off) so the bytes counted are those of the optimised code
    const warmUpUntil = performance.now() + (quick ? 20 : 200)
    let warmedUp = 0
    while (warmedUp < 20000 && (warmedUp < (quick ? 50 : 500) || performance.now() < warmUpUntil)) {
        await runOps(op, benchCase.async, 50)
        warmedUp += 50
    }

    const probeOps = 20
    let before = capacity()
    await runOps(op, benchCase.async, probeOps)
    const estimate = Math.max(1, (capacity() - before) / probeOps)
    const opsPerRound = Math.min(5000, Math.max(50, Math.ceil(TARGET_BYTES_PER_ROUND / estimate)))

    const bytesPerOp: number[] = []
    const rounds = quick ? 3 : 5
    for (let round = 0; round < rounds; round++) {
        before = capacity()
        await runOps(op, benchCase.async, opsPerRound)
        bytesPerOp.push((capacity() - before) / opsPerRound)
    }
    const result: AllocationResult = { bytesPerOp, opsPerRound }
    process.stdout.write(MARKER + JSON.stringify(result) + '\n')
}

/** Runs in the parent process: measures one case in a child of the same Bun with the GC turned off */
export function measureAllocationInChildProcess(caseName: string, quick: boolean): AllocationResult | string {
    const script = fileURLToPath(new URL('./bench.ts', import.meta.url))
    const args = [script, '--allocation-child', caseName]
    if (quick) {
        args.push('--quick')
    }
    const child = spawnSync(process.execPath, args, {
        env: { ...process.env, BUN_JSC_useGC: '0' },
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
    })
    const line = child.stdout.split('\n').find((text) => text.startsWith(MARKER))
    if (child.status !== 0 || !line) {
        return 'child process failed (exit ' + child.status + '): ' + (child.stderr || child.stdout).trim().slice(0, 500)
    }
    return JSON.parse(line.slice(MARKER.length)) as AllocationResult
}
