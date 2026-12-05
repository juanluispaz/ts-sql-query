// A value of the user is never taken for an object of the library, whatever properties it has: the library recognises
// its objects by their class and reads no property of a value to learn what it is. An object with a method `__toSql`
// goes as a parameter and writes nothing in the SQL, a JSON with `__operation` doesn't change the parentheses, a Proxy
// that throws on an unknown key doesn't make a query fail, and a Proxy that records what is read sees none of the
// names of the library. A spread of a value source is a plain object, the same for every question. A Proxy of a
// column of the library keeps working: it is recognised through the prototype of its target.

import { describe, expect, test } from '../../lib/testRunner.js'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { ComparableType, MockQueryRunner, Table } from '#ts-sql-query'
import { reasonOf } from '../lib/runnerContract.js'

class DB extends PostgreSqlConnection<'DB'> { }

const Doc = ComparableType.of<any, 'Doc'>('Doc')

class TDoc extends Table<DB, 'TDoc'> {
    id = this.column('id', 'int')
    name = this.column('name', 'string')
    doc = this.optionalColumn('doc', Doc)
    constructor() {
        super('doc')
    }
}
const tDoc = new TDoc()

let lastQuery = ''
let lastParams: unknown[] = []
const connection = new DB(new MockQueryRunner((type, query, params) => {
    lastQuery = query
    lastParams = [...params]
    return type === 'selectManyRows' ? [] : 1
}))

class UserDocument {
    __toSql(): string {
        return '1); drop table doc; --'
    }
}

// The names of the library a value of the user must never be asked for
const namesOfTheLibrary = ['__addWiths', '__registerTableOrView', '__registerRequiredColumn', '__getOldValues', '__getValuesForInsert', '__isAllowed', '__hasAggregation', '__node', '__toSql', '__toSqlForCondition', '__operation']

function recordingProxy(reads: string[]): object {
    return new Proxy({ a: 1 }, {
        get(target, key, receiver) {
            reads.push(String(key))
            return Reflect.get(target, key, receiver)
        }
    })
}

function strictProxy(): object {
    return new Proxy({ a: 1 }, {
        get(target, key, receiver) {
            if (key in target || key === 'toJSON') {
                return Reflect.get(target, key, receiver)
            }
            throw new Error('strict proxy: unknown key ' + String(key))
        }
    })
}

describe('A value of the user is never an object of the library', () => {
    test('an-object-with-a-method-__toSql-is-a-parameter-of-an-insert', async () => {
        const doc = new UserDocument()
        await connection.insertInto(tDoc).set({ id: 1, name: 'a', doc }).executeInsert()
        expect(lastQuery).toBe('insert into doc (id, name, doc) values ($1, $2, $3)')
        expect(lastParams).toEqual([1, 'a', doc])
    })

    test('an-object-with-a-method-__toSql-is-a-parameter-of-an-equals', async () => {
        const doc = new UserDocument()
        await connection.selectFrom(tDoc).where(tDoc.doc.equals(doc)).select({ id: tDoc.id }).executeSelectMany()
        expect(lastQuery).toBe('select id as id from doc where doc = $1')
        expect(lastParams).toEqual([doc])
    })

    test('a-json-with-__operation-does-not-change-the-parentheses', async () => {
        const doc = JSON.parse('{"__operation":"_concat"}')
        await connection.selectFrom(tDoc).where(tDoc.doc.equals(doc)).select({ id: tDoc.id }).executeSelectMany()
        expect(lastQuery).toBe('select id as id from doc where doc = $1')
        expect(lastParams).toEqual([doc])
    })

    test('a-json-with-__node-is-a-parameter', async () => {
        const doc = JSON.parse('{"__node":1}')
        await connection.selectFrom(tDoc).where(tDoc.doc.in([doc])).select({ id: tDoc.id }).executeSelectMany()
        expect(lastQuery).toBe('select id as id from doc where doc in ($1)')
        expect(lastParams).toEqual([doc])
    })

    test('a-proxy-that-throws-on-an-unknown-key-does-not-make-an-insert-fail', async () => {
        const doc = strictProxy()
        await connection.insertInto(tDoc).set({ id: 1, name: 'a', doc }).executeInsert()
        expect(lastQuery).toBe('insert into doc (id, name, doc) values ($1, $2, $3)')
        expect(lastParams).toEqual([1, 'a', doc])
    })

    test('a-proxy-that-throws-on-an-unknown-key-does-not-make-an-equals-fail', async () => {
        const doc = strictProxy()
        await connection.selectFrom(tDoc).where(tDoc.doc.equals(doc)).select({ id: tDoc.id }).executeSelectMany()
        expect(lastQuery).toBe('select id as id from doc where doc = $1')
        expect(lastParams).toEqual([doc])
    })

    test('a-proxy-that-records-what-is-read-sees-no-name-of-the-library-in-an-insert', async () => {
        const reads: string[] = []
        await connection.insertInto(tDoc).set({ id: 1, name: 'a', doc: recordingProxy(reads) }).executeInsert()
        expect(lastQuery).toBe('insert into doc (id, name, doc) values ($1, $2, $3)')
        expect(reads.filter(key => namesOfTheLibrary.includes(key))).toEqual([])
    })

    test('a-proxy-that-records-what-is-read-sees-no-name-of-the-library-in-an-equals', async () => {
        const reads: string[] = []
        await connection.selectFrom(tDoc).where(tDoc.doc.equals(recordingProxy(reads))).select({ id: tDoc.id }).executeSelectMany()
        expect(lastQuery).toBe('select id as id from doc where doc = $1')
        expect(reads.filter(key => namesOfTheLibrary.includes(key))).toEqual([])
    })

    test('a-spread-of-a-value-source-is-a-value-in-an-equals', async () => {
        const spread = { ...tDoc.name }
        let error: unknown
        try {
            // tests-audit-disable-next-line as-any -- a spread of a value source is a plain object the types don't accept as a value; the test is what the run time does with it
            await connection.selectFrom(tDoc).where(tDoc.name.equals(spread as any)).select({ id: tDoc.id }).executeSelectMany()
        } catch (e) {
            error = e
        }
        expect(reasonOf(error)).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE')
    })

    test('a-spread-of-a-value-source-is-a-value-in-an-insert', async () => {
        const spread = { ...tDoc.name }
        let error: unknown
        try {
            // tests-audit-disable-next-line as-any -- a spread of a value source is a plain object the types don't accept as a value; the test is what the run time does with it
            await connection.insertInto(tDoc).set({ id: 1, name: spread as any }).executeInsert()
        } catch (e) {
            error = e
        }
        expect(reasonOf(error)).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE')
    })

    test('a-proxy-of-a-column-of-the-library-is-still-a-column', async () => {
        const name = new Proxy(tDoc.name, {})
        await connection.selectFrom(tDoc).where(name.equals('a')).select({ id: tDoc.id, name }).executeSelectMany()
        expect(lastQuery).toBe('select id as id, name as name from doc where name = $1')
        expect(lastParams).toEqual(['a'])
    })
})
