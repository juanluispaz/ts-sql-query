// The rules of a nested object of a projection apply in their order, when the rows are read as in its type: an object
// with a value required in it (rule 1) is there when that value is, even if every other value comes from a left join
// that found no row (what rule 2 would look at).

import { describe, expect, test } from '../../lib/testRunner.js'
import { assertType, type Exact } from '../../lib/assertType.js'
import { MockQueryRunner, Table } from '#ts-sql-query'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'

class DBConnection extends PostgreSqlConnection<'DBConnection'> {}

const tCompany = new (class TCompany extends Table<DBConnection, 'TCompany'> {
    id = this.primaryKey('id', 'int')
    name = this.column('name', 'string')
    parentId = this.optionalColumn('parent_id', 'int')
    constructor() {
        super('company')
    }
})()

/** The connection whose query gives one row with the values given */
function connectionReading(row: Record<string, unknown>) {
    return new DBConnection(new MockQueryRunner(() => [row]))
}

const parent = tCompany.forUseInLeftJoinAs('parent')

describe('ProjectionRulesOrder', () => {
    test('an-object-with-a-value-required-in-it-is-there-when-that-value-is', async () => {
        const conn = connectionReading({ id: 1, 'obj.k': 1, 'obj.name': null })
        const result = await conn
            .selectFrom(tCompany)
            .leftJoin(parent)
            .on(parent.id.equals(tCompany.parentId))
            .select({ id: tCompany.id, obj: { k: conn.const(1, 'int').asRequiredInOptionalObject(), name: parent.name } })
            .executeSelectMany()
        assertType<Exact<typeof result, { id: number; obj?: { k: number; name?: string } }[]>>()
        expect(result).toEqual([{ id: 1, obj: { k: 1 } }])
    })

    test('an-object-with-a-value-required-in-it-from-the-left-join-is-there-when-that-value-is', async () => {
        const conn = connectionReading({ id: 1, 'obj.label': 'none', 'obj.parentId': null })
        const result = await conn
            .selectFrom(tCompany)
            .leftJoin(parent)
            .on(parent.id.equals(tCompany.parentId))
            .select({ id: tCompany.id, obj: { label: parent.name.valueWhenNull('none').asRequiredInOptionalObject(), parentId: parent.id } })
            .executeSelectMany()
        assertType<Exact<typeof result, { id: number; obj?: { label: string; parentId?: number } }[]>>()
        expect(result).toEqual([{ id: 1, obj: { label: 'none' } }])
    })

    test('an-object-with-a-value-required-in-it-projecting-optionals-as-null', async () => {
        const conn = connectionReading({ id: 1, 'obj.k': 1, 'obj.name': null })
        const result = await conn
            .selectFrom(tCompany)
            .leftJoin(parent)
            .on(parent.id.equals(tCompany.parentId))
            .select({ id: tCompany.id, obj: { k: conn.const(1, 'int').asRequiredInOptionalObject(), name: parent.name } })
            .projectingOptionalValuesAsNullable()
            .executeSelectMany()
        expect(result).toEqual([{ id: 1, obj: { k: 1, name: null } }])
    })

    test('an-object-without-its-value-required-in-it-is-not-there', async () => {
        const conn = connectionReading({ id: 1, 'obj.k': null, 'obj.name': 'Parent' })
        const result = await conn
            .selectFrom(tCompany)
            .leftJoin(parent)
            .on(parent.id.equals(tCompany.parentId))
            .select({ id: tCompany.id, obj: { k: parent.parentId.asRequiredInOptionalObject(), name: parent.name } })
            .executeSelectMany()
        expect(result).toEqual([{ id: 1 }])
    })

    test('an-object-of-one-left-join-without-a-row-is-not-there', async () => {
        const conn = connectionReading({ id: 1, 'obj.pid': null, 'obj.name': null })
        const result = await conn
            .selectFrom(tCompany)
            .leftJoin(parent)
            .on(parent.id.equals(tCompany.parentId))
            .select({ id: tCompany.id, obj: { pid: parent.id, name: parent.name } })
            .executeSelectMany()
        assertType<Exact<typeof result, { id: number; obj?: { pid: number; name: string } }[]>>()
        expect(result).toEqual([{ id: 1 }])
    })
})
