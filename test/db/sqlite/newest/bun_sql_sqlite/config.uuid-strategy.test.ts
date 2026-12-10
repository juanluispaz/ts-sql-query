// Per-connection coverage of `SqliteConnection.uuidStrategy`. The two
// supported strategies branch the dialect's emitter for the UUID
// surface in:
//
//   - `'uuid-extension'` (the library default for SqliteConnection;
//     the shared test connection overrides the default to `'string'` —
//     see test/db/sqlite/domain/connection.ts): assumes the SQLite `uuid_blob` /
//     `uuid_str` functions are loaded. Inputs are wrapped with
//     `uuid_blob(?)` in the parameter, outputs at the outermost query
//     get a `uuid_str(...)` wrapper in the value of a column, and
//     `.asString()` on a uuid column / value source emits
//     `uuid_str(...)` via `asString()`.
//   - `'string'`: inputs and outputs are plain TEXT — every dialect
//     hook returns the underlying SQL unchanged.
//
// `ctx.withUuidStrategy(...)` returns a `DBConnection` whose
// `uuidStrategy` is pinned to the requested value while sharing
// `ctx.conn`'s underlying `CaptureInterceptor` and driver.
//
// The `'string'` branch tests emit a plain `select $1 as result` —
// universally executable, so they run end-to-end in mock and real-DB
// mode. The `'uuid-extension'` branch tests emit
// `uuid_str(uuid_blob(?))`, which requires the SQLite `uuid` extension
// functions. Bun SQL's sqlite adapter exposes neither a
// user-defined-function API nor the bun:sqlite `Database` it opens, so they
// can't be registered here. This connector therefore keeps the `'uuid-extension'` tests mock-only (via
// `ctx.mockOnlyConnection()`), per
// [DESIGN.md §1 #18](../../../../DESIGN.md#1-principles): there the
// assertion of interest is the SqlBuilder shape, not engine execution.
// The connectors that DO register the functions (better-sqlite3,
// bun:sqlite, node:sqlite, sqlite-wasm-OO1 — see test/db/sqlite/runners.ts) run the
// `'uuid-extension'` path end-to-end.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { ctx } from './setup.js'
import { tIssue, tProject, DBConnection } from '../../domain/connection.js'
import { Table } from '#ts-sql-query'

const UUID_VALUE = '123e4567-e89b-12d3-a456-426614174000'

// The title of the issues, a text column, declared as a uuid: a uuid stored as text
const tIssueTitleAsUuid = new (class TIssueTitleAsUuid extends Table<DBConnection, 'TIssueTitleAsUuid'> {
    id = this.primaryKey('id', 'int')
    ref = this.column('title', 'uuid')
    constructor() {
        super('issue')
    }
})()
const UPPER_UUID = 'C733575E-B5BA-400C-8803-3D3D4BBCD52F'
const LOWER_UUID = 'c733575e-b5ba-400c-8803-3d3d4bbcd52f'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('uuid-strategy: string is no-op for asString', async () => {
        // `'string'` strategy renders `.asString()` as the underlying
        // bind expression — `select ? as result`, valid on every
        // sqlite connector, so the test runs end-to-end.
        const conn = ctx.withUuidStrategy('string')
        ctx.mockNext(UUID_VALUE)
        await conn.selectFromNoTable().selectOneColumn(conn.const(UUID_VALUE, 'uuid').asString()).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 as result"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "123e4567-e89b-12d3-a456-426614174000",
          ]
        `)
    })

    // NOT-APPLICABLE: Bun SQL's sqlite adapter exposes neither a user-defined-function API nor its bun:sqlite `Database`, so the `uuid_str` / `uuid_blob` extension functions can't be registered. Kept mock-only here so the SqlBuilder shape is still asserted; the connectors that register the functions run the `'uuid-extension'` path end-to-end.
    test('uuid-strategy: uuid-extension wraps asString in uuid_str', async () => {
        ctx.mockOnlyConnection()
        const conn = ctx.withUuidStrategy('uuid-extension')
        ctx.mockNext(UUID_VALUE)
        await conn.selectFromNoTable().selectOneColumn(conn.const(UUID_VALUE, 'uuid').asString()).executeSelectOne()
        // `asString()` wraps with uuid_str; the parameter also wraps the
        // bound literal with uuid_blob so the round-trip through the
        // ext-UUID storage stays consistent.
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select uuid_str(uuid_blob(?1)) as result"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "123e4567-e89b-12d3-a456-426614174000",
          ]
        `)
    })

    // NOT-APPLICABLE: Bun SQL's sqlite adapter exposes neither a user-defined-function API nor its bun:sqlite `Database`, so the `uuid_str` / `uuid_blob` extension functions can't be registered. Kept mock-only here so the SqlBuilder shape is still asserted; the connectors that register the functions run the `'uuid-extension'` path end-to-end.
    test('uuid-strategy: outermost-column projection wraps uuid value with uuid_str on uuid-extension', async () => {
        // the value of a column adds a `uuid_str(...)` wrapper at the
        // outermost query for any uuid value source when strategy is
        // `'uuid-extension'`.
        ctx.mockOnlyConnection()
        const conn = ctx.withUuidStrategy('uuid-extension')
        ctx.mockNext(UUID_VALUE)
        await conn.selectFromNoTable().selectOneColumn(conn.const(UUID_VALUE, 'uuid')).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select uuid_str(uuid_blob(?1)) as result"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "123e4567-e89b-12d3-a456-426614174000",
          ]
        `)
    })

    // NOT-APPLICABLE: Bun SQL's sqlite adapter exposes neither a user-defined-function API nor its bun:sqlite `Database`, so the `uuid_str` / `uuid_blob` extension functions can't be registered. Kept mock-only here so the SqlBuilder shape is still asserted; the connectors that register the functions run the `'uuid-extension'` path end-to-end.
    test('uuid-strategy: executeFunction returning a uuid reads it with uuid_str on uuid-extension', async () => {
        // The function returns the uuid as it is stored (a blob); executeFunction reads it
        // as a column of a select is read, with `uuid_str(...)` around the call.
        ctx.mockOnlyConnection()
        const conn = ctx.withUuidStrategy('uuid-extension')
        ctx.mockNext(UUID_VALUE)
        const value = await conn.uuidAsBlob(UUID_VALUE)
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select uuid_str(uuid_blob(?1))"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "123e4567-e89b-12d3-a456-426614174000",
          ]
        `)
        assertType<Exact<typeof value, string>>()
        expect(value).toBe(UUID_VALUE)
    })

    test('uuid-strategy: outermost-column projection on string strategy emits raw bind', async () => {
        // Mirror of the first test on the `'string'` strategy: every
        // UUID hook returns the underlying SQL unchanged. The bind is
        // the raw string parameter — no `uuid_blob` / `uuid_str`
        // decoration — valid on every sqlite connector.
        const conn = ctx.withUuidStrategy('string')
        ctx.mockNext(UUID_VALUE)
        await conn.selectFromNoTable().selectOneColumn(conn.const(UUID_VALUE, 'uuid')).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 as result"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "123e4567-e89b-12d3-a456-426614174000",
          ]
        `)
    })

    // NOT-APPLICABLE: Bun SQL's sqlite adapter exposes neither a user-defined-function API nor its bun:sqlite `Database`, so the `uuid_str` / `uuid_blob` extension functions can't be registered. Kept mock-only here so the SqlBuilder shape is still asserted; the connectors that register the functions run the `'uuid-extension'` path end-to-end.
    test('uuid-strategy: uuid-extension renders aggregated uuids with uuid_str', async () => {
        ctx.mockOnlyConnection()
        const conn = ctx.withUuidStrategy('uuid-extension')
        const issueRef = conn.fragmentWithType('uuid', 'required').sql`uuid_blob(${tIssue.externalRef})`
        ctx.mockNext({
            id: 1,
            refs: ['0a8f9c1e-1111-4222-8333-444455556666', '7b3e9d20-2222-4c55-9b66-dddd00009999'],
            issues: [
                { ref: '0a8f9c1e-1111-4222-8333-444455556666', title: 'Update hero copy' },
                { ref: '7b3e9d20-2222-4c55-9b66-dddd00009999', title: 'Redesign navbar' },
            ],
        })
        const row = await conn
            .selectFrom(tProject)
            .where(tProject.id.equals(1))
            .select({
                id: tProject.id,
                refs: conn
                    .subSelectUsing(tProject)
                    .from(tIssue)
                    .where(tIssue.projectId.equals(tProject.id))
                    .selectOneColumn(issueRef)
                    .forUseAsInlineAggregatedArrayValue(),
                issues: conn
                    .subSelectUsing(tProject)
                    .from(tIssue)
                    .where(tIssue.projectId.equals(tProject.id))
                    .select({ ref: issueRef, title: tIssue.title })
                    .forUseAsInlineAggregatedArrayValue(),
            })
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, (select json_group_array(uuid_str(uuid_blob(external_ref))) from issue where project_id = project.id) as refs, (select json_group_array(json_object('ref', uuid_str(uuid_blob(external_ref)), 'title', title)) from issue where project_id = project.id) as issues from project where id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        // The aggregates carry no ORDER BY, so the element order is not
        // guaranteed: compare them sorted by uuid.
        expect({
            id: row.id,
            refs: [...row.refs].sort(),
            issues: [...row.issues].sort((a, b) => a.ref.localeCompare(b.ref)),
        }).toEqual({
            id: 1,
            refs: ['0a8f9c1e-1111-4222-8333-444455556666', '7b3e9d20-2222-4c55-9b66-dddd00009999'],
            issues: [
                { ref: '0a8f9c1e-1111-4222-8333-444455556666', title: 'Update hero copy' },
                { ref: '7b3e9d20-2222-4c55-9b66-dddd00009999', title: 'Redesign navbar' },
            ],
        })
    })

    // NOT-APPLICABLE: Bun SQL's sqlite adapter exposes neither a user-defined-function API nor its bun:sqlite `Database`, so the `uuid_str` / `uuid_blob` extension functions can't be registered. Kept mock-only here so the SqlBuilder shape is still asserted; the connectors that register the functions run the `'uuid-extension'` path end-to-end.
    test('uuid-strategy: uuid-extension renders ordered aggregated uuids with uuid_str over the wrapping subquery', async () => {
        // Descending by the binary uuid: 7b3e9d20-… sorts before 0a8f9c1e-….
        ctx.mockOnlyConnection()
        const conn = ctx.withUuidStrategy('uuid-extension')
        const issueRef = conn.fragmentWithType('uuid', 'required').sql`uuid_blob(${tIssue.externalRef})`
        ctx.mockNext({
            id: 1,
            refs: ['7b3e9d20-2222-4c55-9b66-dddd00009999', '0a8f9c1e-1111-4222-8333-444455556666'],
            issues: [
                { ref: '7b3e9d20-2222-4c55-9b66-dddd00009999', title: 'Redesign navbar' },
                { ref: '0a8f9c1e-1111-4222-8333-444455556666', title: 'Update hero copy' },
            ],
        })
        const row = await conn
            .selectFrom(tProject)
            .where(tProject.id.equals(1))
            .select({
                id: tProject.id,
                refs: conn
                    .subSelectUsing(tProject)
                    .from(tIssue)
                    .where(tIssue.projectId.equals(tProject.id))
                    .selectOneColumn(issueRef)
                    .orderBy('result', 'desc')
                    .forUseAsInlineAggregatedArrayValue(),
                issues: conn
                    .subSelectUsing(tProject)
                    .from(tIssue)
                    .where(tIssue.projectId.equals(tProject.id))
                    .select({ ref: issueRef, title: tIssue.title })
                    .orderBy('title')
                    .forUseAsInlineAggregatedArrayValue(),
            })
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, (select json_group_array(uuid_str(_array_1_.result)) from (select uuid_blob(external_ref) as result from issue where project_id = project.id order by result desc) as _array_1_) as refs, (select json_group_array(json_object('ref', uuid_str(_array_2_.ref), 'title', _array_2_.title)) from (select uuid_blob(external_ref) as ref, title as title from issue where project_id = project.id order by title) as _array_2_) as issues from project where id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        expect(row).toEqual({
            id: 1,
            refs: ['7b3e9d20-2222-4c55-9b66-dddd00009999', '0a8f9c1e-1111-4222-8333-444455556666'],
            issues: [
                { ref: '7b3e9d20-2222-4c55-9b66-dddd00009999', title: 'Redesign navbar' },
                { ref: '0a8f9c1e-1111-4222-8333-444455556666', title: 'Update hero copy' },
            ],
        })
    })

    // NOT-APPLICABLE: Bun SQL's sqlite adapter exposes neither a user-defined-function API nor its bun:sqlite `Database`, so the `uuid_str` / `uuid_blob` extension functions can't be registered. Kept mock-only here so the SqlBuilder shape is still asserted; the connectors that register the functions run the `'uuid-extension'` path end-to-end.
    test('uuid-strategy: uuid-extension insert stores a blob found with asString().contains', async () => {
        ctx.mockOnlyConnection()
        // The uuid of an insert is sent through `uuid_blob(?)`, so the column
        // stores the 16 bytes (`typeof` gives 'blob'). Reading it back, the
        // column goes through `uuid_str(...)` and `asString().contains('12d3')`
        // filters on that text: only the new issue matches, the seed's uuids
        // don't contain it.
        const conn = ctx.withUuidStrategy('uuid-extension')
        const storedAs = conn.fragmentWithType('string', 'required').sql`typeof(${tIssue.externalRef})`
        const expected = [{ id: 5, externalRef: UUID_VALUE, storedAs: 'blob' }]
        ctx.mockNext(1)
        ctx.mockNext(expected)
        let inserted!: number
        let rows!: Array<{ id: number; externalRef?: string; storedAs: string }>
        await ctx.withRollback(async () => {
            inserted = await conn
                .insertInto(tIssue)
                .set({ projectId: 3, number: 2, title: 'Record voice memo', status: 'open', priority: 1, externalRef: UUID_VALUE })
                .executeInsert()
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"insert into issue (project_id, number, title, status, priority, external_ref) values (?1, ?2, ?3, ?4, ?5, uuid_blob(?6))"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                3,
                2,
                "Record voice memo",
                "open",
                1,
                "123e4567-e89b-12d3-a456-426614174000",
              ]
            `)
            rows = await conn
                .selectFrom(tIssue)
                .where(tIssue.externalRef.asString().contains('12d3'))
                .select({ id: tIssue.id, externalRef: tIssue.externalRef, storedAs })
                .executeSelectMany()
        })
        expect(inserted).toBe(1)
        expect(ctx.lastNoTransactionSql).toMatchInlineSnapshot(
            `"select id as id, uuid_str(external_ref) as externalRef, typeof(external_ref) as storedAs from issue where uuid_str(external_ref) like ('%' || ?1 || '%') escape '\\'"`,
        )
        expect(ctx.lastNoTransactionParams).toMatchInlineSnapshot(`
          [
            "12d3",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; externalRef?: string; storedAs: string }>>>()
        expect(rows).toEqual(expected)
    })

    // NOT-APPLICABLE: Bun SQL's sqlite adapter exposes neither a user-defined-function API nor its bun:sqlite `Database`, so the `uuid_str` / `uuid_blob` extension functions can't be registered. Kept mock-only here so the SqlBuilder shape is still asserted; the connectors that register the functions run the `'uuid-extension'` path end-to-end.
    test('uuid-strategy: uuid-extension on conflict do update sets the uuid as a blob', async () => {
        ctx.mockOnlyConnection()
        // Issue (project 1, number 1) exists, so the insert turns into the
        // update of its `external_ref`, sent through `uuid_blob(?)` in the
        // `do update set` too. Read back: issue 1 holds the new uuid as a blob.
        const conn = ctx.withUuidStrategy('uuid-extension')
        const storedAs = conn.fragmentWithType('string', 'required').sql`typeof(${tIssue.externalRef})`
        const expected = { id: 1, externalRef: UUID_VALUE, storedAs: 'blob' }
        ctx.mockNext(1)
        ctx.mockNext(expected)
        let affected!: number
        let row!: { id: number; externalRef?: string; storedAs: string }
        await ctx.withRollback(async () => {
            affected = await conn
                .insertInto(tIssue)
                .set({ projectId: 1, number: 1, title: 'Update hero copy', status: 'open', priority: 2 })
                .onConflictOn(tIssue.projectId, tIssue.number)
                .doUpdateSet({ externalRef: UUID_VALUE })
                .executeInsert()
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"insert into issue (project_id, number, title, status, priority) values (?1, ?2, ?3, ?4, ?5) on conflict (project_id, number) do update set external_ref = uuid_blob(?6)"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
                1,
                "Update hero copy",
                "open",
                2,
                "123e4567-e89b-12d3-a456-426614174000",
              ]
            `)
            row = await conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({ id: tIssue.id, externalRef: tIssue.externalRef, storedAs })
                .executeSelectOne()
        })
        expect(affected).toBe(1)
        expect(ctx.lastNoTransactionSql).toMatchInlineSnapshot(
            `"select id as id, uuid_str(external_ref) as externalRef, typeof(external_ref) as storedAs from issue where id = ?1"`,
        )
        expect(ctx.lastNoTransactionParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; externalRef?: string; storedAs: string }>>()
        expect(row).toEqual(expected)
    })

    // NOT-APPLICABLE: Bun SQL's sqlite adapter exposes neither a user-defined-function API nor its bun:sqlite `Database`, so the `uuid_str` / `uuid_blob` extension functions can't be registered. Kept mock-only here so the SqlBuilder shape is still asserted; the connectors that register the functions run the `'uuid-extension'` path end-to-end.
    test('uuid-strategy: uuid-extension cte re-projects a stored blob uuid', async () => {
        ctx.mockOnlyConnection()
        // Issue 1's `external_ref` is set to a blob uuid. A CTE projects it as
        // it is stored (no `uuid_str` inside the CTE); the outer query compares
        // it with `uuid_blob(?)` (blob against blob) and only its outermost
        // column reads it with `uuid_str(...)`.
        const conn = ctx.withUuidStrategy('uuid-extension')
        const expected = [{ id: 1, ref: UUID_VALUE }]
        ctx.mockNext(1)
        ctx.mockNext(expected)
        let rows!: Array<{ id: number; ref?: string }>
        await ctx.withRollback(async () => {
            await conn.update(tIssue).set({ externalRef: UUID_VALUE }).where(tIssue.id.equals(1)).executeUpdate()
            const refs = conn.selectFrom(tIssue).select({ id: tIssue.id, ref: tIssue.externalRef }).forUseInQueryAs('refs')
            rows = await conn.selectFrom(refs).where(refs.ref.equals(UUID_VALUE)).select({ id: refs.id, ref: refs.ref }).executeSelectMany()
        })
        expect(ctx.lastNoTransactionSql).toMatchInlineSnapshot(
            `"with refs as (select id as id, external_ref as ref from issue) select id as id, uuid_str(ref) as ref from refs where ref = uuid_blob(?1)"`,
        )
        expect(ctx.lastNoTransactionParams).toMatchInlineSnapshot(`
          [
            "123e4567-e89b-12d3-a456-426614174000",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; ref?: string }>>>()
        expect(rows).toEqual(expected)
    })

    // NOT-APPLICABLE: Bun SQL's sqlite adapter exposes neither a user-defined-function API nor its bun:sqlite `Database`, so the `uuid_str` / `uuid_blob` extension functions can't be registered. Kept mock-only here so the SqlBuilder shape is still asserted; the connectors that register the functions run the `'uuid-extension'` path end-to-end.
    test('uuid-strategy: uuid-extension json_group_array of stored blob uuids', async () => {
        ctx.mockOnlyConnection()
        // Issues 1 and 2 (project 1) get blob uuids; the inline aggregated
        // array of the column reads each element with `uuid_str(...)` inside
        // `json_group_array`. The aggregate has no ORDER BY, so the elements are
        // compared sorted.
        const conn = ctx.withUuidStrategy('uuid-extension')
        const OTHER_UUID = '89bf68fc-7002-11ec-90d6-0242ac120003'
        const expected = { id: 1, refs: [UUID_VALUE, OTHER_UUID] }
        ctx.mockNext(1)
        ctx.mockNext(1)
        ctx.mockNext(expected)
        let row!: { id: number; refs: string[] }
        await ctx.withRollback(async () => {
            await conn.update(tIssue).set({ externalRef: UUID_VALUE }).where(tIssue.id.equals(1)).executeUpdate()
            await conn.update(tIssue).set({ externalRef: OTHER_UUID }).where(tIssue.id.equals(2)).executeUpdate()
            row = await conn
                .selectFrom(tProject)
                .where(tProject.id.equals(1))
                .select({
                    id: tProject.id,
                    refs: conn
                        .subSelectUsing(tProject)
                        .from(tIssue)
                        .where(tIssue.projectId.equals(tProject.id))
                        .selectOneColumn(tIssue.externalRef)
                        .forUseAsInlineAggregatedArrayValue(),
                })
                .executeSelectOne()
        })
        expect(ctx.lastNoTransactionSql).toMatchInlineSnapshot(
            `"select id as id, (select json_group_array(uuid_str(external_ref)) from issue where project_id = project.id) as refs from project where id = ?1"`,
        )
        expect(ctx.lastNoTransactionParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; refs: string[] }>>()
        expect({ ...row, refs: [...row.refs].sort() }).toEqual(expected)
    })

    test('uuid-strategy: string writes and reads a uuid in lower case', async () => {
        // The uuid sent in upper case is stored in lower case, and the equality
        // with the upper-case text finds it: the parameter is sent in lower case
        const conn = ctx.withUuidStrategy('string')
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await conn.update(tIssueTitleAsUuid).set({ ref: UPPER_UUID }).where(tIssueTitleAsUuid.id.equals(1)).executeUpdate()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"update issue set title = ?1 where id = ?2"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "c733575e-b5ba-400c-8803-3d3d4bbcd52f",
                1,
              ]
            `)

            ctx.mockNext({ ref: LOWER_UUID, stored: LOWER_UUID })
            const row = await conn
                .selectFrom(tIssueTitleAsUuid)
                .where(tIssueTitleAsUuid.ref.equals(UPPER_UUID))
                .select({ ref: tIssueTitleAsUuid.ref, stored: tIssueTitleAsUuid.ref.asString() })
                .executeSelectNoneOrOne()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"select title as ref, title as stored from issue where title = ?1"`)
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
            await conn.update(tIssueTitleAsUuid).set({ ref: UPPER_UUID }).where(tIssueTitleAsUuid.id.equals(1)).executeUpdate()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"update issue set title = ?1 where id = ?2"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "C733575E-B5BA-400C-8803-3D3D4BBCD52F",
                1,
              ]
            `)

            ctx.mockNext(UPPER_UUID)
            const ref = await conn.selectFrom(tIssueTitleAsUuid).where(tIssueTitleAsUuid.id.equals(1)).selectOneColumn(tIssueTitleAsUuid.ref).executeSelectOne()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"select title as result from issue where id = ?1"`)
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
            await conn.update(tIssueTitleAsUuid).set({ ref: UPPER_UUID }).where(tIssueTitleAsUuid.id.equals(1)).executeUpdate()

            ctx.mockNext([])
            const byEquals = await conn
                .selectFrom(tIssueTitleAsUuid)
                .where(tIssueTitleAsUuid.ref.equals(LOWER_UUID))
                .selectOneColumn(tIssueTitleAsUuid.id)
                .executeSelectMany()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as result from issue where title = ?1"`)
            expect(byEquals).toEqual([])

            ctx.mockNext([1])
            const byEqualsInsensitive = await conn
                .selectFrom(tIssueTitleAsUuid)
                .where(tIssueTitleAsUuid.ref.equalsInsensitive(LOWER_UUID))
                .selectOneColumn(tIssueTitleAsUuid.id)
                .executeSelectMany()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as result from issue where lower(title) = lower(?1)"`)
            expect(byEqualsInsensitive).toEqual([1])

            ctx.mockNext([1])
            const byStartsWithInsensitive = await conn
                .selectFrom(tIssueTitleAsUuid)
                .where(tIssueTitleAsUuid.ref.startsWithInsensitive(LOWER_UUID.slice(0, 8)))
                .selectOneColumn(tIssueTitleAsUuid.id)
                .executeSelectMany()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as result from issue where lower(title) like lower(?1 || '%') escape '\\'"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "c733575e",
              ]
            `)
            expect(byStartsWithInsensitive).toEqual([1])
        })
    })
})
