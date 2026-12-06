import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { DBColumn } from '../tables/Column.js'
import { queryContextOf, type QueryContextImpl } from '../queryRunners/QueryContextImpl.js'
import type { TypeAdapterContextImpl } from './TypeAdapterContextImpl.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'

/** A column of the select list as it was written, for the group by that refers to it */
// `name`: the alias of the column; `paramsStart` / `paramsEnd`: the range of the params the column's SQL consumed
export type SelectColumnSql = { sql: string, name: string, position: number, paramsStart: number, paramsEnd: number, shadowedByGroupByColumn?: boolean | undefined }

/** The state of one construction: see src/sqlBuilders/README.md, "`SqlBuildContext`: the state of one construction" */
export class SqlBuildContext {
    readonly params: any[]

    safeTableOrView: AnyTableOrView | undefined = undefined
    orderBySafeTableOrView: AnyTableOrView | undefined = undefined
    selectColumnsSql: Map<AnyValueSource, SelectColumnSql> | undefined = undefined
    resultConversionDeferred: boolean = false
    resultConversionWrapperAlias: string | undefined = undefined
    resultConversionWithAllColumns: boolean = false
    orderByOnWrapper: boolean = false
    forceAliasFor: AnyTableOrView | undefined = undefined
    forceAliasAs: string | undefined = undefined
    fakeNamesOf: Set<AnyTableOrView> | undefined = undefined
    generateExternalWith: boolean = false
    withGenerated: boolean = false
    withGeneratedFinished: boolean = false
    aggregateArrayWrapped: boolean = false
    resultingOperation: '_and' | '_or' | undefined = undefined
    rootQuery: object | undefined = undefined
    assigningValueToColumn: boolean = false
    updateOldRowColumns: Set<DBColumn> | undefined = undefined
    uuidTextsAsText: Set<AnyValueSource> | undefined = undefined
    orderByDecimalAsReal: boolean = false
    orderByZonedAsInstant: boolean = false
    orderByUuidTextAsText: boolean = false

    private unique = 0
    /** The name in this query of each generated name (generatedNameOf) */
    private generatedNames: Map<string, string> | undefined = undefined

    typeAdapterContext: TypeAdapterContextImpl | undefined = undefined
    readonly queryContext: QueryContextImpl

    constructor(params: any[] = []) {
        this.params = params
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
