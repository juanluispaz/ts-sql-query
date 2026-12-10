// Compile-time negative tests for the dialect surface of PostgreSQL: the
// members other databases offer that PostgreSqlConnection must not. These never
// execute any SQL — the value of the test is that `validate:tests` (tsc)
// rejects each `@ts-expect-error` line. If the library stops rejecting one of
// these (for instance because a database-specific member was moved to a
// shared class), the directive becomes "unused" and the build fails with
// `TS2578` — exactly the regression signal we want.
//
// Each rejected line sits next to a positive control that compiles: the same
// chain up to the rejected member, or a sibling member PostgreSQL offers.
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

    // Positive control: a boolean is a value of a fragment.
    void connection.fragmentWithType('int', 'required').sql`coalesce(${tIssue.id.equals(1)}, 0)`

    // Rule: booleanAsValue is only of SQL Server and Oracle: here a boolean is written the same where a value goes.
    // @ts-expect-error booleanAsValue does not exist on PostgreSqlConnection
    void connection.booleanAsValue(tIssue.id.equals(1))

    // ---- Connection subclass: protected members

    class _ConnectionSurface extends DBConnection {
        // Rule: keeping the upper case SQL Server gives a uuid is only of SqlServerConnection.
        // @ts-expect-error useUpperCaseUuid is not declared on PostgreSqlConnection
        protected override useUpperCaseUuid = true

        // Rule: declaring that the session computes the set with the row before the update is only of MariaDBConnection.
        // @ts-expect-error useSimultaneousAssignment is not declared on PostgreSqlConnection
        protected override useSimultaneousAssignment = true

        // Positive control: protected members every connection has.
        protected override compatibilityVersion = 1
        callProcedure = () => this.executeProcedure('refresh_stats', [])

        // Rule: PostgreSQL has a native uuid data type, so the uuid storage strategy is not
        // configurable on PostgreSqlConnection.
        // @ts-expect-error uuidStrategy is not declared on PostgreSqlConnection
        protected override uuidStrategy = 'string'


        // Rule: the NULL-ignoring concatenation opt-out is not part of PostgreSqlConnection.
        // @ts-expect-error ignoreNullInConcat is not declared on PostgreSqlConnection
        protected override ignoreNullInConcat = true

        // Rule: the collation of replace is not configurable on PostgreSqlConnection.
        // @ts-expect-error replaceCollation is not declared on PostgreSqlConnection
        protected override replaceCollation = 'binary'

        // Rule: the collation of the insensitive replace is not configurable on PostgreSqlConnection.
        // @ts-expect-error replaceInsensitiveCollation is not declared on PostgreSqlConnection
        protected override replaceInsensitiveCollation = 'binary_ci'

        // Rule: the trailing-blanks rule of length is not configurable on PostgreSqlConnection.
        // @ts-expect-error excludeTrailingBlanksInLength is not declared on PostgreSqlConnection
        protected override excludeTrailingBlanksInLength = true


        // Rule: PostgreSQL stores date/time values in a date/time data type, so the integer
        // reading rule is not part of PostgreSqlConnection.
        // @ts-expect-error treatUnexpectedIntegerDateTimeAsJulian is not declared on PostgreSqlConnection
        protected override treatUnexpectedIntegerDateTimeAsJulian = true

        // Rule: PostgreSQL stores date/time values in a date/time data type, so the string
        // reading rule is not part of PostgreSqlConnection.
        // @ts-expect-error treatUnexpectedStringDateTimeAsUTC is not declared on PostgreSqlConnection
        protected override treatUnexpectedStringDateTimeAsUTC = true

        // Rule: PostgreSQL stores date/time values in a date/time data type, so the unix-time
        // reading rule is not part of PostgreSqlConnection.
        // @ts-expect-error unexpectedUnixDateTimeAreMilliseconds is not declared on PostgreSqlConnection
        protected override unexpectedUnixDateTimeAreMilliseconds = true

        // Rule: PostgreSQL stores date/time values in a date/time data type, so the storage
        // format hook is not part of PostgreSqlConnection.
        // @ts-expect-error getDateTimeFormat is not declared on PostgreSqlConnection
        protected override getDateTimeFormat() { return 'TEXT' as const }
    }
    void _ConnectionSurface

    // ---- Select builder

    const issuesSelect = connection.selectFrom(tIssue)

    // Positive control: the same select, filtered with where.
    void issuesSelect.where(tIssue.parentId.isNull())

    // Rule: START WITH / CONNECT BY hierarchical queries are not part of PostgreSQL.
    const startWithMessage1 = issuesSelect.startWith
    assertType<Exact<typeof startWithMessage1, { "startWith is not available on PostgreSQL; it is on Oracle. For a hierarchical query, use a recursive union: recursiveUnionAll(...) or recursiveUnionAllOn(...)": never }>>()
    // @ts-expect-error startWith is not available on PostgreSQL
    void issuesSelect.startWith(tIssue.parentId.isNull())

    // Rule: START WITH / CONNECT BY hierarchical queries are not part of PostgreSQL.
    const connectByMessage2 = issuesSelect.connectBy
    assertType<Exact<typeof connectByMessage2, { "connectBy is not available on PostgreSQL; it is on Oracle. For a hierarchical query, use a recursive union: recursiveUnionAll(...) or recursiveUnionAllOn(...)": never }>>()
    // @ts-expect-error connectBy is not available on PostgreSQL
    void issuesSelect.connectBy(() => tIssue.id.isNotNull())

    // Rule: START WITH / CONNECT BY hierarchical queries are not part of PostgreSQL.
    const connectByNoCycleMessage3 = issuesSelect.connectByNoCycle
    assertType<Exact<typeof connectByNoCycleMessage3, { "connectByNoCycle is not available on PostgreSQL; it is on Oracle. For a hierarchical query, use a recursive union: recursiveUnionAll(...) or recursiveUnionAllOn(...)": never }>>()
    // @ts-expect-error connectByNoCycle is not available on PostgreSQL
    void issuesSelect.connectByNoCycle(() => tIssue.id.isNotNull())

    // ---- Insert builder

    const insertOrg = connection.insertInto(tOrganization).values({ name: 'Acme', plan: 'free' })

    // Positive control: a single-row insert returns its generated id.
    void insertOrg.returningLastInsertedId()

    // Rule: PostgreSQL's ON CONFLICT DO UPDATE needs a conflict target, so the
    // untargeted form is not offered; use onConflictOn(...).doUpdateSet(...).
    const onConflictDoUpdateSetMessage4 = insertOrg.onConflictDoUpdateSet
    assertType<Exact<typeof onConflictDoUpdateSetMessage4, { "onConflictDoUpdateSet without the target of the conflict is not available on PostgreSQL; it is on MariaDB, MySQL and SQLite. Give the target first: onConflictOn(...).doUpdateSet(...) or onConflictOnConstraint(...).doUpdateSet(...)": never }>>()
    // @ts-expect-error onConflictDoUpdateSet needs a conflict target on PostgreSQL
    void insertOrg.onConflictDoUpdateSet({ plan: 'pro' })

    // Rule: PostgreSQL's ON CONFLICT DO UPDATE needs a conflict target, so the
    // untargeted form is not offered; use onConflictOn(...).doUpdateSetIfValue(...).
    const onConflictDoUpdateSetIfValueMessage5 = insertOrg.onConflictDoUpdateSetIfValue
    assertType<Exact<typeof onConflictDoUpdateSetIfValueMessage5, { "onConflictDoUpdateSetIfValue without the target of the conflict is not available on PostgreSQL; it is on MariaDB, MySQL and SQLite. Give the target first: onConflictOn(...).doUpdateSetIfValue(...) or onConflictOnConstraint(...).doUpdateSetIfValue(...)": never }>>()
    // @ts-expect-error onConflictDoUpdateSetIfValue needs a conflict target on PostgreSQL
    void insertOrg.onConflictDoUpdateSetIfValue({ plan: 'pro' })

    // Rule: PostgreSQL's ON CONFLICT DO UPDATE needs a conflict target, so the
    // untargeted form is not offered; use onConflictOn(...).doUpdateDynamicSet().
    const onConflictDoUpdateDynamicSetMessage6 = insertOrg.onConflictDoUpdateDynamicSet
    assertType<Exact<typeof onConflictDoUpdateDynamicSetMessage6, { "onConflictDoUpdateDynamicSet without the target of the conflict is not available on PostgreSQL; it is on MariaDB, MySQL and SQLite. Give the target first: onConflictOn(...).doUpdateDynamicSet(...) or onConflictOnConstraint(...).doUpdateDynamicSet(...)": never }>>()
    // @ts-expect-error onConflictDoUpdateDynamicSet needs a conflict target on PostgreSQL
    void insertOrg.onConflictDoUpdateDynamicSet()

    // ---- Update builder

    // Positive control: the extra table of an UPDATE goes in from(...).
    void connection.update(tProject).from(tOrganization)

    // Rule: PostgreSqlConnection takes the extra tables of an UPDATE in from(...), not in
    // a join.
    const joinMessage7 = connection.update(tProject).join
    assertType<Exact<typeof joinMessage7, { "join right after the table of an update is not available on PostgreSQL; it is on MariaDB and MySQL. Add the other table with from(...), and join after it if needed": never }>>()
    // @ts-expect-error join is not available on an UPDATE on PostgreSQL
    void connection.update(tProject).join(tOrganization)

    // Rule: PostgreSqlConnection takes the extra tables of an UPDATE in from(...), not in
    // a join.
    const innerJoinMessage8 = connection.update(tProject).innerJoin
    assertType<Exact<typeof innerJoinMessage8, { "join right after the table of an update is not available on PostgreSQL; it is on MariaDB and MySQL. Add the other table with from(...), and join after it if needed": never }>>()
    // @ts-expect-error innerJoin is not available on an UPDATE on PostgreSQL
    void connection.update(tProject).innerJoin(tOrganization)

    // Rule: PostgreSqlConnection takes the extra tables of an UPDATE in from(...), not in
    // a join.
    const leftJoinMessage9 = connection.update(tProject).leftJoin
    assertType<Exact<typeof leftJoinMessage9, { "join right after the table of an update is not available on PostgreSQL; it is on MariaDB and MySQL. Add the other table with from(...), and join after it if needed": never }>>()
    // @ts-expect-error leftJoin is not available on an UPDATE on PostgreSQL
    void connection.update(tProject).leftJoin(tOrganization.forUseInLeftJoin())

    // Rule: PostgreSqlConnection takes the extra tables of an UPDATE in from(...), not in
    // a join.
    const leftOuterJoinMessage10 = connection.update(tProject).leftOuterJoin
    assertType<Exact<typeof leftOuterJoinMessage10, { "join right after the table of an update is not available on PostgreSQL; it is on MariaDB and MySQL. Add the other table with from(...), and join after it if needed": never }>>()
    // @ts-expect-error leftOuterJoin is not available on an UPDATE on PostgreSQL
    void connection.update(tProject).leftOuterJoin(tOrganization.forUseInLeftJoin())

    // Positive control: the same rule on an UPDATE allowed to have no WHERE.
    void connection.updateAllowingNoWhere(tProject).from(tOrganization)

    // Rule: PostgreSqlConnection takes the extra tables of an UPDATE in from(...), not in
    // a join, also when the UPDATE is allowed to have no WHERE.
    const joinMessage11 = connection.updateAllowingNoWhere(tProject).join
    assertType<Exact<typeof joinMessage11, { "join right after the table of an update is not available on PostgreSQL; it is on MariaDB and MySQL. Add the other table with from(...), and join after it if needed": never }>>()
    // @ts-expect-error join is not available on an UPDATE on PostgreSQL
    void connection.updateAllowingNoWhere(tProject).join(tOrganization)

    // ---- Delete builder

    // Positive control: the extra table of a DELETE goes in using(...).
    void connection.deleteFrom(tIssue).using(tProject)

    // Rule: PostgreSqlConnection takes the extra tables of a DELETE in using(...), not in
    // a join.
    const joinMessage12 = connection.deleteFrom(tIssue).join
    assertType<Exact<typeof joinMessage12, { "join right after the table of a delete is not available on PostgreSQL; it is on MariaDB and MySQL. Add the other table with using(...), and join after it if needed": never }>>()
    // @ts-expect-error join is not available on a DELETE on PostgreSQL
    void connection.deleteFrom(tIssue).join(tProject)

    // Rule: PostgreSqlConnection doesn't write a join right after the table of a DELETE (a join after using(...) is fine).
    const innerJoinMessage13 = connection.deleteFrom(tIssue).innerJoin
    assertType<Exact<typeof innerJoinMessage13, { "join right after the table of a delete is not available on PostgreSQL; it is on MariaDB and MySQL. Add the other table with using(...), and join after it if needed": never }>>()
    // @ts-expect-error innerJoin is not available on a DELETE on PostgreSQL
    void connection.deleteFrom(tIssue).innerJoin(tProject)

    // Rule: PostgreSqlConnection doesn't write a join right after the table of a DELETE (a join after using(...) is fine).
    const leftJoinMessage14 = connection.deleteFrom(tIssue).leftJoin
    assertType<Exact<typeof leftJoinMessage14, { "join right after the table of a delete is not available on PostgreSQL; it is on MariaDB and MySQL. Add the other table with using(...), and join after it if needed": never }>>()
    // @ts-expect-error leftJoin is not available on a DELETE on PostgreSQL
    void connection.deleteFrom(tIssue).leftJoin(tProject.forUseInLeftJoin())

    // Rule: PostgreSqlConnection doesn't write a join right after the table of a DELETE (a join after using(...) is fine).
    const leftOuterJoinMessage15 = connection.deleteFrom(tIssue).leftOuterJoin
    assertType<Exact<typeof leftOuterJoinMessage15, { "join right after the table of a delete is not available on PostgreSQL; it is on MariaDB and MySQL. Add the other table with using(...), and join after it if needed": never }>>()
    // @ts-expect-error leftOuterJoin is not available on a DELETE on PostgreSQL
    void connection.deleteFrom(tIssue).leftOuterJoin(tProject.forUseInLeftJoin())

    // Rule: PostgreSqlConnection doesn't write a join right after the table of a DELETE (a join after using(...) is fine), also when the
    // DELETE is allowed to have no WHERE.
    const joinMessage16 = connection.deleteAllowingNoWhereFrom(tIssue).join
    assertType<Exact<typeof joinMessage16, { "join right after the table of a delete is not available on PostgreSQL; it is on MariaDB and MySQL. Add the other table with using(...), and join after it if needed": never }>>()
    // @ts-expect-error join is not available on a DELETE on PostgreSQL
    void connection.deleteAllowingNoWhereFrom(tIssue).join(tProject)
}

test('dialect-surface-negative-types', () => {
    expect(typeof _typeNegatives).toBe('function')
})
