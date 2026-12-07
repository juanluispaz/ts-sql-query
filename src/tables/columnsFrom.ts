import type { AnyTableOrView } from './TableOrViewLike.js'
import type { QueryColumns } from '../sqlBuilders/SqlBuilder.js'
import { projectedTypeClassOf } from '../typeSystem/dataTypeClasses.js'
import { CustomBooleanTypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { OptionalType } from '../typeSystem/valueSource.js'
import { newDBColumn, type DBColumnValueSource } from '../nodes/column.js'
import { keptClassOf, typeAdapterOfValueSource } from '../nodes/adaptedTypeClass.js'
import { type NodeValueSource, asNodeValueSource, keepAggregatedArrayShape } from '../nodes/ValueSourceNode.js'
import { isValueSource } from '../nodes/valueSourceRoot.js'
import { tableOrViewImplOf } from './TableOrViewImpl.js'
import { isUsableValue } from './queryColumns.js'
import type { Discovery } from '../nodes/queryPart.js'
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
function withColumnOptionalType(withColumn: DBColumnValueSource, optionalType: OptionalType): void {
    withColumn[impl].optionalType = optionalType === 'required' ? 'required' : 'optional'
}

export function createColumnsFrom(
    discovery: Discovery,
    columns: QueryColumns,
    target: { [property: string]: unknown },
    table: AnyTableOrView,
    forWithView: boolean,
) {
    createColumnsOfObject(discovery, columns, target, table, '', forWithView, 0)
}

function createColumnsOfObject(
    discovery: Discovery,
    columns: QueryColumns,
    target: { [property: string]: unknown },
    table: AnyTableOrView,
    prefix: string,
    forWithView: boolean,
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
            if (forWithView) {
                withColumnOptionalType(withColumn, nodeColumn[impl].optionalType)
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
                        if (optionalType !== 'required') {
                            optionalType = 'optional'
                        }
                        break
                    default:
                        break
                }
                withColumn[impl].optionalType = optionalType
            }
            keepAggregatedArrayShape(withColumn, nodeColumn)
            target[property] = withColumn
        } else {
            const newTarget = {}
            createColumnsOfObject(
                discovery,
                column,
                newTarget,
                table,
                prefix + property + '.',
                forWithView,
                forWithView ? 0 : getInnerObjectRuleToApply(discovery, column),
            )
            target[property] = newTarget
        }
    }
}

function getInnerObjectRuleToApply(discovery: Discovery, columns: QueryColumns): 1 | 2 | 3 | 4 {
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
                    containsRequired = true
                    break
                case 'originallyRequired':
                    containsOriginallyRequired = true
                    break
                default: //do nothing
            }
        } else {
            if (getInnerObjectRuleToApply(discovery, column) === 3) {
                innerObjectsAreRequired = true
            }
        }
    }

    if (containsOriginallyRequired && allValuesFromSameLeftJoin(discovery, columns)) {
        return 2 // Rule 2: all from the same left join ignoring inner objects
    }

    if (containsRequired || innerObjectsAreRequired) {
        return 3 // Rule 3: there is a required property
    }

    return 4 // Rule 4: the general rule
}

export function allValuesFromSameLeftJoin(discovery: Discovery, columns: QueryColumns): boolean {
    let leftJoin: AnyTableOrView | undefined
    const requiredTables = new Set<AnyTableOrView>()
    for (const property in columns) {
        const column = columns[property]
        if (!isValueSource(column)) {
            continue
        }
        requiredTables.clear()
        asNodeValueSource(column)[impl].registerTableOrView(discovery, requiredTables)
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
