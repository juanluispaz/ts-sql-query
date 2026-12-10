import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { NSource } from '../vocabulary/sourceName.js'
import type { SqlBuilder, SqlBuilderForWalks } from '../sqlBuilders/SqlBuilder.js'
import type { DBColumn } from '../tables/Column.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { RawFragment } from './RawFragment.js'
import type { source, sourceKind } from '../vocabulary/marks.js'
import type {
    AnyValueSource,
    ExecutableDeleteQueryLike,
    ExecutableInsertQueryLike,
    ExecutableSelectQueryLike,
    ExecutableUpdateQueryLike,
} from '../typeSystem/valueSource.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { valueForMessage } from '../errors/valueForMessage.js'
import { impl } from './impl.js'
import {
    LibraryObject,
    SqlPart,
    operandOf,
    addWithsOfAll,
    registerTableOrViewOfAll,
    registerRequiredColumnOfAll,
    oldValuesOfAny,
    valuesForInsertOfAny,
    isAllowedInAll,
    containsInAny,
    type Search,
    type TablesOfTheWalk,
    type ColumnsOfTheWalk,
    type ReferencesToTheSelect,
} from './queryPart.js'

export type RawFragmentParam =
    | AnyValueSource
    | ExecutableSelectQueryLike<any, any, any>
    | ExecutableInsertQueryLike<any, any>
    | ExecutableUpdateQueryLike<any, any>
    | ExecutableDeleteQueryLike<any, any>

/**
 * Each value replaced in place by its part (`operandOf`): a value that isn't a value source nor a query of the library
 * (which the types of rawFragment don't take) is rejected
 */
function classifyAsSqlParts(values: unknown[]): asserts values is SqlPart[] {
    for (let i = 0, length = values.length; i < length; i++) {
        const value = values[i]
        const operand = operandOf(value)
        if (!(operand instanceof SqlPart)) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: 'rawFragment' },
                'Invalid value in a raw fragment, which takes only value sources and queries: ' + valueForMessage(value),
            )
        }
        values[i] = operand
    }
}

/** The `[impl]` of a raw fragment: its template and its parameters, which the SQL builder writes */
export class RawFragmentPart extends SqlPart {
    readonly template: TemplateStringsArray
    readonly params: SqlPart[]

    /** The parameters are the array of the rest parameter of `rawFragment`, classified in place */
    constructor(template: TemplateStringsArray, params: Array<RawFragmentParam>) {
        super()
        const parts: unknown[] = params
        classifyAsSqlParts(parts)
        this.template = template
        this.params = parts
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder.rawFragment(context, this.template, this.params)
    }
    /** The value the raw fragment writes alone when it is only `${x}` (the shape of its template), or undefined */
    onlyValue(): SqlPart | undefined {
        const template = this.template
        return template.length === 2 && template[0] === '' && template[1] === '' ? this.params[0] : undefined
    }

    override addWiths(sqlBuilder: SqlBuilderForWalks, withs: Array<AnyTableOrView>): void {
        addWithsOfAll(this.params, sqlBuilder, withs)
    }
    override registerTableOrView(sqlBuilder: SqlBuilderForWalks, requiredTablesOrViews: Set<AnyTableOrView>, tablesOfTheWalk: TablesOfTheWalk): void {
        registerTableOrViewOfAll(this.params, sqlBuilder, requiredTablesOrViews, tablesOfTheWalk)
    }
    override registerRequiredColumn(
        sqlBuilder: SqlBuilderForWalks,
        requiredColumns: Set<DBColumn>,
        onlyForTablesOrViews: Set<AnyTableOrView>,
        columnsOfTheWalk: ColumnsOfTheWalk,
    ): void {
        registerRequiredColumnOfAll(this.params, sqlBuilder, requiredColumns, onlyForTablesOrViews, columnsOfTheWalk)
    }
    override getOldValues(sqlBuilder: SqlBuilderForWalks): AnyTableOrView | undefined {
        return oldValuesOfAny(this.params, sqlBuilder)
    }
    override getValuesForInsert(sqlBuilder: SqlBuilderForWalks): AnyTableOrView | undefined {
        return valuesForInsertOfAny(this.params, sqlBuilder)
    }
    override isAllowed(sqlBuilder: SqlBuilderForWalks, referencesToTheSelect: ReferencesToTheSelect): boolean {
        return isAllowedInAll(this.params, sqlBuilder, referencesToTheSelect)
    }
    override contains(sqlBuilder: SqlBuilderForWalks, search: Search): boolean {
        return containsInAny(this.params, sqlBuilder, search)
    }
}

/** The raw fragment the user holds (`connection.rawFragment`), its state under `[impl]` */
export class RawFragmentImpl extends LibraryObject implements RawFragment<NSource> {
    declare [sourceKind]: 'rawFragment'
    declare [source]: NSource
    declare readonly [impl]: RawFragmentPart

    constructor(template: TemplateStringsArray, params: Array<RawFragmentParam>) {
        super()
        this[impl] = new RawFragmentPart(template, params)
    }
}
