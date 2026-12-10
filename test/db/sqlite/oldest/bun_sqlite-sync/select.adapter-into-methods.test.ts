// Adapter-bearing columns fed into a NON-`equals` method of their
// value-source type. The existing adapter coverage
// (`select.column-adapter-non-boolean.test.ts`,
// `select.adapter-operand-positions.test.ts`,
// `select.custom-boolean-remap.test.ts`) only exercises these columns via
// `.equals(...)` / bare projection. The per-column `TypeAdapter` provably
// propagates to:
//   - the BOUND OPERAND of a numeric/string method (the column adapter is
//     threaded to the literal via `getTypeAdapter*`), and
//   - the RESULT LEAF of a numeric transform (`add`, …) which inherits the
//     column's `transformValueFromDB`.
// A string transform (`toLowerCase`, `concat`, …) gives a new text derived
// from the column, not a value encoded as the column is, so its result leaf
// reads back without the column's adapter.
// Both are value-observable: the bound param is mock-visible, the read
// transform runs on the mock-primed RAW value, and the real engine confirms
// the arithmetic/string op end-to-end.
//
// Fixtures (seed, postgres/domain/seed.sql):
//   - project_review 1: reviewer_code 'R-7A2' (bracketAdapter, read '[...]'),
//     score 850 raw (scaledTenthAdapter, read ÷10 → 85, write ×10).
//   - invoice: invoice_no 100 raw (scaledTenthAdapter PK, read ÷10 → 10).
//   - project 1: published 't' (CustomBooleanTypeAdapter 't'/'f' → true).
//   - issue_worklog 1: invoiced 1 (numeric CustomBooleanTypeAdapter 1/0 → true).

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tInvoice, tIssue, tIssueWorklog, tProject, tProjectReview } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { sync } from '#ts-sql-query'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('adapter-int-column-into-numeric-add-scales-operand-and-result', async () => {
        // `score.add(5)` threads the scaledTenthAdapter to the bound operand,
        // so 5 binds as the scaled 50; the computed result leaf inherits the
        // read adapter, so (raw 850 + 50 = 900) reads ÷10 → 90 (= 85 + 5).
        const expected = { id: 1, bumped: 90 }
        ctx.mockNext({ id: 1, bumped: 900 })
        const row = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .select({ id: tProjectReview.id, bumped: tProjectReview.score.add(5) })
                .executeSelectOne(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, score + ?1 as bumped from project_review where id = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            50,
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; bumped: number }>>()
        expect(row).toEqual(expected)
    })

    test('adapter-provided-pk-column-into-numeric-add-scales-operand-and-result', async () => {
        // `invoiceNo` is a caller-provided primary key carrying the same
        // scaledTenthAdapter. Fed into `add(5)` the operand binds the scaled
        // 50; the result leaf reads ÷10 → 15 (raw 100 + 50 = 150 → 15 = 10 + 5).
        const expected = { invoiceNo: 10, next: 15 }
        ctx.mockNext({ invoiceNo: 100, next: 150 })
        const row = sync(
            ctx.conn
                .selectFrom(tInvoice)
                .where(tInvoice.invoiceNo.equals(10))
                .select({ invoiceNo: tInvoice.invoiceNo, next: tInvoice.invoiceNo.add(5) })
                .executeSelectOne(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select invoice_no as invoiceNo, invoice_no + ?1 as next from invoice where invoice_no = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            50,
            100,
          ]
        `)
        assertType<Exact<typeof row, { invoiceNo: number; next: number }>>()
        expect(row).toEqual(expected)
    })

    test('adapter-string-column-into-to-lower-case-reads-the-result-without-the-adapter', async () => {
        // `reviewerCode.toLowerCase()` gives a new text derived from the column, not
        // a value encoded as the column is, so its result leaf has no bracketAdapter:
        // the lowered DB value 'r-7a2' reads back as it is. (toLowerCase also makes
        // the string op observable since the seed value is upper-case.)
        const expected = { id: 1, code: 'r-7a2' }
        ctx.mockNext({ id: 1, code: 'r-7a2' })
        const row = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .select({ id: tProjectReview.id, code: tProjectReview.reviewerCode.toLowerCase() })
                .executeSelectOne(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, lower(reviewer_code) as code from project_review where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; code: string }>>()
        expect(row).toEqual(expected)
    })

    test('adapter-string-column-into-starts-with-predicate-in-join-on', async () => {
        // `reviewerCode.startsWith('R-')` is a string PREDICATE on an
        // adapter-bearing column, placed OUTSIDE the top-level WHERE (in the
        // JOIN ON). Review 1's reviewer_code 'R-7A2' starts with 'R-' so
        // project 1 joins; the projected reviewer_code still reads bracketed.
        const expected = [{ projectId: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ projectId: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProject)
                .innerJoin(tProjectReview)
                .on(tProjectReview.projectId.equals(tProject.id).and(tProjectReview.reviewerCode.startsWith('R-')))
                .where(tProject.id.equals(1))
                .select({ projectId: tProject.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as projectId, project_review.reviewer_code as reviewer from project inner join project_review on project_review.project_id = project.id and project_review.reviewer_code like (?1 || '%') escape '\\' where project.id = ?2"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "R-",
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ projectId: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-upper-and-trim-methods-read-the-result-without-the-adapter', async () => {
        // `toUpperCase` / `trim` / `trimLeft` / `trimRight` give new texts derived
        // from the column, so their result leaves have no bracketAdapter and each DB
        // value reads back as it is. reviewer_code 'R-7A2' has no lower-case letters
        // and no surrounding whitespace, so every op is a value no-op: the result is
        // the stored text, without the brackets the projected column would add.
        const expected = { id: 1, up: 'R-7A2', tm: 'R-7A2', tl: 'R-7A2', tr: 'R-7A2' }
        ctx.mockNext({ id: 1, up: 'R-7A2', tm: 'R-7A2', tl: 'R-7A2', tr: 'R-7A2' })
        const row = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .select({
                    id: tProjectReview.id,
                    up: tProjectReview.reviewerCode.toUpperCase(),
                    tm: tProjectReview.reviewerCode.trim(),
                    tl: tProjectReview.reviewerCode.trimLeft(),
                    tr: tProjectReview.reviewerCode.trimRight(),
                })
                .executeSelectOne(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, upper(reviewer_code) as up, trim(reviewer_code) as tm, ltrim(reviewer_code) as tl, rtrim(reviewer_code) as tr from project_review where id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; up: string; tm: string; tl: string; tr: string }>>()
        expect(row).toEqual(expected)
    })

    test('adapter-string-column-into-reverse-reads-the-result-without-the-adapter', async () => {
        // `reverse()` gives a new text derived from the column, so its result leaf
        // has no bracketAdapter: reverse('R-7A2') = '2A7-R' reads back as it is.
        // (Also makes the string op observable — reverse is not a no-op on this
        // value.)
        const expected = { id: 1, rev: '2A7-R' }
        ctx.mockNext({ id: 1, rev: '2A7-R' })
        const row = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .select({ id: tProjectReview.id, rev: tProjectReview.reviewerCode.reverse() })
                .executeSelectOne(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, (with recursive _replaced_1_(_text_, _result_) as (select reviewer_code, '' union all select substr(_text_, 2), substr(_text_, 1, 1) || _result_ from _replaced_1_ where _text_ <> '') select _result_ from _replaced_1_ where _text_ = '') as rev from project_review where id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; rev: string }>>()
        expect(row).toEqual(expected)
    })

    test('adapter-string-column-into-substring-and-substr-read-the-result-without-the-adapter', async () => {
        // `substring(0, 3)` and `substr(0, 3)` both return the first 3 chars of
        // 'R-7A2' = 'R-7'; a piece of the column is not a value encoded as the column
        // is, so neither result leaf has bracketAdapter and each reads back 'R-7'.
        const expected = { id: 1, sg: 'R-7', sb: 'R-7' }
        ctx.mockNext({ id: 1, sg: 'R-7', sb: 'R-7' })
        const row = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .select({
                    id: tProjectReview.id,
                    sg: tProjectReview.reviewerCode.substring(0, 3),
                    sb: tProjectReview.reviewerCode.substr(0, 3),
                })
                .executeSelectOne(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, substr(reviewer_code, ?1, ?2) as sg, substr(reviewer_code, ?3, ?4) as sb from project_review where id = ?5"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            3,
            1,
            3,
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; sg: string; sb: string }>>()
        expect(row).toEqual(expected)
    })

    test('adapter-string-column-into-concat-reads-the-result-without-the-adapter', async () => {
        // `reviewerCode.concat('!')` gives a new text derived from the receiver, so
        // its result leaf has no bracketAdapter: 'R-7A2' || '!' = 'R-7A2!' reads back
        // as it is.
        const expected = { id: 1, cc: 'R-7A2!' }
        ctx.mockNext({ id: 1, cc: 'R-7A2!' })
        const row = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .select({ id: tProjectReview.id, cc: tProjectReview.reviewerCode.concat('!') })
                .executeSelectOne(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, reviewer_code || ?1 as cc from project_review where id = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "!",
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; cc: string }>>()
        expect(row).toEqual(expected)
    })

    test('adapter-string-column-into-length-passes-through-number-leaf', async () => {
        // `length()` returns a NUMBER result leaf, so bracketAdapter no-ops (it
        // only wraps string reads; a number passes through raw). length('R-7A2')
        // = 5 reads back as the raw number 5, NOT bracketed.
        const expected = { id: 1, len: 5 }
        ctx.mockNext({ id: 1, len: 5 })
        const row = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .select({ id: tProjectReview.id, len: tProjectReview.reviewerCode.length() })
                .executeSelectOne(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, length(reviewer_code) as len from project_review where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; len: number }>>()
        expect(row).toEqual(expected)
    })

    test('custom-boolean-string-column-as-equals-if-value-receiver', async () => {
        // `published.equalsIfValue(true)` — the receiver is a custom-boolean
        // column (t/f) and `true` is a value, so the predicate is
        // active; the adapter remaps the comparison to the column's stored
        // representation. Project 1 (published 't') matches.
        const expected = [{ id: 1, name: 'Marketing site' }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tProject)
                .where(tProject.id.equals(1))
                .where(tProject.published.equalsIfValue(true))
                .select({ id: tProject.id, name: tProject.name })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, name as name from project where id = ?1 and (published = 't') = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            true,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; name: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('custom-boolean-numeric-column-as-is-if-value-receiver', async () => {
        // `invoiced.isIfValue(true)` — the receiver is a NUMERIC custom-boolean
        // column (1/0) and `is` is the null-safe equality; `true` passes
        // the check of a value so the predicate is active and the adapter remaps the
        // comparison to the stored int. Worklog 1 (invoiced 1) matches.
        const expected = [{ id: 1, issueId: 1 }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .where(tIssueWorklog.invoiced.isIfValue(true))
                .select({ id: tIssueWorklog.id, issueId: tIssueWorklog.issueId })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, issue_id as issueId from issue_worklog where id = ?1 and (invoiced = 1) is ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            true,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; issueId: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('custom-boolean-numeric-column-equals-predicate-in-join-on', async () => {
        // `invoiced.equals(true)` — a NUMERIC custom-boolean predicate with a
        // value operand, placed OUTSIDE the top-level WHERE (in the JOIN ON).
        // The adapter maps `true` to the stored 1. Worklogs 1 and 3 (both
        // invoiced 1, both on issue 1) match, so issue 1 joins.
        const expected = [
            { issueId: 1, worklogId: 1 },
            { issueId: 1, worklogId: 3 },
        ]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssue)
                .innerJoin(tIssueWorklog)
                .on(tIssueWorklog.issueId.equals(tIssue.id).and(tIssueWorklog.invoiced.equals(true)))
                .where(tIssue.id.equals(1))
                .select({ issueId: tIssue.id, worklogId: tIssueWorklog.id })
                .orderBy('worklogId')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as issueId, issue_worklog.id as worklogId from issue inner join issue_worklog on issue_worklog.issue_id = issue.id and (issue_worklog.invoiced = 1) = ?1 where issue.id = ?2 order by worklogId"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            true,
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ issueId: number; worklogId: number }>>>()
        expect(rows).toEqual(expected)
    })

    // ELIDE twins of the two custom-boolean `*IfValue` receivers above. The
    // `*IfValue` impl short-circuits (no value writes nothing) BEFORE the
    // adapter remap, so an absent value emits NO clause at all — the
    // `(published = 't')` / `(invoiced = 1)` remap never runs. This is a
    // genuinely distinct emission from the present-value half (which the two
    // tests above pin), so it is asserted on its own.

    test('custom-boolean-string-column-as-equals-if-value-receiver-elided', async () => {
        // `published.equalsIfValue(undefined)` — `undefined` is no value, so
        // the predicate is dropped entirely BEFORE the custom-boolean adapter
        // could remap it. The WHERE is left with only the `id` clause: NO
        // `(published = 't') = $n` fragment is emitted.
        const expected = [{ id: 1, name: 'Marketing site' }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tProject)
                .where(tProject.id.equals(1))
                .where(tProject.published.equalsIfValue(undefined))
                .select({ id: tProject.id, name: tProject.name })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, name as name from project where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; name: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('custom-boolean-numeric-column-as-is-if-value-receiver-elided', async () => {
        // `invoiced.isIfValue(undefined)` — `undefined` is no value, so the
        // null-safe predicate is dropped BEFORE the numeric custom-boolean adapter
        // could remap it. The WHERE keeps only the `id` clause: NO
        // `(invoiced = 1) is not distinct from $n` fragment is emitted.
        const expected = [{ id: 1, issueId: 1 }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .where(tIssueWorklog.invoiced.isIfValue(undefined))
                .select({ id: tIssueWorklog.id, issueId: tIssueWorklog.issueId })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, issue_id as issueId from issue_worklog where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; issueId: number }>>>()
        expect(rows).toEqual(expected)
    })

    // FIRE + ELIDE for the custom-boolean `notEqualsIfValue` receiver — the
    // remaining IfValue arm on a custom-boolean column (the equals/is arms are
    // covered above). Fire remaps to `(published = 't') <> $n`; elide drops it.

    test('custom-boolean-string-column-as-not-equals-if-value-receiver', async () => {
        // `published.notEqualsIfValue(false)` — `false` is a value, so the
        // predicate fires and the adapter remaps the comparison to the stored
        // representation. Project 1 (published 't' → true) is `<>` false → matches.
        const expected = [{ id: 1, name: 'Marketing site' }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tProject)
                .where(tProject.id.equals(1))
                .where(tProject.published.notEqualsIfValue(false))
                .select({ id: tProject.id, name: tProject.name })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, name as name from project where id = ?1 and (published = 't') <> ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            false,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; name: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('custom-boolean-string-column-as-not-equals-if-value-receiver-elided', async () => {
        // `published.notEqualsIfValue(undefined)` — `undefined` is no value,
        // so the predicate is dropped BEFORE the adapter remap. The WHERE keeps
        // only the `id` clause: NO `(published = 't') <> $n` fragment is emitted.
        const expected = [{ id: 1, name: 'Marketing site' }]
        ctx.mockNext(expected)
        const rows = sync(
            ctx.conn
                .selectFrom(tProject)
                .where(tProject.id.equals(1))
                .where(tProject.published.notEqualsIfValue(undefined))
                .select({ id: tProject.id, name: tProject.name })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, name as name from project where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; name: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('reviewer-code-replace-all-reads-the-result-without-the-adapter', async () => {
        // `reviewerCode.replaceAll('-', '_')` gives a new text derived from the
        // receiver, so its result leaf has no bracketAdapter:
        // replace('R-7A2', '-', '_') = 'R_7A2' reads back as it is.
        const expected = { id: 1, rp: 'R_7A2' }
        ctx.mockNext({ id: 1, rp: 'R_7A2' })
        const row = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .select({ id: tProjectReview.id, rp: tProjectReview.reviewerCode.replaceAll('-', '_') })
                .executeSelectOne(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, replace(reviewer_code, ?1, ?2) as rp from project_review where id = ?3"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "-",
            "_",
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; rp: string }>>()
        expect(row).toEqual(expected)
    })
    // bracketAdapter column `reviewerCode`. Each transform gives a new text, so
    // its RESULT leaf has no bracketAdapter and the DB value reads back without
    // the [...] the projected column would add.

    test('adapter-string-column-into-substring-to-end-reads-the-result-without-the-adapter', async () => {
        // `substringToEnd(2)` (SQL-style sibling of `substrToEnd`) over the
        // bracketAdapter column: reviewer_code 'R-7A2' → substring from 0-based 2 →
        // '7A2'; a piece of the column has no bracketAdapter, so it reads back '7A2'.
        const expected = { id: 1, sub: '7A2' }
        ctx.mockNext({ id: 1, sub: '7A2' })
        const row = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .select({ id: tProjectReview.id, sub: tProjectReview.reviewerCode.substringToEnd(2) })
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, substr(reviewer_code, ?1) as sub from project_review where id = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; sub: string }>>()
        expect(row).toEqual(expected)
    })

    test('adapter-string-column-into-concat-if-value-reads-the-result-without-the-adapter', async () => {
        // `concatIfValue('!')` with a present value routes through the same concat
        // arm as `concat`; the new text has no bracketAdapter, so
        // 'R-7A2' || '!' = 'R-7A2!' reads back as it is.
        const expected = { id: 1, cc: 'R-7A2!' }
        ctx.mockNext({ id: 1, cc: 'R-7A2!' })
        const row = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .select({ id: tProjectReview.id, cc: tProjectReview.reviewerCode.concatIfValue('!') })
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, reviewer_code || ?1 as cc from project_review where id = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "!",
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; cc: string }>>()
        expect(row).toEqual(expected)
    })

    test('adapter-string-column-into-replace-all-if-value-reads-the-result-without-the-adapter', async () => {
        // `replaceAllIfValue('-', '_')` with both literal arguments present routes
        // through the same replace arm as `replaceAll`; the new text has no
        // bracketAdapter, so replace('R-7A2', '-', '_') = 'R_7A2' reads back as it is.
        const expected = { id: 1, rp: 'R_7A2' }
        ctx.mockNext({ id: 1, rp: 'R_7A2' })
        const row = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .select({ id: tProjectReview.id, rp: tProjectReview.reviewerCode.replaceAllIfValue('-', '_') })
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, replace(reviewer_code, ?1, ?2) as rp from project_review where id = ?3"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "-",
            "_",
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; rp: string }>>()
        expect(row).toEqual(expected)
    })

    test('adapter-string-column-into-replace-all-with-value-source-operand-reads-the-result-without-the-adapter', async () => {
        // `replaceAll('R', reviewerCode)` — the replace operand is a VALUE SOURCE (the
        // same bracketAdapter column). The result is a new text, so its leaf has no
        // adapter from the receiver nor from the operand: replace('R-7A2', 'R',
        // 'R-7A2') = 'R-7A2-7A2' reads back as it is. The VS operand emits as the raw
        // column ref (an adapter transforms bound params, not column references).
        const expected = { id: 1, rp: 'R-7A2-7A2' }
        ctx.mockNext({ id: 1, rp: 'R-7A2-7A2' })
        const row = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .select({ id: tProjectReview.id, rp: tProjectReview.reviewerCode.replaceAll('R', tProjectReview.reviewerCode) })
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, replace(reviewer_code, ?1, reviewer_code) as rp from project_review where id = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "R",
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; rp: string }>>()
        expect(row).toEqual(expected)
    })

    // `reviewerCode` as receiver, scoped to review 1. bracketAdapter's write half is
    // a pass-through, so the bound operand is NOT bracketed; the observable adapter
    // effect is that the projected `reviewer` still reads bracketed → '[R-7A2]'
    // while the predicate selects the row. Each pins the per-dialect predicate SQL
    // on an adapter-bearing column.

    test('adapter-string-column-into-starts-with-predicate-in-where', async () => {
        // `startsWith('R-')` as a top-level WHERE predicate on the adapter column. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.startsWith('R-'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code like (?2 || '%') escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "R-",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-contains-predicate', async () => {
        // `contains('7A')` — 'R-7A2' contains '7A' so review 1 is kept. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.contains('7A'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code like ('%' || ?2 || '%') escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "7A",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-ends-with-predicate', async () => {
        // `endsWith('A2')` — 'R-7A2' ends with 'A2'. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.endsWith('A2'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code like ('%' || ?2) escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "A2",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-not-contains-predicate', async () => {
        // `notContains('ZZ')` — 'R-7A2' has no 'ZZ' so review 1 is kept. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.notContains('ZZ'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code not like ('%' || ?2 || '%') escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "ZZ",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-not-starts-with-predicate', async () => {
        // `notStartsWith('ZZ')` — 'R-7A2' does not start with 'ZZ'. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.notStartsWith('ZZ'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code not like (?2 || '%') escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "ZZ",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-not-ends-with-predicate', async () => {
        // `notEndsWith('ZZ')` — 'R-7A2' does not end with 'ZZ'. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.notEndsWith('ZZ'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code not like ('%' || ?2) escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "ZZ",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-like-predicate', async () => {
        // `like('R%')` — 'R-7A2' matches the pattern. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.like('R%'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code like ?2 escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "R%",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-not-like-predicate', async () => {
        // `notLike('ZZ%')` — 'R-7A2' does not match so review 1 is kept. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.notLike('ZZ%'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code not like ?2 escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "ZZ%",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-equals-insensitive-predicate', async () => {
        // `equalsInsensitive('r-7a2')` — case-folded equal to 'R-7A2'. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.equalsInsensitive('r-7a2'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and lower(reviewer_code) = lower(?2)"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "r-7a2",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-not-equals-insensitive-predicate', async () => {
        // `notEqualsInsensitive('zzz')` — case-folded not-equal so review 1 is kept. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.notEqualsInsensitive('zzz'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and lower(reviewer_code) <> lower(?2)"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "zzz",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-like-insensitive-predicate', async () => {
        // `likeInsensitive('r%')` — case-folded pattern matches. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.likeInsensitive('r%'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and lower(reviewer_code) like lower(?2) escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "r%",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-not-like-insensitive-predicate', async () => {
        // `notLikeInsensitive('zz%')` — case-folded pattern does not match so review 1 is kept. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.notLikeInsensitive('zz%'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and lower(reviewer_code) not like lower(?2) escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "zz%",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-contains-insensitive-predicate', async () => {
        // `containsInsensitive('r-7a')` — case-folded substring match. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.containsInsensitive('r-7a'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and lower(reviewer_code) like lower('%' || ?2 || '%') escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "r-7a",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-starts-with-insensitive-predicate', async () => {
        // `startsWithInsensitive('r-')` — case-folded prefix match. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.startsWithInsensitive('r-'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and lower(reviewer_code) like lower(?2 || '%') escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "r-",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-ends-with-insensitive-predicate', async () => {
        // `endsWithInsensitive('a2')` — case-folded suffix match. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.endsWithInsensitive('a2'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and lower(reviewer_code) like lower('%' || ?2) escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "a2",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-not-contains-insensitive-predicate', async () => {
        // `notContainsInsensitive('zzz')` — case-folded substring absent so review 1 is kept. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.notContainsInsensitive('zzz'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and lower(reviewer_code) not like lower('%' || ?2 || '%') escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "zzz",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-not-starts-with-insensitive-predicate', async () => {
        // `notStartsWithInsensitive('zzz')` — case-folded prefix absent. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.notStartsWithInsensitive('zzz'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and lower(reviewer_code) not like lower(?2 || '%') escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "zzz",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-not-ends-with-insensitive-predicate', async () => {
        // `notEndsWithInsensitive('zzz')` — case-folded suffix absent. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.notEndsWithInsensitive('zzz'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and lower(reviewer_code) not like lower('%' || ?2) escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "zzz",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-contains-if-value-predicate', async () => {
        // `containsIfValue('7A')` — present value, substring match. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.containsIfValue('7A'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code like ('%' || ?2 || '%') escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "7A",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-starts-with-if-value-predicate', async () => {
        // `startsWithIfValue('R-')` — present value, prefix match. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.startsWithIfValue('R-'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code like (?2 || '%') escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "R-",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-ends-with-if-value-predicate', async () => {
        // `endsWithIfValue('A2')` — present value, suffix match. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.endsWithIfValue('A2'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code like ('%' || ?2) escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "A2",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-not-contains-if-value-predicate', async () => {
        // `notContainsIfValue('ZZ')` — present value, substring absent so review 1 is kept. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.notContainsIfValue('ZZ'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code not like ('%' || ?2 || '%') escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "ZZ",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-not-starts-with-if-value-predicate', async () => {
        // `notStartsWithIfValue('ZZ')` — present value, prefix absent. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.notStartsWithIfValue('ZZ'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code not like (?2 || '%') escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "ZZ",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-not-ends-with-if-value-predicate', async () => {
        // `notEndsWithIfValue('ZZ')` — present value, suffix absent. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.notEndsWithIfValue('ZZ'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code not like ('%' || ?2) escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "ZZ",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-contains-insensitive-if-value-predicate', async () => {
        // `containsInsensitiveIfValue('r-7a')` — present value, case-folded substring match. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.containsInsensitiveIfValue('r-7a'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and lower(reviewer_code) like lower('%' || ?2 || '%') escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "r-7a",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-starts-with-insensitive-if-value-predicate', async () => {
        // `startsWithInsensitiveIfValue('r-')` — present value, case-folded prefix match. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.startsWithInsensitiveIfValue('r-'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and lower(reviewer_code) like lower(?2 || '%') escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "r-",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-ends-with-insensitive-if-value-predicate', async () => {
        // `endsWithInsensitiveIfValue('a2')` — present value, case-folded suffix match. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.endsWithInsensitiveIfValue('a2'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and lower(reviewer_code) like lower('%' || ?2) escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "a2",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-not-contains-insensitive-if-value-predicate', async () => {
        // `notContainsInsensitiveIfValue('zzz')` — present value, case-folded substring absent so review 1 is kept. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.notContainsInsensitiveIfValue('zzz'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and lower(reviewer_code) not like lower('%' || ?2 || '%') escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "zzz",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-not-starts-with-insensitive-if-value-predicate', async () => {
        // `notStartsWithInsensitiveIfValue('zzz')` — present value, case-folded prefix absent. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.notStartsWithInsensitiveIfValue('zzz'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and lower(reviewer_code) not like lower(?2 || '%') escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "zzz",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('adapter-string-column-into-not-ends-with-insensitive-if-value-predicate', async () => {
        // `notEndsWithInsensitiveIfValue('zzz')` — present value, case-folded suffix absent. The projected reviewer_code reads bracketed.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.notEndsWithInsensitiveIfValue('zzz'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and lower(reviewer_code) not like lower('%' || ?2) escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "zzz",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    // String predicates on an adapter-bearing receiver (reviewer_code): the *IfValue
    // fire/elide twins and the affix-escape variants, all reading through the column's
    // bracket adapter.
    // The remaining `*IfValue` string predicates on the bracket-adapter column
    // `reviewerCode`, each a FIRE + ELIDE twin: a present needle fires the same
    // clause as its non-IfValue sibling above, while `undefined` is no value
    // and the predicate is dropped BEFORE the clause is built (the WHERE keeps
    // only the `id` clause). Followed by the affix-escape matrix — startsWith /
    // endsWith / contains fed a literal needle CONTAINING a LIKE metacharacter
    // (`%` / `_` / `\`), so the string arm escapes it in the bound param. In all
    // cases the predicate receiver is the adapter column; its read reshapes the
    // PROJECTED value only, never the predicate operand.

    test('equals-insensitive-if-value-fire', async () => {
        // `equalsInsensitiveIfValue('r-7a2')` — present value fires
        // `lower(reviewer_code) = lower($n)`; 'R-7A2' case-folds equal so review 1
        // matches. Byte-identical to `equals-insensitive-predicate` bar the elide arm.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.equalsInsensitiveIfValue('r-7a2'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and lower(reviewer_code) = lower(?2)"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "r-7a2",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('equals-insensitive-if-value-elide', async () => {
        // `equalsInsensitiveIfValue(undefined)` — `undefined` is no value, so
        // the predicate is dropped BEFORE the case-fold remap: NO
        // `lower(reviewer_code) = lower($n)` fragment. WHERE keeps only `id`.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.equalsInsensitiveIfValue(undefined))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, reviewer_code as reviewer from project_review where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('not-equals-insensitive-if-value-fire', async () => {
        // `notEqualsInsensitiveIfValue('zzz')` — present value fires
        // `lower(reviewer_code) <> lower($n)`; 'R-7A2' is case-folded not-equal to
        // 'zzz' so review 1 is kept.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.notEqualsInsensitiveIfValue('zzz'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and lower(reviewer_code) <> lower(?2)"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "zzz",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('not-equals-insensitive-if-value-elide', async () => {
        // `notEqualsInsensitiveIfValue(undefined)` — dropped BEFORE the case-fold
        // remap: NO `lower(reviewer_code) <> lower($n)` fragment. WHERE keeps only `id`.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.notEqualsInsensitiveIfValue(undefined))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, reviewer_code as reviewer from project_review where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('like-if-value-fire', async () => {
        // `likeIfValue('R%')` — present value fires `reviewer_code like $n`;
        // 'R-7A2' matches the pattern so review 1 is kept.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.likeIfValue('R%'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code like ?2 escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "R%",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('like-if-value-elide', async () => {
        // `likeIfValue(undefined)` — dropped BEFORE the clause is built: NO
        // `reviewer_code like $n` fragment. WHERE keeps only `id`.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.likeIfValue(undefined))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, reviewer_code as reviewer from project_review where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('not-like-if-value-fire', async () => {
        // `notLikeIfValue('ZZ%')` — present value fires `reviewer_code not like $n`;
        // 'R-7A2' does not match 'ZZ%' so review 1 is kept.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.notLikeIfValue('ZZ%'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code not like ?2 escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "ZZ%",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('not-like-if-value-elide', async () => {
        // `notLikeIfValue(undefined)` — dropped BEFORE the clause is built: NO
        // `reviewer_code not like $n` fragment. WHERE keeps only `id`.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.notLikeIfValue(undefined))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, reviewer_code as reviewer from project_review where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('like-insensitive-if-value-fire', async () => {
        // `likeInsensitiveIfValue('r%')` — present value fires `reviewer_code ilike $n`;
        // the case-folded pattern matches 'R-7A2' so review 1 is kept.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.likeInsensitiveIfValue('r%'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and lower(reviewer_code) like lower(?2) escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "r%",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('like-insensitive-if-value-elide', async () => {
        // `likeInsensitiveIfValue(undefined)` — dropped BEFORE the clause is built: NO
        // `reviewer_code ilike $n` fragment. WHERE keeps only `id`.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.likeInsensitiveIfValue(undefined))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, reviewer_code as reviewer from project_review where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('not-like-insensitive-if-value-fire', async () => {
        // `notLikeInsensitiveIfValue('zz%')` — present value fires
        // `reviewer_code not ilike $n`; the case-folded pattern does not match
        // 'R-7A2' so review 1 is kept.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.notLikeInsensitiveIfValue('zz%'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and lower(reviewer_code) not like lower(?2) escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "zz%",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('not-like-insensitive-if-value-elide', async () => {
        // `notLikeInsensitiveIfValue(undefined)` — dropped BEFORE the clause is built:
        // NO `reviewer_code not ilike $n` fragment. WHERE keeps only `id`.
        const expected = [{ id: 1, reviewer: '[R-7A2]' }]
        ctx.mockNext([{ id: 1, reviewer: 'R-7A2' }])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.notLikeInsensitiveIfValue(undefined))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, reviewer_code as reviewer from project_review where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('starts-with-escape-percent', async () => {
        // `startsWith('R%')` — the literal `%` is escaped in the bound param so it
        // matches literally, not as a wildcard. 'R-7A2' does NOT literally start
        // with 'R%', so the empty set comes back; the escaped param is load-bearing.
        ctx.mockNext([])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.startsWith('R%'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code like (?2 || '%') escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "R\\%",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual([])
    })

    test('starts-with-escape-underscore', async () => {
        // `startsWith('R_')` — the literal `_` is escaped so it matches a literal
        // underscore, not any-single-char. 'R-7A2' starts with 'R-', not 'R_'.
        ctx.mockNext([])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.startsWith('R_'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code like (?2 || '%') escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "R\\_",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual([])
    })

    test('starts-with-escape-backslash', async () => {
        // `startsWith('R\\')` — the literal backslash is itself escaped in the bound
        // param. 'R-7A2' contains no backslash, so the empty set comes back.
        ctx.mockNext([])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.startsWith('R\\'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code like (?2 || '%') escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "R\\\\",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual([])
    })

    test('ends-with-escape-percent', async () => {
        // `endsWith('2%')` — the literal `%` is escaped so it matches literally.
        // 'R-7A2' does NOT literally end with '2%'.
        ctx.mockNext([])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.endsWith('2%'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code like ('%' || ?2) escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "2\\%",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual([])
    })

    test('ends-with-escape-underscore', async () => {
        // `endsWith('_2')` — the literal `_` is escaped so it matches a literal
        // underscore. 'R-7A2' ends with 'A2', not '_2'.
        ctx.mockNext([])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.endsWith('_2'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code like ('%' || ?2) escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "\\_2",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual([])
    })

    test('ends-with-escape-backslash', async () => {
        // `endsWith('x\\y')` — the literal backslash is escaped in the bound param.
        // 'R-7A2' contains no backslash, so the empty set comes back.
        ctx.mockNext([])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.endsWith('x\\y'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code like ('%' || ?2) escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "x\\\\y",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual([])
    })

    test('contains-escape-percent', async () => {
        // `contains('7%A')` — the literal `%` is escaped so it matches literally.
        // 'R-7A2' has no literal '7%A' substring.
        ctx.mockNext([])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.contains('7%A'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code like ('%' || ?2 || '%') escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "7\\%A",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual([])
    })

    test('contains-escape-underscore', async () => {
        // `contains('a_b')` — the literal `_` is escaped so it matches a literal
        // underscore, not any-single-char. 'R-7A2' has no literal 'a_b' substring.
        ctx.mockNext([])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.contains('a_b'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code like ('%' || ?2 || '%') escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "a\\_b",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual([])
    })

    test('contains-escape-backslash', async () => {
        // `contains('a\\b')` — the literal backslash is escaped in the bound param.
        // 'R-7A2' contains no backslash, so the empty set comes back.
        ctx.mockNext([])
        const rows = sync(
            ctx.conn
                .selectFrom(tProjectReview)
                .where(tProjectReview.id.equals(1))
                .where(tProjectReview.reviewerCode.contains('a\\b'))
                .select({ id: tProjectReview.id, reviewer: tProjectReview.reviewerCode })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, reviewer_code as reviewer from project_review where id = ?1 and reviewer_code like ('%' || ?2 || '%') escape '\\'"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "a\\\\b",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; reviewer: string }>>>()
        expect(rows).toEqual([])
    })
})
