import type { RequiredKeys } from '../vocabulary/objectTypes.js'
import type { NAggregateFrom, NAnyLeftJoin, NNoTableOrViewRequiredFrom } from '../vocabulary/sourceName.js'
import type { OptionalType, ValueSourceOf, TypedValueSource, ValueSourceOfOptionality } from '../typeSystem/valueSource.js'

// See README.md, "The projection rules" and "The run-time twins"

// The `-?` and the `| undefined` of each rule are needed: see README.md, "The projection rules"

export type ContainsRequiredInOptionalObject<TYPE> = FalseWhenNever<
    { [K in RequiredKeys<TYPE>]-?: 
        TYPE[K] extends ValueSourceOfOptionality<infer OPTIONAL_TYPE> | undefined
        ? IsRequiredInOptionalObject<OPTIONAL_TYPE>
        : never
    }[RequiredKeys<TYPE>]>

export type AllFromSameLeftJoinWithOriginallyRequired<TYPE> = FalseWhenNever<
    { [K in RequiredKeys<TYPE>]-?: 
        TYPE[K] extends TypedValueSource<infer SOURCE, any, infer OPTIONAL_TYPE> | undefined
        ? SOURCE extends NAnyLeftJoin
            ? (
                InnerTables<TYPE> | NNoTableOrViewRequiredFrom<SOURCE> extends SOURCE | NNoTableOrViewRequiredFrom<SOURCE>
                ? IsOriginallyRequired<OPTIONAL_TYPE>
                : false
            ) : SOURCE extends NNoTableOrViewRequiredFrom<SOURCE> | NAggregateFrom<SOURCE>
                ? never
                : false
        : never
    }[RequiredKeys<TYPE>]>

export type ContainsRequired<TYPE> = FalseWhenNever<
    { [K in RequiredKeys<TYPE>]-?:
        TYPE[K] extends ValueSourceOfOptionality<infer OPTIONAL_TYPE> | undefined
        ? IsRequired<OPTIONAL_TYPE>
        : ContainsRequiredInOptionalObject<NonNullable<TYPE[K]>> extends true ? never
        : AllFromSameLeftJoinWithOriginallyRequired<NonNullable<TYPE[K]>> extends true ? never
        : ContainsRequired2<NonNullable<TYPE[K]>> extends true ? true
        : never
    }[RequiredKeys<TYPE>]>

type ContainsRequired2<TYPE> = FalseWhenNever<
    { [K in RequiredKeys<TYPE>]-?:
        TYPE[K] extends ValueSourceOfOptionality<infer OPTIONAL_TYPE> | undefined
        ? IsRequired<OPTIONAL_TYPE>
        : ContainsRequiredInOptionalObject<NonNullable<TYPE[K]>> extends true ? never
        : AllFromSameLeftJoinWithOriginallyRequired<NonNullable<TYPE[K]>> extends true ? never
        : ContainsRequired3<NonNullable<TYPE[K]>> extends true ? true
        : never
    }[RequiredKeys<TYPE>]>

type ContainsRequired3<TYPE> = FalseWhenNever<
    { [K in RequiredKeys<TYPE>]-?:
        TYPE[K] extends ValueSourceOfOptionality<infer OPTIONAL_TYPE> | undefined
        ? IsRequired<OPTIONAL_TYPE>
        : ContainsRequiredInOptionalObject<NonNullable<TYPE[K]>> extends true ? never
        : AllFromSameLeftJoinWithOriginallyRequired<NonNullable<TYPE[K]>> extends true ? never
        : ContainsRequired4<NonNullable<TYPE[K]>> extends true ? true
        : never
    }[RequiredKeys<TYPE>]>

type ContainsRequired4<TYPE> = FalseWhenNever<
    { [K in RequiredKeys<TYPE>]-?:
        TYPE[K] extends ValueSourceOfOptionality<infer OPTIONAL_TYPE> | undefined
        ? IsRequired<OPTIONAL_TYPE>
        : ContainsRequiredInOptionalObject<NonNullable<TYPE[K]>> extends true ? never
        : AllFromSameLeftJoinWithOriginallyRequired<NonNullable<TYPE[K]>> extends true ? never
        : ContainsRequired5<NonNullable<TYPE[K]>> extends true ? true
        : never
    }[RequiredKeys<TYPE>]>

type ContainsRequired5<TYPE> = FalseWhenNever<
    { [K in RequiredKeys<TYPE>]-?:
        TYPE[K] extends ValueSourceOfOptionality<infer OPTIONAL_TYPE> | undefined
        ? IsRequired<OPTIONAL_TYPE>
        : ContainsRequiredInOptionalObject<NonNullable<TYPE[K]>> extends true ? never
        : AllFromSameLeftJoinWithOriginallyRequired<NonNullable<TYPE[K]>> extends true ? never
        : true
    }[RequiredKeys<TYPE>]>

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

type InnerTables<TYPE> = ({ [K in RequiredKeys<TYPE>]-?: TYPE[K] extends ValueSourceOf<infer SOURCE> | undefined ? Exclude<SOURCE, NAggregateFrom<SOURCE>> : never})[RequiredKeys<TYPE>]

type IsRequiredInOptionalObject<OPTIONAL_TYPE extends OptionalType> =
    'any' extends OPTIONAL_TYPE ? never :
    'requiredInOptionalObject' extends OPTIONAL_TYPE ? true :
    never

type IsOriginallyRequired<OPTIONAL_TYPE extends OptionalType> =
    'any' extends OPTIONAL_TYPE ? never :
    'originallyRequired' extends OPTIONAL_TYPE ? true :
    never

type IsRequired<OPTIONAL_TYPE extends OptionalType> =
    'any' extends OPTIONAL_TYPE ? never :
    'required' extends OPTIONAL_TYPE ? true :
    never

type FalseWhenNever<T> = [T] extends [never] ? false : T