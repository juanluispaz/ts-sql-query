import { isRequiredOptionality } from '../typeSystem/valueSource.js'
import type { AnyTableOrView } from './TableOrViewLike.js'
import type { QueryColumns, SqlBuilderForWalks } from '../sqlBuilders/SqlBuilder.js'
import { projectedTypeClassOf } from '../typeSystem/dataTypeClasses.js'
import { CustomBooleanTypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { OptionalType } from '../typeSystem/valueSource.js'
import { newDBColumn, type DBColumnValueSource } from '../nodes/column.js'
import { keptClassOf, typeAdapterOfValueSource } from '../nodes/adaptedTypeClass.js'
import { type NodeValueSource, asNodeValueSource, keepAggregatedArrayShape } from '../nodes/ValueSourceNode.js'
import { isValueSource } from '../nodes/valueSourceRoot.js'
import { type OriginsOfColumns, tableOrViewImplOf } from './TableOrViewImpl.js'
import { TableOrViewRoot } from './TableOrViewRoot.js'
import { isUsableValue } from './queryColumns.js'
import { impl } from '../nodes/impl.js'

/**
 * The class of a column of a with or of a compound select: the value of the expression of the select, with its type
 * adapter as it has it. A boolean of a column with a CustomBooleanTypeAdapter is projected as a boolean of the
 * database (the select writes it so), and has no adapter
 */
export function projectedColumnClassOf(valueSource: NodeValueSource): DataTypeClass {
    const projected = projectedTypeClassOf(valueSource)
    return typeAdapterOfValueSource(valueSource) instanceof CustomBooleanTypeAdapter ? projected : keptClassOf(valueSource, projected)
}

// See src/complexProjections/README.md, "The run-time twins"
function flatColumnOptionalType(withColumn: DBColumnValueSource, optionalType: OptionalType): void {
    withColumn[impl].optionalType = isRequiredOptionality(optionalType) ? 'required' : 'optional'
}

/**
 * Which columns are created from the columns of a select: those of a with, which keep their optionality and where they
 * come from; those of a with whose columns are only required or optional (the view a recursive select gives to its
 * recursive part, and a copy of a with for a left join); or those of a compound select, which get the rule of their
 * object. See README.md, "The columns of a with"
 */
type ColumnsCreation = 'with' | 'flatWith' | 'compound'

/**
 * The origins of the values decide the rules of the objects (`allValuesFromSameLeftJoin`). Gives what makes
 * the origins of the columns of a with (`'with'`)
 */
export function createColumnsFrom(
    sqlBuilder: SqlBuilderForWalks,
    columns: QueryColumns,
    target: { [property: string]: unknown },
    table: AnyTableOrView,
    creation: ColumnsCreation,
): OriginsOfColumns | undefined {
    createColumnsOfObject(sqlBuilder, columns, target, table, '', creation, 0)
    return creation === 'with' ? new OriginsOfAWith() : undefined
}

function createColumnsOfObject(
    sqlBuilder: SqlBuilderForWalks,
    columns: QueryColumns,
    target: { [property: string]: unknown },
    table: AnyTableOrView,
    prefix: string,
    creation: ColumnsCreation,
    rule: 0 | 1 | 2 | 3 | 4,
) {
    for (const property in columns) {
        const column = columns[property]!
        if (!isUsableValue(column, columns)) {
            continue
        }
        if (isValueSource(column)) {
            const nodeColumn = asNodeValueSource(column)
            const withColumn = newDBColumn(projectedColumnClassOf(nodeColumn), table, prefix + property)
            if (creation === 'with') {
                const withColumnNode = withColumn[impl]
                withColumnNode.optionalType = nodeColumn[impl].optionalType
                withColumnNode.originValue = nodeColumn
            } else if (creation === 'flatWith') {
                flatColumnOptionalType(withColumn, nodeColumn[impl].optionalType)
            } else {
                let optionalType = nodeColumn[impl].optionalType
                switch (rule) {
                    case 1:
                        if (optionalType === 'originallyRequired') {
                            optionalType = 'optional'
                        }
                        break
                    case 2:
                        if (optionalType === 'originallyRequired') {
                            optionalType = 'requiredInOptionalObject'
                        }
                        break
                    case 3:
                    case 4:
                        if (optionalType === 'requiredOutsideRow') {
                            optionalType = 'required'
                        } else if (optionalType !== 'required') {
                            optionalType = 'optional'
                        }
                        break
                    case 0:
                        break
                }
                withColumn[impl].optionalType = optionalType
            }
            keepAggregatedArrayShape(withColumn, nodeColumn)
            target[property] = withColumn
        } else {
            const newTarget = {}
            createColumnsOfObject(
                sqlBuilder,
                column,
                newTarget,
                table,
                prefix + property + '.',
                creation,
                creation === 'compound' ? getInnerObjectRuleToApply(sqlBuilder, column) : 0,
            )
            target[property] = newTarget
        }
    }
}

/** The origins of a value that reads no table: shared by every column of a with that has none */
const noOrigins: readonly AnyTableOrView[] = []

/**
 * The origins of the columns of a with: one for each table or view the values of its select come from, shared by the
 * columns that come from the same one, made the first time the walk of the origins asks for those of a column.
 * The tables of a select are few: each origin is found by the index of its table. See README.md, "The columns of a with"
 */
class OriginsOfAWith implements OriginsOfColumns {
    private readonly tables: AnyTableOrView[]
    private readonly origins: WithColumnOrigin[]
    private registered: Set<AnyTableOrView> | undefined

    constructor() {
        this.tables = []
        this.origins = []
        this.registered = undefined
    }

    /** The origins of a value; none for a value of no table (a constant, `countAll`), which counts as no table */
    of(sqlBuilder: SqlBuilderForWalks, value: NodeValueSource): readonly AnyTableOrView[] {
        const registered = (this.registered ??= new Set<AnyTableOrView>())
        registered.clear()
        value[impl].registerTableOrView(sqlBuilder, registered, 'originsOfWithColumns')
        const tables = this.tables
        const origins = this.origins
        let result: AnyTableOrView[] | undefined
        for (const tableOrView of registered) {
            let origin: WithColumnOrigin | undefined
            for (let i = 0, length = tables.length; i < length; i++) {
                if (tables[i] === tableOrView) {
                    origin = origins[i]
                    break
                }
            }
            if (origin === undefined) {
                origin = new WithColumnOrigin(tableOrView)
                tables.push(tableOrView)
                origins.push(origin)
            }
            if (result === undefined) {
                result = [origin]
            } else {
                result.push(origin)
            }
        }
        return result ?? noOrigins
    }
}

/**
 * What a column of a with registers in the walk of the origins for a table or view its value comes from: a left
 * join when that one is, and another one for each with, alias of a with or copy for a left join
 */
class WithColumnOrigin extends TableOrViewRoot {
    constructor(origin: AnyTableOrView) {
        const originImpl = tableOrViewImplOf(origin)
        super(originImpl.name)
        this[impl].forUseInLeftJoin = originImpl.forUseInLeftJoin
    }
}

function getInnerObjectRuleToApply(sqlBuilder: SqlBuilderForWalks, columns: QueryColumns): 1 | 2 | 3 | 4 {
    let containsRequired = false
    let containsOriginallyRequired = false
    let innerObjectsAreRequired = false

    for (const property in columns) {
        const column = columns[property]!
        if (!isUsableValue(column, columns)) {
            continue
        }
        if (isValueSource(column)) {
            const nodeColumn = asNodeValueSource(column)
            const optionalType = nodeColumn[impl].optionalType

            switch (optionalType) {
                case 'requiredInOptionalObject':
                    return 1 // Rule 1, there is requiredInOptionalObject
                case 'required':
                case 'requiredOutsideRow':
                    containsRequired = true
                    break
                case 'originallyRequired':
                    containsOriginallyRequired = true
                    break
                default: //do nothing
            }
        } else {
            if (getInnerObjectRuleToApply(sqlBuilder, column) === 3) {
                innerObjectsAreRequired = true
            }
        }
    }

    if (containsOriginallyRequired && allValuesFromSameLeftJoin(sqlBuilder, columns)) {
        return 2 // Rule 2: all from the same left join ignoring inner objects
    }

    if (containsRequired || innerObjectsAreRequired) {
        return 3 // Rule 3: there is a required property
    }

    return 4 // Rule 4: the general rule
}

export function allValuesFromSameLeftJoin(sqlBuilder: SqlBuilderForWalks, columns: QueryColumns): boolean {
    let leftJoin: AnyTableOrView | undefined
    const requiredTables = new Set<AnyTableOrView>()
    for (const property in columns) {
        const column = columns[property]
        if (!isValueSource(column)) {
            continue
        }
        const node = asNodeValueSource(column)[impl]
        if (node.optionalType === 'requiredOutsideRow') {
            return false
        }
        requiredTables.clear()
        node.registerTableOrView(sqlBuilder, requiredTables, 'originsOfWithColumns')
        if (requiredTables.size > 1) {
            return false
        }
        for (const table of requiredTables) {
            if (leftJoin === undefined) {
                if (!tableOrViewImplOf(table).forUseInLeftJoin) {
                    return false
                }
                leftJoin = table
            } else if (table !== leftJoin) {
                return false
            }
        }
    }
    return leftJoin !== undefined
}
