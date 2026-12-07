import type { DynamicConditionExpression, DynamicFilter, Filterable } from '../expressions/dynamicConditionUsingFilters.js'
import { createIfValueAlwaysNoop } from '../nodes/ifValue.js'
import { isIfValueAlwaysNoop } from '../nodes/nodeQuestions.js'
import { asNodeValueSource, asPublicValueSource } from '../nodes/ValueSourceNode.js'
import { isValueSource } from '../nodes/valueSourceRoot.js'
import type { QueryColumns, SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import { isUsableValue } from '../tables/queryColumns.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { isTemporalValue } from '../values/temporal/temporal.js'
import { valueForMessage } from '../errors/valueForMessage.js'
import { isBooleanValueSource, valueSourceTypeNameOf } from '../typeSystem/sqlFamilyQuestions.js'
import type { ValueSource } from '../typeSystem/base.js'
import type { BooleanType } from '../typeSystem/logical.js'
import { classOf } from '../nodes/adaptedTypeClass.js'
import { filterOperation } from '../typeSystem/filterOperations.js'

function joinPath(prefix: string, key: string): string {
    return prefix ? prefix + '.' + key : key
}

export class DynamicConditionBuilder implements DynamicConditionExpression<any, any> {
    sqlBuilder: SqlBuilder
    definition: Filterable
    extension: any

    constructor(sqlBuilder: SqlBuilder, definition: Filterable, extension: any) {
        this.sqlBuilder = sqlBuilder
        this.definition = definition
        this.extension = extension
    }

    withValues(filter: DynamicFilter<any, any>): any {
        // The definition is walked as the columns it holds, nested objects included
        return this.processFilter(filter, this.definition as QueryColumns, this.extension, '')
    }

    processFilter(filter: DynamicFilter<any, any>, definitionColumns: QueryColumns, extension: any, prefix: string): ValueSource<any, BooleanType, any> {
        let result: ValueSource<any, BooleanType, any> = asPublicValueSource(createIfValueAlwaysNoop('required'))

        if (filter === null || filter === undefined) {
            return result
        }
        if (typeof filter !== 'object' || filter instanceof Date || isTemporalValue(filter)) {
            throw new TsSqlProcessingError(
                { reason: 'DYNAMIC_CONDITION_INVALID_FILTER', value: filter, path: prefix },
                'Invalid dynamic filter condition received; an object is expected. Received value: ' + valueForMessage(filter),
            )
        }

        for (const key in filter) {
            const value: any = filter[key]
            let condition: ValueSource<any, BooleanType, any>
            if (key === 'and') {
                if (value === null || value === undefined) {
                    continue
                }
                if (!Array.isArray(value)) {
                    throw new TsSqlProcessingError(
                        { reason: 'DYNAMIC_CONDITION_INVALID_FILTER', value: filter, path: prefix },
                        'The and conjunction expect an array as value',
                    )
                }
                condition = this.processAndFilter(value, definitionColumns, extension, prefix)
            } else if (key === 'or') {
                if (value === null || value === undefined) {
                    continue
                }
                if (!Array.isArray(value)) {
                    throw new TsSqlProcessingError(
                        { reason: 'DYNAMIC_CONDITION_INVALID_FILTER', value: filter, path: prefix },
                        'The or conjunction expect an array as value',
                    )
                }
                condition = this.processOrFilter(value, definitionColumns, extension, prefix)
            } else if (key === 'not') {
                if (value === null || value === undefined) {
                    continue
                }
                condition = this.processFilter(value, definitionColumns, extension, prefix).negate()
            } else if (isRuleOf(extension, key)) {
                if (value === null || value === undefined) {
                    continue
                }
                condition = extensionConditionOf(extension[key](value), value, joinPath(prefix, key), key, false)
            } else {
                const column = Object.hasOwn(definitionColumns, key) ? definitionColumns[key] : undefined
                if (!column || !isUsableValue(column, definitionColumns)) {
                    throw new TsSqlProcessingError(
                        { reason: 'DYNAMIC_CONDITION_UNKNOWN_COLUMN', path: joinPath(prefix, key) },
                        'Unknown column with name "' + valueForMessage(joinPath(prefix, key)) + '" provided as dynamic filter condition',
                    )
                }
                if (value === null || value === undefined) {
                    continue
                }
                if (typeof value !== 'object' || value instanceof Date || isTemporalValue(value)) {
                    throw new TsSqlProcessingError(
                        { reason: 'DYNAMIC_CONDITION_INVALID_FILTER', value, path: joinPath(prefix, key) },
                        'Invalid dynamic filter condition received for the column "' +
                            valueForMessage(joinPath(prefix, key)) +
                            '"; an object is expected. Received value: ' +
                            valueForMessage(value),
                    )
                }
                if (isValueSource(column)) {
                    condition = this.processColumnFilter(value, column, extension, joinPath(prefix, key))
                } else {
                    condition = this.processFilter(value, column, rulesOf(extension, key), joinPath(prefix, key))
                }
            }
            result = result.and(condition)
        }
        return result
    }

    processColumnFilter(filter: any, valueSource: any, extension: any, column: string) {
        let result: ValueSource<any, BooleanType, any> = asPublicValueSource(createIfValueAlwaysNoop('required'))
        for (const key in filter) {
            const value = filter[key]

            if (isRuleOf(extension, key)) {
                if (value === null || value === undefined) {
                    continue
                }
                result = result.and(extensionConditionOf(extension[key](value), value, column, key, true))
                continue
            }

            if (rulesOf(extension, key)) {
                if (value === null || value === undefined) {
                    continue
                }

                const condition = this.processAdditionalColumnFilter(value, extension[key], column + '.' + key)
                result = result.and(condition)
                continue
            }

            const valueClass = classOf(valueSource) as FilterOperationsClass
            const operation = filterMethodOf(valueClass, key)
            if (operation === undefined) {
                throw new TsSqlProcessingError(
                    { reason: 'DYNAMIC_CONDITION_UNKNOWN_OPERATION', path: column, name: key },
                    'Unknown operation with name "' +
                        valueForMessage(key) +
                        '" for the column "' +
                        valueForMessage(column) +
                        '" provided as dynamic filter condition',
                )
            }

            if (!this.sqlBuilder._isValue(value)) {
                if (operation !== 'is' && operation !== 'isNot' && !operation.endsWith('IfValue')) {
                    continue
                }
            }
            const method = operationFor(valueSource, operation, column, key)
            let condition: ValueSource<any, BooleanType, any>
            if (method.length === 0) {
                condition = conditionOf(method.call(valueSource), value, column, key)
                if (!value) {
                    condition = condition.negate()
                }
            } else {
                condition = conditionOf(method.call(valueSource, value), value, column, key)
            }
            result = result.and(condition)
        }
        return result
    }

    processAndFilter(filter: DynamicFilter<any, any>[], definition: QueryColumns, extension: any, prefix: string) {
        let result: ValueSource<any, BooleanType, any> = asPublicValueSource(createIfValueAlwaysNoop('required'))
        for (let i = 0, length = filter.length; i < length; i++) {
            const condition = this.processFilter(filter[i]!, definition, extension, prefix)
            result = result.and(condition)
        }
        return result
    }

    processOrFilter(filter: DynamicFilter<any, any>[], definition: QueryColumns, extension: any, prefix: string) {
        let result: ValueSource<any, BooleanType, any> = asPublicValueSource(createIfValueAlwaysNoop('required'))
        for (let i = 0, length = filter.length; i < length; i++) {
            const condition = this.processFilter(filter[i]!, definition, extension, prefix)
            result = result.or(condition)
        }
        return result
    }

    processAdditionalColumnFilter(filter: any, extension: any, path: string) {
        let result: ValueSource<any, BooleanType, any> = asPublicValueSource(createIfValueAlwaysNoop('required'))
        for (const key in filter) {
            const value = filter[key]

            if (isRuleOf(extension, key)) {
                if (value === null || value === undefined) {
                    continue
                }
                result = result.and(extensionConditionOf(extension[key](value), value, path, key, true))
                continue
            }

            if (rulesOf(extension, key)) {
                if (value === null || value === undefined) {
                    continue
                }

                const condition = this.processAdditionalColumnFilter(value, extension[key], path + '.' + key)
                result = result.and(condition)
                continue
            }

            throw new TsSqlProcessingError(
                { reason: 'DYNAMIC_CONDITION_UNKNOWN_OPERATION', path, name: key },
                'Unknown operation with name "' + valueForMessage(key) + '" for "' + valueForMessage(path) + '" provided as dynamic filter condition',
            )
        }
        return result
    }
}

/**
 * Whether the extension has a rule with that name: of its own or of its class, never one every object inherits
 * (`constructor`, `toString`…), so a key of a request can't call it
 */
function isRuleOf(extension: any, key: string): boolean {
    return !!extension && isNotInheritedFromObject(extension, key) && typeof extension[key] === 'function'
}

/** The object of rules of the extension with that name, when it has one */
function rulesOf(extension: any, key: string): any {
    return extension && isNotInheritedFromObject(extension, key) ? extension[key] : undefined
}

function isNotInheritedFromObject(extension: object, key: string): boolean {
    return Object.hasOwn(extension, key) || !(key in Object.prototype)
}

/** What the error of an extension that doesn't give a condition has as properties of its own, besides its reason */
interface ExtensionErrorDetails {
    key?: string
    path?: string
    rule?: string
    extensionResult: unknown
    processedValue: unknown
}

/**
 * The condition an extension gives for the value: a boolean value source or the neutral. An extension of the filter
 * (`isRule` false) is named by its path, the `key` of the error; a rule of a column, or of an object of rules, by its
 * name at the path of the column (the `rule` and the `path` of the error)
 */
function extensionConditionOf(extensionResult: unknown, value: unknown, path: string, name: string, isRule: boolean): ValueSource<any, BooleanType, any> {
    let error: TsSqlProcessingError
    if (!isValueSource(extensionResult)) {
        error = new TsSqlProcessingError(
            { reason: 'DYNAMIC_CONDITION_INVALID_EXTENSION_RETURN_TYPE', processedValue: value, returnedValue: extensionResult, path, extensionName: name },
            'Invalid return type for the ' +
                (isRule ? 'rule ' + name + ' at ' + path : 'extension ' + path) +
                '. Expected a boolean value source, but found ' +
                valueForMessage(extensionResult) +
                '. Processed value: ' +
                valueForMessage(value),
        )
    } else {
        const nodeValueSource = asNodeValueSource(extensionResult)
        if (isBooleanValueSource(nodeValueSource) || isIfValueAlwaysNoop(extensionResult)) {
            return extensionResult as ValueSource<any, BooleanType, any>
        }
        const returnedTypeName = valueSourceTypeNameOf(nodeValueSource)
        error = new TsSqlProcessingError(
            {
                reason: 'DYNAMIC_CONDITION_INVALID_EXTENSION_RETURN_TYPE',
                processedValue: value,
                returnedValue: extensionResult,
                returnedTypeName,
                path,
                extensionName: name,
            },
            'Invalid return type for the ' +
                (isRule ? 'rule ' + name + ' at ' + path : 'extension ' + path) +
                '. Expected a boolean value source, but found a value source with type ' +
                returnedTypeName +
                '. Processed value: ' +
                valueForMessage(value),
        )
    }
    const details: ExtensionErrorDetails = isRule
        ? { path, rule: name, extensionResult, processedValue: value }
        : { key: path, extensionResult, processedValue: value }
    throw Object.assign(error, details)
}

/** A class of a data type, as a dynamic filter asks it which operations it exposes (see exposeFilterOperations) */
interface FilterOperationsClass {
    [filterOperation]?: (operation: string) => string | undefined
}

/** The method a name of a filter calls on a value of the class, or undefined when the class doesn't expose it */
function filterMethodOf(valueClass: FilterOperationsClass, name: string): string | undefined {
    const methodOf = valueClass[filterOperation]
    return methodOf === undefined ? undefined : methodOf(name)
}

/**
 * The condition an operation of a data type gives: the compiler checks that an exposed method gives one, but a method
 * typed `any`, or code without types, can give something else
 */
function conditionOf(result: unknown, value: unknown, column: string, key: string): ValueSource<any, BooleanType, any> {
    if (isValueSource(result)) {
        const nodeValueSource = asNodeValueSource(result)
        if (isBooleanValueSource(nodeValueSource) || isIfValueAlwaysNoop(result)) {
            return result as ValueSource<any, BooleanType, any>
        }
        const returnedTypeName = valueSourceTypeNameOf(nodeValueSource)
        throw new TsSqlProcessingError(
            { reason: 'DYNAMIC_CONDITION_INVALID_OPERATION_RETURN_TYPE', processedValue: value, returnedTypeName, path: column, name: key },
            'Invalid return type for the operation ' +
                key +
                ' at ' +
                column +
                '. Expected a boolean value source, but found a value source with type ' +
                returnedTypeName +
                '. Processed value: ' +
                valueForMessage(value),
        )
    }
    throw new TsSqlProcessingError(
        { reason: 'DYNAMIC_CONDITION_INVALID_OPERATION_RETURN_TYPE', processedValue: value, path: column, name: key },
        'Invalid return type for the operation ' +
            key +
            ' at ' +
            column +
            '. Expected a boolean value source, but found ' +
            valueForMessage(result) +
            '. Processed value: ' +
            valueForMessage(value),
    )
}

/**
 * The method of the operation of a filter, of the data type of the column: an operation the data type doesn't have is
 * rejected, also when a filter typed from a model offers it (a type of the user written as a plain type in the model)
 */
function operationFor(valueSource: any, operation: string, column: string, key: string): (value?: any) => any {
    const method = valueSource[operation]
    if (typeof method !== 'function') {
        throw new TsSqlProcessingError(
            { reason: 'DYNAMIC_CONDITION_UNKNOWN_OPERATION', path: column, name: key },
            'Unknown operation with name "' + valueForMessage(key) + '" for the column "' + valueForMessage(column) + '" provided as dynamic filter condition',
        )
    }
    return method
}
