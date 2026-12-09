// Compile-time negative tests for subqueries, derived tables / CTEs
// (`forUseInQueryAs`), left-join sources (`forUseInLeftJoin`) and recursive
// selects on the mariadb dialect. These never execute any SQL — the value of
// the test is that `validate:tests` (tsc) rejects each `@ts-expect-error`
// line. If the library stops rejecting one of these, the directive becomes
// "unused" and the build fails with `TS2578` — exactly the regression signal
// we want.
//
// Every `@ts-expect-error` MUST be accompanied by a comment naming the rule it
// enforces. DESIGN §6. Each one sits next to a positive control that differs
// only in the thing under test.

import { test, expect } from '../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../lib/assertType.js'
import type { DBConnection } from '../domain/connection.js'
import { tIssue, tOrganization, tProject } from '../domain/connection.js'

declare const connection: DBConnection

// The body of `_typeNegatives` is checked by tsc but never executed at
// runtime, so the throw paths inside ts-sql-query are not triggered.
function _typeNegatives() {
    // ---- Correlation scope -------------------------------------------------

    // Rule: a plain `selectFrom(...)` subquery has no outer table in scope, so
    // referencing a column of the enclosing query's table must not compile;
    // correlation is declared with `subSelectUsing(outerTable)`.
    void connection.selectFrom(tProject)
        .where(tProject.id.in(connection.subSelectUsing(tProject).from(tIssue).where(tIssue.projectId.equals(tProject.id)).selectOneColumn(tIssue.projectId)))
        .select({ id: tProject.id })
    void connection.selectFrom(tProject)
        // @ts-expect-error tProject is not in scope of an uncorrelated selectFrom(tIssue)
        .where(tProject.id.in(connection.selectFrom(tIssue).where(tIssue.projectId.equals(tProject.id)).selectOneColumn(tIssue.projectId)))
        .select({ id: tProject.id })

    // Rule: `subSelectUsing(...)` puts only the listed outer tables in scope; a
    // table that is neither listed nor in the inner FROM must not compile.
    void connection.subSelectUsing(tProject).from(tIssue).where(tIssue.projectId.equals(tProject.id)).selectOneColumn(tIssue.id)
    // @ts-expect-error tOrganization is not among the correlated tables of subSelectUsing(tProject)
    void connection.subSelectUsing(tProject).from(tIssue).where(tIssue.projectId.equals(tOrganization.id)).selectOneColumn(tIssue.id)

    // Rule: a correlated inline value requires its outer table in the enclosing
    // query; projecting it in a query that does not have that table in FROM
    // must not compile.
    void connection.selectFrom(tProject)
        .select({
            n: connection.subSelectUsing(tProject).from(tIssue).where(tIssue.projectId.equals(tProject.id)).selectCountAll().forUseAsInlineQueryValue(),
        })
    void connection.selectFrom(tOrganization)
        .select({
            // @ts-expect-error the correlated tProject is not in the outer FROM(tOrganization)
            n: connection.subSelectUsing(tProject).from(tIssue).where(tIssue.projectId.equals(tProject.id)).selectCountAll().forUseAsInlineQueryValue(),
        })

    // Rule: the same requirement holds for `exists(...)`: the correlated outer
    // table must be in the enclosing query.
    void connection.selectFrom(tProject)
        .where(connection.exists(connection.subSelectUsing(tProject).from(tIssue).where(tIssue.projectId.equals(tProject.id)).selectOneColumn(tIssue.id)))
        .select({ id: tProject.id })
    void connection.selectFrom(tOrganization)
        // @ts-expect-error the correlated tProject is not in the outer FROM(tOrganization)
        .where(connection.exists(connection.subSelectUsing(tProject).from(tIssue).where(tIssue.projectId.equals(tProject.id)).selectOneColumn(tIssue.id)))
        .select({ id: tOrganization.id })

    // Rule: `exists(...)` takes a select query, not a value source.
    void connection.exists(connection.selectFrom(tIssue).selectOneColumn(tIssue.id))
    // @ts-expect-error exists takes a select query, not a column
    void connection.exists(tIssue.id)

    // ---- in / notIn (subquery) ---------------------------------------------

    // Rule: `in(subquery)` requires the subquery column to have the receiver's
    // data type.
    void tProject.id.in(connection.selectFrom(tIssue).selectOneColumn(tIssue.projectId))
    // @ts-expect-error the subquery column is a string; the receiver is int
    void tProject.id.in(connection.selectFrom(tIssue).selectOneColumn(tIssue.title))
    // Rule: `notIn(subquery)` carries the same data-type requirement.
    void tProject.id.notIn(connection.selectFrom(tIssue).selectOneColumn(tIssue.projectId))
    // @ts-expect-error the subquery column is a string; the receiver is int
    void tProject.id.notIn(connection.selectFrom(tIssue).selectOneColumn(tIssue.title))

    // Rule: `in(subquery)` takes a one-column select (`selectOneColumn`); an
    // object projection with several columns must not compile.
    void tProject.id.in(connection.selectFrom(tIssue).selectOneColumn(tIssue.projectId))
    // @ts-expect-error a multi-column select is not a valid in() subquery
    void tProject.id.in(connection.selectFrom(tIssue).select({ a: tIssue.projectId, b: tIssue.id }))

    // ---- Inline query value ------------------------------------------------

    // Rule: `forUseAsInlineQueryValue()` keeps the data type of the selected
    // column; comparing it against a column of another data type must not compile.
    void tProject.name.equals(connection.selectFrom(tIssue).selectOneColumn(tIssue.title).forUseAsInlineQueryValue())
    // @ts-expect-error the inline value is a string; the receiver is int
    void tProject.id.equals(connection.selectFrom(tIssue).selectOneColumn(tIssue.title).forUseAsInlineQueryValue())

    // Rule: an inline query value is optional (the subquery may return no row),
    // so it projects an optional property even when the selected column is
    // required; `valueWhenNull(...)` makes it required again.
    const inlineDefaulted: Promise<{ x: number }> = connection.selectFrom(tProject).select({ x: connection.selectFrom(tIssue).selectOneColumn(tIssue.id).forUseAsInlineQueryValue().valueWhenNull(0) }).executeSelectOne()
    // @ts-expect-error the inline value is optional in the row
    const inlineRequired: Promise<{ x: number }> = connection.selectFrom(tProject).select({ x: connection.selectFrom(tIssue).selectOneColumn(tIssue.id).forUseAsInlineQueryValue() }).executeSelectOne()
    void inlineDefaulted; void inlineRequired

    // ---- Derived table / CTE (forUseInQueryAs) -----------------------------

    const sub = connection.selectFrom(tIssue).select({ id: tIssue.id, title: tIssue.title }).forUseInQueryAs('sub')

    // Rule: a `forUseInQueryAs` view exposes exactly the projected columns.
    void sub.title
    // @ts-expect-error `bogus` is not a column of the derived table
    void sub.bogus

    // Rule: a derived-table column keeps the optionality it was projected with.
    const optionalSub = connection.selectFrom(tIssue).select({ id: tIssue.id, body: tIssue.body }).forUseInQueryAs('optionalSub')
    const subOptional: Promise<{ b?: string }> = connection.selectFrom(optionalSub).select({ b: optionalSub.body }).executeSelectOne()
    // @ts-expect-error `body` was projected from an optional column, so it is optional in the row
    const subRequired: Promise<{ b: string }> = connection.selectFrom(optionalSub).select({ b: optionalSub.body }).executeSelectOne()
    void subOptional; void subRequired

    // Rule: a derived-table column keeps the data type it was projected with.
    void sub.id.equals(1)
    // @ts-expect-error id is an int column; a string operand is rejected
    void sub.id.equals('x')

    // Rule: a derived-table column is only reachable from a query that has the
    // derived table in its FROM / JOIN.
    void connection.selectFrom(sub).select({ x: sub.id })
    // @ts-expect-error `sub` is not in the FROM of a query over tProject
    void connection.selectFrom(tProject).select({ x: sub.id })
    void connection.selectFrom(tProject).innerJoin(sub).on(sub.id.equals(tProject.id)).select({ id: tProject.id })
    // @ts-expect-error `sub` is not in the FROM of a query over tProject
    void connection.selectFrom(tProject).where(sub.id.equals(tProject.id)).select({ id: tProject.id })

    // ---- Left-join sources (forUseInLeftJoin) ------------------------------

    const orgLeft = tOrganization.forUseInLeftJoin()

    // Rule: a `forUseInLeftJoin()` source is only accepted by `leftJoin`; an
    // inner join of it must not compile.
    void connection.selectFrom(tProject).leftJoin(orgLeft).on(orgLeft.id.equals(tProject.organizationId)).select({ id: tProject.id })
    // @ts-expect-error a left-join source cannot be inner-joined
    void connection.selectFrom(tProject).join(orgLeft).on(orgLeft.id.equals(tProject.organizationId)).select({ id: tProject.id })
    // @ts-expect-error a left-join source cannot be inner-joined
    void connection.selectFrom(tProject).innerJoin(orgLeft).on(orgLeft.id.equals(tProject.organizationId)).select({ id: tProject.id })

    // Rule: `leftJoin` requires the `forUseInLeftJoin()` form, so the plain
    // table (whose columns are not optional) must not compile there.
    // @ts-expect-error leftJoin needs tOrganization.forUseInLeftJoin()
    void connection.selectFrom(tProject).leftJoin(tOrganization).on(tOrganization.id.equals(tProject.organizationId)).select({ id: tProject.id })

    // Rule: a derived table turned into a left-join source follows the same rule.
    const subLeft = connection.selectFrom(tIssue).select({ id: tIssue.id, projectId: tIssue.projectId }).forUseInQueryAs('subLeft').forUseInLeftJoin()
    void connection.selectFrom(tProject).leftJoin(subLeft).on(subLeft.projectId.equals(tProject.id)).select({ id: tProject.id })
    // @ts-expect-error a left-join source cannot be inner-joined
    void connection.selectFrom(tProject).join(subLeft).on(subLeft.projectId.equals(tProject.id)).select({ id: tProject.id })

    // Rule: a column read through a left-join source is optional in the result,
    // even when the underlying column is required.
    const leftRequired: Promise<{ id: number; name?: string }[]> = connection.selectFrom(tProject).leftJoin(orgLeft).on(orgLeft.id.equals(tProject.organizationId)).select({ id: tProject.id, name: orgLeft.name }).executeSelectMany()
    // @ts-expect-error `name` comes from a left join, so it is optional in the row
    const leftAsRequired: Promise<{ id: number; name: string }[]> = connection.selectFrom(tProject).leftJoin(orgLeft).on(orgLeft.id.equals(tProject.organizationId)).select({ id: tProject.id, name: orgLeft.name }).executeSelectMany()
    void leftRequired; void leftAsRequired

    // ---- A compound select that refers to the outer query -----------------

    // A compound select refers to the tables of the outer query its selects
    // refer to: here its first select, of subSelectUsing, refers to the project.
    const issuesOfTheProjectOrRoot = connection
        .subSelectUsing(tProject)
        .from(tIssue)
        .where(tIssue.projectId.equals(tProject.id))
        .selectOneColumn(tIssue.id)
        .union(connection.selectFrom(tIssue).where(tIssue.parentId.isNull()).selectOneColumn(tIssue.id))

    // Rule: it runs only inside a query that has the outer table.
    const firstIssueOrRoot = connection.selectFrom(tProject).select({ id: tProject.id, firstIssue: issuesOfTheProjectOrRoot.limit(1).forUseAsInlineQueryValue() }).executeSelectMany()
    assertType<Exact<typeof firstIssueOrRoot, Promise<{ id: number; firstIssue?: number }[]>>>()
    // @ts-expect-error the compound refers to the outer project, so it is not executed on its own
    void issuesOfTheProjectOrRoot.executeSelectMany()
    void connection.selectFrom(tOrganization).select({
        id: tOrganization.id,
        // @ts-expect-error the value refers to tProject, which isn't in the FROM(tOrganization)
        firstIssue: issuesOfTheProjectOrRoot.limit(1).forUseAsInlineQueryValue(),
    })

    // Rule: its second select can refer to tables of the outer query the first
    // one doesn't; the compound refers to them too.
    const rootOrIssuesOfTheProject = connection
        .selectFrom(tIssue)
        .where(tIssue.parentId.isNull())
        .selectOneColumn(tIssue.id)
        .union(connection.subSelectUsing(tProject).from(tIssue).where(tIssue.projectId.equals(tProject.id)).selectOneColumn(tIssue.id))
    const firstRootOrIssue = connection.selectFrom(tProject).select({ id: tProject.id, firstIssue: rootOrIssuesOfTheProject.limit(1).forUseAsInlineQueryValue() }).executeSelectMany()
    assertType<Exact<typeof firstRootOrIssue, Promise<{ id: number; firstIssue?: number }[]>>>()
    // @ts-expect-error the compound refers to the outer project, so it is not executed on its own
    void rootOrIssuesOfTheProject.executeSelectMany()
    void connection.selectFrom(tOrganization).select({
        id: tOrganization.id,
        // @ts-expect-error the value refers to tProject, which isn't in the FROM(tOrganization)
        firstIssue: rootOrIssuesOfTheProject.limit(1).forUseAsInlineQueryValue(),
    })

    // Rule: each select brings its own tables of the outer query; the compound
    // refers to all of them.
    const ofTheProjectOrOfTheOrganization = connection
        .subSelectUsing(tProject)
        .from(tIssue)
        .where(tIssue.projectId.equals(tProject.id))
        .selectOneColumn(tIssue.id)
        .union(connection.subSelectUsing(tOrganization).from(tIssue).where(tIssue.projectId.equals(tOrganization.id)).selectOneColumn(tIssue.id))
    void connection.selectFrom(tProject).join(tOrganization).on(tOrganization.id.equals(tProject.organizationId)).select({ id: tProject.id, firstIssue: ofTheProjectOrOfTheOrganization.limit(1).forUseAsInlineQueryValue() })
    void connection.selectFrom(tProject).select({
        id: tProject.id,
        // @ts-expect-error the value refers to tOrganization too, which isn't in the FROM(tProject)
        firstIssue: ofTheProjectOrOfTheOrganization.limit(1).forUseAsInlineQueryValue(),
    })

    // Rule: a compound of selects that refer to no outer table runs on its own.
    const rootOrFirstProjectIssues = connection
        .selectFrom(tIssue)
        .where(tIssue.parentId.isNull())
        .selectOneColumn(tIssue.id)
        .union(connection.selectFrom(tIssue).where(tIssue.projectId.equals(1)).selectOneColumn(tIssue.id))
        .executeSelectMany()
    assertType<Exact<typeof rootOrFirstProjectIssues, Promise<number[]>>>()

    // ---- A recursive select that refers to the outer query ----------------

    // A recursive select refers to the tables of the outer query its parts
    // refer to: here its first part, of subSelectUsing, refers to the project.
    const ancestorIssue = tIssue.as('ancestorIssue')
    const chainOfTheProject = connection
        .subSelectUsing(tProject)
        .from(tIssue)
        .where(tIssue.projectId.equals(tProject.id))
        .select({ id: tIssue.id, parentId: tIssue.parentId })
        .recursiveUnionAll((child) =>
            connection.selectFrom(ancestorIssue).join(child).on(child.parentId.equals(ancestorIssue.id)).select({ id: ancestorIssue.id, parentId: ancestorIssue.parentId }),
        )

    // Rule: here it can't be an inline aggregated array: the with of a recursive
    // select can't refer to the tables of the outer query.
    // @ts-expect-error forUseAsInlineAggregatedArrayValue of a recursive select that refers to the outer project
    void connection.selectFrom(tProject).select({ id: tProject.id, chain: chainOfTheProject.forUseAsInlineAggregatedArrayValue() })
    // Rule: nor is it executed on its own.
    // @ts-expect-error the recursive select refers to the outer project, so it is not executed on its own
    void chainOfTheProject.executeSelectMany()

    // The recursive part can refer to the outer query when the first part
    // doesn't: the recursive select then refers to the outer project too.
    const chainInTheProject = connection
        .selectFrom(tIssue)
        .where(tIssue.id.equals(2))
        .select({ id: tIssue.id, parentId: tIssue.parentId })
        .recursiveUnionAll((child) =>
            connection
                .subSelectUsing(tProject)
                .from(ancestorIssue)
                .join(child)
                .on(child.parentId.equals(ancestorIssue.id))
                .where(ancestorIssue.projectId.equals(tProject.id))
                .select({ id: ancestorIssue.id, parentId: ancestorIssue.parentId }),
        )
    // @ts-expect-error forUseAsInlineAggregatedArrayValue of a recursive select whose recursive part refers to the outer project
    void connection.selectFrom(tProject).select({ id: tProject.id, chain: chainInTheProject.forUseAsInlineAggregatedArrayValue() })
    // @ts-expect-error the recursive part refers to the outer project, so the recursive select is not executed on its own
    void chainInTheProject.executeSelectMany()
    const unionInTheProject = connection
        .selectFrom(tIssue)
        .where(tIssue.id.equals(2))
        .select({ id: tIssue.id, parentId: tIssue.parentId })
        .recursiveUnion((child) =>
            connection
                .subSelectUsing(tProject)
                .from(ancestorIssue)
                .join(child)
                .on(child.parentId.equals(ancestorIssue.id))
                .where(ancestorIssue.projectId.equals(tProject.id))
                .select({ id: ancestorIssue.id, parentId: ancestorIssue.parentId }),
        )
    // @ts-expect-error the recursive part of the recursiveUnion refers to the outer project, so it is not executed on its own
    void unionInTheProject.executeSelectMany()

    // Rule: nor can it be a value, an exists or an in of another query: SQL
    // Server has no with inside a query, and in Oracle and MariaDB the with
    // can't refer to the tables of the outer query.
    const recursiveIssuesOfTheProject = connection
        .subSelectUsing(tProject)
        .from(ancestorIssue)
        .where(ancestorIssue.projectId.equals(tProject.id))
        .selectOneColumn(ancestorIssue.id)
        .recursiveUnionAllOn((child) => ancestorIssue.parentId.equals(child.result))
    // @ts-expect-error forUseAsInlineQueryValue of a recursive select that refers to the outer project
    void connection.selectFrom(tProject).select({ id: tProject.id, first: recursiveIssuesOfTheProject.limit(1).forUseAsInlineQueryValue() })
    // @ts-expect-error exists of a recursive select that refers to the outer project
    void connection.selectFrom(tProject).where(connection.exists(recursiveIssuesOfTheProject)).select({ id: tProject.id })
    // @ts-expect-error notExists of a recursive select that refers to the outer project
    void connection.selectFrom(tProject).where(connection.notExists(recursiveIssuesOfTheProject)).select({ id: tProject.id })
    // @ts-expect-error in of a recursive select that refers to the outer project
    void connection.selectFrom(tProject).where(tProject.id.in(recursiveIssuesOfTheProject)).select({ id: tProject.id })
    // @ts-expect-error notIn of a recursive select that refers to the outer project
    void connection.selectFrom(tProject).where(tProject.id.notIn(recursiveIssuesOfTheProject)).select({ id: tProject.id })
    // @ts-expect-error rawFragment of a recursive select that refers to the outer project
    void connection.rawFragment`${recursiveIssuesOfTheProject}`
    // Rule: nor can a compound select whose first select is that recursive select.
    const recursiveIssuesOfTheProjectOrTheFourth = recursiveIssuesOfTheProject.union(connection.selectFrom(tIssue).where(tIssue.id.equals(4)).selectOneColumn(tIssue.id))
    // @ts-expect-error exists of a compound select whose first select is a recursive select that refers to the outer project
    void connection.selectFrom(tProject).where(connection.exists(recursiveIssuesOfTheProjectOrTheFourth)).select({ id: tProject.id })
    // @ts-expect-error notExists of a compound select whose first select is a recursive select that refers to the outer project
    void connection.selectFrom(tProject).where(connection.notExists(recursiveIssuesOfTheProjectOrTheFourth)).select({ id: tProject.id })
    // @ts-expect-error in of a compound select whose first select is a recursive select that refers to the outer project
    void connection.selectFrom(tProject).where(tProject.id.in(recursiveIssuesOfTheProjectOrTheFourth)).select({ id: tProject.id })
    // @ts-expect-error notIn of a compound select whose first select is a recursive select that refers to the outer project
    void connection.selectFrom(tProject).where(tProject.id.notIn(recursiveIssuesOfTheProjectOrTheFourth)).select({ id: tProject.id })
    // @ts-expect-error rawFragment of a compound select whose first select is a recursive select that refers to the outer project
    void connection.rawFragment`${recursiveIssuesOfTheProjectOrTheFourth}`

    // Rule: a recursive select that refers to no outer table can be an exists
    // or an in of another query, alone or as the first select of a compound.
    const recursiveIssuesOfTheSecond = connection
        .selectFrom(ancestorIssue)
        .where(ancestorIssue.id.equals(2))
        .selectOneColumn(ancestorIssue.id)
        .recursiveUnionAllOn((child) => ancestorIssue.parentId.equals(child.result))
    void connection.selectFrom(tProject).where(connection.exists(recursiveIssuesOfTheSecond)).select({ id: tProject.id })
    void connection.selectFrom(tProject).where(connection.notExists(recursiveIssuesOfTheSecond)).select({ id: tProject.id })
    void connection.selectFrom(tProject).where(tProject.id.in(recursiveIssuesOfTheSecond)).select({ id: tProject.id })
    void connection.selectFrom(tProject).where(tProject.id.notIn(recursiveIssuesOfTheSecond)).select({ id: tProject.id })
    void connection.rawFragment`${recursiveIssuesOfTheSecond}`
    const recursiveIssuesOfTheSecondOrTheFourth = recursiveIssuesOfTheSecond.union(connection.selectFrom(tIssue).where(tIssue.id.equals(4)).selectOneColumn(tIssue.id))
    void connection.selectFrom(tProject).where(connection.exists(recursiveIssuesOfTheSecondOrTheFourth)).select({ id: tProject.id })
    void connection.selectFrom(tProject).where(tProject.id.in(recursiveIssuesOfTheSecondOrTheFourth)).select({ id: tProject.id })
    // Rule: so can a compound select whose first select is that recursive select
    // and whose second select refers to the outer project: the with of the
    // recursive select refers to no outer table, so it isn't written inside.
    const recursiveIssuesOfTheSecondOrOfTheProject = recursiveIssuesOfTheSecond.union(
        connection.subSelectUsing(tProject).from(tIssue).where(tIssue.projectId.equals(tProject.id)).selectOneColumn(tIssue.id),
    )
    void connection.selectFrom(tProject).where(connection.exists(recursiveIssuesOfTheSecondOrOfTheProject)).select({ id: tProject.id })
    void connection.selectFrom(tProject).where(connection.notExists(recursiveIssuesOfTheSecondOrOfTheProject)).select({ id: tProject.id })
    void connection.selectFrom(tProject).where(tProject.id.in(recursiveIssuesOfTheSecondOrOfTheProject)).select({ id: tProject.id })
    void connection.selectFrom(tProject).where(tProject.id.notIn(recursiveIssuesOfTheSecondOrOfTheProject)).select({ id: tProject.id })

    // Rule: a recursive select whose parts refer to no outer table runs on its own.
    const chainOfAnIssue = connection
        .selectFrom(tIssue)
        .where(tIssue.id.equals(2))
        .select({ id: tIssue.id, parentId: tIssue.parentId })
        .recursiveUnionAll((child) =>
            connection.selectFrom(ancestorIssue).join(child).on(child.parentId.equals(ancestorIssue.id)).select({ id: ancestorIssue.id, parentId: ancestorIssue.parentId }),
        )
        .executeSelectMany()
    assertType<Exact<typeof chainOfAnIssue, Promise<{ id: number; parentId?: number }[]>>>()

    // ---- Recursive selects -------------------------------------------------

    // Rule: the recursive arm must project the same columns with the same data
    // types as the anchor select.
    void connection.selectFrom(tIssue).where(tIssue.id.equals(1)).select({ id: tIssue.id, title: tIssue.title })
        .recursiveUnionAll((parent) => connection.selectFrom(tIssue).join(parent).on(tIssue.parentId.equals(parent.id)).select({ id: tIssue.id, title: tIssue.title }))
    void connection.selectFrom(tIssue).where(tIssue.id.equals(1)).select({ id: tIssue.id, title: tIssue.title })
        // @ts-expect-error `title` is a string in the anchor and an int in the recursive arm
        .recursiveUnionAll((parent) => connection.selectFrom(tIssue).join(parent).on(tIssue.parentId.equals(parent.id)).select({ id: tIssue.id, title: tIssue.priority }))
    void connection.selectFrom(tIssue).where(tIssue.id.equals(1)).select({ id: tIssue.id, title: tIssue.title })
        // @ts-expect-error the recursive arm omits the anchor's `title` column
        .recursiveUnionAll((parent) => connection.selectFrom(tIssue).join(parent).on(tIssue.parentId.equals(parent.id)).select({ id: tIssue.id }))
    // Rule: the recursive arm must not project a column the anchor does not have.
    void connection.selectFrom(tIssue).where(tIssue.id.equals(1)).select({ id: tIssue.id, title: tIssue.title })
        // @ts-expect-error the recursive arm projects a column the anchor does not have
        .recursiveUnionAll((parent) => connection.selectFrom(tIssue).join(parent).on(tIssue.parentId.equals(parent.id)).select({ id: tIssue.id, title: tIssue.title, extra: tIssue.priority }))

    // Rule: the recursive part has no aggregate on any database; a group by only on MariaDB and PostgreSQL, and
    // distinct only on MariaDB, PostgreSQL and SQLite.
    void connection.selectFrom(tIssue).where(tIssue.id.equals(1)).select({ id: tIssue.id })
        // @ts-expect-error the recursive part has an aggregate
        .recursiveUnionAll((parent) => connection.selectFrom(tIssue).join(parent).on(tIssue.parentId.equals(parent.id)).select({ id: connection.max(tIssue.id).valueWhenNull(0) }))
    void connection.selectFrom(tIssue).where(tIssue.id.equals(1)).select({ id: tIssue.id })
        .recursiveUnionAll((parent) => connection.selectFrom(tIssue).join(parent).on(tIssue.parentId.equals(parent.id)).select({ id: tIssue.id }).groupBy('id'))
    void connection.selectFrom(tIssue).where(tIssue.id.equals(1)).select({ id: tIssue.id })
        .recursiveUnionAll((parent) => connection.selectDistinctFrom(tIssue).join(parent).on(tIssue.parentId.equals(parent.id)).select({ id: tIssue.id }))
    // Rule: recursiveUnionAllOn repeats the columns of the select in the recursive part, so they have no aggregate.
    void connection.selectFrom(tIssue).select({ id: tIssue.id, n: connection.countAll() }).groupBy('id')
        // @ts-expect-error the columns repeated in the recursive part have an aggregate
        .recursiveUnionAllOn((parent) => parent.id.equals(tIssue.parentId))

    // Rule: the recursive arm must keep the anchor's optionality; an optional
    // column where the anchor's is required must not compile.
    void connection.selectFrom(tIssue).where(tIssue.id.equals(1)).select({ id: tIssue.id, title: tIssue.title })
        // @ts-expect-error `body` is optional, the anchor's `title` is required
        .recursiveUnionAll((parent) => connection.selectFrom(tIssue).join(parent).on(tIssue.parentId.equals(parent.id)).select({ id: tIssue.id, title: tIssue.body }))

    // Rule: the recursive reference exposes only the anchor's columns.
    void connection.selectFrom(tIssue).where(tIssue.id.equals(1)).select({ id: tIssue.id, title: tIssue.title })
        // @ts-expect-error `bogus` is not a column of the recursive reference
        .recursiveUnionAll((parent) => connection.selectFrom(tIssue).join(parent).on(tIssue.parentId.equals(parent.bogus)).select({ id: tIssue.id, title: tIssue.title }))

    // Rule: the `recursiveUnion*On` condition may reference only the recursive
    // reference and the anchor's FROM tables; another table must not compile.
    void connection.selectFrom(tIssue).where(tIssue.id.equals(1)).select({ id: tIssue.id, title: tIssue.title })
        .recursiveUnionAllOn((child) => child.id.equals(tIssue.parentId))
    void connection.selectFrom(tIssue).where(tIssue.id.equals(1)).select({ id: tIssue.id, title: tIssue.title })
        // @ts-expect-error tProject is not in scope of the recursive condition
        .recursiveUnionAllOn((child) => child.id.equals(tProject.id))

    // Rule: the recursive reference columns keep the anchor's data types.
    void connection.selectFrom(tIssue).where(tIssue.id.equals(1)).select({ id: tIssue.id, title: tIssue.title })
        // @ts-expect-error child.title is a string; tIssue.parentId is int
        .recursiveUnionAllOn((child) => child.title.equals(tIssue.parentId))
}

test('subqueries-negative-types', () => {
    expect(typeof _typeNegatives).toBe('function')
})
