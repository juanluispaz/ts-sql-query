// Type-system edges: the non-`TableLike` else arm of the `InsertableRow` /
// `UpdatableRow` / `UpdatableOnInsertConflictRow` / `SelectedRow` aliases (fed
// an `extractColumnsFrom(...)` column-bag, which resolves through the
// `InferSourceFrom<...>` branch), and `DynamicDefinitionForModel`'s
// `boolean -> 'boolean'` and non-filterable `-> never` (array/binary/RegExp/Map)
// mappings.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact, type Extends } from '../../../../lib/assertType.js'
import {
    type InsertableRow,
    type UpdatableRow,
    type UpdatableOnInsertConflictRow,
    type SelectedRow,
    type SelectedRowProjectedAsNullable,
    type SelectedValuesProjectedAsNullable,
    type TableOrViewLeftJoinOf,
    fromRef,
    type DynamicDefinitionForModel,
    extractColumnsFrom,
    type PickValuesPath,
} from '#ts-sql-query'
import { tCountry, tIssue, tProject } from '../../domain/connection.js'
import { ctx } from './setup.js'

// `extractColumnsFrom(tCountry)` is a plain column-BAG (a record of value
// sources), NOT an `TableLike`, so the Row aliases below resolve through their
// `: InferSourceFrom<TABLE>` else arm rather than the `extends TableLike<any> ?` arm.
const countryCols = extractColumnsFrom(tCountry)
type CountryBag = typeof countryCols

// `extractColumnsFrom(tProject)` is a column-BAG carrying an OPTIONAL leaf
// (`archivedAt`), so the ProjectedAsNullable else arm below has an optional
// column to flip (tCountry has none).
const projectCols = extractColumnsFrom(tProject)
type ProjectBag = typeof projectCols

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('write-side-row-aliases-else-arm-accept-a-column-bag', () => {
        // The non-`TableLike` else arm of the write-side Row aliases produces a
        // usable insert/update shape from a column-bag. A plain-value row is
        // assignable to `InsertableRow` (all required: tCountry has no defaults);
        // a partial row to the optional `UpdatableRow` / `UpdatableOnInsertConflictRow`.
        const insertable: InsertableRow<CountryBag> = { code: 'US', name: 'United States', region: 'Americas' }
        const updatable: UpdatableRow<CountryBag> = { name: 'Renamed' }
        const onConflict: UpdatableOnInsertConflictRow<CountryBag> = { region: 'Europe' }

        expect(insertable).toEqual({ code: 'US', name: 'United States', region: 'Americas' })
        expect(updatable).toEqual({ name: 'Renamed' })
        expect(onConflict).toEqual({ region: 'Europe' })
    })

    test('selected-row-else-arm-resolves-the-plain-result-shape', () => {
        // `SelectedRow` over the same column-bag resolves to the plain result
        // object (all required leaves).
        assertType<Exact<SelectedRow<CountryBag>, { code: string; name: string; region: string }>>()
        // runtime witness: the bag projects the three columns.
        expect(Object.keys(countryCols).sort()).toEqual(['code', 'name', 'region'])
    })

    test('selected-row-projected-as-nullable-else-arm-flips-optional-leaf-to-null', () => {
        // The ProjectedAsNullable twin of the SelectedRow else-arm: over a
        // column-bag (non-`TableLike`) with an OPTIONAL leaf, it resolves through the
        // same `InferSourceFrom<...>` else arm but flips the optional `archivedAt`
        // to `Date | null` (present-null) instead of the `?: Date` the plain
        // `SelectedRow` uses; the required leaves stay required.
        // `SelectedValuesProjectedAsNullable` has the identical resolution.
        assertType<
            Exact<
                SelectedRow<ProjectBag>,
                {
                    id: number
                    organizationId: number
                    name: string
                    slug: string
                    published: boolean
                    archivedAt?: Date
                    createdAt: Date
                }
            >
        >()
        assertType<
            Exact<
                SelectedRowProjectedAsNullable<ProjectBag>,
                {
                    id: number
                    organizationId: number
                    name: string
                    slug: string
                    published: boolean
                    archivedAt: Date | null
                    createdAt: Date
                }
            >
        >()
        assertType<Exact<SelectedValuesProjectedAsNullable<ProjectBag>, SelectedRowProjectedAsNullable<ProjectBag>>>()
        // runtime witness: the bag projects the project columns.
        expect('archivedAt' in projectCols).toBe(true)
    })

    test('from-ref-left-join-overload-returns-a-left-join-ref', () => {
        // `fromRef(table, ref)` has two overloads keyed on the ref kind. Passing a
        // LEFT-JOIN ref (`ForUseInLeftJoin` / `TableOrViewLeftJoinOf`) selects the
        // second overload, whose result is a left-join table ref — distinct from
        // the inner-join overload the docs example exercises. At runtime fromRef
        // returns its input (identity).
        const projectLeft = tProject.forUseInLeftJoin()
        const leftRef: TableOrViewLeftJoinOf<typeof tProject> = projectLeft
        const recovered = fromRef(tProject, leftRef)
        assertType<Extends<typeof recovered, TableOrViewLeftJoinOf<typeof tProject>>>()
        expect(recovered).toBe(projectLeft)
    })

    test('from-ref-left-join-columns-keep-the-left-join-optionality', () => {
        // A helper receiving a left-join ref: the columns it recovers are the left join's, so
        // an object of them is optional in the result, like one of the left-joined table.
        function availableFields<REF extends TableOrViewLeftJoinOf<typeof tProject, 'proj'>>(ref: REF) {
            const project = fromRef(tProject, ref)
            return { id: tIssue.id, project: { id: project.id, name: project.name } }
        }
        type AllColumns = PickValuesPath<ReturnType<typeof availableFields>, 'id' | 'project'>
        assertType<Exact<AllColumns, { id: number; project?: { id: number; name: string } }>>()
    })

    test('pick-values-path-of-a-nested-path-keeps-only-that-leaf', () => {
        // Picking a path into an object brings that leaf only; picking the object brings all of it.
        const project = tProject.forUseInLeftJoinAs('proj')
        const availableFields = { id: tIssue.id, project: { id: project.id, name: project.name } }
        assertType<Exact<PickValuesPath<typeof availableFields, 'id' | 'project.name'>, { id: number; project?: { name: string } }>>()
        assertType<Exact<PickValuesPath<typeof availableFields, 'id' | 'project'>, { id: number; project?: { id: number; name: string } }>>()
        assertType<Exact<PickValuesPath<typeof availableFields, 'id' | 'project' | 'project.name'>, { id: number; project?: { id: number; name: string } }>>()
    })

    test('dynamic-definition-for-model-maps-boolean-to-the-boolean-descriptor', () => {
        // `DynamicDefinitionForModel` maps a `boolean` field to the `'boolean'`
        // descriptor.
        interface BillingModel {
            id: number
            billable: boolean
        }
        assertType<Exact<DynamicDefinitionForModel<BillingModel>, { id: 'int'; billable: 'boolean' }>>()
    })

    test('dynamic-definition-for-model-maps-non-filterable-fields-to-never', () => {
        // Non-filterable fields (arrays, binary, RegExp, Map) map to `never`.
        interface MixedModel {
            tags: string[]
            blob: Uint8Array
            pat: RegExp
            lookup: Map<string, number>
        }
        assertType<Exact<DynamicDefinitionForModel<MixedModel>, { tags: never; blob: never; pat: never; lookup: never }>>()
    })
})
