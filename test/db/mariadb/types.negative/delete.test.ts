// Compile-time negative tests for DELETE-shaped APIs on the mariadb
// dialect. See `select.test.ts` for the conventions.

import { test, expect } from '../../../lib/testRunner.js'
import type { DBConnection } from '../domain/connection.js'
import { tIssue, tProject, tOrganization, vProjectOverview } from '../domain/connection.js'
import { assertType, type Exact } from '../../../lib/assertType.js'

// `connection` is type-only — the function below is checked by tsc but
// never invoked at runtime, so we don't need a real instance and don't
// open any driver-level resource just to make the file load.
declare const connection: DBConnection

function _typeNegatives() {
    // Rule: where condition must be a boolean value source built from
    // the same table — passing an int does not compile.
    // @ts-expect-error number is not a boolean value source
    void connection.deleteFrom(tIssue).where(123)

    // Rule: deleteFrom requires a table reference; passing a number does
    // not compile.
    // @ts-expect-error 1 is not a table reference
    void connection.deleteFrom(1)

    // Rule: where(...) must take a boolean value source. An int column
    // reference from the same table is not boolean.
    // @ts-expect-error int column is not a boolean value source
    void connection.deleteFrom(tIssue).where(tIssue.priority)

    // Rule: equalsIfValue keeps the column's underlying type — passing a
    // string where int is expected is rejected.
    // @ts-expect-error string passed where number | null | undefined expected
    void connection.deleteFrom(tIssue).where(tIssue.priority.equalsIfValue('high'))

    // Rule: the columns map passed to returning({...}) cannot reference
    // properties that don't exist on the table.
    void connection.deleteFrom(tProject).where(tProject.id.equals(1)).returning({
        id:   tProject.id,
        // @ts-expect-error 'nonExistent' is not a column of tProject
        bad:  tProject.nonExistent,
    })

    // Note: DELETE … USING IS supported on mariadb — no negative test
    // for `.using(...)` here; the compile-time negative lives in the
    // `types.negative` suite of the dialects that exclude it.
    // Rule: `executeDeleteNoneOrOne` / `executeDeleteOne` / `executeDeleteMany`
    // are RETURNING executors — they resolve the projected row(s), so they live on
    // the interface reached through `returning(...)` / `returningOneColumn(...)`. A
    // bare delete (no RETURNING) exposes only the count-only `executeDelete(min?, max?)`;
    // reaching any of the row-returning variants without a returning clause does not
    // compile.
    // @ts-expect-error executeDeleteNoneOrOne needs a RETURNING clause; it is not on a bare delete
    void connection.deleteFrom(tIssue).where(tIssue.id.equals(1)).executeDeleteNoneOrOne()
    // @ts-expect-error executeDeleteOne needs a RETURNING clause; it is not on a bare delete
    void connection.deleteFrom(tIssue).where(tIssue.id.equals(1)).executeDeleteOne()
    // @ts-expect-error executeDeleteMany needs a RETURNING clause; it is not on a bare delete
    void connection.deleteFrom(tIssue).where(tIssue.id.equals(1)).executeDeleteMany()

    // Positive control: the count-only `executeDelete()` IS on a bare delete and
    // must keep compiling — proving the guard above is scoped to the row executors.
    void connection.deleteFrom(tIssue).where(tIssue.id.equals(1)).executeDelete()

    // Rule: the target of deleteFrom must be a table; a view is rejected.
    void connection.deleteFrom(tProject)
    // @ts-expect-error a view is not a table, so it cannot be the target of deleteFrom
    void connection.deleteFrom(vProjectOverview)

    // Rule: deleteFrom(...) protects against a missing where: it is not executable until
    // where(...) is given; deleteAllowingNoWhereFrom(...) lifts that.
    void connection.deleteAllowingNoWhereFrom(tIssue).executeDelete()
    const executeDeleteMessage4 = connection.deleteFrom(tIssue).executeDelete
    assertType<Exact<typeof executeDeleteMessage4, { "executeDelete needs a where first: add where(...), or start with deleteAllowingNoWhereFrom(...) to delete every row": never }>>()
    // @ts-expect-error deleteFrom(...) without where exposes no executeDelete
    void connection.deleteFrom(tIssue).executeDelete()
    void connection.deleteAllowingNoWhereFrom(tIssue).returning({ id: tIssue.id })
    const returningMessage5 = connection.deleteFrom(tIssue).returning
    assertType<Exact<typeof returningMessage5, { "returning needs a where first: add where(...), or start with deleteAllowingNoWhereFrom(...) to delete every row": never }>>()
    // @ts-expect-error deleteFrom(...) without where exposes no returning
    void connection.deleteFrom(tIssue).returning({ id: tIssue.id })

    // Rule: where(...) can be called several times; the conditions are joined with and. The query
    // has no chain-level and(...) / or(...): conditions combine inside the expression.
    void connection.deleteFrom(tIssue).where(tIssue.id.equals(1)).where(tIssue.priority.equals(2))
    // @ts-expect-error and(...) is not a method of the query: call where(...) again
    void connection.deleteFrom(tIssue).where(tIssue.id.equals(1)).and(tIssue.priority.equals(2))

    // Rule: where(...) reads only the tables of the delete; a table becomes readable once
    // added with using(...).
    void connection.deleteFrom(tIssue).using(tProject).where(tProject.id.equals(tIssue.projectId))
    // @ts-expect-error tProject is not part of the delete, so where cannot read it
    void connection.deleteFrom(tIssue).where(tProject.id.equals(1))
    // Rule: valuesForInsert() columns are not readable in a delete.
    // @ts-expect-error valuesForInsert() columns are not readable in the where of a delete
    void connection.deleteFrom(tIssue).where(tIssue.valuesForInsert().id.equals(1))

    // Rule: MariaDB has no returning in a delete with using, so it isn't there.
    const returningInDeleteUsing = connection.deleteFrom(tIssue).using(tProject).where(tProject.id.equals(tIssue.projectId)).returning
    assertType<
        Exact<
            typeof returningInDeleteUsing,
            { 'returning in a delete with using is not available on MariaDB; it is on Oracle, PostgreSQL, SQLite and SQL Server': never }
        >
    >()
    // @ts-expect-error deleteFrom(...).using(...) exposes no returning
    void connection.deleteFrom(tIssue).using(tProject).where(tProject.id.equals(tIssue.projectId)).returning({ n: tIssue.title })
    // @ts-expect-error deleteFrom(...).using(...) exposes no returningOneColumn
    void connection.deleteFrom(tIssue).using(tProject).where(tProject.id.equals(tIssue.projectId)).returningOneColumn(tIssue.title)
    // Rule: returning(...) reads only the tables of the delete.
    // @ts-expect-error tProject is not part of the delete, so returning cannot read it
    void connection.deleteFrom(tIssue).where(tIssue.id.equals(1)).returning({ n: tProject.name })
    // @ts-expect-error tProject is not part of the delete, so returningOneColumn cannot read it
    void connection.deleteFrom(tIssue).where(tIssue.id.equals(1)).returningOneColumn(tProject.name)
    // Rule: oldValues() columns are readable in the returning of an update only, not of a delete.
    // @ts-expect-error oldValues() columns are not readable in the returning of a delete
    void connection.deleteFrom(tProject).where(tProject.id.equals(1)).returning({ n: tProject.oldValues().name })
    // Rule: the on(...) condition of a join reads only the tables already in the delete.
    void connection.deleteFrom(tIssue).join(tProject).on(tProject.id.equals(tIssue.projectId)).where(tProject.archivedAt.isNotNull())
    // @ts-expect-error tOrganization is not part of the delete, so the on condition cannot read it
    void connection.deleteFrom(tIssue).join(tProject).on(tOrganization.id.equals(tProject.organizationId))
}

test('delete-negative-types', () => {
    expect(typeof _typeNegatives).toBe('function')
})
