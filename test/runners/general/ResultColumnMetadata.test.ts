// What the transformProjection of a type adapter keeps for a column of the result (setMetadata) reaches the query
// runner in that column (getResultColumn(name)?.getMetadata(key)) and the transformValueFromDB of each value read of it
// (getMetadata(key)); a value inside an aggregated array isn't a column of the result, and keeps nothing. A value read
// takes what its column resolved when the query was built: reading the rows calls no transformProjection. Each value
// reads its own column, after a nested object or an aggregated array, and also when a transformValueFromDB executes and
// reads another query in the middle of a row, which a query runner with synchronous promises does right away, before
// or after converting its value: the value is converted with its own context. With asynchronous promises the other
// query is read after the row, and the rows of two queries executed at the same time are never read interleaved.

import { SynchronousPromise } from 'synchronous-promise'
import { describe, expect, test } from '../../lib/testRunner.js'
import { MockQueryRunner, Table, sync, type QueryContext, type TypeAdapter } from '#ts-sql-query'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { SqliteConnection } from '#ts-sql-query/sqlite'
import { ofDatabase } from '../../lib/ofDatabase.js'

const personal = Symbol('personal')

let projections = 0
const readMetadata: unknown[] = []
const personalData: TypeAdapter = {
    transformProjection(sql, context, next) {
        projections++
        context.setMetadata(personal, true)
        return next.transformProjection(sql, context)
    },
    transformValueFromDB(value, context, next) {
        readMetadata.push(context.getMetadata(personal))
        return next.transformValueFromDB(value, context)
    },
}

class DBConnection extends PostgreSqlConnection<'DBConnection'> {
    customerName(id: number) {
        return this.executeFunction('customer_name', [this.const(id, 'int')], 'string', 'required', personalData)
    }
}

const tCustomer = new (class TCustomer extends Table<DBConnection, 'TCustomer'> {
    id = this.primaryKey('id', 'int')
    firstName = this.column('first_name', 'string', personalData)
    lastName = this.column('last_name', 'string')
    constructor() {
        super('customer')
    }
})()

// What the transformValueFromDB of a column without metadata of its own reads of its column
const observed: unknown[] = []
const observer: TypeAdapter = {
    transformValueFromDB(value, context, next) {
        observed.push(context.getMetadata(personal))
        return next.transformValueFromDB(value, context)
    },
}

// A transformValueFromDB that, after converting its value, executes another query and reads it, as innerRead says
let innerRead: (() => void) | undefined
const reentrant: TypeAdapter = {
    transformValueFromDB(value, context, next) {
        const result = next.transformValueFromDB(value, context)
        innerRead?.()
        return result
    },
}

// A transformValueFromDB that executes another query and reads it before converting its value, as innerRead says; it
// keeps what its context says of the value after that reading
const readFirst: unknown[] = []
const reentrantFirst: TypeAdapter = {
    transformValueFromDB(value, context, next) {
        innerRead?.()
        readFirst.push(context.getMetadata(personal))
        return next.transformValueFromDB(value, context)
    },
}

class SyncConnection extends SqliteConnection<'SyncConnection'> {}

const tSyncCustomer = new (class TSyncCustomer extends Table<SyncConnection, 'TSyncCustomer'> {
    id = this.primaryKey('id', 'int')
    firstName = this.column('first_name', 'string', personalData)
    lastName = this.column('last_name', 'string', observer)
    company = this.column('company', 'string', reentrant)
    visits = this.column('visits', 'int', reentrantFirst)
    constructor() {
        super('customer')
    }
})()

function personalColumns(context: QueryContext): string[] {
    return (context.resultColumns ?? []).filter((column) => column.getMetadata(personal) === true).map((column) => column.name)
}

describe('ResultColumnMetadata', () => {
    test('the-metadata-of-a-column-reaches-the-query-runner-and-the-reading-of-its-values', async () => {
        const contexts: QueryContext[] = []
        const conn = new DBConnection(
            new MockQueryRunner((type, _query, _params, _index, context) => {
                contexts.push(context)
                if (type === 'selectManyRows') {
                    return [
                        { id: 1, name: 'Ann', last: 'Lee' },
                        { id: 2, name: 'Bob', last: 'Ray' },
                    ]
                }
                return type === 'insertReturningOneRow' ? { id: 3, name: 'Eve' } : []
            }),
        )
        readMetadata.length = 0
        const rows = await conn.selectFrom(tCustomer).select({ id: tCustomer.id, name: tCustomer.firstName, last: tCustomer.lastName }).executeSelectMany()
        expect(rows).toEqual([
            { id: 1, name: 'Ann', last: 'Lee' },
            { id: 2, name: 'Bob', last: 'Ray' },
        ])
        expect(personalColumns(contexts[0]!)).toEqual(['name'])
        expect(contexts[0]!.getResultColumn('last')?.getMetadata(personal)).toBeUndefined()
        // The value of each row of the column the adapter marked reads the mark
        expect(readMetadata).toEqual([true, true])

        readMetadata.length = 0
        await conn
            .insertInto(tCustomer)
            .set({ id: 3, firstName: 'Eve', lastName: 'Lin' })
            .returning({ id: tCustomer.id, name: tCustomer.firstName })
            .executeInsertOne()
        expect(personalColumns(contexts[1]!)).toEqual(['name'])
        expect(readMetadata).toEqual([true])
    })

    test('a-copy-of-a-column-shows-what-the-user-reads-of-it-without-the-metadata', async () => {
        const contexts: QueryContext[] = []
        const conn = new DBConnection(
            new MockQueryRunner((_type, _query, _params, _index, context) => {
                contexts.push(context)
                return []
            }),
        )
        await conn.selectFrom(tCustomer).select({ name: tCustomer.firstName, last: tCustomer.lastName }).executeSelectMany()
        const [name, last] = contexts[0]!.resultColumns ?? []
        // The column whose adapter kept something and the one without metadata have the same properties
        expect(Object.keys({ ...name })).toEqual(['name', 'path', 'originalType', 'requestedType', 'originalSqlDataType', 'requestedSqlDataType'])
        expect(Object.keys({ ...last })).toEqual(['name', 'path', 'originalType', 'requestedType', 'originalSqlDataType', 'requestedSqlDataType'])
        expect(name?.getMetadata(personal)).toBe(true)
    })

    test('the-value-of-a-function-reads-the-metadata-of-its-column', async () => {
        let context: QueryContext | undefined
        const conn = new DBConnection(
            new MockQueryRunner((_type, _query, _params, _index, received) => {
                context = received
                return 'Ann'
            }),
        )
        readMetadata.length = 0
        const name = await conn.customerName(1)
        expect(name).toBe('Ann')
        expect(personalColumns(context!)).toEqual([''])
        expect(readMetadata).toEqual([true])
    })

    test('a-value-inside-an-aggregated-array-keeps-nothing', async () => {
        let context: QueryContext | undefined
        const conn = new DBConnection(
            new MockQueryRunner((_type, _query, _params, _index, received) => {
                context = received
                return [{ id: 1, names: '[{"name":"Ann"}]' }]
            }),
        )
        readMetadata.length = 0
        const rows = await conn
            .selectFrom(tCustomer)
            .select({ id: tCustomer.id, names: conn.aggregateAsArray({ name: tCustomer.firstName }) })
            .groupBy('id')
            .executeSelectMany()
        expect(rows).toEqual([{ id: 1, names: [{ name: 'Ann' }] }])
        expect(personalColumns(context!)).toEqual([])
        expect(readMetadata).toEqual([undefined])
    })

    test('reading-the-rows-calls-no-transform-projection', async () => {
        const conn = new DBConnection(
            new MockQueryRunner(() => [
                { id: 1, name: 'Ann' },
                { id: 2, name: 'Bob' },
                { id: 3, name: 'Cid' },
            ]),
        )
        const query = conn.selectFrom(tCustomer).select({ id: tCustomer.id, name: tCustomer.firstName })
        await query.executeSelectMany()
        const afterTheFirst = projections
        await query.executeSelectMany()
        await query.executeSelectMany()
        // The query is built once: the next executions read every row without calling transformProjection again
        expect(projections).toBe(afterTheFirst)
    })

    test('each-value-reads-its-column-after-a-nested-object-and-an-aggregated-array', async () => {
        const tObserved = new (class TObserved extends Table<DBConnection, 'TObserved'> {
            id = this.primaryKey('id', 'int')
            firstName = this.column('first_name', 'string', personalData)
            lastName = this.column('last_name', 'string', observer)
            constructor() {
                super('customer')
            }
        })()
        let context: QueryContext | undefined
        const conn = new DBConnection(
            new MockQueryRunner((_type, _query, _params, _index, received) => {
                context = received
                return [{ id: 1, 'nested.last': 'Lee', 'nested.deep.first': 'Ann', names: '[{"name":"Bob"}]', name: 'Cid', last: 'Ray' }]
            }),
        )
        readMetadata.length = 0
        observed.length = 0
        const rows = await conn
            .selectFrom(tObserved)
            .select({
                id: tObserved.id,
                nested: { last: tObserved.lastName, deep: { first: tObserved.firstName } },
                names: conn.aggregateAsArray({ name: tObserved.firstName }),
                name: tObserved.firstName,
                last: tObserved.lastName,
            })
            .groupBy('id', 'nested.last', 'nested.deep.first', 'name', 'last')
            .executeSelectMany()
        expect(rows).toEqual([{ id: 1, nested: { last: 'Lee', deep: { first: 'Ann' } }, names: [{ name: 'Bob' }], name: 'Cid', last: 'Ray' }])
        expect(personalColumns(context!)).toEqual(['nested.deep.first', 'name'])
        // nested.deep.first, the name inside the aggregated array, name
        expect(readMetadata).toEqual([true, undefined, true])
        // nested.last, last
        expect(observed).toEqual([undefined, undefined])
    })

    test('a-value-reads-its-column-when-another-query-is-read-in-the-middle-of-its-row', () => {
        const conn = new SyncConnection(
            ofDatabase(
                new MockQueryRunner(
                    (_type, query) => {
                        if (query.includes('company')) {
                            return [{ id: 1, company: 'Acme', name: 'Ann', last: 'Lee' }]
                        }
                        return [{ last: 'Ray', other: 'x', name: 'Bob' }]
                    },
                    { promise: SynchronousPromise },
                ),
                'sqlite',
            ),
        )
        let innerRows: unknown
        innerRead = () => {
            innerRows = sync(
                conn
                    .selectFrom(tSyncCustomer)
                    .select({ last: tSyncCustomer.lastName, other: tSyncCustomer.lastName, name: tSyncCustomer.firstName })
                    .executeSelectMany(),
            )
        }
        readMetadata.length = 0
        observed.length = 0
        const rows = sync(
            conn
                .selectFrom(tSyncCustomer)
                .select({ id: tSyncCustomer.id, company: tSyncCustomer.company, name: tSyncCustomer.firstName, last: tSyncCustomer.lastName })
                .executeSelectMany(),
        )
        innerRead = undefined
        expect(innerRows).toEqual([{ last: 'Ray', other: 'x', name: 'Bob' }])
        expect(rows).toEqual([{ id: 1, company: 'Acme', name: 'Ann', last: 'Lee' }])
        // The inner name, then the outer one, which reads its column after the inner query was read
        expect(readMetadata).toEqual([true, true])
        // The inner last and other, then the outer last
        expect(observed).toEqual([undefined, undefined, undefined])
    })

    test('a-value-reads-its-column-when-another-query-failed-to-be-read-in-the-middle-of-its-row', () => {
        const conn = new SyncConnection(
            ofDatabase(
                new MockQueryRunner(
                    (_type, query) => {
                        if (query.includes('company')) {
                            return [{ id: 1, company: 'Acme', last: 'Lee' }]
                        }
                        // The required id of the inner query has no value: its reading fails on its first column
                        return [{ id: null, name: 'Bob' }]
                    },
                    { promise: SynchronousPromise },
                ),
                'sqlite',
            ),
        )
        let innerError: unknown
        innerRead = () => {
            try {
                sync(conn.selectFrom(tSyncCustomer).select({ id: tSyncCustomer.id, name: tSyncCustomer.firstName }).executeSelectMany())
            } catch (e) {
                innerError = e
            }
        }
        readMetadata.length = 0
        observed.length = 0
        const rows = sync(
            conn.selectFrom(tSyncCustomer).select({ id: tSyncCustomer.id, company: tSyncCustomer.company, last: tSyncCustomer.lastName }).executeSelectMany(),
        )
        innerRead = undefined
        expect(innerError).toMatchObject({ errorReason: { reason: 'MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE' } })
        expect(rows).toEqual([{ id: 1, company: 'Acme', last: 'Lee' }])
        // The outer last reads its own column, not the marked name of the inner query
        expect(observed).toEqual([undefined])
    })

    test('a-value-is-converted-with-its-context-when-another-query-is-read-before-it-is-converted', () => {
        const conn = new SyncConnection(
            ofDatabase(
                new MockQueryRunner(
                    (_type, query) => {
                        if (query.includes('visits')) {
                            return [{ id: 1, visits: 5, last: 'Lee' }]
                        }
                        return [{ id: 2, name: 'Bob' }]
                    },
                    { promise: SynchronousPromise },
                ),
                'sqlite',
            ),
        )
        let innerRows: unknown
        innerRead = () => {
            innerRows = sync(conn.selectFrom(tSyncCustomer).select({ id: tSyncCustomer.id, name: tSyncCustomer.firstName }).executeSelectMany())
        }
        readMetadata.length = 0
        readFirst.length = 0
        observed.length = 0
        const rows = sync(
            conn.selectFrom(tSyncCustomer).select({ id: tSyncCustomer.id, visits: tSyncCustomer.visits, last: tSyncCustomer.lastName }).executeSelectMany(),
        )
        innerRead = undefined
        expect(innerRows).toEqual([{ id: 2, name: 'Bob' }])
        expect(rows).toEqual([{ id: 1, visits: 5, last: 'Lee' }])
        // The outer visits reads its own column, not the marked name the inner query read last
        expect(readFirst).toEqual([undefined])
        // Only the inner name goes through the adapter of the names: the outer visits keeps the chain of its own type
        expect(readMetadata).toEqual([true])
        expect(observed).toEqual([undefined])
    })

    test('with-asynchronous-promises-another-query-is-read-after-the-row', async () => {
        const conn = new DBConnection(
            new MockQueryRunner((_type, query) => {
                if (query.includes('last_name')) {
                    return [{ id: 1, last: 'Lee' }]
                }
                return [{ id: 2, name: 'Bob' }]
            }),
        )
        const order: string[] = []
        let inner: Promise<unknown> | undefined
        const startsAnother: TypeAdapter = {
            transformValueFromDB(value, context, next) {
                inner = conn
                    .selectFrom(tCustomer)
                    .select({ id: tCustomer.id, name: tCustomer.firstName })
                    .executeSelectMany()
                    .then((innerRows) => {
                        order.push('inner read')
                        return innerRows
                    })
                order.push('outer converted')
                return next.transformValueFromDB(value, context)
            },
        }
        const tStarts = new (class TStarts extends Table<DBConnection, 'TStarts'> {
            id = this.primaryKey('id', 'int', startsAnother)
            lastName = this.column('last_name', 'string', observer)
            constructor() {
                super('customer')
            }
        })()
        readMetadata.length = 0
        observed.length = 0
        const rows = await conn.selectFrom(tStarts).select({ id: tStarts.id, last: tStarts.lastName }).executeSelectMany()
        order.push('outer read')
        expect(await inner).toEqual([{ id: 2, name: 'Bob' }])
        expect(rows).toEqual([{ id: 1, last: 'Lee' }])
        expect(order).toEqual(['outer converted', 'outer read', 'inner read'])
        expect(observed).toEqual([undefined])
        expect(readMetadata).toEqual([true])
    })

    test('the-rows-of-two-queries-executed-at-the-same-time-are-read-one-query-after-the-other', async () => {
        const log: string[] = []
        const logged = (name: string): TypeAdapter => ({
            transformValueFromDB(value, context, next) {
                log.push(name + ' ' + String(value))
                return next.transformValueFromDB(value, context)
            },
        })
        const tLogged = new (class TLogged extends Table<DBConnection, 'TLogged'> {
            id = this.primaryKey('id', 'int')
            firstName = this.column('first_name', 'string', logged('first'))
            lastName = this.column('last_name', 'string', logged('last'))
            constructor() {
                super('customer')
            }
        })()
        const conn = new DBConnection(
            new MockQueryRunner((_type, query) => {
                if (query.includes('last_name')) {
                    return [
                        { id: 1, last: 'Lee' },
                        { id: 2, last: 'Ray' },
                    ]
                }
                return [
                    { id: 3, name: 'Ann' },
                    { id: 4, name: 'Bob' },
                ]
            }),
        )
        const [names, lasts] = await Promise.all([
            conn.selectFrom(tLogged).select({ id: tLogged.id, name: tLogged.firstName }).executeSelectMany(),
            conn.selectFrom(tLogged).select({ id: tLogged.id, last: tLogged.lastName }).executeSelectMany(),
        ])
        expect(names).toEqual([
            { id: 3, name: 'Ann' },
            { id: 4, name: 'Bob' },
        ])
        expect(lasts).toEqual([
            { id: 1, last: 'Lee' },
            { id: 2, last: 'Ray' },
        ])
        // Every row of the first query, then every row of the second one
        expect(log).toEqual(['first Ann', 'first Bob', 'last Lee', 'last Ray'])
    })
})
