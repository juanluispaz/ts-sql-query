// Adds a parameter as the SQL builder does: it keeps what the library knows of the parameter (its original type, also
// the one requested for it, and whether the database must receive its type) in the context of the query, and then asks
// the query runner for its placeholder. A query runner reads that context when it executes the query: contextOf gives
// the context of the params of a test, the one each parameter was added with, to give to executeQuery. `type` is the
// class of the type, or the name of a built-in one; a name the library doesn't know, or none (''), is a type only by
// its name.

import type { QueryRunner, DataTypeClass } from '#ts-sql-query'
import { type QueryContextImpl, registeredDataType } from '#testing/infra'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'

// The class of the type, as the library gives it
function classOf(type: string | DataTypeClass): DataTypeClass {
    if (typeof type !== 'string') {
        return type
    }
    try {
        return registeredDataType(type)
    } catch {
        return { type }
    }
}

// The context of the query of each array of params of a test, created with its first parameter
const contexts = new WeakMap<readonly unknown[], QueryContextImpl>()

/** The context of the query of these params: the one their parameters were added with, or a new one */
export function contextOf(params: readonly unknown[]): QueryContextImpl {
    if (!Array.isArray(params)) {
        // A test that calls the query runner without params
        return queryContextWithoutConnection()
    }
    let context = contexts.get(params)
    if (!context) {
        context = queryContextWithoutConnection()
        contexts.set(params, context)
    }
    return context
}

function keepParamType(params: unknown[], type: string | DataTypeClass, forceTypeCast: boolean): void {
    const paramContext = contextOf(params).paramAt(params.length)
    paramContext.setOriginalType(classOf(type))
    paramContext.forceTypeCast = forceTypeCast
}

export function addParam(runner: QueryRunner, params: unknown[], value: unknown, type: string | DataTypeClass, forceTypeCast: boolean): string {
    keepParamType(params, type, forceTypeCast)
    return runner.addParam(params, value, classOf(type), contextOf(params))
}

export function addOutParam(runner: QueryRunner, params: unknown[], name: string, type: string | DataTypeClass, forceTypeCast: boolean): string {
    keepParamType(params, type, forceTypeCast)
    return runner.addOutParam(params, name, classOf(type), contextOf(params))
}

/** The name of the type given to addParam */
export function typeNameOf(type: string | DataTypeClass): string {
    return typeof type === 'string' ? type : type.type
}
