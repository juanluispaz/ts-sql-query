import type { UsableKeyOf } from '../utils/objectUtils.js'
import type { AllFromSameLeftJoinWithOriginallyRequired, ContainsRequired, ContainsRequiredInOptionalObject } from './projectionRules.js'
import type { AnyValueSource, ValueSourceValueTypeForNullableObjectResult, ValueSourceValueTypeForOptionalNullableObjectResultSameOuterJoin, ValueSourceValueTypeForRequiredInNullableOptionalObject } from '../typeSystem/valueSource.js'

/*
 * Which properties and inner objects are optional follows the rules described in projectionRules.ts
 */

export type ResultObjectValuesProjectedAsNullable<COLUMNS> = {
    [P in UsableKeyOf<COLUMNS>]: 
        COLUMNS[P] extends AnyValueSource | undefined // Undefined is to deal with picking columns
        ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>> 
        : ResultObjectValuesProjectedAsNullable2<NonNullable<COLUMNS[P]>>
}

export type ResultObjectValuesProjectedAsNullableForAggregatedArray<COLUMNS> = 
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined // Undefined is to deal with picking columns
                ? ValueSourceValueTypeForRequiredInNullableOptionalObject<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable2<NonNullable<COLUMNS[P]>>
        } // the result for aggregateAsArray must not be nullable, | null doesn't apply here
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined // Undefined is to deal with picking columns
                ? ValueSourceValueTypeForOptionalNullableObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable2<NonNullable<COLUMNS[P]>>
        } // the result for aggregateAsArray must not be nullable, | null doesn't apply here
    : ContainsRequired<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined // Undefined is to deal with picking columns
                ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable2<NonNullable<COLUMNS[P]>>
        }
    : {
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined // Undefined is to deal with picking columns
            ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
            : ResultObjectValuesProjectedAsNullable2<NonNullable<COLUMNS[P]>>
    } // the result for aggregateAsArray must not be nullable, | null doesn't apply here

type ResultObjectValuesProjectedAsNullable2<COLUMNS> = 
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined // Undefined is to deal with picking columns
                ? ValueSourceValueTypeForRequiredInNullableOptionalObject<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable3<NonNullable<COLUMNS[P]>>
        } | null
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined // Undefined is to deal with picking columns
                ? ValueSourceValueTypeForOptionalNullableObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable3<NonNullable<COLUMNS[P]>>
        } | null
    : ContainsRequired<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined // Undefined is to deal with picking columns
                ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable3<NonNullable<COLUMNS[P]>>
        }
    : {
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined // Undefined is to deal with picking columns
            ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
            : ResultObjectValuesProjectedAsNullable3<NonNullable<COLUMNS[P]>>
    } | null

type ResultObjectValuesProjectedAsNullable3<COLUMNS> = 
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined // Undefined is to deal with picking columns
                ? ValueSourceValueTypeForRequiredInNullableOptionalObject<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable4<NonNullable<COLUMNS[P]>>
        } | null
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined // Undefined is to deal with picking columns
                ? ValueSourceValueTypeForOptionalNullableObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable4<NonNullable<COLUMNS[P]>>
        } | null
    : ContainsRequired<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined // Undefined is to deal with picking columns
                ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable4<NonNullable<COLUMNS[P]>>
        }
    : {
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined // Undefined is to deal with picking columns
            ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
            : ResultObjectValuesProjectedAsNullable4<NonNullable<COLUMNS[P]>>
    } | null

type ResultObjectValuesProjectedAsNullable4<COLUMNS> = 
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined // Undefined is to deal with picking columns
                ? ValueSourceValueTypeForRequiredInNullableOptionalObject<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable5<NonNullable<COLUMNS[P]>>
        } | null
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined // Undefined is to deal with picking columns
                ? ValueSourceValueTypeForOptionalNullableObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable5<NonNullable<COLUMNS[P]>>
        } | null
    : ContainsRequired<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined // Undefined is to deal with picking columns
                ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
                : ResultObjectValuesProjectedAsNullable5<NonNullable<COLUMNS[P]>>
        }
    : {
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined // Undefined is to deal with picking columns
            ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
            : ResultObjectValuesProjectedAsNullable5<NonNullable<COLUMNS[P]>>
    } | null

type ResultObjectValuesProjectedAsNullable5<COLUMNS> = 
    ContainsRequiredInOptionalObject<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined // Undefined is to deal with picking columns
                ? ValueSourceValueTypeForRequiredInNullableOptionalObject<NonNullable<COLUMNS[P]>>
                : never // Stop recursion here
        } | null
    : AllFromSameLeftJoinWithOriginallyRequired<COLUMNS> extends true ?
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined // Undefined is to deal with picking columns
                ? ValueSourceValueTypeForOptionalNullableObjectResultSameOuterJoin<NonNullable<COLUMNS[P]>>
                : never // Stop recursion here
        } | null
    : ContainsRequired<COLUMNS> extends true ? 
        {
            [P in UsableKeyOf<COLUMNS>]: 
                COLUMNS[P] extends AnyValueSource | undefined // Undefined is to deal with picking columns
                ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
                : never // Stop recursion here
        }
    : {
        [P in UsableKeyOf<COLUMNS>]: 
            COLUMNS[P] extends AnyValueSource | undefined // Undefined is to deal with picking columns
            ? ValueSourceValueTypeForNullableObjectResult<NonNullable<COLUMNS[P]>>
            : never // Stop recursion here
    } | null