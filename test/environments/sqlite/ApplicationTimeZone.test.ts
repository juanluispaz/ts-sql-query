// What the date functions of SQLite compute against what JavaScript says for the same value, with the process started
// in another zone: the strategy of dates decides the zone of the parts of a value (the one of the application for a
// local text, UTC for the rest), and an instant is the same in all of them. The suite pins UTC, and SQLite reads the zone from the C library when the process starts, so this
// needs a process of its own: see applicationTimeZone/probe.ts.

import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from '../../lib/testRunner.js'
import { isEnvironmentVersionSelected } from '../lib/versions.js'
import { probeArguments } from '../../lib/ownProcess.js'

const probe = fileURLToPath(new URL('./applicationTimeZone/probe.ts', import.meta.url))
const runtimeArguments = probeArguments(probe)

// Madrid and New York change their offset in summer, Kolkata has half hours, London kept +1 all through 1970, and
// between Pago Pago and Kiritimati the day is different from the UTC one at any time of the day
const zones = ['UTC', 'Europe/Madrid', 'America/New_York', 'Asia/Kolkata', 'Europe/London', 'Pacific/Pago_Pago', 'Pacific/Kiritimati']

function run(zone: string, compatibilityVersion = Number.POSITIVE_INFINITY, driver = 'native') {
    const result = spawnSync(process.execPath, [...runtimeArguments, String(compatibilityVersion), driver], {
        encoding: 'utf8',
        env: { ...process.env, TZ: zone },
    })
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    return JSON.parse(result.stdout) as { mismatches: string[]; formatsWithOneValueForTheRepeatedHour: string[] }
}

// Once, in the pass of the newest versions (SQLite has no docker images)
describe.skipIf(!isEnvironmentVersionSelected('sqlite', 'newest'))('SQLite and the zone of the application', () => {
    for (const zone of zones) {
        test(`the database and JavaScript agree in ${zone}`, () => {
            expect(run(zone).mismatches).toEqual([])
        }, 60_000)
    }

    for (const zone of ['Europe/Madrid', 'Asia/Kolkata']) {
        test(`with SQL for an older SQLite, they agree in ${zone}`, () => {
            expect(run(zone, 3_030_000).mismatches).toEqual([])
        }, 60_000)

        test(`on sqlite-wasm, they agree in ${zone}`, () => {
            expect(run(zone, Number.POSITIVE_INFINITY, 'wasm').mismatches).toEqual([])
        }, 60_000)
    }

    test('the two instants of the hour that repeats are the same text in a localdate format, and only there', () => {
        expect(run('Europe/Madrid').formatsWithOneValueForTheRepeatedHour).toEqual([
            'localdate seconds as text',
            'localdate milliseconds as text',
            'localdate seconds as text using T separator',
            'localdate milliseconds as text using T separator',
        ])
        expect(run('UTC').formatsWithOneValueForTheRepeatedHour).toEqual([])
    }, 60_000)
})
