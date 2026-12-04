// Per-connection coverage of `OracleConnection.uuidStrategy`. Oracle has
// three strategies; the shared test connection uses the library default
// `'built-in'` (exercised by the regular uuid tests, which emit
// `raw_to_uuid(uuid_to_raw(...))`). This file pins the two NON-default
// branches:
//
//   - `'string'`: uuids are plain TEXT — `_asString` and the param/column
//     hooks return the underlying SQL unchanged (no `raw_to_uuid` /
//     `uuid_to_raw` wrapping).
//   - `'custom-functions'`: the same RAW(16), through the functions of the
//     library `tsq_uuid_to_raw` / `tsq_raw_to_uuid`, which take any version of
//     uuid: a version 7 uuid, which Oracle's own `uuid_to_raw` rejects, goes
//     there and back.
//
// `ctx.withUuidStrategy(...)` returns a `DBConnection` whose `uuidStrategy`
// is pinned to the requested value while sharing `ctx.conn`'s underlying
// `CaptureInterceptor` and driver. Tests use a uuid CONST through
// `.asString()` (not a stored column, which is RAW(16) under the default
// strategy and would not round-trip under `'string'`), so they stay
// universally executable.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { ctx } from './setup.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { DBConnection } from '../../domain/connection.js'
import { Table } from '../../../../../src/exports/v2/index.js'

// A v4 uuid: Oracle 23ai's native `uuid_to_raw` (used by the `'built-in'`
// and `'custom-functions'` strategies) accepts only RFC 4122 version-4
// uuids and raises ORA-62432 on other versions, so the value must be v4 to
// round-trip through the `custom-functions` path exercised below.
const UUID_VALUE = '123e4567-e89b-42d3-a456-426614174000'

// The title of the issues, a text column, declared as a uuid: a uuid stored as text
const tIssueTitleAsUuid = new class TIssueTitleAsUuid extends Table<DBConnection, 'TIssueTitleAsUuid'> {
    id  = this.primaryKey('id', 'int')
    ref = this.column('title', 'uuid')
    constructor() {
        super('issue')
    }
}()
const UPPER_UUID = 'C733575E-B5BA-400C-8803-3D3D4BBCD52F'
const LOWER_UUID = 'c733575e-b5ba-400c-8803-3d3d4bbcd52f'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => { ctx.reset() })

    test('uuid-strategy: string is plain text for asString', async () => {
        const conn = ctx.withUuidStrategy('string')
        ctx.mockNext(UUID_VALUE)
        await conn.selectFromNoTable()
            .selectOneColumn(conn.const(UUID_VALUE, 'uuid').asString())
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select :0 as "result" from dual"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "123e4567-e89b-42d3-a456-426614174000",
          ]
        `)
    })

    test('uuid-strategy: custom-functions wraps asString in the functions of the library', async () => {
        const conn = ctx.withUuidStrategy('custom-functions')
        const v7 = '018f3a2b-7c4d-7e5f-8a6b-1c2d3e4f5a6b'
        ctx.mockNext(v7)
        const read = await conn.selectFromNoTable()
            .selectOneColumn(conn.const(v7, 'uuid').asString())
            .executeSelectOne()
        expect(read).toBe(v7)
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select tsq_raw_to_uuid(tsq_uuid_to_raw(:0)) as "result" from dual"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "018f3a2b-7c4d-7e5f-8a6b-1c2d3e4f5a6b",
          ]
        `)
    })

    test('uuid-strategy: string writes and reads a uuid in lower case', async () => {
        // The uuid sent in upper case is stored in lower case, and the equality
        // with the upper-case text finds it: the parameter is sent in lower case
        const conn = ctx.withUuidStrategy('string')
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await conn.update(tIssueTitleAsUuid)
                .set({ ref: UPPER_UUID })
                .where(tIssueTitleAsUuid.id.equals(1))
                .executeUpdate()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"update issue set title = :0 where id = :1"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "c733575e-b5ba-400c-8803-3d3d4bbcd52f",
                1,
              ]
            `)

            ctx.mockNext({ ref: LOWER_UUID, stored: LOWER_UUID })
            const row = await conn.selectFrom(tIssueTitleAsUuid)
                .where(tIssueTitleAsUuid.ref.equals(UPPER_UUID))
                .select({ ref: tIssueTitleAsUuid.ref, stored: tIssueTitleAsUuid.ref.asString() })
                .executeSelectNoneOrOne()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"select title as "ref", title as "stored" from issue where title = :0"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "c733575e-b5ba-400c-8803-3d3d4bbcd52f",
              ]
            `)
            assertType<Exact<typeof row, { ref: string; stored: string } | null>>()
            expect(row).toEqual({ ref: LOWER_UUID, stored: LOWER_UUID })
        })
    })

    test('uuid-strategy: string as sent keeps the case of a uuid', async () => {
        // The uuid is stored as it was sent, in upper case, and read so
        const conn = ctx.withUuidStrategy('string as sent')
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await conn.update(tIssueTitleAsUuid)
                .set({ ref: UPPER_UUID })
                .where(tIssueTitleAsUuid.id.equals(1))
                .executeUpdate()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"update issue set title = :0 where id = :1"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "C733575E-B5BA-400C-8803-3D3D4BBCD52F",
                1,
              ]
            `)

            ctx.mockNext(UPPER_UUID)
            const ref = await conn.selectFrom(tIssueTitleAsUuid)
                .where(tIssueTitleAsUuid.id.equals(1))
                .selectOneColumn(tIssueTitleAsUuid.ref)
                .executeSelectOne()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"select title as "result" from issue where id = :0"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<Exact<typeof ref, string>>()
            expect(ref).toEqual(UPPER_UUID)
        })
    })

    test('uuid-strategy: string as sent finds a uuid in another case with the insensitive operators', async () => {
        // The uuid is stored as it was sent, in upper case: equals with its lower case doesn't find it, the insensitive
        // operators do
        const conn = ctx.withUuidStrategy('string as sent')
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await conn.update(tIssueTitleAsUuid)
                .set({ ref: UPPER_UUID })
                .where(tIssueTitleAsUuid.id.equals(1))
                .executeUpdate()

            ctx.mockNext([])
            const byEquals = await conn.selectFrom(tIssueTitleAsUuid)
                .where(tIssueTitleAsUuid.ref.equals(LOWER_UUID))
                .selectOneColumn(tIssueTitleAsUuid.id)
                .executeSelectMany()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as "result" from issue where title = :0"`)
            expect(byEquals).toEqual([])

            ctx.mockNext([1])
            const byEqualsInsensitive = await conn.selectFrom(tIssueTitleAsUuid)
                .where(tIssueTitleAsUuid.ref.equalsInsensitive(LOWER_UUID))
                .selectOneColumn(tIssueTitleAsUuid.id)
                .executeSelectMany()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as "result" from issue where lower(title) = lower(:0)"`)
            expect(byEqualsInsensitive).toEqual([1])

            ctx.mockNext([1])
            const byStartsWithInsensitive = await conn.selectFrom(tIssueTitleAsUuid)
                .where(tIssueTitleAsUuid.ref.startsWithInsensitive(LOWER_UUID.slice(0, 8)))
                .selectOneColumn(tIssueTitleAsUuid.id)
                .executeSelectMany()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as "result" from issue where lower(title) like lower(:0 || '%') escape '\\'"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "c733575e",
              ]
            `)
            expect(byStartsWithInsensitive).toEqual([1])
        })
    })
})
