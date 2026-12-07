// Model-first dynamic conditions: `DynamicConditionForModel<Model>` derives the
// filter-criteria type from a plain business interface instead of from the
// value-source map or a hand-written descriptor map. This file proves it is
// EQUIVALENT to the descriptor form — same accepted filter, same emitted SQL —
// and that the derived type maps each value category to the right filter.
//
// `DynamicConditionForModel<M>` is sugar for `DynamicCondition<DynamicDefinitionForModel<M>>`;
// the mapping (`DynamicDefinitionForModel`) turns `number → 'int'`, `string →
// 'string'`, `bigint → 'bigint'`, `Date → 'localDateTime'`, a literal union →
// `EnumType<…, string>`, and a nested object → a nested definition.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssue, tIssueWorklog, tProject, tOrganization } from '../../domain/connection.js'
import { ctx } from './setup.js'
import {
    type EnumType,
    type ComparableType,
    type ScaledBigInt,
    type ScaledBigIntsType,
    type ScaledBigIntType,
    type DynamicCondition,
    type DynamicConditionForModel,
    type DynamicDefinitionForModel,
    type OrderByForModel,
    sync,
    type DeepPickPaths,
} from '#ts-sql-query'

// Business model (upper layer) — no ts-sql-query types.
interface IssueModel {
    id: number
    title: string
    priority: number
    viewCount: bigint
    estimatedHours: number
    externalRef: string // uuid stored as a string
    createdAt: Date
}

const selectFields = {
    id: tIssue.id,
    title: tIssue.title,
    priority: tIssue.priority,
    viewCount: tIssue.viewCount,
    estimatedHours: tIssue.estimatedHours,
    externalRef: tIssue.externalRef,
    createdAt: tIssue.createdAt,
}

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('from-model/maps-each-value-category-to-the-descriptor-form', () => {
        // The model-derived definition equals the hand-written descriptor map.
        assertType<
            Exact<
                DynamicDefinitionForModel<IssueModel>,
                {
                    id: 'int'
                    title: 'string'
                    priority: 'int'
                    viewCount: 'bigint'
                    estimatedHours: 'int'
                    externalRef: 'string'
                    createdAt: 'localDateTime'
                }
            >
        >()
    })

    test('from-model/enum-and-nested-mapping', () => {
        type M = { status: 'open' | 'closed'; org: { id: number; name: string } }
        assertType<Exact<DynamicDefinitionForModel<M>, { status: EnumType<'open' | 'closed', string>; org: { id: 'int'; name: 'string' } }>>()
    })

    test('from-model/emits-the-same-sql-as-the-descriptor-form', async () => {
        // Same filter value, typed two ways: from the model vs from the
        // descriptor map. Both must route through withValues identically.
        const fromModel: DynamicConditionForModel<IssueModel> = {
            or: [{ title: { startsWithInsensitive: 'Re' } }, { priority: { greaterThan: 3 } }],
            viewCount: { greaterOrEqual: 10n },
            externalRef: { containsInsensitive: 'abc' },
        }
        const fromDescriptor: DynamicCondition<{
            id: 'int'
            title: 'string'
            priority: 'int'
            viewCount: 'bigint'
            estimatedHours: 'int'
            externalRef: 'string'
            createdAt: 'localDateTime'
        }> = fromModel // the model-derived type is assignable to the descriptor form

        // Same filter, routed two ways: the model-derived type and the
        // descriptor form. Each emits its SQL through the interceptor; both
        // must come out identical.
        ctx.mockNext([])
        sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(ctx.conn.dynamicConditionFor(selectFields).withValues(fromModel))
                .select({ id: tIssue.id })
                .orderBy('id')
                .executeSelectMany(),
        )
        const modelSql = ctx.lastSql
        const modelParams = ctx.lastParams

        ctx.mockNext([])
        sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(ctx.conn.dynamicConditionFor(selectFields).withValues(fromDescriptor))
                .select({ id: tIssue.id })
                .orderBy('id')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toBe(modelSql)
        expect(ctx.lastParams).toEqual(modelParams)
        expect(modelSql).toMatchInlineSnapshot(
            `"select id as id from issue where (lower(title) like lower(?1 || '%') escape '\\' or priority > ?2) and view_count >= ?3 and lower(external_ref) like lower('%' || ?4 || '%') escape '\\' order by id"`,
        )
        expect(modelParams).toMatchInlineSnapshot(`
          [
            "Re",
            3,
            10n,
            "abc",
          ]
        `)
    })

    test('from-model/nested-filter-emits-expected-sql', async () => {
        const organization = tOrganization.forUseInLeftJoinAs('organization')
        const fields = {
            id: tProject.id,
            name: tProject.name,
            organization: { id: organization.id, name: organization.name },
        }
        interface ProjectModel {
            id: number
            name: string
            organization?: { id: number; name: string }
        }

        const filter: DynamicConditionForModel<ProjectModel> = {
            name: { contains: 'foo' },
            organization: { name: { equals: 'Acme' } },
        }

        ctx.mockNext([])
        sync(
            ctx.conn
                .selectFrom(tProject)
                .optionalLeftOuterJoin(organization)
                .on(organization.id.equals(tProject.organizationId))
                .where(ctx.conn.dynamicConditionFor(fields).withValues(filter))
                .select({ id: tProject.id })
                .orderBy('id')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as id from project left outer join organization as organization on organization.id = project.organization_id where project.name like ('%' || ?1 || '%') escape '\\' and organization.name = ?2 order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "foo",
            "Acme",
          ]
        `)
    })

    interface IssueOrderModel {
        id: number
        title: string
        priority: number
        createdAt: Date
        tags: string[] // not orderable (an array)
        author: { id: number; name: string } // nested projection — order by its leaves
    }

    test('from-model/order-by-clause-type', () => {
        // A single clause: a scalar field PATH, optionally followed by an ordering mode.
        // Matching the runtime, scalar leaves of nested objects are orderable by their
        // dotted path; the object itself, and arrays, are not.
        type Clause = OrderByForModel<IssueOrderModel>
        const ok1: Clause = 'title'
        const ok2: Clause = 'priority desc'
        const ok3: Clause = 'createdAt asc nulls last'
        const ok4: Clause = 'title insensitive'
        const ok5: Clause = 'author.name' // nested scalar leaf
        const ok6: Clause = 'author.id desc'
        expect([ok1, ok2, ok3, ok4, ok5, ok6]).toHaveLength(6)
        // The EXACT clause union for a single-leaf model: the bare path plus all
        // 13 OrderByMode suffixes (asc/desc × {∅|nulls first|nulls last} ×
        // {∅|insensitive}) — pinned so an extra/missing form is a type failure.
        assertType<
            Exact<
                OrderByForModel<{ id: number }>,
                | 'id'
                | 'id asc'
                | 'id desc'
                | 'id asc nulls first'
                | 'id asc nulls last'
                | 'id desc nulls first'
                | 'id desc nulls last'
                | 'id insensitive'
                | 'id asc insensitive'
                | 'id desc insensitive'
                | 'id asc nulls first insensitive'
                | 'id asc nulls last insensitive'
                | 'id desc nulls first insensitive'
                | 'id desc nulls last insensitive'
            >
        >()
        // Negative-type assertions (the rejected clauses) live in
        // types.negative/dynamic-condition.from-model.test.ts.
    })

    test('from-model/order-by-admits-every-mode-form', () => {
        // OrderByForModel<M> admits the bare path plus all 13 OrderByMode
        // suffixes — asc/desc × {∅ | nulls first | nulls last} × {∅ |
        // insensitive} — i.e. 14 forms per orderable leaf. The clause-type
        // test above only spot-checks a few; this pins the whole set on a
        // top-level leaf and on a nested dotted path. (The other modes are
        // otherwise reached only through the 2-arg `.orderBy(col, mode)` API.)
        const priorityModes: OrderByForModel<IssueOrderModel>[] = [
            'priority',
            'priority asc',
            'priority desc',
            'priority asc nulls first',
            'priority asc nulls last',
            'priority desc nulls first',
            'priority desc nulls last',
            'priority insensitive',
            'priority asc insensitive',
            'priority desc insensitive',
            'priority asc nulls first insensitive',
            'priority asc nulls last insensitive',
            'priority desc nulls first insensitive',
            'priority desc nulls last insensitive',
        ]
        const nestedModes: OrderByForModel<IssueOrderModel>[] = [
            'author.id',
            'author.id asc',
            'author.id desc',
            'author.id asc nulls first',
            'author.id asc nulls last',
            'author.id desc nulls first',
            'author.id desc nulls last',
            'author.id insensitive',
            'author.id asc insensitive',
            'author.id desc insensitive',
            'author.id asc nulls first insensitive',
            'author.id asc nulls last insensitive',
            'author.id desc nulls first insensitive',
            'author.id desc nulls last insensitive',
        ]
        expect(priorityModes).toHaveLength(14)
        expect(nestedModes).toHaveLength(14)
    })

    test('from-model/order-by-string-feeds-orderByFromString', async () => {
        // The typed clauses are joined into the plain string `orderByFromString` takes;
        // the order-by column names are matched against the projected (model) names.
        const order: OrderByForModel<IssueOrderModel>[] = ['priority desc', 'title asc']

        ctx.mockNext([])
        sync(
            ctx.conn
                .selectFrom(tIssue)
                .select({ id: tIssue.id, title: tIssue.title, priority: tIssue.priority })
                .orderByFromString(order.join(', '))
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, title as title, priority as priority from issue order by priority desc, title asc"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
    })

    test('from-model/order-by-nested-leaf-in-complex-projection', async () => {
        // The runtime resolves a dotted order-by path into the nested projection, so
        // ordering by `organization.name` works on a complex projection. OrderByForModel
        // mirrors this: the nested scalar leaf is orderable, the object itself is not.
        interface ProjectWithOrgModel {
            id: number
            name: string
            organization?: { id: number; name: string }
        }
        const organization = tOrganization.forUseInLeftJoinAs('organization')
        const order: OrderByForModel<ProjectWithOrgModel>[] = ['organization.name asc nulls last', 'name desc']

        ctx.mockNext([])
        sync(
            ctx.conn
                .selectFrom(tProject)
                .optionalLeftOuterJoin(organization)
                .on(organization.id.equals(tProject.organizationId))
                .select({ id: tProject.id, name: tProject.name, organization: { id: organization.id, name: organization.name } })
                .orderByFromString(order.join(', '))
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.id as id, project.name as name, organization.id as "organization.id", organization.name as "organization.name" from project left outer join organization as organization on organization.id = project.organization_id order by organization.name is null, "organization.name" asc, name desc"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
    })

    test('from-model/temporal-values-and-branded-scalars-are-values-of-the-model', () => {
        // A value of Temporal is a value, like a Date: it is filtered and ordered by, and none of its properties is a
        // path; a branded string or number is compared; a ScaledBigInt is our data type of its scale, and one with a brand
        // the family of the scaled bigints
        type Code = string & { readonly __brand: 'Code' }
        type Cents = number & { readonly __brand: 'Cents' }
        type Fee = ScaledBigInt<2> & { readonly __brand: 'Fee' }
        interface CalendarModel {
            id: number
            code: Code
            price: Cents
            amount: ScaledBigInt<2>
            units: ScaledBigInt<0>
            fee: Fee
            day: Temporal.PlainDate
            time: Temporal.PlainTime
            dayTime: Temporal.PlainDateTime
            month: Temporal.PlainYearMonth
            birthday: Temporal.PlainMonthDay
            took: Temporal.Duration
            at: Temporal.Instant
            zoned: Temporal.ZonedDateTime
        }
        type Definition = DynamicDefinitionForModel<CalendarModel>
        assertType<
            Exact<
                Definition,
                {
                    id: 'int'
                    code: ComparableType<Code, string>
                    price: ComparableType<Cents, string>
                    amount: ScaledBigIntType<2>
                    units: ScaledBigIntType<0>
                    fee: ScaledBigIntsType<Fee, string>
                    day: 'plainDate'
                    time: 'plainTime'
                    dayTime: 'plainDateTime'
                    month: 'plainYearMonth'
                    birthday: 'plainMonthDay'
                    took: 'duration'
                    at: 'instant'
                    zoned: 'zonedDateTime'
                }
            >
        >()
        type Leaves = 'id' | 'code' | 'price' | 'amount' | 'units' | 'fee' | 'day' | 'time' | 'dayTime' | 'month' | 'birthday' | 'took' | 'at' | 'zoned'
        assertType<Exact<Extract<OrderByForModel<CalendarModel>, Leaves>, Leaves>>()
        assertType<Exact<Extract<OrderByForModel<CalendarModel>, `${string}.${string}`>, never>>()
        assertType<Exact<DeepPickPaths<CalendarModel>, Leaves>>()
    })

    test('from-model/forwards-the-extension-type-argument', () => {
        // DynamicConditionForModel forwards its second EXTENSION type arg to
        // DynamicCondition unchanged — it is sugar for
        // DynamicCondition<DynamicDefinitionForModel<M>, EXT>.
        interface SimpleModel {
            id: number
            title: string
        }
        type Ext = { byName: (rules: string | null | undefined) => ReturnType<typeof ctx.conn.noValueBoolean> }
        assertType<Exact<DynamicConditionForModel<SimpleModel, Ext>, DynamicCondition<DynamicDefinitionForModel<SimpleModel>, Ext>>>()
    })
    test('from-model/boolean-field-maps-and-rounds', async () => {
        // A `boolean` model field maps to the 'boolean' descriptor and an array
        // model field maps to `never` (not filterable). The rounded
        // `{ flag: { equals: true } }` filter must emit the same SQL+params as
        // the direct `billable.equals(true)`.
        assertType<Exact<DynamicDefinitionForModel<{ flag: boolean }>, { flag: 'boolean' }>>()
        assertType<Exact<DynamicDefinitionForModel<{ id: number; tags: string[] }>, { id: 'int'; tags: never }>>()

        const fields = { id: tIssueWorklog.id, flag: tIssueWorklog.billable }
        const filter: DynamicConditionForModel<{ id: number; flag: boolean }> = { flag: { equals: true } }

        ctx.mockNext([])
        sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(ctx.conn.dynamicConditionFor(fields).withValues(filter))
                .select({ id: tIssueWorklog.id })
                .orderBy('id')
                .executeSelectMany(),
        )
        const dynSql = ctx.lastSql
        const dynParams = ctx.lastParams

        ctx.mockNext([])
        sync(ctx.conn.selectFrom(tIssueWorklog).where(tIssueWorklog.billable.equals(true)).select({ id: tIssueWorklog.id }).orderBy('id').executeSelectMany())

        expect(ctx.lastSql).toBe(dynSql)
        expect(ctx.lastParams).toEqual(dynParams)
        expect(dynSql).toMatchInlineSnapshot(`"select id as id from issue_worklog where billable = ?1 order by id"`)
        expect(dynParams).toMatchInlineSnapshot(`
          [
            true,
          ]
        `)
    })

    test('from-model/numeric-literal-union-maps-to-enum', async () => {
        // A NUMERIC-literal union model field maps to `EnumType<T, string>` — the
        // `[number] extends [T]` FALSE branch of DynamicDefinitionForModel (a widened
        // `number` does not extend a literal union). The rounded
        // `{ level: { equals: 2 } }` filter over an
        // int value source emits the same SQL+params as the direct `priority.equals(2)`.
        assertType<Exact<DynamicDefinitionForModel<{ level: 1 | 2 | 3 }>, { level: EnumType<1 | 2 | 3, string> }>>()

        const fields = { level: tIssue.priority }
        const filter: DynamicConditionForModel<{ level: 1 | 2 | 3 }> = { level: { equals: 2 } }

        ctx.mockNext([])
        sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(ctx.conn.dynamicConditionFor(fields).withValues(filter))
                .select({ id: tIssue.id })
                .orderBy('id')
                .executeSelectMany(),
        )
        const dynSql = ctx.lastSql
        const dynParams = ctx.lastParams

        ctx.mockNext([])
        sync(ctx.conn.selectFrom(tIssue).where(tIssue.priority.equals(2)).select({ id: tIssue.id }).orderBy('id').executeSelectMany())

        expect(ctx.lastSql).toBe(dynSql)
        expect(ctx.lastParams).toEqual(dynParams)
        expect(dynSql).toMatchInlineSnapshot(`"select id as id from issue where priority = ?1 order by id"`)
        expect(dynParams).toMatchInlineSnapshot(`
          [
            2,
          ]
        `)
    })

    test('from-model/model-that-refers-to-itself', () => {
        // An interface that refers to itself has a filter up to the 5 levels of a definition: `parent` four times,
        // and the fifth `parent` has no filter
        interface Node {
            id: number
            parent?: Node
        }
        assertType<
            Exact<
                DynamicDefinitionForModel<Node>,
                { id: 'int'; parent: { id: 'int'; parent: { id: 'int'; parent: { id: 'int'; parent: { id: 'int'; parent: never } } } } }
            >
        >()
        const filter: DynamicConditionForModel<Node> = {
            id: { equals: 1 },
            parent: { or: [{ id: { equals: 2 } }, { parent: { parent: { parent: { id: { equals: 5 } } } } }] },
        }
        expect(filter.parent?.or).toHaveLength(2)
    })

    test('from-model/sixth-level-of-the-model-has-no-filter', () => {
        // The fifth level of the model filters its values; an object in it, the sixth level, has no filter
        interface DeepModel {
            a: { b: { c: { d: { x: number; e: { f: number } } } } }
        }
        assertType<Exact<DynamicDefinitionForModel<DeepModel>['a']['b']['c']['d'], { x: 'int'; e: never }>>()
        type FifthLevel = NonNullable<NonNullable<NonNullable<NonNullable<DynamicConditionForModel<DeepModel>['a']>['b']>['c']>['d']>
        assertType<Exact<keyof FifthLevel, 'not' | 'and' | 'or' | 'x'>>()
        const filter: DynamicConditionForModel<DeepModel> = { a: { b: { c: { d: { x: { equals: 1 }, not: { x: { equals: 2 } } } } } } }
        expect(filter.a?.b?.c?.d?.x).toEqual({ equals: 1 })
    })

    test('from-model/typed-filter-wrapped-in-and', async () => {
        // A filter in a variable goes inside the `and` of another one, and gives the same condition
        const byTitle: DynamicConditionForModel<IssueModel> = { title: { startsWithInsensitive: 'Re' }, priority: { greaterThan: 3 } }
        const wrapped: DynamicConditionForModel<IssueModel> = { and: [byTitle] }

        ctx.mockNext([])
        sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(ctx.conn.dynamicConditionFor(selectFields).withValues(byTitle))
                .select({ id: tIssue.id })
                .orderBy('id')
                .executeSelectMany(),
        )
        const plainSql = ctx.lastSql
        const plainParams = ctx.lastParams

        ctx.mockNext([])
        sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(ctx.conn.dynamicConditionFor(selectFields).withValues(wrapped))
                .select({ id: tIssue.id })
                .orderBy('id')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toBe(plainSql)
        expect(ctx.lastParams).toEqual(plainParams)
        expect(plainParams).toEqual(['Re', 3])
    })

    test('from-model/recursive-filter-of-the-user-is-assignable', () => {
        // A filter interface of yours that refers to itself, like the state of a search screen, is a filter of the
        // model; and a recursive function walks `and`, `or` and `not` at any depth
        interface IssueSearch {
            title?: { contains?: string }
            priority?: { equals?: number }
            and?: IssueSearch[]
            or?: IssueSearch[]
            not?: IssueSearch
        }
        const search: IssueSearch = { or: [{ priority: { equals: 1 } }, { and: [{ not: { title: { contains: 'x' } } }] }] }
        const filter: DynamicConditionForModel<IssueModel> = search

        function countFields(f: DynamicConditionForModel<IssueModel>): number {
            let count = (f.title ? 1 : 0) + (f.priority ? 1 : 0)
            for (const inner of f.and ?? []) {
                if (inner) {
                    count += countFields(inner)
                }
            }
            for (const inner of f.or ?? []) {
                if (inner) {
                    count += countFields(inner)
                }
            }
            if (f.not) {
                count += countFields(f.not)
            }
            return count
        }
        expect(countFields(filter)).toBe(2)
    })
})
