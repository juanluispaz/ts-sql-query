import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlOperation } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView, IWithView } from '../tables/ITableOrView.js'
import type { DBColumn } from '../tables/Column.js'
import type { OptionalType } from '../typeSystem/valueSource.js'
import type { NodeValueSource } from './NodeStrategy.js'

export interface ToSql {
    __toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string
    __toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string
}

export interface HasOperation {
    readonly __operation: keyof SqlOperation
}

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

export interface IQueryDataDiscovery {
    __addWiths(discovery: Discovery, withs: Array<IWithView<any>>): void
    __registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void
    __registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void
    __getOldValues(discovery: Discovery): AnyTableOrView | undefined
    __getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined
    __isAllowed(discovery: Discovery): boolean
    __hasAggregation(discovery: Discovery): boolean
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
 * The root of every object of the library the user holds, recognised with `instanceof`, with the neutral answers of the
 * walks of the discovery: see README.md, "The protocol of the parts of a query"
 */
export abstract class LibraryObject implements IQueryDataDiscovery {
    __addWiths(_discovery: Discovery, _withs: Array<IWithView<any>>): void {}
    __registerTableOrView(_discovery: Discovery, _requiredTablesOrViews: Set<AnyTableOrView>): void {}
    __registerRequiredColumn(_discovery: Discovery, _requiredColumns: Set<DBColumn>, _onlyForTablesOrViews: Set<AnyTableOrView>): void {}
    __getOldValues(_discovery: Discovery): AnyTableOrView | undefined {
        return undefined
    }
    __getValuesForInsert(_discovery: Discovery): AnyTableOrView | undefined {
        return undefined
    }
    __isAllowed(_discovery: Discovery): boolean {
        return true
    }
    __hasAggregation(_discovery: Discovery): boolean {
        return false
    }
}

/** An object of the library that writes its own SQL */
export abstract class SqlPart extends LibraryObject implements ToSql {
    abstract __toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string
    __toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        return this.__toSql(sqlBuilder, context, forceTypeCast)
    }
}

/** One object for each kind of node, without state: see README.md, "A node is a strategy" */
export interface NodeStrategy<VS extends NodeValueSource> {
    __toSql(vs: VS, sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string
    __toSqlForCondition(vs: VS, sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string
    __addWiths(vs: VS, discovery: Discovery, withs: Array<IWithView<any>>): void
    __registerTableOrView(vs: VS, discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void
    __registerRequiredColumn(vs: VS, discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void
    __getOldValues(vs: VS, discovery: Discovery): AnyTableOrView | undefined
    __getValuesForInsert(vs: VS, discovery: Discovery): AnyTableOrView | undefined
    __isAllowed(vs: VS, discovery: Discovery): boolean
    __hasAggregation(vs: VS, discovery: Discovery): boolean
    isConstValue(vs: VS): boolean
    getConstValue(vs: VS): any
    valueWhenNoValue?(vs: VS, value: any): any
    asRequiredInOptionalObject?(vs: VS): any
    withOptionalType?(vs: VS, optionalType: OptionalType): any
    asNull?(vs: VS): any
    allowWhen?(vs: VS, allowed: boolean, error: Error): any
    projectingOptionalValuesAsNullable?(vs: VS): any
}

/** The value is an object of the library that writes its own SQL; anything else is a value, sent as a parameter */
export function hasToSql(value: unknown): value is SqlPart {
    return value instanceof SqlPart
}

/** The operation an object of the library writes, which decides its parentheses; null for anything else */
export function operationOf(value: unknown): keyof SqlOperation | null {
    if (value instanceof SqlPart) {
        const operation = (value as Partial<HasOperation>).__operation
        if (typeof operation === 'string') {
            return operation
        }
    }
    return null
}

// The walks of the discovery over anything a query keeps: an object of the library answers, a value reaches nothing

export function __addWiths(value: unknown, discovery: Discovery, withs: Array<IWithView<any>>): void {
    if (value instanceof LibraryObject) {
        value.__addWiths(discovery, withs)
    }
}

export function __registerTableOrView(value: unknown, discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
    if (value instanceof LibraryObject) {
        value.__registerTableOrView(discovery, requiredTablesOrViews)
    }
}

export function __registerRequiredColumn(value: unknown, discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
    if (value instanceof LibraryObject) {
        value.__registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
    }
}

export function __getOldValues(value: unknown, discovery: Discovery): AnyTableOrView | undefined {
    if (value instanceof LibraryObject) {
        return value.__getOldValues(discovery)
    }
    return undefined
}

export function __getValuesForInsert(value: unknown, discovery: Discovery): AnyTableOrView | undefined {
    if (value instanceof LibraryObject) {
        return value.__getValuesForInsert(discovery)
    }
    return undefined
}

export function __isAllowed(value: unknown, discovery: Discovery): boolean {
    if (value instanceof LibraryObject) {
        return value.__isAllowed(discovery)
    }
    return true
}

export function __hasAggregation(value: unknown, discovery: Discovery): boolean {
    if (value instanceof LibraryObject) {
        return value.__hasAggregation(discovery)
    }
    return false
}
