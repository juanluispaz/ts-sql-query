// Whether the process runs in UTC, as the query runners read it: by the name of the zone, never by its current
// offset, and again when process.env.TZ changes (Node and Bun change the zone of the process when it is assigned).

import { fileURLToPath } from 'node:url'
import { describe, expect, test } from '../../lib/testRunner.js'
import { resultOfOwnProcess } from '../../lib/ownProcess.js'
import { isUtcSessionTimeZone, isUtcTimeZoneName } from '#testing'

describe('The zone of the process', () => {
    test('a-name-of-utc-is-utc-and-a-zone-at-zero-only-part-of-the-year-is-not', () => {
        for (const name of ['UTC', 'utc', 'Etc/UTC', 'GMT', 'Etc/GMT+0', 'Zulu', ':UTC', 'UTC0']) {
            expect(isUtcTimeZoneName(name)).toBe(true)
        }
        for (const name of ['Europe/London', 'Europe/Lisbon', 'Africa/Abidjan', 'Europe/Madrid', '+00:00']) {
            expect(isUtcTimeZoneName(name)).toBe(false)
        }
        // A zone given to a session may also be an offset of zero
        for (const zone of ['+00:00', '00:00', '-00:00', '+00', 'UTC']) {
            expect(isUtcSessionTimeZone(zone)).toBe(true)
        }
        for (const zone of ['+01:00', 'Europe/London', 'LOCAL', 'DBTIMEZONE']) {
            expect(isUtcSessionTimeZone(zone)).toBe(false)
        }
    })

    test('a-change-of-process-env-tz-while-running-is-seen', () => {
        // The zone changes in a process of its own, never in the process of the tests
        expect(resultOfOwnProcess(fileURLToPath(new URL('./ownProcess/processTimeZoneChange.ts', import.meta.url)), { env: { TZ: 'Europe/Lisbon' } })).toEqual({
            inUtc: true,
            inMadrid: false,
            hourInMadrid: 10,
            inEtcUtc: true,
        })
    }, 60_000)
})
