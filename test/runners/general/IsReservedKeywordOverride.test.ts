// A connection whose isReservedKeyword depends on the instance (here the words it is created with, as an override
// could depend on its compatibilityVersion) quotes the names of the tables, their aliases and their columns as each
// instance says, whichever instance writes a query first.

import { describe, expect, test } from '../../lib/testRunner.js'
import { MockQueryRunner, Table } from '../../../src/exports/v2/index.js'
import { PostgreSqlConnection } from '../../../src/exports/v2/postgresql.js'

class DBConnection extends PostgreSqlConnection<'DBConnection'> {
    readonly reservedWords: readonly string[]
    constructor(queryRunner: MockQueryRunner, reservedWords: readonly string[]) {
        super(queryRunner)
        this.reservedWords = reservedWords
    }
    protected override isReservedKeyword(word: string): boolean {
        return this.reservedWords.includes(word) || super.isReservedKeyword(word)
    }
}

const tTask = new class TTask extends Table<DBConnection, 'TTask'> {
    id = this.primaryKey('id', 'int')
    status = this.column('status', 'string')
    constructor() {
        super('task')
    }
}()

let lastQuery = ''
const queryRunner = new MockQueryRunner((_type, query) => {
    lastQuery = query
    return []
})
const plain = new DBConnection(queryRunner, [])
const reserving = new DBConnection(queryRunner, ['status', 'task', 'other'])

async function selectOf(conn: DBConnection): Promise<string> {
    await conn.selectFrom(tTask)
        .where(tTask.status.equals('open'))
        .select({ id: tTask.id, status: tTask.status })
        .executeSelectMany()
    return lastQuery
}

const other = tTask.as('other')

async function selectOfAlias(conn: DBConnection): Promise<string> {
    await conn.selectFrom(other)
        .select({ status: other.status })
        .executeSelectMany()
    return lastQuery
}

describe('IsReservedKeywordOverride', () => {
    test('two-connections-of-the-same-class-quote-the-same-names-as-each-one-says', async () => {
        expect(await selectOf(plain)).toBe('select id as id, status as status from task where status = $1')
        expect(await selectOf(reserving)).toBe('select id as id, "status" as "status" from "task" where "status" = $1')
        expect(await selectOf(plain)).toBe('select id as id, status as status from task where status = $1')
    })

    test('the-alias-of-a-table-is-quoted-as-each-connection-says', async () => {
        expect(await selectOfAlias(reserving)).toBe('select "other"."status" as "status" from "task" as "other"')
        expect(await selectOfAlias(plain)).toBe('select other.status as status from task as other')
    })
})
