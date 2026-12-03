// The `transformProjection` of a type adapter writes the SQL of a value as it leaves the database, also in the
// returning of an insert, an update or a delete; its `transformValueFromDB` reads what arrives. `dayMonthYear` gives a
// release day as the text DD/MM/YYYY and reads it back as the day. `idAsText` gives an id as its text and reads it
// back as the number. Each mutation runs inside `ctx.withRollback(...)`.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import type { DefaultTypeAdapter, TypeAdapter, TypeAdapterValueFromDBContext, TypeAdapterValueToDBContext, TypeAdapterProjectionContext } from '../../../../../src/TypeAdapter.js'
import { Table } from '../../../../../src/Table.js'
import { getQueryContext } from '../../../../../src/QueryContext.js'
import { DBConnection } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { sync } from '../../../../../src/extras/sync.js'
import { ComparableType, DecimalsType, EqualableType, LocalDatesType, LocalTimesType } from '../../../../../src/exports/v2/index.js'

// The data types of the values of the user, each one a class of the family of its values
abstract class SemverType extends ComparableType<string, 'Semver'> { static override readonly type = 'Semver' }
abstract class ReleaseChannelType extends EqualableType<string, 'ReleaseChannel'> { static override readonly type = 'ReleaseChannel' }
abstract class ReleaseDayType extends LocalDatesType<ReleaseDay, 'ReleaseDay'> { static override readonly type = 'ReleaseDay' }
abstract class CutoffClockType extends LocalTimesType<Date, 'CutoffClock'> { static override readonly type = 'CutoffClock' }
abstract class AmountType extends DecimalsType<Amount, 'Amount'> { static override readonly type = 'Amount' }

type ReleaseDay = Date & { readonly __brand: 'ReleaseDay' }
type Amount = string & { readonly __brand: 'Amount' }

// A localDate is read as 10:00 UTC of its day
function dayOf(year: number, month: number, day: number): ReleaseDay {
    return new Date(Date.UTC(year, month - 1, day, 10)) as ReleaseDay
}

const dayMonthYear: TypeAdapter = {
    transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext, next: DefaultTypeAdapter): unknown {
        // The value it gives next is of the original type
        context.resetRequestedType()
        const parts = typeof value === 'string' ? /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(value) : null
        if (parts) {
            return next.transformValueFromDB(parts[3] + '-' + parts[2] + '-' + parts[1], context)
        }
        return next.transformValueFromDB(value, context)
    },
    transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext, next: DefaultTypeAdapter): unknown {
        return next.transformValueToDB(value, context)
    },
    transformProjection(sql: string, context: TypeAdapterProjectionContext, next: DefaultTypeAdapter): string {
        if (context.output === 'resultColumn') {
            context.setRequestedType('string')
            return "strftime('%d/%m/%Y', " + sql + ")"
        }
        return next.transformProjection(sql, context)
    },
}

const idAsText: TypeAdapter = {
    transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext, next: DefaultTypeAdapter): unknown {
        // The value it gives next is of the original type
        context.resetRequestedType()
        if (typeof value === 'string' && /^\d+$/.test(value)) {
            return Number(value)
        }
        return next.transformValueFromDB(value, context)
    },
    transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext, next: DefaultTypeAdapter): unknown {
        return next.transformValueToDB(value, context)
    },
    transformProjection(sql: string, context: TypeAdapterProjectionContext, next: DefaultTypeAdapter): string {
        if (context.output === 'resultColumn') {
            context.setRequestedType('string')
            return 'cast(' + sql + ' as text)'
        }
        return next.transformProjection(sql, context)
    },
}

// Every transform delegates to the library
const delegating: TypeAdapter = {
    transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext, next: DefaultTypeAdapter): unknown {
        return next.transformValueFromDB(value, context)
    },
    transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext, next: DefaultTypeAdapter): unknown {
        return next.transformValueToDB(value, context)
    },
    transformProjection(sql: string, context: TypeAdapterProjectionContext, next: DefaultTypeAdapter): string {
        return next.transformProjection(sql, context)
    },
}

// project_release: 1 released on 2024-01-15 (version 1.2.0), 2 on 2024-02-20 (1.3.0-beta.1), 3 on 2024-03-01 (0.9.0)
const tReleaseDay = new class TReleaseDay extends Table<DBConnection, 'TReleaseDay'> {
    id         = this.autogeneratedPrimaryKey('id', 'int')
    projectId  = this.column('project_id', 'int')
    version    = this.column('version', SemverType)
    channel    = this.column('channel', ReleaseChannelType)
    releasedOn = this.column('released_on', ReleaseDayType, dayMonthYear)
    cutoffTime = this.column('cutoff_time', CutoffClockType)
    constructor() { super('project_release') }
}()

const tReleaseDayPlain = new class TReleaseDayPlain extends Table<DBConnection, 'TReleaseDayPlain'> {
    id         = this.autogeneratedPrimaryKey('id', 'int')
    releasedOn = this.column('released_on', ReleaseDayType)
    constructor() { super('project_release') }
}()

const tReleaseDayDelegating = new class TReleaseDayDelegating extends Table<DBConnection, 'TReleaseDayDelegating'> {
    id         = this.autogeneratedPrimaryKey('id', 'int')
    releasedOn = this.column('released_on', ReleaseDayType, delegating)
    constructor() { super('project_release') }
}()

const tReleaseId = new class TReleaseId extends Table<DBConnection, 'TReleaseId'> {
    id         = this.autogeneratedPrimaryKey('id', 'int', idAsText)
    projectId  = this.column('project_id', 'int')
    version    = this.column('version', SemverType)
    channel    = this.column('channel', ReleaseChannelType)
    releasedOn = this.column('released_on', ReleaseDayType)
    cutoffTime = this.column('cutoff_time', CutoffClockType)
    constructor() { super('project_release') }
}()

// exact_amount: 1 has the price 1.50
const tPriceDelegating = new class TPriceDelegating extends Table<DBConnection, 'TPriceDelegating'> {
    id    = this.primaryKey('id', 'int')
    price = this.optionalColumn('price', AmountType, delegating)
    constructor() { super('exact_amount') }
}()

// Every ReleaseDay of the connection, without a type adapter, given as the text DD/MM/YYYY and read back as the day
class DayAsTextConnection extends DBConnection {
    protected override transformProjection(sql: string, context: TypeAdapterProjectionContext): string {
        if (context.originalType.type === 'ReleaseDay' && context.output === 'resultColumn') {
            context.setRequestedType('string')
            return "strftime('%d/%m/%Y', " + sql + ")"
        }
        return super.transformProjection(sql, context)
    }
    protected override transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext): unknown {
        // The value it gives super is of the original type
        context.resetRequestedType()
        const parts = context.originalType.type === 'ReleaseDay' && typeof value === 'string' ? /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(value) : null
        if (parts) {
            return super.transformValueFromDB(parts[3] + '-' + parts[2] + '-' + parts[1], context)
        }
        return super.transformValueFromDB(value, context)
    }
}

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => { ctx.reset() })

    test('transform-projection-returning/insert-returning-converts-the-column', async () => {
        await ctx.withRollback(async () => {
            ctx.mockNext({ version: '2.0.0', day: '01/06/2024' })
            const row = sync(ctx.conn.insertInto(tReleaseDay)
                .values({
                    projectId:  1,
                    version:    '2.0.0',
                    channel:    'stable',
                    releasedOn: dayOf(2024, 6, 1),
                    cutoffTime: new Date(Date.UTC(1970, 0, 1, 18, 0, 0)),
                })
                .returning({ version: tReleaseDay.version, day: tReleaseDay.releasedOn })
                .executeInsertOne())
            expect(ctx.lastSql).toMatchInlineSnapshot(`"insert into project_release (project_id, version, channel, released_on, cutoff_time) values (?1, ?2, ?3, ?4, ?5) returning version as version, strftime('%d/%m/%Y', released_on) as day"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
                "2.0.0",
                "stable",
                "2024-06-01",
                "18:00:00.000",
              ]
            `)
            assertType<Exact<typeof row, { version: string; day: ReleaseDay }>>()
            expect(row).toEqual({ version: '2.0.0', day: dayOf(2024, 6, 1) })
            // The query runner receives the type of the value the conversion gives: a text
            const day = getQueryContext(ctx.lastSql, ctx.lastParams).getResultColumn('day')
            expect([day?.originalType?.type, day?.requestedType?.type]).toEqual(['ReleaseDay', 'string'])
        })
    })

    test('transform-projection-returning/insert-returning-one-column-converts-it', async () => {
        await ctx.withRollback(async () => {
            ctx.mockNext('01/06/2024')
            const day = sync(ctx.conn.insertInto(tReleaseDay)
                .values({
                    projectId:  1,
                    version:    '2.0.0',
                    channel:    'stable',
                    releasedOn: dayOf(2024, 6, 1),
                    cutoffTime: new Date(Date.UTC(1970, 0, 1, 18, 0, 0)),
                })
                .returningOneColumn(tReleaseDay.releasedOn)
                .executeInsertOne())
            expect(ctx.lastSql).toMatchInlineSnapshot(`"insert into project_release (project_id, version, channel, released_on, cutoff_time) values (?1, ?2, ?3, ?4, ?5) returning strftime('%d/%m/%Y', released_on) as result"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
                "2.0.0",
                "stable",
                "2024-06-01",
                "18:00:00.000",
              ]
            `)
            assertType<Exact<typeof day, ReleaseDay>>()
            expect(day).toEqual(dayOf(2024, 6, 1))
        })
    })

    test('transform-projection-returning/insert-of-many-rows-returning-converts-the-column', async () => {
        await ctx.withRollback(async () => {
            ctx.mockNext([
                { version: '2.0.0', day: '01/06/2024' },
                { version: '2.1.0', day: '15/07/2024' },
            ])
            const rows = sync(ctx.conn.insertInto(tReleaseDay)
                .values([
                    {
                        projectId:  1,
                        version:    '2.0.0',
                        channel:    'stable',
                        releasedOn: dayOf(2024, 6, 1),
                        cutoffTime: new Date(Date.UTC(1970, 0, 1, 18, 0, 0)),
                    },
                    {
                        projectId:  1,
                        version:    '2.1.0',
                        channel:    'stable',
                        releasedOn: dayOf(2024, 7, 15),
                        cutoffTime: new Date(Date.UTC(1970, 0, 1, 18, 0, 0)),
                    },
                ])
                .returning({ version: tReleaseDay.version, day: tReleaseDay.releasedOn })
                .executeInsertMany())
            expect(ctx.lastSql).toMatchInlineSnapshot(`"insert into project_release (project_id, version, channel, released_on, cutoff_time) values (?1, ?2, ?3, ?4, ?5), (?6, ?7, ?8, ?9, ?10) returning version as version, strftime('%d/%m/%Y', released_on) as day"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
                "2.0.0",
                "stable",
                "2024-06-01",
                "18:00:00.000",
                1,
                "2.1.0",
                "stable",
                "2024-07-15",
                "18:00:00.000",
              ]
            `)
            assertType<Exact<typeof rows, { version: string; day: ReleaseDay }[]>>()
            expect(rows).toEqual([
                { version: '2.0.0', day: dayOf(2024, 6, 1) },
                { version: '2.1.0', day: dayOf(2024, 7, 15) },
            ])
        })
    })

    test('transform-projection-returning/update-returning-converts-the-column', async () => {
        await ctx.withRollback(async () => {
            ctx.mockNext({ id: 2, day: '10/04/2024' })
            const row = sync(ctx.conn.update(tReleaseDay)
                .set({ releasedOn: dayOf(2024, 4, 10) })
                .where(tReleaseDay.id.equals(2))
                .returning({ id: tReleaseDay.id, day: tReleaseDay.releasedOn })
                .executeUpdateOne())
            expect(ctx.lastSql).toMatchInlineSnapshot(`"update project_release set released_on = ?1 where id = ?2 returning id as id, strftime('%d/%m/%Y', released_on) as day"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "2024-04-10",
                2,
              ]
            `)
            assertType<Exact<typeof row, { id: number; day: ReleaseDay }>>()
            expect(row).toEqual({ id: 2, day: dayOf(2024, 4, 10) })
        })
    })

    // NOT-APPLICABLE: SQLite has no native pre/post column references, so `tTable.oldValues()` is a compile error on `SqliteConnection`.
    /*
    test('transform-projection-returning/update-returning-converts-the-old-value', async () => {
        await ctx.withRollback(async () => {
            ctx.mockNext({ oldDay: '20/02/2024', newDay: '10/04/2024' })
            const oldRelease = tReleaseDay.oldValues()
            const row = sync(ctx.conn.update(tReleaseDay)
                .set({ releasedOn: dayOf(2024, 4, 10) })
                .where(tReleaseDay.id.equals(2))
                .returning({ oldDay: oldRelease.releasedOn, newDay: tReleaseDay.releasedOn })
                .executeUpdateOne())
            expect(ctx.lastSql).toMatchInlineSnapshot()
            expect(ctx.lastParams).toMatchInlineSnapshot()
            assertType<Exact<typeof row, { oldDay: ReleaseDay; newDay: ReleaseDay }>>()
            expect(row).toEqual({ oldDay: dayOf(2024, 2, 20), newDay: dayOf(2024, 4, 10) })
        })
    })
    */

    test('transform-projection-returning/delete-returning-converts-the-column', async () => {
        await ctx.withRollback(async () => {
            ctx.mockNext({ id: 3, day: '01/03/2024' })
            const row = sync(ctx.conn.deleteFrom(tReleaseDay)
                .where(tReleaseDay.id.equals(3))
                .returning({ id: tReleaseDay.id, day: tReleaseDay.releasedOn })
                .executeDeleteOne())
            expect(ctx.lastSql).toMatchInlineSnapshot(`"delete from project_release where id = ?1 returning id as id, strftime('%d/%m/%Y', released_on) as day"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                3,
              ]
            `)
            assertType<Exact<typeof row, { id: number; day: ReleaseDay }>>()
            expect(row).toEqual({ id: 3, day: dayOf(2024, 3, 1) })
        })
    })

    test('transform-projection-returning/insert-returning-the-id-converts-it', async () => {
        await ctx.withRollback(async () => {
            ctx.mockNext({ id: '99', version: '2.0.0' })
            const row = sync(ctx.conn.insertInto(tReleaseId)
                .values({
                    projectId:  1,
                    version:    '2.0.0',
                    channel:    'stable',
                    releasedOn: dayOf(2024, 6, 1),
                    cutoffTime: new Date(Date.UTC(1970, 0, 1, 18, 0, 0)),
                })
                .returning({ id: tReleaseId.id, version: tReleaseId.version })
                .executeInsertOne())
            expect(ctx.lastSql).toMatchInlineSnapshot(`"insert into project_release (project_id, version, channel, released_on, cutoff_time) values (?1, ?2, ?3, ?4, ?5) returning cast(id as text) as id, version as version"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
                "2.0.0",
                "stable",
                "2024-06-01",
                "18:00:00.000",
              ]
            `)
            assertType<Exact<typeof row, { id: number; version: string }>>()
            expect(typeof row.id).toBe('number')
            expect(row.version).toBe('2.0.0')
        })
    })

    test('transform-projection-returning/insert-reading-the-id-keeps-its-sql', async () => {
        // The id the library reads by itself, without a returning of the query, isn't converted
        await ctx.withRollback(async () => {
            ctx.mockNext(99)
            const id = sync(ctx.conn.insertInto(tReleaseId)
                .values({
                    projectId:  1,
                    version:    '2.0.0',
                    channel:    'stable',
                    releasedOn: dayOf(2024, 6, 1),
                    cutoffTime: new Date(Date.UTC(1970, 0, 1, 18, 0, 0)),
                })
                .returningLastInsertedId()
                .executeInsert())
            expect(ctx.lastSql).toMatchInlineSnapshot(`"insert into project_release (project_id, version, channel, released_on, cutoff_time) values (?1, ?2, ?3, ?4, ?5) returning id"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
                "2.0.0",
                "stable",
                "2024-06-01",
                "18:00:00.000",
              ]
            `)
            assertType<Exact<typeof id, number>>()
            expect(typeof id).toBe('number')
        })
    })

    test('transform-projection-returning/without-a-conversion-the-returning-keeps-its-sql', async () => {
        await ctx.withRollback(async () => {
            ctx.mockNext({ id: 2, day: '2024-04-10' })
            const plain = sync(ctx.conn.update(tReleaseDayPlain)
                .set({ releasedOn: dayOf(2024, 4, 10) })
                .where(tReleaseDayPlain.id.equals(2))
                .returning({ id: tReleaseDayPlain.id, day: tReleaseDayPlain.releasedOn })
                .executeUpdateOne())
            const plainSql = ctx.lastSql
            ctx.mockNext({ id: 2, day: '2024-04-11' })
            const row = sync(ctx.conn.update(tReleaseDayDelegating)
                .set({ releasedOn: dayOf(2024, 4, 11) })
                .where(tReleaseDayDelegating.id.equals(2))
                .returning({ id: tReleaseDayDelegating.id, day: tReleaseDayDelegating.releasedOn })
                .executeUpdateOne())
            expect(ctx.lastSql).toBe(plainSql)
            expect(ctx.lastSql).toMatchInlineSnapshot(`"update project_release set released_on = ?1 where id = ?2 returning id as id, released_on as day"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "2024-04-11",
                2,
              ]
            `)
            assertType<Exact<typeof row, { id: number; day: ReleaseDay }>>()
            expect(plain).toEqual({ id: 2, day: dayOf(2024, 4, 10) })
            expect(row).toEqual({ id: 2, day: dayOf(2024, 4, 11) })
        })
    })

    test('transform-projection-returning/a-connection-converts-the-returning-of-a-type', async () => {
        const connection = ctx.withConnection(DayAsTextConnection)
        await ctx.withRollback(async () => {
            ctx.mockNext({ id: 2, day: '10/04/2024' })
            const row = sync(connection.update(tReleaseDayPlain)
                .set({ releasedOn: dayOf(2024, 4, 10) })
                .where(tReleaseDayPlain.id.equals(2))
                .returning({ id: tReleaseDayPlain.id, day: tReleaseDayPlain.releasedOn })
                .executeUpdateOne())
            expect(ctx.lastSql).toMatchInlineSnapshot(`"update project_release set released_on = ?1 where id = ?2 returning id as id, strftime('%d/%m/%Y', released_on) as day"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "2024-04-10",
                2,
              ]
            `)
            assertType<Exact<typeof row, { id: number; day: ReleaseDay }>>()
            expect(row).toEqual({ id: 2, day: dayOf(2024, 4, 10) })
        })
    })

    test('transform-projection-returning/next-keeps-the-conversion-of-the-library', async () => {
        await ctx.withRollback(async () => {
            ctx.mockNext({ id: 1, price: '2.25' })
            const row = sync(ctx.conn.update(tPriceDelegating)
                .set({ price: '2.25' as Amount })
                .where(tPriceDelegating.id.equals(1))
                .returning({ id: tPriceDelegating.id, price: tPriceDelegating.price })
                .executeUpdateOne())
            expect(ctx.lastSql).toMatchInlineSnapshot(`"update exact_amount set price = ?1 where id = ?2 returning id as id, price as price"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "2.25",
                1,
              ]
            `)
            assertType<Exact<typeof row, { id: number; price?: Amount }>>()
            expect(row).toEqual({ id: 1, price: '2.25' })
        })
    })
})
