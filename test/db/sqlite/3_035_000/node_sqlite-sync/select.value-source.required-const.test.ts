// Per-keyword coverage of `const(value, keyword[, typeName])`. Each keyword arm
// returns a distinct `*ValueSource<…, 'required'>` and a distinct emitted
// placeholder/cast. This file projects one value per arm through
// `selectFromNoTable().select({...})` (each required const projects as a
// non-optional `key: T`) and pins the emitted SQL (the cast ladder is
// dialect-specific; each cell records its own) plus the resolved REQUIRED leaf
// type.
//
// Custom typeNames are the ones the domain connection marshals through their
// native base (Money->double, ReleaseTag->int, SigningKey->uuid, Semver->
// string, CutoffClock/SignOffStamp->localTime/DateTime), so the const values
// round-trip typed on every engine. The `localDate` arm is omitted: a non-null
// date const echoed back is not round-trippable on every driver (some return a
// non-ISO format the localDate marshaller rejects), and `const` cannot take a
// null value to skip the parse.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { type ReleaseChannel, type WorklogActivity, tProject } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { EnumType, type TypeAdapter, sync } from '#ts-sql-query'
import { ComparableType, EqualableType, IntegersType, LocalDateTimesType, LocalTimesType, RealsType, UuidsType } from '#ts-sql-query'
import type { SqlDataType } from '#ts-sql-query'

// The data types of the values of the user, each one a class of the family of its values
abstract class WorklogActivityType extends EnumType<WorklogActivity, 'WorklogActivity'> {
    static override readonly type = 'WorklogActivity'
    static override readonly values = ['coding', 'review', 'meeting'] as const
}
abstract class ReleaseChannelType extends EqualableType<ReleaseChannel, 'ReleaseChannel'> {
    static override readonly type = 'ReleaseChannel'
}
abstract class SemverType extends ComparableType<string, 'Semver'> {
    static override readonly type = 'Semver'
}
abstract class ReleaseTagType extends IntegersType<number, 'ReleaseTag'> {
    static override readonly type = 'ReleaseTag'
}
abstract class MoneyType extends RealsType<number, 'Money'> {
    static override readonly type = 'Money'
}
abstract class SigningKeyType extends UuidsType<string, 'SigningKey'> {
    static override readonly type = 'SigningKey'
}
abstract class CutoffClockType extends LocalTimesType<Date, 'CutoffClock'> {
    static override readonly type = 'CutoffClock'
}
abstract class SignOffStampType extends LocalDateTimesType<Date, 'SignOffStamp'> {
    static override readonly type = 'SignOffStamp'
}

const UUID_V = '0a8f9c1e-1111-4222-8333-444455556666'

// Trailing `adapter?: TypeAdapter` overload arg on `const(...)`. The adapter
// wraps the read value in `[...]`, so its effect is observable in the result;
// it defines no `transformPlaceholder`, so the emitted placeholder is unchanged.
const bracketAdapter: TypeAdapter = {
    transformValueFromDB(value, context, next) {
        const v = next.transformValueFromDB(value, context)
        return typeof v === 'string' ? '[' + v + ']' : v
    },
    transformValueToDB(value, context, next) {
        return next.transformValueToDB(value, context)
    },
}

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('required-const/int-double-bigint-boolean', async () => {
        // The int/double/bigint/boolean arms of const — the emitted SQL/cast
        // and the REQUIRED leaf type (no `?`).
        const expected = { i: 7, d: 1.5, bi: 9n, b: true }
        ctx.mockNext(expected)
        const row = sync(
            ctx.conn
                .selectFromNoTable()
                .select({
                    i: ctx.conn.const(7, 'int'),
                    d: ctx.conn.const(1.5, 'double'),
                    bi: ctx.conn.const(9n, 'bigint'),
                    b: ctx.conn.const(true, 'boolean'),
                })
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 as i, ?2 as d, ?3 as bi, ?4 as b"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            7,
            1.5,
            9n,
            true,
          ]
        `)
        assertType<Exact<typeof row, { i: number; d: number; bi: bigint; b: boolean }>>()
        expect(row).toEqual(expected)
    })

    test('required-const/uuid-enum-own-comparable', async () => {
        // uuid (-> string), enum (-> the branded union), custom (equality, ->
        // the branded union), ComparableType (-> string). The branded leaves
        // resolve to their underlying TS type, all REQUIRED.
        const expected = { u: UUID_V, e: 'coding' as WorklogActivity, c: 'stable' as ReleaseChannel, cc: '1.2.0' }
        ctx.mockNext(expected)
        const row = sync(
            ctx.conn
                .selectFromNoTable()
                .select({
                    u: ctx.conn.const(UUID_V, 'uuid'),
                    e: ctx.conn.const('coding', WorklogActivityType),
                    c: ctx.conn.const('stable', ReleaseChannelType),
                    cc: ctx.conn.const('1.2.0', SemverType),
                })
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 as u, ?2 as e, ?3 as c, ?4 as cc"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "0a8f9c1e-1111-4222-8333-444455556666",
            "coding",
            "stable",
            "1.2.0",
          ]
        `)
        assertType<Exact<typeof row, { u: string; e: WorklogActivity; c: ReleaseChannel; cc: string }>>()
        expect(row).toEqual(expected)
    })

    test('required-const/own-numeric-and-uuid', async () => {
        // IntegersType (-> number), RealsType (-> number), UuidsType
        // (-> string). Brands carry through; the leaves are the underlying type,
        // all REQUIRED.
        const expected = { ci: 7, cd: 1.5, cu: UUID_V }
        ctx.mockNext(expected)
        const row = sync(
            ctx.conn
                .selectFromNoTable()
                .select({
                    ci: ctx.conn.const(7, ReleaseTagType),
                    cd: ctx.conn.const(1.5, MoneyType),
                    cu: ctx.conn.const(UUID_V, SigningKeyType),
                })
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 as ci, ?2 as cd, ?3 as cu"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            7,
            1.5,
            "0a8f9c1e-1111-4222-8333-444455556666",
          ]
        `)
        assertType<Exact<typeof row, { ci: number; cd: number; cu: string }>>()
        expect(row).toEqual(expected)
    })

    test('required-const/temporal-time-and-datetime', async () => {
        // localTime / localDateTime and their custom siblings LocalTimesType /
        // LocalDateTimesType (-> Date), all REQUIRED. These four round-trip a
        // const value cleanly on every engine. A time-only value sits on
        // 1970-01-01.
        const lt = new Date(Date.UTC(1970, 0, 1, 17, 0, 0))
        const ldt = new Date(Date.UTC(2024, 0, 14, 12, 30, 0))
        const expected = { lt, ldt, clt: lt, cldt: ldt }
        ctx.mockNext(expected)
        const row = sync(
            ctx.conn
                .selectFromNoTable()
                .select({
                    lt: ctx.conn.const(lt, 'localTime'),
                    ldt: ctx.conn.const(ldt, 'localDateTime'),
                    clt: ctx.conn.const(lt, CutoffClockType),
                    cldt: ctx.conn.const(ldt, SignOffStampType),
                })
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 as lt, ?2 as ldt, ?3 as clt, ?4 as cldt"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "17:00:00.000",
            "2024-01-14 12:30:00.000",
            "17:00:00.000",
            "2024-01-14 12:30:00.000",
          ]
        `)
        assertType<
            Exact<
                typeof row,
                {
                    lt: Date
                    ldt: Date
                    clt: Date
                    cldt: Date
                }
            >
        >()
        expect(row).toEqual(expected)
    })

    test('required-const/trailing-type-adapter-transforms-read-value', async () => {
        // The const value is sent verbatim (the adapter delegates
        // `transformValueToDB` to `next`); the value coming back is wrapped in
        // `[...]` by the adapter's `transformValueFromDB`. The mock is primed with
        // the RAW value 'hello', so the bracket is the observable proof the adapter
        // ran.
        ctx.mockNext('hello')
        const v = sync(
            ctx.conn
                .selectFromNoTable()
                .selectOneColumn(ctx.conn.const('hello', 'string', bracketAdapter))
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 as result"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "hello",
          ]
        `)
        assertType<Exact<typeof v, string>>()
        expect(v).toBe('[hello]')
    })

    test('required-const/null-check-is-settled-while-the-query-is-built', async () => {
        // A required const is never NULL and its value is held while building, so
        // `isNull()` renders the false constant and `isNotNull()` the true one —
        // no `is null` test reaches the database. Only project 1 survives the filter.
        const currentUserId = 2
        const expected = [{ id: 1, name: 'Marketing site' }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tProject)
                .where(ctx.conn.const(currentUserId, 'int').isNull().or(tProject.id.equals(1)).and(ctx.conn.const(currentUserId, 'int').isNotNull()))
                .select({ id: tProject.id, name: tProject.name })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, name as name from project where id = ?1 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; name: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('required-const/own-bigint-past-int32', async () => {
        // An IntegersType of 8 bytes const past int32 (9 999 999 999), selected alone, comes back as a bigint of the same value,
        // typed as its brand.
        type AuditPosition = bigint & { readonly __brand: 'AuditPosition' }
        abstract class AuditPositionType extends IntegersType<AuditPosition, 'AuditPosition'> {
            static override readonly type = 'AuditPosition'
            static override readonly sqlDataType: SqlDataType = { family: 'exact numeric', scale: 0, bytes: 8 }
        }
        const pos = 9_999_999_999n as AuditPosition
        ctx.mockNext('9999999999')
        const result = sync(ctx.conn.selectFromNoTable().selectOneColumn(ctx.conn.const(pos, AuditPositionType)).executeSelectOne())
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 as result"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            9999999999n,
          ]
        `)
        assertType<Exact<typeof result, AuditPosition>>()
        expect(result).toBe(9_999_999_999n)
    })
})
