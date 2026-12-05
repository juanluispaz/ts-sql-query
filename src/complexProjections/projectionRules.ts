import type { RequiredKeys } from '../utils/objectUtils.js'
import type { HasSource } from '../utils/ITableOrView.js'
import type { ProjectedColumnsOf } from './columnGroups.js'
import type { NAnyLeftJoin, NNoTableOrViewRequiredFrom } from '../utils/sourceName.js'
import type { OptionalType, ValueSourceOf, TypedValueSource } from '../typeSystem/valueSource.js'

// See README.md, "The projection rules" and "The run-time twins"

/*
 * Probably -? and | undefined is not required anymore (except in InnerTables), leaving as fallback
 */

export type ContainsRequiredInOptionalObject<TYPE> = FalseWhenNever<
    { [K in RequiredKeys<TYPE>]-?: 
        TYPE[K] extends TypedValueSource<any, any, infer OPTIONAL_TYPE> | undefined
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
            ) : SOURCE extends NNoTableOrViewRequiredFrom<SOURCE>
                ? never
                : false
        : never
    }[RequiredKeys<TYPE>]>

export type ContainsRequired<TYPE> = FalseWhenNever<
    { [K in RequiredKeys<TYPE>]-?:
        TYPE[K] extends TypedValueSource<any, any, infer OPTIONAL_TYPE> | undefined
        ? IsRequired<OPTIONAL_TYPE>
        : NonNullable<TYPE[K]> extends HasSource<any> ? ContainsRequiredOfTable<ProjectedColumnsOf<NonNullable<TYPE[K]>>>
        : ContainsRequiredInOptionalObject<NonNullable<TYPE[K]>> extends true ? never
        : AllFromSameLeftJoinWithOriginallyRequired<NonNullable<TYPE[K]>> extends true ? never
        : ContainsRequired2<NonNullable<TYPE[K]>> extends true ? true
        : never
    }[RequiredKeys<TYPE>]>

type ContainsRequired2<TYPE> = FalseWhenNever<
    { [K in RequiredKeys<TYPE>]-?:
        TYPE[K] extends TypedValueSource<any, any, infer OPTIONAL_TYPE> | undefined
        ? IsRequired<OPTIONAL_TYPE>
        : NonNullable<TYPE[K]> extends HasSource<any> ? ContainsRequiredOfTable<ProjectedColumnsOf<NonNullable<TYPE[K]>>>
        : ContainsRequiredInOptionalObject<NonNullable<TYPE[K]>> extends true ? never
        : AllFromSameLeftJoinWithOriginallyRequired<NonNullable<TYPE[K]>> extends true ? never
        : ContainsRequired3<NonNullable<TYPE[K]>> extends true ? true
        : never
    }[RequiredKeys<TYPE>]>

type ContainsRequired3<TYPE> = FalseWhenNever<
    { [K in RequiredKeys<TYPE>]-?:
        TYPE[K] extends TypedValueSource<any, any, infer OPTIONAL_TYPE> | undefined
        ? IsRequired<OPTIONAL_TYPE>
        : NonNullable<TYPE[K]> extends HasSource<any> ? ContainsRequiredOfTable<ProjectedColumnsOf<NonNullable<TYPE[K]>>>
        : ContainsRequiredInOptionalObject<NonNullable<TYPE[K]>> extends true ? never
        : AllFromSameLeftJoinWithOriginallyRequired<NonNullable<TYPE[K]>> extends true ? never
        : ContainsRequired4<NonNullable<TYPE[K]>> extends true ? true
        : never
    }[RequiredKeys<TYPE>]>

type ContainsRequired4<TYPE> = FalseWhenNever<
    { [K in RequiredKeys<TYPE>]-?:
        TYPE[K] extends TypedValueSource<any, any, infer OPTIONAL_TYPE> | undefined
        ? IsRequired<OPTIONAL_TYPE>
        : NonNullable<TYPE[K]> extends HasSource<any> ? ContainsRequiredOfTable<ProjectedColumnsOf<NonNullable<TYPE[K]>>>
        : ContainsRequiredInOptionalObject<NonNullable<TYPE[K]>> extends true ? never
        : AllFromSameLeftJoinWithOriginallyRequired<NonNullable<TYPE[K]>> extends true ? never
        : ContainsRequired5<NonNullable<TYPE[K]>> extends true ? true
        : never
    }[RequiredKeys<TYPE>]>

type ContainsRequired5<TYPE> = FalseWhenNever<
    { [K in RequiredKeys<TYPE>]-?:
        TYPE[K] extends TypedValueSource<any, any, infer OPTIONAL_TYPE> | undefined
        ? IsRequired<OPTIONAL_TYPE>
        : NonNullable<TYPE[K]> extends HasSource<any> ? ContainsRequiredOfTable<ProjectedColumnsOf<NonNullable<TYPE[K]>>>
        : ContainsRequiredInOptionalObject<NonNullable<TYPE[K]>> extends true ? never
        : AllFromSameLeftJoinWithOriginallyRequired<NonNullable<TYPE[K]>> extends true ? never
        : true
    }[RequiredKeys<TYPE>]>

// A table placed whole: its columns and groups, with levels of their own (ProjectedColumnsOf)
type ContainsRequiredOfTable<TYPE> =
    ContainsRequiredInOptionalObject<TYPE> extends true ? never
    : AllFromSameLeftJoinWithOriginallyRequired<TYPE> extends true ? never
    : ContainsRequiredTable1<TYPE> extends true ? true
    : never

type ContainsRequiredTable1<TYPE> = FalseWhenNever<
    { [K in RequiredKeys<TYPE>]-?:
        TYPE[K] extends TypedValueSource<any, any, infer OPTIONAL_TYPE> | undefined
        ? IsRequired<OPTIONAL_TYPE>
        : ContainsRequiredInOptionalObject<NonNullable<TYPE[K]>> extends true ? never
        : AllFromSameLeftJoinWithOriginallyRequired<NonNullable<TYPE[K]>> extends true ? never
        : ContainsRequiredTable2<NonNullable<TYPE[K]>> extends true ? true
        : never
    }[RequiredKeys<TYPE>]>

type ContainsRequiredTable2<TYPE> = FalseWhenNever<
    { [K in RequiredKeys<TYPE>]-?:
        TYPE[K] extends TypedValueSource<any, any, infer OPTIONAL_TYPE> | undefined
        ? IsRequired<OPTIONAL_TYPE>
        : ContainsRequiredInOptionalObject<NonNullable<TYPE[K]>> extends true ? never
        : AllFromSameLeftJoinWithOriginallyRequired<NonNullable<TYPE[K]>> extends true ? never
        : ContainsRequiredTable3<NonNullable<TYPE[K]>> extends true ? true
        : never
    }[RequiredKeys<TYPE>]>

type ContainsRequiredTable3<TYPE> = FalseWhenNever<
    { [K in RequiredKeys<TYPE>]-?:
        TYPE[K] extends TypedValueSource<any, any, infer OPTIONAL_TYPE> | undefined
        ? IsRequired<OPTIONAL_TYPE>
        : ContainsRequiredInOptionalObject<NonNullable<TYPE[K]>> extends true ? never
        : AllFromSameLeftJoinWithOriginallyRequired<NonNullable<TYPE[K]>> extends true ? never
        : ContainsRequiredTable4<NonNullable<TYPE[K]>> extends true ? true
        : never
    }[RequiredKeys<TYPE>]>

type ContainsRequiredTable4<TYPE> = FalseWhenNever<
    { [K in RequiredKeys<TYPE>]-?:
        TYPE[K] extends TypedValueSource<any, any, infer OPTIONAL_TYPE> | undefined
        ? IsRequired<OPTIONAL_TYPE>
        : ContainsRequiredInOptionalObject<NonNullable<TYPE[K]>> extends true ? never
        : AllFromSameLeftJoinWithOriginallyRequired<NonNullable<TYPE[K]>> extends true ? never
        : ContainsRequiredTable5<NonNullable<TYPE[K]>> extends true ? true
        : never
    }[RequiredKeys<TYPE>]>

type ContainsRequiredTable5<TYPE> = FalseWhenNever<
    { [K in RequiredKeys<TYPE>]-?:
        TYPE[K] extends TypedValueSource<any, any, infer OPTIONAL_TYPE> | undefined
        ? IsRequired<OPTIONAL_TYPE>
        : ContainsRequiredInOptionalObject<NonNullable<TYPE[K]>> extends true ? never
        : AllFromSameLeftJoinWithOriginallyRequired<NonNullable<TYPE[K]>> extends true ? never
        : true
    }[RequiredKeys<TYPE>]>

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

type InnerTables<TYPE> = ({ [K in RequiredKeys<TYPE>]-?: TYPE[K] extends ValueSourceOf<infer SOURCE> | undefined ? SOURCE : never})[RequiredKeys<TYPE>]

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