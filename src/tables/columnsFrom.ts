import type { AnyTableOrView } from './ITableOrView.js'
import type { QueryColumns } from '../sqlBuilders/SqlBuilder.js'
import { __projectedTypeClassOf } from '../typeSystem/dataTypeClasses.js'
import { CustomBooleanTypeAdapter } from '../typeAdapters/TypeAdapter.js'
import { type DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { OptionalType } from '../typeSystem/valueSource.js'
import { __newDBColumn, type DBColumnValueSource } from '../nodes/column.js'
import { __keptClassOf } from '../nodes/adaptedTypeClass.js'
import { type NodeValueSource, __asNodeValueSource, __keepAggregatedArrayShape } from '../nodes/NodeStrategy.js'
import { type InCreation, __inCreation } from '../nodes/inCreation.js'
import { isValueSource } from '../nodes/valueSourceRoot.js'
import { __asTableOrViewRoot } from './TableOrViewRoot.js'
import { isUsableValue } from './queryColumns.js'
import { type Discovery, __registerTableOrView } from '../nodes/queryPart.js'

/**
 * The class of a column of a with or of a compound select: the value of the expression of the select, with its type
 * adapter as it has it. A boolean of a column with a CustomBooleanTypeAdapter is projected as a boolean of the
 * database (the select writes it so), and has no adapter
 */
export function projectedColumnClassOf(valueSource: NodeValueSource): DataTypeClass {
    const projected = __projectedTypeClassOf(valueSource)
    return valueSource.__typeAdapter instanceof CustomBooleanTypeAdapter ? projected : __keptClassOf(valueSource, projected)
}

// See src/complexProjections/README.md, "The run-time twins"
function withColumnOptionalType(withColumn: InCreation<DBColumnValueSource>, optionalType: OptionalType): void {
    withColumn.__optionalType = optionalType === 'required' ? 'required' : 'optional'
}

export function createColumnsFrom(discovery: Discovery, columns: QueryColumns, target: QueryColumns, table: AnyTableOrView, forWithView: boolean) {
    createColumnsOfObject(discovery, columns, target, table, '', forWithView, 0)
}

function createColumnsOfObject(discovery: Discovery, columns: QueryColumns, target: QueryColumns, table: AnyTableOrView, prefix: string, forWithView: boolean, rule: 0 | 1 | 2 | 3 | 4) {
    for (const property in columns) {
        const column = columns[property]!
        if (!isUsableValue(property, column, columns)) {
            continue
        }
        if (isValueSource(column)) {
            const nodeColumn = __asNodeValueSource(column)
            const withColumn = __inCreation(__newDBColumn(projectedColumnClassOf(nodeColumn), table, prefix + property))
            if (forWithView) {
                withColumnOptionalType(withColumn, nodeColumn.__optionalType)
            } else {
                let optionalType = nodeColumn.__optionalType
                switch(rule) {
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
                }
                withColumn.__optionalType = optionalType
            }
            __keepAggregatedArrayShape(withColumn, nodeColumn)
            target[property] = withColumn
        } else {
            const newTarget = {}
            createColumnsOfObject(discovery, column, newTarget, table, prefix + property + '.', forWithView, forWithView ? 0 : getInnerObjectRuleToApply(discovery, column))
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
        if (!isUsableValue(property, column, columns)) {
            continue
        }
        if (isValueSource(column)) {
            const nodeColumn = __asNodeValueSource(column)
            const optionalType = nodeColumn.__optionalType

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
        if (property.startsWith('__') || !isValueSource(column)) {
            continue
        }
        requiredTables.clear()
        __asNodeValueSource(column).__registerTableOrView(discovery, requiredTables)
        if (requiredTables.size > 1) {
            return false
        }
        for (const table of requiredTables) {
            if (leftJoin === undefined) {
                if (!__asTableOrViewRoot(table).__forUseInLeftJoin) {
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
