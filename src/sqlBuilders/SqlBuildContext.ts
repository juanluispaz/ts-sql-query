import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { DBColumn } from '../tables/Column.js'
import { queryContextOf, type QueryContextImpl } from '../queryRunners/QueryContextImpl.js'
import type { TypeAdapterContextImpl } from './TypeAdapterContextImpl.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'

/** A column of the select list as it was written, for the group by that refers to it */
// `name`: the alias of the column; `paramsStart` / `paramsEnd`: the range of the params the column's SQL consumed
export type SelectColumnSql = {
    sql: string
    name: string
    position: number
    paramsStart: number
    paramsEnd: number
    shadowedByGroupByColumn?: boolean | undefined
}

/** The state of one construction: see src/sqlBuilders/README.md, "`SqlBuildContext`: the state of one construction" */
export class SqlBuildContext {
    readonly params: unknown[]

    safeTableOrView: AnyTableOrView | undefined
    orderBySafeTableOrView: AnyTableOrView | undefined
    selectColumnsSql: Map<AnyValueSource, SelectColumnSql> | undefined
    resultConversionDeferred: boolean
    resultConversionWrapperAlias: string | undefined
    resultConversionWithAllColumns: boolean
    orderByOnWrapper: boolean
    forceAliasFor: AnyTableOrView | undefined
    forceAliasAs: string | undefined
    fakeNamesOf: Set<AnyTableOrView> | undefined
    generateExternalWith: boolean
    withGenerated: boolean
    withGeneratedFinished: boolean
    aggregateArrayWrapped: boolean
    resultingOperation: '_and' | '_or' | undefined
    rootQuery: object | undefined
    assigningValueToColumn: boolean
    updateOldRowColumns: Set<DBColumn> | undefined
    uuidTextsAsText: Set<AnyValueSource> | undefined
    orderByDecimalAsReal: boolean
    orderByZonedAsInstant: boolean
    orderByUuidTextAsText: boolean

    private unique: number
    /** The name in this query of each generated name (generatedNameOf) */
    private generatedNames: Map<string, string> | undefined

    typeAdapterContext: TypeAdapterContextImpl | undefined
    readonly queryContext: QueryContextImpl

    constructor(params: unknown[] = []) {
        this.params = params
        this.safeTableOrView = undefined
        this.orderBySafeTableOrView = undefined
        this.selectColumnsSql = undefined
        this.resultConversionDeferred = false
        this.resultConversionWrapperAlias = undefined
        this.resultConversionWithAllColumns = false
        this.orderByOnWrapper = false
        this.forceAliasFor = undefined
        this.forceAliasAs = undefined
        this.fakeNamesOf = undefined
        this.generateExternalWith = false
        this.withGenerated = false
        this.withGeneratedFinished = false
        this.aggregateArrayWrapped = false
        this.resultingOperation = undefined
        this.rootQuery = undefined
        this.assigningValueToColumn = false
        this.updateOldRowColumns = undefined
        this.uuidTextsAsText = undefined
        this.orderByDecimalAsReal = false
        this.orderByZonedAsInstant = false
        this.orderByUuidTextAsText = false
        this.unique = 0
        this.generatedNames = undefined
        this.typeAdapterContext = undefined
        this.queryContext = queryContextOf(params)
    }

    generateUnique(): number {
        return ++this.unique
    }

    generatedNameOf(generatedName: string): string {
        let names = this.generatedNames
        if (!names) {
            names = new Map()
            this.generatedNames = names
        }
        let result = names.get(generatedName)
        if (result === undefined) {
            result = generatedName.replace(/\d+$/, '') + this.generateUnique()
            names.set(generatedName, result)
        }
        return result
    }
}
