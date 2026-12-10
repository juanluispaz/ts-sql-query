import { generatedName, type GeneratedNameRole } from '../tables/generatedNames.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { DBColumn } from '../tables/Column.js'
import { QueryContextImpl } from '../queryRunners/QueryContextImpl.js'
import type { ConnectionConfiguration, QueryResultColumn } from '../queryRunners/QueryRunner.js'
import type { TypeAdapterContextImpl } from './TypeAdapterContextImpl.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import type { PlainSelectData, SqlBoolean1 } from './SqlBuilder.js'
import type { ValueSourceNode } from '../nodes/ValueSourceNode.js'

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

/**
 * A select whose having reads a column of the select inside a select, written over a derived table, while its where
 * (its having) and its order by are written over it: see GROUPING.md, "The having over a derived table"
 */
export interface HavingOverADerivedTable {
    /** The alias of the derived table */
    readonly alias: string
    /** The select written over it */
    readonly query: PlainSelectData
    /** The tables and views of the select, whose columns the derived table gives with the names of `fakeNamesOf` */
    readonly tablesOrViews: Set<AnyTableOrView>
    /** The columns of the select in the derived table */
    readonly selectColumnsSql: Map<AnyValueSource, SelectColumnSql>
    readonly having: ValueSourceNode | undefined
    /**
     * The columns of the select, and the values of its order by, written over it, not in it: on a database that reads an aggregate of the select inside a
     * select as one of that select, each one with such an aggregate; with what the derived table gives for them, decided
     * before the select is written (`valuesToWrite`, `requiredColumns`)
     */
    readonly columnsOverIt: Set<AnyValueSource> | undefined
    readonly valuesToWrite: Array<{ readonly value: ValueSourceNode; readonly alias: string }>
    readonly requiredColumns: Set<DBColumn>
    /** Each column of the select in the derived table, with its alias there, in their order */
    readonly columns: Array<{ readonly property: string; readonly alias: string }>
    /**
     * The values the derived table gives: each value of the order by that isn't a column of the select, and each
     * aggregate of the select in its having, with their name over it in `valueNames` (a column of its own, `_value_N_`, or
     * the column of the select or of its own of the same aggregate)
     */
    readonly values: ValueSourceNode[]
    readonly valueNames: string[]
    /**
     * The aggregates of the select the walk of the having found inside a select of it: the only ones of `values` that
     * are written as their column over it inside a select (`writingInsideASelect`)
     */
    readonly aggregatesInsideASelect: ValueSourceNode[]
    /** A select of its having (or of a column written over it) is being written */
    writingInsideASelect: boolean
    /** How many columns of its own (`_value_N_`) it gives */
    valueColumns: number
    /** The one of a select around, whose having is being written too */
    readonly outer: HavingOverADerivedTable | undefined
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
    /**
     * The entry of the order by being written is already written as a number (an exact decimal on SQLite), as its
     * instant (a zoned date and time kept as text) or as a text (the text of a uuid, also where it isn't ordered): the
     * column inside is written as it is. A guard against recursion, set and restored by the method that rewrites it
     */
    orderByEntryWrittenAs: 'decimalAsReal' | 'zonedAsInstant' | 'uuidTextAsText' | undefined
    havingOverADerivedTable: HavingOverADerivedTable | undefined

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
        this.orderByEntryWrittenAs = undefined
        this.havingOverADerivedTable = undefined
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

    /** A new name for that role in this query, with a number no other has in it */
    newGeneratedName(role: GeneratedNameRole): string {
        return generatedName(role, ++this.unique)
    }

    /** The name in this query of the `with` of a recursive select, whose own name is another one in each program */
    generatedNameOf(name: string): string {
        let names = this.generatedNames
        if (!names) {
            names = new Map()
            this.generatedNames = names
        }
        let result = names.get(name)
        if (result === undefined) {
            result = this.newGeneratedName('recursive')
            names.set(name, result)
        }
        return result
    }
}
