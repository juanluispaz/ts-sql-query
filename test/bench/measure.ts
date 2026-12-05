// What each runtime offers to measure a case: a forced full GC, a counter of the bytes allocated, and the passes of
// the GC during a round. See README.md § "What each runtime measures".

import { PerformanceObserver, performance } from 'node:perf_hooks'
import { getHeapStatistics } from 'node:v8'

export type RuntimeName = 'node' | 'bun'

export interface GcPasses {
    count: number
    ms: number
}

export interface Probe {
    readonly runtime: RuntimeName
    readonly runtimeVersion: string
    /** Warnings about what this runtime can't measure, shown once */
    readonly warnings: readonly string[]
    /** Forces a full collection, when the runtime allows it */
    fullGc(): void
    /** Bytes allocated since the process started, exact; undefined when the runtime has no such counter */
    allocatedBytes(): number | undefined
    /** Bytes of the heap still alive after a full collection; undefined when the runtime can't force one */
    liveHeapBytes(): number | undefined
    /** Starts recording the passes of the GC */
    startGcRecording(): void
    /** The passes of the GC that started between from and to (performance.now()); undefined when not measurable */
    gcPassesBetween(from: number, to: number): Promise<GcPasses | undefined>
}

interface GcRecord {
    start: number
    duration: number
}

class NodeProbe implements Probe {
    readonly runtime = 'node'
    readonly runtimeVersion = process.versions.node
    readonly warnings: string[] = []
    private readonly gcFunction: (() => void) | undefined
    private readonly hasAllocatedCounter: boolean
    private readonly records: GcRecord[] = []
    private observer: PerformanceObserver | undefined

    constructor() {
        const gc = (globalThis as { gc?: () => void }).gc
        this.gcFunction = typeof gc === 'function' ? gc : undefined
        if (!this.gcFunction) {
            this.warnings.push('gc() is not exposed (run node with --expose-gc): rounds start without a full collection')
        }
        // Older versions of Node don't have it, whatever the types say
        this.hasAllocatedCounter = typeof getHeapStatistics().total_allocated_bytes === 'number'
        if (!this.hasAllocatedCounter) {
            this.warnings.push('getHeapStatistics() has no total_allocated_bytes in this Node version: bytes/op is n/a')
        }
    }

    fullGc(): void {
        this.gcFunction?.()
    }

    liveHeapBytes(): number | undefined {
        if (!this.gcFunction) {
            return undefined
        }
        // A second pass frees what the finalizers of the first one released
        this.gcFunction()
        this.gcFunction()
        return process.memoryUsage().heapUsed
    }

    allocatedBytes(): number | undefined {
        if (!this.hasAllocatedCounter) {
            return undefined
        }
        return getHeapStatistics().total_allocated_bytes
    }

    startGcRecording(): void {
        if (this.observer) {
            return
        }
        this.observer = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
                this.records.push({ start: entry.startTime, duration: entry.duration })
            }
        })
        this.observer.observe({ entryTypes: ['gc'] })
    }

    async gcPassesBetween(from: number, to: number): Promise<GcPasses> {
        // The gc entries reach the observer asynchronously, after the round
        await new Promise((resolve) => setImmediate(resolve))
        await new Promise((resolve) => setImmediate(resolve))
        let count = 0
        let ms = 0
        let keep = 0
        for (const record of this.records) {
            if (record.start >= from && record.start < to) {
                count++
                ms += record.duration
            } else if (record.start >= to) {
                this.records[keep++] = record
            }
        }
        this.records.length = keep
        return { count, ms }
    }
}

/** The part of Bun's global the probe uses (test/lib/testRunner.ts declares a narrower one) */
const bunGlobal = (globalThis as unknown as { Bun: { version: string, gc(force: boolean): void } }).Bun

class BunProbe implements Probe {
    readonly runtime = 'bun'
    readonly runtimeVersion = bunGlobal.version
    readonly warnings: string[] = []

    fullGc(): void {
        bunGlobal.gc(true)
    }

    liveHeapBytes(): number {
        bunGlobal.gc(true)
        bunGlobal.gc(true)
        return process.memoryUsage().heapUsed
    }

    allocatedBytes(): undefined {
        // JSC has no counter of the bytes allocated: bytes/op is measured in a child process (see allocation.ts)
        return undefined
    }

    startGcRecording(): void {
        // JSC exposes no event nor counter of its passes
    }

    async gcPassesBetween(): Promise<undefined> {
        return undefined
    }
}

export function createProbe(): Probe {
    return typeof Bun !== 'undefined' ? new BunProbe() : new NodeProbe()
}

export function now(): number {
    return performance.now()
}
