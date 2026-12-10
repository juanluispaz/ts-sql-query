import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlBuilderForNodes, SqlBuilderForWalks, SqlOperation } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { DBColumn } from '../tables/Column.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { impl, type HasImpl } from './impl.js'

/**
 * What a search of `contains` looks for: what it answers at each boundary of the walk, one constant per question. Every
 * search finds an aggregate; they differ at a select inside the part. See README.md, "Searches"
 */
export interface Search {
    /**
     * At a select inside the part (a subquery, a select used as a value, as an aggregated array or as a with): not
     * looked into, as it aggregates its own rows ('skip'); found ('found'); or looked into with the same search ('enter')
     */
    readonly selects: 'skip' | 'found' | 'enter'
}

/** An aggregate, also inside the selects of the part */
export const aggregatesAlsoInsideSelects: Search = { selects: 'enter' }
/** An aggregate of this query: a select inside aggregates its own rows */
export const aggregatesOfThisQuery: Search = { selects: 'skip' }
/** An aggregate or a select: a term of the group by with a select (see src/sqlBuilders/GROUPING.md, "A select in the group by") */
export const aggregatesOrSelects: Search = { selects: 'found' }

/**
 * Which tables registerTableOrView registers: the ones each part is written with ('asWritten'), or, for a column of a
 * with, the tables its value comes from ('originsOfWithColumns'). See README.md, "The walks"
 */
export type TablesOfTheWalk = 'asWritten' | 'originsOfWithColumns'

/**
 * Which columns registerRequiredColumn registers, and what an aggregate and a reference to a column of the select do
 * there: every column ('all'), the ones outside the aggregates ('outsideAggregates'), and the walks of a having written
 * over a derived table, outside and inside a select of the having. See README.md, "The walks"
 */
export type ColumnsOfTheWalk =
    | 'all'
    | 'outsideAggregates'
    | 'havingOverADerivedTable'
    | 'havingOverADerivedTableInsideASelect'
    | 'aggregatesOfTheSelectInsideASelect'
    | 'aggregatesOfTheSelectInsideThisSelect'

/**
 * What isAllowed takes a reference to a column of the select (`having(columns => …)`) for: allowed as its column is
 * ('allowed'), or not allowed inside a select of the having, which asks whether the having must be written over a
 * derived table ('notAllowedInsideASelect', and 'notAllowed' once inside one). See README.md, "The walks"
 */
export type ReferencesToTheSelect = 'allowed' | 'notAllowedInsideASelect' | 'notAllowed'

/**
 * What the `[impl]` of an object of the library answers to the walks of a query, with the neutral answers: see
 * README.md, "The protocol of the parts of a query"
 */
export abstract class QueryPart {
    addWiths(_sqlBuilder: SqlBuilderForWalks, _withs: Array<AnyTableOrView>): void {}
    registerTableOrView(_sqlBuilder: SqlBuilderForWalks, _requiredTablesOrViews: Set<AnyTableOrView>, _tablesOfTheWalk: TablesOfTheWalk): void {}
    registerRequiredColumn(
        _sqlBuilder: SqlBuilderForWalks,
        _requiredColumns: Set<DBColumn>,
        _onlyForTablesOrViews: Set<AnyTableOrView>,
        _columnsOfTheWalk: ColumnsOfTheWalk,
    ): void {}
    getOldValues(_sqlBuilder: SqlBuilderForWalks): AnyTableOrView | undefined {
        return undefined
    }
    getValuesForInsert(_sqlBuilder: SqlBuilderForWalks): AnyTableOrView | undefined {
        return undefined
    }
    isAllowed(_sqlBuilder: SqlBuilderForWalks, _referencesToTheSelect: ReferencesToTheSelect): boolean {
        return true
    }
    contains(_sqlBuilder: SqlBuilderForWalks, _search: Search): boolean {
        return false
    }
}

/**
 * A part that writes its own SQL: the node of a value source, the data of a query, the `[impl]` of a raw fragment and
 * of `Default`, and the operands the SQL builder wraps while it writes. The SQL builder receives these, never the
 * object the user holds. See README.md, "The protocol of the parts of a query"
 */
export abstract class SqlPart extends QueryPart {
    abstract toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string
    toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        return this.toSql(sqlBuilder, context, forceTypeCast)
    }
    /** The operation it writes, which decides its parentheses; none by default */
    operationName(): OperationName | undefined {
        return undefined
    }
    /** The data type of the parameter its SQL is, alone (a const of a value written as it is); none by default */
    dataTypeOfItsParameter(): DataTypeClass | undefined {
        return undefined
    }
    /** Whether its SQL as a condition is a comparison the SQL builder adds (a boolean column stored with other values) */
    writesAComparisonAsCondition(_sqlBuilder: Pick<SqlBuilderForNodes, 'columnWritesAComparisonAsCondition'>): boolean {
        return false
    }
    /** Whether its SQL is a comparison the SQL builder adds (a fragment of one such column) */
    writesAComparison(_sqlBuilder: Pick<SqlBuilderForNodes, 'columnWritesAComparisonAsCondition'>): boolean {
        return false
    }
}

/**
 * The name of the operation a part writes: an operation of the SQL builder, or one of the methods it writes the parts
 * with that aren't operations (the aggregated array of a value, the name and the alias of a table in a raw fragment)
 */
export type OperationName = keyof SqlOperation | keyof Pick<SqlBuilderForNodes, 'aggregateValueAsArray' | 'rawFragmentTableName' | 'rawFragmentTableAlias'>

/**
 * The root of every object of the library the user holds, recognised with `instanceof`, its part under `[impl]`. It
 * has no member: a table, a view, values or a `with` extends it, and every name of their prototype would be a name its
 * columns can't take. See README.md, "The protocol of the parts of a query"
 */
export abstract class LibraryObject {}

/** The part of an object of the library, under its `[impl]`, which LibraryObject doesn't declare (CONVENTIONS §2.8) */
export function implOfLibraryObject(value: LibraryObject): QueryPart {
    return (value as HasImpl<QueryPart>)[impl]
}

/**
 * The part of a value a node keeps, classified once where the value enters (see src/CONVENTIONS.md, section 1): the
 * `[impl]` of an object of the library, or undefined for a value of the user, which reaches nothing
 */
export function queryPartOf(value: unknown): QueryPart | undefined {
    if (value instanceof LibraryObject) {
        return implOfLibraryObject(value)
    }
    if (value instanceof QueryPart) {
        return value
    }
    return undefined
}

/** The part of a value that writes its own SQL; undefined for anything else, which is a value */
export function sqlPartOf(value: unknown): SqlPart | undefined {
    const part = queryPartOf(value)
    return part instanceof SqlPart ? part : undefined
}

/**
 * A value as a node, a fragment or the SQL builder keeps it, classified once where it enters: the `[impl]` of an
 * object of the library, or the value as it is, which goes to the database as a parameter
 */
export function operandOf(value: unknown): unknown {
    return value instanceof LibraryObject ? implOfLibraryObject(value) : value
}

/**
 * The elements of a list of values (of an `in`) classified as `operandOf` does: the same array when none is an object
 * of the library, a copy otherwise (the array is the user's)
 */
export function operandsOf(values: readonly unknown[]): readonly unknown[] {
    let result: unknown[] | undefined
    for (let i = 0, length = values.length; i < length; i++) {
        const value = values[i]
        if (value instanceof LibraryObject) {
            if (result === undefined) {
                result = values.slice()
            }
            result[i] = implOfLibraryObject(value)
        }
    }
    return result ?? values
}

// The walks over anything a query keeps: an object of the library answers through its part (never
// through a name on the object: a table can have a column with that name), a part answers itself (the data of a
// query a compound select or a `with` keeps), a value reaches nothing

export function addWithsOf(value: unknown, sqlBuilder: SqlBuilderForWalks, withs: Array<AnyTableOrView>): void {
    queryPartOf(value)?.addWiths(sqlBuilder, withs)
}

export function registerTableOrViewOf(
    value: unknown,
    sqlBuilder: SqlBuilderForWalks,
    requiredTablesOrViews: Set<AnyTableOrView>,
    tablesOfTheWalk: TablesOfTheWalk,
): void {
    queryPartOf(value)?.registerTableOrView(sqlBuilder, requiredTablesOrViews, tablesOfTheWalk)
}

export function registerRequiredColumnOf(
    value: unknown,
    sqlBuilder: SqlBuilderForWalks,
    requiredColumns: Set<DBColumn>,
    onlyForTablesOrViews: Set<AnyTableOrView>,
    columnsOfTheWalk: ColumnsOfTheWalk,
): void {
    queryPartOf(value)?.registerRequiredColumn(sqlBuilder, requiredColumns, onlyForTablesOrViews, columnsOfTheWalk)
}

export function oldValuesOf(value: unknown, sqlBuilder: SqlBuilderForWalks): AnyTableOrView | undefined {
    return queryPartOf(value)?.getOldValues(sqlBuilder)
}

export function valuesForInsertOf(value: unknown, sqlBuilder: SqlBuilderForWalks): AnyTableOrView | undefined {
    return queryPartOf(value)?.getValuesForInsert(sqlBuilder)
}

export function isAllowedIn(value: unknown, sqlBuilder: SqlBuilderForWalks, referencesToTheSelect: ReferencesToTheSelect): boolean {
    const part = queryPartOf(value)
    return part === undefined || part.isAllowed(sqlBuilder, referencesToTheSelect)
}

export function containsIn(value: unknown, sqlBuilder: SqlBuilderForWalks, search: Search): boolean {
    const part = queryPartOf(value)
    return part !== undefined && part.contains(sqlBuilder, search)
}

// The walks over a list of parts, each of them in order (the parameters of a fragment, the parts of the list of an
// `in`, the columns of an aggregated array)

/** The parts among some operands (`operandOf`), in order: a shared empty array when there is none */
export function partsAmong(operands: readonly unknown[]): readonly QueryPart[] {
    let result: QueryPart[] | undefined
    for (let i = 0, length = operands.length; i < length; i++) {
        const operand = operands[i]
        if (operand instanceof QueryPart) {
            if (result === undefined) {
                result = []
            }
            result.push(operand)
        }
    }
    return result ?? noParts
}

/** No part: what a list without parts reaches */
export const noParts: readonly QueryPart[] = []

export function addWithsOfAll(parts: readonly QueryPart[], sqlBuilder: SqlBuilderForWalks, withs: Array<AnyTableOrView>): void {
    for (let i = 0, length = parts.length; i < length; i++) {
        parts[i]!.addWiths(sqlBuilder, withs)
    }
}

export function registerTableOrViewOfAll(
    parts: readonly QueryPart[],
    sqlBuilder: SqlBuilderForWalks,
    requiredTablesOrViews: Set<AnyTableOrView>,
    tablesOfTheWalk: TablesOfTheWalk,
): void {
    for (let i = 0, length = parts.length; i < length; i++) {
        parts[i]!.registerTableOrView(sqlBuilder, requiredTablesOrViews, tablesOfTheWalk)
    }
}

export function registerRequiredColumnOfAll(
    parts: readonly QueryPart[],
    sqlBuilder: SqlBuilderForWalks,
    requiredColumns: Set<DBColumn>,
    onlyForTablesOrViews: Set<AnyTableOrView>,
    columnsOfTheWalk: ColumnsOfTheWalk,
): void {
    for (let i = 0, length = parts.length; i < length; i++) {
        parts[i]!.registerRequiredColumn(sqlBuilder, requiredColumns, onlyForTablesOrViews, columnsOfTheWalk)
    }
}

/** The old values the first part that reaches them reaches */
export function oldValuesOfAny(parts: readonly QueryPart[], sqlBuilder: SqlBuilderForWalks): AnyTableOrView | undefined {
    for (let i = 0, length = parts.length; i < length; i++) {
        const result = parts[i]!.getOldValues(sqlBuilder)
        if (result) {
            return result
        }
    }
    return undefined
}

/** The values for insert the first part that reaches them reaches */
export function valuesForInsertOfAny(parts: readonly QueryPart[], sqlBuilder: SqlBuilderForWalks): AnyTableOrView | undefined {
    for (let i = 0, length = parts.length; i < length; i++) {
        const result = parts[i]!.getValuesForInsert(sqlBuilder)
        if (result) {
            return result
        }
    }
    return undefined
}

export function isAllowedInAll(parts: readonly QueryPart[], sqlBuilder: SqlBuilderForWalks, referencesToTheSelect: ReferencesToTheSelect): boolean {
    for (let i = 0, length = parts.length; i < length; i++) {
        if (!parts[i]!.isAllowed(sqlBuilder, referencesToTheSelect)) {
            return false
        }
    }
    return true
}

export function containsInAny(parts: readonly QueryPart[], sqlBuilder: SqlBuilderForWalks, search: Search): boolean {
    for (let i = 0, length = parts.length; i < length; i++) {
        if (parts[i]!.contains(sqlBuilder, search)) {
            return true
        }
    }
    return false
}
