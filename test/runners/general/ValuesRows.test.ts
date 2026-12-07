// Each row given to Values.create is an object with the value of each column: a row that isn't one (a null in rows read
// from JSON, code without types) is rejected when the values are created, before any query uses them.

import { describe, expect, test } from '../../lib/testRunner.js'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { MockQueryRunner, TsSqlError, Values } from '#ts-sql-query'

class DBConnection extends PostgreSqlConnection<'DBConnection'> {}

class VItem extends Values<DBConnection, 'VItem'> {
    id = this.column('int')
    name = this.optionalColumn('string')
}

function reasonOfCreating(rows: Array<{ id: number; name?: string }>): unknown {
    try {
        const values = Values.create(VItem, 'VItem', rows)
        const conn = new DBConnection(new MockQueryRunner(() => []))
        return conn.selectFrom(values).select({ id: values.id, name: values.name }).query()
    } catch (e) {
        return e instanceof TsSqlError ? e.errorReason : e
    }
}

// Rows as JSON.parse hands them: the type says objects, the data may hold anything
function rowsFromJson(json: string): Array<{ id: number; name?: string }> {
    return JSON.parse(json)
}

describe('ValuesRows', () => {
    test('a-null-row-is-rejected-when-the-values-are-created', () => {
        expect(reasonOfCreating(rowsFromJson('[{"id": 1, "name": "a"}, null]'))).toEqual({
            reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE',
            value: null,
            typeName: 'row',
            rowIndex: 1,
            tableName: 'VItem',
        })
    })

    test('a-row-that-is-not-an-object-is-rejected-when-the-values-are-created', () => {
        expect(reasonOfCreating(rowsFromJson('[5]'))).toEqual({
            reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE',
            value: 5,
            typeName: 'row',
            rowIndex: 0,
            tableName: 'VItem',
        })
    })

    test('rows-that-are-objects-are-accepted', () => {
        expect(reasonOfCreating(rowsFromJson('[{"id": 1, "name": "a"}, {"id": 2}]'))).toBe(
            'with VItem(id, name) as (values ($1::int4, $2::text), ($3::int4, $4::text)) select id as id, name as name from VItem',
        )
    })
})
