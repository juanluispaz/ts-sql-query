// A `Values` view with one column per numeric / boolean base kind (bigint / double /
// boolean), pinning the distinct per-kind cast the dialect emits inside the
// `(values (...))` tuple; the row round-trips through the bound params and back.
//
// Temporal kinds (localDate / localTime / localDateTime) are pinned by their
// cast only (via a null value): a Date carried through a VALUES tuple does not
// round-trip to an identical Date across the per-dialect VALUES-cast path.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { DBConnection, type ReleaseChannel, type ReleaseTag, type WorklogActivity } from '../../domain/connection.js'
import { ctx } from './setup.js'
import {
    EnumType,
    Values,
    CustomBooleanTypeAdapter,
    type TypeAdapter,
    type TypeAdapterValueFromDBContext,
    type TypeAdapterValueToDBContext,
    Table,
} from '#ts-sql-query'
import { ComparableType, EqualableType, LocalDateTimesType, LocalDatesType, LocalTimesType } from '#ts-sql-query'

// The data types of the values of the user, each one a class of the family of its values
abstract class SemverType extends ComparableType<string, 'Semver'> {
    static override readonly type = 'Semver'
}
abstract class ReleaseChannelType extends EqualableType<ReleaseChannel, 'ReleaseChannel'> {
    static override readonly type = 'ReleaseChannel'
}
abstract class WorklogActivityType extends EnumType<WorklogActivity, 'WorklogActivity'> {
    static override readonly type = 'WorklogActivity'
    static override readonly values = ['coding', 'review', 'meeting'] as const
}
abstract class NumericIdType extends ComparableType<string, 'NumericId'> {
    static override readonly type = 'NumericId'
}
abstract class ReleaseDayType extends LocalDatesType<Date, 'ReleaseDay'> {
    static override readonly type = 'ReleaseDay'
}
abstract class CutoffClockType extends LocalTimesType<Date, 'CutoffClock'> {
    static override readonly type = 'CutoffClock'
}
abstract class SignOffStampType extends LocalDateTimesType<Date, 'SignOffStamp'> {
    static override readonly type = 'SignOffStamp'
}

class VKindSampler extends Values<DBConnection, 'kindSampler'> {
    n = this.column('int')
    big = this.column('bigint')
    dbl = this.column('double')
    flag = this.column('boolean')
}

// A value-scaling TypeAdapter (read ÷10, write ×10) for the Values-side
// `column(type, adapter)` (adapter-object) arm below. Declared inline: it
// needs no domain fixture.
const scaledTenthAdapter: TypeAdapter = {
    transformValueFromDB(value, context, next) {
        const v = next.transformValueFromDB(value, context)
        return typeof v === 'number' ? v / 10 : v
    },
    transformValueToDB(value, context, next) {
        return next.transformValueToDB(typeof value === 'number' ? value * 10 : value, context)
    },
}

class VScaledSampler extends Values<DBConnection, 'scaledSampler'> {
    score = this.column('int', scaledTenthAdapter)
}

// A boolean VALUES column carrying a CustomBooleanTypeAdapter ('Y'/'N') — the
// boolean × adapter-object arm of `Values.column('boolean', adapter)`. The write
// path maps true→'Y' (a string), distinct from the plain boolean VALUES column
// whose value binds directly under the dialect's boolean cast.
class VBoolAdapterSampler extends Values<DBConnection, 'boolAdapterSampler'> {
    flag = this.column('boolean', new CustomBooleanTypeAdapter('Y', 'N'))
}

// A value-shifting TypeAdapter (read +1000, write -1000) for the CUSTOM-kind
// `column(type, typeName, adapter)` arm below. Declared inline: it needs no
// domain fixture, and the domain's own equivalent adapter is not exported.
const plusOffsetAdapter: TypeAdapter = {
    transformValueFromDB(value, context, next) {
        const v = next.transformValueFromDB(value, context)
        return typeof v === 'number' ? v + 1000 : v
    },
    transformValueToDB(value, context, next) {
        return next.transformValueToDB(typeof value === 'number' ? value - 1000 : value, context)
    },
}

// Branded text-collapsing kinds as real VALUES-tuple columns: ComparableType
// ('Semver'), custom ('ReleaseChannel') and enum ('WorklogActivity'). All
// collapse to text, so they round-trip on every dialect.
class VBrandedSampler extends Values<DBConnection, 'brandedSampler'> {
    ver = this.column(SemverType)
    chan = this.column(ReleaseChannelType)
    act = this.column(WorklogActivityType)
}

// A read-bracketing TypeAdapter (read wraps a string value in [...], write
// passthrough) for the virtualColumnFromFragment trailing-adapter arm below.
// Declared inline; the domain's own equivalent adapter is not exported.
const bracketAdapter: TypeAdapter = {
    transformValueFromDB(value, context, next) {
        const v = next.transformValueFromDB(value, context)
        return typeof v === 'string' ? '[' + v + ']' : v
    },
    transformValueToDB(value, context, next) {
        return next.transformValueToDB(value, context)
    },
}

// A connection whose `ComparableType` type 'NumericId' is a decimal text in the
// application and a bigint in the database: the text is sent as a JS bigint and the
// number read is handed back as text.
class NumericIdConnection extends DBConnection {
    protected override transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext): unknown {
        if (context.originalType.type === 'NumericId') {
            context.setRequestedType('bigint')
            const id = super.transformValueFromDB(value, context)
            return typeof id === 'bigint' ? id.toString() : id
        }
        return super.transformValueFromDB(value, context)
    }
    protected override transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext): unknown {
        if (context.originalType.type === 'NumericId') {
            if (typeof value !== 'string') {
                return null
            }
            context.setRequestedType('bigint')
            return super.transformValueToDB(BigInt(value), context)
        }
        return super.transformValueToDB(value, context)
    }
}

// The domain organization table with its integer id declared as 'NumericId'.
const tNumericIdOrganization = new (class TNumericIdOrganization extends Table<DBConnection, 'TNumericIdOrganization'> {
    id = this.autogeneratedPrimaryKey('id', NumericIdType)
    name = this.column('name', 'string')
    constructor() {
        super('organization')
    }
})()

class VOrganizationRename extends Values<DBConnection, 'organizationRename'> {
    id = this.column(NumericIdType)
    newName = this.column('string')
}

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-cast-per-numeric-and-boolean-kind', async () => {
    //         // One VALUES row carrying one column per numeric/boolean base kind. Each
    //         // kind emits its own cast in the tuple (e.g. int8 / float8 / bool on
    //         // postgres); the row round-trips unchanged.
    //         const row = { n: 7, big: 100n, dbl: 2.5, flag: true }
    //         const expected = [row]
    //         ctx.mockNext(expected)
    //         const v = Values.create(VKindSampler, 'kindSampler', [row])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ n: v.n, big: v.big, dbl: v.dbl, flag: v.flag })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with kindSampler(\`n\`, big, dbl, flag) as (values (?, ?, ?, ?)) select \`n\` as \`n\`, big as big, dbl as dbl, flag as flag from kindSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             7,
    //             100n,
    //             2.5,
    //             true,
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ n: number; big: bigint; dbl: number; flag: boolean }>>>()
    //         expect(rows).toEqual(expected)
    //     })
    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-cast-per-branded-text-kind', async () => {
    //         // One VALUES row per branded text-collapsing kind: ComparableType
    //         // ('Semver'), custom ('ReleaseChannel') and enum ('WorklogActivity').
    //         // Each collapses to text inside the tuple and round-trips unchanged.
    //         const row = { ver: '1.2.0', chan: 'stable' as ReleaseChannel, act: 'coding' as WorklogActivity }
    //         const expected = [row]
    //         ctx.mockNext(expected)
    //         const v = Values.create(VBrandedSampler, 'brandedSampler', [row])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ ver: v.ver, chan: v.chan, act: v.act })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with brandedSampler(ver, chan, act) as (values (?, ?, ?)) select ver as ver, chan as chan, act as act from brandedSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             "1.2.0",
    //             "stable",
    //             "coding",
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ ver: string; chan: ReleaseChannel; act: WorklogActivity }>>>()
    //         expect(rows).toEqual(expected)
    //     })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-column-with-type-adapter-scales-write-and-read', async () => {
    //         // The `Values.column(type, adapter)` adapter-object arm: `score` carries
    //         // scaledTenthAdapter (write ×10, read ÷10). Passing score 5 binds the
    //         // SCALED value 10 in the VALUES tuple, and the read divides it back to 5.
    //         // Observable in both the bound param (10) and the result value (5).
    //         const expected = [{ score: 5 }]
    //         ctx.mockNext([{ score: 50 }])
    //         const v = Values.create(VScaledSampler, 'scaledSampler', [{ score: 5 }])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ score: v.score })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with scaledSampler(score) as (values (?)) select score as score from scaledSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             50,
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ score: number }>>>()
    //         expect(rows).toEqual(expected)
    //     })

    test('values-tuple-boolean-column-with-custom-boolean-adapter', async () => {
        // The boolean × CustomBooleanTypeAdapter arm of `Values.column(type, adapter)`:
        // the adapter maps true→'Y' / false→'N', so passing flag:true binds the STRING
        // 'Y' in the VALUES tuple (distinct from the plain boolean VALUES column, which
        // binds the boolean directly under the dialect's boolean cast), and the read
        // maps 'Y' back to true. Observable in both the bound param ('Y') and the
        // result value (true).
        const expected = [{ flag: true }]
        ctx.mockNext([{ flag: true }])
        const v = Values.create(VBoolAdapterSampler, 'boolAdapterSampler', [{ flag: true }])
        const rows = await ctx.conn.selectFrom(v).select({ flag: v.flag }).executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with boolAdapterSampler(flag) as (values (case when ? then 'Y' else 'N' end)) select (flag = 'Y') as flag from boolAdapterSampler"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            true,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ flag: boolean }>>>()
        expect(rows).toEqual(expected)
    })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-own-kind-column-with-type-adapter-shifts-write-and-read', async () => {
    //         // The CUSTOM-kind arm of `Values.column(type, typeName, adapter)` — the
    //         // `adapter2` slot reached only when a type of the user ('IntegersType'/'ReleaseTag')
    //         // ALSO carries a TRAILING TypeAdapter. `ordinal` is a branded `ReleaseTag`
    //         // carrying plusOffsetAdapter (write -1000, read +1000). Passing ordinal 3005
    //         // binds the SHIFTED value 2005 in the VALUES tuple, and the read shifts it
    //         // back +1000 to 3005. Observable in both the bound param (2005) and the
    //         // result value (3005). The 'ReleaseTag' typeName is marshalled to its int
    //         // base by the connection's baseTypeForCustom, so the tuple casts to int.
    //         class VReleaseTagSampler extends Values<DBConnection, 'releaseTagSampler'> {
    //             ordinal = this.column(ReleaseTagType, plusOffsetAdapter)
    //         }
    //         const expected = [{ ordinal: 3005 as ReleaseTag }]
    //         ctx.mockNext([{ ordinal: 2005 }])
    //         const v = Values.create(VReleaseTagSampler, 'releaseTagSampler', [{ ordinal: 3005 as ReleaseTag }])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ ordinal: v.ordinal })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with releaseTagSampler(ordinal) as (values (?)) select ordinal as ordinal from releaseTagSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             2005,
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ ordinal: ReleaseTag }>>>()
    //         expect(rows).toEqual(expected)
    //     })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-optional-own-kind-column-with-type-adapter-shifts-and-passes-null', async () => {
    //         // An OPTIONAL VALUES-tuple column of a type of the user (IntegersType / ReleaseTag)
    //         // carrying a trailing TypeAdapter (plusOffsetAdapter, write -1000 / read
    //         // +1000), so the leaf is `ordinal?: ReleaseTag`. Present: 3005 binds the
    //         // shifted 2005 in the VALUES tuple and reads back +1000 to 3005. Null: the
    //         // adapter passes null through (the shift branch is skipped), so the optional
    //         // leaf reads back absent. The 'ReleaseTag' typeName is marshalled to its int
    //         // base by the connection’s baseTypeForCustom, so the tuple casts to int.
    //         class VOptionalReleaseTagSampler extends Values<DBConnection, 'optionalReleaseTagSampler'> {
    //             ordinal = this.optionalColumn(ReleaseTagType, plusOffsetAdapter)
    //         }
    //         ctx.mockNext([{ ordinal: 2005 }])
    //         const v1 = Values.create(VOptionalReleaseTagSampler, 'optionalReleaseTagSampler', [{ ordinal: 3005 as ReleaseTag }])
    //         const present = await ctx.conn.selectFrom(v1)
    //             .select({ ordinal: v1.ordinal })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with optionalReleaseTagSampler(ordinal) as (values (?)) select ordinal as ordinal from optionalReleaseTagSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             2005,
    //           ]
    //         `)
    //         assertType<Exact<typeof present, Array<{ ordinal?: ReleaseTag }>>>()
    //         expect(present).toEqual([{ ordinal: 3005 }])
    //
    //         ctx.mockNext([{ ordinal: null }])
    //         const v2 = Values.create(VOptionalReleaseTagSampler, 'optionalReleaseTagSampler', [{ ordinal: null }])
    //         const none = await ctx.conn.selectFrom(v2)
    //             .select({ ordinal: v2.ordinal })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with optionalReleaseTagSampler(ordinal) as (values (?)) select ordinal as ordinal from optionalReleaseTagSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             null,
    //           ]
    //         `)
    //         expect(none).toEqual([{}])
    //     })

    test('values-tuple-cast-per-temporal-kind-via-null-value', async () => {
        // Temporal kinds (localDate / localTime / localDateTime) each emit their
        // own cast inside the VALUES tuple. A Date carried through a VALUES tuple
        // does not round-trip to an identical Date across the per-dialect cast
        // path, so every temporal leaf is supplied as null: the cast the tuple
        // emits is what this pins, and each null leaf reads back absent.
        class VTemporalSampler extends Values<DBConnection, 'temporalSampler'> {
            d = this.optionalColumn('localDate')
            t = this.optionalColumn('localTime')
            ts = this.optionalColumn('localDateTime')
        }
        ctx.mockNext([{ d: null, t: null, ts: null }])
        const v = Values.create(VTemporalSampler, 'temporalSampler', [{ d: null, t: null, ts: null }])
        const rows = await ctx.conn.selectFrom(v).select({ d: v.d, t: v.t, ts: v.ts }).executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"with temporalSampler(d, t, ts) as (values (?, ?, ?)) select d as d, t as t, ts as ts from temporalSampler"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            null,
            null,
            null,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ d?: Date; t?: Date; ts?: Date }>>>()
        expect(rows).toEqual([{}])
    })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-cast-per-uuid-kind', async () => {
    //         // A plain uuid and a branded UuidsType (SigningKey) as real VALUES-tuple
    //         // columns: each emits its uuid cast inside the tuple and round-trips
    //         // through the bound params. uuid values are compared case-insensitively
    //         // because some engines normalise the case on read.
    //         class VUuidSampler extends Values<DBConnection, 'uuidSampler'> {
    //             ref     = this.column('uuid')
    //             signing = this.column(SigningKeyType)
    //         }
    //         const ref     = '0a8f9c1e-1111-4222-8333-444455556666'
    //         const signing = '11111111-2222-4333-8444-555566667777'
    //         ctx.mockNext([{ ref, signing }])
    //         const v = Values.create(VUuidSampler, 'uuidSampler', [{ ref, signing }])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ ref: v.ref, signing: v.signing })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with uuidSampler(ref, signing) as (values (?, ?)) select ref as ref, signing as signing from uuidSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             "0a8f9c1e-1111-4222-8333-444455556666",
    //             "11111111-2222-4333-8444-555566667777",
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ ref: string; signing: string }>>>()
    //         expect(rows.map((r) => ({ ref: r.ref.toLowerCase(), signing: r.signing.toLowerCase() })))
    //             .toEqual([{ ref, signing }])
    //     })

    test('values-tuple-cast-per-own-temporal-kind-via-null-value', async () => {
        // Branded own-temporal kinds as VALUES-tuple columns —
        // LocalDatesType ('ReleaseDay'), LocalTimesType ('CutoffClock') and
        // LocalDateTimesType ('SignOffStamp'). Each routes through the
        // connection's temporal `baseTypeForCustom` arms (-> localDate / localTime
        // / localDateTime), reached here via a VALUES tuple instead of a
        // Table/View. As with the plain-temporal tuple test, a Date does not
        // round-trip identically through the per-dialect VALUES cast, so every
        // leaf is supplied as null: the cast the tuple emits is what this pins,
        // and each null leaf reads back absent.
        class VCustomTemporalSampler extends Values<DBConnection, 'ownTemporalSampler'> {
            d = this.optionalColumn(ReleaseDayType)
            t = this.optionalColumn(CutoffClockType)
            ts = this.optionalColumn(SignOffStampType)
        }
        ctx.mockNext([{ d: null, t: null, ts: null }])
        const v = Values.create(VCustomTemporalSampler, 'ownTemporalSampler', [{ d: null, t: null, ts: null }])
        const rows = await ctx.conn.selectFrom(v).select({ d: v.d, t: v.t, ts: v.ts }).executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with ownTemporalSampler(d, t, ts) as (values (?, ?, ?)) select d as d, t as t, ts as ts from ownTemporalSampler"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            null,
            null,
            null,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ d?: Date; t?: Date; ts?: Date }>>>()
        expect(rows).toEqual([{}])
    })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-virtual-column-from-fragment-per-kind', async () => {
    //         // `Values.virtualColumnFromFragment` / `optionalVirtualColumnFromFragment`
    //         // over base kinds: a required `bigint` and a required `double` virtual
    //         // column plus a `double` optional virtual column. Each is computed from a
    //         // const fragment in the
    //         // outer SELECT (not carried in the VALUES tuple), pinning the projected
    //         // type and value per kind through the shared virtual-column dispatcher.
    //         class VVirtualSampler extends Values<DBConnection, 'virtualSampler'> {
    //             n    = this.column('int')
    //             vbig = this.virtualColumnFromFragment('bigint', (fragment) => fragment.sql`${ctx.conn.const(100n, 'bigint')}`)
    //             vdbl = this.virtualColumnFromFragment('double', (fragment) => fragment.sql`${ctx.conn.const(2.5, 'double')}`)
    //             vopt = this.optionalVirtualColumnFromFragment('double', (fragment) => fragment.sql`${ctx.conn.const(9.5, 'double')}`)
    //         }
    //         const expected = [{ n: 7, vbig: 100n, vdbl: 2.5, vopt: 9.5 }]
    //         ctx.mockNext(expected)
    //         const v = Values.create(VVirtualSampler, 'virtualSampler', [{ n: 7 }])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ n: v.n, vbig: v.vbig, vdbl: v.vdbl, vopt: v.vopt })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with virtualSampler(\`n\`) as (values (?)) select \`n\` as \`n\`, ? as vbig, ? as vdbl, ? as vopt from virtualSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             7,
    //             100n,
    //             2.5,
    //             9.5,
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ n: number; vbig: bigint; vdbl: number; vopt?: number }>>>()
    //         expect(rows).toEqual(expected)
    //     })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-optional-column-with-type-adapter-scales-and-passes-null', async () => {
    //         // The `Values.optionalColumn(type, adapter)` adapter-object arm — the
    //         // optional twin of `column(type, adapter)` above. `score` carries
    //         // scaledTenthAdapter and is optional, so the leaf is `score?: number`.
    //         // Present: score 5 binds the scaled value (write ×10) and reads it back
    //         // (÷10) to 5. Null: the adapter passes null through (the ×10/÷10 branch is
    //         // skipped), so the optional leaf reads back absent.
    //         class VScaledOptionalSampler extends Values<DBConnection, 'scaledOptionalSampler'> {
    //             score = this.optionalColumn('int', scaledTenthAdapter)
    //         }
    //         ctx.mockNext([{ score: 50 }])
    //         const v1 = Values.create(VScaledOptionalSampler, 'scaledOptionalSampler', [{ score: 5 }])
    //         const present = await ctx.conn.selectFrom(v1)
    //             .select({ score: v1.score })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with scaledOptionalSampler(score) as (values (?)) select score as score from scaledOptionalSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             50,
    //           ]
    //         `)
    //         assertType<Exact<typeof present, Array<{ score?: number }>>>()
    //         expect(present).toEqual([{ score: 5 }])
    //
    //         ctx.mockNext([{ score: null }])
    //         const v2 = Values.create(VScaledOptionalSampler, 'scaledOptionalSampler', [{ score: null }])
    //         const none = await ctx.conn.selectFrom(v2)
    //             .select({ score: v2.score })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with scaledOptionalSampler(score) as (values (?)) select score as score from scaledOptionalSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             null,
    //           ]
    //         `)
    //         expect(none).toEqual([{}])
    //     })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-virtual-column-from-fragment-with-type-adapter-brackets-read', async () => {
    //         // A Values `virtualColumnFromFragment` (required) and
    //         // `optionalVirtualColumnFromFragment` (optional), each carrying a trailing
    //         // TypeAdapter. Both compute `upper('led')` → 'LED' in the outer SELECT and
    //         // bracketAdapter wraps the read value → '[LED]'.
    //         class VBracketSampler extends Values<DBConnection, 'bracketSampler'> {
    //             n     = this.column('int')
    //             vtag  = this.virtualColumnFromFragment('string', (fragment) => fragment.sql`upper('led')`, bracketAdapter)
    //             vtagO = this.optionalVirtualColumnFromFragment('string', (fragment) => fragment.sql`upper('led')`, bracketAdapter)
    //         }
    //         const expected = [{ n: 7, vtag: '[LED]', vtagO: '[LED]' }]
    //         // The mock is primed with the RAW db value ('LED'); bracketAdapter wraps
    //         // each on read to the asserted '[LED]'.
    //         ctx.mockNext([{ n: 7, vtag: 'LED', vtagO: 'LED' }])
    //         const v = Values.create(VBracketSampler, 'bracketSampler', [{ n: 7 }])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ n: v.n, vtag: v.vtag, vtagO: v.vtagO })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with bracketSampler(\`n\`) as (values (?)) select \`n\` as \`n\`, upper('led') as vtag, upper('led') as vtagO from bracketSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             7,
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ n: number; vtag: string; vtagO?: string }>>>()
    //         expect(rows).toEqual(expected)
    //     })

    // A no-op TypeAdapter: read and write both delegate straight to `next`. It
    // fires each kind's trailing-adapter overload without altering the bound
    // param or the read value. The observable-transform adapter arms are already
    // pinned above (scaledTenth / customBoolean / plusOffset / bracket), so these
    // fan-out cells isolate the per-kind overload + adapter dispatch path alone.
    const passthroughAdapter: TypeAdapter = {
        transformValueFromDB(value, context, next) {
            return next.transformValueFromDB(value, context)
        },
        transformValueToDB(value, context, next) {
            return next.transformValueToDB(value, context)
        },
    }

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-required-column-per-remaining-kind-no-adapter', async () => {
    //         // Required `column(kind)` (no adapter) for the base/types of the user not yet a
    //         // Values-tuple member: plain `string`, `IntegersType` ('Cents' -> int) and
    //         // `RealsType` ('Money' -> double). Each emits its own cast in the tuple
    //         // and round-trips unchanged.
    //         class VReqSampler extends Values<DBConnection, 'reqSampler'> {
    //             str   = this.column('string')
    //             cents = this.column(CentsType)
    //             money = this.column(MoneyType)
    //         }
    //         const row = { str: 'abc', cents: 12, money: 3.5 }
    //         const expected = [row]
    //         ctx.mockNext(expected)
    //         const v = Values.create(VReqSampler, 'reqSampler', [row])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ str: v.str, cents: v.cents, money: v.money })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with reqSampler(str, cents, money) as (values (?, ?, ?)) select str as str, cents as cents, money as money from reqSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             "abc",
    //             12,
    //             3.5,
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ str: string; cents: number; money: number }>>>()
    //         expect(rows).toEqual(expected)
    //     })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-required-column-per-kind-with-passthrough-adapter', async () => {
    //         // The trailing-adapter arm `column(kind, adapter)` per required kind not yet
    //         // exercised with an adapter — bigint/double/string plus types of the user
    //         // RealsType/ComparableType/custom/enum. passthroughAdapter is inert, so
    //         // the tuple casts + bound params match the no-adapter arm; this pins that
    //         // each kind's adapter overload compiles and its adapter dispatch fires.
    //         class VReqAdapterSampler extends Values<DBConnection, 'reqAdapterSampler'> {
    //             big   = this.column('bigint', passthroughAdapter)
    //             dbl   = this.column('double', passthroughAdapter)
    //             str   = this.column('string', passthroughAdapter)
    //             money = this.column(MoneyType, passthroughAdapter)
    //             ver   = this.column(SemverType, passthroughAdapter)
    //             chan  = this.column(ReleaseChannelType, passthroughAdapter)
    //             act   = this.column(EnumType.of<WorklogActivity, 'WorklogActivity'>('WorklogActivity'), passthroughAdapter)
    //         }
    //         const row = { big: 100n, dbl: 2.5, str: 'abc', money: 3.5, ver: '1.2.0', chan: 'stable' as ReleaseChannel, act: 'coding' as WorklogActivity }
    //         const expected = [row]
    //         ctx.mockNext(expected)
    //         const v = Values.create(VReqAdapterSampler, 'reqAdapterSampler', [row])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ big: v.big, dbl: v.dbl, str: v.str, money: v.money, ver: v.ver, chan: v.chan, act: v.act })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with reqAdapterSampler(big, dbl, str, money, ver, chan, act) as (values (?, ?, ?, ?, ?, ?, ?)) select big as big, dbl as dbl, str as str, money as money, ver as ver, chan as chan, act as act from reqAdapterSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             100n,
    //             2.5,
    //             "abc",
    //             3.5,
    //             "1.2.0",
    //             "stable",
    //             "coding",
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ big: bigint; dbl: number; str: string; money: number; ver: string; chan: ReleaseChannel; act: WorklogActivity }>>>()
    //         expect(rows).toEqual(expected)
    //     })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-required-uuid-and-own-uuid-column-with-passthrough-adapter', async () => {
    //         // The trailing-adapter arm of `column('uuid' | 'UuidsType', …, adapter)`.
    //         // passthroughAdapter is inert; uuids are compared case-insensitively because
    //         // some engines normalise the case on read.
    //         class VReqAdapterUuidSampler extends Values<DBConnection, 'reqAdapterUuidSampler'> {
    //             ref     = this.column('uuid', passthroughAdapter)
    //             signing = this.column(SigningKeyType, passthroughAdapter)
    //         }
    //         const ref     = '0a8f9c1e-1111-4222-8333-444455556666'
    //         const signing = '11111111-2222-4333-8444-555566667777'
    //         ctx.mockNext([{ ref, signing }])
    //         const v = Values.create(VReqAdapterUuidSampler, 'reqAdapterUuidSampler', [{ ref, signing }])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ ref: v.ref, signing: v.signing })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with reqAdapterUuidSampler(ref, signing) as (values (?, ?)) select ref as ref, signing as signing from reqAdapterUuidSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             "0a8f9c1e-1111-4222-8333-444455556666",
    //             "11111111-2222-4333-8444-555566667777",
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ ref: string; signing: string }>>>()
    //         expect(rows.map((r) => ({ ref: r.ref.toLowerCase(), signing: r.signing.toLowerCase() })))
    //             .toEqual([{ ref, signing }])
    //     })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-optional-column-per-kind-no-adapter', async () => {
    //         // `optionalColumn(kind)` (no adapter) per kind not yet an optional
    //         // Values-tuple member: boolean/int/bigint/double/string plus types of the user
    //         // IntegersType/RealsType/ComparableType/custom/enum. Every leaf is
    //         // optional, so the projected object is all-optional (`?: T`);
    //         // present values round-trip.
    //         class VOptSampler extends Values<DBConnection, 'optSampler'> {
    //             flag  = this.optionalColumn('boolean')
    //             n     = this.optionalColumn('int')
    //             big   = this.optionalColumn('bigint')
    //             dbl   = this.optionalColumn('double')
    //             str   = this.optionalColumn('string')
    //             cents = this.optionalColumn(CentsType)
    //             money = this.optionalColumn(MoneyType)
    //             ver   = this.optionalColumn(SemverType)
    //             chan  = this.optionalColumn(ReleaseChannelType)
    //             act   = this.optionalColumn(EnumType.of<WorklogActivity, 'WorklogActivity'>('WorklogActivity'))
    //         }
    //         const row = { flag: true, n: 7, big: 100n, dbl: 2.5, str: 'abc', cents: 12, money: 3.5, ver: '1.2.0', chan: 'stable' as ReleaseChannel, act: 'coding' as WorklogActivity }
    //         const expected = [row]
    //         ctx.mockNext(expected)
    //         const v = Values.create(VOptSampler, 'optSampler', [row])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ flag: v.flag, n: v.n, big: v.big, dbl: v.dbl, str: v.str, cents: v.cents, money: v.money, ver: v.ver, chan: v.chan, act: v.act })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with optSampler(flag, \`n\`, big, dbl, str, cents, money, ver, chan, act) as (values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)) select flag as flag, \`n\` as \`n\`, big as big, dbl as dbl, str as str, cents as cents, money as money, ver as ver, chan as chan, act as act from optSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             true,
    //             7,
    //             100n,
    //             2.5,
    //             "abc",
    //             12,
    //             3.5,
    //             "1.2.0",
    //             "stable",
    //             "coding",
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ flag?: boolean; n?: number; big?: bigint; dbl?: number; str?: string; cents?: number; money?: number; ver?: string; chan?: ReleaseChannel; act?: WorklogActivity }>>>()
    //         expect(rows).toEqual(expected)
    //     })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-optional-uuid-and-own-uuid-column-no-adapter', async () => {
    //         // `optionalColumn('uuid')` / `optionalColumn(SigningKeyType)`.
    //         // All-optional object (`?: T`); present values round-trip,
    //         // compared case-insensitively.
    //         class VOptUuidSampler extends Values<DBConnection, 'optUuidSampler'> {
    //             ref     = this.optionalColumn('uuid')
    //             signing = this.optionalColumn(SigningKeyType)
    //         }
    //         const ref     = '0a8f9c1e-1111-4222-8333-444455556666'
    //         const signing = '11111111-2222-4333-8444-555566667777'
    //         ctx.mockNext([{ ref, signing }])
    //         const v = Values.create(VOptUuidSampler, 'optUuidSampler', [{ ref, signing }])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ ref: v.ref, signing: v.signing })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with optUuidSampler(ref, signing) as (values (?, ?)) select ref as ref, signing as signing from optUuidSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             "0a8f9c1e-1111-4222-8333-444455556666",
    //             "11111111-2222-4333-8444-555566667777",
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ ref?: string; signing?: string }>>>()
    //         expect(rows.map((r) => ({ ref: r.ref?.toLowerCase(), signing: r.signing?.toLowerCase() })))
    //             .toEqual([{ ref, signing }])
    //     })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-optional-column-per-kind-with-passthrough-adapter', async () => {
    //         // The optional trailing-adapter arm `optionalColumn(kind, adapter)` per kind
    //         // — boolean/bigint/double/string + RealsType/ComparableType/custom/enum.
    //         // passthroughAdapter is inert; all-optional object; present values round-trip.
    //         class VOptAdapterSampler extends Values<DBConnection, 'optAdapterSampler'> {
    //             flag  = this.optionalColumn('boolean', passthroughAdapter)
    //             big   = this.optionalColumn('bigint', passthroughAdapter)
    //             dbl   = this.optionalColumn('double', passthroughAdapter)
    //             str   = this.optionalColumn('string', passthroughAdapter)
    //             money = this.optionalColumn(MoneyType, passthroughAdapter)
    //             ver   = this.optionalColumn(SemverType, passthroughAdapter)
    //             chan  = this.optionalColumn(ReleaseChannelType, passthroughAdapter)
    //             act   = this.optionalColumn(EnumType.of<WorklogActivity, 'WorklogActivity'>('WorklogActivity'), passthroughAdapter)
    //         }
    //         const row = { flag: true, big: 100n, dbl: 2.5, str: 'abc', money: 3.5, ver: '1.2.0', chan: 'stable' as ReleaseChannel, act: 'coding' as WorklogActivity }
    //         const expected = [row]
    //         ctx.mockNext(expected)
    //         const v = Values.create(VOptAdapterSampler, 'optAdapterSampler', [row])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ flag: v.flag, big: v.big, dbl: v.dbl, str: v.str, money: v.money, ver: v.ver, chan: v.chan, act: v.act })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with optAdapterSampler(flag, big, dbl, str, money, ver, chan, act) as (values (?, ?, ?, ?, ?, ?, ?, ?)) select flag as flag, big as big, dbl as dbl, str as str, money as money, ver as ver, chan as chan, act as act from optAdapterSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             true,
    //             100n,
    //             2.5,
    //             "abc",
    //             3.5,
    //             "1.2.0",
    //             "stable",
    //             "coding",
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ flag?: boolean; big?: bigint; dbl?: number; str?: string; money?: number; ver?: string; chan?: ReleaseChannel; act?: WorklogActivity }>>>()
    //         expect(rows).toEqual(expected)
    //     })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-optional-uuid-and-own-uuid-column-with-passthrough-adapter', async () => {
    //         // The optional uuid / UuidsType trailing-adapter arm. passthroughAdapter is
    //         // inert; all-optional object; present values round-trip case-insensitively.
    //         class VOptAdapterUuidSampler extends Values<DBConnection, 'optAdapterUuidSampler'> {
    //             ref     = this.optionalColumn('uuid', passthroughAdapter)
    //             signing = this.optionalColumn(SigningKeyType, passthroughAdapter)
    //         }
    //         const ref     = '0a8f9c1e-1111-4222-8333-444455556666'
    //         const signing = '11111111-2222-4333-8444-555566667777'
    //         ctx.mockNext([{ ref, signing }])
    //         const v = Values.create(VOptAdapterUuidSampler, 'optAdapterUuidSampler', [{ ref, signing }])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ ref: v.ref, signing: v.signing })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with optAdapterUuidSampler(ref, signing) as (values (?, ?)) select ref as ref, signing as signing from optAdapterUuidSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             "0a8f9c1e-1111-4222-8333-444455556666",
    //             "11111111-2222-4333-8444-555566667777",
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ ref?: string; signing?: string }>>>()
    //         expect(rows.map((r) => ({ ref: r.ref?.toLowerCase(), signing: r.signing?.toLowerCase() })))
    //             .toEqual([{ ref, signing }])
    //     })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-required-virtual-column-from-fragment-per-kind', async () => {
    //         // Required `virtualColumnFromFragment(kind, fn)` per kind not yet a
    //         // Values-view virtual column — boolean/int + types of the user IntegersType/
    //         // RealsType/ComparableType/custom/enum. Each computes a const fragment
    //         // in the outer SELECT (not a tuple member); the anchor `n` keeps the object
    //         // non-empty. Pins the projected type + value per kind.
    //         class VVReqSampler extends Values<DBConnection, 'vvReqSampler'> {
    //             n      = this.column('int')
    //             vint   = this.virtualColumnFromFragment('int', (f) => f.sql`${ctx.conn.const(42, 'int')}`)
    //             vcents = this.virtualColumnFromFragment(CentsType, (f) => f.sql`${ctx.conn.const(12, CentsType)}`)
    //             vmoney = this.virtualColumnFromFragment(MoneyType, (f) => f.sql`${ctx.conn.const(3.5, MoneyType)}`)
    //             vver   = this.virtualColumnFromFragment(SemverType, (f) => f.sql`${ctx.conn.const('1.2.0', SemverType)}`)
    //             vchan  = this.virtualColumnFromFragment(ReleaseChannelType, (f) => f.sql`${ctx.conn.const('stable', ReleaseChannelType)}`)
    //             vact   = this.virtualColumnFromFragment(EnumType.of<WorklogActivity, 'WorklogActivity'>('WorklogActivity'), (f) => f.sql`${ctx.conn.const('coding', EnumType.of<WorklogActivity, 'WorklogActivity'>('WorklogActivity'))}`)
    //         }
    //         const expected = [{ n: 7, vint: 42, vcents: 12, vmoney: 3.5, vver: '1.2.0', vchan: 'stable' as ReleaseChannel, vact: 'coding' as WorklogActivity }]
    //         ctx.mockNext(expected)
    //         const v = Values.create(VVReqSampler, 'vvReqSampler', [{ n: 7 }])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ n: v.n, vint: v.vint, vcents: v.vcents, vmoney: v.vmoney, vver: v.vver, vchan: v.vchan, vact: v.vact })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with vvReqSampler(\`n\`) as (values (?)) select \`n\` as \`n\`, ? as vint, ? as vcents, ? as vmoney, ? as vver, ? as vchan, ? as vact from vvReqSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             7,
    //             42,
    //             12,
    //             3.5,
    //             "1.2.0",
    //             "stable",
    //             "coding",
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ n: number; vint: number; vcents: number; vmoney: number; vver: string; vchan: ReleaseChannel; vact: WorklogActivity }>>>()
    //         expect(rows).toEqual(expected)
    //     })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-required-virtual-uuid-and-own-uuid-column-from-fragment', async () => {
    //         // Required uuid / UuidsType virtual columns computed from a const fragment.
    //         // Compared case-insensitively.
    //         const uuidRef  = '0a8f9c1e-1111-4222-8333-444455556666'
    //         const uuidSign = '11111111-2222-4333-8444-555566667777'
    //         class VVReqUuidSampler extends Values<DBConnection, 'vvReqUuidSampler'> {
    //             n        = this.column('int')
    //             vref     = this.virtualColumnFromFragment('uuid', (f) => f.sql`${ctx.conn.const(uuidRef, 'uuid')}`)
    //             vsigning = this.virtualColumnFromFragment(SigningKeyType, (f) => f.sql`${ctx.conn.const(uuidSign, SigningKeyType)}`)
    //         }
    //         ctx.mockNext([{ n: 7, vref: uuidRef, vsigning: uuidSign }])
    //         const v = Values.create(VVReqUuidSampler, 'vvReqUuidSampler', [{ n: 7 }])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ n: v.n, vref: v.vref, vsigning: v.vsigning })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with vvReqUuidSampler(\`n\`) as (values (?)) select \`n\` as \`n\`, ? as vref, ? as vsigning from vvReqUuidSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             7,
    //             "0a8f9c1e-1111-4222-8333-444455556666",
    //             "11111111-2222-4333-8444-555566667777",
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ n: number; vref: string; vsigning: string }>>>()
    //         expect(rows.map((r) => ({ n: r.n, vref: r.vref.toLowerCase(), vsigning: r.vsigning.toLowerCase() })))
    //             .toEqual([{ n: 7, vref: uuidRef, vsigning: uuidSign }])
    //     })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-optional-virtual-column-from-fragment-per-kind', async () => {
    //         // Optional `optionalVirtualColumnFromFragment(kind, fn)` per kind —
    //         // boolean/int/bigint + types of the user IntegersType/RealsType/ComparableType/
    //         // custom/enum. The anchor `n` is required, so optional leaves project as
    //         // `?: T` (no `| undefined`); present const values round-trip.
    //         class VVOptSampler extends Values<DBConnection, 'vvOptSampler'> {
    //             n      = this.column('int')
    //             vint   = this.optionalVirtualColumnFromFragment('int', (f) => f.sql`${ctx.conn.optionalConst(42, 'int')}`)
    //             vbig   = this.optionalVirtualColumnFromFragment('bigint', (f) => f.sql`${ctx.conn.optionalConst(100n, 'bigint')}`)
    //             vcents = this.optionalVirtualColumnFromFragment(CentsType, (f) => f.sql`${ctx.conn.optionalConst(12, CentsType)}`)
    //             vmoney = this.optionalVirtualColumnFromFragment(MoneyType, (f) => f.sql`${ctx.conn.optionalConst(3.5, MoneyType)}`)
    //             vver   = this.optionalVirtualColumnFromFragment(SemverType, (f) => f.sql`${ctx.conn.optionalConst('1.2.0', SemverType)}`)
    //             vchan  = this.optionalVirtualColumnFromFragment(ReleaseChannelType, (f) => f.sql`${ctx.conn.optionalConst('stable', ReleaseChannelType)}`)
    //             vact   = this.optionalVirtualColumnFromFragment(EnumType.of<WorklogActivity, 'WorklogActivity'>('WorklogActivity'), (f) => f.sql`${ctx.conn.optionalConst('coding', EnumType.of<WorklogActivity, 'WorklogActivity'>('WorklogActivity'))}`)
    //         }
    //         const expected = [{ n: 7, vint: 42, vbig: 100n, vcents: 12, vmoney: 3.5, vver: '1.2.0', vchan: 'stable' as ReleaseChannel, vact: 'coding' as WorklogActivity }]
    //         ctx.mockNext(expected)
    //         const v = Values.create(VVOptSampler, 'vvOptSampler', [{ n: 7 }])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ n: v.n, vint: v.vint, vbig: v.vbig, vcents: v.vcents, vmoney: v.vmoney, vver: v.vver, vchan: v.vchan, vact: v.vact })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with vvOptSampler(\`n\`) as (values (?)) select \`n\` as \`n\`, ? as vint, ? as vbig, ? as vcents, ? as vmoney, ? as vver, ? as vchan, ? as vact from vvOptSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             7,
    //             42,
    //             100n,
    //             12,
    //             3.5,
    //             "1.2.0",
    //             "stable",
    //             "coding",
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ n: number; vint?: number; vbig?: bigint; vcents?: number; vmoney?: number; vver?: string; vchan?: ReleaseChannel; vact?: WorklogActivity }>>>()
    //         expect(rows).toEqual(expected)
    //     })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-optional-virtual-uuid-and-own-uuid-column-from-fragment', async () => {
    //         // Optional uuid / UuidsType virtual columns computed from a const fragment.
    //         // Anchor `n` required, so leaves project `?: string`. Compared case-insensitively.
    //         const uuidRef  = '0a8f9c1e-1111-4222-8333-444455556666'
    //         const uuidSign = '11111111-2222-4333-8444-555566667777'
    //         class VVOptUuidSampler extends Values<DBConnection, 'vvOptUuidSampler'> {
    //             n        = this.column('int')
    //             vref     = this.optionalVirtualColumnFromFragment('uuid', (f) => f.sql`${ctx.conn.optionalConst(uuidRef, 'uuid')}`)
    //             vsigning = this.optionalVirtualColumnFromFragment(SigningKeyType, (f) => f.sql`${ctx.conn.optionalConst(uuidSign, SigningKeyType)}`)
    //         }
    //         ctx.mockNext([{ n: 7, vref: uuidRef, vsigning: uuidSign }])
    //         const v = Values.create(VVOptUuidSampler, 'vvOptUuidSampler', [{ n: 7 }])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ n: v.n, vref: v.vref, vsigning: v.vsigning })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with vvOptUuidSampler(\`n\`) as (values (?)) select \`n\` as \`n\`, ? as vref, ? as vsigning from vvOptUuidSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             7,
    //             "0a8f9c1e-1111-4222-8333-444455556666",
    //             "11111111-2222-4333-8444-555566667777",
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ n: number; vref?: string; vsigning?: string }>>>()
    //         expect(rows.map((r) => ({ n: r.n, vref: r.vref?.toLowerCase(), vsigning: r.vsigning?.toLowerCase() })))
    //             .toEqual([{ n: 7, vref: uuidRef, vsigning: uuidSign }])
    //     })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-optional-virtual-temporal-column-from-fragment-via-null-value', async () => {
    //         // Optional virtual temporal columns (localDate / localTime / localDateTime)
    //         // computed from a null optionalConst: a Date does not round-trip identically
    //         // through the per-dialect cast, so each is supplied null and reads back
    //         // absent. Required-temporal and own-temporal virtual columns are omitted
    //         // for the same round-trip reason (see the tuple temporal tests above).
    //         class VVTemporalSampler extends Values<DBConnection, 'vvTemporalSampler'> {
    //             n   = this.column('int')
    //             vd  = this.optionalVirtualColumnFromFragment('localDate', (f) => f.sql`${ctx.conn.optionalConst(null, 'localDate')}`)
    //             vt  = this.optionalVirtualColumnFromFragment('localTime', (f) => f.sql`${ctx.conn.optionalConst(null, 'localTime')}`)
    //             vts = this.optionalVirtualColumnFromFragment('localDateTime', (f) => f.sql`${ctx.conn.optionalConst(null, 'localDateTime')}`)
    //         }
    //         ctx.mockNext([{ n: 7, vd: null, vt: null, vts: null }])
    //         const v = Values.create(VVTemporalSampler, 'vvTemporalSampler', [{ n: 7 }])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ n: v.n, vd: v.vd, vt: v.vt, vts: v.vts })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with vvTemporalSampler(\`n\`) as (values (?)) select \`n\` as \`n\`, ? as vd, ? as vt, ? as vts from vvTemporalSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             7,
    //             null,
    //             null,
    //             null,
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ n: number; vd?: Date; vt?: Date; vts?: Date }>>>()
    //         expect(rows).toEqual([{ n: 7 }])
    //     })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-required-virtual-column-from-fragment-per-kind-with-passthrough-adapter', async () => {
    //         // The required virtual-column trailing-adapter arm per kind (mirror of the
    //         // no-adapter required-virtual test with an inert passthroughAdapter): fires
    //         // each kind's `virtualColumnFromFragment(…, adapter)` overload. SQL/params/
    //         // values match the no-adapter arm.
    //         class VVReqAdapterSampler extends Values<DBConnection, 'vvReqAdapterSampler'> {
    //             n      = this.column('int')
    //             vint   = this.virtualColumnFromFragment('int', (f) => f.sql`${ctx.conn.const(42, 'int')}`, passthroughAdapter)
    //             vcents = this.virtualColumnFromFragment(CentsType, (f) => f.sql`${ctx.conn.const(12, CentsType)}`, passthroughAdapter)
    //             vmoney = this.virtualColumnFromFragment(MoneyType, (f) => f.sql`${ctx.conn.const(3.5, MoneyType)}`, passthroughAdapter)
    //             vver   = this.virtualColumnFromFragment(SemverType, (f) => f.sql`${ctx.conn.const('1.2.0', SemverType)}`, passthroughAdapter)
    //             vchan  = this.virtualColumnFromFragment(ReleaseChannelType, (f) => f.sql`${ctx.conn.const('stable', ReleaseChannelType)}`, passthroughAdapter)
    //             vact   = this.virtualColumnFromFragment(EnumType.of<WorklogActivity, 'WorklogActivity'>('WorklogActivity'), (f) => f.sql`${ctx.conn.const('coding', EnumType.of<WorklogActivity, 'WorklogActivity'>('WorklogActivity'))}`, passthroughAdapter)
    //         }
    //         const expected = [{ n: 7, vint: 42, vcents: 12, vmoney: 3.5, vver: '1.2.0', vchan: 'stable' as ReleaseChannel, vact: 'coding' as WorklogActivity }]
    //         ctx.mockNext(expected)
    //         const v = Values.create(VVReqAdapterSampler, 'vvReqAdapterSampler', [{ n: 7 }])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ n: v.n, vint: v.vint, vcents: v.vcents, vmoney: v.vmoney, vver: v.vver, vchan: v.vchan, vact: v.vact })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with vvReqAdapterSampler(\`n\`) as (values (?)) select \`n\` as \`n\`, ? as vint, ? as vcents, ? as vmoney, ? as vver, ? as vchan, ? as vact from vvReqAdapterSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             7,
    //             42,
    //             12,
    //             3.5,
    //             "1.2.0",
    //             "stable",
    //             "coding",
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ n: number; vint: number; vcents: number; vmoney: number; vver: string; vchan: ReleaseChannel; vact: WorklogActivity }>>>()
    //         expect(rows).toEqual(expected)
    //     })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-required-virtual-uuid-and-own-uuid-column-from-fragment-with-passthrough-adapter', async () => {
    //         // Required uuid / UuidsType virtual columns with an inert passthroughAdapter.
    //         const uuidRef  = '0a8f9c1e-1111-4222-8333-444455556666'
    //         const uuidSign = '11111111-2222-4333-8444-555566667777'
    //         class VVReqAdapterUuidSampler extends Values<DBConnection, 'vvReqAdapterUuidSampler'> {
    //             n        = this.column('int')
    //             vref     = this.virtualColumnFromFragment('uuid', (f) => f.sql`${ctx.conn.const(uuidRef, 'uuid')}`, passthroughAdapter)
    //             vsigning = this.virtualColumnFromFragment(SigningKeyType, (f) => f.sql`${ctx.conn.const(uuidSign, SigningKeyType)}`, passthroughAdapter)
    //         }
    //         ctx.mockNext([{ n: 7, vref: uuidRef, vsigning: uuidSign }])
    //         const v = Values.create(VVReqAdapterUuidSampler, 'vvReqAdapterUuidSampler', [{ n: 7 }])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ n: v.n, vref: v.vref, vsigning: v.vsigning })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with vvReqAdapterUuidSampler(\`n\`) as (values (?)) select \`n\` as \`n\`, ? as vref, ? as vsigning from vvReqAdapterUuidSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             7,
    //             "0a8f9c1e-1111-4222-8333-444455556666",
    //             "11111111-2222-4333-8444-555566667777",
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ n: number; vref: string; vsigning: string }>>>()
    //         expect(rows.map((r) => ({ n: r.n, vref: r.vref.toLowerCase(), vsigning: r.vsigning.toLowerCase() })))
    //             .toEqual([{ n: 7, vref: uuidRef, vsigning: uuidSign }])
    //     })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-optional-virtual-column-from-fragment-per-kind-with-passthrough-adapter', async () => {
    //         // The optional virtual-column trailing-adapter arm per kind (mirror of the
    //         // no-adapter optional-virtual test with an inert passthroughAdapter).
    //         class VVOptAdapterSampler extends Values<DBConnection, 'vvOptAdapterSampler'> {
    //             n      = this.column('int')
    //             vint   = this.optionalVirtualColumnFromFragment('int', (f) => f.sql`${ctx.conn.optionalConst(42, 'int')}`, passthroughAdapter)
    //             vbig   = this.optionalVirtualColumnFromFragment('bigint', (f) => f.sql`${ctx.conn.optionalConst(100n, 'bigint')}`, passthroughAdapter)
    //             vcents = this.optionalVirtualColumnFromFragment(CentsType, (f) => f.sql`${ctx.conn.optionalConst(12, CentsType)}`, passthroughAdapter)
    //             vmoney = this.optionalVirtualColumnFromFragment(MoneyType, (f) => f.sql`${ctx.conn.optionalConst(3.5, MoneyType)}`, passthroughAdapter)
    //             vver   = this.optionalVirtualColumnFromFragment(SemverType, (f) => f.sql`${ctx.conn.optionalConst('1.2.0', SemverType)}`, passthroughAdapter)
    //             vchan  = this.optionalVirtualColumnFromFragment(ReleaseChannelType, (f) => f.sql`${ctx.conn.optionalConst('stable', ReleaseChannelType)}`, passthroughAdapter)
    //             vact   = this.optionalVirtualColumnFromFragment(EnumType.of<WorklogActivity, 'WorklogActivity'>('WorklogActivity'), (f) => f.sql`${ctx.conn.optionalConst('coding', EnumType.of<WorklogActivity, 'WorklogActivity'>('WorklogActivity'))}`, passthroughAdapter)
    //         }
    //         const expected = [{ n: 7, vint: 42, vbig: 100n, vcents: 12, vmoney: 3.5, vver: '1.2.0', vchan: 'stable' as ReleaseChannel, vact: 'coding' as WorklogActivity }]
    //         ctx.mockNext(expected)
    //         const v = Values.create(VVOptAdapterSampler, 'vvOptAdapterSampler', [{ n: 7 }])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ n: v.n, vint: v.vint, vbig: v.vbig, vcents: v.vcents, vmoney: v.vmoney, vver: v.vver, vchan: v.vchan, vact: v.vact })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with vvOptAdapterSampler(\`n\`) as (values (?)) select \`n\` as \`n\`, ? as vint, ? as vbig, ? as vcents, ? as vmoney, ? as vver, ? as vchan, ? as vact from vvOptAdapterSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             7,
    //             42,
    //             100n,
    //             12,
    //             3.5,
    //             "1.2.0",
    //             "stable",
    //             "coding",
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ n: number; vint?: number; vbig?: bigint; vcents?: number; vmoney?: number; vver?: string; vchan?: ReleaseChannel; vact?: WorklogActivity }>>>()
    //         expect(rows).toEqual(expected)
    //     })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-optional-virtual-uuid-and-own-uuid-column-from-fragment-with-passthrough-adapter', async () => {
    //         // Optional uuid / UuidsType virtual columns with an inert passthroughAdapter.
    //         const uuidRef  = '0a8f9c1e-1111-4222-8333-444455556666'
    //         const uuidSign = '11111111-2222-4333-8444-555566667777'
    //         class VVOptAdapterUuidSampler extends Values<DBConnection, 'vvOptAdapterUuidSampler'> {
    //             n        = this.column('int')
    //             vref     = this.optionalVirtualColumnFromFragment('uuid', (f) => f.sql`${ctx.conn.optionalConst(uuidRef, 'uuid')}`, passthroughAdapter)
    //             vsigning = this.optionalVirtualColumnFromFragment(SigningKeyType, (f) => f.sql`${ctx.conn.optionalConst(uuidSign, SigningKeyType)}`, passthroughAdapter)
    //         }
    //         ctx.mockNext([{ n: 7, vref: uuidRef, vsigning: uuidSign }])
    //         const v = Values.create(VVOptAdapterUuidSampler, 'vvOptAdapterUuidSampler', [{ n: 7 }])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ n: v.n, vref: v.vref, vsigning: v.vsigning })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with vvOptAdapterUuidSampler(\`n\`) as (values (?)) select \`n\` as \`n\`, ? as vref, ? as vsigning from vvOptAdapterUuidSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             7,
    //             "0a8f9c1e-1111-4222-8333-444455556666",
    //             "11111111-2222-4333-8444-555566667777",
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ n: number; vref?: string; vsigning?: string }>>>()
    //         expect(rows.map((r) => ({ n: r.n, vref: r.vref?.toLowerCase(), vsigning: r.vsigning?.toLowerCase() })))
    //             .toEqual([{ n: 7, vref: uuidRef, vsigning: uuidSign }])
    //     })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    //     test('values-tuple-optional-virtual-temporal-column-from-fragment-with-passthrough-adapter-via-null-value', async () => {
    //         // Optional virtual temporal columns with an inert passthroughAdapter, each
    //         // supplied null (Date round-trip caveat as above); reads back absent.
    //         class VVTemporalAdapterSampler extends Values<DBConnection, 'vvTemporalAdapterSampler'> {
    //             n   = this.column('int')
    //             vd  = this.optionalVirtualColumnFromFragment('localDate', (f) => f.sql`${ctx.conn.optionalConst(null, 'localDate')}`, passthroughAdapter)
    //             vt  = this.optionalVirtualColumnFromFragment('localTime', (f) => f.sql`${ctx.conn.optionalConst(null, 'localTime')}`, passthroughAdapter)
    //             vts = this.optionalVirtualColumnFromFragment('localDateTime', (f) => f.sql`${ctx.conn.optionalConst(null, 'localDateTime')}`, passthroughAdapter)
    //         }
    //         ctx.mockNext([{ n: 7, vd: null, vt: null, vts: null }])
    //         const v = Values.create(VVTemporalAdapterSampler, 'vvTemporalAdapterSampler', [{ n: 7 }])
    //         const rows = await ctx.conn.selectFrom(v)
    //             .select({ n: v.n, vd: v.vd, vt: v.vt, vts: v.vts })
    //             .executeSelectMany()
    //         expect(ctx.lastSql).toMatchInlineSnapshot(`"with vvTemporalAdapterSampler(\`n\`) as (values (?)) select \`n\` as \`n\`, ? as vd, ? as vt, ? as vts from vvTemporalAdapterSampler"`)
    //         expect(ctx.lastParams).toMatchInlineSnapshot(`
    //           [
    //             7,
    //             null,
    //             null,
    //             null,
    //           ]
    //         `)
    //         assertType<Exact<typeof rows, Array<{ n: number; vd?: Date; vt?: Date; vts?: Date }>>>()
    //         expect(rows).toEqual([{ n: 7 }])
    //     })
    test('values-tuple-required-cell-is-a-no-table-value-source-expression', async () => {
        // A VALUES row CELL may itself be a no-table-required ValueSource, not
        // only a literal. Here the required `id` cell is `const(40)` plus a typed
        // literal `2` (an inline int fragment), so the tuple carries the ARITHMETIC
        // expression `$1 + 2` instead of a single bound literal; it evaluates to 42
        // on the DB. The typed operand gives the engine the operand type it needs
        // (a bound `$1 + $2` would be an ambiguous `unknown + unknown` on some
        // engines). Consumed via a plain `selectFrom(values)`, not via insert.
        class VExprSampler extends Values<DBConnection, 'exprSampler'> {
            id = this.column('int')
        }
        const expected = [{ id: 42 }]
        ctx.mockNext(expected)
        const v = Values.create(VExprSampler, 'exprSampler', [{ id: ctx.conn.const(40, 'int').add(ctx.conn.fragmentWithType('int', 'required').sql`2`) }])
        const rows = await ctx.conn.selectFrom(v).select({ id: v.id }).executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"with exprSampler(id) as (values (? + (2))) select id as id from exprSampler"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            40,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('values-tuple-optional-cell-is-a-no-table-value-source-expression', async () => {
        // An OPTIONAL `id` column whose cell is a no-table-required ValueSource
        // (`const(40)` plus a typed literal `2`). The
        // optional slot still accepts the value-source arm; the tuple carries the
        // arithmetic expression `$1 + 2` and the present value reads back through the
        // optional leaf (42). Projected object is all-optional (`?: number`).
        class VOptExprSampler extends Values<DBConnection, 'optExprSampler'> {
            id = this.optionalColumn('int')
        }
        ctx.mockNext([{ id: 42 }])
        const v = Values.create(VOptExprSampler, 'optExprSampler', [{ id: ctx.conn.const(40, 'int').add(ctx.conn.fragmentWithType('int', 'required').sql`2`) }])
        const rows = await ctx.conn.selectFrom(v).select({ id: v.id }).executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"with optExprSampler(id) as (values (? + (2))) select id as id from optExprSampler"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            40,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id?: number }>>>()
        expect(rows).toEqual([{ id: 42 }])
    })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — MariaDB discards the parameter values inside a VALUES (...) table constructor of a server-side prepared statement (MDEV-33477), and Bun SQL always sends a prepared statement; runs on the mariadb connector.
    /*
    test('values-own-comparable-bigint-compared-with-int-column', async () => {
        // A VALUES column of a ComparableType type ('NumericId') whose value the
        // connection sends as a JS bigint, joined with the integer id of the
        // organization table. The pg binding gives the bigint its int8 cast inside
        // the tuple, so the join compares integer with int8. Rows ('2', 'Globex
        // renamed') and ('1', 'Acme renamed') match organizations 2 and 1.
        const connection = ctx.withConnection(NumericIdConnection)
        const v = Values.create(VOrganizationRename, 'organizationRename', [
            { id: '2', newName: 'Globex renamed' },
            { id: '1', newName: 'Acme renamed' },
        ])
        ctx.mockNext([
            { id: 1, name: 'Acme Corp', newName: 'Acme renamed' },
            { id: 2, name: 'Globex Ltd', newName: 'Globex renamed' },
        ])
        const rows = await connection.selectFrom(tNumericIdOrganization)
            .innerJoin(v).on(v.id.equals(tNumericIdOrganization.id))
            .select({ id: tNumericIdOrganization.id, name: tNumericIdOrganization.name, newName: v.newName })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"with organizationRename(id, newName) as (values (?, ?), (?, ?)) select organization.id as id, organization.name as name, organizationRename.newName as newName from organization inner join organizationRename on organizationRename.id = organization.id order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2n,
            "Globex renamed",
            1n,
            "Acme renamed",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: string; name: string; newName: string }>>>()
        expect(rows).toEqual([
            { id: '1', name: 'Acme Corp', newName: 'Acme renamed' },
            { id: '2', name: 'Globex Ltd', newName: 'Globex renamed' },
        ])
    })
    */

    // Tests referencing these are commented out above with NOT-SUPPORTED
    // markers; keep the bindings referenced so noUnusedLocals stays green.
    void VBrandedSampler
    void VKindSampler
    void VScaledSampler
    void bracketAdapter
    void passthroughAdapter
    void plusOffsetAdapter
})

void function (_releaseTag: ReleaseTag) {}

// Tests referencing these are commented out above with NOT-SUPPORTED
// markers; keep the bindings referenced so noUnusedLocals stays green.
void NumericIdConnection
void tNumericIdOrganization
void VOrganizationRename
