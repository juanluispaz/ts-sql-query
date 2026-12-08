import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { DBColumn } from '../tables/Column.js'
import { QueryContextImpl } from '../queryRunners/QueryContextImpl.js'
import type { ConnectionConfiguration, QueryResultColumn } from '../queryRunners/QueryRunner.js'
import type { TypeAdapterContextImpl } from './TypeAdapterContextImpl.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import type { SqlBoolean1 } from './SqlBuilder.js'

/** A column of the select list as it was written, for the group by, the having and the order by that refer to it */
// `name`: the property of the column; `alias`: the alias the list wrote for it (the one of its query runner in the
// outermost query, the inner alias of the conversion wrapper), undefined without one; `paramsStart` / `paramsEnd`: the
// range of the params the column's SQL consumed
export type SelectColumnSql = {
    sql: string
    name: string
    alias: string | undefined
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
    /** The select being written names its columns with the aliases of the result (the outermost query and its arms) */
    namesResultColumns: boolean
    forceAliasFor: AnyTableOrView | undefined
    forceAliasAs: string | undefined
    fakeNamesOf: Set<AnyTableOrView> | undefined
    generateExternalWith: boolean
    withGenerated: boolean
    withGeneratedFinished: boolean
    aggregateArrayWrapped: boolean
    resultingOperation: keyof Pick<SqlBoolean1, 'and' | 'or'> | undefined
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
    /** The columns of the result of the outermost query, declared with `declareResultColumns` of the SQL builder */
    resultColumns: readonly QueryResultColumn[] | undefined
    /** The alias addResultColumn gave each of resultColumns */
    resultColumnAliases: readonly string[] | undefined

    constructor(params: unknown[], connectionConfiguration: ConnectionConfiguration) {
        this.params = params
        this.safeTableOrView = undefined
        this.orderBySafeTableOrView = undefined
        this.selectColumnsSql = undefined
        this.resultConversionDeferred = false
        this.resultConversionWrapperAlias = undefined
        this.resultConversionWithAllColumns = false
        this.orderByOnWrapper = false
        this.namesResultColumns = false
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
        this.queryContext = new QueryContextImpl(connectionConfiguration)
        this.resultColumns = undefined
        this.resultColumnAliases = undefined
    }

    /**
     * The alias addResultColumn gave the column of the result at that index (its place in the select list of the
     * outermost query), when it has that path
     */
    resultColumnAliasAt(index: number, path: string): string | undefined {
        const column = this.resultColumns?.[index]
        if (column === undefined || column.path !== path) {
            return undefined
        }
        return this.resultColumnAliases?.[index]
    }
    /**
     * The alias of the column of the result of the outermost query with that path, as addResultColumn gave it, for a
     * reference to it by its name (an order by)
     */
    resultColumnAliasOf(path: string): string | undefined {
        const columns = this.resultColumns
        const aliases = this.resultColumnAliases
        if (!columns || !aliases) {
            return undefined
        }
        for (let i = 0, length = columns.length; i < length; i++) {
            if (columns[i]!.path === path) {
                return aliases[i]
            }
        }
        return undefined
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
