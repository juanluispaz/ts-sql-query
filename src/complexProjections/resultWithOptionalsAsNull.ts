import type { UsableKeyOf } from '../vocabulary/objectTypes.js'
import type { AllFromSameLeftJoinWithOriginallyRequired, ContainsRequired, ContainsRequiredInOptionalObject } from './projectionRules.js'
import type { AnyValueSource, ValueSourceValueTypeForNullableObjectResult, ValueSourceValueTypeForOptionalNullableObjectResultSameOuterJoin, ValueSourceValueTypeForRequiredInNullableOptionalObject } from '../typeSystem/valueSource.js'

// See README.md, "The projection rules" and "The two projectors"

export type ResultObjectValuesProjectedAsNullable<COLUMNS> = {
    [P in UsableKeyOf<COLUMNS>]: 
        COLUMNS[P] extends AnyValueSource | undefined
        ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>> 
        : ResultObjectValuesProjectedAsNullable2<NonNullable<COLUMNS[P]>>
}

export type ResultObjectValuesProjectedAsNullableForAggregatedArray<COLUMNS> = 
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