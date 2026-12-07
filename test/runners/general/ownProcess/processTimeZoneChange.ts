// The process of the case of ProcessTimeZone.test.ts that changes process.env.TZ while it runs (Node and Bun change the
// zone of the process when it is assigned): it prints what isProcessInUtc() says after each change, and the hour of a
// Date in Madrid.

import { isProcessInUtc } from '#testing'
import { printResult } from '../../../lib/ownProcess.js'

process.env['TZ'] = 'UTC'
const inUtc = isProcessInUtc()
process.env['TZ'] = 'Europe/Madrid'
const inMadrid = isProcessInUtc()
const hourInMadrid = new Date('2024-01-14T09:00:00Z').getHours()
process.env['TZ'] = 'Etc/UTC'
const inEtcUtc = isProcessInUtc()
printResult({ inUtc, inMadrid, hourInMadrid, inEtcUtc })
