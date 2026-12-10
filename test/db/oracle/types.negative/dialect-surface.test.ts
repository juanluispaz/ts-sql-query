// Compile-time negative tests for the dialect surface of Oracle: the
// members other databases offer that OracleConnection must not. These never
// execute any SQL — the value of the test is that `validate:tests` (tsc)
// rejects each `@ts-expect-error` line. If the library stops rejecting one of
// these (for instance because a database-specific member was moved to a
// shared class), the directive becomes "unused" and the build fails with
// `TS2578` — exactly the regression signal we want.
//
// Each rejected line sits next to a positive control that compiles: the same
// chain up to the rejected member, or a sibling member Oracle offers.
//
// Every `@ts-expect-error` MUST be accompanied by a comment naming the rule it
// enforces. DESIGN §6.

import { test, expect } from '../../../lib/testRunner.js'
import { DBConnection, tIssue, tOrganization, tProject } from '../domain/connection.js'
import { assertType, type Exact } from '../../../lib/assertType.js'

// `connection` is type-only — the function below is checked by tsc but
// never invoked at runtime.
declare const connection: DBConnection

// The body of `_typeNegatives` is checked by tsc but never executed at
// runtime.
function _typeNegatives() {
    // ---- Connection: a boolean as a value of a fragment

    // Positive control: a boolean, whose optionality it keeps.
    void connection.booleanAsValue(tIssue.id.equals(1))

    // Rule: a condition of an IfValue method may have no value, so there is nothing to write.
    // @ts-expect-error a condition that may have no value isn't a boolean
    void connection.booleanAsValue(tIssue.id.equalsIfValue(1))

    // Rule: booleanAsValue takes a boolean.
    // @ts-expect-error an int isn't a boolean
    void connection.booleanAsValue(tIssue.id)

    // ---- Connection: aggregate functions and value builders

    // Positive control: the array aggregates without DISTINCT.
    void connection.aggregateAsArray({ id: tProject.id })
    void connection.aggregateAsArrayOfOneColumn(tProject.id)

    // Rule: OracleConnection does not offer the DISTINCT form of the array aggregate.
    // @ts-expect-error aggregateAsArrayDistinct does not exist on OracleConnection
    void connection.aggregateAsArrayDistinct({ id: tProject.id })

    // Rule: OracleConnection does not offer the DISTINCT form of the one-column array aggregate.
    // @ts-expect-error aggregateAsArrayOfOneColumnDistinct does not exist on OracleConnection
    void connection.aggregateAsArrayOfOneColumnDistinct(tProject.id)

    // ---- Connection subclass: protected members

    class _ConnectionSurface extends DBConnection {
        // Rule: keeping the upper case SQL Server gives a uuid is only of SqlServerConnection.
        // @ts-expect-error useUpperCaseUuid is not declared on OracleConnection
        protected override useUpperCaseUuid = true

        // Rule: declaring that the session computes the set with the row before the update is only of MariaDBConnection.
        // @ts-expect-error useSimultaneousAssignment is not declared on OracleConnection
        protected override useSimultaneousAssignment = true

        // Positive control: protected members every connection has.
        protected override compatibilityVersion = 1
        callProcedure = () => this.executeProcedure('refresh_stats', [])

        // Positive control: the platform-dependent round opt-out (the scale of roundn) is declared here too.
        protected override usePlatformDependentRound = true

        // Rule: the native NULL handling of minValue/maxValue is not configurable on OracleConnection.
        // @ts-expect-error ignoreNullInMinAndMaxValue is not declared on OracleConnection
        protected override ignoreNullInMinAndMaxValue = true



        // Rule: the trailing-blanks rule of length is not configurable on OracleConnection.
        // @ts-expect-error excludeTrailingBlanksInLength is not declared on OracleConnection
        protected override excludeTrailingBlanksInLength = true


        // Rule: Oracle stores date/time values in a date/time data type, so the integer
        // reading rule is not part of OracleConnection.
        // @ts-expect-error treatUnexpectedIntegerDateTimeAsJulian is not declared on OracleConnection
        protected override treatUnexpectedIntegerDateTimeAsJulian = true

        // Rule: Oracle stores date/time values in a date/time data type, so the string
        // reading rule is not part of OracleConnection.
        // @ts-expect-error treatUnexpectedStringDateTimeAsUTC is not declared on OracleConnection
        protected override treatUnexpectedStringDateTimeAsUTC = true

        // Rule: Oracle stores date/time values in a date/time data type, so the unix-time
        // reading rule is not part of OracleConnection.
        // @ts-expect-error unexpectedUnixDateTimeAreMilliseconds is not declared on OracleConnection
        protected override unexpectedUnixDateTimeAreMilliseconds = true

        // Rule: Oracle stores date/time values in a date/time data type, so the storage
        // format hook is not part of OracleConnection.
        // @ts-expect-error getDateTimeFormat is not declared on OracleConnection
        protected override getDateTimeFormat() { return 'TEXT' as const }
    }
    void _ConnectionSurface

    // ---- Table: database-specific members

    // Positive control: a sibling member that derives a view of the table.
    void tProject.forUseInLeftJoin()

    // Rule: OracleConnection does not offer oldValues() (the row before the UPDATE, read in
    // RETURNING).
    // @ts-expect-error oldValues is not available on Oracle
    void tProject.oldValues()

    // Rule: Oracle has no ON CONFLICT / ON DUPLICATE KEY upsert, so valuesForInsert()
    // (the inserted row inside the upsert) is not offered.
    // @ts-expect-error valuesForInsert is not available on Oracle
    void tProject.valuesForInsert()

    // ---- Select builder

    const issueTreeRoot = connection.selectFrom(tIssue).where(tIssue.parentId.isNull()).select({ id: tIssue.id, parentId: tIssue.parentId })

    // Positive control: the recursive CTE joined with UNION ALL.
    void issueTreeRoot.recursiveUnionAll((parent) => connection.selectFrom(tIssue).join(parent).on(tIssue.parentId.equals(parent.id)).select({ id: tIssue.id, parentId: tIssue.parentId }))
    void issueTreeRoot.recursiveUnionAllOn((child) => child.parentId.equals(tIssue.id))

    // Rule: Oracle accepts only UNION ALL between the members of a recursive CTE,
    // so recursiveUnion is not offered.
    const recursiveUnionMessage1 = issueTreeRoot.recursiveUnion
    assertType<Exact<typeof recursiveUnionMessage1, { "recursiveUnion is not available on Oracle; it is on MariaDB, MySQL, PostgreSQL and SQLite. Oracle and SQL Server take only union all in a recursive query: use recursiveUnionAll(...)": never }>>()
    // @ts-expect-error recursiveUnion is not available on Oracle
    void issueTreeRoot.recursiveUnion(() => connection.selectFrom(tIssue).select({ id: tIssue.id, parentId: tIssue.parentId }))

    // Rule: Oracle accepts only UNION ALL between the members of a recursive CTE,
    // so recursiveUnionOn is not offered.
    const recursiveUnionOnMessage2 = issueTreeRoot.recursiveUnionOn
    assertType<Exact<typeof recursiveUnionOnMessage2, { "recursiveUnionOn is not available on Oracle; it is on MariaDB, MySQL, PostgreSQL and SQLite. Oracle and SQL Server take only union all in a recursive query: use recursiveUnionAllOn(...)": never }>>()
    // @ts-expect-error recursiveUnionOn is not available on Oracle
    void issueTreeRoot.recursiveUnionOn(() => tIssue.id.isNotNull())

    // Positive control: an uncorrelated select used as a WITH view.
    void connection.selectFrom(tIssue).select({ id: tIssue.id }).forUseInQueryAs('issueIds')

    const issuesOfOuterProject = connection.subSelectUsing(tProject).from(tIssue).where(tIssue.projectId.equals(tProject.id)).select({ id: tIssue.id })

    // Rule: Oracle cannot reference the outer query from inside a WITH, so a
    // correlated select is not offered as a WITH view.
    const forUseInQueryAsMessage3 = issuesOfOuterProject.forUseInQueryAs
    assertType<Exact<typeof forUseInQueryAsMessage3, { "forUseInQueryAs of a select that refers to tables of the outer query is not available on Oracle; it is on MySQL, PostgreSQL and SQLite": never }>>()
    // @ts-expect-error forUseInQueryAs is not available on a correlated select on Oracle
    void issuesOfOuterProject.forUseInQueryAs('projectIssueIds')

    // ---- Insert builder

    const insertOrg = connection.insertInto(tOrganization).values({ name: 'Acme', plan: 'free' })

    // Positive control: a single-row insert returns its generated id.
    void insertOrg.returningLastInsertedId()

    // Rule: Oracle has no ON CONFLICT DO NOTHING / INSERT IGNORE form.
    const onConflictDoNothingMessage4 = insertOrg.onConflictDoNothing
    assertType<Exact<typeof onConflictDoNothingMessage4, { "onConflictDoNothing is not available on Oracle; it is on MariaDB, MySQL, PostgreSQL and SQLite": never }>>()
    // @ts-expect-error onConflictDoNothing is not available on Oracle
    void insertOrg.onConflictDoNothing()

    // Rule: Oracle has no ON CONFLICT DO UPDATE / ON DUPLICATE KEY UPDATE form.
    const onConflictDoUpdateSetMessage5 = insertOrg.onConflictDoUpdateSet
    assertType<Exact<typeof onConflictDoUpdateSetMessage5, { "onConflictDoUpdateSet is not available on Oracle; it is on MariaDB, MySQL, PostgreSQL and SQLite": never }>>()
    // @ts-expect-error onConflictDoUpdateSet is not available on Oracle
    void insertOrg.onConflictDoUpdateSet({ plan: 'pro' })

    // Rule: Oracle has no ON CONFLICT DO UPDATE / ON DUPLICATE KEY UPDATE form.
    const onConflictDoUpdateSetIfValueMessage6 = insertOrg.onConflictDoUpdateSetIfValue
    assertType<Exact<typeof onConflictDoUpdateSetIfValueMessage6, { "onConflictDoUpdateSetIfValue is not available on Oracle; it is on MariaDB, MySQL, PostgreSQL and SQLite": never }>>()
    // @ts-expect-error onConflictDoUpdateSetIfValue is not available on Oracle
    void insertOrg.onConflictDoUpdateSetIfValue({ plan: 'pro' })

    // Rule: Oracle has no ON CONFLICT DO UPDATE / ON DUPLICATE KEY UPDATE form.
    const onConflictDoUpdateDynamicSetMessage7 = insertOrg.onConflictDoUpdateDynamicSet
    assertType<Exact<typeof onConflictDoUpdateDynamicSetMessage7, { "onConflictDoUpdateDynamicSet is not available on Oracle; it is on MariaDB, MySQL, PostgreSQL and SQLite": never }>>()
    // @ts-expect-error onConflictDoUpdateDynamicSet is not available on Oracle
    void insertOrg.onConflictDoUpdateDynamicSet()

    // Rule: Oracle has no ON CONFLICT clause, so onConflictOn is not offered.
    const onConflictOnMessage8 = insertOrg.onConflictOn
    assertType<Exact<typeof onConflictOnMessage8, { "onConflictOn is not available on Oracle; it is on PostgreSQL and SQLite": never }>>()
    // @ts-expect-error onConflictOn is not available on Oracle
    void insertOrg.onConflictOn(tOrganization.name)

    // Rule: Oracle has no ON CONFLICT clause, so onConflictOnConstraint is not offered.
    const onConflictOnConstraintMessage9 = insertOrg.onConflictOnConstraint
    assertType<Exact<typeof onConflictOnConstraintMessage9, { "onConflictOnConstraint is not available on Oracle; it is on PostgreSQL": never }>>()
    // @ts-expect-error onConflictOnConstraint is not available on Oracle
    void insertOrg.onConflictOnConstraint(connection.rawFragment`organization_name_key`)

    const insertOrgFromSelect = connection.insertInto(tOrganization).from(connection.selectFrom(tOrganization).select({ name: tOrganization.name, plan: tOrganization.plan }))

    // Positive control: the same INSERT ... SELECT, executed without RETURNING.
    void insertOrgFromSelect.executeInsert()

    // Rule: Oracle's RETURNING cannot be used with INSERT ... SELECT.
    const returningMessage10 = insertOrgFromSelect.returning
    assertType<Exact<typeof returningMessage10, { "returning in an insert from a select is not available on Oracle; it is on MariaDB, PostgreSQL, SQLite and SQL Server": never }>>()
    // @ts-expect-error returning is not available on an INSERT ... SELECT on Oracle
    void insertOrgFromSelect.returning({ id: tOrganization.id })

    // Rule: Oracle's RETURNING cannot be used with INSERT ... SELECT.
    const returningOneColumnMessage11 = insertOrgFromSelect.returningOneColumn
    assertType<Exact<typeof returningOneColumnMessage11, { "returningOneColumn in an insert from a select is not available on Oracle; it is on MariaDB, PostgreSQL, SQLite and SQL Server": never }>>()
    // @ts-expect-error returningOneColumn is not available on an INSERT ... SELECT on Oracle
    void insertOrgFromSelect.returningOneColumn(tOrganization.id)

    // Rule: Oracle's RETURNING cannot be used with INSERT ... SELECT, so the
    // generated ids cannot be reported.
    const returningLastInsertedIdMessage12 = insertOrgFromSelect.returningLastInsertedId
    assertType<Exact<typeof returningLastInsertedIdMessage12, { "returningLastInsertedId in an insert from a select is not available on Oracle; it is on MariaDB, PostgreSQL, SQLite and SQL Server": never }>>()
    // @ts-expect-error returningLastInsertedId is not available on an INSERT ... SELECT on Oracle
    void insertOrgFromSelect.returningLastInsertedId()

    // ---- Update builder

    // Positive control: the extra table of an UPDATE goes in from(...).
    void connection.update(tProject).from(tOrganization)

    // Rule: OracleConnection takes the extra tables of an UPDATE in from(...), not in
    // a join.
    const joinMessage13 = connection.update(tProject).join
    assertType<Exact<typeof joinMessage13, { "join right after the table of an update is not available on Oracle; it is on MariaDB and MySQL. Add the other table with from(...), and join after it if needed": never }>>()
    // @ts-expect-error join is not available on an UPDATE on Oracle
    void connection.update(tProject).join(tOrganization)

    // Rule: OracleConnection takes the extra tables of an UPDATE in from(...), not in
    // a join.
    const innerJoinMessage14 = connection.update(tProject).innerJoin
    assertType<Exact<typeof innerJoinMessage14, { "join right after the table of an update is not available on Oracle; it is on MariaDB and MySQL. Add the other table with from(...), and join after it if needed": never }>>()
    // @ts-expect-error innerJoin is not available on an UPDATE on Oracle
    void connection.update(tProject).innerJoin(tOrganization)

    // Rule: OracleConnection takes the extra tables of an UPDATE in from(...), not in
    // a join.
    const leftJoinMessage15 = connection.update(tProject).leftJoin
    assertType<Exact<typeof leftJoinMessage15, { "join right after the table of an update is not available on Oracle; it is on MariaDB and MySQL. Add the other table with from(...), and join after it if needed": never }>>()
    // @ts-expect-error leftJoin is not available on an UPDATE on Oracle
    void connection.update(tProject).leftJoin(tOrganization.forUseInLeftJoin())

    // Rule: OracleConnection takes the extra tables of an UPDATE in from(...), not in
    // a join.
    const leftOuterJoinMessage16 = connection.update(tProject).leftOuterJoin
    assertType<Exact<typeof leftOuterJoinMessage16, { "join right after the table of an update is not available on Oracle; it is on MariaDB and MySQL. Add the other table with from(...), and join after it if needed": never }>>()
    // @ts-expect-error leftOuterJoin is not available on an UPDATE on Oracle
    void connection.update(tProject).leftOuterJoin(tOrganization.forUseInLeftJoin())

    // Positive control: the same rule on an UPDATE allowed to have no WHERE.
    void connection.updateAllowingNoWhere(tProject).from(tOrganization)

    // Rule: OracleConnection takes the extra tables of an UPDATE in from(...), not in
    // a join, also when the UPDATE is allowed to have no WHERE.
    const joinMessage17 = connection.updateAllowingNoWhere(tProject).join
    assertType<Exact<typeof joinMessage17, { "join right after the table of an update is not available on Oracle; it is on MariaDB and MySQL. Add the other table with from(...), and join after it if needed": never }>>()
    // @ts-expect-error join is not available on an UPDATE on Oracle
    void connection.updateAllowingNoWhere(tProject).join(tOrganization)

    // ---- Delete builder

    // Positive control: the extra table of a DELETE goes in using(...).
    void connection.deleteFrom(tIssue).using(tProject)

    // Rule: OracleConnection takes the extra tables of a DELETE in using(...), not in
    // a join.
    const joinMessage18 = connection.deleteFrom(tIssue).join
    assertType<Exact<typeof joinMessage18, { "join right after the table of a delete is not available on Oracle; it is on MariaDB and MySQL. Add the other table with using(...), and join after it if needed": never }>>()
    // @ts-expect-error join is not available on a DELETE on Oracle
    void connection.deleteFrom(tIssue).join(tProject)

    // Rule: OracleConnection doesn't write a join right after the table of a DELETE (a join after using(...) is fine).
    const innerJoinMessage19 = connection.deleteFrom(tIssue).innerJoin
    assertType<Exact<typeof innerJoinMessage19, { "join right after the table of a delete is not available on Oracle; it is on MariaDB and MySQL. Add the other table with using(...), and join after it if needed": never }>>()
    // @ts-expect-error innerJoin is not available on a DELETE on Oracle
    void connection.deleteFrom(tIssue).innerJoin(tProject)

    // Rule: OracleConnection doesn't write a join right after the table of a DELETE (a join after using(...) is fine).
    const leftJoinMessage20 = connection.deleteFrom(tIssue).leftJoin
    assertType<Exact<typeof leftJoinMessage20, { "join right after the table of a delete is not available on Oracle; it is on MariaDB and MySQL. Add the other table with using(...), and join after it if needed": never }>>()
    // @ts-expect-error leftJoin is not available on a DELETE on Oracle
    void connection.deleteFrom(tIssue).leftJoin(tProject.forUseInLeftJoin())

    // Rule: OracleConnection doesn't write a join right after the table of a DELETE (a join after using(...) is fine).
    const leftOuterJoinMessage21 = connection.deleteFrom(tIssue).leftOuterJoin
    assertType<Exact<typeof leftOuterJoinMessage21, { "join right after the table of a delete is not available on Oracle; it is on MariaDB and MySQL. Add the other table with using(...), and join after it if needed": never }>>()
    // @ts-expect-error leftOuterJoin is not available on a DELETE on Oracle
    void connection.deleteFrom(tIssue).leftOuterJoin(tProject.forUseInLeftJoin())

    // Rule: OracleConnection doesn't write a join right after the table of a DELETE (a join after using(...) is fine), also when the
    // DELETE is allowed to have no WHERE.
    const joinMessage22 = connection.deleteAllowingNoWhereFrom(tIssue).join
    assertType<Exact<typeof joinMessage22, { "join right after the table of a delete is not available on Oracle; it is on MariaDB and MySQL. Add the other table with using(...), and join after it if needed": never }>>()
    // @ts-expect-error join is not available on a DELETE on Oracle
    void connection.deleteAllowingNoWhereFrom(tIssue).join(tProject)
}

test('dialect-surface-negative-types', () => {
    expect(typeof _typeNegatives).toBe('function')
})
