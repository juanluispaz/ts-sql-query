import type { UsableKeyOf } from '../utils/objectUtils.js'
import type { source } from '../utils/symbols.js'
import type { ProjectedColumnsOf } from './columnGroups.js'
import type { AllFromSameLeftJoinWithOriginallyRequired, ContainsRequired, ContainsRequiredInOptionalObject } from './projectionRules.js'
import type { AnyValueSource, ValueSourceValueTypeForNullableObjectResult, ValueSourceValueTypeForOptionalNullableObjectResultSameOuterJoin, ValueSourceValueTypeForRequiredInNullableOptionalObject } from '../typeSystem/valueSource.js'

// See README.md, "The projection rules" and "The two projectors"

export type ResultObjectValuesProjectedAsNullable<COLUMNS> = typeof source extends keyof COLUMNS ? ResultObjectValuesProjectedAsNullableOf<ProjectedColumnsOf<COLUMNS>> : ResultObjectValuesProjectedAsNullableOf<COLUMNS>

type ResultObjectValuesProjectedAsNullableOf<COLUMNS> = {
    [P in UsableKeyOf<COLUMNS>]: 
        COLUMNS[P] extends AnyValueSource | undefined
        ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>> 
        : ResultObjectValuesProjectedAsNullable2<NonNullable<COLUMNS[P]>>
}

export type ResultObjectValuesProjectedAsNullableForAggregatedArray<COLUMNS> = typeof source extends keyof COLUMNS ? ResultObjectValuesProjectedAsNullableForAggregatedArrayOf<ProjectedColumnsOf<COLUMNS>> : ResultObjectValuesProjectedAsNullableForAggregatedArrayOf<COLUMNS>

type ResultObjectValuesProjectedAsNullableForAggregatedArrayOf<COLUMNS> = 
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForRequiredInNullableOptionalObject<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable2<NonNullable<COLUMNS[P]>>
        }
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForOptionalNullableObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable2<NonNullable<COLUMNS[P]>>
        }
    : ContainsRequired<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable2<NonNullable<COLUMNS[P]>>
        }
    : {
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined
            ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
            : ResultObjectValuesProjectedAsNullable2<NonNullable<COLUMNS[P]>>
    }

type ResultObjectValuesProjectedAsNullable2<COLUMNS> = 
    typeof source extends keyof COLUMNS ? ResultTableValuesProjectedAsNullable1<ProjectedColumnsOf<COLUMNS>> :
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForRequiredInNullableOptionalObject<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable3<NonNullable<COLUMNS[P]>>
        } | null
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForOptionalNullableObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable3<NonNullable<COLUMNS[P]>>
        } | null
    : ContainsRequired<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable3<NonNullable<COLUMNS[P]>>
        }
    : {
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined
            ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
            : ResultObjectValuesProjectedAsNullable3<NonNullable<COLUMNS[P]>>
    } | null

type ResultObjectValuesProjectedAsNullable3<COLUMNS> = 
    typeof source extends keyof COLUMNS ? ResultTableValuesProjectedAsNullable1<ProjectedColumnsOf<COLUMNS>> :
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForRequiredInNullableOptionalObject<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable4<NonNullable<COLUMNS[P]>>
        } | null
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForOptionalNullableObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable4<NonNullable<COLUMNS[P]>>
        } | null
    : ContainsRequired<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable4<NonNullable<COLUMNS[P]>>
        }
    : {
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined
            ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
            : ResultObjectValuesProjectedAsNullable4<NonNullable<COLUMNS[P]>>
    } | null

type ResultObjectValuesProjectedAsNullable4<COLUMNS> = 
    typeof source extends keyof COLUMNS ? ResultTableValuesProjectedAsNullable1<ProjectedColumnsOf<COLUMNS>> :
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForRequiredInNullableOptionalObject<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable5<NonNullable<COLUMNS[P]>>
        } | null
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForOptionalNullableObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable5<NonNullable<COLUMNS[P]>>
        } | null
    : ContainsRequired<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable5<NonNullable<COLUMNS[P]>>
        }
    : {
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined
            ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
            : ResultObjectValuesProjectedAsNullable5<NonNullable<COLUMNS[P]>>
    } | null

type ResultObjectValuesProjectedAsNullable5<COLUMNS> = 
    typeof source extends keyof COLUMNS ? ResultTableValuesProjectedAsNullable1<ProjectedColumnsOf<COLUMNS>> :
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForRequiredInNullableOptionalObject<NonNullable<COLUMNS[P]>>
                : never
        } | null
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForOptionalNullableObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : never
        } | null
    : ContainsRequired<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
                : never
        }
    : {
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined
            ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
            : never
    } | null

// A table placed whole: its columns and groups, with levels of their own (ProjectedColumnsOf)

type ResultTableValuesProjectedAsNullable1<COLUMNS> = 
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForRequiredInNullableOptionalObject<NonNullable<COLUMNS[P]>>
                : ResultTableValuesProjectedAsNullable2<NonNullable<COLUMNS[P]>>
        } | null
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForOptionalNullableObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : ResultTableValuesProjectedAsNullable2<NonNullable<COLUMNS[P]>>
        } | null
    : ContainsRequired<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
                : ResultTableValuesProjectedAsNullable2<NonNullable<COLUMNS[P]>>
        }
    : {
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined
            ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
            : ResultTableValuesProjectedAsNullable2<NonNullable<COLUMNS[P]>>
    } | null

type ResultTableValuesProjectedAsNullable2<COLUMNS> = 
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForRequiredInNullableOptionalObject<NonNullable<COLUMNS[P]>>
                : ResultTableValuesProjectedAsNullable3<NonNullable<COLUMNS[P]>>
        } | null
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForOptionalNullableObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : ResultTableValuesProjectedAsNullable3<NonNullable<COLUMNS[P]>>
        } | null
    : ContainsRequired<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
                : ResultTableValuesProjectedAsNullable3<NonNullable<COLUMNS[P]>>
        }
    : {
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined
            ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
            : ResultTableValuesProjectedAsNullable3<NonNullable<COLUMNS[P]>>
    } | null

type ResultTableValuesProjectedAsNullable3<COLUMNS> = 
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForRequiredInNullableOptionalObject<NonNullable<COLUMNS[P]>>
                : ResultTableValuesProjectedAsNullable4<NonNullable<COLUMNS[P]>>
        } | null
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForOptionalNullableObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : ResultTableValuesProjectedAsNullable4<NonNullable<COLUMNS[P]>>
        } | null
    : ContainsRequired<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
                : ResultTableValuesProjectedAsNullable4<NonNullable<COLUMNS[P]>>
        }
    : {
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined
            ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
            : ResultTableValuesProjectedAsNullable4<NonNullable<COLUMNS[P]>>
    } | null

type ResultTableValuesProjectedAsNullable4<COLUMNS> = 
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForRequiredInNullableOptionalObject<NonNullable<COLUMNS[P]>>
                : ResultTableValuesProjectedAsNullable5<NonNullable<COLUMNS[P]>>
        } | null
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForOptionalNullableObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : ResultTableValuesProjectedAsNullable5<NonNullable<COLUMNS[P]>>
        } | null
    : ContainsRequired<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
                : ResultTableValuesProjectedAsNullable5<NonNullable<COLUMNS[P]>>
        }
    : {
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined
            ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
            : ResultTableValuesProjectedAsNullable5<NonNullable<COLUMNS[P]>>
    } | null

type ResultTableValuesProjectedAsNullable5<COLUMNS> = 
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForRequiredInNullableOptionalObject<NonNullable<COLUMNS[P]>>
                : never
        } | null
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForOptionalNullableObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : never
        } | null
    : ContainsRequired<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined
                ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
                : never
        }
    : {
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined
            ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
            : never
    } | null
