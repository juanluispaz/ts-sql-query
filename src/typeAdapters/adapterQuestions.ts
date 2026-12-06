import type { TypeAdapter } from './TypeAdapter.js'

/**
 * A question a type adapter of the library answers, keyed by this symbol, for the type system: whether the result of
 * `valueWhenNull` keeps the adapter of its receiver, given the adapter of the fallback. An adapter without it is kept
 */
export const keptByValueWhenNull: unique symbol = Symbol('ts-sql-query.keptByValueWhenNull')

interface AdapterKeptByValueWhenNull {
    [keptByValueWhenNull]?(fallbackAdapter: TypeAdapter | undefined): boolean
}

export function adapterKeptByValueWhenNull(adapter: TypeAdapter, fallbackAdapter: TypeAdapter | undefined): boolean {
    const question = (adapter as AdapterKeptByValueWhenNull)[keptByValueWhenNull]
    return question === undefined || question.call(adapter, fallbackAdapter)
}
