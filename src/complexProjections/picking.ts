import type { Expand, RequiredKeys, UsableKeyOf } from '../vocabulary/objectTypes.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'

type ExtractFirstPropertyInPath<PATH extends string> = PATH extends `${infer FIRST}.${string}` ? FIRST : never
type UnprefixPath<NAME extends string, PREFIX extends string> = NAME extends `${PREFIX}.${infer R}` ? R : never

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type PickablePaths<TYPE> =
    undefined extends TYPE
    ? never
    : TYPE extends AnyValueSource
    ? ''
    : { [KEY in RequiredKeys<TYPE>] : PickablePaths2<TYPE[KEY], `${KEY}`> }[RequiredKeys<TYPE>]

type PickablePaths2<TYPE, PREFIX extends string> =
    undefined extends TYPE
    ? never
    : TYPE extends AnyValueSource
    ? `${PREFIX}`
    : { [KEY in RequiredKeys<TYPE>] : PickablePaths3<TYPE[KEY], `${PREFIX}.${KEY}`> }[RequiredKeys<TYPE>] | `${PREFIX}`

type PickablePaths3<TYPE, PREFIX extends string> =
    undefined extends TYPE
    ? never
    : TYPE extends AnyValueSource
    ? `${PREFIX}`
    : { [KEY in RequiredKeys<TYPE>] : PickablePaths4<TYPE[KEY], `${PREFIX}.${KEY}`> }[RequiredKeys<TYPE>] | `${PREFIX}`

type PickablePaths4<TYPE, PREFIX extends string> =
    undefined extends TYPE
    ? never
    : TYPE extends AnyValueSource
    ? `${PREFIX}`
    : { [KEY in RequiredKeys<TYPE>] : PickablePaths5<TYPE[KEY], `${PREFIX}.${KEY}`> }[RequiredKeys<TYPE>] | `${PREFIX}`

type PickablePaths5<TYPE, PREFIX extends string> =
    undefined extends TYPE
    ? never
    : TYPE extends AnyValueSource
    ? `${PREFIX}`
    : { [KEY in RequiredKeys<TYPE>] : undefined extends TYPE[KEY] ? never : TYPE[KEY] extends AnyValueSource ? `${PREFIX}.${KEY}` : never }[RequiredKeys<TYPE>] | `${PREFIX}`
    
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type PickingAsBooleanObjectMap<TYPE, EXCLUDE extends string> =
    undefined extends TYPE
    ? never
    : TYPE extends AnyValueSource
    ? boolean
    : Expand<{ [KEY in Exclude<RequiredKeys<TYPE>, EXCLUDE>]? : PickingAsBooleanObjectMap2<TYPE[KEY], UnprefixPath<EXCLUDE, KEY>> }>

type PickingAsBooleanObjectMap2<TYPE, EXCLUDE extends string> =
    undefined extends TYPE
    ? never
    : TYPE extends AnyValueSource
    ? boolean
    : boolean | Expand<{ [KEY in Exclude<RequiredKeys<TYPE>, EXCLUDE>]? : PickingAsBooleanObjectMap3<TYPE[KEY], UnprefixPath<EXCLUDE, KEY>> }>

type PickingAsBooleanObjectMap3<TYPE, EXCLUDE extends string> =
    undefined extends TYPE
    ? never
    : TYPE extends AnyValueSource
    ? boolean
    : boolean | Expand<{ [KEY in Exclude<RequiredKeys<TYPE>, EXCLUDE>]? : PickingAsBooleanObjectMap4<TYPE[KEY], UnprefixPath<EXCLUDE, KEY>> }>

type PickingAsBooleanObjectMap4<TYPE, EXCLUDE extends string> =
    undefined extends TYPE
    ? never
    : TYPE extends AnyValueSource
    ? boolean
    : boolean | Expand<{ [KEY in Exclude<RequiredKeys<TYPE>, EXCLUDE>]? : PickingAsBooleanObjectMap5<TYPE[KEY], UnprefixPath<EXCLUDE, KEY>> }>

type PickingAsBooleanObjectMap5<TYPE, EXCLUDE extends string> =
    undefined extends TYPE
    ? never
    : TYPE extends AnyValueSource
    ? boolean
    : boolean | Expand<{ [KEY in Exclude<RequiredKeys<TYPE>, EXCLUDE>]? : undefined extends TYPE[KEY] ? never : TYPE[KEY] extends AnyValueSource ? boolean : never }>

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type PickWithOthersAsOptionals<TYPE, MANDATORY extends string> = PickWithOthersAsOptionals1<TYPE, MANDATORY, false>

type PickWithOthersAsOptionals1<TYPE, MANDATORY_AT_LEVEL extends string, MANDATORY_PARENT> = Expand<{ 
        [K in MandatoryValuesKeysForPickResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]: TYPE[K] 
    } & {
        [K in MandatoryNonValueKeysForResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]: 
            PickWithOthersAsOptionals2<TYPE[K], UnprefixPath<MANDATORY_AT_LEVEL, K>, InMandatory<K, MANDATORY_AT_LEVEL, MANDATORY_PARENT>>
    } & {
        [K in OptionalValueKeysForPickResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]?: TYPE[K]
    } & {
        [K in OptionalNonValueKeysForResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]?: 
            PickWithOthersAsOptionals2<TYPE[K], UnprefixPath<MANDATORY_AT_LEVEL, K>, InMandatory<K, MANDATORY_AT_LEVEL, MANDATORY_PARENT>>
    }
>

type PickWithOthersAsOptionals2<TYPE, MANDATORY_AT_LEVEL extends string, MANDATORY_PARENT> = Expand<{ 
        [K in MandatoryValuesKeysForPickResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]: TYPE[K] 
    } & {
        [K in MandatoryNonValueKeysForResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]: 
            PickWithOthersAsOptionals3<TYPE[K], UnprefixPath<MANDATORY_AT_LEVEL, K>, InMandatory<K, MANDATORY_AT_LEVEL, MANDATORY_PARENT>>
    } & {
        [K in OptionalValueKeysForPickResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]?: TYPE[K]
    } & {
        [K in OptionalNonValueKeysForResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]?: 
            PickWithOthersAsOptionals3<TYPE[K], UnprefixPath<MANDATORY_AT_LEVEL, K>, InMandatory<K, MANDATORY_AT_LEVEL, MANDATORY_PARENT>>
    }
>

type PickWithOthersAsOptionals3<TYPE, MANDATORY_AT_LEVEL extends string, MANDATORY_PARENT> = Expand<{ 
        [K in MandatoryValuesKeysForPickResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]: TYPE[K] 
    } & {
        [K in MandatoryNonValueKeysForResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]: 
            PickWithOthersAsOptionals4<TYPE[K], UnprefixPath<MANDATORY_AT_LEVEL, K>, InMandatory<K, MANDATORY_AT_LEVEL, MANDATORY_PARENT>>
    } & {
        [K in OptionalValueKeysForPickResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]?: TYPE[K]
    } & {
        [K in OptionalNonValueKeysForResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]?: 
            PickWithOthersAsOptionals4<TYPE[K], UnprefixPath<MANDATORY_AT_LEVEL, K>, InMandatory<K, MANDATORY_AT_LEVEL, MANDATORY_PARENT>>
    }
>

type PickWithOthersAsOptionals4<TYPE, MANDATORY_AT_LEVEL extends string, MANDATORY_PARENT> = Expand<{ 
        [K in MandatoryValuesKeysForPickResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]: TYPE[K] 
    } & {
        [K in MandatoryNonValueKeysForResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]: 
            PickWithOthersAsOptionals5<TYPE[K], UnprefixPath<MANDATORY_AT_LEVEL, K>, InMandatory<K, MANDATORY_AT_LEVEL, MANDATORY_PARENT>>
    } & {
        [K in OptionalValueKeysForPickResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]?: TYPE[K]
    } & {
        [K in OptionalNonValueKeysForResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]?: 
            PickWithOthersAsOptionals5<TYPE[K], UnprefixPath<MANDATORY_AT_LEVEL, K>, InMandatory<K, MANDATORY_AT_LEVEL, MANDATORY_PARENT>>
    }
>

type PickWithOthersAsOptionals5<TYPE, MANDATORY_AT_LEVEL extends string, MANDATORY_PARENT> = Expand<{ 
        [K in MandatoryValuesKeysForPickResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]: TYPE[K] 
    } & {
        [K in MandatoryNonValueKeysForResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]: TYPE[K]
    } & {
        [K in OptionalValueKeysForPickResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]?: TYPE[K]
    } & {
        [K in OptionalNonValueKeysForResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]?: TYPE[K]
    }
>

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type PickMandatoryOnly<TYPE, MANDATORY extends string> = PickMandatoryOnly1<TYPE, MANDATORY, false>

type PickMandatoryOnly1<TYPE, MANDATORY_AT_LEVEL extends string, MANDATORY_PARENT> = Expand<{ 
        [K in MandatoryValuesKeysForPickResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]: TYPE[K] 
    } & {
        [K in MandatoryNonValueKeysForResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]: 
            PickMandatoryOnly2<TYPE[K], UnprefixPath<MANDATORY_AT_LEVEL, K>, InMandatory<K, MANDATORY_AT_LEVEL, MANDATORY_PARENT>>
    }
>

type PickMandatoryOnly2<TYPE, MANDATORY_AT_LEVEL extends string, MANDATORY_PARENT> = Expand<{ 
        [K in MandatoryValuesKeysForPickResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]: TYPE[K] 
    } & {
        [K in MandatoryNonValueKeysForResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]: 
            PickMandatoryOnly3<TYPE[K], UnprefixPath<MANDATORY_AT_LEVEL, K>, InMandatory<K, MANDATORY_AT_LEVEL, MANDATORY_PARENT>>
    }
>

type PickMandatoryOnly3<TYPE, MANDATORY_AT_LEVEL extends string, MANDATORY_PARENT> = Expand<{ 
        [K in MandatoryValuesKeysForPickResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]: TYPE[K] 
    } & {
        [K in MandatoryNonValueKeysForResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]: 
            PickMandatoryOnly4<TYPE[K], UnprefixPath<MANDATORY_AT_LEVEL, K>, InMandatory<K, MANDATORY_AT_LEVEL, MANDATORY_PARENT>>
    }
>

type PickMandatoryOnly4<TYPE, MANDATORY_AT_LEVEL extends string, MANDATORY_PARENT> = Expand<{ 
        [K in MandatoryValuesKeysForPickResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]: TYPE[K] 
    } & {
        [K in MandatoryNonValueKeysForResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]: 
            PickMandatoryOnly5<TYPE[K], UnprefixPath<MANDATORY_AT_LEVEL, K>, InMandatory<K, MANDATORY_AT_LEVEL, MANDATORY_PARENT>>
    }
>

type PickMandatoryOnly5<TYPE, MANDATORY_AT_LEVEL extends string, MANDATORY_PARENT> = Expand<{ 
        [K in MandatoryValuesKeysForPickResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]: TYPE[K] 
    } & {
        [K in MandatoryNonValueKeysForResult<TYPE, MANDATORY_AT_LEVEL, MANDATORY_PARENT>]: TYPE[K]
    }
>

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

type MandatoryValuesKeysForPickResult<TYPE, MANDATORY extends string, MANDATORY_PARENT> =
    { [K in UsableKeyOf<TYPE>]-?: 
        TYPE[K] extends AnyValueSource | undefined ? (
            MANDATORY_PARENT extends true ? K : K extends MANDATORY ? K : never
        ) : never
    }[UsableKeyOf<TYPE>]

type OptionalValueKeysForPickResult<TYPE, MANDATORY extends string, MANDATORY_PARENT> =
    { [K in UsableKeyOf<TYPE>]-?: 
        TYPE[K] extends AnyValueSource | undefined ? (
            MANDATORY_PARENT extends true ? never : K extends MANDATORY ? never : K
        ) : never
    } [UsableKeyOf<TYPE>]

type MandatoryNonValueKeysForResult<TYPE, MANDATORY extends string, MANDATORY_PARENT> =
    { [K in UsableKeyOf<TYPE>]-?: 
        TYPE[K] extends AnyValueSource | undefined ? never 
        : MANDATORY_PARENT extends true ? K : K extends MANDATORY | ExtractFirstPropertyInPath<MANDATORY> ? K: never
    } [UsableKeyOf<TYPE>]

type OptionalNonValueKeysForResult<TYPE, MANDATORY extends string, MANDATORY_PARENT> =
    { [K in UsableKeyOf<TYPE>]-?: 
        TYPE[K] extends AnyValueSource | undefined ? never 
        : MANDATORY_PARENT extends true ? never : K extends MANDATORY | ExtractFirstPropertyInPath<MANDATORY> ? never : K
    } [UsableKeyOf<TYPE>]

type InMandatory<K, MANDATORY, MANDATORY_PARENT> = K extends MANDATORY ? true : MANDATORY_PARENT
