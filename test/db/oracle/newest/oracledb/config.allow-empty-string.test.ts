// Per-connection coverage of AbstractConnection's `allowEmptyString` flag.
//
// The flag defaults to `false`, in which arm an empty string is treated as
// "no value" by three guards: `transformValueToDB` collapses `'' -> null`
// while building a param, `transformValueFromDB` collapses `'' -> null`
// while reading a column, and the SqlBuilder's `_isValue` guard (behind
// `setIfValue`) treats `''` as absent so the entry is dropped. This file
// covers the `true` arm, where all three guards step aside and `''` is sent,
// stored and read back verbatim.
//
// A subclass of `DBConnection` flips the protected flag while sharing
// `ctx.conn`'s underlying CaptureInterceptor, so the emitted SQL is
// captured in `ctx.lastSql` and runs against the real engine.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tOrganization, tIssue } from '../../domain/connection.js'
import { ctx } from './setup.js'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => { ctx.reset() })

    // NOT-SUPPORTED: see ENGINE_SUPPORT.md — Oracle stores an empty string as NULL, so the empty string can't round-trip (ORA-01400 on the NOT NULL plan column).
    /*
    test('allow-empty-string: setIfValue keeps an empty string and round-trips it verbatim', async () => {
        // With the flag on, `setIfValue({ plan: '' })` is NOT dropped: `''`
        // counts as a value, so `plan` is emitted in the INSERT with the
        // empty string sent verbatim as a param (not collapsed to null).
        // Reading the column back returns `''` rather than null.
        const conn = ctx.withAllowEmptyString()
        await ctx.withRollback(async () => {
            ctx.mockNext(42)
            const id = await conn.insertInto(tOrganization)
                .set({ name: 'Initech', plan: 'free' })
                .setIfValue({ plan: '' })
                .returningLastInsertedId()
                .executeInsert()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"insert into "organization" (name, "plan") values (:0, :1) returning id into :2"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "Initech",
                "",
                {
                  "dir": 3003,
                },
              ]
            `)
            assertType<Exact<typeof id, number>>()

            ctx.mockNext({ plan: '' })
            const row = await conn.selectFrom(tOrganization)
                .where(tOrganization.id.equals(id))
                .select({ plan: tOrganization.plan })
                .executeSelectOne()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"select "plan" as "plan" from "organization" where id = :0"`)
            assertType<Exact<typeof row, { plan: string }>>()
            expect(row).toEqual({ plan: '' })
        })
    })
    */

    test('allow-empty-string: default connection drops the empty string (contrast)', async () => {
        // Same INSERT through the default `ctx.conn` (flag `false`):
        // `setIfValue({ plan: '' })` is treated as no value, so the override
        // is dropped and the original `plan: 'free'` survives.
        await ctx.withRollback(async () => {
            ctx.mockNext(42)
            const id = await ctx.conn.insertInto(tOrganization)
                .set({ name: 'Initech', plan: 'free' })
                .setIfValue({ plan: '' })
                .returningLastInsertedId()
                .executeInsert()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"insert into "organization" (name, "plan") values (:0, :1) returning id into :2"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "Initech",
                "free",
                {
                  "dir": 3003,
                },
              ]
            `)
            assertType<Exact<typeof id, number>>()
        })
    })

    test('allow-empty-string: default connection compares an empty text as null', async () => {
        // Without the flag an empty text is sent as null, so comparing with it is comparing with null:
        // issue 1 has no body (null), issue 2 has one
        const expected = [
            { id: 1, isEmpty: true, isNotEmpty: false, emptyIs: true, emptyIsNull: true, emptyIsNotNull: false },
            { id: 2, isEmpty: false, isNotEmpty: true, emptyIs: false, emptyIsNull: true, emptyIsNotNull: false },
        ]
        ctx.mockNext(expected)
        const empty = ctx.conn.const('', 'string')
        const result = await ctx.conn.selectFrom(tIssue)
            .where(tIssue.id.in([1, 2]))
            .select({
                id: tIssue.id,
                isEmpty: tIssue.body.is(''),
                isNotEmpty: tIssue.body.isNot(empty),
                emptyIs: empty.is(tIssue.body),
                emptyIsNull: empty.isNull(),
                emptyIsNotNull: empty.isNotNull(),
            })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as "id", case when decode("body", :0, 1, 0 ) = 1 then 1 else 0 end as "isEmpty", case when decode("body", :1, 1, 0 ) = 0 then 1 else 0 end as "isNotEmpty", case when decode(:2, "body", 1, 0 ) = 1 then 1 else 0 end as "emptyIs", case when (1=1) then 1 else 0 end as "emptyIsNull", case when (0=1) then 1 else 0 end as "emptyIsNotNull" from issue where id in (:3, :4) order by "id""`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            null,
            null,
            null,
            1,
            2,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; isEmpty: boolean; isNotEmpty: boolean; emptyIs: boolean; emptyIsNull: boolean; emptyIsNotNull: boolean }>>>()
        expect(result).toEqual(expected)
    })

    test('allow-empty-string: an empty text is a value in a comparison', async () => {
        // With the flag an empty text is sent as it is, but Oracle reads an empty text as null: issue 1 has no body
        // (null), issue 2 has one
        const conn = ctx.withAllowEmptyString()
        const expected = [
            { id: 1, isEmpty: true, isNotEmpty: false, emptyIsNull: true, emptyIsNotNull: false },
            { id: 2, isEmpty: false, isNotEmpty: true, emptyIsNull: true, emptyIsNotNull: false },
        ]
        ctx.mockNext(expected)
        const empty = conn.const('', 'string')
        const result = await conn.selectFrom(tIssue)
            .where(tIssue.id.in([1, 2]))
            .select({
                id: tIssue.id,
                isEmpty: tIssue.body.is(''),
                isNotEmpty: tIssue.body.isNot(empty),
                emptyIsNull: empty.isNull(),
                emptyIsNotNull: empty.isNotNull(),
            })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as "id", case when decode("body", :0, 1, 0 ) = 1 then 1 else 0 end as "isEmpty", case when decode("body", :1, 1, 0 ) = 0 then 1 else 0 end as "isNotEmpty", case when (1=1) then 1 else 0 end as "emptyIsNull", case when (0=1) then 1 else 0 end as "emptyIsNotNull" from issue where id in (:2, :3) order by "id""`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "",
            "",
            1,
            2,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; isEmpty: boolean; isNotEmpty: boolean; emptyIsNull: boolean; emptyIsNotNull: boolean }>>>()
        expect(result).toEqual(expected)
    })
})
