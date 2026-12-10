// Compile-time negative tests for the dialect surface of SQLite: the
// members other databases offer that SqliteConnection must not. These never
// execute any SQL — the value of the test is that `validate:tests` (tsc)
// rejects each `@ts-expect-error` line. If the library stops rejecting one of
// these (for instance because a database-specific member was moved to a
// shared class), the directive becomes "unused" and the build fails with
// `TS2578` — exactly the regression signal we want.
//
// Each rejected line sits next to a positive control that compiles: the same
// chain up to the rejected member, or a sibling member SQLite offers.
//
// Every `@ts-expect-error` MUST be accompanied by a comment naming the rule it
// enforces. DESIGN §6.

import { test, expect } from '../../../lib/testRunner.js'
import { Table } from '#ts-sql-query'
import { DBConnection, tIssue, tOrganization, tProject } from '../domain/connection.js'
import { assertType, type Exact } from '../../../lib/assertType.js'

// `connection` is type-only — the function below is checked by tsc but
// never invoked at runtime.
declare const connection: DBConnection

// The body of `_typeNegatives` is checked by tsc but never executed at
// runtime.
function _typeNegatives() {
    // ---- Connection: a boolean as a value of a fragment

    // Positive control: a boolean is a value of a fragment.
    void connection.fragmentWithType('int', 'required').sql`coalesce(${tIssue.id.equals(1)}, 0)`

    // Rule: booleanAsValue is only of SQL Server and Oracle: here a boolean is written the same where a value goes.
    // @ts-expect-error booleanAsValue does not exist on SqliteConnection
    void connection.booleanAsValue(tIssue.id.equals(1))

    // ---- Connection: aggregate functions and value builders

    // Positive control: the string aggregate without DISTINCT.
    void connection.stringConcat(tProject.name)

    // Positive control: the one-argument DISTINCT string aggregate.
    void connection.stringConcatDistinct(tProject.name)

    // Rule: SQLite's group_concat(DISTINCT x) takes no separator, so
    // stringConcatDistinct has only the one-argument form.
    // @ts-expect-error stringConcatDistinct takes no separator on SQLite
    void connection.stringConcatDistinct(tProject.name, ', ')

    // Positive control: a sibling no-argument value builder.
    void connection.currentDate()

    // Rule: SQLite has no DEFAULT keyword usable as a value, so default() is not
    // offered.
    // @ts-expect-error default does not exist on SqliteConnection
    void connection.default()

    // ---- Connection subclass: protected members

    class _ConnectionSurface extends DBConnection {
        // Rule: keeping the upper case SQL Server gives a uuid is only of SqlServerConnection.
        // @ts-expect-error useUpperCaseUuid is not declared on SqliteConnection
        protected override useUpperCaseUuid = true

        // Rule: declaring that the session computes the set with the row before the update is only of MariaDBConnection.
        // @ts-expect-error useSimultaneousAssignment is not declared on SqliteConnection
        protected override useSimultaneousAssignment = true

        // Positive control: protected members every connection has.
        protected override compatibilityVersion = 1
        callProcedure = () => this.executeProcedure('refresh_stats', [])

        // Rule: SQLite has no sequences, so SqliteConnection has no sequence(...).
        // @ts-expect-error sequence does not exist on SqliteConnection
        issueIdSeq = this.sequence('issue_id_seq', 'int')

        // Positive control: the platform-dependent round opt-out (the scale of roundn) is declared here too.
        protected override usePlatformDependentRound = true

        // Rule: the native NULL handling of minValue/maxValue is not configurable on SqliteConnection.
        // @ts-expect-error ignoreNullInMinAndMaxValue is not declared on SqliteConnection
        protected override ignoreNullInMinAndMaxValue = true




        // Rule: the NULL-ignoring concatenation opt-out is not part of SqliteConnection.
        // @ts-expect-error ignoreNullInConcat is not declared on SqliteConnection
        protected override ignoreNullInConcat = true

        // Rule: the collation of replace is not configurable on SqliteConnection.
        // @ts-expect-error replaceCollation is not declared on SqliteConnection
        protected override replaceCollation = 'binary'

        // Rule: the collation of the insensitive replace is not configurable on SqliteConnection.
        // @ts-expect-error replaceInsensitiveCollation is not declared on SqliteConnection
        protected override replaceInsensitiveCollation = 'binary_ci'

        // Rule: the trailing-blanks rule of length is not configurable on SqliteConnection.
        // @ts-expect-error excludeTrailingBlanksInLength is not declared on SqliteConnection
        protected override excludeTrailingBlanksInLength = true
    }
    void _ConnectionSurface

    // ---- Table subclass: protected members

    class _TableSurface extends Table<DBConnection, '_TableSurface'> {
        // Positive control: the autogenerated primary key without a sequence.
        code = this.autogeneratedPrimaryKey('code', 'int')

        // Rule: SQLite has no sequences, so a primary key cannot be generated by one.
        // @ts-expect-error autogeneratedPrimaryKeyBySequence is not available on SQLite
        id = this.autogeneratedPrimaryKeyBySequence('id', 'issue_id_seq', 'int')
        constructor() { super('table_surface') }
    }
    void _TableSurface

    // ---- Table: database-specific members

    // Positive control: a sibling member that derives a view of the table.
    void tProject.forUseInLeftJoin()

    // Rule: SqliteConnection does not offer oldValues() (the row before the UPDATE, read in
    // RETURNING).
    // @ts-expect-error oldValues is not available on SQLite
    void tProject.oldValues()

    // ---- Select builder

    const issuesOfProject1 = connection.selectFrom(tIssue).where(tIssue.projectId.equals(1)).select({ id: tIssue.id })
    const issuesOfProject2 = connection.selectFrom(tIssue).where(tIssue.projectId.equals(2)).select({ id: tIssue.id })

    // Positive control: the compound operators without ALL.
    void issuesOfProject1.intersect(issuesOfProject2)
    void issuesOfProject1.except(issuesOfProject2)
    void issuesOfProject1.minus(issuesOfProject2)

    // Rule: SQLite has no INTERSECT ALL.
    const intersectAllMessage1 = issuesOfProject1.intersectAll
    assertType<Exact<typeof intersectAllMessage1, { "intersectAll is not available on SQLite; it is on MariaDB, MySQL, Oracle and PostgreSQL": never }>>()
    // @ts-expect-error intersectAll is not available on SQLite
    void issuesOfProject1.intersectAll(issuesOfProject2)

    // Rule: SQLite has no EXCEPT ALL.
    const exceptAllMessage2 = issuesOfProject1.exceptAll
    assertType<Exact<typeof exceptAllMessage2, { "exceptAll is not available on SQLite; it is on MariaDB, MySQL, Oracle and PostgreSQL": never }>>()
    // @ts-expect-error exceptAll is not available on SQLite
    void issuesOfProject1.exceptAll(issuesOfProject2)

    // Rule: SQLite has no EXCEPT ALL (minusAll is its alias).
    const minusAllMessage3 = issuesOfProject1.minusAll
    assertType<Exact<typeof minusAllMessage3, { "minusAll is not available on SQLite; it is on MariaDB, MySQL, Oracle and PostgreSQL": never }>>()
    // @ts-expect-error minusAll is not available on SQLite
    void issuesOfProject1.minusAll(issuesOfProject2)

    const issuesSelect = connection.selectFrom(tIssue)

    // Positive control: the same select, filtered with where.
    void issuesSelect.where(tIssue.parentId.isNull())

    // Rule: START WITH / CONNECT BY hierarchical queries are not part of SQLite.
    const startWithMessage4 = issuesSelect.startWith
    assertType<Exact<typeof startWithMessage4, { "startWith is not available on SQLite; it is on Oracle. For a hierarchical query, use a recursive union: recursiveUnionAll(...) or recursiveUnionAllOn(...)": never }>>()
    // @ts-expect-error startWith is not available on SQLite
    void issuesSelect.startWith(tIssue.parentId.isNull())

    // Rule: START WITH / CONNECT BY hierarchical queries are not part of SQLite.
    const connectByMessage5 = issuesSelect.connectBy
    assertType<Exact<typeof connectByMessage5, { "connectBy is not available on SQLite; it is on Oracle. For a hierarchical query, use a recursive union: recursiveUnionAll(...) or recursiveUnionAllOn(...)": never }>>()
    // @ts-expect-error connectBy is not available on SQLite
    void issuesSelect.connectBy(() => tIssue.id.isNotNull())

    // Rule: START WITH / CONNECT BY hierarchical queries are not part of SQLite.
    const connectByNoCycleMessage6 = issuesSelect.connectByNoCycle
    assertType<Exact<typeof connectByNoCycleMessage6, { "connectByNoCycle is not available on SQLite; it is on Oracle. For a hierarchical query, use a recursive union: recursiveUnionAll(...) or recursiveUnionAllOn(...)": never }>>()
    // @ts-expect-error connectByNoCycle is not available on SQLite
    void issuesSelect.connectByNoCycle(() => tIssue.id.isNotNull())

    // ---- Insert builder

    const insertOrg = connection.insertInto(tOrganization).values({ name: 'Acme', plan: 'free' })

    // Positive control: a single-row insert returns its generated id.
    void insertOrg.returningLastInsertedId()

    // Rule: SQLite's ON CONFLICT names the conflicting columns, never a constraint,
    // so onConflictOnConstraint is not offered; use onConflictOn(...).
    const onConflictOnConstraintMessage7 = insertOrg.onConflictOnConstraint
    assertType<Exact<typeof onConflictOnConstraintMessage7, { "onConflictOnConstraint is not available on SQLite; it is on PostgreSQL. Give the columns of the conflict with onConflictOn(...)": never }>>()
    // @ts-expect-error onConflictOnConstraint is not available on SQLite
    void insertOrg.onConflictOnConstraint(connection.rawFragment`organization_name_key`)

    // ---- Update builder

    // Positive control: the extra table of an UPDATE goes in from(...).
    void connection.update(tProject).from(tOrganization)

    // Rule: SqliteConnection takes the extra tables of an UPDATE in from(...), not in
    // a join.
    const joinMessage8 = connection.update(tProject).join
    assertType<Exact<typeof joinMessage8, { "join right after the table of an update is not available on SQLite; it is on MariaDB and MySQL. Add the other table with from(...), and join after it if needed": never }>>()
    // @ts-expect-error join is not available on an UPDATE on SQLite
    void connection.update(tProject).join(tOrganization)

    // Rule: SqliteConnection takes the extra tables of an UPDATE in from(...), not in
    // a join.
    const innerJoinMessage9 = connection.update(tProject).innerJoin
    assertType<Exact<typeof innerJoinMessage9, { "join right after the table of an update is not available on SQLite; it is on MariaDB and MySQL. Add the other table with from(...), and join after it if needed": never }>>()
    // @ts-expect-error innerJoin is not available on an UPDATE on SQLite
    void connection.update(tProject).innerJoin(tOrganization)

    // Rule: SqliteConnection takes the extra tables of an UPDATE in from(...), not in
    // a join.
    const leftJoinMessage10 = connection.update(tProject).leftJoin
    assertType<Exact<typeof leftJoinMessage10, { "join right after the table of an update is not available on SQLite; it is on MariaDB and MySQL. Add the other table with from(...), and join after it if needed": never }>>()
    // @ts-expect-error leftJoin is not available on an UPDATE on SQLite
    void connection.update(tProject).leftJoin(tOrganization.forUseInLeftJoin())

    // Rule: SqliteConnection takes the extra tables of an UPDATE in from(...), not in
    // a join.
    const leftOuterJoinMessage11 = connection.update(tProject).leftOuterJoin
    assertType<Exact<typeof leftOuterJoinMessage11, { "join right after the table of an update is not available on SQLite; it is on MariaDB and MySQL. Add the other table with from(...), and join after it if needed": never }>>()
    // @ts-expect-error leftOuterJoin is not available on an UPDATE on SQLite
    void connection.update(tProject).leftOuterJoin(tOrganization.forUseInLeftJoin())

    // Positive control: the same rule on an UPDATE allowed to have no WHERE.
    void connection.updateAllowingNoWhere(tProject).from(tOrganization)

    // Rule: SqliteConnection takes the extra tables of an UPDATE in from(...), not in
    // a join, also when the UPDATE is allowed to have no WHERE.
    const joinMessage12 = connection.updateAllowingNoWhere(tProject).join
    assertType<Exact<typeof joinMessage12, { "join right after the table of an update is not available on SQLite; it is on MariaDB and MySQL. Add the other table with from(...), and join after it if needed": never }>>()
    // @ts-expect-error join is not available on an UPDATE on SQLite
    void connection.updateAllowingNoWhere(tProject).join(tOrganization)

    // ---- Delete builder

    // Positive control: the other table of a DELETE reached through a subquery.
    void connection.deleteFrom(tIssue).where(tIssue.projectId.in(connection.selectFrom(tProject).where(tProject.archivedAt.isNotNull()).selectOneColumn(tProject.id)))

    // Rule: SQLite's DELETE takes no extra tables, so using is not offered.
    const usingMessage13 = connection.deleteFrom(tIssue).using
    assertType<Exact<typeof usingMessage13, { "using in a delete is not available on SQLite; it is on MariaDB, MySQL, Oracle, PostgreSQL and SQL Server. Refer to the other table with a subquery in the where": never }>>()
    // @ts-expect-error using is not available on a DELETE on SQLite
    void connection.deleteFrom(tIssue).using(tProject)

    // Rule: SQLite's DELETE takes no extra tables, so using is not offered,
    // also when the DELETE is allowed to have no WHERE.
    const usingMessage14 = connection.deleteAllowingNoWhereFrom(tIssue).using
    assertType<Exact<typeof usingMessage14, { "using in a delete is not available on SQLite; it is on MariaDB, MySQL, Oracle, PostgreSQL and SQL Server. Refer to the other table with a subquery in the where": never }>>()
    // @ts-expect-error using is not available on a DELETE on SQLite
    void connection.deleteAllowingNoWhereFrom(tIssue).using(tProject)

    // Rule: SQLite's DELETE takes no extra tables, so join is not offered.
    const joinMessage15 = connection.deleteFrom(tIssue).join
    assertType<Exact<typeof joinMessage15, { "join in a delete is not available on SQLite; it is on MariaDB and MySQL. Refer to the other table with a subquery in the where": never }>>()
    // @ts-expect-error join is not available on a DELETE on SQLite
    void connection.deleteFrom(tIssue).join(tProject)

    // Rule: SqliteConnection doesn't write a join right after the table of a DELETE (a join after using(...) is fine).
    const innerJoinMessage16 = connection.deleteFrom(tIssue).innerJoin
    assertType<Exact<typeof innerJoinMessage16, { "join in a delete is not available on SQLite; it is on MariaDB and MySQL. Refer to the other table with a subquery in the where": never }>>()
    // @ts-expect-error innerJoin is not available on a DELETE on SQLite
    void connection.deleteFrom(tIssue).innerJoin(tProject)

    // Rule: SqliteConnection doesn't write a join right after the table of a DELETE (a join after using(...) is fine).
    const leftJoinMessage17 = connection.deleteFrom(tIssue).leftJoin
    assertType<Exact<typeof leftJoinMessage17, { "join in a delete is not available on SQLite; it is on MariaDB and MySQL. Refer to the other table with a subquery in the where": never }>>()
    // @ts-expect-error leftJoin is not available on a DELETE on SQLite
    void connection.deleteFrom(tIssue).leftJoin(tProject.forUseInLeftJoin())

    // Rule: SqliteConnection doesn't write a join right after the table of a DELETE (a join after using(...) is fine).
    const leftOuterJoinMessage18 = connection.deleteFrom(tIssue).leftOuterJoin
    assertType<Exact<typeof leftOuterJoinMessage18, { "join in a delete is not available on SQLite; it is on MariaDB and MySQL. Refer to the other table with a subquery in the where": never }>>()
    // @ts-expect-error leftOuterJoin is not available on a DELETE on SQLite
    void connection.deleteFrom(tIssue).leftOuterJoin(tProject.forUseInLeftJoin())

    // Rule: SqliteConnection doesn't write a join right after the table of a DELETE (a join after using(...) is fine), also when the
    // DELETE is allowed to have no WHERE.
    const joinMessage19 = connection.deleteAllowingNoWhereFrom(tIssue).join
    assertType<Exact<typeof joinMessage19, { "join in a delete is not available on SQLite; it is on MariaDB and MySQL. Refer to the other table with a subquery in the where": never }>>()
    // @ts-expect-error join is not available on a DELETE on SQLite
    void connection.deleteAllowingNoWhereFrom(tIssue).join(tProject)
}

test('dialect-surface-negative-types', () => {
    expect(typeof _typeNegatives).toBe('function')
})
