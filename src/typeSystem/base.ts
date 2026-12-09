import type { DataTypeClass } from './dataTypeClass.js'
import type { SqlDataType } from '../sqlDataTypes/SqlDataType.js'
import type {
    DefaultTypeAdapter,
    TypeAdapterPlaceholderContext,
    TypeAdapterProjectionContext,
    TypeAdapterValueFromDBContext,
    TypeAdapterValueToDBContext,
} from '../typeAdapters/TypeAdapter.js'
import type { NSource } from '../vocabulary/sourceName.js'
import type { HasSource } from '../vocabulary/sources.js'
import type { operandTypeName, optionalType, source, typeName, valueSourceType, valueType } from '../vocabulary/marks.js'
import { unadaptedClass } from '../nodes/adaptedTypeClass.js'
import { exposeFilterOperations, filterOperation } from './filterOperations.js'
import type { OptionalType, TypedValueSource } from './valueSource.js'
import { ValueSourceRoot } from '../nodes/valueSourceRoot.js'
import { rootHiddenFromTypeScript } from '../nodes/impl.js'

/** ValueSourceRoot, hidden from TypeScript (README.md, "What exists for TypeScript, and what at run time") */
const ValueSourceRuntime = rootHiddenFromTypeScript<abstract new () => object>(ValueSourceRoot)

/** The root of every data type */
export abstract class BaseType<VALUE_TYPE> extends ValueSourceRuntime {
    /**
     * The type name of the data type (`'int'`, `'Money'`): a class of the user says it by convention, the one of its
     * NType (`static override readonly type = 'Money'`); without it, the name of the class (`MoneyType`)
     */
    declare static readonly type: string
    static {
        // The name of a class that doesn't say its type: the one of the class of the data type, also for the subclass
        // that carries a type adapter
        Object.defineProperty(this, 'type', {
            get(this: { [unadaptedClass]?: { name: string }; name: string }): string {
                return (this[unadaptedClass] ?? this).name
            },
            configurable: true,
        })
    }
    /**
     * The type in the database of the values of the data type, when the column doesn't say a more precise one: the
     * query runners send and read a value by it. Undefined for a data type whose values only the user knows
     */
    declare static readonly sqlDataType: SqlDataType | undefined

    /** Converts a value read from the database; `next.transformValueFromDB(...)` applies the conversion of the connection */
    static transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext, next: DefaultTypeAdapter): unknown {
        return next.transformValueFromDB(value, context)
    }
    /** Converts a value before it is sent to the database; `next.transformValueToDB(...)` applies the conversion of the connection */
    static transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext, next: DefaultTypeAdapter): unknown {
        return next.transformValueToDB(value, context)
    }
    /** The placeholder of the parameter, as the query runner wrote it, with the cast when there is one */
    static transformPlaceholder(placeholder: string, context: TypeAdapterPlaceholderContext, next: DefaultTypeAdapter): string {
        return next.transformPlaceholder(placeholder, context)
    }
    /** The SQL of a value as it leaves the database, the pair of `transformValueFromDB` (see `TypeAdapter.transformProjection`) */
    static transformProjection(sql: string, context: TypeAdapterProjectionContext, next: DefaultTypeAdapter): string {
        return next.transformProjection(sql, context)
    }

    /** The operations the data type exposes to a dynamic filter: none at the root */
    static readonly [filterOperation] = exposeFilterOperations(this, undefined, [])
    /** The operations the data type exposes to a dynamic filter, for TypeScript */
    declare [filterOperation]: (typeof BaseType)[typeof filterOperation]

    /** The type of the value of the data type in JavaScript, for TypeScript only */
    declare [valueType]: VALUE_TYPE
    /** The NType of the data type */
    declare [typeName]: string
    /** The NType an operand of the same data type has: the NType itself, or the pattern of its group */
    declare [operandTypeName]: string
}

/** Any data type: what TypeScript sees in a method of a class (this), and what the functions of the nodes take for it */
export type AnyType = BaseType<any>

/** A class of a data type, as the methods that take a data type receive it */
export interface TypeClass<TYPE extends AnyType> {
    /** The data type the class describes */
    readonly prototype: TYPE
    /**
     * A class of a data type has its type name in its NType; a class without one (a family, a group such as
     * NumberType) has no place where a data type goes
     */
    readonly name: [TypeNameOf<TYPE>] extends [never] ? never : string
    /** The type name of the data type (`'int'`, `'Money'`) */
    readonly type: string
}

/**
 * The type name of a data type, the segment of its NType after `type:` (`'int'` of `type:int:number:`, `'Money'` of
 * `type:Money:`); never for a class without a type name of its own (`type:${string}:`, or a family taken as a value,
 * whose type name is any)
 */
type TypeNameOf<TYPE> = TYPE extends { [typeName]: `type:${infer NAME}:${string}` }
    ? string extends NAME
        ? never
        : `${any}` extends NAME
          ? never
          : NAME
    : never

/** Any class of a data type */
export type AnyTypeClass = TypeClass<AnyType>

/** The class of a data type a family makes with `of`, with its statics: its type name and its SQL data type */
export type DataTypeOfClass<TYPE extends AnyType> = TypeClass<TYPE> & DataTypeClass

/** What a value source adds to its data type: its source and its optionality */
export interface ValueSourceOfType<SOURCE extends NSource, TYPE extends AnyType, OPTIONAL_TYPE extends OptionalType> extends TypedValueSource<
    SOURCE,
    TYPE[typeof valueType],
    OPTIONAL_TYPE
> {
    /** The data type of the value source, for TypeScript only */
    [valueSourceType]: TYPE
}

/** A value source: its data type, with its source and its optionality */
export type ValueSource<SOURCE extends NSource, TYPE extends AnyType, OPTIONAL_TYPE extends OptionalType> = TYPE &
    ValueSourceOfType<SOURCE, TYPE, OPTIONAL_TYPE>

/**
 * What a position that takes a value source of an operand NType accepts: its source, its optionality and that NType, no
 * methods. Generic in the NType and not in the data type, so two data types of the same operand NType (int and double)
 * are the same input for TypeScript
 */
export interface ValueSourceOfOperandLike<
    SOURCE extends NSource,
    OPERAND_TYPE_NAME extends string,
    OPTIONAL_TYPE extends OptionalType,
> extends TypedValueSource<SOURCE, any, OPTIONAL_TYPE> {
    [typeName]: OPERAND_TYPE_NAME
}

/** What a position that takes a value source of the data type accepts (an int position takes a double) */
export type ValueSourceLike<SOURCE extends NSource, TYPE extends AnyType, OPTIONAL_TYPE extends OptionalType> = ValueSourceOfOperandLike<
    SOURCE,
    TYPE[typeof operandTypeName],
    OPTIONAL_TYPE
>

/** The value source of the same data type and optionality with another source (a column of an alias, of a with, ...) */
export type RemapValueSourceType<SOURCE extends NSource, VALUE_SOURCE> =
    VALUE_SOURCE extends ValueSourceOfType<any, infer TYPE, infer OPTIONAL_TYPE> ? ValueSource<SOURCE, TYPE, OPTIONAL_TYPE> : never

/** The value source of the same data type with another source and another optionality */
export type RemapValueSourceTypeWithOptionalType<SOURCE extends NSource, VALUE_SOURCE, OPTIONAL_TYPE extends OptionalType> =
    VALUE_SOURCE extends ValueSourceOfType<any, infer TYPE, any> ? ValueSource<SOURCE, TYPE, OPTIONAL_TYPE> : never

/** What a position that takes a value source of the same data type and optionality with another source accepts */
export type RemapValueSourceLikeType<SOURCE extends NSource, VALUE_SOURCE> =
    VALUE_SOURCE extends ValueSourceOfType<any, infer TYPE, infer OPTIONAL_TYPE>
        ? ValueSourceLike<SOURCE, TYPE, OPTIONAL_TYPE extends 'required' | 'requiredOutsideRow' ? 'required' | 'requiredOutsideRow' : OPTIONAL_TYPE>
        : never

/** What a position that takes a value source of the same data type with another source and optionality accepts */
export type RemapValueSourceLikeTypeWithOptionalType<SOURCE extends NSource, VALUE_SOURCE, OPTIONAL_TYPE extends OptionalType> =
    VALUE_SOURCE extends ValueSourceOfType<any, infer TYPE, any> ? ValueSourceLike<SOURCE, TYPE, OPTIONAL_TYPE> : never

/**
 * A value source that can be an operand of the data type: of the same data type, or of the group it works with (an int
 * and a double); in a class of a data type, `OperandOf<this>`
 */
export type OperandOf<DATA_TYPE extends { [operandTypeName]: string }> = OperandOfTypeLike<DATA_TYPE[typeof operandTypeName]>

/**
 * What a position that takes an operand of the data type of the receiver accepts: only the operand NType, what it
 * compares. In the class of a data type, `this` is the value source the method is called on, but TypeScript sees it
 * there without its source and optionality: asking only for the NType accepts it (`this.minValue(this)`)
 */
interface OperandOfTypeLike<OPERAND_TYPE_NAME extends string> {
    [typeName]: OPERAND_TYPE_NAME
}

/** What a position that takes a value source with the given operand NType accepts */
export interface OperandOfType<OPERAND_TYPE_NAME extends string> extends TypedValueSource<any, any, any> {
    [typeName]: OPERAND_TYPE_NAME
}

/** What a position that takes a condition or a boolean value, of the source and optionality given, accepts */
export interface LogicalValueSourceLike<SOURCE extends NSource, OPTIONAL_TYPE extends OptionalType> extends HasSource<SOURCE> {
    [typeName]: `type:${string}:logical:`
    [optionalType]: OPTIONAL_TYPE
}

/** What a position that takes a condition or a boolean value accepts (and, or) */
export type LogicalOperand = LogicalValueSourceLike<any, any>

/** What a position that takes an int or a double accepts */
export type NumberOperand = OperandOfType<`type:${string}:number:`>

/** What a condition adds to its data type: its source and its optionality */
export interface ConditionOfType<SOURCE extends NSource, TYPE extends AnyType, OPTIONAL_TYPE extends OptionalType> extends HasSource<SOURCE> {
    [valueType]: boolean
    [optionalType]: OPTIONAL_TYPE
    [valueSourceType]: TYPE
}

// Each reader answers any for any (a conditional over any would give the union of its branches): an argument of type any
// keeps giving any, as with an indexed access. unknown extends X comes first because it is cheap (README.md, "A value
// source is its data type plus where it is")
/** The source of a value source: the tables and views it reaches, which a query must have, and what marks it (an aggregate) */
export type SourceOf<X> = unknown extends X ? (0 extends 1 & X ? any : never) : X extends { [source]: infer SOURCE extends NSource } ? SOURCE : never
/** The optionality of a value source: `'required'`, `'optional'`, ... */
export type OptionalityOf<X> = unknown extends X
    ? 0 extends 1 & X
        ? any
        : never
    : X extends { [optionalType]: infer OPTIONAL_TYPE extends OptionalType }
      ? OPTIONAL_TYPE
      : never
/** The data type of a value source (or the data type itself) */
export type DataTypeOf<X> = unknown extends X ? (0 extends 1 & X ? any : X) : X extends { [valueSourceType]: infer TYPE extends AnyType } ? TYPE : X
/** The type of the value of a value source or of a data type */
export type ValueTypeOf<X> = unknown extends X ? (0 extends 1 & X ? any : never) : X extends { [valueType]: infer VALUE_TYPE } ? VALUE_TYPE : never
