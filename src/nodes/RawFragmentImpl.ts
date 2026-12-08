import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { NSource } from '../vocabulary/sourceName.js'
import type { SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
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
import { type Discovery, LibraryObject, SqlPart, operandOf } from './queryPart.js'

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
        return sqlBuilder._rawFragment(context, this.template, this.params)
    }

    override addWiths(discovery: Discovery, withs: Array<AnyTableOrView>): void {
        const params = this.params
        for (let i = 0, length = params.length; i < length; i++) {
            params[i]!.addWiths(discovery, withs)
        }
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        const params = this.params
        for (let i = 0, length = params.length; i < length; i++) {
            params[i]!.registerTableOrView(discovery, requiredTablesOrViews)
        }
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        const params = this.params
        for (let i = 0, length = params.length; i < length; i++) {
            params[i]!.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
        }
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        const params = this.params
        for (let i = 0, length = params.length; i < length; i++) {
            const result = params[i]!.getOldValues(discovery)
            if (result) {
                return result
            }
        }
        return undefined
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        const params = this.params
        for (let i = 0, length = params.length; i < length; i++) {
            const result = params[i]!.getValuesForInsert(discovery)
            if (result) {
                return result
            }
        }
        return undefined
    }
    override isAllowed(discovery: Discovery): boolean {
        const params = this.params
        for (let i = 0, length = params.length; i < length; i++) {
            if (!params[i]!.isAllowed(discovery)) {
                return false
            }
        }
        return true
    }
    override hasAggregation(discovery: Discovery): boolean {
        const params = this.params
        for (let i = 0, length = params.length; i < length; i++) {
            if (params[i]!.hasAggregation(discovery)) {
                return true
            }
        }
        return false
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
