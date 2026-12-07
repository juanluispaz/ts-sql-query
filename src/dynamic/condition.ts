import type {
    TemporalDuration,
    TemporalInstant,
    TemporalPlainDate,
    TemporalPlainDateTime,
    TemporalPlainMonthDay,
    TemporalPlainTime,
    TemporalPlainYearMonth,
    TemporalZonedDateTime,
} from '../vocabulary/temporalTypes.js'
import type { TerminalValueObject, NonValueObject } from '../vocabulary/objectTypes.js'
import type { Dnum } from '../typeSystem/decimals.js'
import type { ScaledBigInt, ScaledBigIntsType, ScaledBigIntType } from '../typeSystem/scaledBigInts.js'
import type { DynamicCondition, DynamicConditionExtension } from '../expressions/dynamicConditionUsingFilters.js'
import type { ComparableType } from '../typeSystem/comparable.js'
import type { EnumType } from '../typeSystem/enum.js'
import type { ExecutableSelectQueryLike } from '../typeSystem/valueSource.js'
import type { typeName } from '../vocabulary/marks.js'
import type { FilterOperationNamesOf } from '../typeSystem/filterOperations.js'

export type { DynamicCondition }

type ParameterOfOverloads<METHOD> = METHOD extends { (value: infer A1): unknown; (value: infer A2): unknown; (value: infer A3): unknown; (value: infer A4): unknown }
    ? A1 | A2 | A3 | A4
    : never

/**
 * The value a filter gives to an operation: without parameters, a boolean (true, the condition; false, its negation);
 * with one, what the method accepts that is not a value source (nor the data type, `this` in its class) nor a select
 */
type FilterValueOf<METHOD> = METHOD extends () => unknown
    ? boolean
    : Exclude<ParameterOfOverloads<METHOD>, { [typeName]: string } | ExecutableSelectQueryLike<any, any, any>>

/** The filter of a data type: an optional property for each operation it exposes, with the value its method takes */
export type FilterOf<TYPE> = {
    [K in FilterOperationNamesOf<TYPE>]?: FilterValueOf<K extends keyof TYPE ? TYPE[K] : never>
}

// A brand adds keys that the base type doesn't have, and a union of literals doesn't.
type IsBrandOf<T, BASE> = [Exclude<keyof T, keyof BASE>] extends [never] ? false : true

type DynamicDefinitionLeafForModel<T> = [T] extends [boolean]
    ? 'boolean'
    : // A ScaledBigInt of a scale is our data type of that scale; one of yours (a brand on it) can't be known from the
      // model, so it is the family, without its type name
      [T] extends [ScaledBigInt<infer SCALE extends number>]
      ? [ScaledBigInt<SCALE>] extends [T]
          ? ScaledBigIntType<SCALE>
          : ScaledBigIntsType<T, string>
      : [T] extends [bigint]
        ? 'bigint'
        : [T] extends [number]
          ? [number] extends [T]
              ? 'int'
              : IsBrandOf<T, number> extends true
                ? ComparableType<T, string>
                : EnumType<T, string>
          : [T] extends [string]
            ? [string] extends [T]
                ? 'string'
                : IsBrandOf<T, string> extends true
                  ? ComparableType<T, string>
                  : EnumType<T, string>
            : [T] extends [Dnum]
              ? 'dnumDecimal'
              : [T] extends [Date]
                ? 'localDateTime'
                : [T] extends [TemporalPlainDate]
                  ? 'plainDate'
                  : [T] extends [TemporalPlainTime]
                    ? 'plainTime'
                    : [T] extends [TemporalPlainDateTime]
                      ? 'plainDateTime'
                      : [T] extends [TemporalPlainYearMonth]
                        ? 'plainYearMonth'
                        : [T] extends [TemporalPlainMonthDay]
                          ? 'plainMonthDay'
                          : [T] extends [TemporalDuration]
                            ? 'duration'
                            : [T] extends [TemporalInstant]
                              ? 'instant'
                              : [T] extends [TemporalZonedDateTime]
                                ? 'zonedDateTime'
                                : never

// Whether a value of the model is a nested object, whose properties are filtered one level deeper. Date, the Temporal
// values, a dnum and the scalars are leaves; any other terminal value object (RegExp, binary, …) or non-value object (arrays, Map/Set, …) is
// not filterable
type IsNestedModel<T> = [T] extends [boolean | bigint | number | string]
    ? false
    : [T] extends [TerminalValueObject | NonValueObject]
      ? false
      : [T] extends [object]
        ? true
        : false

/**
 * The definition of a dynamic filter built from an interface of yours: `boolean` gives `'boolean'`, `number` `'int'`,
 * `bigint` `'bigint'`, `string` `'string'`, `Date` `'localDateTime'`, a `Dnum` `'dnumDecimal'`, a `ScaledBigInt<S>`
 * `ScaledBigIntType<S>`, a Temporal value its type, a union of literals an `EnumType`, a branded text or number a
 * `ComparableType`, and a nested object a nested definition, up to 5 levels. An array, a `Map`, a `Set` or a binary
 * value has no filter. To add fields: `DynamicCondition<DynamicDefinitionForModel<M> & { ... }>`
 */
export type DynamicDefinitionForModel<MODEL> = DynamicDefinitionForModel1<MODEL>
type DynamicDefinitionForModel1<MODEL> = {
    [K in keyof MODEL & string]-?: IsNestedModel<NonNullable<MODEL[K]>> extends true
        ? DynamicDefinitionForModel2<NonNullable<MODEL[K]>>
        : DynamicDefinitionLeafForModel<NonNullable<MODEL[K]>>
}
type DynamicDefinitionForModel2<MODEL> = {
    [K in keyof MODEL & string]-?: IsNestedModel<NonNullable<MODEL[K]>> extends true
        ? DynamicDefinitionForModel3<NonNullable<MODEL[K]>>
        : DynamicDefinitionLeafForModel<NonNullable<MODEL[K]>>
}
type DynamicDefinitionForModel3<MODEL> = {
    [K in keyof MODEL & string]-?: IsNestedModel<NonNullable<MODEL[K]>> extends true
        ? DynamicDefinitionForModel4<NonNullable<MODEL[K]>>
        : DynamicDefinitionLeafForModel<NonNullable<MODEL[K]>>
}
type DynamicDefinitionForModel4<MODEL> = {
    [K in keyof MODEL & string]-?: IsNestedModel<NonNullable<MODEL[K]>> extends true
        ? DynamicDefinitionForModel5<NonNullable<MODEL[K]>>
        : DynamicDefinitionLeafForModel<NonNullable<MODEL[K]>>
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
