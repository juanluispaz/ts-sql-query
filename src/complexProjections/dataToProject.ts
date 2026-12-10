import type { AnyForUseInLeftJoin, AnyTableOrView, ForUseInLeftJoin, TableOrViewLike } from '../tables/TableOrViewLike.js'
import type { UsableKeyOf } from '../vocabulary/objectTypes.js'
import type { NIsConstant, NSource } from '../vocabulary/sourceName.js'
import type { source } from '../vocabulary/marks.js'
import type { AnyValueSource, ValueSourceOf } from '../typeSystem/valueSource.js'

// [source]?: SOURCE improves the error messages of TypeScript
export type DataToProject<SOURCE extends NSource> = DataToProject1<SOURCE> | TableOrViewLike<SOURCE> | ForUseInLeftJoin<SOURCE>

type DataToProject1<SOURCE extends NSource> = {
    [P: string]: ValueSourceOf<SOURCE> | DataToProject2<SOURCE> | TableOrViewLike<SOURCE> | ForUseInLeftJoin<SOURCE>
    [source]?: SOURCE
}

type DataToProject2<SOURCE extends NSource> = {
    [P: string]: ValueSourceOf<SOURCE> | DataToProject3<SOURCE> | TableOrViewLike<SOURCE> | ForUseInLeftJoin<SOURCE>
    [source]?: SOURCE
}

type DataToProject3<SOURCE extends NSource> = {
    [P: string]: ValueSourceOf<SOURCE> | DataToProject4<SOURCE> | TableOrViewLike<SOURCE> | ForUseInLeftJoin<SOURCE>
    [source]?: SOURCE
}

type DataToProject4<SOURCE extends NSource> = {
    [P: string]: ValueSourceOf<SOURCE> | DataToProject5<SOURCE> | TableOrViewLike<SOURCE> | ForUseInLeftJoin<SOURCE>
    [source]?: SOURCE
}

type DataToProject5<SOURCE extends NSource> = {
    [P: string]: ValueSourceOf<SOURCE>
    [source]?: SOURCE
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type DataToProjectOfAny = DataToProjectOfAny1 | AnyTableOrView | AnyForUseInLeftJoin

type DataToProjectOfAny1 = {
    [P: string]: AnyValueSource | DataToProjectOfAny2 | AnyTableOrView | AnyForUseInLeftJoin
}

type DataToProjectOfAny2 = {
    [P: string]: AnyValueSource | DataToProjectOfAny3 | AnyTableOrView | AnyForUseInLeftJoin
}

type DataToProjectOfAny3 = {
    [P: string]: AnyValueSource | DataToProjectOfAny4 | AnyTableOrView | AnyForUseInLeftJoin
}

type DataToProjectOfAny4 = {
    [P: string]: AnyValueSource | DataToProjectOfAny5 | AnyTableOrView | AnyForUseInLeftJoin
}

type DataToProjectOfAny5 = {
    [P: string]: AnyValueSource
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type DataToProjectOf<T> = {
    [P: string]: T | DataToProjectOf2<T>
}

type DataToProjectOf2<T> = {
    [P: string]: T | DataToProjectOf3<T>
}

type DataToProjectOf3<T> = {
    [P: string]: T | DataToProjectOf4<T>
}

type DataToProjectOf4<T> = {
    [P: string]: T | DataToProjectOf5<T>
}

type DataToProjectOf5<T> = {
    [P: string]: T
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type GetDataToProjectSource<TYPE> = ({
    [KEY in UsableKeyOf<TYPE>]-?: TYPE[KEY] extends ValueSourceOf<infer SOURCE> ? SOURCE : GetDataToProjectSource2<TYPE[KEY]>
})[UsableKeyOf<TYPE>]

type GetDataToProjectSource2<TYPE> = ({
    [KEY in UsableKeyOf<TYPE>]-?: TYPE[KEY] extends ValueSourceOf<infer SOURCE> ? SOURCE : GetDataToProjectSource3<TYPE[KEY]>
})[UsableKeyOf<TYPE>]

type GetDataToProjectSource3<TYPE> = ({
    [KEY in UsableKeyOf<TYPE>]-?: TYPE[KEY] extends ValueSourceOf<infer SOURCE> ? SOURCE : GetDataToProjectSource4<TYPE[KEY]>
})[UsableKeyOf<TYPE>]

type GetDataToProjectSource4<TYPE> = ({
    [KEY in UsableKeyOf<TYPE>]-?: TYPE[KEY] extends ValueSourceOf<infer SOURCE> ? SOURCE : GetDataToProjectSource5<TYPE[KEY]>
})[UsableKeyOf<TYPE>]

type GetDataToProjectSource5<TYPE> = ({
    [KEY in UsableKeyOf<TYPE>]-?: TYPE[KEY] extends ValueSourceOf<infer SOURCE> ? SOURCE : never
})[UsableKeyOf<TYPE>]

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/** The names of the columns of a select that a group by can refer to: the required ones that are not an aggregate nor a constant */
export type NonAggregatedColumnNames<T> = 
    T extends AnyValueSource ? (IsNotAGroupByTerm<T> extends true ? never : 'result')
    : unknown extends T // this is the case when the arguments are of type any
    ? never : NonAggregatedColumnNames1<T, ''>

// An aggregate, or a constant: its value is the same in every row, and a group by of it adds nothing
type IsNotAGroupByTerm<T> = NonNullable<T> extends ValueSourceOf<infer SOURCE> ? ([Extract<SOURCE, `${string}aggregate/`>] extends [never] ? NIsConstant<SOURCE> : true) : false

type NonAggregatedColumnNames1<T, PREFIX extends string> = { [K in UsableKeyOf<T>]-?: 
    K extends string 
    ?
        T[K] extends AnyValueSource | undefined
        ? ({} extends Pick<T, K> ? never : IsNotAGroupByTerm<T[K]> extends true ? never : `${PREFIX}${K}`) 
        : NonAggregatedColumnNames2<T[K], `${PREFIX}${K}.`>
    : never
}[UsableKeyOf<T>]

type NonAggregatedColumnNames2<T, PREFIX extends string> = { [K in UsableKeyOf<T>]-?: 
    K extends string 
    ?
        T[K] extends AnyValueSource | undefined
        ? ({} extends Pick<T, K> ? never : IsNotAGroupByTerm<T[K]> extends true ? never : `${PREFIX}${K}`) 
        : NonAggregatedColumnNames3<T[K], `${PREFIX}${K}.`>
    : never
}[UsableKeyOf<T>]

type NonAggregatedColumnNames3<T, PREFIX extends string> = { [K in UsableKeyOf<T>]-?: 
    K extends string 
    ?
        T[K] extends AnyValueSource | undefined
        ? ({} extends Pick<T, K> ? never : IsNotAGroupByTerm<T[K]> extends true ? never : `${PREFIX}${K}`) 
        : NonAggregatedColumnNames4<T[K], `${PREFIX}${K}.`>
    : never
}[UsableKeyOf<T>]

type NonAggregatedColumnNames4<T, PREFIX extends string> = { [K in UsableKeyOf<T>]-?: 
    K extends string 
    ?
        T[K] extends AnyValueSource | undefined
        ? ({} extends Pick<T, K> ? never : IsNotAGroupByTerm<T[K]> extends true ? never : `${PREFIX}${K}`) 
        : NonAggregatedColumnNames5<T[K], `${PREFIX}${K}.`>
    : never
}[UsableKeyOf<T>]

type NonAggregatedColumnNames5<T, PREFIX extends string> = { [K in UsableKeyOf<T>]-?: 
    K extends string 
    ?
        T[K] extends AnyValueSource | undefined
        ? ({} extends Pick<T, K> ? never : IsNotAGroupByTerm<T[K]> extends true ? never : `${PREFIX}${K}`) 
        : never
    : never
}[UsableKeyOf<T>]

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type RequiredColumnNames<T> = 
    T extends AnyValueSource ? 'result' 
    : unknown extends T // this is the case when the arguments are of type any
    ? never : RequiredColumnNames1<T>

type RequiredColumnNames1<T> = { [K in UsableKeyOf<T>]-?: 
    K extends string 
    ?
        T[K] extends AnyValueSource | undefined
        ? ({} extends Pick<T, K> ? never : `${K}`) 
        : RequiredColumnNames2<T[K], `${K}.`>
    : never
}[UsableKeyOf<T>]

type RequiredColumnNames2<T, PREFIX extends string> = { [K in UsableKeyOf<T>]-?: 
    K extends string 
    ?
        T[K] extends AnyValueSource | undefined
        ? ({} extends Pick<T, K> ? never : `${PREFIX}${K}`) 
        : RequiredColumnNames3<T[K], `${PREFIX}${K}.`>
    : never
}[UsableKeyOf<T>]

type RequiredColumnNames3<T, PREFIX extends string> = { [K in UsableKeyOf<T>]-?: 
    K extends string 
    ?
        T[K] extends AnyValueSource | undefined
        ? ({} extends Pick<T, K> ? never : `${PREFIX}${K}`) 
        : RequiredColumnNames4<T[K], `${PREFIX}${K}.`>
    : never
}[UsableKeyOf<T>]

type RequiredColumnNames4<T, PREFIX extends string> = { [K in UsableKeyOf<T>]-?: 
    K extends string 
    ?
        T[K] extends AnyValueSource | undefined
        ? ({} extends Pick<T, K> ? never : `${PREFIX}${K}`) 
        : RequiredColumnNames5<T[K], `${PREFIX}${K}.`>
    : never
}[UsableKeyOf<T>]

type RequiredColumnNames5<T, PREFIX extends string> = { [K in UsableKeyOf<T>]-?: 
    K extends string 
    ?
        T[K] extends AnyValueSource | undefined
        ? ({} extends Pick<T, K> ? never : `${PREFIX}${K}`) 
        : never
    : never
}[UsableKeyOf<T>]
