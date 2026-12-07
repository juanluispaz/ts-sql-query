// The process of the cases of a runtime without Temporal (PlainTemporalValues.test.ts, InstantValues.test.ts): it
// removes Temporal from its own process, reads a plainDateTime and an instant over a MockQueryRunner, puts Temporal back
// and reads them again (the library reaches Temporal on each call), and prints what each read gave: the value as text,
// or the reason of the error.

import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { Table, TsSqlError, MockQueryRunner } from '#ts-sql-query'
import { printResult } from '../../../lib/ownProcess.js'

class DBConnection extends PostgreSqlConnection<'DBConnection'> {}

const tEvent = new (class TEvent extends Table<DBConnection, 'TEvent'> {
    moment = this.column('moment', 'plainDateTime')
    at = this.column('at', 'instant')
    constructor() {
        super('event')
    }
})()

let rowToReturn: Record<string, unknown> = {}
const conn = new DBConnection(new MockQueryRunner(() => rowToReturn))

async function read(column: 'moment' | 'at', value: string): Promise<string> {
    rowToReturn = { [column]: value }
    try {
        return String(
            (
                await conn
                    .selectFrom(tEvent)
                    .select({ [column]: tEvent[column] })
                    .executeSelectOne()
            )[column],
        )
    } catch (error) {
        return error instanceof TsSqlError ? error.errorReason.reason : String(error)
    }
}

async function reads(): Promise<{ plainDateTime: string; instant: string }> {
    return { plainDateTime: await read('moment', '2024-01-14 09:15:30'), instant: await read('at', '2024-01-14 09:15:30Z') }
}

const temporal = Object.getOwnPropertyDescriptor(globalThis, 'Temporal')!
Reflect.deleteProperty(globalThis, 'Temporal')
const without = await reads()
Object.defineProperty(globalThis, 'Temporal', temporal)
const withTemporalAgain = await reads()
printResult({ without, withTemporalAgain })
