import type { SqlDataType } from '../sqlDataTypes/SqlDataType.js'
import type { OptionalityOf, SourceOf, DataTypeOf, ValueSource } from './base.js'
import { ValueSourceBaseType } from './valueSourceBase.js'
import type { ColumnMarkersOf } from './valueSource.js'
import type { operandTypeName, typeName } from '../vocabulary/marks.js'
import { sameTypeClassOf } from '../nodes/dataTypeClassOf.js'
import { newNoopValueSource } from '../nodes/operations.js'
import { asRequiredInOptionalObjectOf, ignoreWhenAsNullOf, onlyWhenOrNullOf } from '../nodes/valueSourceRoot.js'
import { keptClassOf } from '../nodes/adaptedTypeClass.js'
import { asNodeValueSource, keepAggregatedArrayShape } from '../nodes/ValueSourceNode.js'
import { impl } from '../nodes/impl.js'

/** The type in the database of an aggregated array: a JSON document */
const aggregatedArraySqlDataType: SqlDataType = { family: 'document', format: 'json' }

/** The family of the arrays an aggregate as array gives: what every one offers */
export abstract class AggregatedArraysType<VALUE_TYPE> extends ValueSourceBaseType<VALUE_TYPE> {
    static override readonly sqlDataType: SqlDataType = aggregatedArraySqlDataType

    /**
     * An empty array when there are no values to aggregate (no rows, or a null in the place of the array): the default.
     * The result is required
     */
    useEmptyArrayForNoValue(): ValueSource<SourceOf<this>, DataTypeOf<this>, 'required'>
    useEmptyArrayForNoValue(): unknown {
        const vs = asNodeValueSource(this)
        const nodeResult = vs[impl].withOptionalType('required')
        if (nodeResult) {
            return nodeResult
        }
        const result = newNoopValueSource(vs, keptClassOf(vs, sameTypeClassOf(vs)), 'required')
        keepAggregatedArrayShape(result, vs)
        return result
    }
    /**
     * No value when there are no values to aggregate: the property is left out of the result, never an empty array. The
     * result is optional, an array with at least one element when it has a value
     */
    asOptionalNonEmptyArray(): ValueSource<SourceOf<this>, DataTypeOf<this>, 'optional'>
    asOptionalNonEmptyArray(): unknown {
        const vs = asNodeValueSource(this)
        const nodeResult = vs[impl].withOptionalType('optional')
        if (nodeResult) {
            return nodeResult
        }
        const result = newNoopValueSource(vs, keptClassOf(vs, sameTypeClassOf(vs)), 'optional')
        keepAggregatedArrayShape(result, vs)
        return result
    }
    /**
     * The array is required when the nested object of the projection that holds it is there: with no values to
     * aggregate, that object is left out of the result
     */
    asRequiredInOptionalObject(): ValueSource<SourceOf<this>, DataTypeOf<this>, 'requiredInOptionalObject'> & ColumnMarkersOf<this>
    asRequiredInOptionalObject(): unknown {
        return asRequiredInOptionalObjectOf(this)
    }
    /**
     * The array when the argument is true; otherwise the query has a null in its place (an inline query isn't sent) and
     * the property is left out of the result. The result is optional; `useEmptyArrayForNoValue()` afterwards gives an
     * empty array instead
     */
    onlyWhenOrNull(when: boolean): ValueSource<SourceOf<this>, DataTypeOf<this>, 'optional'>
    onlyWhenOrNull(when: boolean): unknown {
        return onlyWhenOrNullOf(this, when)
    }
    /**
     * The opposite of `onlyWhenOrNull`: a null in the place of the array when the argument is true (an inline query
     * isn't sent), and the array otherwise. The result is optional
     */
    ignoreWhenAsNull(when: boolean): ValueSource<SourceOf<this>, DataTypeOf<this>, 'optional'>
    ignoreWhenAsNull(when: boolean): unknown {
        return ignoreWhenAsNullOf(this, when)
    }
}

/** The array an aggregate as array gives: the rows it aggregates, as objects or as the values of one column */
export abstract class AggregatedArrayType<VALUE_TYPE> extends AggregatedArraysType<VALUE_TYPE> {
    static override readonly type = 'aggregatedArray'
    declare [typeName]: 'type:aggregatedArray:'
    declare [operandTypeName]: 'type:aggregatedArray:'
}

/** An aggregated array whose optional values can be projected as null, with the type it has then */
export abstract class AggregatedArrayProjectableAsNullableType<VALUE_TYPE, STRICT_VALUE_TYPE> extends AggregatedArrayType<VALUE_TYPE> {
    /**
     * In an array of objects, an optional property with no value is `null` in the element instead of being left out:
     * `birthday: Date | null` instead of `birthday?: Date`. It goes immediately after `aggregateAsArray(...)`, and it
     * changes only this array, not the select that holds it
     */
    projectingOptionalValuesAsNullable(): ValueSource<SourceOf<this>, AggregatedArrayType<STRICT_VALUE_TYPE>, OptionalityOf<this>>
    projectingOptionalValuesAsNullable(): unknown {
        const vs = asNodeValueSource(this)
        return vs[impl].projectingOptionalValuesAsNullable() ?? vs
    }
}
