// Compile-time negative tests for a constant in the group by and the order by on the sqlserver dialect: a value that is
// the same in every row (a const, an operation of constants, the current date, a fragment whose `${}` are all constants
// or that has none) adds nothing there, so neither compiles with one. These never execute any SQL: the value of the test is that `validate:tests` (tsc) rejects each
// `@ts-expect-error` line. If the library stops rejecting one of these, the directive becomes "unused" and the build
// fails with `TS2578`.
//
// Every `@ts-expect-error` MUST be accompanied by a comment naming the rule it enforces. DESIGN §6. Each one sits next
// to a positive control that differs only in the thing under test.

import { test, expect } from '../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../lib/assertType.js'
import type { DBConnection } from '../domain/connection.js'
import { tIssue, tProject } from '../domain/connection.js'

declare const connection: DBConnection

// The body of `_typeNegatives` is checked by tsc but never executed at runtime
function _typeNegatives() {
    // ---- Group by ----------------------------------------------------------

    // Rule: a constant doesn't change the groups: groupBy of one doesn't compile. Positive control: a column
    void connection.selectFrom(tIssue).select({ issues: connection.countAll() }).groupBy(tIssue.projectId)
    // @ts-expect-error groupBy of a constant adds nothing: its value is the same in every row
    void connection.selectFrom(tIssue).select({ issues: connection.countAll() }).groupBy(connection.const(1, 'int'))
    // @ts-expect-error an operation of constants is a constant
    void connection.selectFrom(tIssue).select({ issues: connection.countAll() }).groupBy(connection.const(1, 'int').add(connection.const(2, 'int')))
    // @ts-expect-error the current date is the same in every row of the query
    void connection.selectFrom(tIssue).select({ issues: connection.countAll() }).groupBy(connection.currentDate())
    // @ts-expect-error a constant next to a column is rejected too
    void connection.selectFrom(tIssue).select({ issues: connection.countAll() }).groupBy(tIssue.projectId, connection.const(1, 'int'))
    // @ts-expect-error a constant that disallows the query is still a constant
    void connection.selectFrom(tIssue).select({ issues: connection.countAll() }).groupBy(connection.const(1, 'int').disallowWhen(true, 'Not allowed'))
    // @ts-expect-error before the select too
    void connection.selectFrom(tIssue).groupBy(connection.const(1, 'int'))

    // Rule: the name of a column of the select that is a constant isn't a name groupBy takes
    void connection.selectFrom(tIssue).select({ kind: connection.const('issue', 'string'), projectId: tIssue.projectId, issues: connection.countAll() }).groupBy('projectId')
    // @ts-expect-error kind is a constant: it isn't one of the names groupBy takes
    void connection.selectFrom(tIssue).select({ kind: connection.const('issue', 'string'), projectId: tIssue.projectId, issues: connection.countAll() }).groupBy('kind', 'projectId')

    // Rule: a fragment is a constant when every value of its `${}` is one, or it has none: what the user declares
    // @ts-expect-error a fragment whose only value is a constant is a constant
    void connection.selectFrom(tIssue).select({ issues: connection.countAll() }).groupBy(connection.fragmentWithType('int', 'required').sql`${connection.const(1, 'int')}`)
    // @ts-expect-error a fragment without values is a constant: its SQL names nothing of the query
    void connection.selectFrom(tIssue).select({ issues: connection.countAll() }).groupBy(connection.fragmentWithType('string', 'required').sql`lower('A')`)

    // What isn't known to be the same in every row compiles: a constant with a column, random(), a fragment of a column
    // or of random(), a select used as a value, and names and values mixed
    void connection.selectFrom(tIssue).select({ issues: connection.countAll() }).groupBy(connection.const(1, 'int').add(tIssue.projectId))
    void connection.selectFrom(tIssue).select({ issues: connection.countAll() }).groupBy(connection.random())
    void connection.selectFrom(tIssue).select({ issues: connection.countAll() }).groupBy(connection.fragmentWithType('int', 'required').sql`${tIssue.projectId} + ${connection.const(1, 'int')}`)
    void connection.selectFrom(tIssue).select({ issues: connection.countAll() }).groupBy(connection.fragmentWithType('double', 'required').sql`${connection.random()}`)
    void connection
        .selectFrom(tIssue)
        .select({ issues: connection.countAll() })
        .groupBy(connection.selectFrom(tProject).where(tProject.id.equals(1)).selectOneColumn(tProject.name).forUseAsInlineQueryValue())
    const mixed = connection.selectFrom(tIssue).select({ projectId: tIssue.projectId, issues: connection.countAll() }).groupBy('projectId', tIssue.title).executeSelectMany()
    assertType<Exact<typeof mixed, Promise<Array<{ projectId: number; issues: number }>>>>()

    // ---- Order by ----------------------------------------------------------

    // Rule: a constant doesn't change the order: orderBy of one doesn't compile. Positive control: a column
    void connection.selectFrom(tIssue).select({ id: tIssue.id }).orderBy(tIssue.id)
    // @ts-expect-error orderBy of a constant adds nothing: its value is the same in every row
    void connection.selectFrom(tIssue).select({ id: tIssue.id }).orderBy(connection.const(2, 'int'))
    // @ts-expect-error an optional constant too
    void connection.selectFrom(tIssue).select({ id: tIssue.id }).orderBy(connection.optionalConst(null, 'int'), 'desc')
    // @ts-expect-error an operation of constants is a constant
    void connection.selectFrom(tIssue).select({ id: tIssue.id }).orderBy(connection.const(1, 'int').add(connection.const(2, 'int')))
    // @ts-expect-error before the select too
    void connection.selectFrom(tIssue).orderBy(connection.const(2, 'int'))

    // Rule: the order by of a compound select doesn't take a constant either. Positive control: a value of no table
    void connection.selectFrom(tProject).select({ id: tProject.id }).union(connection.selectFrom(tIssue).select({ id: tIssue.id })).orderBy(connection.random())
    // @ts-expect-error orderBy of a constant adds nothing on a compound select
    void connection.selectFrom(tProject).select({ id: tProject.id }).union(connection.selectFrom(tIssue).select({ id: tIssue.id })).orderBy(connection.const(1, 'int'))

    // Rule: nor the order by of a recursive result. Positive control: the name of a column
    void connection
        .selectFrom(tIssue)
        .where(tIssue.id.equals(1))
        .select({ id: tIssue.id, title: tIssue.title })
        .recursiveUnionAll((parent) => connection.selectFrom(tIssue).join(parent).on(tIssue.parentId.equals(parent.id)).select({ id: tIssue.id, title: tIssue.title }))
        .orderBy('id')
    void connection
        .selectFrom(tIssue)
        .where(tIssue.id.equals(1))
        .select({ id: tIssue.id, title: tIssue.title })
        .recursiveUnionAll((parent) => connection.selectFrom(tIssue).join(parent).on(tIssue.parentId.equals(parent.id)).select({ id: tIssue.id, title: tIssue.title }))
        // @ts-expect-error orderBy of a constant adds nothing on a recursive result
        .orderBy(connection.const(2, 'int'))

    // Rule: a fragment of only constants is a constant in the order by too
    // @ts-expect-error orderBy of a fragment whose only value is a constant
    void connection.selectFrom(tIssue).select({ id: tIssue.id }).orderBy(connection.fragmentWithType('int', 'required').sql`${connection.const(2, 'int')}`)

    // What isn't known to be the same in every row compiles: the name of a column of the select that is a constant
    // (written as its alias), random(), a count, a fragment of a column, a raw fragment (written as it is)
    void connection.selectFrom(tIssue).select({ kind: connection.const('issue', 'string'), id: tIssue.id }).orderBy('kind').orderBy('id')
    void connection.selectFrom(tIssue).select({ id: tIssue.id }).orderBy(connection.random())
    void connection.selectFrom(tIssue).select({ projectId: tIssue.projectId, issues: connection.countAll() }).groupBy('projectId').orderBy(connection.countAll(), 'desc')
    void connection.selectFrom(tIssue).select({ id: tIssue.id }).orderBy(connection.fragmentWithType('int', 'required').sql`0 - ${tIssue.id}`)
    void connection.selectFrom(tIssue).select({ id: tIssue.id }).orderBy(connection.rawFragment`${connection.const(2, 'int')}`)
}

test('group-by-order-by-constants-negative-types', () => {
    expect(typeof _typeNegatives).toBe('function')
})
