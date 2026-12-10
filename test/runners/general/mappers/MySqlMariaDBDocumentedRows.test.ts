// Each row of docs/databases/mysql/errors.md and docs/databases/mariadb/errors.md against the mapper, with the error as
// the engine sends it: the number, its SQLSTATE and its text. The `raised.*` tests of the runners raise each number with
// SIGNAL, which sends HY000 and a text of its own, so a reason that the real SQLSTATE or text decides doesn't show there.

import type { DatabaseType } from '#ts-sql-query'
import { describe, expect, test } from '../../../lib/testRunner.js'
import { documentedConditionalMappings, documentedMappings, documentedSubtypes, type DocumentedMapping } from '../../lib/documentedMappings.js'
import { driverError } from './syntheticErrors.js'
import { MARIADB_SERVER_ERRORS, MYSQL_SERVER_ERRORS } from './mySqlMariaDBServerErrors.js'
import { getMariaDBErrorReason, getMySql2ErrorReason } from '#testing'

const SERVER_ERRORS: Record<'mySql' | 'mariaDB', Readonly<Record<number, readonly [sqlState: string, message: string]>>> = {
    mySql: MYSQL_SERVER_ERRORS,
    mariaDB: MARIADB_SERVER_ERRORS,
}

/** The text with a value in each placeholder of the format, as the engine writes it. */
function filled(format: string): string {
    return format.replace(/%(?:\.\*)?[-.0-9]*l{0,2}([a-zA-Z])Q?/g, (_placeholder, conversion: string) => (conversion === 's' ? 'orders' : '3'))
}

/** The text that gives each conditional entry (`... when the message reports ...`) the subtype of its row. */
const TEXT_OF_THE_SUBTYPE: Readonly<Record<string, string>> = {
    missing: 'Statement parameter not bound',
    'wrong count': 'Incorrect parameter count in the call',
    'invalid index': 'Invalid condition number',
    'invalid type': 'Using unsupported buffer type: 3  (parameter: 1)',
    'invalid value': 'Incorrect value',
    'already bound': 'Duplicate parameter: orders',
    'invalid savepoint': 'SAVEPOINT orders does not exist',
}

/** The subtypes of the reason that neither the row nor the fields it says the error carries document. */
function undocumentedSubtypes(reason: object, mapping: DocumentedMapping, subtypes: Set<string>): string[] {
    return Object.entries(reason)
        .filter(([name, value]) => value !== undefined && subtypes.has(name) && !(name in mapping.expected) && !mapping.fields.includes(name))
        .map(([name, value]) => name + ': ' + value)
}

for (const database of ['mySql', 'mariaDB'] as const satisfies readonly DatabaseType[]) {
    describe('documented rows of ' + database, () => {
        const subtypes = documentedSubtypes(database)
        for (const mapping of documentedMappings(database)) {
            const number = mapping.number
            if (typeof number !== 'number' || number >= 45000) continue
            test('row.' + number, () => {
                const serverError = SERVER_ERRORS[database][number]
                // a client or system error of MySQL: HY000, and the name the row gives, as the client library sends it
                const isServerError = number >= 1000 && (number < 2000 || number >= 3000)
                expect({ number, inTheServerList: isServerError ? serverError !== undefined : true }).toEqual({ number, inTheServerList: true })
                const error = serverError
                    ? driverError(filled(serverError[1]), { errno: number, sqlState: serverError[0] })
                    : driverError('', { errno: number, sqlState: 'HY000', code: mapping.code })
                const reason = getMySql2ErrorReason(error, database)
                expect(reason).toMatchObject({ ...mapping.expected, databaseErrorNumber: number })
                expect(undocumentedSubtypes(reason, mapping, subtypes)).toEqual([])
            })
        }
        for (const mapping of documentedConditionalMappings(database)) {
            const { number, code, expected } = mapping
            const subtype = Object.values(expected)[1]
            test('conditional-row.' + number + '.' + (subtype ?? expected.reason), () => {
                // Without a text, the name the driver gives the number decides: of a client error of MariaDB, the mariadb driver's
                const reasonOf = database === 'mariaDB' && code.startsWith('CR_') ? getMariaDBErrorReason : getMySql2ErrorReason
                const error = driverError((subtype && TEXT_OF_THE_SUBTYPE[subtype]) ?? '', { errno: Number(number), sqlState: 'HY000', code })
                const reason = reasonOf(error, database)
                expect(reason).toMatchObject({ ...expected, databaseErrorNumber: number })
                expect(undocumentedSubtypes(reason, mapping, subtypes)).toEqual([])
            })
        }
    })
}
