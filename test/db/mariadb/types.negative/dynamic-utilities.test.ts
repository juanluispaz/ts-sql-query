// Compile-time negative tests for the dynamic pick, condition and order-by utilities.
// These never execute: the value is that `validate:tests` (tsc) rejects each
// `@ts-expect-error` line. Every negative names the rule it enforces, next to a
// positive control that must compile. DESIGN §6.

import { test, expect } from '../../../lib/testRunner.js'
import { dynamicPick, dynamicPickPaths, expandTypeFromDynamicPickPaths, expandTypeProjectedAsNullableFromDynamicPickPaths, type DynamicPick, type DynamicPickPaths, type PickValuesPath, type PickValuesPathProjectedAsNullable, type PickValuesPathWithAllProperties, type DynamicConditionForModel, type OrderByMode } from '#ts-sql-query'
import { assertType, type Exact } from '../../../lib/assertType.js'
import type { DBConnection } from '../domain/connection.js'
import { tIssue } from '../domain/connection.js'

declare const connection: DBConnection

const fields = { id: tIssue.id, title: tIssue.title, info: { priority: tIssue.priority, status: tIssue.status } }

function _typeNegatives() {
    // Positive controls.
    dynamicPick(fields, { title: true, info: { status: true } }, ['id', 'info.priority'])
    dynamicPickPaths(fields, ['title', 'info.status'], ['id', 'info'])

    // Rule: dynamicPick only accepts declared fields.
    // @ts-expect-error 'bogus' is not an available field
    dynamicPick(fields, { bogus: true })
    // Rule: a nested field of the map must exist on the nested object.
    // @ts-expect-error 'bogus' is not a field of info
    dynamicPick(fields, { info: { bogus: true } })
    // Rule: a value takes a boolean, not an object.
    // @ts-expect-error title is a value, not an object
    dynamicPick(fields, { title: { x: true } })
    // Rule: an always-included path must exist.
    // @ts-expect-error 'bogus' is not a path of the available fields
    dynamicPick(fields, {}, ['bogus'])
    // Rule: dynamicPickPaths only accepts existing paths.
    // @ts-expect-error 'info.bogus' is not a path of the available fields
    dynamicPickPaths(fields, ['info.bogus'])
    // Rule: a path can't continue past a value.
    // @ts-expect-error title is a value
    dynamicPickPaths(fields, ['title.x'])
    // Rule: an always-included path must exist.
    // @ts-expect-error 'bogus' is not a path of the available fields
    dynamicPickPaths(fields, [], ['bogus'])

    // Rule: the types take existing paths only.
    // @ts-expect-error 'bogus' is not a path of the available fields
    type Bad1 = DynamicPick<typeof fields, 'bogus'>
    // @ts-expect-error 'bogus' is not a path of the available fields
    type Bad2 = DynamicPickPaths<typeof fields, 'bogus'>
    // @ts-expect-error 'bogus' is not a path of the available fields
    type Bad3 = PickValuesPath<typeof fields, 'bogus'>
    // @ts-expect-error 'bogus' is not a path of the available fields
    type Bad4 = PickValuesPathWithAllProperties<typeof fields, 'bogus'>

    // Rule: a path that is always included can't be chosen.
    // @ts-expect-error 'id' is always included
    const choice: DynamicPickPaths<typeof fields, 'id'> = 'id'
    // Rule: a field that is always included isn't in the map.
    // @ts-expect-error 'id' is always included
    const map: DynamicPick<typeof fields, 'id'> = { id: true }

    // Rule: a literal union is equalable, not comparable, and takes its own values.
    type ModelFilter = DynamicConditionForModel<{ status: 'open' | 'closed' }>
    const okFilter: ModelFilter = { status: { in: ['open'] } }
    // @ts-expect-error 'other' is not one of the literal values
    const filter1: ModelFilter = { status: { in: ['other'] } }
    // @ts-expect-error a literal union has no ordering operators
    const filter2: ModelFilter = { status: { greaterThan: 'open' } }

    // Rule: OrderByMode takes the listed modes only.
    const okMode: OrderByMode = 'asc nulls last insensitive'
    // @ts-expect-error the insensitive word goes last
    const mode1: OrderByMode = 'insensitive asc'
    // @ts-expect-error 'nulls first' needs a direction
    const mode2: OrderByMode = 'nulls first'

    void choice; void map; void okFilter; void filter1; void filter2; void okMode; void mode1; void mode2
}

// Rule: expandTypeFromDynamicPickPaths takes the result of a select of what dynamicPickPaths picked from the same fields.
async function _rowsOfAnotherSelect<FIELDS extends DynamicPickPaths<typeof fields, 'id'>>(picked: FIELDS[]) {
    // Positive controls.
    const many = await connection.selectFrom(tIssue).select(dynamicPickPaths(fields, picked, ['id'])).executeSelectMany()
    const okMany: PickValuesPath<typeof fields, FIELDS | 'id'>[] = expandTypeFromDynamicPickPaths(fields, picked, many, ['id'])
    const one = await connection.selectFrom(tIssue).select(dynamicPickPaths(fields, picked)).executeSelectNoneOrOne()
    const okOne = expandTypeFromDynamicPickPaths(fields, picked, one)

    const other = await connection.selectFrom(tIssue).select({ lastRaw: tIssue.title }).executeSelectNoneOrOne()
    // @ts-expect-error the rows have none of the available fields
    expandTypeFromDynamicPickPaths(fields, picked, other)
    const otherRows = await connection.selectFrom(tIssue).select({ title: tIssue.title, lastRaw: tIssue.title }).executeSelectMany()
    // @ts-expect-error the rows have lastRaw, and of the fields only title
    expandTypeFromDynamicPickPaths(fields, picked, otherRows)
    const otherPage = await connection.selectFrom(tIssue).select({ lastRaw: tIssue.title }).orderBy('lastRaw').limit(1).offset(0).executeSelectPage()
    // @ts-expect-error the data of the page has none of the available fields
    expandTypeFromDynamicPickPaths(fields, picked, otherPage)
    const otherTypes = await connection
        .selectFrom(tIssue)
        .select({ id: tIssue.id, title: tIssue.id, info: { priority: tIssue.priority, status: tIssue.status } })
        .executeSelectMany()
    // @ts-expect-error title is a number in these rows, and a text in the available fields
    expandTypeFromDynamicPickPaths(fields, picked, otherTypes)
    const otherAsNull = await connection.selectFrom(tIssue).select({ lastRaw: tIssue.title }).projectingOptionalValuesAsNullable().executeSelectMany()
    // @ts-expect-error the rows have none of the available fields
    expandTypeProjectedAsNullableFromDynamicPickPaths(fields, picked, otherAsNull)

    void okMany; void okOne
}

// Rule: the rows must have every field, as a select of dynamicPickPaths has them (each one optional), with or without other columns.
async function _rowsOfSomeOfTheFields<FIELDS extends DynamicPickPaths<typeof fields, 'id'>>(picked: FIELDS[], absent: null | undefined) {
    // Positive control.
    const pickRows = await connection.selectFrom(tIssue).select({ ...dynamicPickPaths(fields, picked, ['id']), number: tIssue.number }).executeSelectMany()
    const okRows: PickValuesPath<typeof fields, FIELDS | 'id'>[] = expandTypeFromDynamicPickPaths(fields, picked, pickRows, ['id'])

    const rows = await connection.selectFrom(tIssue).select({ id: tIssue.id, number: tIssue.number }).executeSelectMany()
    // @ts-expect-error the rows have number, and of the fields only id
    expandTypeFromDynamicPickPaths(fields, picked, rows)
    const row = await connection.selectFrom(tIssue).select({ id: tIssue.id, number: tIssue.number }).executeSelectOne()
    // @ts-expect-error the row has number, and of the fields only id
    expandTypeFromDynamicPickPaths(fields, picked, row)
    const page = await connection.selectFrom(tIssue).select({ id: tIssue.id, number: tIssue.number }).orderBy('id').limit(1).offset(0).executeSelectPage()
    // @ts-expect-error the data of the page has number, and of the fields only id
    expandTypeFromDynamicPickPaths(fields, picked, page)
    const rowsAsNull = await connection.selectFrom(tIssue).select({ id: tIssue.id, number: tIssue.number }).projectingOptionalValuesAsNullable().executeSelectMany()
    // @ts-expect-error the rows have number, and of the fields only id
    expandTypeProjectedAsNullableFromDynamicPickPaths(fields, picked, rowsAsNull)

    // Positive control: no rows, written as an empty array.
    const okEmpty: PickValuesPath<typeof fields, FIELDS | 'id'>[] = expandTypeFromDynamicPickPaths(fields, picked, [], ['id'])

    const idRows = await connection.selectFrom(tIssue).select({ id: tIssue.id }).executeSelectMany()
    // @ts-expect-error the rows have of the fields only id
    expandTypeFromDynamicPickPaths(fields, picked, idRows, ['id'])
    const idRow = await connection.selectFrom(tIssue).select({ id: tIssue.id }).executeSelectOne()
    // @ts-expect-error the row has of the fields only id
    expandTypeFromDynamicPickPaths(fields, picked, idRow, ['id'])
    const idNoneOrOne = await connection.selectFrom(tIssue).select({ id: tIssue.id }).executeSelectNoneOrOne()
    // @ts-expect-error the row has of the fields only id
    expandTypeFromDynamicPickPaths(fields, picked, idNoneOrOne, ['id'])
    const idPage = await connection.selectFrom(tIssue).select({ id: tIssue.id }).orderBy('id').limit(1).offset(0).executeSelectPage()
    // @ts-expect-error the data of the page has of the fields only id
    expandTypeFromDynamicPickPaths(fields, picked, idPage, ['id'])
    // @ts-expect-error the rows have of the fields only id
    expandTypeFromDynamicPickPaths(fields, picked, Math.random() < 2 ? idRows : absent, ['id'])
    // @ts-expect-error the data of the page has of the fields only id
    expandTypeFromDynamicPickPaths(fields, picked, Math.random() < 2 ? idPage : absent, ['id'])
    const idRowsAsNull = await connection.selectFrom(tIssue).select({ id: tIssue.id }).projectingOptionalValuesAsNullable().executeSelectMany()
    // @ts-expect-error the rows have of the fields only id
    expandTypeProjectedAsNullableFromDynamicPickPaths(fields, picked, idRowsAsNull, ['id'])
    const idPageAsNull = await connection.selectFrom(tIssue).select({ id: tIssue.id }).projectingOptionalValuesAsNullable().orderBy('id').limit(1).offset(0).executeSelectPage()
    // @ts-expect-error the data of the page has of the fields only id
    expandTypeProjectedAsNullableFromDynamicPickPaths(fields, picked, idPageAsNull, ['id'])

    void okRows; void okEmpty
}

// Rule: a required field in the names always included must be required in the rows, as dynamicPickPaths gives it when it receives it as mandatory.
async function _mandatoryNotInThePick<FIELDS extends DynamicPickPaths<typeof fields, 'id'>>(picked: FIELDS[]) {
    // Positive controls: id mandatory in the pick too, and info.priority, a nested name, that isn't checked.
    const pickRows = await connection.selectFrom(tIssue).select(dynamicPickPaths(fields, picked, ['id'])).executeSelectMany()
    const okRows: PickValuesPath<typeof fields, FIELDS | 'id'>[] = expandTypeFromDynamicPickPaths(fields, picked, pickRows, ['id'])

    const rows = await connection.selectFrom(tIssue).select(dynamicPickPaths(fields, picked)).executeSelectMany()
    // @ts-expect-error id isn't always in the rows: pass it as mandatory to dynamicPickPaths too
    expandTypeFromDynamicPickPaths(fields, picked, rows, ['id'])
    const row = await connection.selectFrom(tIssue).select(dynamicPickPaths(fields, picked)).executeSelectNoneOrOne()
    // @ts-expect-error id isn't always in the row: pass it as mandatory to dynamicPickPaths too
    expandTypeFromDynamicPickPaths(fields, picked, row, ['id'])
    const page = await connection.selectFrom(tIssue).select(dynamicPickPaths(fields, picked)).limit(1).offset(0).executeSelectPage()
    // @ts-expect-error id isn't always in the data of the page: pass it as mandatory to dynamicPickPaths too
    expandTypeFromDynamicPickPaths(fields, picked, page, ['id'])
    const rowsAsNull = await connection.selectFrom(tIssue).select(dynamicPickPaths(fields, picked)).projectingOptionalValuesAsNullable().executeSelectMany()
    // @ts-expect-error id isn't always in the rows: pass it as mandatory to dynamicPickPaths too
    expandTypeProjectedAsNullableFromDynamicPickPaths(fields, picked, rowsAsNull, ['id'])

    void okRows
}

// Rule: an array of rows typed as the pick of the names passed compiles too, and keeps the check of the names always included.
function _rowsTypedAsThePick<FIELDS extends DynamicPickPaths<typeof fields, 'id'>>(
    picked: FIELDS[],
    rows: PickValuesPath<typeof fields, FIELDS | 'id'>[],
    allRows: readonly PickValuesPathWithAllProperties<typeof fields, FIELDS | 'id'>[] | null,
    rowsAsNull: PickValuesPathProjectedAsNullable<typeof fields, FIELDS | 'id'>[] | undefined,
    rowsWithoutId: PickValuesPath<typeof fields, FIELDS>[],
) {
    // Positive controls.
    const okRows = expandTypeFromDynamicPickPaths(fields, picked, rows, ['id'])
    const okAllRows = expandTypeFromDynamicPickPaths(fields, picked, allRows, ['id'])
    const okRowsAsNull = expandTypeProjectedAsNullableFromDynamicPickPaths(fields, picked, rowsAsNull, ['id'])
    const asThePick: PickValuesPath<typeof fields, FIELDS | 'id'>[] = okRows
    const allAsThePick: PickValuesPath<typeof fields, FIELDS | 'id'>[] | null = okAllRows
    const asThePickAsNull: PickValuesPathProjectedAsNullable<typeof fields, FIELDS | 'id'>[] | undefined = okRowsAsNull

    // @ts-expect-error id isn't in the rows: the pick they are typed with doesn't have it
    expandTypeFromDynamicPickPaths(fields, picked, rowsWithoutId, ['id'])

    void asThePick; void allAsThePick; void asThePickAsNull
    return { rows: okRows, allRows: okAllRows, rowsAsNull: okRowsAsNull }
}

// The names picked fixed in the function above: each result is an array with id and the names picked, also from readonly rows.
function _rowsTypedAsThePickWithFixedNames() {
    type Result = ReturnType<typeof _rowsTypedAsThePick<'title' | 'info.priority'>>
    type Row = Result['rows'][number]
    type AllRow = NonNullable<Result['allRows']>[number]
    type RowAsNull = NonNullable<Result['rowsAsNull']>[number]
    assertType<Exact<Result['rows'], Row[]>>()
    assertType<Exact<Result['allRows'], AllRow[] | null>>()
    assertType<Exact<Result['rowsAsNull'], RowAsNull[] | undefined>>()
    assertType<Exact<keyof Row, 'id' | 'title' | 'info'>>()
    assertType<Exact<Row['id'], number>>()
    assertType<Exact<Row['title'], string>>()
    assertType<Exact<keyof AllRow, 'id' | 'title' | 'info'>>()
    assertType<Exact<AllRow['id'], number>>()
    assertType<Exact<AllRow['title'], string>>()
    assertType<Exact<keyof RowAsNull, 'id' | 'title' | 'info'>>()
    assertType<Exact<RowAsNull['id'], number>>()
    assertType<Exact<NonNullable<RowAsNull['info']>['priority'], number>>()
}

// Rule: a readonly array of the rows of a select of the pick is an array of rows, with the type of the same rows not readonly.
async function _readonlyRowsOfTheSelect<FIELDS extends DynamicPickPaths<typeof fields, 'id'>>(picked: FIELDS[], absent: null | undefined) {
    const many = await connection.selectFrom(tIssue).select(dynamicPickPaths(fields, picked, ['id'])).executeSelectMany()
    const readonlyMany: readonly (typeof many)[number][] = many
    const fromMany = expandTypeFromDynamicPickPaths(fields, picked, many, ['id'])
    const fromReadonly = expandTypeFromDynamicPickPaths(fields, picked, readonlyMany, ['id'])
    assertType<Exact<typeof fromReadonly, typeof fromMany>>()
    const fromReadonlyOrAbsent = expandTypeFromDynamicPickPaths(fields, picked, Math.random() < 2 ? readonlyMany : absent, ['id'])
    assertType<Exact<typeof fromReadonlyOrAbsent, typeof fromMany | null | undefined>>()

    const manyAsNull = await connection.selectFrom(tIssue).select(dynamicPickPaths(fields, picked, ['id'])).projectingOptionalValuesAsNullable().executeSelectMany()
    const readonlyManyAsNull: readonly (typeof manyAsNull)[number][] = manyAsNull
    const fromManyAsNull = expandTypeProjectedAsNullableFromDynamicPickPaths(fields, picked, manyAsNull, ['id'])
    const fromReadonlyAsNull = expandTypeProjectedAsNullableFromDynamicPickPaths(fields, picked, readonlyManyAsNull, ['id'])
    assertType<Exact<typeof fromReadonlyAsNull, typeof fromManyAsNull>>()
    const fromReadonlyAsNullOrAbsent = expandTypeProjectedAsNullableFromDynamicPickPaths(fields, picked, Math.random() < 2 ? readonlyManyAsNull : absent, ['id'])
    assertType<Exact<typeof fromReadonlyAsNullOrAbsent, typeof fromManyAsNull | null | undefined>>()
}

// Rule: a page whose data is a readonly array gets the data of a page with a mutable one. Only positive controls.
async function _readonlyPageOfTheSelect<FIELDS extends DynamicPickPaths<typeof fields, 'id'>>(picked: FIELDS[], absent: null | undefined) {
    const page = await connection.selectFrom(tIssue).select(dynamicPickPaths(fields, picked, ['id'])).orderBy('id').limit(1).offset(0).executeSelectPage()
    const readonlyPage: { readonly data: readonly (typeof page.data)[number][]; count: number } = page
    const fromPage = expandTypeFromDynamicPickPaths(fields, picked, page, ['id'])
    const fromReadonly = expandTypeFromDynamicPickPaths(fields, picked, readonlyPage, ['id'])
    assertType<Exact<typeof fromReadonly, typeof fromPage>>()
    const fromReadonlyOrAbsent = expandTypeFromDynamicPickPaths(fields, picked, Math.random() < 2 ? readonlyPage : absent, ['id'])
    assertType<Exact<typeof fromReadonlyOrAbsent, typeof fromPage | null | undefined>>()

    const pageAsNull = await connection.selectFrom(tIssue).select(dynamicPickPaths(fields, picked, ['id'])).projectingOptionalValuesAsNullable().orderBy('id').limit(1).offset(0).executeSelectPage()
    const readonlyPageAsNull: { readonly data: readonly (typeof pageAsNull.data)[number][]; count: number } = pageAsNull
    const fromPageAsNull = expandTypeProjectedAsNullableFromDynamicPickPaths(fields, picked, pageAsNull, ['id'])
    const fromReadonlyAsNull = expandTypeProjectedAsNullableFromDynamicPickPaths(fields, picked, readonlyPageAsNull, ['id'])
    assertType<Exact<typeof fromReadonlyAsNull, typeof fromPageAsNull>>()
    const fromReadonlyAsNullOrAbsent = expandTypeProjectedAsNullableFromDynamicPickPaths(fields, picked, Math.random() < 2 ? readonlyPageAsNull : absent, ['id'])
    assertType<Exact<typeof fromReadonlyAsNullOrAbsent, typeof fromPageAsNull | null | undefined>>()

    const fixedPage = await connection.selectFrom(tIssue).select(dynamicPickPaths(fields, ['title'], ['id'])).orderBy('id').limit(1).offset(0).executeSelectPage()
    const readonlyFixedPage: { readonly data: readonly (typeof fixedPage.data)[number][]; count: number } = fixedPage
    const fromFixedPage = expandTypeFromDynamicPickPaths(fields, ['title'], fixedPage, ['id'])
    const fromReadonlyFixedPage = expandTypeFromDynamicPickPaths(fields, ['title'], readonlyFixedPage, ['id'])
    assertType<Exact<typeof fromReadonlyFixedPage, typeof fromFixedPage>>()
}

// Rule: other columns selected next to the pick are kept, in every form of the result. Only positive controls.
async function _otherColumnsNextToThePick<FIELDS extends DynamicPickPaths<typeof fields, 'id'>>(picked: FIELDS[], absent: null | undefined) {
    const query = () => connection.selectFrom(tIssue).select({ ...dynamicPickPaths(fields, picked, ['id']), number: tIssue.number })
    const many = await query().executeSelectMany()
    const one = await query().executeSelectOne()
    const noneOrOne = await query().executeSelectNoneOrOne()
    const page = await query().orderBy('id').limit(1).offset(0).executeSelectPage()
    const okMany: PickValuesPath<typeof fields, FIELDS | 'id'>[] = expandTypeFromDynamicPickPaths(fields, picked, many, ['id'])
    const okOne: PickValuesPath<typeof fields, FIELDS | 'id'> = expandTypeFromDynamicPickPaths(fields, picked, one, ['id'])
    const okNoneOrOne: PickValuesPath<typeof fields, FIELDS | 'id'> | null = expandTypeFromDynamicPickPaths(fields, picked, noneOrOne, ['id'])
    const okPage: PickValuesPath<typeof fields, FIELDS | 'id'>[] = expandTypeFromDynamicPickPaths(fields, picked, page, ['id']).data
    const okManyOrAbsent: PickValuesPath<typeof fields, FIELDS | 'id'>[] | null | undefined = expandTypeFromDynamicPickPaths(fields, picked, Math.random() < 2 ? many : absent, ['id'])
    const okOneOrAbsent: PickValuesPath<typeof fields, FIELDS | 'id'> | null | undefined = expandTypeFromDynamicPickPaths(fields, picked, Math.random() < 2 ? one : absent, ['id'])
    const pageOrAbsent = expandTypeFromDynamicPickPaths(fields, picked, Math.random() < 2 ? page : absent, ['id'])
    const okPageOrAbsent: PickValuesPath<typeof fields, FIELDS | 'id'>[] | undefined = pageOrAbsent?.data

    const manyAsNull = await query().projectingOptionalValuesAsNullable().executeSelectMany()
    const pageAsNull = await query().projectingOptionalValuesAsNullable().orderBy('id').limit(1).offset(0).executeSelectPage()
    const okManyAsNull: PickValuesPathProjectedAsNullable<typeof fields, FIELDS | 'id'>[] = expandTypeProjectedAsNullableFromDynamicPickPaths(fields, picked, manyAsNull, ['id'])
    const okPageAsNull: PickValuesPathProjectedAsNullable<typeof fields, FIELDS | 'id'>[] = expandTypeProjectedAsNullableFromDynamicPickPaths(fields, picked, pageAsNull, ['id']).data

    void okMany; void okOne; void okNoneOrOne; void okPage; void okManyOrAbsent; void okOneOrAbsent; void okPageOrAbsent; void okManyAsNull; void okPageAsNull
}

// The names picked fixed: the type of the result, other columns included.
async function _otherColumnsNextToFixedNames() {
    const rows = await connection.selectFrom(tIssue).select({ ...dynamicPickPaths(fields, ['title'], ['id']), number: tIssue.number }).executeSelectMany()
    const result = expandTypeFromDynamicPickPaths(fields, ['title'], rows, ['id'])
    const first = result[0]!
    assertType<Exact<typeof first.id, number>>()
    assertType<Exact<typeof first.title, string>>()
    assertType<Exact<typeof first.number, number>>()
}

test('dynamic-utilities-negative-types', () => {
    expect(typeof _typeNegatives).toBe('function')
    expect(typeof _rowsOfAnotherSelect).toBe('function')
    expect(typeof _rowsOfSomeOfTheFields).toBe('function')
    expect(typeof _mandatoryNotInThePick).toBe('function')
    expect(typeof _rowsTypedAsThePick).toBe('function')
    expect(typeof _rowsTypedAsThePickWithFixedNames).toBe('function')
    expect(typeof _readonlyRowsOfTheSelect).toBe('function')
    expect(typeof _readonlyPageOfTheSelect).toBe('function')
    expect(typeof _otherColumnsNextToThePick).toBe('function')
    expect(typeof _otherColumnsNextToFixedNames).toBe('function')
})
