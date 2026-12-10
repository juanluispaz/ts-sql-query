// Multi-row INSERT (`values([row1, row2, …])`) chained with the
// multi-row set-rule family: `ignoreIfSet`, `keepOnly`, `disallowIfSet`,
// `disallowIfNotSet`, `disallowIfValue`, `disallowIfNoValue`,
// `disallowAnyOtherSet`.
//
// The single-row branches of these methods are pinned by
// `insert.conditional-sets.test.ts`; the array-of-rows branch reports any
// thrown error with the offending row index — the sole observable
// difference from the single-row throw shape, so each expect-throws
// assertion below also reads it off the error object.
//
// The SQL-emitting tests deliberately drop only nullable columns
// (`body`, `assigneeId`, `archivedAt`) so the trimmed multi-row INSERT
// stays satisfiable against every real DB.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { TsSqlError } from '#ts-sql-query'
import { tIssue, tProject } from '../../domain/connection.js'
import { ctx } from './setup.js'

// The disallow rules throw a `TsSqlProcessingError` (an `Error`) onto which
// the InsertQueryBuilder attaches the runtime-only `disallowedProperty` /
// `disallowedRowIndex` fields (set via direct assignment in src, not part of the
// public typed surface). This shape narrows the caught `unknown` so the
// assertions read those fields without an `any` local.
type DisallowError = Error & { disallowedProperty?: unknown; disallowedRowIndex?: unknown }

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('ignore-if-set-drops-named-columns-from-every-row', async () => {
        // Multi-row branch of `ignoreIfSet`: drops the named column from
        // every row. Both rows stage `body`; `ignoreIfSet('body')` drops it
        // everywhere, so the emitted column list omits `body` entirely.
        ctx.mockNext(2)
        await ctx.withRollback(async () => {
            await ctx.conn
                .insertInto(tIssue)
                .values([
                    { projectId: 1, number: 300, title: 'A', body: 'will-be-dropped', status: 'open', priority: 1 },
                    { projectId: 1, number: 301, title: 'B', body: 'also-dropped', status: 'open', priority: 1 },
                ])
                .ignoreIfSet('body')
                .executeInsert()

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"begin insert into issue (project_id, "number", title, status, priority) values (:0, :1, :2, :3, :4); insert into issue (project_id, "number", title, status, priority) values (:5, :6, :7, :8, :9); end;"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
                300,
                "A",
                "open",
                1,
                1,
                301,
                "B",
                "open",
                1,
              ]
            `)
        })
    })

    test('keep-only-prunes-every-row-to-allowed-columns', async () => {
        // Multi-row branch of `keepOnly`: per-row sweep that deletes
        // anything not in the allow set. Only required columns are listed,
        // so the trimmed INSERT still satisfies the schema. The `body`
        // (nullable) staged in both rows gets pruned away.
        ctx.mockNext(2)
        await ctx.withRollback(async () => {
            await ctx.conn
                .insertInto(tIssue)
                .values([
                    { projectId: 1, number: 302, title: 'A', body: 'extra', status: 'open', priority: 1 },
                    { projectId: 1, number: 303, title: 'B', body: 'extra', status: 'open', priority: 1 },
                ])
                .keepOnly('projectId', 'number', 'title', 'status', 'priority')
                .executeInsert()

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"begin insert into issue (project_id, "number", title, status, priority) values (:0, :1, :2, :3, :4); insert into issue (project_id, "number", title, status, priority) values (:5, :6, :7, :8, :9); end;"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
                302,
                "A",
                "open",
                1,
                1,
                303,
                "B",
                "open",
                1,
              ]
            `)
        })
    })

    test('disallow-if-set-throws-on-second-row-with-disallowed-index', () => {
        // Multi-row branch of `disallowIfSet`. Row 0 omits `body`; row 1
        // stages it. The throw must carry `disallowedProperty: 'body'` AND
        // `disallowedRowIndex: 1`.
        let thrown: unknown
        try {
            ctx.conn
                .insertInto(tIssue)
                .values([
                    { projectId: 1, number: 304, title: 'A', status: 'open', priority: 1 },
                    { projectId: 1, number: 305, title: 'B', body: 'leaked', status: 'open', priority: 1 },
                ])
                .disallowIfSet('body must never be staged from the API', 'body')
        } catch (e) {
            thrown = e
        }
        expect(thrown).toBeInstanceOf(Error)
        const err = thrown as DisallowError
        expect(err.message).toContain('body must never be staged from the API')
        expect(err.disallowedProperty).toBe('body')
        expect(err.disallowedRowIndex).toBe(1)
        expect(thrown instanceof TsSqlError ? thrown.errorReason.reason : undefined).toBe('DISALLOWED_BY_QUERY_RULE')
    })

    test('disallow-if-not-set-throws-when-row-is-missing-required-key', () => {
        // Multi-row branch of `disallowIfNotSet`. Row 0 has `title`; row 1
        // omits it. The first missing key on the second row triggers the
        // throw, carrying `disallowedRowIndex: 1`.
        let thrown: unknown
        try {
            ctx.conn
                .insertInto(tIssue)
                .values([
                    { projectId: 1, number: 306, title: 'present', status: 'open', priority: 1 },
                    { projectId: 1, number: 307, status: 'open', priority: 1 } as any,
                ])
                .disallowIfNotSet('title is mandatory in bulk import', 'title')
        } catch (e) {
            thrown = e
        }
        expect(thrown).toBeInstanceOf(Error)
        const err = thrown as DisallowError
        expect(err.message).toContain('title is mandatory in bulk import')
        expect(err.disallowedProperty).toBe('title')
        expect(err.disallowedRowIndex).toBe(1)
    })

    test('disallow-if-value-throws-when-any-row-passes-the-value-gate', () => {
        // Multi-row branch of `disallowIfValue`. Row 0 has `body: null`
        // (fails the value gate); row 1 has `body: 'real'` (passes) → the
        // throw fires on row 1.
        let thrown: unknown
        try {
            ctx.conn
                .insertInto(tIssue)
                .values([
                    { projectId: 1, number: 308, title: 'A', body: null, status: 'open', priority: 1 },
                    { projectId: 1, number: 309, title: 'B', body: 'real', status: 'open', priority: 1 },
                ])
                .disallowIfValue('body must be staged by the workflow', 'body')
        } catch (e) {
            thrown = e
        }
        expect(thrown).toBeInstanceOf(Error)
        const err = thrown as DisallowError
        expect(err.message).toContain('body must be staged by the workflow')
        expect(err.disallowedProperty).toBe('body')
        expect(err.disallowedRowIndex).toBe(1)
    })

    test('disallow-if-no-value-throws-when-any-row-fails-the-value-gate', () => {
        // Multi-row branch of `disallowIfNoValue`. Row 0 has
        // `body: 'present'` (passes); row 1 has `body: null` (fails) → the
        // throw fires on row 1.
        let thrown: unknown
        try {
            ctx.conn
                .insertInto(tIssue)
                .values([
                    { projectId: 1, number: 310, title: 'A', body: 'present', status: 'open', priority: 1 },
                    { projectId: 1, number: 311, title: 'B', body: null, status: 'open', priority: 1 },
                ])
                .disallowIfNoValue('body is required for every row', 'body')
        } catch (e) {
            thrown = e
        }
        expect(thrown).toBeInstanceOf(Error)
        const err = thrown as DisallowError
        expect(err.message).toContain('body is required for every row')
        expect(err.disallowedProperty).toBe('body')
        expect(err.disallowedRowIndex).toBe(1)
    })

    test('disallow-any-other-set-throws-on-row-with-extra-column', () => {
        // Multi-row branch of `disallowAnyOtherSet`. Row 0 only stages
        // allowed columns; row 1 sneaks in `published`, which is not in the
        // allow-list → throws with `disallowedProperty: 'published'`,
        // `disallowedRowIndex: 1`.
        let thrown: unknown
        try {
            ctx.conn
                .insertInto(tProject)
                .values([
                    { organizationId: 1, name: 'A', slug: 'a' },
                    { organizationId: 1, name: 'B', slug: 'b', published: true },
                ])
                .disallowAnyOtherSet('only org/name/slug may be bulk-imported', 'organizationId', 'name', 'slug')
        } catch (e) {
            thrown = e
        }
        expect(thrown).toBeInstanceOf(Error)
        const err = thrown as DisallowError
        expect(err.message).toContain('only org/name/slug may be bulk-imported')
        expect(err.disallowedProperty).toBe('published')
        expect(err.disallowedRowIndex).toBe(1)
    })

    test('disallow-any-other-set-permits-rows-when-every-set-is-allowed', async () => {
        // Multi-row companion to the row-1-extra throw above: when every
        // staged column is in the allow-list the loop completes silently
        // and the INSERT proceeds.
        ctx.mockNext(2)
        await ctx.withRollback(async () => {
            const inserted = await ctx.conn
                .insertInto(tProject)
                .values([
                    { organizationId: 1, name: 'A', slug: 'a' },
                    { organizationId: 1, name: 'B', slug: 'b' },
                ])
                .disallowAnyOtherSet('only org/name/slug may be bulk-imported', 'organizationId', 'name', 'slug')
                .executeInsert()

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"begin insert into project (organization_id, name, slug) values (:0, :1, :2); insert into project (organization_id, name, slug) values (:3, :4, :5); end;"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
                "A",
                "a",
                1,
                "B",
                "b",
              ]
            `)
            expect(inserted).toBe(2)
        })
    })

    test('disallow-guards-permit-multi-row-insert-when-no-row-violates', async () => {
        // Multi-row companion to `disallow-any-other-set-permits-rows...`
        // above: each `disallow*` guard walks every staged row and, finding
        // no violation, returns the builder unchanged so the multi-row INSERT
        // proceeds. `body`/`assigneeId` are unstaged in both rows so
        // `disallowIfValue`/`disallowIfSet` pass; the core columns are present
        // with values so `disallowIfNoValue`/`disallowIfNotSet` pass. Both
        // rows are inserted, so the affected count comes back as 2.
        ctx.mockNext(2)
        await ctx.withRollback(async () => {
            const inserted = await ctx.conn
                .insertInto(tIssue)
                .values([
                    { projectId: 1, number: 230, title: 'Bulk A', status: 'open', priority: 1 },
                    { projectId: 1, number: 231, title: 'Bulk B', status: 'open', priority: 2 },
                ])
                .disallowIfValue('body must stay unset', 'body')
                .disallowIfNoValue('title is required', 'title')
                .disallowIfSet('assignee is set later', 'assigneeId')
                .disallowIfNotSet('title is required', 'title')
                .executeInsert()

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"begin insert into issue (project_id, "number", title, status, priority) values (:0, :1, :2, :3, :4); insert into issue (project_id, "number", title, status, priority) values (:5, :6, :7, :8, :9); end;"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
                230,
                "Bulk A",
                "open",
                1,
                1,
                231,
                "Bulk B",
                "open",
                2,
              ]
            `)
            expect(inserted).toBe(2)
        })
    })

    test('disallow-if-value-error-instance-thrown-as-is', () => {
        // The Error-INSTANCE overload of `disallowIfValue` on the plain
        // multi-row chain. Passing an `Error` object instead of a message throws
        // THAT SAME instance as-is — not wrapped in a TsSqlError — carrying
        // `disallowedProperty` and the per-row `disallowedRowIndex`. Row 0 has
        // `body: null` (fails the value gate); row 1 has `body: 'real'` (passes)
        // → the guard fires on row 1.
        const sentinel = new Error('body must be staged by the workflow')
        let caught: unknown
        try {
            ctx.conn
                .insertInto(tIssue)
                .values([
                    { projectId: 1, number: 320, title: 'A', body: null, status: 'open', priority: 1 },
                    { projectId: 1, number: 321, title: 'B', body: 'real', status: 'open', priority: 1 },
                ])
                .disallowIfValue(sentinel, 'body')
        } catch (e) {
            caught = e
        }
        expect(caught).toBe(sentinel)
        const err = caught as DisallowError
        expect(err.disallowedProperty).toBe('body')
        expect(err.disallowedRowIndex).toBe(1)
    })

    test('multi-row-disallow-set-not-set-no-value-and-any-other-set-error-instances-thrown-as-is', () => {
        // The Error-INSTANCE overload on the MULTI-ROW branch of the four disallow
        // guards. Each throws the caller's own instance as-is and decorates it with
        // BOTH `disallowedProperty` and the per-row `disallowedRowIndex`. Every row 0
        // is clean and every row 1 carries the violation, so `disallowedRowIndex` is 1
        // in all four cases: that field is the only observable separating this
        // branch from the single-row one.
        const setSentinel = new Error('body must never be staged from the API')
        let caughtSet: unknown
        try {
            ctx.conn
                .insertInto(tIssue)
                .values([
                    { projectId: 1, number: 9420, title: 'A', status: 'open', priority: 1 },
                    { projectId: 1, number: 9421, title: 'B', body: 'leaked', status: 'open', priority: 1 },
                ])
                .disallowIfSet(setSentinel, 'body')
        } catch (e) {
            caughtSet = e
        }
        expect(caughtSet).toBe(setSentinel)
        const setErr = caughtSet as DisallowError
        expect(setErr.disallowedProperty).toBe('body')
        expect(setErr.disallowedRowIndex).toBe(1)

        const notSetSentinel = new Error('body is mandatory in bulk import')
        let caughtNotSet: unknown
        try {
            ctx.conn
                .insertInto(tIssue)
                .values([
                    { projectId: 1, number: 9422, title: 'A', body: 'present', status: 'open', priority: 1 },
                    { projectId: 1, number: 9423, title: 'B', status: 'open', priority: 1 },
                ])
                .disallowIfNotSet(notSetSentinel, 'body')
        } catch (e) {
            caughtNotSet = e
        }
        expect(caughtNotSet).toBe(notSetSentinel)
        const notSetErr = caughtNotSet as DisallowError
        expect(notSetErr.disallowedProperty).toBe('body')
        expect(notSetErr.disallowedRowIndex).toBe(1)

        const noValueSentinel = new Error('body is required for every row')
        let caughtNoValue: unknown
        try {
            ctx.conn
                .insertInto(tIssue)
                .values([
                    { projectId: 1, number: 9424, title: 'A', body: 'present', status: 'open', priority: 1 },
                    { projectId: 1, number: 9425, title: 'B', body: null, status: 'open', priority: 1 },
                ])
                .disallowIfNoValue(noValueSentinel, 'body')
        } catch (e) {
            caughtNoValue = e
        }
        expect(caughtNoValue).toBe(noValueSentinel)
        const noValueErr = caughtNoValue as DisallowError
        expect(noValueErr.disallowedProperty).toBe('body')
        expect(noValueErr.disallowedRowIndex).toBe(1)

        const anyOtherSentinel = new Error('only core fields may be bulk-imported')
        let caughtAnyOther: unknown
        try {
            ctx.conn
                .insertInto(tIssue)
                .values([
                    { projectId: 1, number: 9426, title: 'A', status: 'open', priority: 1 },
                    { projectId: 1, number: 9427, title: 'B', body: 'extra', status: 'open', priority: 1 },
                ])
                .disallowAnyOtherSet(anyOtherSentinel, 'projectId', 'number', 'title', 'status', 'priority')
        } catch (e) {
            caughtAnyOther = e
        }
        expect(caughtAnyOther).toBe(anyOtherSentinel)
        const anyOtherErr = caughtAnyOther as DisallowError
        expect(anyOtherErr.disallowedProperty).toBe('body')
        expect(anyOtherErr.disallowedRowIndex).toBe(1)
    })

    test('multi-row-disallow-any-other-set-ignores-payload-keys-that-are-not-columns', async () => {
        // The multi-row twin of the single-row escape: `disallowAnyOtherSet` skips
        // staged properties that are not part of the table at all, per row.
        // `values([...])` does not filter its rows, so the surplus key survives into
        // both staged rows and reaches the guard, which must let it through. The
        // emitter drops it from the column list independently, so the statement is
        // a plain two-row INSERT.
        const rows = [
            { projectId: 1, number: 9430, title: 'Bulk A', status: 'open', priority: 1, csrfToken: 'csrf-token-from-the-request-body' },
            { projectId: 1, number: 9431, title: 'Bulk B', status: 'open', priority: 1, csrfToken: 'csrf-token-from-the-request-body' },
        ]

        ctx.mockNext(2)
        await ctx.withRollback(async () => {
            const inserted = await ctx.conn
                .insertInto(tIssue)
                .values(rows)
                .disallowAnyOtherSet('only core fields may be bulk-imported', 'projectId', 'number', 'title', 'status', 'priority')
                .executeInsert()

            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"begin insert into issue (project_id, "number", title, status, priority) values (:0, :1, :2, :3, :4); insert into issue (project_id, "number", title, status, priority) values (:5, :6, :7, :8, :9); end;"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
                9430,
                "Bulk A",
                "open",
                1,
                1,
                9431,
                "Bulk B",
                "open",
                1,
              ]
            `)
            expect(inserted).toBe(2)
        })
    })

    test('the-error-of-a-row-of-several-says-which-one', async () => {
        // A log shows the message and the stack: with a text, what the rule refuses says the property and the row, counted
        // from 0; an error of the application keeps its message, with the row in a property. Nothing is sent
        const rows = [
            { projectId: 1, number: 401, title: 'first', status: 'open', priority: 1 },
            { projectId: 1, number: 402, title: 'second', status: 'open', priority: 1 },
            { projectId: 1, number: 403, title: 'third', status: 'open', priority: 1, body: 'not allowed' },
        ]
        const own = new Error('body is not allowed')
        const thrown = [own, 'body is not allowed'].map((error): DisallowError | undefined => {
            try {
                const insert = ctx.conn.insertInto(tIssue).values(rows)
                if (typeof error === 'string') insert.disallowIfSet(error, 'body')
                else insert.disallowIfSet(error, 'body')
            } catch (e) {
                return e as DisallowError
            }
            return undefined
        })
        expect(thrown.map((e) => [e?.message, e?.disallowedProperty, e?.disallowedRowIndex])).toEqual([
            ['body is not allowed', 'body', 2],
            ['DISALLOWED_BY_QUERY_RULE: body is not allowed (property body of the row at index 2)', 'body', 2],
        ])
        expect(thrown[0]).toBe(own)
        expect(thrown[1]?.stack).toContain('(property body of the row at index 2)')

        // A value that can't be converted, in the third row
        let invalid: unknown
        try {
            await ctx.conn
                .insertInto(tIssue)
                .values(rows.map((row, index) => ({ ...row, body: undefined, priority: index === 2 ? ('high' as any) : 1 })))
                .executeInsert()
        } catch (e) {
            invalid = e
        }
        expect(invalid).toBeInstanceOf(TsSqlError)
        expect((invalid as TsSqlError).message).toMatchInlineSnapshot(
            `"INVALID_VALUE_TO_SEND_TO_DATABASE: Invalid int value to send to the db: high (column priority of the row at index 2)"`,
        )
        expect((invalid as TsSqlError).errorReason).toMatchObject({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', columnPath: 'priority', rowIndex: 2 })
    })
})
