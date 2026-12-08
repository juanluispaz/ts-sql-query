import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { newSqlOperationConstValueSource } from './constants.js'
import { createFragment } from './fragments.js'
import { createIfValueAlwaysNoop } from './ifValue.js'
import { asNodeValueSource, copyOfNode, newValueSourceLike } from './ValueSourceNode.js'
import { isValueSource } from './valueSourceRoot.js'
import type { SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import { type AnyValueSource, type OptionalType, mergeOptional } from '../typeSystem/valueSource.js'
import type { Argument } from '../typeSystem/arguments.js'
import { adaptedTypeClassOf } from './adaptedTypeClass.js'
import { impl } from './impl.js'

export class FragmentQueryBuilder {
    private readonly typeClass: DataTypeClass
    private readonly adapter: TypeAdapter | undefined
    private readonly optionalType: OptionalType
    private readonly isAggregate: boolean

    constructor(typeClass: DataTypeClass, optionalType: OptionalType, adapter: TypeAdapter | undefined, isAggregate: boolean = false) {
        this.typeClass = typeClass
        this.adapter = adapter
        this.optionalType = optionalType
        this.isAggregate = isAggregate
    }

    sql(sql: TemplateStringsArray, ...params: AnyValueSource[]): AnyValueSource {
        return createFragment(sql, params, this.typeClass, this.optionalType, this.adapter, this.isAggregate)
    }
}

export class FragmentFunctionBuilder {
    definitions: Argument<any, any, any>[]
    isAggregate: boolean

    constructor(definitions: Argument<any, any, any>[], isAggregate: boolean = false) {
        this.definitions = definitions
        this.isAggregate = isAggregate
    }

    as(implementation: (...vs: AnyValueSource[]) => AnyValueSource): (...args: unknown[]) => AnyValueSource {
        return (...args: unknown[]): AnyValueSource => {
            let requiredArgumentsOptionalType: OptionalType = 'required'
            const newArgs: AnyValueSource[] = []
            for (let i = 0, length = args.length; i < length; i++) {
                const arg = args[i]
                const definition = this.definitions[i]!
                if (isValueSource(arg)) {
                    if (definition.optionalType === 'required' && !this.isAggregate) {
                        requiredArgumentsOptionalType = mergeOptional(requiredArgumentsOptionalType, asNodeValueSource(arg)[impl].optionalType)
                    }
                    newArgs.push(arg)
                } else {
                    const newArg = newSqlOperationConstValueSource(arg, adaptedTypeClassOf(definition.typeClass, definition.adapter), definition.optionalType)
                    newArgs.push(newArg)
                }
            }
            const result = withRequiredArgumentsOptionalType(implementation(...newArgs), requiredArgumentsOptionalType)
            return this.isAggregate ? asAggregate(result) : result
        }
    }
}

export class FragmentFunctionBuilderIfValue {
    definitions: Argument<any, any, any>[]
    sqlBuilder: SqlBuilder
    isAggregate: boolean

    constructor(sqlBuilder: SqlBuilder, definitions: Argument<any, any, any>[], isAggregate: boolean = false) {
        this.sqlBuilder = sqlBuilder
        this.definitions = definitions
        this.isAggregate = isAggregate
    }

    as(implementation: (...vs: AnyValueSource[]) => AnyValueSource): (...args: unknown[]) => AnyValueSource {
        return (...args: unknown[]): AnyValueSource => {
            let requiredArgumentsOptionalType: OptionalType = 'required'
            const newArgs: AnyValueSource[] = []
            let noValue = false
            for (let i = 0, length = args.length; i < length; i++) {
                const arg = args[i]
                const definition = this.definitions[i]!
                if (isValueSource(arg)) {
                    if (definition.optionalType === 'required' && !this.isAggregate) {
                        requiredArgumentsOptionalType = mergeOptional(requiredArgumentsOptionalType, asNodeValueSource(arg)[impl].optionalType)
                    }
                    newArgs.push(arg)
                } else {
                    const optional = definition.optionalType !== 'required'
                    const valueMode = definition.mode === 'value'
                    if (optional && valueMode) {
                        if (!this.sqlBuilder._isValue(arg)) {
                            noValue = true
                        }
                    }
                    const newArg = newSqlOperationConstValueSource(arg, adaptedTypeClassOf(definition.typeClass, definition.adapter), definition.optionalType)
                    newArgs.push(newArg)
                }
            }
            const result = withRequiredArgumentsOptionalType(implementation(...newArgs), requiredArgumentsOptionalType)
            if (noValue) {
                // The fragment is ignored, but the neutral boolean that takes its place keeps the optional type of the
                // boolean expression the fragment builds, the same one returned when the value is provided. The
                // expression is built and discarded here only to get it: it is not stored anywhere else, it lives in
                // the value returned by the implementation function.
                return createIfValueAlwaysNoop(asNodeValueSource(result)[impl].optionalType)
            }
            return this.isAggregate ? asAggregate(result) : result
        }
    }
}

export class FragmentFunctionBuilderMaybeOptional {
    definitions: Argument<any, any, any>[]
    sqlBuilder: SqlBuilder
    isAggregate: boolean

    constructor(sqlBuilder: SqlBuilder, definitions: Argument<any, any, any>[], isAggregate: boolean = false) {
        this.sqlBuilder = sqlBuilder
        this.definitions = definitions
        this.isAggregate = isAggregate
    }

    as(implementation: (...vs: AnyValueSource[]) => AnyValueSource): (...args: unknown[]) => AnyValueSource {
        return (...args: unknown[]): AnyValueSource => {
            let optionalType: OptionalType = 'required'
            const newArgs: AnyValueSource[] = []
            for (let i = 0, length = args.length; i < length; i++) {
                const arg = args[i]
                let argOptionalType: OptionalType
                if (isValueSource(arg)) {
                    argOptionalType = asNodeValueSource(arg)[impl].optionalType
                    newArgs.push(arg)
                } else {
                    if (this.sqlBuilder._isValue(arg)) {
                        argOptionalType = 'required'
                    } else {
                        argOptionalType = 'optional'
                    }
                    const definition = this.definitions[i]!
                    const newArg = newSqlOperationConstValueSource(arg, adaptedTypeClassOf(definition.typeClass, definition.adapter), definition.optionalType)
                    newArgs.push(newArg)
                }
                optionalType = mergeOptional(optionalType, argOptionalType)
            }
            const result = implementation(...newArgs)
            if (this.isAggregate) {
                return asAggregate(withOptionalType(result, mergeOptional(asNodeValueSource(result)[impl].optionalType, optionalType)))
            }
            return withOptionalType(result, optionalType)
        }
    }
}

// See README.md, "The builders of fragments"
function withRequiredArgumentsOptionalType(valueSource: AnyValueSource, requiredArgumentsOptionalType: OptionalType): AnyValueSource {
    if (requiredArgumentsOptionalType === 'required') {
        return valueSource
    }
    return withOptionalType(valueSource, mergeOptional(asNodeValueSource(valueSource)[impl].optionalType, requiredArgumentsOptionalType))
}

// See README.md, "The other builders"
function withOptionalType(valueSource: AnyValueSource, optionalType: OptionalType): AnyValueSource {
    const nodeValueSource = asNodeValueSource(valueSource)
    if (nodeValueSource[impl].optionalType === optionalType) {
        return valueSource
    }
    const copy = copyOfNode(nodeValueSource[impl])
    copy.optionalType = optionalType
    return newValueSourceLike(nodeValueSource, copy)
}

function asAggregate(valueSource: AnyValueSource): AnyValueSource {
    const nodeValueSource = asNodeValueSource(valueSource)
    if (nodeValueSource[impl].isAggregate) {
        return valueSource
    }
    const copy = copyOfNode(nodeValueSource[impl])
    copy.isAggregate = true
    return newValueSourceLike(nodeValueSource, copy)
}
