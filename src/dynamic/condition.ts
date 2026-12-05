import type { TemporalDuration, TemporalInstant, TemporalPlainDate, TemporalPlainDateTime, TemporalPlainMonthDay, TemporalPlainTime, TemporalPlainYearMonth, TemporalZonedDateTime } from '../typeSystem/temporal.js'
import type { TerminalValueObject, NonValueObject } from '../utils/objectUtils.js'
import type { Dnum } from '../typeSystem/decimals.js'
import type { ScaledBigInt, ScaledBigIntsType, ScaledBigIntType } from '../typeSystem/scaledBigInts.js'
import type { DynamicCondition, DynamicConditionExtension } from '../expressions/dynamicConditionUsingFilters.js'
import type { ComparableType } from '../typeSystem/comparable.js'
import type { EnumType } from '../typeSystem/enum.js'
import type { AnyValueSource, IExecutableSelectQuery } from '../typeSystem/valueSource.js'
import type { FilterOperationNamesOf } from '../typeSystem/filterOperations.js'

export type { DynamicCondition }

/** The parameter of each overload of a method of one parameter: up to 4 overloads, numbered, not recursive */
type ParameterOfOverloads<METHOD> =
    METHOD extends { (value: infer A1): any; (value: infer A2): any; (value: infer A3): any; (value: infer A4): any } ? A1 | A2 | A3 | A4 : never

/**
 * The value a filter gives to an operation: without parameters, a boolean (true, the condition; false, its negation);
 * with one, what the method accepts that is not a value source nor a select
 */
type FilterValueOf<METHOD> =
    METHOD extends () => any ? boolean :
    Exclude<ParameterOfOverloads<METHOD>, AnyValueSource | IExecutableSelectQuery<any, any, any>>

/** The filter of a data type: an optional property for each operation it exposes, with the value its method takes */
export type FilterOf<TYPE> = {
    [K in FilterOperationNamesOf<TYPE>]?: FilterValueOf<K extends keyof TYPE ? TYPE[K] : never>
}

/*
 * Building a dynamic condition from a business model (instead of from the value-source
 * map or a hand-written descriptor map).
 *
 * `DynamicDefinitionForModel<MODEL>` maps a plain business interface to the descriptor
 * map that `DynamicCondition` already understands (`number` → `'int'`, `string` →
 * `'string'`, a string/number literal union → `EnumType<…, string>`, `Date` → date filter, a
 * nested plain object → its own level, up to 5 levels deep). `DynamicConditionForModel<MODEL>` then feeds that to
 * `DynamicCondition`, so the produced filter is — by construction — the same shape
 * `dynamicConditionFor(columns).withValues(...)` expects, with no value-source type
 * leaking into the public signature.
 *
 * The type says nothing about how the column is defined. A branded string or number is
 * a type of the user, and which one can't be known here: `ComparableType` has the operators
 * that fit all of them, and it keeps the brand in the values. Non-filterable object values
 * (arrays, Map/Set, binary, …) map to `never`. For those, or for the exact filter of a
 * column, build the definition with the descriptor map directly.
 */
// A brand adds keys that the base type doesn't have, and a union of literals doesn't.
type IsBrandOf<T, BASE> = [Exclude<keyof T, keyof BASE>] extends [never] ? false : true

// The descriptor of a scalar value of the model; never for anything else
type DynamicDefinitionLeafForModel<T> =
    [T] extends [boolean] ? 'boolean' :
    // A ScaledBigInt of a scale is our data type of that scale; one of yours (a brand on it) can't be known from the
    // model, so it is the family, without its type name
    [T] extends [ScaledBigInt<infer SCALE extends number>] ? ([ScaledBigInt<SCALE>] extends [T] ? ScaledBigIntType<SCALE> : ScaledBigIntsType<T, string>) :
    [T] extends [bigint] ? 'bigint' :
    [T] extends [number] ? ([number] extends [T] ? 'int' : IsBrandOf<T, number> extends true ? ComparableType<T, string> : EnumType<T, string>) :
    [T] extends [string] ? ([string] extends [T] ? 'string' : IsBrandOf<T, string> extends true ? ComparableType<T, string> : EnumType<T, string>) :
    [T] extends [Dnum] ? 'dnumDecimal' :
    [T] extends [Date] ? 'localDateTime' :
    [T] extends [TemporalPlainDate] ? 'plainDate' :
    [T] extends [TemporalPlainTime] ? 'plainTime' :
    [T] extends [TemporalPlainDateTime] ? 'plainDateTime' :
    [T] extends [TemporalPlainYearMonth] ? 'plainYearMonth' :
    [T] extends [TemporalPlainMonthDay] ? 'plainMonthDay' :
    [T] extends [TemporalDuration] ? 'duration' :
    [T] extends [TemporalInstant] ? 'instant' :
    [T] extends [TemporalZonedDateTime] ? 'zonedDateTime' :
    never

// Whether a value of the model is a nested object, whose properties are filtered one level deeper. Date, the Temporal
// values, a dnum and the scalars are leaves; any other terminal value object (RegExp, binary, …) or non-value object (arrays, Map/Set, …) is
// not filterable
type IsNestedModel<T> =
    [T] extends [boolean | bigint | number | string] ? false :
    [T] extends [TerminalValueObject | NonValueObject] ? false :
    [T] extends [object] ? true :
    false

// The definition of a model, level by level up to 5 levels, as a complex projection (no recursion): a nested object
// deeper than that has no filter
/**
 * The definition of a dynamic filter built from an interface of yours: `boolean` gives `'boolean'`, `number` `'int'`,
 * `bigint` `'bigint'`, `string` `'string'`, `Date` `'localDateTime'`, a `Dnum` `'dnumDecimal'`, a `ScaledBigInt<S>`
 * `ScaledBigIntType<S>`, a Temporal value its type, a union of literals an `EnumType`, a branded text or number a
 * `ComparableType`, and a nested object a nested definition, up to 5 levels. An array, a `Map`, a `Set` or a binary
 * value has no filter. To add fields: `DynamicCondition<DynamicDefinitionForModel<M> & { ... }>`
 */
export type DynamicDefinitionForModel<MODEL> = DynamicDefinitionForModel1<MODEL>
type DynamicDefinitionForModel1<MODEL> = {
    [K in keyof MODEL & string]-?: IsNestedModel<NonNullable<MODEL[K]>> extends true ? DynamicDefinitionForModel2<NonNullable<MODEL[K]>> : DynamicDefinitionLeafForModel<NonNullable<MODEL[K]>>
}
type DynamicDefinitionForModel2<MODEL> = {
    [K in keyof MODEL & string]-?: IsNestedModel<NonNullable<MODEL[K]>> extends true ? DynamicDefinitionForModel3<NonNullable<MODEL[K]>> : DynamicDefinitionLeafForModel<NonNullable<MODEL[K]>>
}
type DynamicDefinitionForModel3<MODEL> = {
    [K in keyof MODEL & string]-?: IsNestedModel<NonNullable<MODEL[K]>> extends true ? DynamicDefinitionForModel4<NonNullable<MODEL[K]>> : DynamicDefinitionLeafForModel<NonNullable<MODEL[K]>>
}
type DynamicDefinitionForModel4<MODEL> = {
    [K in keyof MODEL & string]-?: IsNestedModel<NonNullable<MODEL[K]>> extends true ? DynamicDefinitionForModel5<NonNullable<MODEL[K]>> : DynamicDefinitionLeafForModel<NonNullable<MODEL[K]>>
}
type DynamicDefinitionForModel5<MODEL> = {
    [K in keyof MODEL & string]-?: IsNestedModel<NonNullable<MODEL[K]>> extends true ? never : DynamicDefinitionLeafForModel<NonNullable<MODEL[K]>>
}

/**
 * The type of a dynamic filter from an interface of yours, so a signature doesn't mention the columns:
 * `DynamicCondition<DynamicDefinitionForModel<MODEL>, EXTENSION>`, received by
 * `dynamicConditionFor(fields).withValues(filter)`. `EXTENSION` is the type of the rules of your own
 */
export type DynamicConditionForModel<MODEL, EXTENSION extends DynamicConditionExtension = never> = DynamicCondition<DynamicDefinitionForModel<MODEL>, EXTENSION>
