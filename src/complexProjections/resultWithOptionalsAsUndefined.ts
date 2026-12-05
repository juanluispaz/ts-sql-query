import type { UsableKeyOf } from '../utils/objectUtils.js'
import type { source } from '../utils/symbols.js'
import type { ProjectedColumnsOf } from './columnGroups.js'
import type { MandatoryPropertiesOf, OptionalPropertiesOf } from '../utils/resultUtils.js'
import type { AllFromSameLeftJoinWithOriginallyRequired, ContainsRequired, ContainsRequiredInOptionalObject } from './projectionRules.js'
import type { AnyValueSource, ValueSourceValueTypeForObjectResult, ValueSourceValueTypeForOptionalObjectResultSameOuterJoin, ValueSourceValueTypeForRequiredInOptionalObject } from '../typeSystem/valueSource.js'

// See README.md, "The projection rules" and "The two projectors"

export type ResultObjectValues<COLUMNS> = typeof source extends keyof COLUMNS ? ResultObjectValuesOf<ProjectedColumnsOf<COLUMNS>> : ResultObjectValuesOf<COLUMNS>

type ResultObjectValuesOf<COLUMNS> = TransformOptionalProperties<{
    [P in UsableKeyOf<COLUMNS>]: 
        COLUMNS[P] extends AnyValueSource | undefined
        ? ValueSourceValueTypeForObjectResult<NonNullable<COLUMNS[P]>> 
        : ResultObjectValues2<NonNullable<COLUMNS[P]>>
}>

export type ResultObjectValuesForAggregatedArray<COLUMNS> = typeof source extends keyof COLUMNS ? ResultObjectValuesForAggregatedArrayOf<ProjectedColumnsOf<COLUMNS>> : ResultObjectValuesForAggregatedArrayOf<COLUMNS>

type ResultObjectValuesForAggregatedArrayOf<COLUMNS> = TransformOptionalProperties<
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForRequiredInOptionalObject<NonNullable<COLUMNS[P]>>
                : ResultObjectValues2<NonNullable<COLUMNS[P]>>
        }
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForOptionalObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : ResultObjectValues2<NonNullable<COLUMNS[P]>>
        }
    : ContainsRequired<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForObjectResult<NonNullable<COLUMNS[P]>>
                : ResultObjectValues2<NonNullable<COLUMNS[P]>>
        }
    : {
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined
            ? ValueSourceValueTypeForObjectResult<NonNullable<COLUMNS[P]>>
            : ResultObjectValues2<NonNullable<COLUMNS[P]>>
    }
>

type ResultObjectValues2<COLUMNS> = 
    typeof source extends keyof COLUMNS ? ResultTableValues1<ProjectedColumnsOf<COLUMNS>> :
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForRequiredInOptionalObject<NonNullable<COLUMNS[P]>>
                : ResultObjectValues3<NonNullable<COLUMNS[P]>>
        }> | undefined
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForOptionalObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : ResultObjectValues3<NonNullable<COLUMNS[P]>>
        }> | undefined
    : ContainsRequired<COLUMNS> extends true ? 
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForObjectResult<NonNullable<COLUMNS[P]>>
                : ResultObjectValues3<NonNullable<COLUMNS[P]>>
        }>
    : TransformOptionalProperties<{
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined
            ? ValueSourceValueTypeForObjectResult<NonNullable<COLUMNS[P]>>
            : ResultObjectValues3<NonNullable<COLUMNS[P]>>
    }> | undefined


type ResultObjectValues3<COLUMNS> = 
    typeof source extends keyof COLUMNS ? ResultTableValues1<ProjectedColumnsOf<COLUMNS>> :
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForRequiredInOptionalObject<NonNullable<COLUMNS[P]>>
                : ResultObjectValues4<NonNullable<COLUMNS[P]>>
        }> | undefined
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForOptionalObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : ResultObjectValues4<NonNullable<COLUMNS[P]>>
        }> | undefined
    : ContainsRequired<COLUMNS> extends true ? 
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForObjectResult<NonNullable<COLUMNS[P]>>
                : ResultObjectValues4<NonNullable<COLUMNS[P]>>
        }>
    : TransformOptionalProperties<{
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined
            ? ValueSourceValueTypeForObjectResult<NonNullable<COLUMNS[P]>>
            : ResultObjectValues4<NonNullable<COLUMNS[P]>>
    }> | undefined


type ResultObjectValues4<COLUMNS> = 
    typeof source extends keyof COLUMNS ? ResultTableValues1<ProjectedColumnsOf<COLUMNS>> :
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForRequiredInOptionalObject<NonNullable<COLUMNS[P]>>
                : ResultObjectValues5<NonNullable<COLUMNS[P]>>
        }> | undefined
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForOptionalObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : ResultObjectValues5<NonNullable<COLUMNS[P]>>
        }> | undefined
    : ContainsRequired<COLUMNS> extends true ? 
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForObjectResult<NonNullable<COLUMNS[P]>>
                : ResultObjectValues5<NonNullable<COLUMNS[P]>>
        }>
    : TransformOptionalProperties<{
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined
            ? ValueSourceValueTypeForObjectResult<NonNullable<COLUMNS[P]>>
            : ResultObjectValues5<NonNullable<COLUMNS[P]>>
    }> | undefined


type ResultObjectValues5<COLUMNS> = 
    typeof source extends keyof COLUMNS ? ResultTableValues1<ProjectedColumnsOf<COLUMNS>> :
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForRequiredInOptionalObject<NonNullable<COLUMNS[P]>>
                : never
        }> | undefined
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForOptionalObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : never
        }> | undefined
    : ContainsRequired<COLUMNS> extends true ? 
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForObjectResult<NonNullable<COLUMNS[P]>>
                : never
        }>
    : TransformOptionalProperties<{
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined
            ? ValueSourceValueTypeForObjectResult<NonNullable<COLUMNS[P]>>
            : never
    }> | undefined


// A table placed whole: its columns and groups, with levels of their own (ProjectedColumnsOf)

type ResultTableValues1<COLUMNS> = 
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForRequiredInOptionalObject<NonNullable<COLUMNS[P]>>
                : ResultTableValues2<NonNullable<COLUMNS[P]>>
        }> | undefined
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForOptionalObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : ResultTableValues2<NonNullable<COLUMNS[P]>>
        }> | undefined
    : ContainsRequired<COLUMNS> extends true ? 
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForObjectResult<NonNullable<COLUMNS[P]>>
                : ResultTableValues2<NonNullable<COLUMNS[P]>>
        }>
    : TransformOptionalProperties<{
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined
            ? ValueSourceValueTypeForObjectResult<NonNullable<COLUMNS[P]>>
            : ResultTableValues2<NonNullable<COLUMNS[P]>>
    }> | undefined

type ResultTableValues2<COLUMNS> = 
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForRequiredInOptionalObject<NonNullable<COLUMNS[P]>>
                : ResultTableValues3<NonNullable<COLUMNS[P]>>
        }> | undefined
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForOptionalObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : ResultTableValues3<NonNullable<COLUMNS[P]>>
        }> | undefined
    : ContainsRequired<COLUMNS> extends true ? 
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForObjectResult<NonNullable<COLUMNS[P]>>
                : ResultTableValues3<NonNullable<COLUMNS[P]>>
        }>
    : TransformOptionalProperties<{
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined
            ? ValueSourceValueTypeForObjectResult<NonNullable<COLUMNS[P]>>
            : ResultTableValues3<NonNullable<COLUMNS[P]>>
    }> | undefined

type ResultTableValues3<COLUMNS> = 
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForRequiredInOptionalObject<NonNullable<COLUMNS[P]>>
                : ResultTableValues4<NonNullable<COLUMNS[P]>>
        }> | undefined
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForOptionalObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : ResultTableValues4<NonNullable<COLUMNS[P]>>
        }> | undefined
    : ContainsRequired<COLUMNS> extends true ? 
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForObjectResult<NonNullable<COLUMNS[P]>>
                : ResultTableValues4<NonNullable<COLUMNS[P]>>
        }>
    : TransformOptionalProperties<{
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined
            ? ValueSourceValueTypeForObjectResult<NonNullable<COLUMNS[P]>>
            : ResultTableValues4<NonNullable<COLUMNS[P]>>
    }> | undefined

type ResultTableValues4<COLUMNS> = 
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForRequiredInOptionalObject<NonNullable<COLUMNS[P]>>
                : ResultTableValues5<NonNullable<COLUMNS[P]>>
        }> | undefined
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForOptionalObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : ResultTableValues5<NonNullable<COLUMNS[P]>>
        }> | undefined
    : ContainsRequired<COLUMNS> extends true ? 
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForObjectResult<NonNullable<COLUMNS[P]>>
                : ResultTableValues5<NonNullable<COLUMNS[P]>>
        }>
    : TransformOptionalProperties<{
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined
            ? ValueSourceValueTypeForObjectResult<NonNullable<COLUMNS[P]>>
            : ResultTableValues5<NonNullable<COLUMNS[P]>>
    }> | undefined

type ResultTableValues5<COLUMNS> = 
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForRequiredInOptionalObject<NonNullable<COLUMNS[P]>>
                : never
        }> | undefined
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForOptionalObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : never
        }> | undefined
    : ContainsRequired<COLUMNS> extends true ? 
        TransformOptionalProperties<{
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForObjectResult<NonNullable<COLUMNS[P]>>
                : never
        }>
    : TransformOptionalProperties<{
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined
            ? ValueSourceValueTypeForObjectResult<NonNullable<COLUMNS[P]>>
            : never
    }> | undefined

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

type TransformOptionalProperties<RESULT> =
    null extends RESULT ? RESULT
    : undefined extends RESULT ? RESULT
    : undefined extends string ? RESULT
    : { [P in keyof OptionalMap<RESULT>]: NonNullable<RESULT[P]>}

type OptionalMap<TYPE> = { [P in MandatoryPropertiesOf<TYPE>]-?: true } & { [P in OptionalPropertiesOf<TYPE>]?: false }