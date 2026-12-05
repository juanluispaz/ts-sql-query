// A localDate keeps its day on SQLite with the process in any zone: written and read back, and read from the text of a
// day without time, with every date and time format. The suite pins UTC, and the zone is set when a process starts, so
// each zone runs in a process of its own: see localDateInAnyZone/probe.ts.

import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from '../../lib/testRunner.js'
import { isEnvironmentVersionSelected } from '../lib/versions.js'
import { probeArguments } from '../lib/probeArguments.js'

const probe = fileURLToPath(new URL('./localDateInAnyZone/probe.ts', import.meta.url))
const runtimeArguments = probeArguments(probe)

// West and east of UTC, Kolkata with half hours; a localDate is read at 10:00 UTC of its day, the same day in these zones
const zones = ['UTC', 'Europe/Madrid', 'America/New_York', 'Asia/Tokyo', 'Asia/Kolkata']

function run(zone: string, driver: 'native' | 'wasm'): string[] {
    const result = spawnSync(process.execPath, [...runtimeArguments, driver], { encoding: 'utf8', env: { ...process.env, TZ: zone } })
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    return JSON.parse(result.stdout)
}

// Once, in the pass of the newest versions (SQLite has no docker images)
describe.skipIf(!isEnvironmentVersionSelected('sqlite', 'newest'))('SQLite: a localDate keeps its day in any zone', () => {
    for (const zone of zones) {
        test(`with every format, the day of a localDate in ${zone}`, () => {
            expect(run(zone, 'native')).toEqual([])
        }, 60_000)

        test(`with every format on sqlite-wasm, the day of a localDate in ${zone}`, () => {
            expect(run(zone, 'wasm')).toEqual([])
        }, 60_000)
    }
})
