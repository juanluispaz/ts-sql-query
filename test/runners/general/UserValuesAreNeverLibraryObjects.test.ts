// A value of the user is never taken for an object of the library, whatever properties it has: the library recognises
// its objects by their class and reads no property of a value to learn what it is. An object with a method `toSql` or
// `__toSql` goes as a parameter and writes nothing in the SQL, a JSON with `__operation` doesn't change the parentheses, a Proxy
// that throws on an unknown key doesn't make a query fail, and a Proxy that records what is read sees none of the
// names of the library. A spread of a value source is a plain object, the same for every question. A Proxy of a
// column of the library keeps working: it is recognised through the prototype of its target.

import { describe, expect, test } from '../../lib/testRunner.js'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { MySqlConnection } from '#ts-sql-query/mysql'
import { MariaDBConnection } from '#ts-sql-query/mariadb'
import { OracleConnection } from '#ts-sql-query/oracle'
import { SqliteConnection } from '#ts-sql-query/sqlite'
import { SqlServerConnection } from '#ts-sql-query/sqlserver'
import { ComparableType, MockQueryRunner, Table } from '#ts-sql-query'
import { reasonOf } from '../lib/runnerContract.js'

class DB extends PostgreSqlConnection<'DB'> {}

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
const connection = new DB(
    new MockQueryRunner((type, query, params) => {
        lastQuery = query
        lastParams = [...params]
        return type === 'selectManyRows' ? [] : 1
    }),
)

class UserDocument {
    __toSql(): string {
        return '1); drop table doc; --'
    }
}

// The same method the parts of a query write their SQL with
class UserDocumentWithToSql {
    toSql(): string {
        return '1); drop table doc; --'
    }
}

// A key of the library: a name of the protocol of the parts of a query, a name that starts with `__`, or a symbol that
// is neither well-known nor registered
const namesOfTheProtocol = new Set<string>([
    'toSql',
    'toSqlForCondition',
    'operationName',
    'addWiths',
    'registerTableOrView',
    'registerRequiredColumn',
    'getOldValues',
    'getValuesForInsert',
    'isAllowed',
    'hasAggregation',
])
const wellKnownSymbols = new Set<symbol>()
for (const name of Object.getOwnPropertyNames(Symbol)) {
    const value: unknown = (Symbol as unknown as Record<string, unknown>)[name]
    if (typeof value === 'symbol') {
        wellKnownSymbols.add(value)
    }
}

function isKeyOfTheLibrary(key: string | symbol): boolean {
    if (typeof key === 'symbol') {
        return !wellKnownSymbols.has(key) && Symbol.keyFor(key) === undefined
    }
    return key.startsWith('__') || namesOfTheProtocol.has(key)
}

interface Reads {
    recording: boolean
    readonly keys: (string | symbol)[]
}

// The proxies stand for a value of any data type: the type of the operand is what the test chooses, not what it is
function recordingValue<T>(reads: Reads): T {
    return new Proxy(
        { a: 1 },
        {
            get(target, key, receiver) {
                if (reads.recording) {
                    reads.keys.push(key)
                }
                return Reflect.get(target, key, receiver)
            },
        },
    ) as unknown as T
}

const strictProxyMessage = 'strict proxy: a key of the library was read'

function strictValue<T>(): T {
    return new Proxy(
        { a: 1 },
        {
            get(target, key, receiver) {
                if (isKeyOfTheLibrary(key)) {
                    throw new Error(strictProxyMessage + ': ' + String(key))
                }
                return Reflect.get(target, key, receiver)
            },
        },
    ) as unknown as T
}

function strictProxy(): object {
    return new Proxy(
        { a: 1 },
        {
            get(target, key, receiver) {
                if (key in target || key === 'toJSON') {
                    return Reflect.get(target, key, receiver)
                }
                throw new Error('strict proxy: unknown key ' + String(key))
            },
        },
    )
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

    test('an-object-with-a-method-toSql-is-a-parameter-of-an-insert', async () => {
        const doc = new UserDocumentWithToSql()
        await connection.insertInto(tDoc).set({ id: 1, name: 'a', doc }).executeInsert()
        expect(lastQuery).toBe('insert into doc (id, name, doc) values ($1, $2, $3)')
        expect(lastParams).toEqual([1, 'a', doc])
    })

    test('an-object-with-a-method-toSql-is-a-parameter-of-an-equals', async () => {
        const doc = new UserDocumentWithToSql()
        await connection.selectFrom(tDoc).where(tDoc.doc.equals(doc)).select({ id: tDoc.id }).executeSelectMany()
        expect(lastQuery).toBe('select id as id from doc where doc = $1')
        expect(lastParams).toEqual([doc])
    })

    test('a-json-with-__operation-does-not-change-the-parentheses', async () => {
        const doc = JSON.parse('{"__operation":"concat"}')
        await connection.selectFrom(tDoc).where(tDoc.doc.equals(doc)).select({ id: tDoc.id }).executeSelectMany()
        expect(lastQuery).toBe('select id as id from doc where doc = $1')
        expect(lastParams).toEqual([doc])
    })

    test('a-json-with-__node-is-a-parameter', async () => {
        const doc = JSON.parse('{"__node":1}')
        await connection
            .selectFrom(tDoc)
            .where(tDoc.doc.in([doc]))
            .select({ id: tDoc.id })
            .executeSelectMany()
        expect(lastQuery).toBe('select id as id from doc where doc in ($1)')
        expect(lastParams).toEqual([doc])
    })

    test('a-proxy-that-throws-on-an-unknown-key-does-not-make-an-insert-fail', async () => {
        const doc = strictProxy()
        await connection.insertInto(tDoc).set({ id: 1, name: 'a', doc }).executeInsert()
        expect(lastQuery).toBe('insert into doc (id, name, doc) values ($1, $2, $3)')
        // The proxy itself, compared by identity: the toEqual of vitest reads Symbol.iterator of it, which it throws on
        expect(lastParams.length).toBe(3)
        expect(lastParams.slice(0, 2)).toEqual([1, 'a'])
        expect(lastParams[2]).toBe(doc)
    })

    test('a-proxy-that-throws-on-an-unknown-key-does-not-make-an-equals-fail', async () => {
        const doc = strictProxy()
        await connection.selectFrom(tDoc).where(tDoc.doc.equals(doc)).select({ id: tDoc.id }).executeSelectMany()
        expect(lastQuery).toBe('select id as id from doc where doc = $1')
        // The proxy itself, compared by identity: the toEqual of vitest reads Symbol.iterator of it, which it throws on
        expect(lastParams.length).toBe(1)
        expect(lastParams[0]).toBe(doc)
    })

    test('a-proxy-that-records-what-is-read-sees-no-name-of-the-library-in-an-insert', async () => {
        const reads: Reads = { recording: true, keys: [] }
        await connection
            .insertInto(tDoc)
            .set({ id: 1, name: 'a', doc: recordingValue(reads) })
            .executeInsert()
        reads.recording = false
        expect(lastQuery).toBe('insert into doc (id, name, doc) values ($1, $2, $3)')
        expect(reads.keys.filter(isKeyOfTheLibrary).map(String)).toEqual([])
    })

    test('a-proxy-that-records-what-is-read-sees-no-name-of-the-library-in-an-equals', async () => {
        const reads: Reads = { recording: true, keys: [] }
        await connection
            .selectFrom(tDoc)
            .where(tDoc.doc.equals(recordingValue(reads)))
            .select({ id: tDoc.id })
            .executeSelectMany()
        reads.recording = false
        expect(lastQuery).toBe('select id as id from doc where doc = $1')
        expect(reads.keys.filter(isKeyOfTheLibrary).map(String)).toEqual([])
    })

    test('a-spread-of-a-value-source-is-a-value-in-an-equals', async () => {
        const spread = { ...tDoc.name }
        let error: unknown
        try {
            await connection
                .selectFrom(tDoc)
                .where(tDoc.name.equals(spread as any))
                .select({ id: tDoc.id })
                .executeSelectMany()
        } catch (e) {
            error = e
        }
        expect(reasonOf(error)).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE')
    })

    test('a-spread-of-a-value-source-is-a-value-in-an-insert', async () => {
        const spread = { ...tDoc.name }
        let error: unknown
        try {
            await connection
                .insertInto(tDoc)
                .set({ id: 1, name: spread as any })
                .executeInsert()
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
// The same questions on every database, over a column of a data type of the user and over a uuid column and its text:
// each operation receives a Proxy that records every key read while the query is built and executed (no key of the
// library: a name of the protocol of the parts of a query, a name that starts with `__` or a symbol that is neither
// well-known nor registered), and a Proxy that throws
// on such a key, which must not make the query fail.

type Operations<T> = { readonly [operation: string]: (value: T) => Promise<unknown> }

interface DialectOperations {
    readonly database: string
    readonly doc: Operations<unknown>
    readonly uuid: Operations<string>
}

function mockRunner(): MockQueryRunner {
    return new MockQueryRunner((type) => (type.startsWith('select') ? [] : 1))
}

class PgDB extends PostgreSqlConnection<'PgDB'> {}
class TPg extends Table<PgDB, 'TPg'> {
    id = this.column('id', 'int')
    name = this.column('name', 'string')
    doc = this.optionalColumn('doc', Doc)
    uid = this.optionalColumn('uid', 'uuid')
    constructor() {
        super('doc')
    }
}
const pg = new PgDB(mockRunner())
const tPg = new TPg()

class MyDB extends MySqlConnection<'MyDB'> {}
class TMy extends Table<MyDB, 'TMy'> {
    id = this.column('id', 'int')
    name = this.column('name', 'string')
    doc = this.optionalColumn('doc', Doc)
    uid = this.optionalColumn('uid', 'uuid')
    constructor() {
        super('doc')
    }
}
const my = new MyDB(mockRunner())
const tMy = new TMy()

class MariaDB extends MariaDBConnection<'MariaDB'> {}
class TMaria extends Table<MariaDB, 'TMaria'> {
    id = this.column('id', 'int')
    name = this.column('name', 'string')
    doc = this.optionalColumn('doc', Doc)
    uid = this.optionalColumn('uid', 'uuid')
    constructor() {
        super('doc')
    }
}
const maria = new MariaDB(mockRunner())
const tMaria = new TMaria()

class OraDB extends OracleConnection<'OraDB'> {}
class TOra extends Table<OraDB, 'TOra'> {
    id = this.column('id', 'int')
    name = this.column('name', 'string')
    doc = this.optionalColumn('doc', Doc)
    uid = this.optionalColumn('uid', 'uuid')
    constructor() {
        super('doc')
    }
}
const ora = new OraDB(mockRunner())
const tOra = new TOra()

class LiteDB extends SqliteConnection<'LiteDB'> {}
class TLite extends Table<LiteDB, 'TLite'> {
    id = this.column('id', 'int')
    name = this.column('name', 'string')
    doc = this.optionalColumn('doc', Doc)
    uid = this.optionalColumn('uid', 'uuid')
    constructor() {
        super('doc')
    }
}
const lite = new LiteDB(mockRunner())
const tLite = new TLite()

class MsDB extends SqlServerConnection<'MsDB'> {}
class TMs extends Table<MsDB, 'TMs'> {
    id = this.column('id', 'int')
    name = this.column('name', 'string')
    doc = this.optionalColumn('doc', Doc)
    uid = this.optionalColumn('uid', 'uuid')
    constructor() {
        super('doc')
    }
}
const ms = new MsDB(mockRunner())
const tMs = new TMs()

const dialects: readonly DialectOperations[] = [
    {
        database: 'postgresql',
        doc: {
            equals: (v) => pg.selectFrom(tPg).where(tPg.doc.equals(v)).select({ id: tPg.id }).executeSelectMany(),
            in: (v) =>
                pg
                    .selectFrom(tPg)
                    .where(tPg.doc.in([v]))
                    .select({ id: tPg.id })
                    .executeSelectMany(),
            valueWhenNull: (v) =>
                pg
                    .selectFrom(tPg)
                    .select({ doc: tPg.doc.valueWhenNull(v) })
                    .executeSelectMany(),
            insert: (v) => pg.insertInto(tPg).set({ id: 1, name: 'a', doc: v }).executeInsert(),
            'insert-multiple': (v) =>
                pg
                    .insertInto(tPg)
                    .values([
                        { id: 1, name: 'a', doc: v },
                        { id: 2, name: 'b', doc: v },
                    ])
                    .executeInsert(),
            update: (v) => pg.update(tPg).set({ doc: v }).where(tPg.id.equals(1)).executeUpdate(),
            const: (v) =>
                pg
                    .selectFrom(tPg)
                    .select({ id: tPg.id, doc: pg.const(v, Doc) })
                    .executeSelectMany(),
        },
        uuid: {
            equals: (v) => pg.selectFrom(tPg).where(tPg.uid.equals(v)).select({ id: tPg.id }).executeSelectMany(),
            in: (v) =>
                pg
                    .selectFrom(tPg)
                    .where(tPg.uid.in([v]))
                    .select({ id: tPg.id })
                    .executeSelectMany(),
            valueWhenNull: (v) =>
                pg
                    .selectFrom(tPg)
                    .select({ uid: tPg.uid.valueWhenNull(v) })
                    .executeSelectMany(),
            insert: (v) => pg.insertInto(tPg).set({ id: 1, name: 'a', uid: v }).executeInsert(),
            'insert-multiple': (v) =>
                pg
                    .insertInto(tPg)
                    .values([
                        { id: 1, name: 'a', uid: v },
                        { id: 2, name: 'b', uid: v },
                    ])
                    .executeInsert(),
            update: (v) => pg.update(tPg).set({ uid: v }).where(tPg.id.equals(1)).executeUpdate(),
            const: (v) =>
                pg
                    .selectFrom(tPg)
                    .select({ id: tPg.id, uid: pg.const(v, 'uuid') })
                    .executeSelectMany(),
            'asString-equals': (v) => pg.selectFrom(tPg).where(tPg.uid.asString().equals(v)).select({ id: tPg.id }).executeSelectMany(),
            'asString-in': (v) =>
                pg
                    .selectFrom(tPg)
                    .where(tPg.uid.asString().in([v]))
                    .select({ id: tPg.id })
                    .executeSelectMany(),
            'asString-valueWhenNull': (v) =>
                pg
                    .selectFrom(tPg)
                    .select({ uid: tPg.uid.asString().valueWhenNull(v) })
                    .executeSelectMany(),
        },
    },
    {
        database: 'mysql',
        doc: {
            equals: (v) => my.selectFrom(tMy).where(tMy.doc.equals(v)).select({ id: tMy.id }).executeSelectMany(),
            in: (v) =>
                my
                    .selectFrom(tMy)
                    .where(tMy.doc.in([v]))
                    .select({ id: tMy.id })
                    .executeSelectMany(),
            valueWhenNull: (v) =>
                my
                    .selectFrom(tMy)
                    .select({ doc: tMy.doc.valueWhenNull(v) })
                    .executeSelectMany(),
            insert: (v) => my.insertInto(tMy).set({ id: 1, name: 'a', doc: v }).executeInsert(),
            'insert-multiple': (v) =>
                my
                    .insertInto(tMy)
                    .values([
                        { id: 1, name: 'a', doc: v },
                        { id: 2, name: 'b', doc: v },
                    ])
                    .executeInsert(),
            update: (v) => my.update(tMy).set({ doc: v }).where(tMy.id.equals(1)).executeUpdate(),
            const: (v) =>
                my
                    .selectFrom(tMy)
                    .select({ id: tMy.id, doc: my.const(v, Doc) })
                    .executeSelectMany(),
        },
        uuid: {
            equals: (v) => my.selectFrom(tMy).where(tMy.uid.equals(v)).select({ id: tMy.id }).executeSelectMany(),
            in: (v) =>
                my
                    .selectFrom(tMy)
                    .where(tMy.uid.in([v]))
                    .select({ id: tMy.id })
                    .executeSelectMany(),
            valueWhenNull: (v) =>
                my
                    .selectFrom(tMy)
                    .select({ uid: tMy.uid.valueWhenNull(v) })
                    .executeSelectMany(),
            insert: (v) => my.insertInto(tMy).set({ id: 1, name: 'a', uid: v }).executeInsert(),
            'insert-multiple': (v) =>
                my
                    .insertInto(tMy)
                    .values([
                        { id: 1, name: 'a', uid: v },
                        { id: 2, name: 'b', uid: v },
                    ])
                    .executeInsert(),
            update: (v) => my.update(tMy).set({ uid: v }).where(tMy.id.equals(1)).executeUpdate(),
            const: (v) =>
                my
                    .selectFrom(tMy)
                    .select({ id: tMy.id, uid: my.const(v, 'uuid') })
                    .executeSelectMany(),
            'asString-equals': (v) => my.selectFrom(tMy).where(tMy.uid.asString().equals(v)).select({ id: tMy.id }).executeSelectMany(),
            'asString-in': (v) =>
                my
                    .selectFrom(tMy)
                    .where(tMy.uid.asString().in([v]))
                    .select({ id: tMy.id })
                    .executeSelectMany(),
            'asString-valueWhenNull': (v) =>
                my
                    .selectFrom(tMy)
                    .select({ uid: tMy.uid.asString().valueWhenNull(v) })
                    .executeSelectMany(),
        },
    },
    {
        database: 'mariadb',
        doc: {
            equals: (v) => maria.selectFrom(tMaria).where(tMaria.doc.equals(v)).select({ id: tMaria.id }).executeSelectMany(),
            in: (v) =>
                maria
                    .selectFrom(tMaria)
                    .where(tMaria.doc.in([v]))
                    .select({ id: tMaria.id })
                    .executeSelectMany(),
            valueWhenNull: (v) =>
                maria
                    .selectFrom(tMaria)
                    .select({ doc: tMaria.doc.valueWhenNull(v) })
                    .executeSelectMany(),
            insert: (v) => maria.insertInto(tMaria).set({ id: 1, name: 'a', doc: v }).executeInsert(),
            'insert-multiple': (v) =>
                maria
                    .insertInto(tMaria)
                    .values([
                        { id: 1, name: 'a', doc: v },
                        { id: 2, name: 'b', doc: v },
                    ])
                    .executeInsert(),
            update: (v) => maria.update(tMaria).set({ doc: v }).where(tMaria.id.equals(1)).executeUpdate(),
            const: (v) =>
                maria
                    .selectFrom(tMaria)
                    .select({ id: tMaria.id, doc: maria.const(v, Doc) })
                    .executeSelectMany(),
        },
        uuid: {
            equals: (v) => maria.selectFrom(tMaria).where(tMaria.uid.equals(v)).select({ id: tMaria.id }).executeSelectMany(),
            in: (v) =>
                maria
                    .selectFrom(tMaria)
                    .where(tMaria.uid.in([v]))
                    .select({ id: tMaria.id })
                    .executeSelectMany(),
            valueWhenNull: (v) =>
                maria
                    .selectFrom(tMaria)
                    .select({ uid: tMaria.uid.valueWhenNull(v) })
                    .executeSelectMany(),
            insert: (v) => maria.insertInto(tMaria).set({ id: 1, name: 'a', uid: v }).executeInsert(),
            'insert-multiple': (v) =>
                maria
                    .insertInto(tMaria)
                    .values([
                        { id: 1, name: 'a', uid: v },
                        { id: 2, name: 'b', uid: v },
                    ])
                    .executeInsert(),
            update: (v) => maria.update(tMaria).set({ uid: v }).where(tMaria.id.equals(1)).executeUpdate(),
            const: (v) =>
                maria
                    .selectFrom(tMaria)
                    .select({ id: tMaria.id, uid: maria.const(v, 'uuid') })
                    .executeSelectMany(),
            'asString-equals': (v) => maria.selectFrom(tMaria).where(tMaria.uid.asString().equals(v)).select({ id: tMaria.id }).executeSelectMany(),
            'asString-in': (v) =>
                maria
                    .selectFrom(tMaria)
                    .where(tMaria.uid.asString().in([v]))
                    .select({ id: tMaria.id })
                    .executeSelectMany(),
            'asString-valueWhenNull': (v) =>
                maria
                    .selectFrom(tMaria)
                    .select({ uid: tMaria.uid.asString().valueWhenNull(v) })
                    .executeSelectMany(),
        },
    },
    {
        database: 'oracle',
        doc: {
            equals: (v) => ora.selectFrom(tOra).where(tOra.doc.equals(v)).select({ id: tOra.id }).executeSelectMany(),
            in: (v) =>
                ora
                    .selectFrom(tOra)
                    .where(tOra.doc.in([v]))
                    .select({ id: tOra.id })
                    .executeSelectMany(),
            valueWhenNull: (v) =>
                ora
                    .selectFrom(tOra)
                    .select({ doc: tOra.doc.valueWhenNull(v) })
                    .executeSelectMany(),
            insert: (v) => ora.insertInto(tOra).set({ id: 1, name: 'a', doc: v }).executeInsert(),
            'insert-multiple': (v) =>
                ora
                    .insertInto(tOra)
                    .values([
                        { id: 1, name: 'a', doc: v },
                        { id: 2, name: 'b', doc: v },
                    ])
                    .executeInsert(),
            update: (v) => ora.update(tOra).set({ doc: v }).where(tOra.id.equals(1)).executeUpdate(),
            const: (v) =>
                ora
                    .selectFrom(tOra)
                    .select({ id: tOra.id, doc: ora.const(v, Doc) })
                    .executeSelectMany(),
        },
        uuid: {
            equals: (v) => ora.selectFrom(tOra).where(tOra.uid.equals(v)).select({ id: tOra.id }).executeSelectMany(),
            in: (v) =>
                ora
                    .selectFrom(tOra)
                    .where(tOra.uid.in([v]))
                    .select({ id: tOra.id })
                    .executeSelectMany(),
            valueWhenNull: (v) =>
                ora
                    .selectFrom(tOra)
                    .select({ uid: tOra.uid.valueWhenNull(v) })
                    .executeSelectMany(),
            insert: (v) => ora.insertInto(tOra).set({ id: 1, name: 'a', uid: v }).executeInsert(),
            'insert-multiple': (v) =>
                ora
                    .insertInto(tOra)
                    .values([
                        { id: 1, name: 'a', uid: v },
                        { id: 2, name: 'b', uid: v },
                    ])
                    .executeInsert(),
            update: (v) => ora.update(tOra).set({ uid: v }).where(tOra.id.equals(1)).executeUpdate(),
            const: (v) =>
                ora
                    .selectFrom(tOra)
                    .select({ id: tOra.id, uid: ora.const(v, 'uuid') })
                    .executeSelectMany(),
            'asString-equals': (v) => ora.selectFrom(tOra).where(tOra.uid.asString().equals(v)).select({ id: tOra.id }).executeSelectMany(),
            'asString-in': (v) =>
                ora
                    .selectFrom(tOra)
                    .where(tOra.uid.asString().in([v]))
                    .select({ id: tOra.id })
                    .executeSelectMany(),
            'asString-valueWhenNull': (v) =>
                ora
                    .selectFrom(tOra)
                    .select({ uid: tOra.uid.asString().valueWhenNull(v) })
                    .executeSelectMany(),
        },
    },
    {
        database: 'sqlite',
        doc: {
            equals: (v) => lite.selectFrom(tLite).where(tLite.doc.equals(v)).select({ id: tLite.id }).executeSelectMany(),
            in: (v) =>
                lite
                    .selectFrom(tLite)
                    .where(tLite.doc.in([v]))
                    .select({ id: tLite.id })
                    .executeSelectMany(),
            valueWhenNull: (v) =>
                lite
                    .selectFrom(tLite)
                    .select({ doc: tLite.doc.valueWhenNull(v) })
                    .executeSelectMany(),
            insert: (v) => lite.insertInto(tLite).set({ id: 1, name: 'a', doc: v }).executeInsert(),
            'insert-multiple': (v) =>
                lite
                    .insertInto(tLite)
                    .values([
                        { id: 1, name: 'a', doc: v },
                        { id: 2, name: 'b', doc: v },
                    ])
                    .executeInsert(),
            update: (v) => lite.update(tLite).set({ doc: v }).where(tLite.id.equals(1)).executeUpdate(),
            const: (v) =>
                lite
                    .selectFrom(tLite)
                    .select({ id: tLite.id, doc: lite.const(v, Doc) })
                    .executeSelectMany(),
        },
        uuid: {
            equals: (v) => lite.selectFrom(tLite).where(tLite.uid.equals(v)).select({ id: tLite.id }).executeSelectMany(),
            in: (v) =>
                lite
                    .selectFrom(tLite)
                    .where(tLite.uid.in([v]))
                    .select({ id: tLite.id })
                    .executeSelectMany(),
            valueWhenNull: (v) =>
                lite
                    .selectFrom(tLite)
                    .select({ uid: tLite.uid.valueWhenNull(v) })
                    .executeSelectMany(),
            insert: (v) => lite.insertInto(tLite).set({ id: 1, name: 'a', uid: v }).executeInsert(),
            'insert-multiple': (v) =>
                lite
                    .insertInto(tLite)
                    .values([
                        { id: 1, name: 'a', uid: v },
                        { id: 2, name: 'b', uid: v },
                    ])
                    .executeInsert(),
            update: (v) => lite.update(tLite).set({ uid: v }).where(tLite.id.equals(1)).executeUpdate(),
            const: (v) =>
                lite
                    .selectFrom(tLite)
                    .select({ id: tLite.id, uid: lite.const(v, 'uuid') })
                    .executeSelectMany(),
            'asString-equals': (v) => lite.selectFrom(tLite).where(tLite.uid.asString().equals(v)).select({ id: tLite.id }).executeSelectMany(),
            'asString-in': (v) =>
                lite
                    .selectFrom(tLite)
                    .where(tLite.uid.asString().in([v]))
                    .select({ id: tLite.id })
                    .executeSelectMany(),
            'asString-valueWhenNull': (v) =>
                lite
                    .selectFrom(tLite)
                    .select({ uid: tLite.uid.asString().valueWhenNull(v) })
                    .executeSelectMany(),
        },
    },
    {
        database: 'sqlserver',
        doc: {
            equals: (v) => ms.selectFrom(tMs).where(tMs.doc.equals(v)).select({ id: tMs.id }).executeSelectMany(),
            in: (v) =>
                ms
                    .selectFrom(tMs)
                    .where(tMs.doc.in([v]))
                    .select({ id: tMs.id })
                    .executeSelectMany(),
            valueWhenNull: (v) =>
                ms
                    .selectFrom(tMs)
                    .select({ doc: tMs.doc.valueWhenNull(v) })
                    .executeSelectMany(),
            insert: (v) => ms.insertInto(tMs).set({ id: 1, name: 'a', doc: v }).executeInsert(),
            'insert-multiple': (v) =>
                ms
                    .insertInto(tMs)
                    .values([
                        { id: 1, name: 'a', doc: v },
                        { id: 2, name: 'b', doc: v },
                    ])
                    .executeInsert(),
            update: (v) => ms.update(tMs).set({ doc: v }).where(tMs.id.equals(1)).executeUpdate(),
            const: (v) =>
                ms
                    .selectFrom(tMs)
                    .select({ id: tMs.id, doc: ms.const(v, Doc) })
                    .executeSelectMany(),
        },
        uuid: {
            equals: (v) => ms.selectFrom(tMs).where(tMs.uid.equals(v)).select({ id: tMs.id }).executeSelectMany(),
            in: (v) =>
                ms
                    .selectFrom(tMs)
                    .where(tMs.uid.in([v]))
                    .select({ id: tMs.id })
                    .executeSelectMany(),
            valueWhenNull: (v) =>
                ms
                    .selectFrom(tMs)
                    .select({ uid: tMs.uid.valueWhenNull(v) })
                    .executeSelectMany(),
            insert: (v) => ms.insertInto(tMs).set({ id: 1, name: 'a', uid: v }).executeInsert(),
            'insert-multiple': (v) =>
                ms
                    .insertInto(tMs)
                    .values([
                        { id: 1, name: 'a', uid: v },
                        { id: 2, name: 'b', uid: v },
                    ])
                    .executeInsert(),
            update: (v) => ms.update(tMs).set({ uid: v }).where(tMs.id.equals(1)).executeUpdate(),
            const: (v) =>
                ms
                    .selectFrom(tMs)
                    .select({ id: tMs.id, uid: ms.const(v, 'uuid') })
                    .executeSelectMany(),
            'asString-equals': (v) => ms.selectFrom(tMs).where(tMs.uid.asString().equals(v)).select({ id: tMs.id }).executeSelectMany(),
            'asString-in': (v) =>
                ms
                    .selectFrom(tMs)
                    .where(tMs.uid.asString().in([v]))
                    .select({ id: tMs.id })
                    .executeSelectMany(),
            'asString-valueWhenNull': (v) =>
                ms
                    .selectFrom(tMs)
                    .select({ uid: tMs.uid.asString().valueWhenNull(v) })
                    .executeSelectMany(),
        },
    },
]

/** Runs an operation and gives what it threw, undefined when it worked */
async function errorOf(run: () => Promise<unknown>): Promise<unknown> {
    try {
        await run()
        return undefined
    } catch (e) {
        return e
    }
}

/** The message of a strict proxy that threw: the library read one of its keys from the value */
function strictProxyError(error: unknown): string | undefined {
    return error instanceof Error && error.message.startsWith(strictProxyMessage) ? error.message : undefined
}

for (const dialect of dialects) {
    describe('A value of the user is never read as an object of the library on ' + dialect.database, () => {
        for (const operation in dialect.doc) {
            const run = dialect.doc[operation]!
            test('a-value-of-a-data-type-of-the-user-in-' + operation + '-has-no-key-of-the-library-read', async () => {
                const reads: Reads = { recording: true, keys: [] }
                const error = await errorOf(() => run(recordingValue(reads)))
                reads.recording = false
                expect(error).toBeUndefined()
                expect(reads.keys.filter(isKeyOfTheLibrary).map(String)).toEqual([])
            })
            test('a-value-of-a-data-type-of-the-user-in-' + operation + '-that-throws-on-a-key-of-the-library-works', async () => {
                const error = await errorOf(() => run(strictValue()))
                expect(strictProxyError(error)).toBeUndefined()
                expect(error).toBeUndefined()
            })
        }
        for (const operation in dialect.uuid) {
            const run = dialect.uuid[operation]!
            // An object is not the text of a uuid: the library may reject it, but by what it is, not by what it reads
            test('a-value-of-a-uuid-in-' + operation + '-has-no-key-of-the-library-read', async () => {
                const reads: Reads = { recording: true, keys: [] }
                const error = await errorOf(() => run(recordingValue(reads)))
                reads.recording = false
                expect(error === undefined || reasonOf(error) !== undefined).toBe(true)
                expect(reads.keys.filter(isKeyOfTheLibrary).map(String)).toEqual([])
            })
            test('a-value-of-a-uuid-in-' + operation + '-that-throws-on-a-key-of-the-library-is-not-read', async () => {
                const error = await errorOf(() => run(strictValue()))
                expect(strictProxyError(error)).toBeUndefined()
                expect(error === undefined || reasonOf(error) !== undefined).toBe(true)
            })
        }
    })
}
