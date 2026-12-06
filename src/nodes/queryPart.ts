import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlOperation } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView, IWithView } from '../tables/ITableOrView.js'
import type { DBColumn } from '../tables/Column.js'
import { impl, type HasImpl } from './impl.js'

/** What a walk of the discovery receives: see README.md, "The protocol of the parts of a query" */
export class Discovery {
    readonly thisQueryOnly: boolean
    readonly outsideAggregates: boolean
    private readonly sqlBuilder: Pick<SqlBuilder, '_isValue'>

    constructor(sqlBuilder: Pick<SqlBuilder, '_isValue'>, thisQueryOnly: boolean, outsideAggregates: boolean) {
        this.thisQueryOnly = thisQueryOnly
        this.outsideAggregates = outsideAggregates
        this.sqlBuilder = sqlBuilder
    }

    isValue(value: unknown): boolean {
        return this.sqlBuilder._isValue(value)
    }
}

/**
 * What the `[impl]` of an object of the library answers to the walks of the discovery, with the neutral answers: see
 * README.md, "The protocol of the parts of a query"
 */
export abstract class QueryPart {
    addWiths(_discovery: Discovery, _withs: Array<IWithView<any>>): void {}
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
    operationName(): keyof SqlOperation | undefined {
        return undefined
    }
}

/** The name the signatures of the SQL builder give to the part they write */
export type ToSql = SqlPart

/**
 * The root of every object of the library the user holds, recognised with `instanceof`, its part under `[impl]`. It
 * has no member: a table, a view, values or a `with` extends it, and every name of their prototype would be a name its
 * columns can't take. See README.md, "The protocol of the parts of a query"
 */
export abstract class LibraryObject {
}

/**
 * The part of a value a node keeps, classified once where the value enters (see src/CONVENTIONS.md, section 1): the
 * `[impl]` of an object of the library, or undefined for a value of the user, which reaches nothing
 */
export function queryPartOf(value: unknown): QueryPart | undefined {
    if (value instanceof LibraryObject) {
        return (value as HasImpl<QueryPart>)[impl]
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
    return value instanceof LibraryObject ? (value as HasImpl<QueryPart>)[impl] : value
}

/**
 * The elements of a list of values (of an `in`) classified as `operandOf` does: the same array when none is an object
 * of the library, a copy otherwise (the array is the user's)
 */
export function operandsOf(values: readonly unknown[]): unknown[] {
    let result: unknown[] | undefined
    for (let i = 0, length = values.length; i < length; i++) {
        const value = values[i]
        if (value instanceof LibraryObject) {
            if (result === undefined) {
                result = values.slice()
            }
            result[i] = (value as HasImpl<QueryPart>)[impl]
        }
    }
    return result ?? (values as unknown[])
}

// The walks of the discovery over anything a query keeps: an object of the library answers through its part (never
// through a name on the object: a table can have a column with that name), a part answers itself (the data of a
// query a compound select or a `with` keeps), a value reaches nothing

export function __addWiths(value: unknown, discovery: Discovery, withs: Array<IWithView<any>>): void {
    queryPartOf(value)?.addWiths(discovery, withs)
}

export function __registerTableOrView(value: unknown, discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
    queryPartOf(value)?.registerTableOrView(discovery, requiredTablesOrViews)
}

export function __registerRequiredColumn(value: unknown, discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
    queryPartOf(value)?.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
}

export function __getOldValues(value: unknown, discovery: Discovery): AnyTableOrView | undefined {
    return queryPartOf(value)?.getOldValues(discovery)
}

export function __getValuesForInsert(value: unknown, discovery: Discovery): AnyTableOrView | undefined {
    return queryPartOf(value)?.getValuesForInsert(discovery)
}

export function __isAllowed(value: unknown, discovery: Discovery): boolean {
    const part = queryPartOf(value)
    return part === undefined || part.isAllowed(discovery)
}

export function __hasAggregation(value: unknown, discovery: Discovery): boolean {
    const part = queryPartOf(value)
    return part !== undefined && part.hasAggregation(discovery)
}
