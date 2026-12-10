import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlBuilderForNodes, SqlOperation } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { DBColumn } from '../tables/Column.js'
import type { ValueSourceNode } from './ValueSourceNode.js'
import { impl, type HasImpl } from './impl.js'

/** What a walk of the discovery receives: see README.md, "The protocol of the parts of a query" */
export class Discovery {
    readonly thisQueryOnly: boolean
    readonly outsideAggregates: boolean
    /** A column of a with registers the tables its value comes from instead of the with: see README.md, "Discovery" */
    readonly originsOfWithColumns: boolean
    /** hasAggregation also answers true for a value that changes in each row (`random()`, the next value of a sequence): see README.md, "A constant of the query" */
    readonly volatileValues: boolean
    /**
     * The walks of a having that refers to the columns of its select (`having(columns => …)`): a reference to a column
     * of the select registers no required column; outside a select it is the discovery a select walks its inside with,
     * and there (`'insideASelect'`) a reference answers isAllowed false. See src/sqlBuilders/README.md, "The having over
     * a derived table"
     */
    readonly columnsOfTheSelect: Discovery | 'insideASelect' | undefined
    /**
     * The walk of a having written over a derived table that finds the aggregates of the select in it, which the derived
     * table gives as columns of its own: each aggregate registers itself here (`registerAggregateOfTheSelect` of
     * ValueSourceNode.ts). See src/sqlBuilders/README.md, "The having over a derived table"
     */
    readonly aggregatesOfTheSelect: ValueSourceNode[] | undefined
    /**
     * The walk that looks for an aggregate of the select inside a select of its having: a select takes as the tables of
     * the select every table it refers to outside it (its `outerTablesOrViews`), not only those among the ones it is
     * given, so the walk starts with none and makes no set but inside a select that refers to the outer query
     */
    readonly everyOuterTableOrView: boolean
    /**
     * hasAggregation also answers true where it reaches a select: a term of the group by with a select is written in an
     * outer apply on Oracle and SQL Server (src/sqlBuilders/README.md, "A select in the group by")
     */
    readonly selects: boolean
    private readonly sqlBuilder: Pick<SqlBuilder, 'isValue'>

    constructor(
        sqlBuilder: Pick<SqlBuilder, 'isValue'>,
        thisQueryOnly: boolean,
        outsideAggregates: boolean,
        originsOfWithColumns: boolean,
        volatileValues: boolean,
        columnsOfTheSelect: Discovery | 'insideASelect' | undefined,
        aggregatesOfTheSelect: ValueSourceNode[] | undefined,
        everyOuterTableOrView: boolean,
        selects: boolean,
    ) {
        this.thisQueryOnly = thisQueryOnly
        this.outsideAggregates = outsideAggregates
        this.originsOfWithColumns = originsOfWithColumns
        this.volatileValues = volatileValues
        this.columnsOfTheSelect = columnsOfTheSelect
        this.aggregatesOfTheSelect = aggregatesOfTheSelect
        this.everyOuterTableOrView = everyOuterTableOrView
        this.selects = selects
        this.sqlBuilder = sqlBuilder
    }

    isValue(value: unknown): boolean {
        return this.sqlBuilder.isValue(value)
    }
}

/**
 * What the `[impl]` of an object of the library answers to the walks of the discovery, with the neutral answers: see
 * README.md, "The protocol of the parts of a query"
 */
export abstract class QueryPart {
    addWiths(_discovery: Discovery, _withs: Array<AnyTableOrView>): void {}
    registerTableOrView(_discovery: Discovery, _requiredTablesOrViews: Set<AnyTableOrView>): void {}
    registerRequiredColumn(_discovery: Discovery, _requiredColumns: Set<DBColumn>, _onlyForTablesOrViews: Set<AnyTableOrView>): void {}
    getOldValues(_discovery: Discovery): AnyTableOrView | undefined {
        return undefined
    }
    getValuesForInsert(_discovery: Discovery): AnyTableOrView | undefined {
        return undefined
    }
    isAllowed(_discovery: Discovery): boolean {
        return true
    }
    hasAggregation(_discovery: Discovery): boolean {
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

// The walks of the discovery over anything a query keeps: an object of the library answers through its part (never
// through a name on the object: a table can have a column with that name), a part answers itself (the data of a
// query a compound select or a `with` keeps), a value reaches nothing

export function addWithsOf(value: unknown, discovery: Discovery, withs: Array<AnyTableOrView>): void {
    queryPartOf(value)?.addWiths(discovery, withs)
}

export function registerTableOrViewOf(value: unknown, discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
    queryPartOf(value)?.registerTableOrView(discovery, requiredTablesOrViews)
}

export function registerRequiredColumnOf(
    value: unknown,
    discovery: Discovery,
    requiredColumns: Set<DBColumn>,
    onlyForTablesOrViews: Set<AnyTableOrView>,
): void {
    queryPartOf(value)?.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
}

export function oldValuesOf(value: unknown, discovery: Discovery): AnyTableOrView | undefined {
    return queryPartOf(value)?.getOldValues(discovery)
}

export function valuesForInsertOf(value: unknown, discovery: Discovery): AnyTableOrView | undefined {
    return queryPartOf(value)?.getValuesForInsert(discovery)
}

export function isAllowedIn(value: unknown, discovery: Discovery): boolean {
    const part = queryPartOf(value)
    return part === undefined || part.isAllowed(discovery)
}

export function hasAggregationIn(value: unknown, discovery: Discovery): boolean {
    const part = queryPartOf(value)
    return part !== undefined && part.hasAggregation(discovery)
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

export function addWithsOfAll(parts: readonly QueryPart[], discovery: Discovery, withs: Array<AnyTableOrView>): void {
    for (let i = 0, length = parts.length; i < length; i++) {
        parts[i]!.addWiths(discovery, withs)
    }
}

export function registerTableOrViewOfAll(parts: readonly QueryPart[], discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
    for (let i = 0, length = parts.length; i < length; i++) {
        parts[i]!.registerTableOrView(discovery, requiredTablesOrViews)
    }
}

export function registerRequiredColumnOfAll(
    parts: readonly QueryPart[],
    discovery: Discovery,
    requiredColumns: Set<DBColumn>,
    onlyForTablesOrViews: Set<AnyTableOrView>,
): void {
    for (let i = 0, length = parts.length; i < length; i++) {
        parts[i]!.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
    }
}

/** The old values the first part that reaches them reaches */
export function oldValuesOfAny(parts: readonly QueryPart[], discovery: Discovery): AnyTableOrView | undefined {
    for (let i = 0, length = parts.length; i < length; i++) {
        const result = parts[i]!.getOldValues(discovery)
        if (result) {
            return result
        }
    }
    return undefined
}

/** The values for insert the first part that reaches them reaches */
export function valuesForInsertOfAny(parts: readonly QueryPart[], discovery: Discovery): AnyTableOrView | undefined {
    for (let i = 0, length = parts.length; i < length; i++) {
        const result = parts[i]!.getValuesForInsert(discovery)
        if (result) {
            return result
        }
    }
    return undefined
}

export function isAllowedInAll(parts: readonly QueryPart[], discovery: Discovery): boolean {
    for (let i = 0, length = parts.length; i < length; i++) {
        if (!parts[i]!.isAllowed(discovery)) {
            return false
        }
    }
    return true
}

export function hasAggregationInAny(parts: readonly QueryPart[], discovery: Discovery): boolean {
    for (let i = 0, length = parts.length; i < length; i++) {
        if (parts[i]!.hasAggregation(discovery)) {
            return true
        }
    }
    return false
}
