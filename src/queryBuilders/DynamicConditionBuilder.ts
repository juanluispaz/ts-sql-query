import type { DynamicConditionExpression, DynamicConditionExtension, Filterable } from '../expressions/dynamicConditionUsingFilters.js'
import type { NSource } from '../vocabulary/sourceName.js'
import type { AnyValueSource, OptionalType } from '../typeSystem/valueSource.js'
import { isObjectLike } from '../objects/plainObjects.js'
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

/** A condition the walk of a filter builds, which withValues gives with the sources of its definition */
type Condition = ValueSource<NSource, BooleanType, OptionalType>

function noCondition(): Condition {
    return asPublicValueSource(createIfValueAlwaysNoop('required'))
}

/** The fields of a filter, or the operations of the filter of a column, read by their name */
interface FilterFields {
    readonly [key: string]: unknown
}

/**
 * Whether a value of a filter received at run time can have fields: the types of the filter say an object, the JSON of
 * a request can give anything
 */
function hasFilterFields(value: unknown): value is FilterFields {
    return isObjectLike(value)
}

export class DynamicConditionBuilder implements DynamicConditionExpression<Filterable, DynamicConditionExtension> {
    sqlBuilder: SqlBuilder
    definition: Filterable
    extension: unknown

    constructor(sqlBuilder: SqlBuilder, definition: Filterable, extension: unknown) {
        this.sqlBuilder = sqlBuilder
        this.definition = definition
        this.extension = extension
    }

    withValues(filter: unknown): ValueSource<never, BooleanType, 'optional'> {
        // The definition is walked as the columns it holds, nested objects included; the condition is given as the public type
        // of a condition
        return asPublicValueSource(asNodeValueSource(this.processFilter(filter, this.definition as QueryColumns, this.extension, '')))
    }

    processFilter(filter: unknown, definitionColumns: QueryColumns, extension: unknown, prefix: string): Condition {
        let result = noCondition()

        if (filter === null || filter === undefined) {
            return result
        }
        if (!hasFilterFields(filter) || typeof filter === 'function' || filter instanceof Date || isTemporalValue(filter)) {
            throw new TsSqlProcessingError(
                { reason: 'DYNAMIC_CONDITION_INVALID_FILTER', value: filter, path: prefix },
                'Invalid dynamic filter condition received; an object is expected. Received value: ' + valueForMessage(filter),
            )
        }

        for (const key in filter) {
            const value = filter[key]
            let condition: Condition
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
            } else {
                const rule = ruleOf(extension, key)
                if (rule) {
                    if (value === null || value === undefined) {
                        continue
                    }
                    result = result.and(extensionConditionOf(rule.call(extension, value), value, joinPath(prefix, key), key, false))
                    continue
                }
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
                if (!hasFilterFields(value) || typeof value === 'function' || value instanceof Date || isTemporalValue(value)) {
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

    processColumnFilter(filter: FilterFields, valueSource: AnyValueSource, extension: unknown, column: string): Condition {
        let result = noCondition()
        for (const key in filter) {
            const value = filter[key]

            const rules = rulesOf(extension, key)
            if (isRule(rules)) {
                if (value === null || value === undefined) {
                    continue
                }
                result = result.and(extensionConditionOf(rules.call(extension, value), value, column, key, true))
                continue
            }
            if (rules) {
                if (value === null || value === undefined) {
                    continue
                }

                const condition = this.processAdditionalColumnFilter(value, rules, column + '.' + key)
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

            if (!this.sqlBuilder.isValue(value)) {
                if (operation !== 'is' && operation !== 'isNot' && !operation.endsWith('IfValue')) {
                    continue
                }
            }
            const method = operationFor(valueSource, operation, column, key)
            let condition: Condition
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

    processAndFilter(filter: readonly unknown[], definition: QueryColumns, extension: unknown, prefix: string): Condition {
        let result = noCondition()
        for (let i = 0, length = filter.length; i < length; i++) {
            const condition = this.processFilter(filter[i], definition, extension, prefix)
            result = result.and(condition)
        }
        return result
    }

    processOrFilter(filter: readonly unknown[], definition: QueryColumns, extension: unknown, prefix: string): Condition {
        let result = noCondition()
        for (let i = 0, length = filter.length; i < length; i++) {
            const condition = this.processFilter(filter[i], definition, extension, prefix)
            result = result.or(condition)
        }
        return result
    }

    /**
     * The rules of an object of rules of the extension, given in the filter of a column. The value is walked as `for…in`
     * walks it, also when it isn't an object: a text by the index of its characters (which are no rules), a number or a
     * boolean gives nothing to walk
     */
    processAdditionalColumnFilter(filter: unknown, extension: unknown, path: string): Condition {
        let result = noCondition()
        if (hasFilterFields(filter)) {
            for (const key in filter) {
                result = this.processAdditionalRule(result, key, filter[key], extension, path)
            }
        } else if (typeof filter === 'string') {
            for (let i = 0, length = filter.length; i < length; i++) {
                result = this.processAdditionalRule(result, String(i), filter[i], extension, path)
            }
        }
        return result
    }

    private processAdditionalRule(result: Condition, key: string, value: unknown, extension: unknown, path: string): Condition {
        const rules = rulesOf(extension, key)
        if (isRule(rules)) {
            if (value === null || value === undefined) {
                return result
            }
            return result.and(extensionConditionOf(rules.call(extension, value), value, path, key, true))
        }
        if (rules) {
            if (value === null || value === undefined) {
                return result
            }
            return result.and(this.processAdditionalColumnFilter(value, rules, path + '.' + key))
        }

        throw new TsSqlProcessingError(
            { reason: 'DYNAMIC_CONDITION_UNKNOWN_OPERATION', path, name: key },
            'Unknown operation with name "' + valueForMessage(key) + '" for "' + valueForMessage(path) + '" provided as dynamic filter condition',
        )
    }
}

/** A rule of the extension: a function the user wrote, called as a method of its object of rules */
type Rule = (this: unknown, value: unknown) => unknown

function isRule(value: unknown): value is Rule {
    return typeof value === 'function'
}

/** The rule of the extension with that name, when it has one (see rulesOf) */
function ruleOf(extension: unknown, key: string): Rule | undefined {
    const rule = rulesOf(extension, key)
    return isRule(rule) ? rule : undefined
}

/**
 * The object of rules, or the rule, of the extension with that name, when it has one: of its own or of its class, never
 * one every object inherits (`constructor`, `toString`…), so a key of a request can't call it. Read here, not with
 * propertyOf, whose one read serves every object of the library and is megamorphic (CONVENTIONS §4.3)
 */
function rulesOf(extension: unknown, key: string): unknown {
    return isObjectLike(extension) && isNotInheritedFromObject(extension, key) ? Reflect.get(extension, key) : undefined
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
function extensionConditionOf(extensionResult: unknown, value: unknown, path: string, name: string, isRule: boolean): Condition {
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
            return asPublicValueSource(nodeValueSource)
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
function conditionOf(result: unknown, value: unknown, column: string, key: string): Condition {
    if (isValueSource(result)) {
        const nodeValueSource = asNodeValueSource(result)
        if (isBooleanValueSource(nodeValueSource) || isIfValueAlwaysNoop(result)) {
            return asPublicValueSource(nodeValueSource)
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
function operationFor(valueSource: AnyValueSource, operation: string, column: string, key: string): Operation {
    // Read here, as in rulesOf, not with propertyOf
    const method: unknown = Reflect.get(valueSource, operation)
    if (!isOperation(method)) {
        throw new TsSqlProcessingError(
            { reason: 'DYNAMIC_CONDITION_UNKNOWN_OPERATION', path: column, name: key },
            'Unknown operation with name "' + valueForMessage(key) + '" for the column "' + valueForMessage(column) + '" provided as dynamic filter condition',
        )
    }
    return method
}

/** A method of an operation of a data type, called on the value source of the column with the value of the filter, if any */
type Operation = (this: AnyValueSource, value?: unknown) => unknown

function isOperation(value: unknown): value is Operation {
    return typeof value === 'function'
}
