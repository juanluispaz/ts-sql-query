// Compile-time negative tests for SELECT-shaped APIs on the postgres dialect.
// These never execute any SQL — the value of the test is that
// `validate:tests` (tsc) rejects each `@ts-expect-error` line. If the
// library stops rejecting one of these, the directive becomes "unused" and
// `tsc` fails the build with `TS2578` — exactly the regression signal we
// want.
//
// Every `@ts-expect-error` MUST be accompanied by a comment naming the
// rule it enforces. DESIGN §6.

import { test, expect } from '../../../lib/testRunner.js'
import type { DBConnection } from '../domain/connection.js'
import { tAppUser, tColMatrixPlain, tCountry, tIssue, tIssueWorklog, tOrganization, tProject, tProjectRelease, tProjectReview } from '../domain/connection.js'
import {
    ComparableType,
    EqualableType,
    IntegersType,
    LocalDateTimesType,
    LocalDatesType,
    LocalTimesType,
    RealsType,
    UuidsType,
    type BooleanType,
    type IfValueSource,
    type IntType,
    type StringType,
    type ValueSource,
} from '#ts-sql-query'

// The data types of the values of the user, each one a class of the family of its values
abstract class ReleaseChannelType extends EqualableType<string, 'ReleaseChannel'> { static override readonly type = 'ReleaseChannel' }
abstract class ReleaseTagType extends IntegersType<number, 'ReleaseTag'> { static override readonly type = 'ReleaseTag' }
abstract class CentsType extends IntegersType<number, 'Cents'> { static override readonly type = 'Cents' }
abstract class MoneyType extends RealsType<number, 'Money'> { static override readonly type = 'Money' }
abstract class RateType extends RealsType<number, 'Rate'> { static override readonly type = 'Rate' }
abstract class SigningKeyType extends UuidsType<string, 'SigningKey'> { static override readonly type = 'SigningKey' }
abstract class SessionKeyType extends UuidsType<string, 'SessionKey'> { static override readonly type = 'SessionKey' }
abstract class SemverType extends ComparableType<string, 'Semver'> { static override readonly type = 'Semver' }
abstract class CalverType extends ComparableType<string, 'Calver'> { static override readonly type = 'Calver' }
abstract class TierType extends EqualableType<string, 'Tier'> { static override readonly type = 'Tier' }
abstract class ReleaseDayType extends LocalDatesType<Date, 'ReleaseDay'> { static override readonly type = 'ReleaseDay' }
abstract class SprintDayType extends LocalDatesType<Date, 'SprintDay'> { static override readonly type = 'SprintDay' }
abstract class CutoffClockType extends LocalTimesType<Date, 'CutoffClock'> { static override readonly type = 'CutoffClock' }
abstract class ShiftClockType extends LocalTimesType<Date, 'ShiftClock'> { static override readonly type = 'ShiftClock' }
abstract class SignOffStampType extends LocalDateTimesType<Date, 'SignOffStamp'> { static override readonly type = 'SignOffStamp' }
abstract class PublishStampType extends LocalDateTimesType<Date, 'PublishStamp'> { static override readonly type = 'PublishStamp' }

// `connection` is type-only — the function below is checked by tsc but
// never invoked at runtime, so we don't need a real instance and don't
// open any driver-level resource just to make the file load.
declare const connection: DBConnection

// The body of `_typeNegatives` is checked by tsc but never executed at
// runtime; we keep it wrapped in an unreachable function so the throw
// paths inside ts-sql-query are not triggered by accident.
function _typeNegatives() {
    // A select has one recursive part
    connection.selectFrom(tIssue).where(tIssue.id.equals(1)).select({ id: tIssue.id, parentId: tIssue.parentId })
        .recursiveUnionAllOn((parent) => parent.id.equals(tIssue.parentId))
        // @ts-expect-error a second recursive part would read a recursive select that the query doesn't define
        .recursiveUnionAllOn((parent) => parent.parentId.equals(tIssue.id))

    // Rule: `.equals()` requires the same scalar type on both sides.
    // tAppUser.id is `int`; passing a string must not compile.
    // @ts-expect-error string passed where int is required
    void tAppUser.id.equals('1')

    // Rule: you cannot select a column from a table that is not in the FROM
    // clause. Selecting from tProject and trying to project a column from
    // tIssue without joining it must not compile.
    void connection.selectFrom(tProject)
        .select({
            id:    tProject.id,
            // @ts-expect-error tIssue.title is not reachable from tProject alone
            title: tIssue.title,
        })

    // Rule: an `inN`/`notInN` ELEMENT is an operand like any other, so every
    // element that is a value source has to be reachable from the query. The
    // element list takes each element's own source, so a column of a table
    // that was never joined must not compile — the list is not an escape from
    // the FROM clause.
    void connection.selectFrom(tProject)
        // @ts-expect-error tIssue.id is not reachable from tProject alone
        .select({ hit: tProject.id.inN(1, tIssue.id) })
    void connection.selectFrom(tProject)
        // @ts-expect-error tIssue.id is not reachable from tProject alone
        .select({ hit: tProject.id.notInN(1, tIssue.id) })

    // Rule: a field of a duration that add or subtract take may be an int of the query, an operand like any other: a
    // column of a table that was never joined must not compile, the fields are not an escape from the FROM clause.
    // Positive control: a column of the table of the query.
    void connection.selectFrom(tColMatrixPlain)
        .select({ due: tColMatrixPlain.mDate.add({ months: 1, days: tColMatrixPlain.mInt }) })
    void connection.selectFrom(tColMatrixPlain)
        // @ts-expect-error tIssue.priority is not reachable from tColMatrixPlain alone
        .select({ due: tColMatrixPlain.mDate.add({ months: 1, days: tIssue.priority }) })
    void connection.selectFrom(tColMatrixPlain)
        // @ts-expect-error tIssue.priority is not reachable from tColMatrixPlain alone
        .select({ earlier: tColMatrixPlain.mDatetime.subtract({ hours: tIssue.priority }) })
    // The same for a field of a duration of the query
    void connection.selectFrom(tColMatrixPlain)
        .select({ grace: connection.duration({ days: tColMatrixPlain.mInt, hours: 1 }) })
    void connection.selectFrom(tColMatrixPlain)
        // @ts-expect-error tIssue.priority is not reachable from tColMatrixPlain alone
        .select({ grace: connection.duration({ days: tIssue.priority }) })
    // The same for a field of with
    void connection.selectFrom(tColMatrixPlain)
        // @ts-expect-error tIssue.priority is not reachable from tColMatrixPlain alone
        .select({ moved: tColMatrixPlain.mDate.with({ day: tIssue.priority }) })

    // Rule: an `inN`/`notInN` element must carry the receiver's data type —
    // both as a scalar and as a value source.
    // @ts-expect-error tProject.name is a string column; the receiver is int
    void tProject.id.inN(1, tProject.name)
    // @ts-expect-error a string scalar where the receiver's int is required
    void tProject.id.inN(1, 'abc')

    // Rule: ORDER BY by alias must reference an alias that exists in the
    // current select shape.
    void connection.selectFrom(tProject)
        .select({ id: tProject.id, name: tProject.name })
        // @ts-expect-error 'unknownAlias' is not a key of the projected select
        .orderBy('unknownAlias')

    // Rule: on a recursive-union result the ORDER BY runs against the CTE
    // output (`select ... from <cte>`), so the value-source / raw-fragment
    // orderBy overloads accept only no-table expressions — a table-bound term
    // is out of scope in the outer FROM and every engine rejects it. Order the
    // recursive result by the projected column name (or orderByFromString)
    // instead. Mirrors the restriction a compound query's ORDER BY carries.
    void connection.selectFrom(tIssue)
        .where(tIssue.id.equals(1))
        .select({ id: tIssue.id, title: tIssue.title })
        .recursiveUnionAll((parent) => connection.selectFrom(tIssue)
            .join(parent).on(tIssue.parentId.equals(parent.id))
            .select({ id: tIssue.id, title: tIssue.title }))
        // @ts-expect-error a table-bound column cannot order a recursive result; use .orderBy('id', 'desc')
        .orderBy(tIssue.id, 'desc')

    void connection.selectFrom(tIssue)
        .where(tIssue.id.equals(1))
        .select({ id: tIssue.id, title: tIssue.title })
        .recursiveUnionAll((parent) => connection.selectFrom(tIssue)
            .join(parent).on(tIssue.parentId.equals(parent.id))
            .select({ id: tIssue.id, title: tIssue.title }))
        // @ts-expect-error a raw fragment over an anchor table cannot order a recursive result
        .orderBy(connection.rawFragment`${tIssue.id} desc`)

    // The column-name form is the supported way to order a recursive result
    // and must keep compiling; a plain (non-recursive) select must keep
    // accepting a table-bound value-source / raw-fragment ordering term.
    void connection.selectFrom(tIssue)
        .where(tIssue.id.equals(1))
        .select({ id: tIssue.id, title: tIssue.title })
        .recursiveUnionAll((parent) => connection.selectFrom(tIssue)
            .join(parent).on(tIssue.parentId.equals(parent.id))
            .select({ id: tIssue.id, title: tIssue.title }))
        .orderBy('id', 'desc')

    // Rule: the view the recursive part receives has flat columns: an object of a left join of the first select,
    // read whole from the view, is an object of optional columns, and the parts of the union must give the same
    // object. Rebuilding it with its columns marked with asRequiredInOptionalObject gives the same object.
    const assignee = tAppUser.forUseInLeftJoin()
    void connection.selectFrom(tIssue)
        .leftJoin(assignee).on(assignee.id.equals(tIssue.assigneeId))
        .select({ id: tIssue.id, assignee: { id: assignee.id, name: assignee.fullName } })
        .recursiveUnionAll((parent) =>
            // @ts-expect-error the object of the view has optional columns; the one of the first select, required ones
            connection.selectFrom(tIssue).join(parent).on(tIssue.parentId.equals(parent.id))
                .select({ id: tIssue.id, assignee: parent.assignee }))
    void connection.selectFrom(tIssue)
        .leftJoin(assignee).on(assignee.id.equals(tIssue.assigneeId))
        .select({ id: tIssue.id, assignee: { id: assignee.id, name: assignee.fullName } })
        .recursiveUnionAll((parent) =>
            connection.selectFrom(tIssue).join(parent).on(tIssue.parentId.equals(parent.id))
                .select({ id: tIssue.id, assignee: { id: parent.assignee.id.asRequiredInOptionalObject(), name: parent.assignee.name.asRequiredInOptionalObject() } }))

    // Rule: `orderingSiblingsOnly()` is only reachable after a hierarchical
    // `startWith` / `connectBy` / `connectByNoCycle` query (it emits Oracle's
    // `order siblings by`). A recursive-union result never enables it, so calling
    // it there is a type error — `order siblings by` has no meaning for a
    // recursive-union CTE.
    void connection.selectFrom(tIssue)
        .where(tIssue.id.equals(1))
        .select({ id: tIssue.id, title: tIssue.title })
        .recursiveUnionAll((parent) => connection.selectFrom(tIssue)
            .join(parent).on(tIssue.parentId.equals(parent.id))
            .select({ id: tIssue.id, title: tIssue.title }))
        .orderBy('id')
        // @ts-expect-error orderingSiblingsOnly is only available after startWith/connectBy, not on a recursive-union result
        .orderingSiblingsOnly()

    void connection.selectFrom(tIssue)
        .select({ id: tIssue.id, title: tIssue.title })
        .orderBy(tIssue.id, 'desc')

    // Rule: on a compound (union / intersect / except) result the ORDER BY runs
    // against the set-operation output, so the value-source / raw-fragment orderBy
    // overloads accept only no-table expressions — a table-bound term references a
    // branch's base table that is out of scope for the compound result and every
    // engine rejects it. Order a compound by the projected column name (or
    // orderByFromString) instead. This is the very restriction the recursive block
    // above states it "mirrors".
    void connection.selectFrom(tProject).select({ label: tProject.name })
        .union(connection.selectFrom(tIssue).select({ label: tIssue.title }))
        // @ts-expect-error a table-bound column cannot order a compound result; use .orderBy('label')
        .orderBy(tProject.id)

    // Rule: the raw-fragment arm of a compound ORDER BY carries the same no-table
    // restriction as the value-source arm above — a raw fragment over a branch's base
    // table cannot order a compound result (it would emit an unwrapped
    // `... union ... order by project.id desc` that every engine rejects). Use a
    // no-table raw fragment or .orderBy('label') instead.
    void connection.selectFrom(tProject).select({ label: tProject.name })
        .union(connection.selectFrom(tIssue).select({ label: tIssue.title }))
        // @ts-expect-error a table-bound raw fragment cannot order a compound result; use a no-table fragment or .orderBy('label')
        .orderBy(connection.rawFragment`${tProject.id} desc`)

    // The column-name and no-table raw-fragment forms are the supported ways to
    // order a compound result and must keep compiling.
    void connection.selectFrom(tProject).select({ label: tProject.name })
        .union(connection.selectFrom(tIssue).select({ label: tIssue.title }))
        .orderBy('label')

    void connection.selectFrom(tProject).select({ label: tProject.name })
        .union(connection.selectFrom(tIssue).select({ label: tIssue.title }))
        .orderBy(connection.rawFragment`label desc`)

    // Rule: .equals(value) must match the column's TS type.
    // tProject.id is int; passing a Date must not compile.
    // @ts-expect-error Date passed where number is required
    void tProject.id.equals(new Date())

    // Rule: .startsWith and other string-only ops are not available on int
    // columns.
    // @ts-expect-error startsWith does not exist on a number value source
    void tProject.id.startsWith('1')

    // Rule: .equals on a string column requires a string, not a number.
    // @ts-expect-error number passed where string is required
    void tAppUser.email.equals(1)

    // Rule: comparison methods between mismatched columns. tProject.id is int,
    // tAppUser.email is string — equals across types must not compile.
    // @ts-expect-error string column not equals-comparable with int column
    void tProject.id.equals(tAppUser.email)

    // Rule: aggregate functions returned a value source — they cannot be
    // called on the connection without a column argument when their
    // overload requires one (e.g. sum needs a number value source).
    // @ts-expect-error sum requires a number value source, not a string
    void connection.sum(tAppUser.email)

    // Rule: orderByFromString segments must be the column alias plus
    // optional direction/nulls modifier — random strings are not
    // typechecked. (orderByFromString is a `string` parameter so it
    // can't be statically rejected here — covered at runtime.)
    // void connection.selectFrom(tProject).select({...}).orderByFromString('arbitrary')

    // Rule: select on a typed projection must use ValueSourceLike leaves.
    // Passing a plain string instead of a value source must not compile.
    void connection.selectFrom(tProject)
        .select({
            id:   tProject.id,
            // @ts-expect-error plain strings are not value sources
            name: 'a plain string',
        })

    // Rule: limit() requires a number.
    // @ts-expect-error string passed to limit
    void connection.selectFrom(tProject).select({ id: tProject.id }).limit('5')

    // Rule: offset() requires a number.
    // @ts-expect-error string passed to offset
    void connection.selectFrom(tProject).select({ id: tProject.id }).limit(5).offset('a')

    // Rule: limit() and offset() take, besides a number, an integer of the query
    // that refers to no table and is never null.
    // @ts-expect-error a column of a table in limit
    void connection.selectFrom(tProject).select({ id: tProject.id }).limit(tProject.id)
    // @ts-expect-error an optional value in limit
    void connection.selectFrom(tProject).select({ id: tProject.id }).limit(connection.optionalConst(5, 'int'))
    // @ts-expect-error a subquery without rows is null: an optional value in offset
    void connection.selectFrom(tProject).select({ id: tProject.id }).offset(connection.selectFrom(tIssue).selectOneColumn(tIssue.id).forUseAsInlineQueryValue())
    // @ts-expect-error a string value in limit
    void connection.selectFrom(tProject).select({ id: tProject.id }).limit(connection.const('5', 'string'))
    // @ts-expect-error a double in offset
    void connection.selectFrom(tProject).select({ id: tProject.id }).offset(connection.const(5, 'double'))
    // @ts-expect-error a real number of the user in limit
    void connection.selectFrom(tProject).select({ id: tProject.id }).limit(connection.const(5, MoneyType))
    // @ts-expect-error a column of a table in the limit of a compound select
    void connection.selectFrom(tProject).select({ id: tProject.id }).union(connection.selectFrom(tIssue).select({ id: tIssue.id })).limit(tProject.id)
    // An int, a bigint and an integer of the user are accepted
    void connection.selectFrom(tProject).select({ id: tProject.id }).limit(connection.const(5, 'int')).offset(connection.const(1n, 'bigint'))
    void connection.selectFrom(tProject).select({ id: tProject.id }).limit(connection.const(5, CentsType))

    // Rule: equalsIfValue accepts a nullable value but the type must still
    // match the column's underlying type.
    // @ts-expect-error string passed where number | null | undefined expected
    void tIssue.priority.equalsIfValue('high')

    // Rule: aggregate functions are not allowed in a WHERE clause. An
    // aggregate carries an aggregate marker in its source that the FROM
    // source does not include, so the condition is not assignable to where().
    void connection.selectFrom(tIssue).where(
        // @ts-expect-error sum(...) is an aggregate and cannot appear in WHERE
        connection.sum(tIssue.priority).greaterThan(1)
    )

    // Rule: aggregate functions are not allowed in GROUP BY.
    void connection.selectFrom(tIssue).groupBy(
        // @ts-expect-error count(...) is an aggregate and cannot appear in GROUP BY
        connection.count(tIssue.id)
    )

    // Rule: aggregate functions are not allowed in a JOIN ON condition.
    void connection.selectFrom(tIssue).innerJoin(tProject).on(
        // @ts-expect-error max(...) is an aggregate and cannot appear in ON
        connection.max(tIssue.priority).equals(tProject.id)
    )

    // Rule: aggregateAsArray(...) / aggregateAsArrayOfOneColumn(...) are
    // aggregates too — their result carries the aggregate marker, so they are
    // rejected wherever a plain aggregate is (here: GROUP BY).
    void connection.selectFrom(tIssue).groupBy(
        // @ts-expect-error aggregateAsArrayOfOneColumn(...) is an aggregate and cannot appear in GROUP BY
        connection.aggregateAsArrayOfOneColumn(tIssue.priority)
    )

    // Rule: an aggregate written as a SQL fragment (aggregateFragmentWithType /
    // buildAggregateFragmentWith*) carries the aggregate marker too, so it is
    // rejected outside aggregate-legal clauses — here, in WHERE.
    void connection.selectFrom(tIssue).where(
        // @ts-expect-error an aggregate SQL fragment cannot appear in WHERE
        connection.aggregateFragmentWithType('int', 'optional').sql`sum(${tIssue.priority})`.greaterThan(1)
    )

    // Rule: the aggregate marker SURVIVES arithmetic — `sum(...).add(1)` is still
    // an aggregate expression, so an aggregate-arithmetic predicate is rejected in
    // WHERE just like the bare aggregate (the brand does not drop through `.add()`).
    void connection.selectFrom(tIssue).where(
        // @ts-expect-error an aggregate-arithmetic expression cannot appear in WHERE
        connection.sum(tIssue.priority).add(1).greaterThan(1)
    )

    // Rule: an aggregate is rejected in WHERE even when composed via `.and()` onto a
    // legal predicate — the aggregate marker propagates through the boolean combinator,
    // so the whole `.and(...)` expression is aggregate-tainted and WHERE rejects it.
    void connection.selectFrom(tIssue).where(
        // @ts-expect-error an .and()-composed predicate carrying an aggregate cannot appear in WHERE
        tIssue.id.greaterThan(0).and(connection.count(tIssue.id).greaterThan(1))
    )

    // Rule: `countAll()` is an aggregate too, so it is rejected in WHERE.
    void connection.selectFrom(tIssue).where(
        // @ts-expect-error countAll() is an aggregate and cannot appear in WHERE
        connection.countAll().greaterThan(1)
    )

    // Rule: the OBJECT-form `aggregateAsArray({...})` carries the aggregate marker
    // (the array-of-one-column form is locked above); it is rejected in GROUP BY.
    void connection.selectFrom(tIssue).groupBy(
        // @ts-expect-error aggregateAsArray({...}) is an aggregate and cannot appear in GROUP BY
        connection.aggregateAsArray({ p: tIssue.priority })
    )

    // Rule (exactOptionalPropertyTypes): an optional
    // leaf inside an optional nested object types as `meta?: { archivedAt?: Date }` —
    // NOT `... | undefined`. So an explicit `undefined` assignment to the optional key
    // is rejected (the key must be OMITTED, not set to undefined).
    void connection.selectFrom(tProject)
        .select({ id: tProject.id, meta: { archivedAt: tProject.archivedAt } })
        .executeSelectOne()
        .then((row) => {
            // @ts-expect-error exactOptionalPropertyTypes: `meta?: {...}` rejects an explicit `undefined`
            row.meta = undefined
        })

    // Rule: nested-object projection is limited to four nested-object levels
    // (the complex-projection recursion `ResultObjectValues`..`5`). Depth 4
    // (`a.b.c.d`) is the deepest renderable level; a 5th nested-object level
    // (`a.b.c.d.e`) exceeds the recursion depth, so the innermost object is no
    // longer accepted as a projection object — the column slot at that depth
    // expects a value source, not another object literal.
    void connection.selectFrom(tIssue)
        .select({
            iid: tIssue.id,
            a: { b: { c: { d: { e: {
                // @ts-expect-error 5th nested-object level exceeds the projection recursion depth
                num: tIssue.number,
            } } } } },
        })

    // Rule: subSelectUsing(...) fixes the correlated outer tables in scope; at
    // arity 5 each type parameter stays distinct, so the correlation scope is
    // exactly the five listed tables (plus the inner FROM). A table that is NOT
    // among them (here tCountry) is out of scope, so a correlation predicate
    // referencing it must not compile. This locks the arity-5 overload keeping
    // the fifth table its own type parameter rather than collapsing it onto the
    // fourth (which would also mis-scope the correlated-source union).
    void connection.subSelectUsing(tOrganization, tProject, tIssue, tAppUser, tIssueWorklog).from(tProjectReview)
        .where(
            // @ts-expect-error tCountry is not among the five correlated tables in scope at arity 5
            tCountry.code.equals('US')
        )

    // Rule: the IntegersType `valueWhenNull<VALUE>` / `nullIfValue<VALUE>` value-source
    // overloads union the OPERAND column's source into the result (like CustomDouble /
    // Bigint / Number and the base value sources), so the "column not in FROM" net
    // covers the operand for IntegersType too. `tIssueWorklog.costCents` is a
    // `IntegersType 'Cents'` column; `worklog2` is a distinct self-aliased source of the
    // same TYPE_NAME.
    const worklog2 = tIssueWorklog.as('worklog2')
    // Positive control: with both the receiver's and the operand's source joined,
    // the coalesce/nullif projection compiles.
    void connection.selectFrom(tIssueWorklog)
        .join(worklog2).on(worklog2.id.equals(tIssueWorklog.id))
        .select({ x: tIssueWorklog.costCents.valueWhenNull(worklog2.costCents) })
    // Guard: `worklog2` is NOT in the FROM, so selecting a valueWhenNull result whose
    // operand comes from it must not compile (the result carries worklog2's source).
    void connection.selectFrom(tIssueWorklog)
        .select({
            // @ts-expect-error valueWhenNull operand worklog2.costCents is from a table not in the FROM
            x: tIssueWorklog.costCents.valueWhenNull(worklog2.costCents),
        })
    // Guard: the nullIfValue twin unions the operand's source the same way.
    void connection.selectFrom(tIssueWorklog)
        .select({
            // @ts-expect-error nullIfValue operand worklog2.costCents is from a table not in the FROM
            x: tIssueWorklog.costCents.nullIfValue(worklog2.costCents),
        })

    // Rule: the IntegersType ARITHMETIC value-source overloads (add / subtract /
    // modulo / minValue / maxValue) union the OPERAND column's source into the
    // result, the same table-tracking as valueWhenNull / nullIfValue above — so
    // an operand from a table not in the FROM must not compile.
    void connection.selectFrom(tIssueWorklog)
        .select({
            // @ts-expect-error add operand worklog2.costCents is from a table not in the FROM
            x: tIssueWorklog.costCents.add(worklog2.costCents),
        })
    void connection.selectFrom(tIssueWorklog)
        .select({
            // @ts-expect-error subtract operand worklog2.costCents is from a table not in the FROM
            x: tIssueWorklog.costCents.subtract(worklog2.costCents),
        })
    void connection.selectFrom(tIssueWorklog)
        .select({
            // @ts-expect-error modulo operand worklog2.costCents is from a table not in the FROM
            x: tIssueWorklog.costCents.modulo(worklog2.costCents),
        })
    void connection.selectFrom(tIssueWorklog)
        .select({
            // @ts-expect-error minValue operand worklog2.costCents is from a table not in the FROM
            x: tIssueWorklog.costCents.minValue(worklog2.costCents),
        })
    void connection.selectFrom(tIssueWorklog)
        .select({
            // @ts-expect-error maxValue operand worklog2.costCents is from a table not in the FROM
            x: tIssueWorklog.costCents.maxValue(worklog2.costCents),
        })

    // Rule: CustomDouble source-tracking is symmetric with CustomInt — the
    // valueWhenNull / nullIfValue / arithmetic overloads union the operand's
    // source too. Only CustomInt was previously locked (the comment above even
    // asserts "like CustomDouble" without a CustomDouble lock). billedAmount is a
    // RealsType 'Money' column; worklog2.billedAmount is a distinct self-alias
    // of the same TYPE_NAME.
    void connection.selectFrom(tIssueWorklog)
        .select({
            // @ts-expect-error valueWhenNull operand worklog2.billedAmount is from a table not in the FROM
            x: tIssueWorklog.billedAmount.valueWhenNull(worklog2.billedAmount),
        })
    void connection.selectFrom(tIssueWorklog)
        .select({
            // @ts-expect-error nullIfValue operand worklog2.billedAmount is from a table not in the FROM
            x: tIssueWorklog.billedAmount.nullIfValue(worklog2.billedAmount),
        })
    void connection.selectFrom(tIssueWorklog)
        .select({
            // @ts-expect-error add operand worklog2.billedAmount is from a table not in the FROM
            x: tIssueWorklog.billedAmount.add(worklog2.billedAmount),
        })

    // Rule: a RealsType deliberately OMITS the numeric CAST methods
    // asInt / asDouble / asBigint — a custom double carries its own brand +
    // TYPE_NAME, and casting it to a plain int/double/bigint would erase that
    // brand, so those casts are int/double-only (commented out in the
    // RealsType data type). Each must stay absent so an accidental
    // un-comment would be caught here. billedAmount is a RealsType 'Money' column.
    // @ts-expect-error asInt is an int/double-only cast, absent on RealsType
    void tIssueWorklog.billedAmount.asInt()
    // @ts-expect-error asDouble is an int/double-only cast, absent on RealsType
    void tIssueWorklog.billedAmount.asDouble()
    // @ts-expect-error asBigint is an int/double-only cast, absent on RealsType
    void tIssueWorklog.billedAmount.asBigint()

    // Rule: a bigint deliberately OMITS divide and the float-only math
    // methods (power / sqrt / exp / ln / log10 / cbrt / atan2 / logn / roundn /
    // sin) — bigint arithmetic stays exact (multiply is exact, so it is there). Each must stay absent so
    // that an accidentally-uncommented method would be caught here. viewCount is
    // a bigint column.
    // @ts-expect-error divide is not a bigint method
    void tIssue.viewCount.divide(2n)
    // @ts-expect-error power is not a bigint method
    void tIssue.viewCount.power(2n)
    // @ts-expect-error sqrt is not a bigint method
    void tIssue.viewCount.sqrt()
    // @ts-expect-error exp is not a bigint method
    void tIssue.viewCount.exp()
    // @ts-expect-error ln is not a bigint method
    void tIssue.viewCount.ln()
    // @ts-expect-error log10 is not a bigint method
    void tIssue.viewCount.log10()
    // @ts-expect-error cbrt is not a bigint method
    void tIssue.viewCount.cbrt()
    // @ts-expect-error atan2 is not a bigint method
    void tIssue.viewCount.atan2(2n)
    // @ts-expect-error logn is not a bigint method
    void tIssue.viewCount.logn(2n)
    // @ts-expect-error roundn is not a bigint method
    void tIssue.viewCount.roundn(2)
    // @ts-expect-error sin is not a bigint method
    void tIssue.viewCount.sin()
    // The remaining trigonometric methods are equally absent on a bigint
    // (only `sin` stood in for the whole family before). Each must stay absent.
    // @ts-expect-error cos is not a bigint method
    void tIssue.viewCount.cos()
    // @ts-expect-error tan is not a bigint method
    void tIssue.viewCount.tan()
    // @ts-expect-error acos is not a bigint method
    void tIssue.viewCount.acos()
    // @ts-expect-error asin is not a bigint method
    void tIssue.viewCount.asin()
    // @ts-expect-error atan is not a bigint method
    void tIssue.viewCount.atan()
    // @ts-expect-error cot is not a bigint method
    void tIssue.viewCount.cot()
    // Rule: the numeric-cast methods asInt / asDouble / asBigint are
    // int/double-only — a bigint keeps its own brand and does not offer
    // them (mirrors the RealsType cast locks above). viewCount is a bigint.
    // @ts-expect-error asInt is not a bigint method
    void tIssue.viewCount.asInt()
    // @ts-expect-error asDouble is not a bigint method
    void tIssue.viewCount.asDouble()
    // @ts-expect-error asBigint is not a bigint method
    void tIssue.viewCount.asBigint()

    // Rule: an IntegersType — like a bigint — OMITS the float-only
    // math methods so a custom INT stays exact: exp / ln / log10 / sqrt / cbrt, the
    // trigonometric acos / asin / atan / cos / cot / sin / tan, and power / logn /
    // roundn / divide / atan2 are all absent (commented out in the interface). Only
    // the integer-preserving arithmetic (add / subtract / multiply / modulo /
    // minValue / maxValue) plus abs / ceil / floor / round / sign are offered — so
    // `multiply` is NOT locked here (it is active on IntegersType, unlike on bigint).
    // Each absent method must stay absent so an accidental un-comment is caught.
    // costCents is an IntegersType 'Cents' column.
    // @ts-expect-error exp is not an IntegersType method
    void tIssueWorklog.costCents.exp()
    // @ts-expect-error ln is not an IntegersType method
    void tIssueWorklog.costCents.ln()
    // @ts-expect-error log10 is not an IntegersType method
    void tIssueWorklog.costCents.log10()
    // @ts-expect-error sqrt is not an IntegersType method
    void tIssueWorklog.costCents.sqrt()
    // @ts-expect-error cbrt is not an IntegersType method
    void tIssueWorklog.costCents.cbrt()
    // @ts-expect-error acos is not an IntegersType method
    void tIssueWorklog.costCents.acos()
    // @ts-expect-error asin is not an IntegersType method
    void tIssueWorklog.costCents.asin()
    // @ts-expect-error atan is not an IntegersType method
    void tIssueWorklog.costCents.atan()
    // @ts-expect-error cos is not an IntegersType method
    void tIssueWorklog.costCents.cos()
    // @ts-expect-error cot is not an IntegersType method
    void tIssueWorklog.costCents.cot()
    // @ts-expect-error sin is not an IntegersType method
    void tIssueWorklog.costCents.sin()
    // @ts-expect-error tan is not an IntegersType method
    void tIssueWorklog.costCents.tan()
    // @ts-expect-error power is not an IntegersType method
    void tIssueWorklog.costCents.power(2)
    // @ts-expect-error logn is not an IntegersType method
    void tIssueWorklog.costCents.logn(2)
    // @ts-expect-error roundn is not an IntegersType method
    void tIssueWorklog.costCents.roundn(2)
    // @ts-expect-error divide is not an IntegersType method
    void tIssueWorklog.costCents.divide(2)
    // @ts-expect-error atan2 is not an IntegersType method
    void tIssueWorklog.costCents.atan2(2)

    // Rule: numeric arithmetic requires operands of the SAME leaf kind — a bigint
    // receiver rejects a number/int operand and an int receiver rejects a bigint
    // operand, so distinct numeric domains cannot silently mix.
    // @ts-expect-error bigint receiver rejects a plain number operand
    void tIssue.viewCount.add(1)
    // @ts-expect-error int receiver rejects a bigint operand
    void tIssue.priority.add(1n)
    // @ts-expect-error bigint receiver rejects an int-column operand
    void tIssue.viewCount.add(tIssue.priority)
    // @ts-expect-error int receiver rejects a bigint-column operand
    void tIssue.priority.add(tIssue.viewCount)

    // Rule: ordered-comparison methods (lessThan / greaterThan / lessOrEquals /
    // greaterOrEquals / between / notBetween) exist only on a
    // comparable value source. A boolean / enum / custom leaf is Equalable but NOT
    // Comparable, so these must not compile. `lessThan` pins the not-Comparable
    // contract; `between` pins the range-comparison group (a distinct signature).
    // @ts-expect-error boolean is not ordered-comparable — no lessThan
    void tIssueWorklog.billable.lessThan(true)
    // @ts-expect-error boolean is not ordered-comparable — no between
    void tIssueWorklog.billable.between(true, false)
    // @ts-expect-error enum is not ordered-comparable — no lessThan
    void tIssueWorklog.activity.lessThan('coding')
    // @ts-expect-error enum is not ordered-comparable — no between
    void tIssueWorklog.activity.between('coding', 'review')
    // @ts-expect-error custom (branded union) is not ordered-comparable — no lessThan
    void connection.const('stable', ReleaseChannelType).lessThan('beta')

    // Rule: equalsInsensitive / notEqualsInsensitive are string-only (case
    // folding is meaningless off a string value source), so they must not exist on
    // an int / boolean / enum leaf.
    // @ts-expect-error equalsInsensitive is string-only — absent on int
    void tProject.id.equalsInsensitive(1)
    // @ts-expect-error notEqualsInsensitive is string-only — absent on int
    void tProject.id.notEqualsInsensitive(1)
    // @ts-expect-error equalsInsensitive is string-only — absent on boolean
    void tIssueWorklog.billable.equalsInsensitive(true)
    // @ts-expect-error equalsInsensitive is string-only — absent on enum
    void tIssueWorklog.activity.equalsInsensitive('coding')

    // Rule: a custom value source captures its brand (TYPE_NAME) as a type
    // parameter, and `equals` requires the operand to carry the SAME brand
    // (`IEqualableValueSource<…, TYPE, TYPE_NAME, …>`). Two sources of the same
    // kind but DIFFERENT brands must not compile — the brand is the type-level
    // guard keeping distinct domains from mixing. One lock per branded
    // value-source class. Each `@ts-expect-error` sits on the `.equals(...)`
    // line because that is where the overload-mismatch error lands.
    void connection.const(7, ReleaseTagType)
        // @ts-expect-error IntegersType 'ReleaseTag' is not equals-comparable with IntegersType 'Cents'
        .equals(connection.const(5, CentsType))
    void connection.const(1.5, MoneyType)
        // @ts-expect-error RealsType 'Money' is not equals-comparable with RealsType 'Rate'
        .equals(connection.const(2.5, RateType))
    void connection.const('0a8f9c1e-1111-4222-8333-444455556666', SigningKeyType)
        // @ts-expect-error UuidsType 'SigningKey' is not equals-comparable with UuidsType 'SessionKey'
        .equals(connection.const('0a8f9c1e-1111-4222-8333-444455556666', SessionKeyType))
    void connection.const('1.0.0', SemverType)
        // @ts-expect-error ComparableType 'Semver' is not equals-comparable with ComparableType 'Calver'
        .equals(connection.const('2024.01', CalverType))
    void connection.const('stable', ReleaseChannelType)
        // @ts-expect-error custom 'ReleaseChannel' is not equals-comparable with custom 'Tier'
        .equals(connection.const('gold', TierType))
    void connection.const(new Date(), ReleaseDayType)
        // @ts-expect-error LocalDatesType 'ReleaseDay' is not equals-comparable with LocalDatesType 'SprintDay'
        .equals(connection.const(new Date(), SprintDayType))
    void connection.const(new Date(), CutoffClockType)
        // @ts-expect-error LocalTimesType 'CutoffClock' is not equals-comparable with LocalTimesType 'ShiftClock'
        .equals(connection.const(new Date(), ShiftClockType))
    void connection.const(new Date(), SignOffStampType)
        // @ts-expect-error LocalDateTimesType 'SignOffStamp' is not equals-comparable with LocalDateTimesType 'PublishStamp'
        .equals(connection.const(new Date(), PublishStampType))

    // Positive control: the SAME brand on the same kind IS equals-comparable and
    // must keep compiling — proves the brand lock is not over-broad.
    void connection.const(7, ReleaseTagType)
        .equals(connection.const(5, ReleaseTagType))

    // Rule: `forUseAsInlineQueryValue()` produces a scalar inline value, so it is only
    // reachable on a ONE-column select (`selectOneColumn(...)`); a multi-column
    // `.select({...})` result types it `never`, so the call does not compile.
    void connection.subSelectUsing(tProject).from(tIssue)
        .where(tIssue.projectId.equals(tProject.id))
        .select({ id: tIssue.id, body: tIssue.body })
        // @ts-expect-error forUseAsInlineQueryValue is never on a multi-column select
        .forUseAsInlineQueryValue()

    // Rule: a `subSelectUsing(...)`-scoped select keeps the correlated outer
    // table(s) in its REQUIRED set (they are supplied by the enclosing query, not
    // this select's own FROM), so it is a correlated SUB-select — the row
    // executors `executeSelectMany` / `executeSelectOne` / `executeSelectNoneOrOne`
    // / `executeSelectPage` are refused with a compile error and excluded
    // from it (they belong only to a self-contained `selectFrom(...)` whose REQUIRED
    // set is empty). The supported terminals are `.forUseAsInlineQueryValue()` /
    // `.forUseInQueryAs(...)`. Reaching any executor on a subSelectUsing scope must
    // not compile. (The select is bound to a variable so each executor error lands
    // on its own single-line call rather than on the multi-line chain receiver.)
    const correlatedSelect = connection.subSelectUsing(tProject).from(tIssue)
        .where(tIssue.projectId.equals(tProject.id))
        .select({ id: tIssue.id })
    // @ts-expect-error executeSelectMany is not on a subSelectUsing-scoped (correlated) select
    void correlatedSelect.executeSelectMany()
    // @ts-expect-error executeSelectOne is not on a subSelectUsing-scoped (correlated) select
    void correlatedSelect.executeSelectOne()
    // @ts-expect-error executeSelectNoneOrOne is not on a subSelectUsing-scoped (correlated) select
    void correlatedSelect.executeSelectNoneOrOne()
    // @ts-expect-error executeSelectPage is not on a subSelectUsing-scoped (correlated) select
    void correlatedSelect.executeSelectPage()

    // Positive control: a self-contained `selectFrom(...)` select (no correlated
    // outer table in its REQUIRED set) DOES expose the row executors and must keep
    // compiling — proving the guard above is scoped to the correlated form.
    void connection.selectFrom(tIssue).select({ id: tIssue.id }).executeSelectMany()

    // Rule: the temporal date-part getters are split by leaf kind. A `localDate`
    // leaf offers only the DATE-part getters (getFullYear / getMonth / getDate /
    // getDay), never the time-of-day getters or `getTime`; a `localTime` leaf offers
    // only the time getters (getHours / getMinutes / getSeconds / getMilliseconds),
    // never the date getters or `getTime`. Only a `localDateTime` leaf carries the
    // full set plus `getTime`. The own-branded twins (LocalDatesType /
    // LocalTimesType) mirror the same split. Each getter absent on a given leaf must
    // stay absent so an accidental widening is caught. workDate is localDate,
    // startedAt is localTime, releasedOn is LocalDatesType ('ReleaseDay'),
    // cutoffTime is LocalTimesType ('CutoffClock').
    // @ts-expect-error getHours is a time getter, absent on a localDate leaf
    void tIssueWorklog.workDate.getHours()
    // @ts-expect-error getTime is a localDateTime-only getter, absent on a localDate leaf
    void tIssueWorklog.workDate.getTime()
    // @ts-expect-error getFullYear is a date getter, absent on a localTime leaf
    void tIssueWorklog.startedAt.getFullYear()
    // @ts-expect-error getTime is a localDateTime-only getter, absent on a localTime leaf
    void tIssueWorklog.startedAt.getTime()
    // @ts-expect-error getHours is a time getter, absent on a LocalDatesType leaf
    void tProjectRelease.releasedOn.getHours()
    // @ts-expect-error getFullYear is a date getter, absent on a LocalTimesType leaf
    void tProjectRelease.cutoffTime.getFullYear()
    // @ts-expect-error getTime is a localDateTime-only getter, absent on a LocalDatesType leaf
    void tProjectRelease.releasedOn.getTime()
    // @ts-expect-error getTime is a localDateTime-only getter, absent on a LocalTimesType leaf
    void tProjectRelease.cutoffTime.getTime()

    // Rule: a compound (union / intersect / except) result takes the narrower
    // `CompoundSelectCustomization`, which offers only `beforeQuery` /
    // `afterQuery`. The five SELECT-only hooks must be rejected: a compound has
    // no top-level SELECT to host `afterSelectKeyword` / `beforeColumns` /
    // `customWindow`, so accepting them would silently drop the fragment, and
    // the two order-by hooks would render against the compound's ORDER BY,
    // which the narrower type deliberately does not expose.
    void connection.selectFrom(tProject).select({ label: tProject.name })
        .union(connection.selectFrom(tIssue).select({ label: tIssue.title }))
        .customizeQuery({
            // @ts-expect-error afterSelectKeyword is a SELECT-only hook, absent on a compound customization
            afterSelectKeyword: connection.rawFragment`distinct`,
        })
    void connection.selectFrom(tProject).select({ label: tProject.name })
        .union(connection.selectFrom(tIssue).select({ label: tIssue.title }))
        .customizeQuery({
            // @ts-expect-error beforeColumns is a SELECT-only hook, absent on a compound customization
            beforeColumns: connection.rawFragment`/* cols */`,
        })
    void connection.selectFrom(tProject).select({ label: tProject.name })
        .union(connection.selectFrom(tIssue).select({ label: tIssue.title }))
        .customizeQuery({
            // @ts-expect-error customWindow is a SELECT-only hook, absent on a compound customization
            customWindow: connection.rawFragment`w as (order by 1)`,
        })
    void connection.selectFrom(tProject).select({ label: tProject.name })
        .union(connection.selectFrom(tIssue).select({ label: tIssue.title }))
        .customizeQuery({
            // @ts-expect-error beforeOrderByItems is a SELECT-only hook, absent on a compound customization
            beforeOrderByItems: connection.rawFragment`/* before */`,
        })
    void connection.selectFrom(tProject).select({ label: tProject.name })
        .union(connection.selectFrom(tIssue).select({ label: tIssue.title }))
        .customizeQuery({
            // @ts-expect-error afterOrderByItems is a SELECT-only hook, absent on a compound customization
            afterOrderByItems: connection.rawFragment`/* after */`,
        })

    // Control: the two hooks the compound customization DOES carry must keep
    // compiling — the rule above is about the narrower shape, not about
    // customizeQuery being unavailable on a compound.
    void connection.selectFrom(tProject).select({ label: tProject.name })
        .union(connection.selectFrom(tIssue).select({ label: tIssue.title }))
        .customizeQuery({
            beforeQuery: connection.rawFragment`/* before */`,
            afterQuery:  connection.rawFragment`/* after */`,
        })

    // Rule: `groupByNonAggregatedColumns()` reads the columns of the select, so
    // it is only offered once the select clause is written.
    void connection.selectFrom(tIssue).select({ projectId: tIssue.projectId, issues: connection.countAll() }).groupByNonAggregatedColumns()
    // @ts-expect-error groupByNonAggregatedColumns needs the select clause first
    void connection.selectFrom(tIssue).groupByNonAggregatedColumns()

    // Rule: `having(columns => …)` receives the columns of the select, so it is
    // only offered once the select clause is written.
    void connection.selectFrom(tIssue).select({ projectId: tIssue.projectId, issues: connection.countAll() }).groupBy('projectId').having(columns => columns.issues.greaterThan(1))
    // @ts-expect-error having(columns => …) needs the select clause first
    void connection.selectFrom(tIssue).groupBy(tIssue.projectId).having(columns => columns.issues.greaterThan(1))

    // Rule: a select with an aggregate among its columns needs every other column
    // that refers to a table to be grouped; without a group by it can't be
    // executed nor used as a subquery. A constant needs no grouping.
    void connection.selectFrom(tIssue).select({ projectId: tIssue.projectId, issues: connection.countAll() }).groupByNonAggregatedColumns().executeSelectMany()
    void connection.selectFrom(tIssue).groupBy(tIssue.projectId).select({ projectId: tIssue.projectId, issues: connection.countAll() }).executeSelectMany()
    void connection.selectFrom(tIssue).select({ label: connection.const('issues', 'string'), issues: connection.countAll() }).executeSelectOne()
    void connection.selectFrom(tIssue).select({ projectId: tIssue.projectId, priority: tIssue.priority }).executeSelectMany()
    // @ts-expect-error projectId is neither aggregated nor grouped
    void connection.selectFrom(tIssue).select({ projectId: tIssue.projectId, issues: connection.countAll() }).executeSelectMany()
    // @ts-expect-error projectId is neither aggregated nor grouped (nested object)
    void connection.selectFrom(tIssue).select({ project: { id: tIssue.projectId }, issues: connection.countAll() }).executeSelectMany()
    // @ts-expect-error projectId is neither aggregated nor grouped (used as a with view)
    void connection.selectFrom(tIssue).select({ projectId: tIssue.projectId, issues: connection.countAll() }).forUseInQueryAs('issuesPerProject')
    // A constant of a with is a column of the with outside it: next to an aggregate it needs a group by, as any
    // other column of the with
    const withConstant = connection.selectFrom(tIssue).select({ id: tIssue.id, c: connection.const(1, 'int') }).forUseInQueryAs('withConstant')
    void connection.selectFrom(withConstant).select({ c: withConstant.c, n: connection.countAll() }).groupBy('c').executeSelectMany()
    // @ts-expect-error the constant of the with is neither aggregated nor grouped
    void connection.selectFrom(withConstant).select({ c: withConstant.c, n: connection.countAll() }).executeSelectMany()
    // @ts-expect-error the constant of the with is neither aggregated nor grouped (used as a with view)
    void connection.selectFrom(withConstant).select({ c: withConstant.c, n: connection.countAll() }).forUseInQueryAs('constantCount')
    // Rule: a condition built in a variable says, when it is created, where it can go. The one of
    // dynamicBooleanExpressionUsing takes no aggregate, so it can go to a where or an on; the one of
    // dynamicHavingExpressionUsing takes aggregates, so it goes only to a having.
    let whereCondition = connection.dynamicBooleanExpressionUsing(tIssue)
    whereCondition = whereCondition.and(tIssue.priority.greaterThan(1))
    void connection.selectFrom(tIssue).where(whereCondition).select({ id: tIssue.id })
    // @ts-expect-error an aggregate doesn't fit in the condition of a where
    whereCondition = whereCondition.and(connection.countAll().greaterThan(1))
    let havingCondition = connection.dynamicHavingExpressionUsing(tIssue)
    havingCondition = havingCondition.and(connection.countAll().greaterThan(1))
    havingCondition = havingCondition.and(tIssue.projectId.lessThan(3))
    void connection.selectFrom(tIssue).select({ projectId: tIssue.projectId, issues: connection.countAll() }).groupBy('projectId').having(havingCondition)
    // @ts-expect-error the condition of a having can hold aggregates, so a where doesn't take it
    void connection.selectFrom(tIssue).where(havingCondition).select({ id: tIssue.id })
    // @ts-expect-error the condition of a having can hold aggregates, so an on doesn't take it
    void connection.selectFrom(tProject).join(tIssue).on(havingCondition).select({ id: tIssue.id })
    // Rule: a function of the user typed with 'required' takes a required value, and not a value outside the row of a
    // left join ('requiredOutsideRow'), as it doesn't take a required column of that join ('originallyRequired'): a
    // function that takes one names its optionality
    function requiredText<SOURCE extends string>(value: ValueSource<SOURCE, StringType, 'required'>) {
        return value
    }
    function requiredInt<SOURCE extends string>(value: ValueSource<SOURCE, IntType, 'required'>) {
        return value
    }
    function requiredBool<SOURCE extends string>(value: ValueSource<SOURCE, BooleanType, 'required'>) {
        return value
    }
    function requiredCondition<SOURCE extends string>(value: IfValueSource<SOURCE, 'required'>) {
        return value
    }
    const leftJoinedUser = tAppUser.forUseInLeftJoin()
    void requiredText(tIssue.title)
    void requiredText(tIssue.title.valueWhenNull('-'))
    void requiredBool(tIssue.assigneeId.isNull())
    void requiredInt(connection.const(1, 'int'))
    void requiredCondition(tIssue.title.notEqualsIfValue('x'))
    // @ts-expect-error a required column of a left join is 'originallyRequired'
    void requiredText(leftJoinedUser.fullName)
    // @ts-expect-error valueWhenNull of a required column of a left join is 'requiredOutsideRow'
    void requiredText(leftJoinedUser.fullName.valueWhenNull('-'))
    // @ts-expect-error isNull of a required column of a left join is 'requiredOutsideRow'
    void requiredBool(leftJoinedUser.id.isNull())
    // @ts-expect-error isNotNull of a required column of a left join is 'requiredOutsideRow'
    void requiredBool(leftJoinedUser.id.isNotNull())
    // @ts-expect-error a comparison of a value outside the row is 'requiredOutsideRow'
    void requiredBool(leftJoinedUser.fullName.valueWhenNull('-').equals('-'))
    // @ts-expect-error count is 'requiredOutsideRow'
    void requiredInt(connection.count(leftJoinedUser.id))
    // @ts-expect-error countAll is 'requiredOutsideRow'
    void requiredInt(connection.countAll())
    // @ts-expect-error a value computed from a count is 'requiredOutsideRow'
    void requiredInt(connection.count(leftJoinedUser.id).add(connection.const(1, 'int')))
    // @ts-expect-error a condition over a value outside the row is 'requiredOutsideRow'
    void requiredCondition(leftJoinedUser.fullName.valueWhenNull('-').notEqualsIfValue('x'))
    // Rule: the library takes a value outside the row of a left join where it asks for a required value: the value of
    // a required column of an update, a column of the select of an insert
    void connection
        .update(tIssue)
        .from(tProject)
        .leftJoin(leftJoinedUser)
        .on(leftJoinedUser.id.equals(tProject.organizationId))
        .set({ priority: leftJoinedUser.id.valueWhenNull(0), title: leftJoinedUser.fullName.valueWhenNull('-') })
        .where(tIssue.projectId.equals(tProject.id))
    void connection.insertInto(tOrganization).from(
        connection
            .selectFrom(tProject)
            .leftJoin(leftJoinedUser)
            .on(leftJoinedUser.id.equals(tProject.organizationId))
            .select({ name: leftJoinedUser.fullName.valueWhenNull('-'), plan: tProject.name }),
    )
}

test('select-negative-types', () => {
    expect(typeof _typeNegatives).toBe('function')
})
