// A dynamic condition is strict in its types and tolerant at run time: a filter received at run time (the JSON of a
// request) that gives an object of rules of the extension, in the filter of a column, as a value that isn't an object is read as JavaScript walks it. A text walks its characters, by their index, which aren't
// rules: an unknown operation named by the first index; a number or a boolean has nothing to walk: no condition.

import { describe, expect, test } from '../../lib/testRunner.js'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { MockQueryRunner, Table, TsSqlError, type DynamicCondition } from '#ts-sql-query'

class DB extends PostgreSqlConnection<'DB'> {}

const tItem = new (class TItem extends Table<DB, 'TItem'> {
    id = this.primaryKey('id', 'int')
    name = this.column('name', 'string')
    constructor() {
        super('item')
    }
})()

const definition = { id: tItem.id, name: tItem.name }
const extension = { text: { startsWithLetter: (letter: string) => tItem.name.startsWith(letter) } }

// A filter as another system sends it: the JSON of a request, which has no type
function fromRequest(json: string): DynamicCondition<typeof definition, typeof extension> {
    return JSON.parse(json)
}

function queryOf(filter: DynamicCondition<typeof definition, typeof extension>) {
    const conn = new DB(new MockQueryRunner(() => []))
    const query = conn.selectFrom(tItem).where(conn.dynamicConditionFor(definition, extension).withValues(filter)).select({ id: tItem.id })
    return { sql: query.query(), params: query.params() }
}

function errorOf(filter: DynamicCondition<typeof definition, typeof extension>): unknown {
    try {
        queryOf(filter)
        return undefined
    } catch (e) {
        return e instanceof TsSqlError ? { reason: e.errorReason, message: e.message } : e
    }
}

describe('An object of rules of a column given as a value that is not an object', () => {
    test('the-object-of-rules-applies-its-rule', () => {
        expect(queryOf(fromRequest('{ "name": { "text": { "startsWithLetter": "a" } } }'))).toEqual({
            sql: "select id as id from item where name like ($1 || '%')",
            params: ['a'],
        })
    })

    test('a-text-is-an-unknown-operation-named-by-its-first-index', () => {
        expect(errorOf(fromRequest('{ "name": { "text": "ab" } }'))).toEqual({
            reason: { reason: 'DYNAMIC_CONDITION_UNKNOWN_OPERATION', path: 'name.text', name: '0' },
            message: 'DYNAMIC_CONDITION_UNKNOWN_OPERATION: Unknown operation with name "0" for "name.text" provided as dynamic filter condition',
        })
    })

    test('a-number-or-a-boolean-adds-no-condition', () => {
        const withoutCondition = { sql: 'select id as id from item', params: [] }
        expect(queryOf(fromRequest('{ "name": { "text": 5 } }'))).toEqual(withoutCondition)
        expect(queryOf(fromRequest('{ "name": { "text": true } }'))).toEqual(withoutCondition)
        expect(queryOf(fromRequest('{ "name": { "text": false }, "id": { "equals": 1 } }'))).toEqual({
            sql: 'select id as id from item where id = $1',
            params: [1],
        })
    })

    test('null-and-undefined-add-no-condition', () => {
        expect(queryOf(fromRequest('{ "name": { "text": null } }'))).toEqual({ sql: 'select id as id from item', params: [] })
        expect(queryOf({ name: { text: undefined } })).toEqual({ sql: 'select id as id from item', params: [] })
    })
})
