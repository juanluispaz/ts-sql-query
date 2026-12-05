import type { OptionalityOf, SourceOf, DataTypeOf, ValueSource, TypeClass, AnyTypeClass, ValueTypeOf, OperandOf, BaseType } from './base.js'
import type { nullableType } from '../vocabulary/symbols.js'
import { type SqlDataType, type TypeAdapter, OracleDateAsTimestampTypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { DataTypeName, DataTypeOfName, DataTypeValueOfName, DataTypeValueSourceOfName } from './dataTypeNames.js'
import type { DataTypeFragmentExpression } from './fragments.js'
import { FragmentQueryBuilder } from '../queryBuilders/FragmentQueryBuilder.js'
import { __createConst } from './valueSourceFactory.js'
import { __dataTypeClassFrom } from './dataTypeClasses.js'
import { ValueSourceBaseType } from './valueSourceBase.js'
import { __internalDataType, __registeredDataType } from './dataTypeRegistry.js'
import type { BooleanType } from './logical.js'
import type { DoubleType, IntType, NumberType } from './number.js'
import type { ColumnMarkersOf } from './valueSource.js'
import { exposeFilterOperations, filterOperation } from './filterOperations.js'
import { __sameTypeClassOf, __typeClassOf } from '../nodes/dataTypeClassOf.js'
import { __intOperandIsDouble, getOptionalType2 } from '../nodes/operands.js'
import { __newNoopValueSource, __newSqlOperation1ValueSource, __newSqlOperationIsNullValueSource } from '../nodes/operations.js'
import { __asRequiredInOptionalObjectOf, __ignoreWhenAsNullOf, __onlyWhenOrNullOf } from '../nodes/valueSourceRoot.js'
import { __adaptedTypeClassOf, __keptClassOf, __sqlDataTypeOf, __classOf, __computedClassOf } from '../nodes/adaptedTypeClass.js'
import { __asNodeValueSource } from '../nodes/NodeStrategy.js'
import { isValueSource } from '../nodes/valueSourceRoot.js'

/**
 * The data type of the value of a null replaced by a fallback: the data type of the value source, but a number widens
 * like in an operation (coalesce(<int>, <double>) is a double). OPERAND is the data type of the fallback, or
 * `'value'` for a value given as a JavaScript value (a number can be either an int or a double)
 */
export type CoalesceTypeOf<X, OPERAND> =
    DataTypeOf<X> extends NumberType ? (
        DataTypeOf<X> extends DoubleType ? DoubleType :
        OPERAND extends DoubleType ? DoubleType :
        OPERAND extends IntType ? DataTypeOf<X> :
        NumberType
    ) : DataTypeOf<X>

/** Whether two SQL data types are the same: the same object, or with the same properties (a property undefined is absent) */
function sameSqlDataType(a: SqlDataType | undefined, b: SqlDataType | undefined): boolean {
    if (a === b) {
        return true
    }
    if (!a || !b || a.family !== b.family) {
        return false
    }
    return samePlainValue(a, b)
}

function samePlainValue(a: unknown, b: unknown): boolean {
    if (a === b) {
        return true
    }
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
        return false
    }
    if (Array.isArray(a)) {
        if (!Array.isArray(b) || a.length !== b.length) {
            return false
        }
        for (let i = 0, length = a.length; i < length; i++) {
            if (!samePlainValue(a[i], b[i])) {
                return false
            }
        }
        return true
    }
    if (Array.isArray(b)) {
        return false
    }
    const objectA = a as Record<string, unknown>
    const objectB = b as Record<string, unknown>
    let properties = 0
    for (const key in objectA) {
        const value = objectA[key]
        if (!Object.hasOwn(objectA, key) || value === undefined) {
            continue
        }
        if (!samePlainValue(value, objectB[key])) {
            return false
        }
        properties++
    }
    for (const key in objectB) {
        if (Object.hasOwn(objectB, key) && objectB[key] !== undefined) {
            properties--
        }
    }
    return properties === 0
}

/**
 * Any data type whose value can be null, as a position that takes a data type asks for it (`column`, `const`): its mark,
 * not the methods of NullableType, so TypeScript doesn't compare them; a condition has no mark
 */
export interface AnyNullableType extends BaseType<any> {
    [nullableType]: true
}

/** A data type whose value can be null */
export abstract class NullableType<VALUE_TYPE> extends ValueSourceBaseType<VALUE_TYPE> {
    declare [nullableType]: true
    static override readonly [filterOperation] = exposeFilterOperations(this, ValueSourceBaseType, ['isNull', 'isNotNull'])
    declare [filterOperation]: (typeof NullableType)[typeof filterOperation]

    /**
     * A fragment of SQL of a data type, for a method of a class of a data type of the user, as `fragmentWithType` of the
     * connection: `this.fragmentWithType('boolean', 'required').sql\`${this} > 0\``. Its source is the one of the value
     * sources given to it: without them it is a constant SQL, valid in any query
     */
    protected fragmentWithType<TYPE extends DataTypeName>(type: TYPE, required: 'required', adapter?: TypeAdapter): DataTypeFragmentExpression<this, DataTypeOfName<TYPE>, 'required'>
    protected fragmentWithType<TYPE extends AnyNullableType>(type: TypeClass<TYPE>, required: 'required', adapter?: TypeAdapter): DataTypeFragmentExpression<this, TYPE, 'required'>
    protected fragmentWithType<TYPE extends DataTypeName>(type: TYPE, required: 'optional', adapter?: TypeAdapter): DataTypeFragmentExpression<this, DataTypeOfName<TYPE>, 'optional'>
    protected fragmentWithType<TYPE extends AnyNullableType>(type: TypeClass<TYPE>, required: 'optional', adapter?: TypeAdapter): DataTypeFragmentExpression<this, TYPE, 'optional'>
    protected fragmentWithType(type: string | AnyTypeClass, required: 'required' | 'optional', adapter?: TypeAdapter): any {
        return new FragmentQueryBuilder(__dataTypeClassFrom(type), required, adapter)
    }

    /**
     * A value of a data type, for a method of a class of a data type of the user, as `const` of the connection: a value
     * given to the method, used in a fragment (`this.fragmentWithType('boolean', 'required').sql\`${this} > ${this.const(n, 'int')}\``)
     */
    protected const<TYPE extends DataTypeName>(value: DataTypeValueOfName<TYPE>, type: TYPE, adapter?: TypeAdapter): DataTypeValueSourceOfName<TYPE, never, 'required'>
    protected const<TYPE extends AnyNullableType>(value: ValueTypeOf<TYPE>, type: TypeClass<TYPE>, adapter?: TypeAdapter): ValueSource<never, TYPE, 'required'>
    protected const(value: any, type: string | AnyTypeClass, adapter?: TypeAdapter): any {
        return __createConst(value, __adaptedTypeClassOf(__dataTypeClassFrom(type), adapter), 'required')
    }

    /** A value of a data type that can be null, for a method of a class of a data type of the user, as `optionalConst` of the connection */
    protected optionalConst<TYPE extends DataTypeName>(value: DataTypeValueOfName<TYPE> | null | undefined, type: TYPE, adapter?: TypeAdapter): DataTypeValueSourceOfName<TYPE, never, 'optional'>
    protected optionalConst<TYPE extends AnyNullableType>(value: ValueTypeOf<TYPE> | null | undefined, type: TypeClass<TYPE>, adapter?: TypeAdapter): ValueSource<never, TYPE, 'optional'>
    protected optionalConst(value: any, type: string | AnyTypeClass, adapter?: TypeAdapter): any {
        return __createConst(value, __adaptedTypeClassOf(__dataTypeClassFrom(type), adapter), 'optional')
    }

    /** Whether this value is null, SQL `is null`. The result is never null */
    isNull(): ValueSource<SourceOf<this>, BooleanType, 'required'>
    isNull(): any {
        const vs = __asNodeValueSource(this)
        return __newSqlOperationIsNullValueSource('_isNull', vs, __internalDataType('condition'), 'required')
    }
    /** Whether this value is not null, SQL `is not null`. The result is never null */
    isNotNull(): ValueSource<SourceOf<this>, BooleanType, 'required'>
    isNotNull(): any {
        const vs = __asNodeValueSource(this)
        return __newSqlOperationIsNullValueSource('_isNotNull', vs, __internalDataType('condition'), 'required')
    }
    /**
     * This value, or the one given when it is null: SQL `coalesce` (or the function of the
     * database that does the same, like `nvl` on Oracle). The result is optional only if the
     * value given is. An int with a fallback with decimals is a double
     */
    valueWhenNull(value: VALUE_TYPE): ValueSource<SourceOf<this>, CoalesceTypeOf<this, 'value'>, 'required'>
    /**
     * This value, or the one given when it is null: SQL `coalesce` (or the function of the
     * database that does the same, like `nvl` on Oracle). The result is optional only if the
     * value given is. An int with a fallback with decimals is a double
     */
    valueWhenNull<VALUE extends OperandOf<this>>(value: VALUE): ValueSource<SourceOf<this> | SourceOf<VALUE>, CoalesceTypeOf<this, DataTypeOf<VALUE>>, OptionalityOf<VALUE>>
    valueWhenNull(value: any): any {
        const vs = __asNodeValueSource(this)
        let typeClass = __typeClassOf(vs)
        // An int with a fallback that is a double gives a double, as the operations of the group number do
        // (promotedNumberOperation in number.ts): the database computes coalesce(<int>, <double>) as a double, so a row
        // where the int is null gives the fraction of the fallback, which an int would reject. TypeScript can't tell 2
        // from 2.5, so a number given as the fallback decides here, by its value: with a fraction it is a double, and it
        // is sent as one. Only an int widens: a double, a bigint or a number of the user is already its own data type,
        // and the types accept only a fallback of it.
        if (vs instanceof (__registeredDataType('int') as unknown as abstract new () => unknown)) {
            const doubleClass = __registeredDataType('double')
            if (__intOperandIsDouble(value, doubleClass as unknown as abstract new () => unknown)) {
                typeClass = doubleClass
            }
        }
        // The value is the one of the receiver or of the fallback: the receiver's type adapter, when the data type
        // stays the one of the receiver (an int that becomes a double has none)
        let resultClass = typeClass === __typeClassOf(vs) ? __keptClassOf(vs, typeClass) : typeClass
        if (isValueSource(value) && !sameSqlDataType(__sqlDataTypeOf(resultClass), __sqlDataTypeOf(__classOf(value)))) {
            // The value can be the one of the fallback, of another SQL data type: it has the conversions of the receiver,
            // but not its SQL data type
            resultClass = __computedClassOf(vs, resultClass)
        }
        if (vs.__typeAdapter instanceof OracleDateAsTimestampTypeAdapter && !(isValueSource(value) && __asNodeValueSource(value).__typeAdapter instanceof OracleDateAsTimestampTypeAdapter)) {
            // Oracle's nvl has the type of its first operand: a DATE read as a timestamp with something else is
            // turned into a TIMESTAMP there. Two of them stay a DATE, and the result keeps the adapter
            resultClass = typeClass
        }
        return __newSqlOperation1ValueSource('_valueWhenNull', vs, value, resultClass, getOptionalType2(vs, value))
    }
    /**
     * Null when this value is equal to the one given, and this value otherwise: SQL `nullif`.
     * The result is optional
     */
    nullIfValue(value: VALUE_TYPE): ValueSource<SourceOf<this>, DataTypeOf<this>, 'optional'>
    /**
     * Null when this value is equal to the one given, and this value otherwise: SQL `nullif`.
     * The result is optional
     */
    nullIfValue<VALUE extends OperandOf<this>>(value: VALUE): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, 'optional'>
    nullIfValue(value: any): any {
        return __newSqlOperation1ValueSource('_nullIfValue', this, value, __keptClassOf(this, __typeClassOf(this)), 'optional')
    }
    /**
     * This same value, typed as optional (it can be null). The SQL doesn't change: use it to
     * match the optionality of another value, as in the selects of a compound select
     */
    asOptional(): ValueSource<SourceOf<this>, DataTypeOf<this>, 'optional'>
    asOptional(): any {
        const vs = __asNodeValueSource(this)
        const result = __newNoopValueSource(vs, __keptClassOf(vs, __sameTypeClassOf(vs)), 'optional')
        return result
    }
    /**
     * This same value, required inside an optional nested object of a select:
     * when it is null, the whole object is left out of the result. The SQL
     * doesn't change
     */
    asRequiredInOptionalObject(): ValueSource<SourceOf<this>, DataTypeOf<this>, 'requiredInOptionalObject'> & ColumnMarkersOf<this>
    asRequiredInOptionalObject(): any {
        return __asRequiredInOptionalObjectOf(this)
    }
    /**
     * This value when `when` is true; otherwise a null in its place, so the query keeps the
     * column. The result is optional
     */
    onlyWhenOrNull(when: boolean): ValueSource<SourceOf<this>, DataTypeOf<this>, 'optional'>
    onlyWhenOrNull(when: boolean): any {
        return __onlyWhenOrNullOf(this, when)
    }
    /**
     * A null in place of this value when `when` is true, and this value otherwise, so the
     * query keeps the column. The result is optional
     */
    ignoreWhenAsNull(when: boolean): ValueSource<SourceOf<this>, DataTypeOf<this>, 'optional'>
    ignoreWhenAsNull(when: boolean): any {
        return __ignoreWhenAsNullOf(this, when)
    }
}
