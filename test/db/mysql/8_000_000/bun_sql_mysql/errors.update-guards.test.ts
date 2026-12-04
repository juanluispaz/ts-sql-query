// Negative-path coverage of UpdateQueryBuilder shape guards, the
// counterpart to errors.insert-guards.test.ts (which exercises the
// InsertQueryBuilder copy of the same machinery).
//
//   - `INVALID_SHAPE_OVERRIDE` when `extendShape` re-declares a key the
//     shape already maps. The existing update docs/tests only ADD new
//     keys via `extendShape`, never collide with an existing one, so
// the guard at is otherwise unverified.
//
// The reason is surfaced by `UpdateQueryBuilder` (not
// the dialect SqlBuilder), so the behaviour is identical on every
// dialect and this file is byte-identical across every cell. No SQL
// snapshots: the guard throws while configuring the builder, before any
// query is emitted.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { TsSqlError } from '../../../../../src/exports/v2/index.js'
import { tProject } from '../../domain/connection.js'
import { ctx } from './setup.js'

function reasonOf(e: unknown): string | undefined {
    if (e instanceof TsSqlError) return e.errorReason.reason
    return undefined
}

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => { ctx.reset() })

    test('update-guards/extend-shape-override-throws-invalid-shape-override', () => {
        let caught: unknown
        try {
            // `as any`: after `set(...)` the builder narrows `extendShape`
            // away on some dialects; the runtime override guard is what
            // we are exercising, so reach it dynamically — mirrors the
            // insert twin in errors.insert-guards.test.ts.
            const builder = ctx.conn.update(tProject)
                .shapedAs({ name: 'name' }).set({ name: 'x' }) as any
            builder.extendShape({ name: 'slug' })
        } catch (e) { caught = e }
        expect(reasonOf(caught)).toBe('INVALID_SHAPE_OVERRIDE')
    })

    test('update-guards/extend-shape-column-valued-override-throws-invalid-shape-override', () => {
        // The same guard, but the property being re-declared maps to a COLUMN
        // OBJECT rather than to a column name. An `UpdateShape` value is either a
        // name or a column, so both halves of the guard have to test the value
        // ALREADY in the shape; testing the incoming one instead lets this
        // collision through silently — the exact case the error exists to prevent.
        let caught: unknown
        try {
            const builder = ctx.conn.update(tProject)
                .shapedAs({ name: tProject.name }).set({ name: 'x' }) as any
            builder.extendShape({ name: 'slug' })
        } catch (e) { caught = e }
        expect(reasonOf(caught)).toBe('INVALID_SHAPE_OVERRIDE')
    })

    test('update-guards/no-sets-with-min-throws-minimum-rows', async () => {
        // The empty-`dynamicSet()` short-circuit runs the min/max guard against the
        // resulting count of 0: `executeUpdate(1)` with no columns set reaches its
        // guard with count 0 < min 1, so it rejects with MINIMUM_ROWS_NOT_REACHED
        // instead of resolving 0. No SQL is dispatched.
        let caught: unknown
        try {
            await ctx.conn.update(tProject).dynamicSet()
                .where(tProject.id.equals(1)).executeUpdate(1)
        } catch (e) { caught = e }
        expect(reasonOf(caught)).toBe('MINIMUM_ROWS_NOT_REACHED')
    })

    // MySQL has no UPDATE ... RETURNING, so `.returning({...})` is typed `never`
    // on the update builder and the returning-many execute-shape is off the typed
    // surface. Kept here commented for symmetry with the other dialects.
    // NOT-APPLICABLE: MySQL has no UPDATE ... RETURNING
    /*
    test('update-guards/no-sets-returning-many-with-min-throws-minimum-rows', async () => {
        // Same for the returning-many shape: `executeUpdateMany(1)` on an empty
        // `dynamicSet()` reaches its guard with count 0 < min 1, so it rejects with
        // MINIMUM_ROWS_NOT_REACHED instead of resolving `[]`. No SQL is dispatched.
        let caught: unknown
        try {
            await ctx.conn.update(tProject).dynamicSet()
                .where(tProject.id.equals(1))
                .returning({ id: tProject.id }).executeUpdateMany(1)
        } catch (e) { caught = e }
        expect(reasonOf(caught)).toBe('MINIMUM_ROWS_NOT_REACHED')
    })
    */

    test('update-where-on-the-same-query-gives-independent-queries', () => {
        // A query is immutable: where(...) and set(...) return a new query and leave the one they are called on as it
        // was. Two wheres on the same starting query give two queries, each with the condition of the start and its
        // own, joined with and; the starting query keeps only its condition.
        const base = ctx.conn.update(tProject).set({ name: 'x' }).where(tProject.organizationId.equals(1))
        const first = base.where(tProject.id.equals(1))
        const second = base.set({ slug: 'y' }).where(tProject.id.equals(2))
        expect(base.query()).toMatchInlineSnapshot(`"update project set name = ? where organization_id = ?"`)
        expect([...base.params()]).toMatchInlineSnapshot(`
          [
            "x",
            1,
          ]
        `)
        expect(first.query()).toMatchInlineSnapshot(`"update project set name = ? where organization_id = ? and id = ?"`)
        expect([...first.params()]).toMatchInlineSnapshot(`
          [
            "x",
            1,
            1,
          ]
        `)
        expect(second.query()).toMatchInlineSnapshot(`"update project set name = ?, slug = ? where organization_id = ? and id = ?"`)
        expect([...second.params()]).toMatchInlineSnapshot(`
          [
            "x",
            "y",
            1,
            2,
          ]
        `)
    })
})
